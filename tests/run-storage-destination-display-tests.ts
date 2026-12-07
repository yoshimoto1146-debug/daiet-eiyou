import assert from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';
import { dataService } from '../src/services/dataService';
import { isSupabaseConfigured } from '../src/lib/supabase';

console.log('====================================================');
console.log('サクラ整骨院 STEP 1: 保存先表示・通知一致検証テスト');
console.log('====================================================');

let passedTests = 0;
let totalTests = 0;

function runTest(name: string, fn: () => void) {
  totalTests++;
  try {
    fn();
    console.log(`✅ [PASS] Test ${totalTests}: ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`❌ [FAIL] Test ${totalTests}: ${name}`);
    console.error('    エラー:', err.message);
  }
}

// 1. ソースコード内のボタン表記・トースト文言の静的検査
runTest('StaffPatients.tsx: 新規登録モーダルのボタン表記とトーストが接続状態で分岐していること', () => {
  const fileContent = readFileSync(join(process.cwd(), 'src/components/staff/StaffPatients.tsx'), 'utf-8');
  
  // ボタン表記
  assert.ok(
    fileContent.includes("dataService.isSupabaseConnected() ? 'Supabaseへ保存' : '端末に保存（未同期）'"),
    '新規患者登録ボタンがisSupabaseConnectedで分岐していること'
  );
  // 固定「<span>Supabaseへ保存</span>」が残っていないこと
  assert.ok(
    !fileContent.includes('<span>Supabaseへ保存</span>'),
    '固定の<span>Supabaseへ保存</span>が存在しないこと'
  );
  // トースト文言
  assert.ok(
    fileContent.includes("newPatient.name} 様のカルテを端末に保存しました（未同期）"),
    '未接続時に「端末に保存しました（未同期）」が含まれていること'
  );
  assert.ok(
    fileContent.includes("newPatient.name} 様のカルテをSupabaseへ登録しました"),
    '接続時に「Supabaseへ登録しました」が含まれていること'
  );
});

runTest('StaffPatientDetail.tsx: カルテ編集・身体データ編集のボタン表記が接続状態で分岐していること', () => {
  const fileContent = readFileSync(join(process.cwd(), 'src/components/staff/StaffPatientDetail.tsx'), 'utf-8');
  
  // ボタン表記の動的分岐（カルテ編集および基本身体データ編集の2箇所）
  const matches = fileContent.match(/dataService\.isSupabaseConnected\(\)\s*\?\s*'Supabaseへ保存'\s*:\s*'端末に保存（未同期）'/g);
  assert.ok(matches && matches.length >= 2, 'カルテ編集と身体データ編集の両方で動的ボタン表記が適用されていること');
  
  // 固定「<span>Supabaseへ保存</span>」が残存していないこと
  assert.ok(
    !fileContent.includes('<span>Supabaseへ保存</span>'),
    '固定の<span>Supabaseへ保存</span>が残っていないこと'
  );
});

runTest('StaffPatientDetail.tsx: 保存・更新・削除トーストが接続状態で正しく分岐していること', () => {
  const fileContent = readFileSync(join(process.cwd(), 'src/components/staff/StaffPatientDetail.tsx'), 'utf-8');
  
  // 基本身体データ
  assert.ok(
    fileContent.includes("'基本身体データを端末に保存しました（未同期）'"),
    '未接続時の基本身体データトーストが端末保存表示であること'
  );
  // 患者カルテ更新
  assert.ok(
    fileContent.includes("'患者カルテ情報を端末に保存・更新しました（未同期）'"),
    '未接続時のカルテ情報トーストが端末保存表示であること'
  );
  // InBody保存・更新
  assert.ok(
    fileContent.includes("InBody測定記録を${destText}${actionText}しました${syncSuffix}"),
    'InBodyトーストが接続状態に応じた宛先と（未同期）サフィックスを含むこと'
  );
  // InBody削除
  assert.ok(
    fileContent.includes("'InBody測定記録を端末内保存から削除しました'"),
    '未接続時のInBody削除トーストが端末内保存削除表示であること'
  );
  // InBody削除ダイアログ確認文
  assert.ok(
    fileContent.includes("'本当にこのInBody測定記録を端末内保存から削除しますか？'"),
    '未接続時のInBody削除ダイアログが端末内保存削除表示であること'
  );
});

runTest('接続状態判定: 現在の環境でisSupabaseConfigured()が正しくfalseを返すこと', () => {
  const isConfigured = isSupabaseConfigured();
  const isConnected = dataService.isSupabaseConnected();
  assert.strictEqual(isConfigured, false, 'ANON_KEY未設定のためisSupabaseConfigured()はfalseであること');
  assert.strictEqual(isConnected, false, 'dataService.isSupabaseConnected()はfalseであること');
});

runTest('実患者保護確認: 佐藤 美咲 様のカルテデータ・目標値が完全に保全されていること', async () => {
  const sato = await dataService.getPatientById('patient-001');
  assert.ok(sato, '佐藤 美咲 様のカルテが存在すること');
  assert.strictEqual(sato.name, '佐藤 美咲');
  assert.strictEqual(sato.goal?.targetDailyCalories, 1550, '目標カロリー1550kcalが保全されていること');
  assert.strictEqual(sato.profile?.initialWeight, 64.5);
  assert.strictEqual(sato.profile?.targetWeight, 54.0);
});

console.log('====================================================');
console.log(`テスト結果: ${passedTests} / ${totalTests} 件 合格`);
console.log('====================================================');

if (passedTests !== totalTests) {
  process.exit(1);
}
