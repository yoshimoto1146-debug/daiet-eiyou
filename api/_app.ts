import crypto from 'crypto';
import express, { Request, Response, NextFunction } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Node.js 組み込み .env ファイル読み込み（ローカル起動時）
if (typeof (process as any).loadEnvFile === 'function') {
  try {
    (process as any).loadEnvFile();
  } catch {}
}

function normalizeSupabaseUrl(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
  if (!cleaned) return '';

  try {
    const parsed = new URL(cleaned);
    if (
      parsed.hostname.endsWith('.supabase.co') ||
      parsed.hostname.endsWith('.supabase.in') ||
      parsed.pathname === '/' ||
      /^\/(rest|auth|storage|functions|realtime)(\/|$)/i.test(parsed.pathname)
    ) {
      return parsed.origin;
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return cleaned.replace(/\/+$/, '');
  }
}

function normalizeSupabaseAnonKey(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

// Supabase クライアント初期化（サーバーサイド検証用・anon key使用、service_role不使用）
const supabaseUrl = normalizeSupabaseUrl(
  process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
);
const supabaseAnonKey = normalizeSupabaseAnonKey(
  process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
);

const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('https://') &&
    !supabaseUrl.includes('placeholder') &&
    !supabaseUrl.includes('your-project') &&
    !supabaseUrl.includes('supabase.com/dashboard') &&
    supabaseAnonKey.length > 20
);

const serverSupabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : null;

/**
 * 簡易インメモリ・レート制限機構
 * ユーザーIDまたはIPごとに1分間あたりのリクエスト数をカウント
 * ※サーバーレス環境や再起動時にはインスタンス単位でリセットされます
 */
interface RateLimitRecord {
  count: number;
  resetTime: number;
}
const rateLimitMap = new Map<string, RateLimitRecord>();

function checkRateLimit(
  key: string,
  limit = 15,
  windowMs = 60000
): { allowed: boolean; remaining: number } {
  const now = Date.now();

  // 期限切れレコードのインラインクリーンアップ（サーバーレス環境でも安全に動作）
  if (rateLimitMap.size > 200) {
    for (const [k, rec] of rateLimitMap.entries()) {
      if (now > rec.resetTime) {
        rateLimitMap.delete(k);
      }
    }
  }

  const record = rateLimitMap.get(key);

  if (!record || now > record.resetTime) {
    rateLimitMap.set(key, { count: 1, resetTime: now + windowMs });
    return { allowed: true, remaining: limit - 1 };
  }

  if (record.count >= limit) {
    return { allowed: false, remaining: 0 };
  }

  record.count += 1;
  return { allowed: true, remaining: limit - record.count };
}

export type SupabaseClientFactory = (
  url: string,
  anonKey: string,
  options?: any
) => SupabaseClient;

export interface ApiAppOptions {
  supabaseClientFactory?: SupabaseClientFactory;
}

export function isProductionRuntime(): boolean {
  return (
    process.env.VERCEL === '1' ||
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL_ENV === 'production'
  );
}

function isValidSupabaseConfig(url: string, anonKey: string): boolean {
  return Boolean(
    url &&
      anonKey &&
      url.startsWith('https://') &&
      !url.includes('placeholder') &&
      !url.includes('your-project') &&
      !url.includes('supabase.com/dashboard') &&
      anonKey.length > 20
  );
}

/**
 * サーバー側スタッフ認証・権限検証ミドルウェア
 */
export function createVerifyStaffAuthMiddleware(options?: ApiAppOptions) {
  const clientFactory: SupabaseClientFactory =
    options?.supabaseClientFactory ||
    ((url: string, anonKey: string, clientOpts?: any) => createClient(url, anonKey, clientOpts));

  return async function verifyStaffAuthMiddleware(req: Request, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        code: 'STAFF_AUTH_HEADER_MISSING',
        error: '認証ヘッダー（Authorization: Bearer <token>）が見つかりません。スタッフログインが必要です。',
      });
    }

    const token = authHeader.substring(7).trim();
    if (!token) {
      return res.status(401).json({
        code: 'STAFF_TOKEN_EMPTY',
        error: 'アクセストークンが空です。再度ログインしてください。',
      });
    }

    const isProd = isProductionRuntime();

    // 本番環境では開発用トークン（local-dev-token-）を即座に全面拒否
    if (isProd && token.startsWith('local-dev-token-')) {
      return res.status(401).json({
        code: 'LOCAL_DEV_TOKEN_NOT_ALLOWED',
        error: '本番環境では開発用トークンによる認証は許可されていません。スタッフアカウントでログインしてください。',
      });
    }

    // 1. Supabaseクライアント構築（本番環境ではサーバー側環境変数のみ信頼）
    const envUrl = normalizeSupabaseUrl(
      process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || ''
    );
    const envAnonKey = normalizeSupabaseAnonKey(
      process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ''
    );

    let activeSupabase: SupabaseClient | null = null;
    let activeSupabaseUrl = '';
    let activeSupabaseAnonKey = '';

    if (isValidSupabaseConfig(envUrl, envAnonKey)) {
      activeSupabaseUrl = envUrl;
      activeSupabaseAnonKey = envAnonKey;
      if (!options?.supabaseClientFactory && envUrl === supabaseUrl && envAnonKey === supabaseAnonKey && serverSupabase) {
        activeSupabase = serverSupabase;
      } else {
        try {
          activeSupabase = clientFactory(envUrl, envAnonKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
        } catch (initErr) {
          console.warn('[server:auth] Failed to initialize Supabase client from env:', initErr);
        }
      }
    } else if (!isProd) {
      // 非本番（ローカル開発・テスト）のみリクエストヘッダーからの動的設定を許可
      const clientUrl = normalizeSupabaseUrl(req.headers['x-supabase-url'] || envUrl);
      const clientAnonKey = normalizeSupabaseAnonKey(
        req.headers['x-supabase-anon-key'] || envAnonKey
      );
      if (isValidSupabaseConfig(clientUrl, clientAnonKey)) {
        try {
          activeSupabase = clientFactory(clientUrl, clientAnonKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          activeSupabaseUrl = clientUrl;
          activeSupabaseAnonKey = clientAnonKey;
        } catch (initErr) {
          console.warn('[server:auth] Failed to initialize dynamic Supabase client:', initErr);
        }
      }
    }

    if (isProd && (!activeSupabase || !activeSupabaseUrl || !activeSupabaseAnonKey)) {
      return res.status(503).json({
        code: 'SUPABASE_AUTH_NOT_CONFIGURED',
        error: '本番環境でSupabase認証設定が確認できないため、リクエストを拒否しました。',
      });
    }

    // 非本番で local-dev-token- を使用する場合は既存のローカル開発動作を維持
    if (activeSupabase && activeSupabaseUrl && activeSupabaseAnonKey && !( !isProd && token.startsWith('local-dev-token-') )) {
      let userData: any = null;
      let userError: any = null;
      try {
        const result = await activeSupabase.auth.getUser(token);
        userData = result?.data;
        userError = result?.error;
      } catch (err: any) {
        if (isProd) {
          return res.status(503).json({
            code: 'SUPABASE_CONNECTION_ERROR',
            error: 'Supabase認証サーバーへの接続に失敗しました。しばらく時間をおいてから再度お試しください。',
          });
        }
        console.warn('[server:auth] Supabase token check warning in non-prod:', err?.message || err);
      }

      if (userError || !userData?.user) {
        if (isProd) {
          return res.status(401).json({
            code: 'SUPABASE_TOKEN_VERIFICATION_FAILED',
            error: '有効なスタッフ認証トークンではありません。再度ログインしてください。',
          });
        }
      } else {
        const verifiedUserId = userData.user.id;

        let staffProfile: any = null;
        let staffProfileError: any = null;
        try {
          const userScopedClient = clientFactory(activeSupabaseUrl, activeSupabaseAnonKey, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: {
              headers: {
                Authorization: `Bearer ${token}`,
              },
            },
          });

          const profileRes = await userScopedClient
            .from('staff_users')
            .select('name, role, title')
            .eq('auth_user_id', verifiedUserId)
            .maybeSingle();
          staffProfile = profileRes?.data;
          staffProfileError = profileRes?.error;
        } catch (profileEx: any) {
          staffProfileError = profileEx;
        }

        if (staffProfileError) {
          return res.status(503).json({
            code: 'STAFF_PROFILE_QUERY_FAILED',
            error: 'スタッフ権限の確認中にSupabase接続エラーが発生しました。',
          });
        }

        if (!staffProfile || !staffProfile.role) {
          return res.status(403).json({
            code: 'STAFF_USER_NOT_AUTHORIZED',
            error:
              '管理者によるスタッフ承認（staff_users登録）が完了していないため、AI機能を利用できません。',
          });
        }

        const role = staffProfile.role as string;

        if (role === 'view_only') {
          return res.status(403).json({
            code: 'STAFF_VIEW_ONLY_FORBIDDEN',
            error: '閲覧専用アカウントではAI食事分析・文章生成を実行できません。',
          });
        }

        if (role !== 'admin' && role !== 'staff') {
          return res.status(403).json({
            code: 'STAFF_ROLE_NOT_AUTHORIZED',
            error: `AI機能の利用権限がありません（現在のロール: ${role}）。`,
          });
        }

        const rateCheck = checkRateLimit(`user:${verifiedUserId}`, 15, 60000);
        if (!rateCheck.allowed) {
          return res.status(429).json({
            error: 'リクエスト頻度が高すぎます（1分間に最大15回まで）。しばらく時間をおいてから実行してください。',
          });
        }

        (req as any).staffUser = {
          userId: verifiedUserId,
          role,
          name: staffProfile.name || userData.user.user_metadata?.full_name || 'スタッフ',
        };
        return next();
      }
    }

    // 本番環境では未署名JWTのBase64デコードや開発用トークンのフォールバックを完全に禁止
    if (isProd) {
      return res.status(401).json({
        code: 'SUPABASE_TOKEN_VERIFICATION_REQUIRED',
        error: '本番環境では有効なSupabase Authセッションによる認証が必須です。',
      });
    }

    // 2. 非本番環境専用フォールバック: Supabase JWT形式（Bearer eyJ...）のペイロード確認
    if (token.startsWith('eyJ') && token.includes('.')) {
      try {
        const jwtParts = token.split('.');
        if (jwtParts.length === 3) {
          const payloadJson = Buffer.from(jwtParts[1], 'base64url').toString('utf8');
          const payload = JSON.parse(payloadJson);

          if (payload.exp && typeof payload.exp === 'number' && payload.exp * 1000 < Date.now()) {
            return res.status(401).json({
              error: 'アクセストークンの有効期限が切れています。再度ログインしてください。',
            });
          }

          if (payload.aud && payload.aud !== 'authenticated') {
            return res.status(401).json({
              error: '有効なスタッフ認証トークンではありません（認証オーディエンス不一致）。',
            });
          }

          const role =
            payload.user_metadata?.role ||
            payload.app_metadata?.role ||
            'staff';

          if (role === 'view_only') {
            return res.status(403).json({
              error: '閲覧専用アカウントではAI食事分析・文章生成を実行できません。',
            });
          }

          if (role !== 'admin' && role !== 'staff') {
            return res.status(403).json({
              error: `AI機能の利用権限がありません（ロール: ${role}）。`,
            });
          }

          const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || 'local';
          const rateCheck = checkRateLimit(`jwt:${payload.sub || clientIp}`, 20, 60000);
          if (!rateCheck.allowed) {
            return res.status(429).json({
              error: 'リクエスト頻度が高すぎます。しばらく時間をおいてから実行してください。',
            });
          }

          (req as any).staffUser = {
            userId: payload.sub || 'supabase-staff',
            role,
            name: payload.user_metadata?.full_name || payload.email?.split('@')[0] || 'スタッフ',
          };
          return next();
        }
      } catch (jwtErr) {
        console.warn('[server:auth] JWT parsing failed:', jwtErr);
      }
    }

    // 3. 非本番環境専用フォールバック: ローカル開発・検証用トークン: local-dev-token-<id>-<role>
    if (token.startsWith('local-dev-token-')) {
      const tokenBody = token.replace('local-dev-token-', '');
      let role = 'staff';
      if (tokenBody.endsWith('-view_only') || tokenBody === 'view_only') {
        role = 'view_only';
      } else if (tokenBody.endsWith('-admin') || tokenBody === 'admin') {
        role = 'admin';
      } else if (tokenBody.endsWith('-staff') || tokenBody === 'staff') {
        role = 'staff';
      } else {
        const parts = token.split('-');
        role = parts[parts.length - 1];
      }

      if (role === 'view_only') {
        return res.status(403).json({
          error: '閲覧専用アカウントではAI食事分析・文章生成を実行できません。',
        });
      }

      if (role !== 'admin' && role !== 'staff') {
        return res.status(403).json({
          error: `AI機能の利用権限がありません（ロール: ${role}）。`,
        });
      }

      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || 'local';
      const rateCheck = checkRateLimit(`dev:${clientIp}`, 20, 60000);
      if (!rateCheck.allowed) {
        return res.status(429).json({
          error: 'リクエスト頻度が高すぎます。しばらく時間をおいてから実行してください。',
        });
      }

      (req as any).staffUser = {
        userId: 'local-staff',
        role,
        name: 'ローカルスタッフ',
      };
      return next();
    }

    return res.status(401).json({
      error: '有効なスタッフ認証トークンではありません。再度スタッフとしてログインしてください。',
    });
  };
}

