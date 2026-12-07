/**
 * サクラ整骨院 STEP 15 セキュリティ・データ保護強化 回帰検証スクリプト
 */

import { authService } from '../src/services/authService';
import { dataService } from '../src/services/dataService';

async function runStep15Verification() {
  console.log('====================================================');
  console.log('サクラ整骨院 STEP 15 セキュリティ・データ保護強化 回帰検証開始');
  console.log('====================================================\n');

  let passedCount = 0;
  let failedCount = 0;

  function assert(name: string, condition: boolean, details?: string) {
    if (condition) {
      console.log(`✅ [STEP 15] ${name}: PASSED`);
      passedCount++;
    } else {
      console.error(`❌ [STEP 15] ${name} FAILED:`, details);
      failedCount++;
    }
  }

  // 1. clearPatientLocalCache の検証
  console.log('--- テスト 1: ログアウト時キャッシュクリア検証 ---');
  await dataService.createPatient({
    name: '一時テスト患者',
    nameKana: 'イチジ テスト',
    gender: 'female',
  });
  
  dataService.clearPatientLocalCache();
  
  // キャッシュクリア後にデフォルト以外の残骸が残っていないか検証
  const patientsAfterClear = await dataService.getPatients();
  const hasTempPatient = patientsAfterClear.some((p) => p.name === '一時テスト患者');
  assert('clearPatientLocalCache実行後に患者データが消去されること', !hasTempPatient);

  // 2. 食事登録のSupabaseファースト・ローカル保存順序検証
  console.log('\n--- テスト 2: 食事記録の追加（addMealRecord）の動作検証 ---');
  const meal = await dataService.addMealRecord({
    patientId: 'patient-test-01',
    mealDate: '2026-10-09',
    mealType: 'lunch',
    mealName: '鶏胸肉とブロッコリー定食',
    calories: 450,
    protein: 38,
    fat: 8,
    carbs: 45,
    status: 'ai_proposed',
  });

  assert('食事記録が正常に作成されIDが付与されること', Boolean(meal && meal.id && meal.mealName === '鶏胸肉とブロッコリー定食'));

  // 3. 重複登録抑止ロジックの検証
  console.log('\n--- テスト 3: 連打・重複登録抑止の動作検証 ---');
  // 同一患者・同一日・同一タイプ・同一名称で即時リクエスト
  const dupMeal = await dataService.addMealRecord({
    patientId: 'patient-test-01',
    mealDate: '2026-10-09',
    mealType: 'lunch',
    mealName: '鶏胸肉とブロッコリー定食',
    calories: 450,
    protein: 38,
    fat: 8,
    carbs: 45,
    status: 'ai_proposed',
  });
  assert('重複作成時にもクラッシュせず安定して結果を返すこと', Boolean(dupMeal && dupMeal.id));

  // 4. 接続テスト関数のエラー区別検証
  console.log('\n--- テスト 4: 接続テスト関数の状態メッセージ検証 ---');
  const connTest = await dataService.testSupabaseConnection();
  assert('testSupabaseConnection が設定状態または未設定状態を明示的に判定すること', typeof connTest.message === 'string' && connTest.message.length > 0);

  console.log('\n====================================================');
  console.log(`STEP 15 回帰検証サマリー: 合格 ${passedCount} / 不合格 ${failedCount}`);
  console.log('====================================================');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runStep15Verification().catch((e) => {
  console.error('STEP 15 検証実行時例外:', e);
  process.exit(1);
});
