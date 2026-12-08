import { getSupabaseClient, getSupabaseEnv, isSupabaseConfigured, supabase } from '../lib/supabase';

export interface StaffUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'staff' | 'view_only';
}

const LOCAL_STAFF_SESSION_KEY = 'sakura_staff_auth_session';
const REMEMBERED_STAFF_LOGIN_KEY = 'sakura_staff_login_account';
const memoryAuthStore: Record<string, string> = {};

function readAuthSession(): StaffUser | null {
  if (typeof window === 'undefined') {
    const mem = memoryAuthStore[LOCAL_STAFF_SESSION_KEY];
    return mem ? (JSON.parse(mem) as StaffUser) : null;
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_STAFF_SESSION_KEY);
    return raw ? (JSON.parse(raw) as StaffUser) : null;
  } catch {
    return null;
  }
}

function writeAuthSession(user: StaffUser): void {
  if (typeof window === 'undefined') {
    memoryAuthStore[LOCAL_STAFF_SESSION_KEY] = JSON.stringify(user);
    return;
  }
  try {
    window.localStorage.setItem(LOCAL_STAFF_SESSION_KEY, JSON.stringify(user));
  } catch {}
}

function removeAuthSession(): void {
  if (typeof window === 'undefined') {
    delete memoryAuthStore[LOCAL_STAFF_SESSION_KEY];
    return;
  }
  try {
    window.localStorage.removeItem(LOCAL_STAFF_SESSION_KEY);
  } catch {}
}

export function getRememberedStaffLoginId(): string {
  if (typeof window === 'undefined') {
    return memoryAuthStore[REMEMBERED_STAFF_LOGIN_KEY] || '';
  }
  try {
    return window.localStorage.getItem(REMEMBERED_STAFF_LOGIN_KEY) || '';
  } catch {
    return '';
  }
}

export function saveRememberedStaffLoginId(accountId: string): void {
  const trimmed = String(accountId || '').trim();
  if (!trimmed) return;
  if (typeof window === 'undefined') {
    memoryAuthStore[REMEMBERED_STAFF_LOGIN_KEY] = trimmed;
    return;
  }
  try {
    window.localStorage.setItem(REMEMBERED_STAFF_LOGIN_KEY, trimmed);
  } catch {}
}

/**
 * Supabase Auth エラーメッセージを親しみやすい日本語に変換
 */
function formatAuthErrorMessage(error: any): string {
  if (!error) return '認証エラーが発生しました。';
  const msg = error.message || String(error);

  if (msg.includes('Invalid path specified in request URL')) {
    return 'SupabaseのURL設定に余分なパスが含まれている可能性があります（Project Settings > API の https://〇〇〇.supabase.co をご確認ください）。';
  }
  if (msg.includes('Invalid login credentials') || msg.includes('invalid_grant')) {
    return 'スタッフIDまたはパスワードが正しくありません。';
  }
  if (msg.includes('Email not confirmed')) {
    return 'アカウントのメール確認が完了していません。Supabase側のアカウント設定をご確認ください。';
  }
  if (msg.includes('User not found')) {
    return '登録されているスタッフアカウントが見つかりません。';
  }
  if (msg.includes('rate limit') || msg.includes('Too many requests')) {
    return 'ログイン試行回数が上限を超えました。時間をおいてから再度お試しください。';
  }
  if (msg.includes('Password should be')) {
    return 'パスワードの文字数または形式が要件を満たしていません。';
  }

  return msg;
}