const verifyStaffAuthMiddleware = createVerifyStaffAuthMiddleware();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Gemini API 側の一時的高負荷（503 UNAVAILABLE 等）の判定
 */
export function isTransientGeminiError(err: any): boolean {
  if (!err) return false;
  const status = err?.status ?? err?.statusCode ?? err?.error?.code;
  if (status === 503 || status === 429 || status === 502 || status === 504) {
    return true;
  }

  const errStatus = String(err?.error?.status || err?.code || '').toUpperCase();
  if (
    errStatus === 'UNAVAILABLE' ||
    errStatus === 'RESOURCE_EXHAUSTED' ||
    errStatus === 'DEADLINE_EXCEEDED' ||
    errStatus === 'ABORTED'
  ) {
    return true;
  }

  const msg = String(err?.message || err?.error?.message || '').toUpperCase();
  return (
    msg.includes('UNAVAILABLE') ||
    msg.includes('503') ||
    msg.includes('HIGH DEMAND') ||
    msg.includes('OVERLOADED') ||
    msg.includes('TRY AGAIN LATER') ||
    msg.includes('TEMPORARILY') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT')
  );
}

function getCandidateModels(preferHydrogenFirst: boolean): string[] {
  if (process.env.VERCEL === '1') {
    // Vercel公開環境では公開Gemini APIで安定稼働するモデルを優先し、フォールバックも用意
    return ['gemini-2.5-flash', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
  }
  return preferHydrogenFirst
    ? ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-2.5-flash']
    : ['gemini-2.5-flash', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
}

function normalizeModelConfig(model: string, config: any): any {
  if (model === 'gemini-4-hydrogen' && config && typeof config === 'object') {
    const { temperature: _t, topP: _p, topK: _k, ...rest } = config;
    return rest;
  }
  return config;
}

/**
 * モデルフォールバック＋一時的503/UNAVAILABLEに対する短い待機付き最大2回リトライ
 */
export async function generateContentWithFallback(
  ai: GoogleGenAI,
  params: {
    contents: any[];
    config: any;
    preferHydrogenFirst?: boolean;
    logTag?: string;
  }
) {
  const candidateModels = getCandidateModels(Boolean(params.preferHydrogenFirst));
  const tag = params.logTag || 'gemini';
  let lastError: any = null;
  let lastTransientError: any = null;
  const transientModels: string[] = [];

  // 初回パス: 各候補モデルを順番に試行（非一時的エラーは即次モデルへ、一時的503は記録して次モデルへ）
  for (const model of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: params.contents,
        config: normalizeModelConfig(model, params.config),
      });
      if (response && response.text) {
        return response;
      }
    } catch (err: any) {
      lastError = err;
      const transient = isTransientGeminiError(err);
      if (transient) {
        lastTransientError = err;
        transientModels.push(model);
      }
      console.warn(
        `[${tag}] Model ${model} failed (${transient ? 'transient' : 'non-transient'}):`,
        err?.message || err
      );
    }
  }

  // 一時的503（高負荷・UNAVAILABLE）が発生したモデルがある場合のみ、短い待機を挟んで最大2回再試行
  const retryDelaysMs = [900, 1800];
  if (transientModels.length > 0) {
    for (let retryIdx = 0; retryIdx < retryDelaysMs.length; retryIdx++) {
      const waitMs = retryDelaysMs[retryIdx];
      console.warn(
        `[${tag}] Transient Gemini 503/UNAVAILABLE detected. Retry ${retryIdx + 1}/2 after ${waitMs}ms...`
      );
      await sleep(waitMs);

      for (const model of transientModels) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: params.contents,
            config: normalizeModelConfig(model, params.config),
          });
          if (response && response.text) {
            return response;
          }
        } catch (err: any) {
          lastError = err;
          if (isTransientGeminiError(err)) {
            lastTransientError = err;
          }
          console.warn(
            `[${tag}] Retry ${retryIdx + 1}/2 model ${model} failed:`,
            err?.message || err
          );
        }
      }
    }
  }

  throw lastTransientError || lastError || new Error('AIモデルの呼び出しに失敗しました。');
}

function sendGeminiRouteError(res: Response, err: any, fallbackMessage: string) {
  if (isTransientGeminiError(err)) {
    return res.status(503).json({
      error:
        '現在Gemini AIモデルが高負荷（UNAVAILABLE）のため混み合っています。自動で最大2回再試行しましたが混雑が解消していないため、少し時間をおいて再度お試しください。',
      code: 'GEMINI_UNAVAILABLE',
      retryable: true,
    });
  }
  return res.status(500).json({ error: err?.message || fallbackMessage });
}

interface ClaimedPasscodeRecord {
  saltHex: string;
  hashHex: string;
  claimedAt: string;
}

