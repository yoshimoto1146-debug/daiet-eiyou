/**
 * tests/run-prod-auth-hardening-tests.ts
 *
 * 本番認証強化（verifyStaffAuthMiddleware）検証スイート
 * ※患者データ（patient-001等）や実DBへは一切アクセスせず、モックSupabaseクライアントで検証します。
 */

import http from 'http';
import { createApiApp, SupabaseClientFactory } from '../api/_app';

let passed = 0;
let total = 0;

function assert(condition: boolean, name: string, detail: string) {
  total++;
  if (condition) {
    passed++;
    console.log(`✅ [PASS] ${name}`);
    console.log(`     詳細: ${detail}`);
  } else {
    console.error(`❌ [FAIL] ${name}`);
    console.error(`     詳細: ${detail}`);
    process.exitCode = 1;
  }
}

function makeFakeUnsignedJwt(payload: Record<string, any>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.unsigned_sig`;
}

interface MockBehavior {
  mode: 'ok_admin' | 'ok_staff' | 'ok_view_only' | 'unregistered' | 'invalid_token' | 'auth_connect_error' | 'profile_db_error';
}

async function withServer(
  behavior: MockBehavior,
  fn: (baseUrl: string) => Promise<void>
) {
  const mockFactory: SupabaseClientFactory = (_url, _anonKey, opts) => {
    const token = opts?.global?.headers?.Authorization?.replace(/^Bearer\s+/i, '') || '';

    return {
      auth: {
        getUser: async (passedToken: string) => {
          if (behavior.mode === 'auth_connect_error') {
            throw new Error('ECONNREFUSED: Supabase auth unreachable');
          }
          if (behavior.mode === 'invalid_token' || passedToken.includes('unsigned')) {
            return { data: { user: null }, error: { message: 'invalid JWT: signature is invalid' } };
          }
          const uid =
            behavior.mode === 'ok_admin'
              ? 'uid-admin-test'
              : behavior.mode === 'ok_staff'
              ? 'uid-staff-test'
              : behavior.mode === 'ok_view_only'
              ? 'uid-viewonly-test'
              : 'uid-unregistered-test';

          return {
            data: {
              user: {
                id: uid,
                email: `${uid}@example.test`,
                user_metadata: { full_name: 'テストスタッフ' },
              },
            },
            error: null,
          };
        },
      },
      from: (_table: string) => ({
        select: (_cols: string) => ({
          eq: (_col: string, _val: string) => ({
            maybeSingle: async () => {
              if (!token) {
                return { data: null, error: { message: 'missing bearer header' } };
              }
              if (behavior.mode === 'profile_db_error') {
                return { data: null, error: { message: 'connection timeout to staff_users' } };
              }
              if (behavior.mode === 'unregistered') {
                return { data: null, error: null };
              }
              if (behavior.mode === 'ok_admin') {
                return { data: { name: '管理者テスト', role: 'admin', title: '院長' }, error: null };
              }
              if (behavior.mode === 'ok_staff') {
                return { data: { name: '指導スタッフテスト', role: 'staff', title: '管理栄養士' }, error: null };
              }
              if (behavior.mode === 'ok_view_only') {
                return { data: { name: '閲覧専用テスト', role: 'view_only', title: '受付' }, error: null };
              }
              return { data: null, error: null };
            },
          }),
        }),
      }),
    } as any;
  };

  const app = createApiApp({ supabaseClientFactory: mockFactory });
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function run() {
  const prevEnv = {
    VERCEL: process.env.VERCEL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    NODE_ENV: process.env.NODE_ENV,
    VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    STAFF_SHARED_PASSWORD: process.env.STAFF_SHARED_PASSWORD,
  };

  try {
    process.env.VITE_SUPABASE_URL = 'https://mock-project.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'anon_mock_key_length_over_twenty_characters_12345';
    delete process.env.GEMINI_API_KEY;

    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // 本番環境 (VERCEL='1') テスト
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'production';
    process.env.NODE_ENV = 'production';

    // 1. 有効なSupabase Authセッション + 登録済みadminがミドルウェア通過（/api/analyze-mealのバリデーション400まで到達＝認証許可）
    await withServer({ mode: 'ok_admin' }, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze-meal`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-supabase-jwt-admin',
        },
        body: JSON.stringify({}),
      });
      const data: any = await res.json();
      assert(
        res.status === 400 && String(data.error).includes('食事内容テキスト'),
        'Test 1: 本番・有効Supabaseセッション＋登録済みadminの認可通過',
        `status=${res.status}, body=${JSON.stringify(data)}`
      );
    });

    // 2. 有効なSupabase Authセッション + 登録済みstaffがミドルウェア通過
    await withServer({ mode: 'ok_staff' }, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/generate-meal-advice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-supabase-jwt-staff',
        },
        body: JSON.stringify({}),
      });
      const data: any = await res.json();
      assert(
        res.status === 400 && String(data.error).includes('必要な分析データ'),
        'Test 2: 本番・有効Supabaseセッション＋登録済みstaffの認可通過',
        `status=${res.status}, body=${JSON.stringify(data)}`
      );
    });

    // 3. view_only は編集・AI用APIで403拒否
    await withServer({ mode: 'ok_view_only' }, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze-meal`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-supabase-jwt-viewonly',
        },
        body: JSON.stringify({ mealText: '白米150g' }),
      });
      const data: any = await res.json();
      assert(
        res.status === 403 && data.code === 'STAFF_VIEW_ONLY_FORBIDDEN',
        'Test 3: 本番・view_onlyアカウントの403拒否',
        `status=${res.status}, code=${data.code}`
      );
    });

    // 4. 未署名JWTは本番で拒否される (Base64デコードフォールバック無効)
    await withServer({ mode: 'invalid_token' }, async (baseUrl) => {
      const unsignedJwt = makeFakeUnsignedJwt({
        sub: 'attacker-uid',
        aud: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 3600,
        user_metadata: { role: 'admin', full_name: 'Forged Admin' },
      });
      const res = await fetch(`${baseUrl}/api/analyze-meal`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${unsignedJwt}`,
        },
        body: JSON.stringify({ mealText: '白米150g' }),
      });
      const data: any = await res.json();
      assert(
        res.status === 401 && data.code === 'SUPABASE_TOKEN_VERIFICATION_FAILED',
        'Test 4: 本番・未署名JWTの401完全拒否',
        `status=${res.status}, code=${data.code}`
      );
    });

    // 5. local-dev-token- は本番 (VERCEL='1' と NODE_ENV='production' それぞれ) で拒否される
    await withServer({ mode: 'ok_admin' }, async (baseUrl) => {
      const resVercel = await fetch(`${baseUrl}/api/analyze-meal`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer local-dev-token-staff-admin',
        },
        body: JSON.stringify({ mealText: '白米150g' }),
      });
      const dataVercel: any = await resVercel.json();

      delete process.env.VERCEL;
      delete process.env.VERCEL_ENV;
      process.env.NODE_ENV = 'production';

      const resNodeProd = await fetch(`${baseUrl}/api/analyze-inbody-sheet`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer local-dev-token-staff-staff',
        },
        body: JSON.stringify({}),
      });
      const dataNodeProd: any = await resNodeProd.json();

      assert(
        resVercel.status === 401 &&
          dataVercel.code === 'LOCAL_DEV_TOKEN_NOT_ALLOWED' &&
          resNodeProd.status === 401 &&
          dataNodeProd.code === 'LOCAL_DEV_TOKEN_NOT_ALLOWED',
        'Test 5: 本番・local-dev-token-の401完全拒否（VERCEL=1 / NODE_ENV=production両方）',
        `vercelStatus=${resVercel.status}, nodeProdStatus=${resNodeProd.status}`
      );
    });

    // 6. Supabase接続エラー時（auth接続例外・staff_users照会エラー・設定未検出）は本番で必ず拒否される
    process.env.VERCEL = '1';
    process.env.NODE_ENV = 'production';

    await withServer({ mode: 'auth_connect_error' }, async (baseUrl) => {
      const unsignedJwt = makeFakeUnsignedJwt({
        sub: 'attacker-uid',
        aud: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 3600,
        user_metadata: { role: 'admin' },
      });
      const res = await fetch(`${baseUrl}/api/analyze-meal`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${unsignedJwt}`,
        },
        body: JSON.stringify({ mealText: '白米150g' }),
      });
      const data: any = await res.json();
      assert(
        res.status === 503 && data.code === 'SUPABASE_CONNECTION_ERROR',
        'Test 6-1: 本番・Supabase Auth接続エラー時の503拒否（JWTデコードへ逃げない）',
        `status=${res.status}, code=${data.code}`
      );
    });

    await withServer({ mode: 'profile_db_error' }, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/generate-daily-meal-advice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-supabase-jwt',
        },
        body: JSON.stringify({}),
      });
      const data: any = await res.json();
      assert(
        res.status === 503 && data.code === 'STAFF_PROFILE_QUERY_FAILED',
        'Test 6-2: 本番・staff_users照会エラー時の503拒否',
        `status=${res.status}, code=${data.code}`
      );
    });

    // ヘッダー偽装での本番バイパス不可検証（サーバー環境変数未設定時）
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    await withServer({ mode: 'ok_admin' }, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze-meal`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-supabase-jwt',
          'X-Supabase-Url': 'https://attacker.supabase.co',
          'X-Supabase-Anon-Key': 'attacker_fake_anon_key_over_20_chars',
        },
        body: JSON.stringify({ mealText: '白米150g' }),
      });
      const data: any = await res.json();
      assert(
        res.status === 503 && data.code === 'SUPABASE_AUTH_NOT_CONFIGURED',
        'Test 6-3: 本番・サーバー環境変数未設定時にX-Supabase-Urlヘッダー偽装を503拒否',
        `status=${res.status}, code=${data.code}`
      );
    });

    // 7. staff_users未登録ユーザーは403拒否
    process.env.VITE_SUPABASE_URL = 'https://mock-project.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'anon_mock_key_length_over_twenty_characters_12345';
    await withServer({ mode: 'unregistered' }, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze-meal`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-jwt-but-unapproved',
        },
        body: JSON.stringify({ mealText: '白米150g' }),
      });
      const data: any = await res.json();
      assert(
        res.status === 403 && data.code === 'STAFF_USER_NOT_AUTHORIZED',
        'Test 7: staff_users未登録ユーザーの403拒否',
        `status=${res.status}, code=${data.code}`
      );
    });

    // 8. 非本番（開発環境）では既存の開発動作（local-dev-token-のstaff許可、view_only拒否）を維持
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    process.env.NODE_ENV = 'development';
    await withServer({ mode: 'ok_admin' }, async (baseUrl) => {
      const resDevStaff = await fetch(`${baseUrl}/api/analyze-meal`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer local-dev-token-staff-staff',
        },
        body: JSON.stringify({}),
      });
      const resDevViewOnly = await fetch(`${baseUrl}/api/analyze-meal`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer local-dev-token-user99-view_only',
        },
        body: JSON.stringify({ mealText: '白米150g' }),
      });
      assert(
        resDevStaff.status === 400 && resDevViewOnly.status === 403,
        'Test 8: 非本番（開発環境）におけるlocal-dev-token既存動作の維持（staff許可 / view_only拒否）',
        `devStaff=${resDevStaff.status}, devViewOnly=${resDevViewOnly.status}`
      );
    });

    // 9. /api/staff-register 削除済み確認 & 共通パスワードの全角/半角正規化（NFKC）検証
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    process.env.STAFF_SHARED_PASSWORD = '0358';
    await withServer({ mode: 'ok_admin' }, async (baseUrl) => {
      const regRes = await fetch(`${baseUrl}/api/staff-register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'test' }),
      });
      const healthRes = await fetch(`${baseUrl}/api/health`);
      const healthData: any = await healthRes.json();

      const fullWidthLogin = await fetch(`${baseUrl}/api/staff-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: ' ０３５８ ' }),
      });
      const halfWidthLogin = await fetch(`${baseUrl}/api/staff-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '0358' }),
      });
      const wrongLogin = await fetch(`${baseUrl}/api/staff-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '9999' }),
      });

      assert(
        regRes.status === 404 &&
          !('staffRegistrationConfigured' in healthData) &&
          healthData.staffSharedPasswordConfigured === true &&
          fullWidthLogin.status === 200 &&
          halfWidthLogin.status === 200 &&
          wrongLogin.status === 401,
        'Test 9: /api/staff-register削除・/api/health整理・共通パス全角半角正規化ログイン',
        `reg=${regRes.status}, fullWidth=${fullWidthLogin.status}, halfWidth=${halfWidthLogin.status}, wrong=${wrongLogin.status}`
      );
    });

    // 10. 環境変数未設定時の初回セットアップ（scryptハッシュ保持・ロック・環境変数優先・Vercel拒否）
    delete process.env.STAFF_SHARED_PASSWORD;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    process.env.NODE_ENV = 'development';
    await withServer({ mode: 'ok_admin' }, async (baseUrl) => {
      const preHealthRes = await fetch(`${baseUrl}/api/health`);
      const preHealth: any = await preHealthRes.json();

      const preLoginRes = await fetch(`${baseUrl}/api/staff-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '0358' }),
      });
      const preLoginData: any = await preLoginRes.json();

      const setupRes = await fetch(`${baseUrl}/api/staff-setup-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '０３５８', confirmPassword: '0358' }),
      });

      const secondSetupRes = await fetch(`${baseUrl}/api/staff-setup-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '9999', confirmPassword: '9999' }),
      });

      const postLoginOk = await fetch(`${baseUrl}/api/staff-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '0358' }),
      });
      const postLoginBad = await fetch(`${baseUrl}/api/staff-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '9999' }),
      });

      // 環境変数が設定された場合は常に環境変数側が優先されること
      process.env.STAFF_SHARED_PASSWORD = 'override-env-password';
      const overrideOldRejected = await fetch(`${baseUrl}/api/staff-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '0358' }),
      });
      const overrideNewAccepted = await fetch(`${baseUrl}/api/staff-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'override-env-password' }),
      });

      process.env.VERCEL = '1';
      const vercelSetupBlocked = await fetch(`${baseUrl}/api/staff-setup-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '0358', confirmPassword: '0358' }),
      });

      assert(
        preHealth.staffSharedPasswordSetupRequired === true &&
          preLoginRes.status === 428 &&
          preLoginData.code === 'STAFF_SHARED_PASSWORD_SETUP_REQUIRED' &&
          setupRes.status === 201 &&
          secondSetupRes.status === 409 &&
          postLoginOk.status === 200 &&
          postLoginBad.status === 401 &&
          overrideOldRejected.status === 401 &&
          overrideNewAccepted.status === 200 &&
          vercelSetupBlocked.status === 403,
        'Test 10: 初回共通パスワードセットアップ（1回限り・ロック・環境変数優先・Vercel拒否）',
        `preLogin=${preLoginRes.status}, setup=${setupRes.status}, secondSetup=${secondSetupRes.status}, ok=${postLoginOk.status}, overrideOk=${overrideNewAccepted.status}, vercel=${vercelSetupBlocked.status}`
      );
    });

    console.log('\n====================================================');
    console.log(`本番認証強化テスト結果: ${passed} / ${total} 件 合格`);
    console.log('====================================================\n');
  } finally {
    if (prevEnv.VERCEL !== undefined) process.env.VERCEL = prevEnv.VERCEL;
    else delete process.env.VERCEL;
    if (prevEnv.VERCEL_ENV !== undefined) process.env.VERCEL_ENV = prevEnv.VERCEL_ENV;
    else delete process.env.VERCEL_ENV;
    if (prevEnv.NODE_ENV !== undefined) process.env.NODE_ENV = prevEnv.NODE_ENV;
    else delete process.env.NODE_ENV;
    if (prevEnv.VITE_SUPABASE_URL !== undefined) process.env.VITE_SUPABASE_URL = prevEnv.VITE_SUPABASE_URL;
    else delete process.env.VITE_SUPABASE_URL;
    if (prevEnv.VITE_SUPABASE_ANON_KEY !== undefined) process.env.VITE_SUPABASE_ANON_KEY = prevEnv.VITE_SUPABASE_ANON_KEY;
    else delete process.env.VITE_SUPABASE_ANON_KEY;
    if (prevEnv.GEMINI_API_KEY !== undefined) process.env.GEMINI_API_KEY = prevEnv.GEMINI_API_KEY;
    else delete process.env.GEMINI_API_KEY;
    if (prevEnv.STAFF_SHARED_PASSWORD !== undefined) process.env.STAFF_SHARED_PASSWORD = prevEnv.STAFF_SHARED_PASSWORD;
    else delete process.env.STAFF_SHARED_PASSWORD;
  }
}

run().catch((err) => {
  console.error('Test failed unexpectedly:', err);
  process.exitCode = 1;
});
