/**
 * サクラ整骨院 4ヶ月ダイエット指導 アプリケーション
 * STEP 11: 実運用業務シナリオ (Day 1, Day 2, Day 7, Day 8+, リロード) 検証スクリプト
 * 
 * 目的:
 * - 初回患者登録 → 基本情報 → InBody → 目標設定 → 4ヶ月進捗 (Day 1)
 * - 朝食登録 → スタッフ確認待ち → 栄養算定・確定 → 1日集計反映 (Day 1)
 * - 昼食・夕食登録 → スタッフ確認・算定 → 1日栄養集計確認 (Day 2)
 * - 7日間の食事分析 → 平均カロリー・PFC・InBody比較・4ヶ月総合進捗 (Day 7)
 * - 新しいInBody測定登録 → 最新値更新・過去履歴保持・進捗反映 (Day 8+)
 * - リロード後の完全一致・永続化検証
 */

import { dataService } from '../src/services/dataService';
import {
  calculateBmr,
  calculateTdee,
  calculateTargetCalories,
  calculateDailyNutritionComparison,
  calculateDailyCalorieBalance,
  calculateDailyPfcBalance,
  calculateWeightLossPace,
  calculateWeeklyWeightComparison,
  calculateSixteenWeekDietProgress,
} from '../src/utils/bmrCalculator';
import { calculateWeeklyMealAnalysis } from '../src/utils/weeklyNutritionCalculator';
import { calculatePatientOperationStatus, buildOperationalDashboardSummary } from '../src/utils/staffOperationsCalculator';
import { Patient, MealRecord, InBodyRecord } from '../src/types';

interface TestResult {
  step: string;
  name: string;
  passed: boolean;
  details?: string;
}

const results: TestResult[] = [];

function assert(step: string, name: string, condition: boolean, details?: string) {
  results.push({
    step,
    name,
    passed: condition,
    details: details || (condition ? 'OK' : 'FAILED'),
  });
  if (!condition) {
    console.error(`❌ [${step}] ${name} FAILED:`, details);
  } else {
    console.log(`✅ [${step}] ${name}: PASSED`);
  }
}

