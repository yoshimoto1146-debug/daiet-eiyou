/**
 * サクラ整骨院 STEP 21 APIサーバー認証・権限検証・レート制限 自動検証スクリプト
 * 
 * ※Gemini APIは呼び出さず、HTTPリクエストによる認証拒否・認可・レート制限のみをテスト
 */

import http from 'http';

function makeRequest(
  path: string,
  headers: Record<string, string>,
  payload: any
): Promise<{ statusCode: number; body: any }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: 'localhost',
        port: 3000,
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          ...headers,
        },
      },
      (res) => {
        let rawBody = '';
        res.on('data', (chunk) => (rawBody += chunk));
        res.on('end', () => {
          let parsed: any = null;
          try {
            parsed = JSON.parse(rawBody);
          } catch {
            parsed = rawBody;
          }
          resolve({ statusCode: res.statusCode || 500, body: parsed });
        });
      }
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function runStep21Verification() {
  console.log('====================================================');
  console.log('サクラ整骨院 STEP 21 APIサーバー認証・権限検証テスト開始');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(testName: string, condition: boolean, details?: any) {
    if (condition) {
      console.log(`✅ [STEP 21] ${testName}: PASSED`);
      passed++;
    } else {
      console.error(`❌ [STEP 21] ${testName} FAILED:`, details);
      failed++;
    }
  }

  // 1. /api/analyze-meal トークンなし -> 401
  const res1 = await makeRequest('/api/analyze-meal', {}, { mealText: 'テスト' });
  assert('トークンなしリクエストが401拒否されること', res1.statusCode === 401 && res1.body?.error?.includes('認証ヘッダー'));

  // 2. /api/analyze-meal 形式不正 -> 401
  const res2 = await makeRequest('/api/analyze-meal', { Authorization: 'Basic dXNlcjpwYXNz' }, { mealText: 'テスト' });
  assert('不正な認証形式（Basic等）が401拒否されること', res2.statusCode === 401);

  // 3. /api/analyze-meal 不正トークン -> 401
  const res3 = await makeRequest('/api/analyze-meal', { Authorization: 'Bearer totally-invalid-token' }, { mealText: 'テスト' });
  assert('不正トークンが401拒否されること', res3.statusCode === 401);

  // 4. /api/analyze-meal view_onlyロール -> 403
  const res4 = await makeRequest(
    '/api/analyze-meal',
    { Authorization: 'Bearer local-dev-token-u01-view_only' },
    { mealText: 'テスト' }
  );
  assert('view_only（閲覧専用）が403拒否されること', res4.statusCode === 403 && res4.body?.error?.includes('閲覧専用'));

  // 5. /api/analyze-meal 一般ユーザー・未登録ロール -> 403
  const res5 = await makeRequest(
    '/api/analyze-meal',
    { Authorization: 'Bearer local-dev-token-u01-patient' },
    { mealText: 'テスト' }
  );
  assert('一般ロール（patient等）が403拒否されること', res5.statusCode === 403 && res5.body?.error?.includes('利用権限がありません'));

  // 6. /api/generate-meal-advice も同一の認証ミドルウェアで保護されていること
  const res6 = await makeRequest('/api/generate-meal-advice', {}, {});
  assert('/api/generate-meal-advice がトークンなしで401拒否されること', res6.statusCode === 401);

  const res7 = await makeRequest(
    '/api/generate-meal-advice',
    { Authorization: 'Bearer local-dev-token-u01-view_only' },
    {}
  );
  assert('/api/generate-meal-advice でview_onlyが403拒否されること', res7.statusCode === 403);

  // 7. 有効なスタッフロール（staff）では認証・認可を通過すること（空ペイロードで400バリデーションに到達）
  const res8 = await makeRequest(
    '/api/analyze-meal',
    { Authorization: 'Bearer local-dev-token-u01-staff' },
    {}
  );
  assert('staffロールで認証を通過しペイロード検査（400）に到達すること', res8.statusCode === 400 && res8.body?.error?.includes('食事内容テキストまたは画像データ'));

  // 8. 有効なadminロールでも認証・認可を通過すること
  const res9 = await makeRequest(
    '/api/analyze-meal',
    { Authorization: 'Bearer local-dev-token-u01-admin' },
    {}
  );
  assert('adminロールで認証を通過しペイロード検査（400）に到達すること', res9.statusCode === 400);

  // 9. レート制限の超過検証（同一IPからの連続呼び出しで429が返却されること）
  let hit429 = false;
  for (let i = 0; i < 25; i++) {
    const res = await makeRequest(
      '/api/analyze-meal',
      {
        Authorization: 'Bearer local-dev-token-rate-limit-test-staff',
        'x-forwarded-for': '10.0.99.1',
      },
      {}
    );
    if (res.statusCode === 429) {
      hit429 = true;
      break;
    }
  }
  assert('レート制限（20回/分）超過時に429が返却されること', hit429);

  // 10. エラーレスポンスに秘密情報（APIキー等）が含まれないこと
  assert(
    'エラーレスポンスにAPIキー等の秘密情報が含まれないこと',
    !JSON.stringify(res1.body).includes('AIza') &&
    !JSON.stringify(res3.body).includes('AIza')
  );

  console.log('\n====================================================');
  console.log(`STEP 21 検証サマリー: 合格 ${passed} / 不合格 ${failed}`);
  console.log('====================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runStep21Verification().catch((e) => {
  console.error('STEP 21 検証中にエラーが発生しました:', e);
  process.exit(1);
});
