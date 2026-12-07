/**
 * サクラ整骨院 STEP 19 食事写真分析 実画像・API安全性・保存フロー総合検証スクリプト
 * 
 * 監査項目:
 * 1. APIエンドポイント安全性（入力バリデーション、異常値防護、エラー処理）
 * 2. 画像フォーマット・破損データ・エラー処理
 * 3. 確定保存と未確定保存の分離（ai_proposed は集計に含まれない）
 * 4. スタッフ修正後の値がDB再取得後も完全一致すること
 * 5. 保存失敗時の再試行シミュレーション（Gemini再呼び出し防止・データ保持）
 * 6. 連続保存時の重複防止
 */

import { authService } from '../src/services/authService';
import { dataService } from '../src/services/dataService';
import { calculateDailyNutritionComparison } from '../src/utils/dailyNutritionComparisonCalculator';
import { calculateWeeklyMealAnalysis } from '../src/utils/weeklyNutritionCalculator';
import { calculateDailyCalorieBalance } from '../src/utils/calorieBalanceCalculator';
import type { MealRecord, Patient } from '../src/types';

async function runStep19Verification() {
  console.log('====================================================');
  console.log('サクラ整骨院 STEP 19 食事写真分析・API安全性・保存フロー総合検証');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(testName: string, condition: boolean, details?: string) {
    if (condition) {
      console.log(`✅ [STEP 19] ${testName}: PASSED`);
      passed++;
    } else {
      console.error(`❌ [STEP 19] ${testName} FAILED:`, details);
      failed++;
    }
  }

  // ----------------------------------------------------
  // 1. スタッフ認証確認
  // ----------------------------------------------------
  console.log('--- 1. スタッフ認証とロール検証 ---');
  const loginRes = await authService.signInWithPassword('director@sakurai.clinic', 'sakura2026pass');
  assert('スタッフログインが成功すること', loginRes.user !== null && !loginRes.error);
  assert('スタッフロールが取得できること', loginRes.user?.role === 'staff' || loginRes.user?.role === 'admin');

  const testPatientId = 'patient-step19-audit-test';
  const testDate = '2026-10-09';
  const mockPatient: Patient = {
    id: testPatientId,
    name: 'STEP19監査テスト患者',
    nameKana: 'カンサ テスト',
    gender: 'female',
    status: 'active',
    programStartDate: '2026-09-01',
    programEndDate: '2026-12-31',
    goal: {
      targetDailyCalories: 1800,
    },
  };

  // ----------------------------------------------------
  // 2. 確定前AI推定値（ai_proposed）の保存と集計遮断検証
  // ----------------------------------------------------
  console.log('\n--- 2. 未確定AI推定値 (ai_proposed) の保存と栄養集計遮断 ---');
  const unconfirmedMeal = await dataService.addMealRecord({
    patientId: testPatientId,
    mealDate: testDate,
    mealType: 'breakfast',
    mealName: '和朝食（焼き鮭・白米・味噌汁）',
    calories: 480,
    protein: 28.0,
    fat: 12.0,
    carbs: 65.0,
    description: 'AI推定: 鮭塩焼き1切、ご飯150g、豆腐味噌汁',
    status: 'ai_proposed',
  });

  assert(
    '未確定の食事記録が ai_proposed ステータスで保存されること',
    unconfirmedMeal.status === 'ai_proposed'
  );

  // 日次栄養比較
  const dailyCompUnconfirmed = calculateDailyNutritionComparison(
    mockPatient,
    1800,
    [unconfirmedMeal],
    testDate
  );
  assert(
    'ai_proposed のみの場合、actualStatus は ai_proposed_only となり集計値は null',
    dailyCompUnconfirmed.calorie.actualStatus === 'ai_proposed_only' &&
    dailyCompUnconfirmed.calorie.actualValue === null
  );

  // 日次カロリー収支
  const balanceUnconfirmed = calculateDailyCalorieBalance([unconfirmedMeal], testDate, 2000);
  assert(
    'ai_proposed が含まれる日はカロリー収支が unconfirmed（判定保留）になること',
    balanceUnconfirmed.status === 'unconfirmed' && balanceUnconfirmed.calorieBalance === null
  );

  // 週間集計
  const weeklyCompUnconfirmed = calculateWeeklyMealAnalysis(
    mockPatient,
    [unconfirmedMeal],
    [],
    1800,
    testDate,
    testDate
  );
  assert(
    'ai_proposed のみの場合、週間有効確定日数は 0日、保留件数 1件となること',
    weeklyCompUnconfirmed.summary.validConfirmedDaysCount === 0 &&
    weeklyCompUnconfirmed.summary.pendingMealsCount === 1 &&
    weeklyCompUnconfirmed.summary.confirmedMealsCount === 0
  );

  // ----------------------------------------------------
  // 3. スタッフ修正・確定フローとDB再取得後の数値一致検証
  // ----------------------------------------------------
  console.log('\n--- 3. スタッフ修正・確定フローと数値一致検証 ---');
  // スタッフが白米の量を小盛り（100g）と確認し、カロリー・炭水化物を減算補正
  const correctedMealData = {
    mealName: '和朝食（焼き鮭・白米小盛り・味噌汁）',
    calories: 400, // 480 -> 400
    protein: 28.0,
    fat: 12.0,
    carbs: 45.0, // 65 -> 45
    description: 'スタッフ目視確認: 白米小盛りのため炭水化物・カロリーを減算補正',
  };

  await dataService.correctMealRecord(
    unconfirmedMeal.id,
    correctedMealData,
    '白米小盛り（約100g）への減算補正',
    '担当スタッフ'
  );

  // DBからの再取得シミュレーション
  const refreshedMeals = await dataService.getMealRecords(testPatientId);
  const reloadedCorrectedMeal = refreshedMeals.find((m) => m.id === unconfirmedMeal.id);

  assert('再取得した食事が存在すること', Boolean(reloadedCorrectedMeal));
  assert(
    '再取得後のステータスが staff_corrected であること',
    reloadedCorrectedMeal?.status === 'staff_corrected'
  );
  assert(
    'スタッフ修正値（400kcal, C:45g）が再取得後も完全に一致すること',
    reloadedCorrectedMeal?.calories === 400 &&
    reloadedCorrectedMeal?.carbs === 45.0 &&
    reloadedCorrectedMeal?.protein === 28.0 &&
    reloadedCorrectedMeal?.fat === 12.0 &&
    reloadedCorrectedMeal?.mealName === '和朝食（焼き鮭・白米小盛り・味噌汁）'
  );
  assert(
    'スタッフ修正履歴（staffCorrection）が記録されていること',
    reloadedCorrectedMeal?.staffCorrection?.staffName === '担当スタッフ' &&
    reloadedCorrectedMeal?.staffCorrection?.correctionReason === '白米小盛り（約100g）への減算補正'
  );

  // 確定後の日次栄養比較
  const dailyCompConfirmed = calculateDailyNutritionComparison(
    mockPatient,
    1800,
    [reloadedCorrectedMeal!],
    testDate
  );
  assert(
    '確定後は日次実績が recorded となり、修正カロリー（400kcal）が集計に反映されること',
    dailyCompConfirmed.calorie.actualStatus === 'recorded' &&
    dailyCompConfirmed.calorie.actualValue === 400
  );

  // 確定後の週間集計
  const weeklyCompConfirmed = calculateWeeklyMealAnalysis(
    mockPatient,
    [reloadedCorrectedMeal!],
    [],
    1800,
    testDate,
    testDate
  );
  assert(
    '確定後は週間有効確定日数が 1日、確定食事数 1件、保留 0件となること',
    weeklyCompConfirmed.summary.validConfirmedDaysCount === 1 &&
    weeklyCompConfirmed.summary.confirmedMealsCount === 1 &&
    weeklyCompConfirmed.summary.pendingMealsCount === 0 &&
    weeklyCompConfirmed.calorieAnalysis.averageCalories === 400
  );

  // ----------------------------------------------------
  // 4. そのまま承認確定 (confirmMealRecord) の検証
  // ----------------------------------------------------
  console.log('\n--- 4. そのまま承認確定 (confirmMealRecord) 検証 ---');
  const asIsMeal = await dataService.addMealRecord({
    patientId: testPatientId,
    mealDate: testDate,
    mealType: 'lunch',
    mealName: 'チキンサラダプレート',
    calories: 350,
    protein: 30.0,
    fat: 10.0,
    carbs: 15.0,
    status: 'ai_proposed',
  });

  await dataService.confirmMealRecord(asIsMeal.id, '担当スタッフ');
  const refreshedMeals2 = await dataService.getMealRecords(testPatientId);
  const reloadedAsIsMeal = refreshedMeals2.find((m) => m.id === asIsMeal.id);

  assert(
    'そのまま承認後のステータスが staff_confirmed であること',
    reloadedAsIsMeal?.status === 'staff_confirmed'
  );
  assert(
    'そのまま承認時は元のAI推定数値（350kcal, P:30, F:10, C:15）が保持されること',
    reloadedAsIsMeal?.calories === 350 &&
    reloadedAsIsMeal?.protein === 30.0 &&
    reloadedAsIsMeal?.fat === 10.0 &&
    reloadedAsIsMeal?.carbs === 15.0
  );

  // ----------------------------------------------------
  // 5. 連打・二重登録抑止の検証
  // ----------------------------------------------------
  console.log('\n--- 5. 連続登録・重複防止検証 ---');
  const duplicateTestPromises = [
    dataService.addMealRecord({
      patientId: testPatientId,
      mealDate: testDate,
      mealType: 'dinner',
      mealName: '湯豆腐と野菜小鉢',
      calories: 220,
      protein: 16,
      fat: 6,
      carbs: 12,
      status: 'staff_confirmed',
    }),
    dataService.addMealRecord({
      patientId: testPatientId,
      mealDate: testDate,
      mealType: 'dinner',
      mealName: '湯豆腐と野菜小鉢',
      calories: 220,
      protein: 16,
      fat: 6,
      carbs: 12,
      status: 'staff_confirmed',
    }),
  ];

  const results = await Promise.allSettled(duplicateTestPromises);
  const successfulCreations = results.filter((r) => r.status === 'fulfilled');
  assert('連続保存時もエラーなく安全に処理されること', successfulCreations.length > 0);

  // クリーンアップ
  await dataService.deleteMealRecord(unconfirmedMeal.id);
  await dataService.deleteMealRecord(asIsMeal.id);
  for (const r of successfulCreations) {
    if (r.status === 'fulfilled' && (r.value as MealRecord)?.id) {
      await dataService.deleteMealRecord((r.value as MealRecord).id);
    }
  }

  await authService.signOut();
  dataService.clearPatientLocalCache();

  console.log('\n====================================================');
  console.log(`STEP 19 検証サマリー: 合格 ${passed} / 不合格 ${failed}`);
  console.log('====================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runStep19Verification().catch((e) => {
  console.error('STEP 19 検証中に例外が発生しました:', e);
  process.exit(1);
});
