import { getSupabaseClient, getSupabaseEnv, isSupabaseConfigured, supabase } from '../lib/supabase';

export interface StaffUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'staff' | 'view_only';
}

export interface PendingStaffApprovalInfo {
  authUserId: string;
  email: string;
  name: string;
  requiresEmailConfirmation?: boolean;
}

export interface StaffUserRecord {
  id: string;
  authUserId: string | null;
  name: string;
  email: string | null;
  role: 'admin' | 'staff' | 'view_only';
  title?: string | null;
  createdAt?: string;
}

const LOCAL_STAFF_SESSION_KEY = 'sakura_staff_auth_session';
const LEGACY_REMEMBERED_STAFF_LOGIN_KEY = 'sakura_staff_login_account';
const PENDING_STAFF_REGISTRATION_KEY = 'sakura_staff_pending_registration';
const memoryAuthStore: Record<string, string> = {};

function readPendingRegistration(): PendingStaffApprovalInfo | null {
  if (typeof window === 'undefined') {
    const mem = memoryAuthStore[PENDING_STAFF_REGISTRATION_KEY];
    return mem ? (JSON.parse(mem) as PendingStaffApprovalInfo) : null;
  }
  try {
    const raw = window.localStorage.getItem(PENDING_STAFF_REGISTRATION_KEY);
    return raw ? (JSON.parse(raw) as PendingStaffApprovalInfo) : null;
  } catch {
    return null;
  }
}

function writePendingRegistration(info: PendingStaffApprovalInfo): void {
  if (typeof window === 'undefined') {
    memoryAuthStore[PENDING_STAFF_REGISTRATION_KEY] = JSON.stringify(info);
    return;
  }
  try {
    window.localStorage.setItem(PENDING_STAFF_REGISTRATION_KEY, JSON.stringify(info));
  } catch {}
}