export const authService = {
  /**
   * 現在のログイン中スタッフユーザーを取得
   */
  async getCurrentStaffUser(): Promise<StaffUser | null> {
    const client = getSupabaseClient() || supabase;

    if (isSupabaseConfigured() && client) {
      try {
        const { data: { session }, error } = await client.auth.getSession();
        if (error) {
          console.warn('[authService] getSession returned error:', error);
          const errorMsg = String(error.message || error).toLowerCase();
          const isNetworkError =
            errorMsg.includes('network') ||
            errorMsg.includes('failed to fetch') ||
            errorMsg.includes('timeout') ||
            errorMsg.includes('abort');
          if (isNetworkError) {
            // 一時的通信障害時はキャッシュセッションを破棄せず保持
            return readAuthSession();
          }
          removeAuthSession();
          return null;
        }

        if (session?.user) {
          const user = session.user;

          // public.staff_users テーブルから実際の役職・権限（admin/staff/view_only）を取得
          try {
            const { data: profile, error: pError } = await client
              .from('staff_users')
              .select('name, role, title')
              .eq('auth_user_id', user.id)
              .maybeSingle();

            if (pError) {
              console.warn('[authService] Could not fetch staff profile due to DB/network error:', pError);
              const pErrorMsg = String(pError.message || pError).toLowerCase();
              const isNetErr =
                pErrorMsg.includes('fetch') ||
                pErrorMsg.includes('network') ||
                pErrorMsg.includes('timeout');
              if (isNetErr) {
                // 一時的な通信障害時は既存のキャッシュセッションを安全に返却（勝手に消去しない）
                const cached = readAuthSession();
                if (cached && cached.id === user.id && ['admin', 'staff', 'view_only'].includes(cached.role)) {
                  return cached;
                }
              }
              // 権限確認ができない場合はアクセス不許可（フォールバックなし）
              return null;
            }

            // staff_users にレコードがない、またはロールが無効な場合は厳格にアクセス拒否（フォールバック禁止）
            if (!profile || !profile.role || !['admin', 'staff', 'view_only'].includes(profile.role)) {
              console.warn('[authService] User not registered in staff_users or invalid role:', user.id);
              removeAuthSession();
              return null;
            }

            const staffRole = profile.role as 'admin' | 'staff' | 'view_only';
            const staffName = profile.name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'スタッフ';

            const staffUser: StaffUser = {
              id: user.id,
              email: user.email || '',
              name: staffName,
              role: staffRole,
            };

            writeAuthSession(staffUser);
            return staffUser;
          } catch (e: any) {
            console.warn('[authService] Unexpected error querying staff_users:', e);
            const isNet =
              String(e?.message || e).toLowerCase().includes('network') ||
              String(e?.message || e).toLowerCase().includes('failed to fetch');
            if (isNet) {
              const cached = readAuthSession();
              if (cached && cached.id === user.id && ['admin', 'staff', 'view_only'].includes(cached.role)) {
                return cached;
              }
            }
            return null;
          }
        } else {
          // 明確にセッションが存在しない（未ログイン）場合
          removeAuthSession();
          return null;
        }
      } catch (e: any) {
        console.warn('[authService] Failed to get Supabase session:', e);
        const isNet =
          String(e?.message || e).toLowerCase().includes('network') ||
          String(e?.message || e).toLowerCase().includes('failed to fetch');
        if (isNet) {
          return readAuthSession();
        }
        removeAuthSession();
        return null;
      }
    }

    // ローカルセッションフォールバック (Supabase未設定のローカル環境)
    if (!isSupabaseConfigured()) {
      return readAuthSession();
    }

    return null;
  },

  /**
   * 現在のセッションのSupabaseアクセストークンを取得
   * サーバーサイドAPI (/api/*) の Authorization: Bearer ヘッダーに付与するために使用
   */
  async getAccessToken(): Promise<string | null> {
    const client = getSupabaseClient() || supabase;
    if (isSupabaseConfigured() && client) {
      try {
        const { data: { session }, error } = await client.auth.getSession();
        if (session && !error && session.access_token) {
          return session.access_token;
        }
      } catch (e) {
        console.warn('[authService] Failed to retrieve access_token from Supabase:', e);
      }
    }

    // ローカルスタッフセッション（またはフォールバック）
    const localUser = readAuthSession();
    if (localUser && localUser.role) {
      return `local-dev-token-${localUser.id}-${localUser.role}`;
    }

    // スタッフ管理画面の基本セッション（ローカル開発モード）
    return 'local-dev-token-staff-staff';
  },

  /**
   * スタッフの編集・保存権限を厳格に検証
   * 1. Supabase環境設定時は、実Supabase Auth sessionが必須
   * 2. session.user.id に紐づく public.staff_users の role が 'admin' または 'staff' であることを確認
   * 3. view_only または未認証の場合はエラーをスロー
   */
  async requireStaffEditorSession(): Promise<{
    userId: string;
    email: string;
    name: string;
    role: 'admin' | 'staff';
    isLocalOnly: boolean;
  }> {
    const client = getSupabaseClient() || supabase;
    const configured = isSupabaseConfigured();

    if (configured && client) {
      // 1. 実Supabase Auth sessionの取得と検証
      const { data: sessionData, error: sessionErr } = await client.auth.getSession();
      if (sessionErr || !sessionData?.session?.user) {
        throw new Error(
          'Supabaseスタッフ認証セッションが確認できないため、保存できません。再ログインしてください。'
        );
      }

      const user = sessionData.session.user;
      const authUserId = user.id;

      // 2. public.staff_users テーブルでの権限照会
      const { data: staffProfile, error: staffErr } = await client
        .from('staff_users')
        .select('name, role, title')
        .eq('auth_user_id', authUserId)
        .maybeSingle();

      if (staffErr) {
        console.error('[authService] Failed to check staff authority in staff_users:', staffErr);
        throw new Error(`スタッフ権限の確認に失敗しました: ${staffErr.message}`);
      }

      if (!staffProfile) {
        throw new Error(
          'スタッフ管理テーブル(staff_users)に登録されていないアカウントです。管理者にお問い合わせください。'
        );
      }

      if (staffProfile.role === 'view_only') {
        throw new Error(
          'このアカウントには患者データを変更する権限がありません。（閲覧専用アカウントのため、カルテや患者データの保存・更新はできません）'
        );
      }

      if (staffProfile.role !== 'admin' && staffProfile.role !== 'staff') {
        throw new Error(
          `スタッフ編集権限が不足しているため、更新できません。（現在のロール: ${staffProfile.role}）`
        );
      }

      return {
        userId: authUserId,
        email: user.email || '',
        name: staffProfile.name || user.user_metadata?.full_name || 'スタッフ',
        role: staffProfile.role as 'admin' | 'staff',
        isLocalOnly: false,
      };
    }

    // Supabaseが未設定のローカル専用環境（URL/Keyなし）
    const isProduction =
      typeof import.meta !== 'undefined' && Boolean(import.meta.env?.PROD);
    if (isProduction) {
      throw new Error(
        '本番環境ではSupabaseスタッフ認証が必須です。未接続またはセッション未確認の状態でのデータ保存は許可されていません。ログイン状態をご確認ください。'
      );
    }

    return {
      userId: 'local-staff',
      email: 'local@sakurai.clinic',
      name: '院長 桜井 (ローカル)',
      role: 'staff',
      isLocalOnly: true,
    };
  },

  /**
   * スタッフログイン（メールアドレス入力不要対応・Supabase Auth 連携）
   */
  async signInWithPassword(emailOrId: string, password: string): Promise<{
    user: StaffUser | null;
    error: string | null;
    requiresLoginId?: boolean;
  }> {
    const client = getSupabaseClient() || supabase;
    const trimmedInput = (emailOrId || '').trim();

    if (isSupabaseConfigured() && client) {
      try {
        const envDefaultEmail =
          (typeof import.meta !== 'undefined' && import.meta.env?.VITE_STAFF_LOGIN_EMAIL
            ? String(import.meta.env.VITE_STAFF_LOGIN_EMAIL).trim()
            : '') || '';
        const rememberedAccount = getRememberedStaffLoginId();
        const effectiveAccount = trimmedInput || envDefaultEmail || rememberedAccount;

        // メールアドレスが指定または記憶されていない場合・＠なしスタッフIDの場合は、サーバーAPI経由で解決してSupabaseセッションを確立
        if (!effectiveAccount || !effectiveAccount.includes('@')) {
          const { url, anonKey } = getSupabaseEnv();
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
          };
          if (url) headers['X-Supabase-Url'] = url;
          if (anonKey) headers['X-Supabase-Anon-Key'] = anonKey;

          const apiRes = await fetch('/api/staff-login', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              loginId: effectiveAccount || undefined,
              password,
            }),
          });

          const apiData = await apiRes.json().catch(() => ({}));
          if (!apiRes.ok) {
            return {
              user: null,
              error: apiData?.error || 'ログインに失敗しました。',
              requiresLoginId: apiData?.code === 'STAFF_LOGIN_ACCOUNT_REQUIRED',
            };
          }

          if (apiData?.session?.access_token && apiData?.session?.refresh_token) {
            await client.auth.setSession({
              access_token: apiData.session.access_token,
              refresh_token: apiData.session.refresh_token,
            });
          }

          const loggedInUser: StaffUser = apiData.user;
          if (trimmedInput) {
            saveRememberedStaffLoginId(trimmedInput);
          } else if (loggedInUser?.email) {
            saveRememberedStaffLoginId(loggedInUser.email);
          }
          writeAuthSession(loggedInUser);
          return { user: loggedInUser, error: null };
        }

        // メールアドレスが解決済みの場合はSupabase Authで直接サインイン
        const { data, error } = await client.auth.signInWithPassword({
          email: effectiveAccount,
          password,
        });

        if (error) {
          return { user: null, error: formatAuthErrorMessage(error) };
        }

        if (data.user) {
          // public.staff_users テーブルから実際の役職・権限を取得
          const { data: profile, error: pError } = await client
            .from('staff_users')
            .select('name, role, title')
            .eq('auth_user_id', data.user.id)
            .maybeSingle();

          if (pError) {
            console.warn('[authService] Failed to fetch staff profile on login:', pError);
            return {
              user: null,
              error: `スタッフ権限の確認中にエラーが発生しました: ${formatAuthErrorMessage(pError)}`,
            };
          }

          if (!profile || !profile.role || !['admin', 'staff', 'view_only'].includes(profile.role)) {
            console.warn('[authService] User not registered in staff_users on login:', data.user.id);
            return {
              user: null,
              error: 'スタッフ管理テーブル(staff_users)に登録されていないか、有効な役割が付与されていません。管理者に権限設定をご依頼ください。',
            };
          }

          const staffRole = profile.role as 'admin' | 'staff' | 'view_only';
          const staffName =
            profile.name ||
            data.user.user_metadata?.full_name ||
            effectiveAccount.split('@')[0] ||
            'スタッフ';

          const staffUser: StaffUser = {
            id: data.user.id,
            email: data.user.email || effectiveAccount,
            name: staffName,
            role: staffRole,
          };

          saveRememberedStaffLoginId(trimmedInput || effectiveAccount);
          writeAuthSession(staffUser);
          return { user: staffUser, error: null };
        }

        return { user: null, error: 'ユーザー情報の取得に失敗しました。' };
      } catch (err: any) {
        return { user: null, error: formatAuthErrorMessage(err) };
      }
    }

    // Supabaseが未設定の場合のローカル環境用フォールバック（メール入力不要）
    if (password.length >= 6) {
      const demoUser: StaffUser = {
        id: `staff-local-${Date.now()}`,
        email: trimmedInput || 'staff@sakurai.clinic',
        name: '院長 桜井 (ローカル)',
        role: 'staff',
      };
      writeAuthSession(demoUser);
      return { user: demoUser, error: null };
    }

    return {
      user: null,
      error: 'Supabase未設定時のローカルログインには6文字以上のパスワードを入力してください。',
    };
  },

  /**
   * スタッフログアウト
   */
  async signOut(): Promise<void> {
    const client = getSupabaseClient() || supabase;

    if (isSupabaseConfigured() && client) {
      try {
        await client.auth.signOut();
      } catch (e) {
        console.warn('[authService] Supabase sign out error:', e);
      }
    }

    removeAuthSession();
  },

  /**
   * 認証状態の変更リスナー
   */
  onAuthStateChange(callback: (user: StaffUser | null) => void): () => void {
    const client = getSupabaseClient() || supabase;

    if (isSupabaseConfigured() && client) {
      const {
        data: { subscription },
      } = client.auth.onAuthStateChange(async (_event, session) => {
        if (session?.user) {
          // staff_users の権限を厳格に照合してコールバック
          const staffUser = await authService.getCurrentStaffUser();
          callback(staffUser);
        } else {
          // セッション切断
          removeAuthSession();
          callback(null);
        }
      });

      return () => {
        subscription.unsubscribe();
      };
    }

    // Supabase未接続時は空のクリーンアップ関数を返す
    return () => {};
  },
};
