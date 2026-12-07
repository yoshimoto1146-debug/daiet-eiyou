/**
 * サクラ整骨院 STEP 18 食事写真分析・推定フロー・集計分離 検証スクリプト
 * 
 * ※無断でのGemini実API呼び出しは行わず、写真データ処理、推定値バリデーション、
 *   ai_proposedによる集計除外、スタッフ修正・確定後の栄養集計反映を厳密に検証します。
 */

import { authService } from '../src/services/authService';
import { dataService } from '../src/services/dataService';
import { calculateDailyNutritionComparison } from '../src/utils/dailyNutritionComparisonCalculator';
import { calculateWeeklyMealAnalysis } from '../src/utils/weeklyNutritionCalculator';
import { calculateDailyCalorieBalance } from '../src/utils/calorieBalanceCalculator';
import type { MealRecord, Patient } from '../src/types';

async function runStep18Verification() {
  console.log('====================================================');
  console.log('サクラ整骨院 STEP 18 食事写真分析・確定フロー検証開始');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(testName: string, condition: boolean, details?: string) {
    if (condition) {
      console.log(`✅ [STEP 18] ${testName}: PASSED`);
      passed++;
    } else {
      console.error(`❌ [STEP 18] ${testName} FAILED:`, details);
      failed++;
    }
  }

  // ----------------------------------------------------
  // 1. スタッフログインとセッション確認
  // ----------------------------------------------------
  console.log('--- 1. スタッフログイン・権限確認 ---');
  const loginRes = await authService.signInWithPassword('director@sakurai.clinic', 'sakura2026pass');
  assert('スタッフログインが成功すること', loginRes.user !== null && !loginRes.error);

  const testPatientId = 'patient-step18-photo-test';
  const testDate = '2026-10-09';
  const mockPatient: Patient = {
    id: testPatientId,
    name: '写真分析テスト患者',
    nameKana: 'シャシンブンセキ テスト',
    gender: 'female',
    status: 'active',
    programStartDate: '2026-09-01',
    programEndDate: '2026-12-31',
    goal: {
      targetDailyCalories: 1800,
    },
  };

  // ----------------------------------------------------
  // 2. AI推定値（ai_proposed）の食事登録
  // ----------------------------------------------------
  console.log('\n--- 2. 食事写真AI推定結果の登録（未確認: ai_proposed） ---');
  const simulatedAiResult = {
    mealName: '鶏胸肉と野菜のグリル定食',
    calories: 480,
    protein: 36.5,
    fat: 9.2,
    carbs: 58.0,
    description: '鶏胸肉150g、ブロッコリー、玄米ご飯150g、味噌汁',
  };

  const initialAiMeal = await dataService.addMealRecord({
    patientId: testPatientId,
    mealDate: testDate,
    mealType: 'lunch',
    mealName: simulatedAiResult.mealName,
    calories: simulatedAiResult.calories,
    protein: simulatedAiResult.protein,
    fat: simulatedAiResult.fat,
    carbs: simulatedAiResult.carbs,
    description: simulatedAiResult.description,
    status: 'ai_proposed', // 厳格にAI提案（未確認）ステータス
  });

  assert(
    'AI推定結果が「ai_proposed」ステータスで正常に保存されること',
    Boolean(initialAiMeal && initialAiMeal.id && initialAiMeal.status === 'ai_proposed')
  );
  assert(
    '推定カロリーおよびPFCが正確に保持されていること',
    initialAiMeal.calories === 480 &&
    initialAiMeal.protein === 36.5 &&
    initialAiMeal.fat === 9.2 &&
    initialAiMeal.carbs === 58.0
  );

  // ----------------------------------------------------
  // 3. 未確認（ai_proposed）が日次・週次の集計に混入しないことの検証
  // ----------------------------------------------------
  console.log('\n--- 3. 確定前のAI推定値が集計に混入しないことの検証 ---');
  const allMealsBeforeConfirm: MealRecord[] = [initialAiMeal];

  // 日次栄養比較
  const dailyCompBefore = calculateDailyNutritionComparison(
    mockPatient,
    1800,
    allMealsBeforeConfirm,
    testDate
  );

  assert(
    '未確認のAI推定値のみの場合、actualStatusがai_proposed_onlyであること',
    dailyCompBefore.calorie.actualStatus === 'ai_proposed_only'
  );
  assert(
    '未確認のAI推定値は日次確定カロリー合計に含まれないこと（actualValue === null）',
    dailyCompBefore.calorie.actualValue === null
  );

  // 日次カロリー収支
  const balanceBefore = calculateDailyCalorieBalance(
    allMealsBeforeConfirm,
    testDate,
    2000
  );
  assert(
    '未確定のAI推定値が含まれる日のカロリー収支ステータスはunconfirmed（集計中）となること',
    balanceBefore.status === 'unconfirmed' && balanceBefore.calorieBalance === null
  );

  // 週間集計
  const weeklyCompBefore = calculateWeeklyMealAnalysis(
    mockPatient,
    allMealsBeforeConfirm,
    [],
    1800,
    testDate,
    testDate
  );

  assert(
    '週間集計において有効確定日数が0日であること',
    weeklyCompBefore.summary.validConfirmedDaysCount === 0
  );
  assert(
    '週間集計において保留（未確認）件数としてのみ1件カウントされること',
    weeklyCompBefore.summary.pendingMealsCount === 1 &&
    weeklyCompBefore.summary.confirmedMealsCount === 0
  );

  // ----------------------------------------------------
  // 4. スタッフによる修正・確定（correctMealRecord）の実行
  // ----------------------------------------------------
  console.log('\n--- 4. スタッフ修正・確定フローの実行 ---');
  // スタッフが写真や問診を確認し、ご飯の量と油分を微補正
  await dataService.correctMealRecord(
    initialAiMeal.id,
    {
      mealName: '鶏胸肉と野菜のグリル定食（ご飯少なめ）',
      calories: 430, // 480 -> 430
      protein: 36.0,
      fat: 8.0,
      carbs: 48.0,
      description: '写真確認: ご飯小盛りのため炭水化物および総カロリーを微調整',
    },
    '写真目視確認および患者ヒアリングによるご飯小盛り分の減算補正',
    '院長 桜井'
  );

  const patientMealsAfterCorrection = await dataService.getMealRecords(testPatientId);
  const correctedMeal = patientMealsAfterCorrection.find((m) => m.id === initialAiMeal.id);

  assert(
    'スタッフ修正後のステータスが「staff_corrected」となること',
    correctedMeal?.status === 'staff_corrected'
  );
  assert(
    '修正されたカロリーとPFCが正確に反映されていること',
    correctedMeal?.calories === 430 &&
    correctedMeal?.carbs === 48.0 &&
    correctedMeal?.mealName === '鶏胸肉と野菜のグリル定食（ご飯少なめ）'
  );
  assert(
    'スタッフ修正履歴（staffCorrection）が記録されていること',
    Boolean(correctedMeal?.staffCorrection && correctedMeal.staffCorrection.staffName === '院長 桜井')
  );

  // ----------------------------------------------------
  // 5. 確定後の日次・週次集計への正確な反映検証
  // ----------------------------------------------------
  console.log('\n--- 5. 確定後の日次・週次栄養集計への正確な反映検証 ---');
  const allMealsAfterConfirm: MealRecord[] = correctedMeal ? [correctedMeal] : [];

  // 日次栄養比較（確定後）
  const dailyCompAfter = calculateDailyNutritionComparison(
    mockPatient,
    1800,
    allMealsAfterConfirm,
    testDate
  );

  assert(
    '確定後はactualStatusが「recorded」となること',
    dailyCompAfter.calorie.actualStatus === 'recorded'
  );
  assert(
    '確定後の修正カロリー（430kcal）が集計に正確に反映されること',
    dailyCompAfter.calorie.actualValue === 430
  );
  assert(
    '確定後のタンパク質（36g）が集計に正確に反映されること',
    dailyCompAfter.protein.actualValue === 36.0
  );

  // 週間集計（確定後）
  const weeklyCompAfter = calculateWeeklyMealAnalysis(
    mockPatient,
    allMealsAfterConfirm,
    [],
    1800,
    testDate,
    testDate
  );

  assert(
    '確定後は週間集計で有効確定日数1日、確定食事数1件となること',
    weeklyCompAfter.summary.validConfirmedDaysCount === 1 &&
    weeklyCompAfter.summary.confirmedMealsCount === 1 &&
    weeklyCompAfter.summary.pendingMealsCount === 0
  );
  assert(
    '週間平均カロリーに430kcalが正確に反映されること',
    weeklyCompAfter.calorieAnalysis.averageCalories === 430
  );

  // ----------------------------------------------------
  // 6. そのまま承認確定（confirmMealRecord）の検証
  // ----------------------------------------------------
  console.log('\n--- 6. AI推定値のそのまま承認確定（confirmMealRecord）検証 ---');
  const anotherAiMeal = await dataService.addMealRecord({
    patientId: testPatientId,
    mealDate: testDate,
    mealType: 'dinner',
    mealName: '豆腐とわかめの味噌汁、焼き鮭',
    calories: 320,
    protein: 24,
    fat: 10,
    carbs: 8,
    status: 'ai_proposed',
  });

  await dataService.confirmMealRecord(anotherAiMeal.id, '院長 桜井');
  const updatedMealsAfterConfirm = await dataService.getMealRecords(testPatientId);
  const confirmedAsIsMeal = updatedMealsAfterConfirm.find((m) => m.id === anotherAiMeal.id);

  assert(
    'そのまま承認後のステータスが「staff_confirmed」となること',
    confirmedAsIsMeal?.status === 'staff_confirmed'
  );
  assert(
    'そのまま承認時は元のAI推定数値が維持されること',
    confirmedAsIsMeal?.calories === 320 && confirmedAsIsMeal?.protein === 24
  );

  // クリーンアップ
  await dataService.deleteMealRecord(initialAiMeal.id);
  await dataService.deleteMealRecord(anotherAiMeal.id);
  await authService.signOut();
  dataService.clearPatientLocalCache();

  console.log('\n====================================================');
  console.log(`STEP 18 検証サマリー: 合格 ${passed} / 不合格 ${failed}`);
  console.log('====================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runStep18Verification().catch((e) => {
  console.error('STEP 18 検証中に例外が発生しました:', e);
  process.exit(1);
});