async function runScenarioVerification() {
  console.log('====================================================');
  console.log('サクラ整骨院 STEP 11 実運用シナリオ業務フロー検証開始');
  console.log('====================================================\n');

  let scenarioPatient: Patient;

  // =========================================================================
  // シナリオ Day 1: 初回来院 & 基本情報・初回InBody登録 & 4ヶ月進捗開始
  // =========================================================================
  console.log('--- [Day 1] 初回来院: 患者登録・基本情報・InBody・4ヶ月進捗開始 ---');

  // 1. 新規患者登録
  scenarioPatient = await dataService.createPatient({
    name: '運用検証 花子',
    nameKana: 'ウンヨウケンショウ ハナコ',
    birthDate: '1992-06-15',
    gender: 'female',
    height: 160.0,
    initialWeight: 65.0,
    targetWeight: 55.0,
    notes: '実運用シナリオテスト用。4ヶ月で-10kgを目指す。',
  });

  assert('Day 1', '患者登録成功', !!scenarioPatient.id);
  assert('Day 1', '基本情報正確性 (身長160cm, 初期体重65kg, 目標体重55kg)', 
    scenarioPatient.profile?.height === 160.0 &&
    scenarioPatient.profile?.initialWeight === 65.0 &&
    scenarioPatient.profile?.targetWeight === 55.0
  );

  // 2. 初回InBody測定登録 (addInBodyRecord)
  const inbodyDay1 = await dataService.addInBodyRecord({
    patientId: scenarioPatient.id,
    measuredAt: '2026-10-01 10:00',
    weight: 65.0,
    bodyFatPercentage: 34.0,
    bodyFatMass: 22.1,
    skeletalMuscleMass: 22.5,
    bmr: 1280,
    totalBodyWater: 31.0,
    visceralFatLevel: 6,
    recordType: 'measured',
    measurementCondition: '初回カウンセリング時（施術前）',
    staffComment: '初回測定完了。4ヶ月コース指導開始。',
  });

  assert('Day 1', '初回InBody登録成功', !!inbodyDay1.id && inbodyDay1.weight === 65.0);

  // 3. BMR / TDEE / 目標カロリー算出確認
  const bmr = calculateBmr({
    height: scenarioPatient.profile?.height,
    weight: inbodyDay1.weight,
    gender: scenarioPatient.gender,
    birthDate: scenarioPatient.birthDate,
  });
  const tdee = calculateTdee(bmr, scenarioPatient.profile?.activityLevel);
  const targetCalories = calculateTargetCalories(bmr, tdee);

  assert('Day 1', 'BMR算出確認', bmr != null && bmr > 1200);
  assert('Day 1', 'TDEE算出確認', tdee != null && tdee > 1400);
  assert('Day 1', '目標カロリー算出確認', targetCalories != null && targetCalories > 1200);

  // 4. 患者側からの朝食登録（患者は食事名・区分・メモのみ。カロリー・PFCは0/未確定）
  const breakfastDay1 = await dataService.addMealRecord({
    patientId: scenarioPatient.id,
    mealDate: '2026-10-01',
    mealType: 'breakfast',
    mealName: '全粒粉トースト、ゆで卵、ブラックコーヒー',
    calories: 0,
    protein: 0,
    fat: 0,
    carbs: 0,
    status: 'ai_proposed', // スタッフ確認待ち
    description: '患者アプリより登録',
  });

  assert('Day 1', '朝食登録 (スタッフ確認待ち状態)', breakfastDay1.status === 'ai_proposed');

  // 5. スタッフ側での食事確認待ち検出
  const pendingReviews1 = await dataService.getPendingReviews();
  const isPending1 = pendingReviews1.pendingMeals.some((m) => m.id === breakfastDay1.id);
  assert('Day 1', 'スタッフ側ダッシュボード要確認リストに即時反映', isPending1);

  // 6. スタッフ確認前は日次集計に混ざらないことの検証
  let day1Meals = await dataService.getMealRecords(scenarioPatient.id);
  const unconfirmedComp = calculateDailyNutritionComparison(scenarioPatient, targetCalories, day1Meals, '2026-10-01');
  assert('Day 1', '確認前の食事は日次栄養実績に混入しない (未確定保留: actualStatus !== recorded)', 
    unconfirmedComp.calorie.actualStatus !== 'recorded'
  );

  // 7. スタッフによる栄養価算定・修正確定 (correctMealRecord)
  await dataService.correctMealRecord(
    breakfastDay1.id,
    {
      calories: 320,
      protein: 14.5,
      fat: 10.2,
      carbs: 42.0,
      mealName: '全粒粉トースト(6枚切1枚)、ゆで卵1個、ブラックコーヒー',
    },
    'スタッフによる栄養価確認・算定確定',
    '担当スタッフ'
  );

  day1Meals = await dataService.getMealRecords(scenarioPatient.id);
  const confirmedBreakfast = day1Meals.find((m) => m.id === breakfastDay1.id);
  assert('Day 1', '朝食のスタッフ修正確定 (status === staff_corrected)', confirmedBreakfast?.status === 'staff_corrected');
  assert('Day 1', '朝食の算定カロリー反映 (320 kcal)', confirmedBreakfast?.calories === 320);

  // 8. 確定後の日次栄養集計反映
  const confirmedCompDay1 = calculateDailyNutritionComparison(scenarioPatient, targetCalories, day1Meals, '2026-10-01');
  assert('Day 1', '確定後に日次集計へ正確に反映 (320 kcal)', confirmedCompDay1.calorie.actualValue === 320);


  // =========================================================================
  // シナリオ Day 2: 昼食・夕食の記録 & スタッフ確認 & 1日集計確認
  // =========================================================================
  console.log('\n--- [Day 2] 昼食・夕食の記録 & スタッフ確認・算定 & 1日集計確認 ---');

  // 昼食登録
  const lunchDay2 = await dataService.addMealRecord({
    patientId: scenarioPatient.id,
    mealDate: '2026-10-02',
    mealType: 'lunch',
    mealName: '焼き魚定食（サバ・玄米）',
    calories: 0,
    protein: 0,
    fat: 0,
    carbs: 0,
    status: 'ai_proposed',
  });

  // 夕食登録
  const dinnerDay2 = await dataService.addMealRecord({
    patientId: scenarioPatient.id,
    mealDate: '2026-10-02',
    mealType: 'dinner',
    mealName: '蒸し鶏サラダと豆腐の味噌汁',
    calories: 0,
    protein: 0,
    fat: 0,
    carbs: 0,
    status: 'ai_proposed',
  });

  assert('Day 2', '昼食・夕食の登録完了', !!lunchDay2.id && !!dinnerDay2.id);

  // スタッフによる昼食・夕食の算定・確定
  await dataService.correctMealRecord(
    lunchDay2.id,
    {
      calories: 580,
      protein: 26.0,
      fat: 18.0,
      carbs: 72.0,
    },
    '昼食栄養価算定',
    '担当スタッフ'
  );

  await dataService.correctMealRecord(
    dinnerDay2.id,
    {
      calories: 380,
      protein: 32.0,
      fat: 9.0,
      carbs: 24.0,
    },
    '夕食栄養価算定',
    '担当スタッフ'
  );

  const day2Meals = await dataService.getMealRecords(scenarioPatient.id);
  console.log('Day 2 raw meals:', day2Meals.map((m) => ({ id: m.id, date: m.mealDate, type: m.mealType, cal: m.calories, p: m.protein, status: m.status })));
  const day2Comp = calculateDailyNutritionComparison(scenarioPatient, targetCalories, day2Meals, '2026-10-02');
  console.log('Day 2 comparison actualValue:', day2Comp.calorie.actualValue, 'status:', day2Comp.calorie.actualStatus, 'meals count:', day2Meals.length);
  assert('Day 2', 'Day 2の確定合計カロリー反映 (580 + 380 = 960 kcal)', day2Comp.calorie.actualValue === 960, `Got: ${day2Comp.calorie.actualValue}, status: ${day2Comp.calorie.actualStatus}`);
  assert('Day 2', 'Day 2のタンパク質反映 (26 + 32 = 58g)', day2Comp.protein.actualValue === 58.0, `Got: ${day2Comp.protein.actualValue}`);


  // =========================================================================
  // シナリオ Day 7: 1週間の食事分析 & 平均カロリー & PFC & 4ヶ月総合進捗
  // =========================================================================
  console.log('\n--- [Day 7] 1週間の食事分析 & 平均カロリー & PFC & 4ヶ月総合進捗 ---');

  // Day 3〜Day 7 の食事を確定状態で登録（1週間の継続シミュレーション）
  for (let d = 3; d <= 7; d++) {
    await dataService.addMealRecord({
      patientId: scenarioPatient.id,
      mealDate: `2026-10-0${d}`,
      mealType: 'lunch',
      mealName: `ヘルシーランチ Day ${d}`,
      calories: 500,
      protein: 25.0,
      fat: 15.0,
      carbs: 60.0,
      status: 'staff_confirmed',
    });
  }

  const allPatientMeals = await dataService.getMealRecords(scenarioPatient.id);
  const patientInBodies = await dataService.getInBodyRecords(scenarioPatient.id);

  // 1週間の食事分析集計 (基準日: 2026-10-07 -> 期間: 2026-10-01〜2026-10-07の7日間)
  const weeklyAnalysis = calculateWeeklyMealAnalysis(
    scenarioPatient,
    allPatientMeals,
    patientInBodies,
    targetCalories,
    '2026-10-07',
    '2026-10-07'
  );

  assert('Day 7', '7日間範囲の記録日数集計 (7日すべて記録あり)', 
    weeklyAnalysis.summary.recordedDaysCount === 7,
    `Got: ${weeklyAnalysis.summary.recordedDaysCount}`
  );
  assert('Day 7', '確定済み食事のみ平均値集計 (有効確定日数7日)', 
    weeklyAnalysis.summary.validConfirmedDaysCount === 7,
    `Got: ${weeklyAnalysis.summary.validConfirmedDaysCount}`
  );
  assert('Day 7', '1週間平均摂取カロリー算出', 
    weeklyAnalysis.calorieAnalysis.averageCalories != null && weeklyAnalysis.calorieAnalysis.averageCalories > 0,
    `Avg calories: ${weeklyAnalysis.calorieAnalysis.averageCalories}`
  );
  assert('Day 7', 'PFC比率集計正常性', 
    weeklyAnalysis.pfcAnalysis.averageProtein !== null && weeklyAnalysis.pfcAnalysis.averageFat !== null && weeklyAnalysis.pfcAnalysis.averageCarbs !== null,
    `P: ${weeklyAnalysis.pfcAnalysis.averageProtein}, F: ${weeklyAnalysis.pfcAnalysis.averageFat}, C: ${weeklyAnalysis.pfcAnalysis.averageCarbs}`
  );

  // 4ヶ月総合進捗の整合性
  const progressTargetDate = scenarioPatient.programStartDate || '2026-10-01';
  const dietProgress = calculateSixteenWeekDietProgress(
    scenarioPatient,
    65.0,
    55.0,
    null,
    null,
    progressTargetDate
  );
  assert('Day 7', '4ヶ月総合進捗の進捗率正常性 (第0週〜第1週)', 
    dietProgress.courseProgressStatus === 'in_progress' && dietProgress.currentWeekIndex !== null,
    `Status: ${dietProgress.courseProgressStatus}, weekIndex: ${dietProgress.currentWeekIndex}`
  );


  // =========================================================================
  // シナリオ Day 8以降: 新しいInBody登録 & 最新値更新 & 過去履歴保持
  // =========================================================================
  console.log('\n--- [Day 8以降] 継続来院: 新規InBody測定登録 & 最新値更新 & 過去履歴保持 ---');

  const inbodyDay8 = await dataService.addInBodyRecord({
    patientId: scenarioPatient.id,
    measuredAt: '2026-10-08 10:00',
    weight: 63.8, // 65.0kg -> 63.8kg (-1.2kg)
    bodyFatPercentage: 32.8,
    bodyFatMass: 20.9,
    skeletalMuscleMass: 22.4,
    bmr: 1265,
    totalBodyWater: 30.8,
    visceralFatLevel: 5,
    recordType: 'measured',
    measurementCondition: '第2週来院時測定',
    staffComment: '2回目のInBody測定。計画通り体脂肪量減少。',
  });

  assert('Day 8', '2回目InBody登録成功', !!inbodyDay8.id && inbodyDay8.weight === 63.8);

  const updatedInBodies = await dataService.getInBodyRecords(scenarioPatient.id);
  assert('Day 8', 'InBody履歴件数が2件保持されていること', updatedInBodies.length === 2);

  // 最新測定値の抽出確認
  const sortedInBodies = [...updatedInBodies].sort((a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime());
  const latestInBody = sortedInBodies[0];
  assert('Day 8', '最新InBody体重が63.8kgとして抽出されること', latestInBody.weight === 63.8);

  // 4ヶ月進捗における最新体重と体重減少量の再計算
  const progressDay8 = calculateSixteenWeekDietProgress(
    scenarioPatient,
    latestInBody.weight,
    55.0,
    null,
    null,
    '2026-10-08'
  );
  assert('Day 8', '体重減少量の正確な算出 (65.0 - 63.8 = 1.2kg減)', progressDay8.actualWeightLossKg === 1.2);


  // =========================================================================
  // シナリオ リロード確認: 再インスタンス化・再取得での完全一致確認
  // =========================================================================
  console.log('\n--- [リロード確認] 仮想リロード・再取得でのデータ整合性 ---');

  const reloadedPatient = await dataService.getPatientById(scenarioPatient.id);
  const reloadedInBodies = await dataService.getInBodyRecords(scenarioPatient.id);
  const reloadedMeals = await dataService.getMealRecords(scenarioPatient.id);

  assert('リロード', '患者プロファイルの完全一致', 
    reloadedPatient?.profile?.height === 160.0 &&
    reloadedPatient?.profile?.initialWeight === 65.0 &&
    reloadedPatient?.profile?.targetWeight === 55.0
  );

  assert('リロード', 'InBody測定記録件数・数値完全一致', 
    reloadedInBodies.length === 2 &&
    reloadedInBodies.some((b) => b.weight === 65.0) &&
    reloadedInBodies.some((b) => b.weight === 63.8)
  );

  assert('リロード', '食事記録件数・確定ステータス完全一致', 
    reloadedMeals.length === 8 &&
    reloadedMeals.every((m) => m.status === 'staff_confirmed' || m.status === 'staff_corrected')
  );

  // クリーンアップ
  try {
    await dataService.deletePatient(scenarioPatient.id);
    console.log('\n✅ テスト患者のクリーンアップ完了');
  } catch (e) {
    // ignore
  }

  console.log('\n====================================================');
  console.log('シナリオ検証結果サマリー');
  console.log('====================================================');
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;
  console.log(`総項目数: ${results.length}`);
  console.log(`合格: ${passedCount}`);
  console.log(`不合格: ${failedCount}`);

  if (failedCount === 0) {
    console.log('🎉 すべての実運用シナリオ項目に合格しました！');
  } else {
    process.exit(1);
  }
}

runScenarioVerification().catch((err) => {
  console.error('Fatal scenario error:', err);
  process.exit(1);
});