function clearPendingRegistration(): void {
  if (typeof window === 'undefined') {
    delete memoryAuthStore[PENDING_STAFF_REGISTRATION_KEY];
    return;
  }
  try {
    window.localStorage.removeItem(PENDING_STAFF_REGISTRATION_KEY);
  } catch {}
}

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
    delete memoryAuthStore[LEGACY_REMEMBERED_STAFF_LOGIN_KEY];
    delete memoryAuthStore[PENDING_STAFF_REGISTRATION_KEY];
    return;
  }
  try {
    window.localStorage.removeItem(LOCAL_STAFF_SESSION_KEY);
    window.localStorage.removeItem(LEGACY_REMEMBERED_STAFF_LOGIN_KEY);
    window.localStorage.removeItem(PENDING_STAFF_REGISTRATION_KEY);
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
    return 'Supabase Authの認証情報が一致しません。 [SUPABASE_AUTH_FAILED]';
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
   * スタッフログイン（パスワード単体入力・サーバー側共通パスワード検証＋Supabase Authセッション発行）
   */
  async signInWithPassword(password: string): Promise<{
    user: StaffUser | null;
    error: string | null;
  }> {
    const trimmedPassword = typeof password === 'string' ? password.trim() : '';
    if (!trimmedPassword) {
      return { user: null, error: 'パスワードを入力してください。 [STAFF_PASSWORD_EMPTY]' };
    }

    const client = getSupabaseClient() || supabase;
    const configured = isSupabaseConfigured();

    try {
      const { url, anonKey } = getSupabaseEnv();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (url) headers['X-Supabase-Url'] = url;
      if (anonKey) headers['X-Supabase-Anon-Key'] = anonKey;

      const apiEndpoint =
        typeof window !== 'undefined'
          ? '/api/staff-login'
          : `${(typeof process !== 'undefined' && process.env?.APP_URL) || 'http://127.0.0.1:3000'}/api/staff-login`;

      const apiRes = await fetch(apiEndpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ password: trimmedPassword }),
      });

      const apiData = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        const baseError = apiData?.error || 'ログインに失敗しました。';
        const errorCode =
          typeof apiData?.code === 'string' && apiData.code.trim() ? apiData.code.trim() : '';
        const displayError =
          errorCode && !baseError.includes(`[${errorCode}]`)
            ? `${baseError} [${errorCode}]`
            : baseError;
        return {
          user: null,
          error: displayError,
        };
      }

      if (configured && client) {
        if (!apiData?.session?.access_token || !apiData?.session?.refresh_token) {
          return {
            user: null,
            error:
              'Supabase Authセッションの確立に失敗しました。再度お試しください。 [SUPABASE_SESSION_MISSING]',
          };
        }

        const { error: setSessionError } = await client.auth.setSession({
          access_token: apiData.session.access_token,
          refresh_token: apiData.session.refresh_token,
        });

        if (setSessionError) {
          return {
            user: null,
            error: formatAuthErrorMessage(setSessionError),
          };
        }

        const loggedInUser = apiData?.user as StaffUser | undefined;
        if (!loggedInUser || !['admin', 'staff', 'view_only'].includes(loggedInUser.role)) {
          return {
            user: null,
            error:
              'スタッフ管理テーブル(staff_users)に登録されていないか、有効な役割が付与されていません。 [STAFF_USER_NOT_AUTHORIZED]',
          };
        }

        writeAuthSession(loggedInUser);
        return { user: loggedInUser, error: null };
      }

      // Supabase未設定時のローカル開発モード（サーバー側検証済みのセッションのみ許可）
      const isProduction =
        typeof import.meta !== 'undefined' && Boolean(import.meta.env?.PROD);
      if (isProduction) {
        return {
          user: null,
          error:
            '本番環境ではSupabase認証の設定が必要です。環境変数をご確認ください。 [SUPABASE_CONFIG_REQUIRED]',
        };
      }

      const localUser = apiData?.user as StaffUser | undefined;
      if (!localUser || !['admin', 'staff', 'view_only'].includes(localUser.role)) {
        return {
          user: null,
          error: 'スタッフセッションの確立に失敗しました。 [STAFF_LOCAL_SESSION_FAILED]',
        };
      }

      writeAuthSession(localUser);
      clearPendingRegistration();
      return { user: localUser, error: null };
    } catch (err: any) {
      return { user: null, error: formatAuthErrorMessage(err) };
    }
  },

  /**
   * スタッフ個人アカウントでのログイン（メールアドレス＋パスワード・次回以降セッション自動維持）
   */
  async signInWithEmailAndPassword(email: string, password: string): Promise<{
    user: StaffUser | null;
    pendingApproval?: boolean;
    pendingInfo?: PendingStaffApprovalInfo;
    error: string | null;
  }> {
    const trimmedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return { user: null, error: '有効なメールアドレスを入力してください。' };
    }
    if (!password || typeof password !== 'string') {
      return { user: null, error: 'パスワードを入力してください。' };
    }

    const client = getSupabaseClient() || supabase;
    if (!isSupabaseConfigured() || !client) {
      return {
        user: null,
        error: 'スタッフ個人ログインはSupabase接続設定済みの環境で利用できます。',
      };
    }

    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error || !data?.user) {
        return { user: null, error: formatAuthErrorMessage(error) };
      }

      const { data: profile, error: pError } = await client
        .from('staff_users')
        .select('name, role, title')
        .eq('auth_user_id', data.user.id)
        .maybeSingle();

      if (pError) {
        return {
          user: null,
          error: `スタッフ権限の確認中にエラーが発生しました: ${pError.message}`,
        };
      }

      if (!profile || !profile.role || !['admin', 'staff', 'view_only'].includes(profile.role)) {
        const pendingInfo: PendingStaffApprovalInfo = {
          authUserId: data.user.id,
          email: data.user.email || trimmedEmail,
          name: data.user.user_metadata?.full_name || trimmedEmail.split('@')[0] || 'スタッフ',
          requiresEmailConfirmation: false,
        };
        removeAuthSession();
        writePendingRegistration(pendingInfo);
        return {
          user: null,
          pendingApproval: true,
          pendingInfo,
          error:
            'このアカウントは現在「管理者承認待ち」です。承認が完了するまで患者データへはアクセスできません。 [STAFF_APPROVAL_PENDING]',
        };
      }

      const staffUser: StaffUser = {
        id: data.user.id,
        email: data.user.email || trimmedEmail,
        name:
          profile.name ||
          data.user.user_metadata?.full_name ||
          trimmedEmail.split('@')[0] ||
          'スタッフ',
        role: profile.role as 'admin' | 'staff' | 'view_only',
      };

      clearPendingRegistration();
      writeAuthSession(staffUser);
      return { user: staffUser, error: null };
    } catch (err: any) {
      return { user: null, error: formatAuthErrorMessage(err) };
    }
  },

  /**
   * スタッフ初回アカウント登録（サーバー側登録コード検証＋Supabase Authサインアップ）
   * ※RLS維持のため、登録直後は管理者承認待ち（staff_users未登録）状態となります。
   */
  async registerStaffAccount(params: {
    name: string;
    email: string;
    password: string;
    title?: string;
    registrationCode: string;
  }): Promise<{
    ok: boolean;
    pendingInfo?: PendingStaffApprovalInfo;
    error: string | null;
  }> {
    const trimmedName = (params.name || '').trim();
    const trimmedEmail = (params.email || '').trim().toLowerCase();
    const rawPassword = params.password || '';
    const trimmedTitle = (params.title || '').trim();
    const trimmedCode = (params.registrationCode || '').trim();

    if (!trimmedName) {
      return { ok: false, error: 'お名前を入力してください。' };
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return { ok: false, error: '有効なメールアドレスを入力してください。' };
    }
    if (rawPassword.length < 8) {
      return { ok: false, error: 'パスワードは8文字以上で入力してください。' };
    }
    if (!trimmedCode) {
      return { ok: false, error: 'スタッフ登録コードを入力してください。' };
    }

    const client = getSupabaseClient() || supabase;
    const configured = isSupabaseConfigured();

    try {
      const { url, anonKey } = getSupabaseEnv();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (url) headers['X-Supabase-Url'] = url;
      if (anonKey) headers['X-Supabase-Anon-Key'] = anonKey;

      const apiEndpoint =
        typeof window !== 'undefined'
          ? '/api/staff-register'
          : `${(typeof process !== 'undefined' && process.env?.APP_URL) || 'http://127.0.0.1:3000'}/api/staff-register`;

      const apiRes = await fetch(apiEndpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          password: rawPassword,
          title: trimmedTitle || undefined,
          registrationCode: trimmedCode,
        }),
      });

      const apiData = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        const baseError = apiData?.error || '初回登録に失敗しました。';
        const errorCode =
          typeof apiData?.code === 'string' && apiData.code.trim() ? apiData.code.trim() : '';
        return {
          ok: false,
          error:
            errorCode && !baseError.includes(`[${errorCode}]`)
              ? `${baseError} [${errorCode}]`
              : baseError,
        };
      }

      if (configured && client && apiData?.session?.access_token && apiData?.session?.refresh_token) {
        await client.auth.setSession({
          access_token: apiData.session.access_token,
          refresh_token: apiData.session.refresh_token,
        });
      }

      const pendingInfo: PendingStaffApprovalInfo = {
        authUserId: apiData.userId,
        email: apiData.email || trimmedEmail,
        name: apiData.name || trimmedName,
        requiresEmailConfirmation: Boolean(apiData.requiresEmailConfirmation),
      };

      removeAuthSession();
      writePendingRegistration(pendingInfo);
      return { ok: true, pendingInfo, error: null };
    } catch (err: any) {
      return { ok: false, error: formatAuthErrorMessage(err) };
    }
  },

  /**
   * 承認待ち状態（Supabase Auth済みだが staff_users 未登録）の情報を取得
   */
  async getPendingApprovalInfo(): Promise<PendingStaffApprovalInfo | null> {
    const client = getSupabaseClient() || supabase;
    if (isSupabaseConfigured() && client) {
      try {
        const {
          data: { session },
        } = await client.auth.getSession();
        if (session?.user) {
          const { data: profile, error } = await client
            .from('staff_users')
            .select('role')
            .eq('auth_user_id', session.user.id)
            .maybeSingle();

          if (!error && profile?.role && ['admin', 'staff', 'view_only'].includes(profile.role)) {
            clearPendingRegistration();
            return null;
          }

          const info: PendingStaffApprovalInfo = {
            authUserId: session.user.id,
            email: session.user.email || '',
            name:
              session.user.user_metadata?.full_name ||
              session.user.email?.split('@')[0] ||
              'スタッフ',
            requiresEmailConfirmation: false,
          };
          writePendingRegistration(info);
          return info;
        }
      } catch {}
    }

    return readPendingRegistration();
  },

  clearPendingApprovalInfo(): void {
    clearPendingRegistration();
  },

  /**
   * 管理者（admin）用：staff_users 一覧取得（既存RLS権限下で動作）
   */
  async listStaffUsers(): Promise<StaffUserRecord[]> {
    const client = getSupabaseClient() || supabase;
    if (!isSupabaseConfigured() || !client) {
      throw new Error('Supabase接続設定が必要です。');
    }

    const current = await authService.getCurrentStaffUser();
    if (!current || current.role !== 'admin') {
      throw new Error('この操作は管理者（admin）権限のみ実行できます。');
    }

    const { data, error } = await client
      .from('staff_users')
      .select('id, auth_user_id, name, email, role, title, created_at')
      .order('created_at', { ascending: true });

    if (error) {
      throw new Error(`スタッフ一覧の取得に失敗しました: ${error.message}`);
    }

    return (data || []).map((row: any) => ({
      id: row.id,
      authUserId: row.auth_user_id,
      name: row.name,
      email: row.email,
      role: row.role,
      title: row.title,
      createdAt: row.created_at,
    }));
  },

  /**
   * 管理者（admin）用：新規スタッフを staff_users へ登録（承認）
   */
  async approveStaffUser(params: {
    authUserId: string;
    name: string;
    email: string;
    role: 'admin' | 'staff' | 'view_only';
    title?: string;
  }): Promise<StaffUserRecord> {
    const client = getSupabaseClient() || supabase;
    if (!isSupabaseConfigured() || !client) {
      throw new Error('Supabase接続設定が必要です。');
    }

    const current = await authService.getCurrentStaffUser();
    if (!current || current.role !== 'admin') {
      throw new Error('スタッフ承認は管理者（admin）権限のみ実行できます。');
    }

    const trimmedUuid = (params.authUserId || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmedUuid)) {
      throw new Error('ユーザーID（auth_user_id）はUUID形式で入力してください。');
    }

    const trimmedName = (params.name || '').trim();
    const trimmedEmail = (params.email || '').trim().toLowerCase();
    if (!trimmedName) {
      throw new Error('スタッフ氏名を入力してください。');
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      throw new Error('メールアドレスを正しく入力してください。');
    }
    if (!['admin', 'staff', 'view_only'].includes(params.role)) {
      throw new Error('有効な権限（admin / staff / view_only）を選択してください。');
    }

    const { data, error } = await client
      .from('staff_users')
      .upsert(
        {
          auth_user_id: trimmedUuid,
          name: trimmedName,
          email: trimmedEmail,
          role: params.role,
          title: params.title?.trim() || null,
        },
        { onConflict: 'auth_user_id' }
      )
      .select('id, auth_user_id, name, email, role, title, created_at')
      .single();

    if (error || !data) {
      throw new Error(`スタッフ承認登録に失敗しました: ${error?.message || '不明なエラー'}`);
    }

    return {
      id: data.id,
      authUserId: data.auth_user_id,
      name: data.name,
      email: data.email,
      role: data.role,
      title: data.title,
      createdAt: data.created_at,
    };
  },

  /**
   * 管理者（admin）用：既存スタッフの権限（role）変更（自分自身のadmin降格を防止）
   */
  async updateStaffUserRole(
    staffRecordId: string,
    nextRole: 'admin' | 'staff' | 'view_only'
  ): Promise<void> {
    const client = getSupabaseClient() || supabase;
    if (!isSupabaseConfigured() || !client) {
      throw new Error('Supabase接続設定が必要です。');
    }

    const current = await authService.getCurrentStaffUser();
    if (!current || current.role !== 'admin') {
      throw new Error('権限の変更は管理者（admin）権限のみ実行できます。');
    }
    if (!['admin', 'staff', 'view_only'].includes(nextRole)) {
      throw new Error('無効な権限が指定されました。');
    }

    const { data: targetRow, error: fetchErr } = await client
      .from('staff_users')
      .select('id, auth_user_id')
      .eq('id', staffRecordId)
      .maybeSingle();

    if (fetchErr || !targetRow) {
      throw new Error('対象のスタッフが見つかりません。');
    }

    if (targetRow.auth_user_id === current.id && nextRole !== 'admin') {
      throw new Error('現在ログイン中の管理者自身の admin 権限を解除することはできません。');
    }

    const { error } = await client
      .from('staff_users')
      .update({ role: nextRole, updated_at: new Date().toISOString() })
      .eq('id', staffRecordId);

    if (error) {
      throw new Error(`権限の更新に失敗しました: ${error.message}`);
    }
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