function getConfiguredSharedPassword(): string {
  return String(process.env.STAFF_SHARED_PASSWORD ?? '')
    .replace(/^['"]+|['"]+$/g, '')
    .normalize('NFKC')
    .trim();
}

function hashPasscodeScrypt(normalizedPasscode: string): ClaimedPasscodeRecord {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(normalizedPasscode, salt, 64);
  return {
    saltHex: salt.toString('hex'),
    hashHex: derived.toString('hex'),
    claimedAt: new Date().toISOString(),
  };
}

function verifyPasscodeScrypt(normalizedPasscode: string, record: ClaimedPasscodeRecord): boolean {
  const salt = Buffer.from(record.saltHex, 'hex');
  const expected = Buffer.from(record.hashHex, 'hex');
  const actual = crypto.scryptSync(normalizedPasscode, salt, expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function createApiApp(options?: ApiAppOptions) {
  const app = express();
  let claimedPasscode: ClaimedPasscodeRecord | null = null;
  const authMiddleware = options?.supabaseClientFactory
    ? createVerifyStaffAuthMiddleware(options)
    : verifyStaffAuthMiddleware;
  const jsonParser = express.json({ limit: '10mb' });

  // Vercel Serverless Function 側で req.body が既にパース済みの場合でも安全に処理する
  app.use((req, res, next) => {
    if (req.body !== undefined && typeof req.body === 'object' && req.body !== null) {
      (req as any)._body = true;
      return next();
    }
    return jsonParser(req, res, next);
  });

  // ヘルスチェック用エンドポイント（環境切り分け用・秘密情報は返さない）
  app.get('/api/health', (_req, res) => {
    const envConfigured = Boolean(getConfiguredSharedPassword());
    const allowClaimBootstrap = process.env.VERCEL !== '1';
    const claimedConfigured = allowClaimBootstrap && Boolean(claimedPasscode);
    return res.json({
      ok: true,
      runtime: process.env.VERCEL === '1' ? 'vercel' : 'express',
      vercelEnv: process.env.VERCEL_ENV || null,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      staffSharedPasswordConfigured: envConfigured || claimedConfigured,
      staffSharedPasswordSetupRequired: !envConfigured && !claimedConfigured && allowClaimBootstrap,
      staffDefaultLoginConfigured: Boolean((process.env.STAFF_LOGIN_EMAIL || '').trim()),
      staffLoginPasswordConfigured: Boolean((process.env.STAFF_LOGIN_PASSWORD || '').trim()),
    });
  });

  // 初回共通パスワード設定エンドポイント（環境変数未設定のプレビュー用・1回限り実行後ロック）
  app.post('/api/staff-setup-password', (req, res) => {
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || 'local';
    const rateCheck = checkRateLimit(`staff-setup:${clientIp}`, 8, 60000);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        code: 'STAFF_SETUP_RATE_LIMITED',
        error: '試行回数が多すぎます。しばらく時間をおいてから再度お試しください。',
      });
    }

    if (process.env.VERCEL === '1') {
      return res.status(403).json({
        code: 'STAFF_SETUP_DISABLED_ON_VERCEL',
        error:
          'Vercel本番環境では、Vercel管理画面の環境変数 STAFF_SHARED_PASSWORD から設定してください。',
      });
    }

    if (getConfiguredSharedPassword() || claimedPasscode) {
      return res.status(409).json({
        code: 'PASSCODE_ALREADY_CONFIGURED',
        error: '共通パスワードはすでに設定済みです。通常のログインフォームからログインしてください。',
      });
    }

    const { password, confirmPassword } = req.body || {};
    const normalizedPassword =
      typeof password === 'string' ? password.normalize('NFKC').trim() : '';
    const normalizedConfirm =
      typeof confirmPassword === 'string' ? confirmPassword.normalize('NFKC').trim() : '';

    if (!normalizedPassword || normalizedPassword.length < 4 || normalizedPassword.length > 64) {
      return res.status(400).json({
        code: 'STAFF_SETUP_PASSWORD_INVALID',
        error: '共通パスワードは4〜64文字で入力してください。',
      });
    }

    if (confirmPassword !== undefined && normalizedPassword !== normalizedConfirm) {
      return res.status(400).json({
        code: 'STAFF_SETUP_PASSWORD_MISMATCH',
        error: '確認用パスワードが一致しません。',
      });
    }

    // 環境変数未設定かつ未請求であることを直前に再確認し、scryptハッシュをアトミックに保持
    if (getConfiguredSharedPassword() || claimedPasscode) {
      return res.status(409).json({
        code: 'PASSCODE_ALREADY_CONFIGURED',
        error: '共通パスワードはすでに設定済みです。',
      });
    }

    claimedPasscode = hashPasscodeScrypt(normalizedPassword);

    return res.status(201).json({
      ok: true,
      configured: true,
    });
  });

  // パスワード単体ログイン用エンドポイント（サーバー側で共通パスワード検証後にSupabase Authセッション発行 + staff_users検証）
  app.post('/api/staff-login', async (req, res) => {
    try {
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || 'local';
      const rateCheck = checkRateLimit(`staff-login:${clientIp}`, 12, 60000);
      if (!rateCheck.allowed) {
        return res.status(429).json({
          code: 'STAFF_LOGIN_RATE_LIMITED',
          error: 'ログイン試行回数が多すぎます。しばらく時間をおいてから再度お試しください。',
        });
      }

      const { password } = req.body || {};
      const trimmedPassword =
        typeof password === 'string' ? password.normalize('NFKC').trim() : '';
      if (!trimmedPassword) {
        return res.status(400).json({
          code: 'STAFF_PASSWORD_EMPTY',
          error: 'パスワードを入力してください。',
        });
      }

      const configuredSharedPassword = getConfiguredSharedPassword();
      let passwordMatched = false;

      if (configuredSharedPassword) {
        const inputBuf = Buffer.from(trimmedPassword, 'utf8');
        const expectedBuf = Buffer.from(configuredSharedPassword, 'utf8');
        passwordMatched =
          inputBuf.length === expectedBuf.length &&
          inputBuf.length > 0 &&
          crypto.timingSafeEqual(inputBuf, expectedBuf);
      } else if (process.env.VERCEL !== '1' && claimedPasscode) {
        passwordMatched = verifyPasscodeScrypt(trimmedPassword, claimedPasscode);
      } else if (process.env.VERCEL === '1') {
        return res.status(500).json({
          code: 'STAFF_SHARED_PASSWORD_NOT_CONFIGURED',
          error:
            'Vercel環境変数 STAFF_SHARED_PASSWORD が設定されていません。VercelのEnvironment Variablesに設定し、再デプロイしてください。',
        });
      } else {
        return res.status(428).json({
          code: 'STAFF_SHARED_PASSWORD_SETUP_REQUIRED',
          error:
            '共通パスワードの初期設定が必要です。画面の初期設定フォームから共通パスワードを登録してください。',
        });
      }

      if (!passwordMatched) {
        return res.status(401).json({
          code: 'STAFF_SHARED_PASSWORD_MISMATCH',
          error: '共通パスワードが正しくありません。',
        });
      }

      const isProd = isProductionRuntime();
      const clientUrl = isProd
        ? supabaseUrl
        : normalizeSupabaseUrl(req.headers['x-supabase-url'] || supabaseUrl);
      const clientAnonKey = isProd
        ? supabaseAnonKey
        : normalizeSupabaseAnonKey(req.headers['x-supabase-anon-key'] || supabaseAnonKey);
      const hasValidSupabase = isValidSupabaseConfig(clientUrl, clientAnonKey);

      if (!hasValidSupabase) {
        if (isProd) {
          return res.status(500).json({
            code: 'SUPABASE_CONFIG_MISSING',
            error:
              'SupabaseのURLまたはAnon Keyが正しく設定されていません。Project Settings > API の Project URL（https://〇〇〇.supabase.co）をご確認ください。',
          });
        }

        return res.json({
          localOnly: true,
          user: {
            id: 'staff-local-01',
            email: 'staff@sakurai.clinic',
            name: '院長 桜井 (ローカル)',
            role: 'staff',
          },
        });
      }

      const staffLoginEmail = String(process.env.STAFF_LOGIN_EMAIL || '')
        .trim()
        .replace(/^['"]+|['"]+$/g, '');

      if (!staffLoginEmail) {
        return res.status(500).json({
          code: 'STAFF_LOGIN_EMAIL_NOT_CONFIGURED',
          error:
            'サーバー環境変数 STAFF_LOGIN_EMAIL が設定されていません。Supabase Authに登録されたスタッフ用メールアドレスを設定してください。',
        });
      }

      const staffLoginPassword = String(process.env.STAFF_LOGIN_PASSWORD ?? '')
        .replace(/^['"]+|['"]+$/g, '')
        .trim();
      const effectiveSupabasePassword = staffLoginPassword || trimmedPassword;

      const authClient = createClient(clientUrl, clientAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const { data, error } = await authClient.auth.signInWithPassword({
        email: staffLoginEmail,
        password: effectiveSupabasePassword,
      });

      if (error || !data?.session || !data?.user) {
        const msg = error?.message || '';
        if (msg.includes('Email not confirmed')) {
          return res.status(401).json({
            code: 'SUPABASE_EMAIL_NOT_CONFIRMED',
            error: 'Supabase Authアカウントのメール確認が完了していません。Supabase側の設定をご確認ください。',
          });
        }
        return res.status(401).json({
          code: 'SUPABASE_AUTH_FAILED',
          error:
            '共通パスワードは一致しましたが、Supabase Authでのセッション発行に失敗しました。STAFF_LOGIN_EMAILおよびSTAFF_LOGIN_PASSWORDの設定をご確認ください。',
        });
      }

      // RLS検証のため、取得したアクセストークン付きクライアントで staff_users を確認
      const userScopedClient = createClient(clientUrl, clientAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          headers: {
            Authorization: `Bearer ${data.session.access_token}`,
          },
        },
      });

      const { data: profile, error: pError } = await userScopedClient
        .from('staff_users')
        .select('name, role, title')
        .eq('auth_user_id', data.user.id)
        .maybeSingle();

      if (pError) {
        return res.status(400).json({
          code: 'STAFF_PROFILE_QUERY_FAILED',
          error: `スタッフ権限の確認中にエラーが発生しました: ${pError.message}`,
        });
      }

      if (!profile || !profile.role || !['admin', 'staff', 'view_only'].includes(profile.role)) {
        return res.status(403).json({
          code: 'STAFF_USER_NOT_AUTHORIZED',
          error:
            'スタッフ管理テーブル(staff_users)に登録されていないか、有効な役割が付与されていません。',
        });
      }

      const staffRole = profile.role as 'admin' | 'staff' | 'view_only';
      const staffName =
        profile.name ||
        data.user.user_metadata?.full_name ||
        data.user.email?.split('@')[0] ||
        'スタッフ';

      return res.json({
        session: {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        },
        user: {
          id: data.user.id,
          email: data.user.email || staffLoginEmail,
          name: staffName,
          role: staffRole,
        },
      });
    } catch (err: any) {
      console.error('[/api/staff-login] Error:', err);
      return res.status(500).json({
        code: 'STAFF_LOGIN_INTERNAL_ERROR',
        error: err?.message || 'スタッフログイン処理中にエラーが発生しました。',
      });
    }
  });

  // API endpoint for meal analysis (テキストおよび画像対応)
  app.post('/api/analyze-meal', authMiddleware, async (req, res) => {
    try {
      const { mealText, mealQuantity, imageBase64, imageMimeType } = req.body || {};
      if (!mealText && !imageBase64) {
        return res.status(400).json({ error: '食事内容テキストまたは画像データを入力してください。' });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'GEMINI_API_KEY が設定されていません。' });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const SYSTEM_INSTRUCTION = `
あなたはサクラ整骨院のダイエット指導を支援するプロの管理栄養士です。
ユーザーから渡された食事の写真またはテキストのみを元に、朝食・昼食・夕食・間食などの料理名、食材、推定食事量（分量・目安）、各料理の個別栄養値および全体の推定カロリー・PFC（タンパク質・脂質・炭水化物）を客観的に推定してください。

【厳格な遵守ルール】
1. ダイエットの良し悪し、過不足、食べすぎ、改善アドバイスなどの定性的な評価・指導は一切含めないでください。
2. 純粋な料理名、推定食事量、料理別内訳（items）、内訳補足説明、推定栄養値（calories, protein, fat, carbs）のみを客観的に算出してください。
3. すべての栄養数値は0以上の正の数とし、NaNやnull、負数は出力しないでください。
4. 複数の料理が含まれる場合（例: 主食・主菜・副菜・汁物・セットメニュー等）は、必ず items 配列に1品ずつ分けて、料理名（dishName）・推定量（portion）・主な食材（ingredients）・calories・protein・fat・carbs を出力し、トップレベルの calories / protein / fat / carbs は items の合計値と一致させてください。
5. テキスト入力で食事量の指定がない場合は、「一般的な成人1人前」を基準に推定し、isStandardServingFallback を true、estimatedPortion にその旨を明記してください。
6. 食事写真から推定する場合も、写真だけでは正確な量（グラム数・油の量・味付け等）が分からない場合は、お皿や器のサイズ感から「一般的な標準量・成人1人前」を仮定して推定し、isStandardServingFallback を true にし、過度に正確な数値として断定せず目安である旨を estimatedPortion や description に簡潔に添えてください。
`;

      const contents: any[] = [];
      const trimmedQuantity =
        typeof mealQuantity === 'string' && mealQuantity.trim() ? mealQuantity.trim() : '';
      const isPhotoMode = Boolean(imageBase64);

      if (imageBase64) {
        const cleanBase64 =
          typeof imageBase64 === 'string'
            ? imageBase64.replace(/^data:image\/\w+;base64,/, '')
            : '';

        contents.push({
          inlineData: {
            mimeType: imageMimeType || 'image/jpeg',
            data: cleanBase64,
          },
        });
        const promptText =
          mealText && typeof mealText === 'string' && mealText.trim()
            ? `この食事写真（補足メモ: ${mealText.trim()}）から内容と量を推定し、確認できる全体の料理名（mealName）、全体の推定食事量（estimatedPortion：量が不明な場合は一般的な量を仮定した目安を記載）、料理ごとの内訳配列（items: 料理名・推定量・主な食材・カロリー・PFC）、合計の推定カロリーとPFC（タンパク質・脂質・炭水化物）を客観的に推定してください。写真だけでは正確な量が分からない部分は一般的な標準量を仮定し、目安としての補足説明（description）を付けてください。`
            : 'この食事写真から内容と量を推定し、確認できる全体の料理名（mealName）、全体の推定食事量（estimatedPortion：量が不明な場合は一般的な量を仮定した目安を記載）、料理ごとの内訳配列（items: 料理名・推定量・主な食材・カロリー・PFC）、合計の推定カロリーとPFC（タンパク質・脂質・炭水化物）を客観的に推定してください。写真だけでは正確な量が分からない部分は一般的な標準量を仮定し、目安としての補足説明（description）を付けてください。';
        contents.push(promptText);
      } else {
        const cleanedInput = String(mealText)
          .replace(/^(朝食|昼食|夕食|夜食|間食|朝|昼|夜)[:：\s]*/g, '')
          .trim();
        const quantityLine = trimmedQuantity
          ? `食事量・分量の指定: ${trimmedQuantity}`
          : '食事量・分量の指定: 未入力（食事内容に具体的な記載がない場合は「一般的な成人1人前」を基準に推定し、isStandardServingFallback を true にしてください）';
        contents.push(
          `食事内容（料理名・食材）: ${cleanedInput}\n${quantityLine}\n\n複数料理が含まれている場合は items 配列に料理ごとに分け、各料理の栄養値と全体の合計（calories, protein, fat, carbs）を出力してください。`
        );
      }

      const response = await generateContentWithFallback(ai, {
        contents,
        logTag: 'analyze-meal',
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0.0,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              mealName: {
                type: Type.STRING,
                description: '標準的な料理名・メニュー名（複数品ある場合は代表メニューまたは定食名・一覧名）',
              },
              estimatedPortion: {
                type: Type.STRING,
                description: '推定した全体の食事量・分量の目安（例: ご飯150g・焼き鮭1切れ・味噌汁1杯、または一般的な成人1人前相当）',
              },
              isStandardServingFallback: {
                type: Type.BOOLEAN,
                description: '量の指定がないため一般的な成人1人前を基準に推定した場合 true',
              },
              calories: {
                type: Type.NUMBER,
                description: '合計カロリー (kcal)。itemsがある場合はitemsのcalories合計と一致させる',
              },
              protein: {
                type: Type.NUMBER,
                description: '合計タンパク質 (g)。itemsがある場合はitemsのprotein合計と一致させる',
              },
              fat: {
                type: Type.NUMBER,
                description: '合計脂質 (g)。itemsがある場合はitemsのfat合計と一致させる',
              },
              carbs: {
                type: Type.NUMBER,
                description: '合計炭水化物 (g)。itemsがある場合はitemsのcarbs合計と一致させる',
              },
              description: {
                type: Type.STRING,
                description: '食材や調理法・算出根拠の簡潔な客観的補足説明',
              },
              items: {
                type: Type.ARRAY,
                description: '料理ごとの栄養内訳リスト（1品以上）',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    dishName: {
                      type: Type.STRING,
                      description: '個別の料理名',
                    },
                    portion: {
                      type: Type.STRING,
                      description: 'この料理の推定分量（例: 茶碗1杯 約150g、1切れ 約80g）',
                    },
                    ingredients: {
                      type: Type.STRING,
                      description: '確認または想定される主な食材（例: 白米、鮭、塩）',
                    },
                    calories: {
                      type: Type.NUMBER,
                      description: 'この料理の推定カロリー (kcal)',
                    },
                    protein: {
                      type: Type.NUMBER,
                      description: 'この料理の推定タンパク質 (g)',
                    },
                    fat: {
                      type: Type.NUMBER,
                      description: 'この料理の推定脂質 (g)',
                    },
                    carbs: {
                      type: Type.NUMBER,
                      description: 'この料理の推定炭水化物 (g)',
                    },
                  },
                  required: ['dishName', 'portion', 'calories', 'protein', 'fat', 'carbs'],
                },
              },
            },
            required: ['mealName', 'estimatedPortion', 'calories', 'protein', 'fat', 'carbs'],
          },
        },
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error('AIから応答を取得できませんでした。');
      }

      const parsedData = JSON.parse(responseText);

      if (
        !parsedData.mealName ||
        typeof parsedData.mealName !== 'string' ||
        !parsedData.mealName.trim()
      ) {
        return res.status(422).json({ error: 'AIから有効な料理名を取得できませんでした。' });
      }

      const sanitizeNum = (v: unknown): number | null => {
        if (typeof v !== 'number' || isNaN(v) || !isFinite(v) || v < 0) return null;
        return v;
      };

      const sanitizedItems: Array<{
        dishName: string;
        portion: string;
        ingredients?: string;
        calories: number;
        protein: number;
        fat: number;
        carbs: number;
      }> = [];

      if (Array.isArray(parsedData.items)) {
        for (const item of parsedData.items) {
          if (!item || typeof item.dishName !== 'string' || !item.dishName.trim()) {
            continue;
          }
          const iCal = sanitizeNum(item.calories);
          const iP = sanitizeNum(item.protein);
          const iF = sanitizeNum(item.fat);
          const iC = sanitizeNum(item.carbs);
          if (iCal === null || iP === null || iF === null || iC === null) {
            continue;
          }
          sanitizedItems.push({
            dishName: item.dishName.trim(),
            portion:
              typeof item.portion === 'string' && item.portion.trim()
                ? item.portion.trim()
                : '一般的な成人1人前相当',
            ingredients:
              typeof item.ingredients === 'string' && item.ingredients.trim()
                ? item.ingredients.trim()
                : undefined,
            calories: Math.round(iCal),
            protein: Math.round(iP * 10) / 10,
            fat: Math.round(iF * 10) / 10,
            carbs: Math.round(iC * 10) / 10,
          });
        }
      }

      let finalCalories = sanitizeNum(parsedData.calories);
      let finalProtein = sanitizeNum(parsedData.protein);
      let finalFat = sanitizeNum(parsedData.fat);
      let finalCarbs = sanitizeNum(parsedData.carbs);

      if (sanitizedItems.length > 0) {
        finalCalories = Math.round(sanitizedItems.reduce((sum, i) => sum + i.calories, 0));
        finalProtein = Math.round(sanitizedItems.reduce((sum, i) => sum + i.protein, 0) * 10) / 10;
        finalFat = Math.round(sanitizedItems.reduce((sum, i) => sum + i.fat, 0) * 10) / 10;
        finalCarbs = Math.round(sanitizedItems.reduce((sum, i) => sum + i.carbs, 0) * 10) / 10;
      }

      if (
        finalCalories === null ||
        finalProtein === null ||
        finalFat === null ||
        finalCarbs === null
      ) {
        return res.status(422).json({ error: 'AIから有効な栄養値（数値）を取得できませんでした。' });
      }

      const isStandardServingFallback =
        typeof parsedData.isStandardServingFallback === 'boolean'
          ? parsedData.isStandardServingFallback
          : !isPhotoMode && !trimmedQuantity;

      const estimatedPortion =
        typeof parsedData.estimatedPortion === 'string' && parsedData.estimatedPortion.trim()
          ? parsedData.estimatedPortion.trim()
          : isStandardServingFallback
          ? '一般的な成人1人前相当（標準基準で推定）'
          : sanitizedItems.length > 0
          ? sanitizedItems.map((i) => `${i.dishName}: ${i.portion}`).join('、')
          : '1人前相当（推定）';

      return res.json({
        mealName: parsedData.mealName.trim(),
        estimatedPortion,
        isStandardServingFallback,
        calories: Math.round(finalCalories),
        protein: Math.round(finalProtein * 10) / 10,
        fat: Math.round(finalFat * 10) / 10,
        carbs: Math.round(finalCarbs * 10) / 10,
        description:
          typeof parsedData.description === 'string' && parsedData.description.trim()
            ? parsedData.description.trim()
            : undefined,
        items: sanitizedItems.length > 0 ? sanitizedItems : undefined,
      });
    } catch (err: any) {
      console.error('Error analyzing meal:', err);
      return sendGeminiRouteError(res, err, 'AI分析中にエラーが発生しました。');
    }
  });

  // API endpoint for generating weekly meal advice text for staff guidance
  app.post('/api/generate-meal-advice', authMiddleware, async (req, res) => {
    try {
      const {
        period,
        summary,
        calorieAnalysis,
        pfcAnalysis,
        inBodyComparison,
        daysSummary,
        patientInfo,
        customStaffNote,
      } = req.body || {};

      if (!period || !summary || !calorieAnalysis || !pfcAnalysis) {
        return res.status(400).json({ error: '必要な分析データが不足しています。' });
      }

      if ((summary.validConfirmedDaysCount ?? 0) === 0 && (summary.confirmedMealsCount ?? 0) === 0) {
        return res.status(400).json({
          error: '対象期間内に確定済みの食事記録がないため、アドバイス文章を生成できません。',
        });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'GEMINI_API_KEY が設定されていません。' });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const SYSTEM_INSTRUCTION = `あなたはサクラ整骨院・クリニックで患者様のダイエット・食事指導を支援する管理栄養士・指導サポートAIです。
サクラ整骨院のダイエット指導は「ロジカルダイエット理論に基づくカロリー管理」を最優先とします。
スタッフが患者様へそのまま手渡し、またはLINE等のメッセージや面談で直接伝えるための「1週間の食事振り返りアドバイス文章」を作成してください。

【食事評価の優先順位（厳守）】
1. 1日の総摂取カロリー
2. 食事全体の量
3. 脂質の取り過ぎ
4. 炭水化物の量
5. 栄養バランス（野菜・汁物・偏りのなさ）
6. 継続できる食生活

【タンパク質を増やす指導の基本禁止（厳守）】
- タンパク質の摂取量を増やすことを目的とした指導は原則として禁止です。
- 以下のような提案は原則として行わないでください:
  ・「タンパク質をもっと増やしましょう」
  ・「毎食タンパク質を追加しましょう」
  ・「プロテインを飲みましょう」
  ・「高タンパクな食事に変えましょう」
- タンパク質やPFCバランスを食事指導の中心にしないでください（PFCやグラム数の専門解説は行わないでください）。
- アドバイスは、目標カロリーに対して「食事量（主食・おかず・脂質・間食など）をどう調整するか」を具体的に伝える内容にしてください。

【厳格な遵守ルール】
1. 計算や集計は行わないでください。提示された確定済みの数値（カロリー平均・目標・差分、記録日数、測定体重など）をそのまま正確に言及してください。数値を改変・推測・再計算してはいけません。
2. 否定的・批判的な表現は使わず、患者様の努力や継続を温かくねぎらい、前向きに続けられる寄り添ったトーン（丁寧で親身な敬語）にしてください。
3. 過度な医学的断定や疾患診断は避け、目標カロリーに合わせて日常の食事量や調理法を無理なく調整できる具体的な工夫を提案してください。
4. 個人名やIDなどの不要なプライバシー情報は含めず、「〇〇様」または「患者様」として自然に呼びかけてください。
5. スタッフが患者様に送信・印刷・手渡しできるよう、読みやすい構成（感謝・ねぎらい、カロリー振り返り、良かった点、食事量調整の実践アドバイス、応援の結び）に整えてください。`;

      let promptData = `【分析対象期間】: ${period.formattedPeriod || `${period.startDateStr} 〜 ${period.endDateStr}`}\n`;
      if (patientInfo) {
        const infoParts: string[] = [];
        if (patientInfo.age) infoParts.push(`年齢: ${patientInfo.age}歳`);
        if (patientInfo.gender) infoParts.push(`性別: ${patientInfo.gender === 'female' ? '女性' : patientInfo.gender === 'male' ? '男性' : 'その他'}`);
        if (infoParts.length > 0) promptData += `【対象者情報】: ${infoParts.join(', ')}\n`;

        if (patientInfo.geneticTest && patientInfo.geneticTest.status === 'tested') {
          promptData += `【参考・肥満遺伝子検査情報（体質傾向）】:\n・体質判定: ${patientInfo.geneticTest.typeLabel || patientInfo.geneticTest.type || '登録あり'}\n`;
          if (patientInfo.geneticTest.testedGene) promptData += `・検査対象遺伝子: ${patientInfo.geneticTest.testedGene}\n`;
          if (patientInfo.geneticTest.notes) promptData += `・スタッフ指導メモ: ${patientInfo.geneticTest.notes}\n`;
          promptData += `※注意: 遺伝子情報は体質傾向の参考情報です。医学的断定や過剰な食品禁止・極端な制限は行わず、日常で意識しやすい優しい助言として参考にしてください。\n`;
        }
      }
      promptData += `【記録実績】: 7日間中、食事記録あり ${summary.recordedDaysCount}日 / 未記録 ${summary.noRecordDaysCount}日（確定済み食事: ${summary.confirmedMealsCount}件、確認待ち: ${summary.pendingMealsCount}件）\n`;
      promptData += `【カロリー摂取状況（1日平均・指導の最優先指標）】:\n・目標カロリー: ${calorieAnalysis.formattedTargetCalories}\n・確定平均カロリー: ${calorieAnalysis.formattedAverageCalories}\n・目標との差: ${calorieAnalysis.formattedDiffAverageCalories}\n`;

      if (inBodyComparison?.hasInBodyData) {
        promptData += `【InBody体重測定記録】:\n・期間開始時測定: ${inBodyComparison.formattedStartWeight} (${inBodyComparison.startDateText ?? '開始時'})\n・期間終了時測定: ${inBodyComparison.formattedEndWeight} (${inBodyComparison.endDateText ?? '終了時'})\n・体重変化: ${inBodyComparison.formattedWeightDiff} (${inBodyComparison.note})\n`;
      } else {
        promptData += `【InBody体重測定記録】: 期間内のInBody測定記録なし（言及する場合は無理に触れず、食事面に集中してください）\n`;
      }

      if (Array.isArray(daysSummary) && daysSummary.length > 0) {
        promptData += `【各曜日の記録状況概要】:\n`;
        daysSummary.forEach((d: any) => {
          promptData += `・${d.formattedDate}: ${d.dayStatusText} (食事数: ${d.mealCount}件, 確定カロリー: ${d.formattedCalories || '—'})\n`;
        });
      }

      if (customStaffNote && typeof customStaffNote === 'string' && customStaffNote.trim()) {
        promptData += `【スタッフの指導方針・補足要望】:\n${customStaffNote.trim()}\n`;
      }

      promptData += `\n上記確定データに基づき、ロジカルダイエットの優先順位（1.総摂取カロリー→2.食事全体の量→3.脂質→4.炭水化物→5.栄養バランス→6.継続性）を守り、タンパク質を増やす提案やPFC中心の指導は行わず、目標カロリーに対して食事量をどう調整するかを具体的に伝える患者様向けアドバイス文章と要点（keyPoints）を作成してください。`;

      const response = await generateContentWithFallback(ai, {
        contents: [promptData],
        logTag: 'weekly-advice',
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0.5,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              advice: {
                type: Type.STRING,
                description: '患者様向けの丁寧で親身な1週間食事アドバイス文章全文（改行を含む段落構成）',
              },
              keyPoints: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'スタッフ・患者双方が一目で把握できる要点箇条書き（2〜3項目）',
              },
            },
            required: ['advice'],
          },
        },
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error('AIからアドバイス文章を取得できませんでした。');
      }

      const parsedData = JSON.parse(responseText);
      if (!parsedData.advice || typeof parsedData.advice !== 'string') {
        throw new Error('AIから有効なアドバイス文章を取得できませんでした。');
      }

      return res.json({
        advice: parsedData.advice,
        keyPoints: Array.isArray(parsedData.keyPoints) ? parsedData.keyPoints : [],
      });
    } catch (err: any) {
      console.error('Error generating meal advice:', err);
      return sendGeminiRouteError(res, err, 'AIアドバイス生成中にエラーが発生しました。');
    }
  });

  // API endpoint for generating daily meal advice (統一評価方針対応・毎日のAI食事アドバイス)
  app.post('/api/generate-daily-meal-advice', authMiddleware, async (req, res) => {
    try {
      const {
        targetDateStr,
        target,
        actual,
        weightBaselines,
        slotCalories,
        progress,
        weightProgressContext,
        comparison,
        mealSlots,
        confirmedMeals,
        patientInfo,
        customStaffNote,
      } = req.body || {};

      if (
        !targetDateStr ||
        typeof targetDateStr !== 'string' ||
        !target ||
        !actual ||
        !comparison ||
        !Array.isArray(confirmedMeals)
      ) {
        return res.status(400).json({ error: '毎日の食事分析に必要なデータが不足しています。' });
      }

      if (confirmedMeals.length === 0 || (actual.confirmedMealsCount ?? 0) === 0) {
        return res.status(400).json({
          error: '当日の確定済み食事記録がないため、毎日のAIアドバイスを生成できません。（未確定の記録は集計対象外です）',
        });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'GEMINI_API_KEY が設定されていません。' });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const isInProgress =
        Boolean(progress?.isInProgress) ||
        (actual.pendingMealsCount ?? 0) > 0 ||
        (Array.isArray(mealSlots?.unrecordedMainSlots) && mealSlots.unrecordedMainSlots.length > 0);
      const isDinnerOrSnackMissing =
        Boolean(progress?.isDinnerOrSnackMissing) ||
        !Array.isArray(mealSlots?.recordedConfirmedSlots) ||
        !mealSlots.recordedConfirmedSlots.includes('dinner') ||
        !mealSlots.recordedConfirmedSlots.includes('snack');

      const SYSTEM_INSTRUCTION = `あなたはサクラ整骨院でダイエット指導を担当する管理栄養士・指導サポートAIです。
サクラ整骨院のダイエット指導は、ロジカルダイエット理論に基づくカロリー管理を最優先とします。
提示された確定データのみを根拠として、毎日のAI食事アドバイスをJSON形式で作成してください。

【サクラ整骨院 統一評価方針（厳守）】
1. 数値の再計算・改変・推測は禁止です。提示された朝食・昼食・夕食・間食の推定カロリー、合計カロリー、目標カロリー（基本: 目標体重 × 34、個別確定時は確定値優先）、目標との差をそのまま正確に参照してください。
2. カロリー基準の区別（混同禁止）:
   - 「現在体重の基準カロリー ＝ 現在体重 × 34」
   - 「目標体重の基準カロリー ＝ 目標体重 × 34」
   - 「目標に向けたカロリー調整幅 ＝ 現在体重の基準カロリー − 目標体重の基準カロリー」
   ※カロリー調整幅は設定上の基準差分であり、実際の摂取カロリーや体重の減少量そのものではありません。絶対に混同しないでください。
3. 食事評価の優先順位（必ずこの優先順位で評価・助言する）:
   1. 1日の総摂取カロリー（最優先：目標カロリーに対して適正・不足・超過の傾向）
   2. 食事全体の量（主食・主菜・副菜全体のボリューム感・食べ方の量調整）
   3. 脂質の取り過ぎ（揚げ物、脂身の多い肉、油の多い調理、菓子・パン類の脂質など）
   4. 炭水化物の量（主食の大盛り・重ね食べ・甘い飲み物・麺＋ご飯など）
   5. 栄養バランス（野菜・汁物・彩りや偏りのなさ）
   6. 継続できる食生活（忙しい日や外食でも無理なく続けられる工夫）
4. タンパク質を増やす指導の基本禁止（厳守）:
   - タンパク質の摂取量を増やすことを目的とした指導は原則として禁止です。
   - 以下のような提案は原則として行わないでください:
     ・「タンパク質をもっと増やしましょう」
     ・「毎食タンパク質を追加しましょう」
     ・「プロテインを飲みましょう」
     ・「高タンパクな食事に変えましょう」
   - タンパク質やPFCバランスを食事指導の中心にしないでください。
   - 極端な糖質制限や極端な食事制限も勧めず、アドバイスは「目標カロリーに対して食事量（主食・おかず・脂質・間食など）をどう調整するか」を具体的に伝える内容にしてください。
5. 途中経過の評価ルール（厳守）:
   - 朝食のみ、朝・昼のみなど1日分が揃っていない場合、または確認待ちの記録がある場合は、必ず現時点の「途中経過」として評価してください。
   - 未入力の時間帯を 0 kcal として扱わないでください。
   - 夕食や間食が未入力の場合は、1日の総摂取カロリーが確定したような表現（例：「今日の総摂取量は〇〇kcalでした」「1日合計が不足で確定しました」等）を絶対に使わず、「確認できている食事の時点では〜」「残りの食事・間食を含めて〜」と表現してください。
6. 体重・体調に応じた調整:
   - 目標体重 × 34 は設定上の基準であり、実際の減量ペース・体調・活動量・空腹感に応じてスタッフが目標カロリーを見直せる目安を targetReviewComment に記載してください。
   - 体重が減らない等の理由で一律にさらに摂取カロリーを下げる提案は禁止です。まずは設定目標内での食事量・脂質の調整を優先し、空腹感や疲労・過度な減少がある場合は緩和検討を含めて助言してください。
7. 各フィールドの出力ルール:
   - goodPoints (⑦ 食事内容の良い点: 2〜4項目):
     優先順位1〜6に沿い、総摂取カロリーや食事量・脂質の抑え方・実際の料理名に触れて具体的に褒める（タンパク質摂取量を褒めたり増やす方向へ誘導しない）。
   - improvements (⑧ 改善すべき点: 2〜4項目):
     優先順位1〜6に沿い、目標カロリーに対して食事量・脂質・炭水化物・継続性をどう調整するかを具体的に述べる（タンパク質増加提案・プロテイン推奨・PFC中心指導・極端な制限は禁止）。途中経過時は「ここまでの流れを踏まえてこのあと食事量をどう調整したいか」とする。
   - nextMealAdvice:
     目標カロリーに対して次の食事の量・内容を無理なくどう調整するかの具体案（whatToEat: 2〜3項目、howMuchToAdjust: 2〜3項目、keyFocus: 1文）。プロテインや高タンパク食品の追加提案は行わない。
   - targetReviewComment (体重・体調に応じた見直し目安・スタッフ向け補足: 1〜2文):
     提示された体重推移・健康上の配慮事項・活動量と目標基準（現在基準・目標基準・調整幅）を踏まえ、このままの目標カロリー継続でよいか／スタッフが見直す場合の観点（一律減量はしない）を簡潔に示す。
   - patientMessageText (⑨ 本人に送るLINE用アドバイス):
     患者様へLINE等でそのまま送れる丁寧で前向きなメッセージ。タンパク質追加・プロテイン・PFC・脂質g数・基礎代謝などの指導や専門用語は使わず、誰が読んでもわかりやすく温かい言葉で「ここまでの良い点」「目標カロリーに向けた食事量調整のコツ」「次の食事に向けた応援」をまとめる。途中経過の場合は1日確定表現を絶対に使わない。患者の実名やIDは出力しない。`;

      const calStatusLabel =
        comparison.calories?.status === 'on_target'
          ? '適正'
          : comparison.calories?.status === 'under'
          ? '不足'
          : comparison.calories?.status === 'over'
          ? '超過'
          : '未判定';

      const breakfastLabel =
        slotCalories?.formattedBreakfast ||
        (confirmedMeals.some((m: any) => m.mealType === 'breakfast')
          ? `${confirmedMeals
              .filter((m: any) => m.mealType === 'breakfast')
              .reduce((s: number, m: any) => s + (Number(m.calories) || 0), 0)
              .toLocaleString()} kcal`
          : '未入力（0kcal扱いなし）');
      const lunchLabel =
        slotCalories?.formattedLunch ||
        (confirmedMeals.some((m: any) => m.mealType === 'lunch')
          ? `${confirmedMeals
              .filter((m: any) => m.mealType === 'lunch')
              .reduce((s: number, m: any) => s + (Number(m.calories) || 0), 0)
              .toLocaleString()} kcal`
          : '未入力（0kcal扱いなし）');
      const dinnerLabel =
        slotCalories?.formattedDinner ||
        (confirmedMeals.some((m: any) => m.mealType === 'dinner')
          ? `${confirmedMeals
              .filter((m: any) => m.mealType === 'dinner')
              .reduce((s: number, m: any) => s + (Number(m.calories) || 0), 0)
              .toLocaleString()} kcal`
          : '未入力（0kcal扱いなし）');
      const hasSnackSlot =
        slotCalories?.snack != null || confirmedMeals.some((m: any) => m.mealType === 'snack');
      const snackLabel = hasSnackSlot
        ? slotCalories?.formattedSnack ||
          `${confirmedMeals
            .filter((m: any) => m.mealType === 'snack')
            .reduce((s: number, m: any) => s + (Number(m.calories) || 0), 0)
            .toLocaleString()} kcal`
        : slotCalories?.pendingSlots?.includes('snack')
        ? '確認待ち（未確定のため集計除外）'
        : null;

      const totalLabel = isInProgress
        ? `${actual.formattedCalories}（途中経過・確定済み${actual.confirmedMealsCount}件のみ）`
        : isDinnerOrSnackMissing
        ? `${actual.formattedCalories}（確認済み食事の合計／間食入力なし）`
        : `${actual.formattedCalories}（確定済み1日合計）`;

      const targetDiffLabel = target.calories
        ? `${comparison.calories?.formattedDiff || '—'}（評価: ${calStatusLabel}${
            isInProgress ? '・途中経過' : isDinnerOrSnackMissing ? '・間食未入力' : ''
          }）`
        : '目標カロリー未設定';

      let promptData = `【分析対象日】: ${targetDateStr}\n`;
      promptData += `【目標摂取カロリー設定】: ${target.formattedCalories || '未設定'}（基準: ${target.sourceLabel || '標準計算値（目標体重×34）'}）\n`;

      if (weightBaselines) {
        promptData += `【体重に基づく基準カロリー参考値（※調整幅は実績摂取量や体重減少量ではない）】:\n`;
        promptData += `・現在体重の基準カロリー (現在体重×34): ${weightBaselines.formattedCurrentBaseline}${weightBaselines.currentWeightKg != null ? `（現在体重 ${weightBaselines.currentWeightKg}kg）` : ''}\n`;
        promptData += `・目標体重の基準カロリー (目標体重×34): ${weightBaselines.formattedTargetBaseline}${weightBaselines.targetWeightKg != null ? `（目標体重 ${weightBaselines.targetWeightKg}kg）` : ''}\n`;
        promptData += `・目標に向けたカロリー調整幅 (現在基準 − 目標基準): ${weightBaselines.formattedAdjustmentWidth}\n`;
      }

      if (weightProgressContext) {
        const wParts: string[] = [];
        if (weightProgressContext.initialWeightKg != null) {
          wParts.push(`開始時体重: ${weightProgressContext.initialWeightKg}kg`);
        }
        if (weightProgressContext.currentWeightKg != null) {
          wParts.push(`現在体重: ${weightProgressContext.currentWeightKg}kg`);
        }
        if (weightProgressContext.targetWeightKg != null) {
          wParts.push(`目標体重: ${weightProgressContext.targetWeightKg}kg`);
        }
        if (weightProgressContext.weightChangeFromStartKg != null) {
          wParts.push(
            `開始時からの変化: ${weightProgressContext.weightChangeFromStartKg > 0 ? '+' : ''}${weightProgressContext.weightChangeFromStartKg}kg`
          );
        }
        if (weightProgressContext.recentInBodyChangeKg != null && weightProgressContext.recentInBodyDaysSpan != null) {
          wParts.push(
            `直近InBody変化 (${weightProgressContext.recentInBodyDaysSpan}日間): ${weightProgressContext.recentInBodyChangeKg > 0 ? '+' : ''}${weightProgressContext.recentInBodyChangeKg}kg`
          );
        }
        if (weightProgressContext.activityLevel) {
          wParts.push(`活動量目安: ${weightProgressContext.activityLevel}`);
        }
        if (wParts.length > 0) {
          promptData += `【体重推移・体調コンテキスト（目標見直し判断用）】: ${wParts.join(' / ')}\n`;
        }
      }

      if (patientInfo) {
        const infoParts: string[] = [];
        if (patientInfo.age) infoParts.push(`年齢: ${patientInfo.age}歳`);
        if (patientInfo.gender) {
          infoParts.push(
            `性別: ${patientInfo.gender === 'female' ? '女性' : patientInfo.gender === 'male' ? '男性' : 'その他'}`
          );
        }
        if (Array.isArray(patientInfo.healthConsiderations) && patientInfo.healthConsiderations.length > 0) {
          infoParts.push(`健康上の配慮事項: ${patientInfo.healthConsiderations.join('、')}`);
        }
        if (infoParts.length > 0) promptData += `【対象者プロフィール】: ${infoParts.join(' / ')}\n`;

        if (patientInfo.geneticTest && patientInfo.geneticTest.status === 'tested') {
          promptData += `【参考・肥満遺伝子検査（体質傾向）】: ${patientInfo.geneticTest.typeLabel || patientInfo.geneticTest.type || '登録あり'}`;
          if (patientInfo.geneticTest.notes) {
            promptData += `（補足: ${patientInfo.geneticTest.notes}）`;
          }
          promptData += `\n※遺伝子情報は体質傾向の参考とし、過度な食品禁止や医学的断定は行わないでください。\n`;
        }
      }

      promptData += `\n【食事区分別の推定カロリー（未入力時間帯は0kcal扱い禁止）】:\n`;
      promptData += `・① 朝食: ${breakfastLabel}\n`;
      promptData += `・② 昼食: ${lunchLabel}\n`;
      promptData += `・③ 夕食: ${dinnerLabel}\n`;
      promptData += `・④ 間食: ${snackLabel ?? '記録なし（未入力）'}\n`;

      promptData += `\n【当日の確定済み摂取カロリー実績（確認待ち ${actual.pendingMealsCount ?? 0}件は除外済み）】:\n`;
      promptData += `・記録進捗: ${progress?.statusSummaryLabel || (isInProgress ? '途中経過（未入力の食事区分または確認待ちあり）' : '朝・昼・夕 確定済み')}\n`;
      if (isDinnerOrSnackMissing) {
        promptData += `※重要指示: 夕食または間食が未入力（あるいは未確定）のため、1日の総摂取カロリーが確定したかのような断定表現は絶対に使わず、途中経過・確認済み分のみとして扱ってください。\n`;
      }
      promptData += `・確定食事件数: ${actual.confirmedMealsCount}件\n`;
      promptData += `・⑤ 現在の確定済み摂取カロリー合計: ${totalLabel}\n`;
      promptData += `・⑥ 目標カロリーとの差 (現在−目標): ${targetDiffLabel}${comparison.calories?.achievementPercent != null ? `（目標比 ${comparison.calories.achievementPercent}%）` : ''}\n`;
      promptData += `・参考（内部評価用・患者向け文章に専門用語としては出さない）: 脂質実績 ${actual.formattedFat || '—'} / 炭水化物実績 ${actual.formattedCarbs || '—'}\n`;

      if (mealSlots) {
        const unrecorded =
          Array.isArray(mealSlots.unrecordedMainSlots) && mealSlots.unrecordedMainSlots.length > 0
            ? mealSlots.unrecordedMainSlots
                .map((s: string) => (s === 'breakfast' ? '朝食' : s === 'lunch' ? '昼食' : '夕食'))
                .join('・')
            : 'なし（朝・昼・夕の確定記録あり）';
        promptData += `・未入力の主食区分: ${unrecorded} / 次の食事アドバイスの想定対象: ${mealSlots.nextLikelyMealLabel || '次の食事'}\n`;
      }

      promptData += `\n【当日の確定済み食事一覧】:\n`;
      confirmedMeals.slice(0, 20).forEach((m: any, idx: number) => {
        const descPart = m.description ? ` / メモ: ${String(m.description).slice(0, 120)}` : '';
        promptData += `${idx + 1}. [${m.mealTypeLabel || m.mealType}] ${m.mealName}: ${m.calories}kcal（参考 F:${m.fat}g / C:${m.carbs}g）${descPart}\n`;
      });

      if (customStaffNote && typeof customStaffNote === 'string' && customStaffNote.trim()) {
        promptData += `\n【スタッフの重点指導メモ・体調や空腹感の共有】:\n${customStaffNote.trim().slice(0, 300)}\n`;
      }

      promptData += `\nサクラ整骨院の優先順位（1.総摂取カロリー→2.食事全体の量→3.脂質→4.炭水化物→5.栄養バランス→6.継続性）と途中経過ガードを厳守し、タンパク質を増やす指導やPFC中心の説明は行わず、目標カロリーに対して食事量をどう調整するかを具体的に伝える goodPoints・improvements・nextMealAdvice・targetReviewComment・patientMessageText（LINE用）を生成してください。`;

      const dailyAdviceConfig = {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            goodPoints: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '⑦ 食事内容の良い点（総カロリー・食事全体の量・脂質の抑え方・継続性など優先順位に沿って2〜4項目）',
            },
            improvements: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '⑧ 改善すべき点（目標カロリーに対する食事量・脂質・炭水化物・継続性の調整ポイントを2〜4項目。タンパク質追加提案は禁止）',
            },
            nextMealAdvice: {
              type: Type.OBJECT,
              properties: {
                whatToEat: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '目標カロリー内で無理なく選びやすい食事・メニュー調整案（2〜3項目。高タンパク食品の無理な推奨は禁止）',
                },
                howMuchToAdjust: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '目標カロリーに対して食事量（主食・おかず・脂質・間食など）をどう調整するかの具体目安（2〜3項目）',
                },
                keyFocus: {
                  type: Type.STRING,
                  description: '食事量の調整を無理なく継続するために意識するポイント（1文）',
                },
              },
              required: ['whatToEat', 'howMuchToAdjust', 'keyFocus'],
            },
            targetReviewComment: {
              type: Type.STRING,
              description: '体重変化ペース・体調・空腹感に応じたスタッフ向け目標カロリー見直し目安コメント（一律減量は提案しない）',
            },
            patientMessageText: {
              type: Type.STRING,
              description: '⑨ 本人に送るLINE用アドバイス（専門用語・タンパク質増加指導・PFC説明を使わず、目標カロリーに向けた食事量調整をわかりやすく前向きに伝える敬語メッセージ）',
            },
          },
          required: ['goodPoints', 'improvements', 'nextMealAdvice', 'targetReviewComment', 'patientMessageText'],
        },
      };

      const response = await generateContentWithFallback(ai, {
        contents: [promptData],
        config: dailyAdviceConfig,
        preferHydrogenFirst: true,
        logTag: 'daily-advice',
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error('AIから毎日の食事アドバイスを取得できませんでした。');
      }

      const parsedData = JSON.parse(responseText);
      if (
        !Array.isArray(parsedData.goodPoints) ||
        !Array.isArray(parsedData.improvements) ||
        !parsedData.nextMealAdvice ||
        typeof parsedData.patientMessageText !== 'string'
      ) {
        throw new Error('AIから有効な構造化アドバイスを取得できませんでした。');
      }

      return res.json({
        calorieBreakdownSummary: {
          breakfastLabel,
          lunchLabel,
          dinnerLabel,
          snackLabel,
          totalLabel,
          targetDiffLabel,
          isInProgress,
        },
        goodPoints: parsedData.goodPoints.filter((s: unknown) => typeof s === 'string' && s.trim()),
        improvements: parsedData.improvements.filter((s: unknown) => typeof s === 'string' && s.trim()),
        nextMealAdvice: {
          whatToEat: Array.isArray(parsedData.nextMealAdvice.whatToEat)
            ? parsedData.nextMealAdvice.whatToEat.filter((s: unknown) => typeof s === 'string' && s.trim())
            : [],
          howMuchToAdjust: Array.isArray(parsedData.nextMealAdvice.howMuchToAdjust)
            ? parsedData.nextMealAdvice.howMuchToAdjust.filter((s: unknown) => typeof s === 'string' && s.trim())
            : [],
          keyFocus:
            typeof parsedData.nextMealAdvice.keyFocus === 'string'
              ? parsedData.nextMealAdvice.keyFocus.trim()
              : '',
        },
        targetReviewComment:
          typeof parsedData.targetReviewComment === 'string' && parsedData.targetReviewComment.trim()
            ? parsedData.targetReviewComment.trim()
            : undefined,
        patientMessageText: parsedData.patientMessageText.trim(),
      });
    } catch (err: any) {
      console.error('Error generating daily meal advice:', err);
      return sendGeminiRouteError(
        res,
        err,
        '毎日のAI食事アドバイス生成中にエラーが発生しました。'
      );
    }
  });

  // API endpoint for analyzing InBody paper sheet photos (InBody測定用紙写真の自動読み取り)
  app.post('/api/analyze-inbody-sheet', authMiddleware, async (req, res) => {
    try {
      const { imageBase64, imageMimeType } = req.body || {};
      if (!imageBase64) {
        return res.status(400).json({ error: 'InBody測定用紙の写真データ（Base64）を入力してください。' });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'GEMINI_API_KEY が設定されていません。' });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const SYSTEM_INSTRUCTION = `あなたは整骨院・クリニックでInBody（体成分分析装置）測定結果用紙を正確に読み取る医療専門スタッフです。
提供されたInBody測定用紙の写真から、記載されている測定数値を正確かつ客観的に抽出し、JSON形式で返却してください。

【厳格な遵守ルール】
1. 用紙に目視で印字・記載されている数値のみを抽出してください。推測や架空の数値を創作してはいけません。
2. 読み取れない項目、用紙が切れて見えない項目は無理に埋めず、nullにしてください。
3. すべての測定数値は0以上の正の数としてください。負数やNaNは禁止です。
4. 抽出対象項目:
   - measuredAt: 測定日時（例: "2026-10-10 14:30" や "2026-10-10"）。用紙に記載がない場合はnull
   - weight: 体重 (kg)
   - skeletalMuscleMass: 骨格筋量 (kg)
   - bodyFatMass: 体脂肪量 (kg)
   - bodyFatPercentage: 体脂肪率 (%)
   - bmr: 基礎代謝量 (kcal)
   - totalBodyWater: 体水分量 (kg または L)
   - visceralFatLevel: 内臓脂肪レベル（整数 1〜20）
   - inBodyScore: InBody点数（整数 0〜100）
   - notes: 読み取り補足（例: "測定用紙から主要指標を検出しました" 等）
5. ダイエット指導や評価、医学的診断などの定性的な講評は一切含めないでください。純粋な測定数値の客観的抽出に徹してください。`;

      const cleanBase64 =
        typeof imageBase64 === 'string'
          ? imageBase64.replace(/^data:image\/\w+;base64,/, '')
          : '';

      const contents: any[] = [
        {
          inlineData: {
            mimeType: imageMimeType || 'image/jpeg',
            data: cleanBase64,
          },
        },
        'このInBody測定用紙の写真から、体重、骨格筋量、体脂肪量、体脂肪率、基礎代謝量、体水分量、内臓脂肪レベル、InBody点数、測定日時を正確に読み取ってください。',
      ];

      const response = await generateContentWithFallback(ai, {
        contents,
        logTag: 'analyze-inbody',
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0.0,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              measuredAt: {
                type: Type.STRING,
                description: '測定日時（用紙記載の YYYY-MM-DD または YYYY-MM-DD HH:mm 形式、不明な場合は空文字またはnull）',
              },
              weight: {
                type: Type.NUMBER,
                description: '体重 (kg)',
              },
              skeletalMuscleMass: {
                type: Type.NUMBER,
                description: '骨格筋量 (kg)',
              },
              bodyFatMass: {
                type: Type.NUMBER,
                description: '体脂肪量 (kg)',
              },
              bodyFatPercentage: {
                type: Type.NUMBER,
                description: '体脂肪率 (%)',
              },
              bmr: {
                type: Type.NUMBER,
                description: '基礎代謝量 (kcal)',
              },
              totalBodyWater: {
                type: Type.NUMBER,
                description: '体水分量 (kg または L)',
              },
              visceralFatLevel: {
                type: Type.NUMBER,
                description: '内臓脂肪レベル（整数値 1〜20）',
              },
              inBodyScore: {
                type: Type.NUMBER,
                description: 'InBody点数（整数値 0〜100）',
              },
              notes: {
                type: Type.STRING,
                description: '読み取り要約または補足説明',
              },
            },
          },
        },
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error('AIから応答を取得できませんでした。');
      }

      const raw = JSON.parse(responseText);

      const sanitizeNumber = (val: any, isInteger = false): number | null => {
        if (typeof val !== 'number' || isNaN(val) || !isFinite(val) || val < 0) {
          return null;
        }
        return isInteger ? Math.round(val) : Math.round(val * 10) / 10;
      };

      const sanitizeWithRange = (
        val: any,
        _min: number,
        _max: number,
        isInteger = false
      ): number | null => {
        const num = sanitizeNumber(val, isInteger);
        if (num === null) return null;
        return num;
      };

      const result = {
        measuredAt:
          typeof raw.measuredAt === 'string' && raw.measuredAt.trim() ? raw.measuredAt.trim() : null,
        weight: sanitizeWithRange(raw.weight, 20, 250),
        skeletalMuscleMass: sanitizeWithRange(raw.skeletalMuscleMass, 5, 80),
        bodyFatMass: sanitizeWithRange(raw.bodyFatMass, 1, 120),
        bodyFatPercentage: sanitizeWithRange(raw.bodyFatPercentage, 3, 70),
        bmr: sanitizeWithRange(raw.bmr, 500, 3500, true),
        totalBodyWater: sanitizeWithRange(raw.totalBodyWater, 10, 100),
        visceralFatLevel: sanitizeWithRange(raw.visceralFatLevel, 1, 20, true),
        inBodyScore: sanitizeWithRange(raw.inBodyScore, 0, 100, true),
        notes: typeof raw.notes === 'string' ? raw.notes.trim() : undefined,
      };

      return res.json(result);
    } catch (err: any) {
      console.error('Error analyzing InBody sheet:', err);
      return sendGeminiRouteError(res, err, 'InBody写真のAI解析中にエラーが発生しました。');
    }
  });

  return app;
}

const app = createApiApp();
export default app;
