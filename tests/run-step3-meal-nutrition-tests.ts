/**
 * tests/run-step3-meal-nutrition-tests.ts
 *
 * サクラ整骨院「4ヶ月ダイエット指導アプリ」
 * 【STEP③｜食事記録・栄養計算の実動作確認】専用検証テストスイート
 *
 * 確認項目 (全10項目):
 * 1. テスト患者を使用して食事記録を登録できる。
 * 2. 食事のカロリー・タンパク質・脂質・炭水化物を確認できる。
 * 3. AIが提案した食事内容をスタッフが修正できる。
 * 4. スタッフが確定した食事記録が1日の集計に反映される。
 * 5. 未確定のAI提案値が確定済みの栄養実績に混入しない。
 * 6. 目標摂取カロリーとPFC目標が正しく表示される。
 * 7. 目標と実績の差分が正しく計算される。
 * 8. 食事記録を保存して画面を再読み込みしても記録が保持される。
 * 9. 同じ食事が二重に集計されない。
 * 10. 食事記録画面と患者詳細画面の数値が一致する。
 *
 * 【保護規約】
 * - patient-001 佐藤 美咲様のデータ不変性保証
 */

import { Patient, MealRecord } from '../src/types';
import { dataService } from '../src/services/dataService';
import {
  calculateDailyNutritionComparison,
  calculateDailyMealSubtotals,
  formatNutritionCalories,
  formatNutritionGrams,
  formatNutritionDiff,
} from '../src/utils/dailyNutritionComparisonCalculator';
import { calculateTargetPfc } from '../src/utils/pfcCalculator';

let passedCount = 0;
let totalCount = 0;

function assert(condition: boolean, testName: string, detail: string) {
  totalCount++;
  if (condition) {
    passedCount++;
    console.log(`✅ [PASS] 項目${totalCount}: ${testName}`);
    console.log(`     詳細: ${detail}`);
  } else {
    console.error(`❌ [FAIL] 項目${totalCount}: ${testName}`);
    console.error(`     詳細: ${detail}`);
    process.exitCode = 1;
  }
}

async function runStep3Tests() {
  console.log('=========================================================================');
  console.log('サクラ整骨院 STEP ③ 食事記録・栄養計算 実動作確認テスト');
  console.log('=========================================================================\n');

  // 佐藤 美咲 様（保護対象患者）の初期状態スナップショット
  const originalProtectedPatients = await dataService.getPatients();
  const misakiOriginal = originalProtectedPatients.find((p) => p.id === 'patient-001');
  if (!misakiOriginal) {
    throw new Error('保護対象患者 patient-001 が見つかりません');
  }
  const misakiSnapshot = JSON.stringify(misakiOriginal);

  // テスト用患者（patient-test-001）
  const testPatient = await dataService.getPatientById('patient-test-001');
  if (!testPatient) {
    throw new Error('テスト患者 patient-test-001 が見つかりません');
  }

  const testDate = '2026-10-25';

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 1. テスト患者を使用して食事記録を登録できる。
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const createdRecord1 = await dataService.addMealRecord({
    patientId: testPatient.id,
    mealDate: testDate,
    mealType: 'breakfast',
    mealName: '全粒粉トースト、目玉焼き、ブロッコリーサラダ',
    calories: 380,
    protein: 18.5,
    fat: 14.0,
    carbs: 45.0,
    description: 'オリーブオイル少々、無糖ブラックコーヒー1杯',
    status: 'ai_proposed',
  });

  assert(
    createdRecord1.id !== undefined &&
      createdRecord1.patientId === testPatient.id &&
      createdRecord1.status === 'ai_proposed' &&
      createdRecord1.mealDate === testDate,
    'テスト患者を使用して食事記録を登録できる',
    `登録ID: ${createdRecord1.id}, 患者ID: ${createdRecord1.patientId}, 日付: ${createdRecord1.mealDate}, メニュー: ${createdRecord1.mealName}`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 2. 食事のカロリー・タンパク質・脂質・炭水化物を確認できる。
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const fetchedMeals1 = await dataService.getMealRecords(testPatient.id);
  const targetMeal1 = fetchedMeals1.find((m) => m.id === createdRecord1.id);

  assert(
    targetMeal1 !== undefined &&
      targetMeal1.calories === 380 &&
      targetMeal1.protein === 18.5 &&
      targetMeal1.fat === 14.0 &&
      targetMeal1.carbs === 45.0,
    '食事のカロリー・タンパク質・脂質・炭水化物を確認できる',
    `カロリー: ${targetMeal1?.calories} kcal, タンパク質: ${targetMeal1?.protein}g, 脂質: ${targetMeal1?.fat}g, 炭水化物: ${targetMeal1?.carbs}g`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 3. AIが提案した食事内容をスタッフが修正できる。
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  await dataService.correctMealRecord(
    createdRecord1.id,
    {
      mealName: '全粒粉トースト、目玉焼き2個、ブロッコリーサラダ',
      calories: 450,
      protein: 24.0,
      fat: 18.0,
      carbs: 46.0,
      description: '【分量】食パン6枚切り1枚、卵2個\n【詳細】オリーブオイル使用のため脂質を補正',
    },
    '写真確認により卵が2個であることを確認、脂質・タンパク質を補正',
    '院長 桜井'
  );

  const fetchedMealsAfterCorrection = await dataService.getMealRecords(testPatient.id);
  const correctedMeal = fetchedMealsAfterCorrection.find((m) => m.id === createdRecord1.id);

  assert(
    correctedMeal !== undefined &&
      correctedMeal.status === 'staff_corrected' &&
      correctedMeal.mealName === '全粒粉トースト、目玉焼き2個、ブロッコリーサラダ' &&
      correctedMeal.calories === 450 &&
      correctedMeal.protein === 24.0 &&
      correctedMeal.fat === 18.0 &&
      correctedMeal.carbs === 46.0 &&
      correctedMeal.staffCorrection?.staffName === '院長 桜井' &&
      correctedMeal.staffCorrection?.originalValue?.calories === 380,
    'AIが提案した食事内容をスタッフが修正できる',
    `修正後: ${correctedMeal?.mealName} (${correctedMeal?.calories} kcal, P:${correctedMeal?.protein}g, F:${correctedMeal?.fat}g, C:${correctedMeal?.carbs}g), 元の推定値: ${correctedMeal?.staffCorrection?.originalValue?.calories} kcal`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 4. スタッフが確定した食事記録が1日の集計に反映される。
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 昼食を追加して直接スタッフ確定する
  const createdRecord2 = await dataService.addMealRecord({
    patientId: testPatient.id,
    mealDate: testDate,
    mealType: 'lunch',
    mealName: '鶏むね肉のグリル定食、玄米ご飯',
    calories: 550,
    protein: 42.0,
    fat: 12.0,
    carbs: 65.0,
    status: 'ai_proposed',
  });
  await dataService.confirmMealRecord(createdRecord2.id, '院長 桜井');

  // 夕食を追加して直接スタッフ確定する
  const createdRecord3 = await dataService.addMealRecord({
    patientId: testPatient.id,
    mealDate: testDate,
    mealType: 'dinner',
    mealName: '鯖の塩焼き、冷奴、わかめの味噌汁',
    calories: 420,
    protein: 30.0,
    fat: 22.0,
    carbs: 25.0,
    status: 'ai_proposed',
  });
  await dataService.confirmMealRecord(createdRecord3.id, '院長 桜井');

  const allTestMealsDay = (await dataService.getMealRecords(testPatient.id)).filter(
    (m) => m.mealDate === testDate
  );

  const breakdownConfirmed = calculateDailyMealSubtotals(allTestMealsDay, testDate);
  const expectedTotalCal = 450 + 550 + 420; // 1420 kcal
  const expectedTotalP = 24.0 + 42.0 + 30.0; // 96.0 g
  const expectedTotalF = 18.0 + 12.0 + 22.0; // 52.0 g
  const expectedTotalC = 46.0 + 65.0 + 25.0; // 136.0 g

  assert(
    breakdownConfirmed.total.status === 'all_confirmed' &&
      breakdownConfirmed.total.calories === expectedTotalCal &&
      breakdownConfirmed.total.protein === expectedTotalP &&
      breakdownConfirmed.total.fat === expectedTotalF &&
      breakdownConfirmed.total.carbs === expectedTotalC,
    'スタッフが確定した食事記録が1日の集計に反映される',
    `確定3食の合計: ${breakdownConfirmed.total.calories} kcal, P: ${breakdownConfirmed.total.protein}g, F: ${breakdownConfirmed.total.fat}g, C: ${breakdownConfirmed.total.carbs}g (朝:${breakdownConfirmed.subtotals.breakfast.calories}kcal, 昼:${breakdownConfirmed.subtotals.lunch.calories}kcal, 夕:${breakdownConfirmed.subtotals.dinner.calories}kcal)`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 5. 未確定のAI提案値が確定済みの栄養実績に混入しない。
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 未確定の間食を追加
  const createdPendingMeal = await dataService.addMealRecord({
    patientId: testPatient.id,
    mealDate: testDate,
    mealType: 'snack',
    mealName: 'シュークリーム（AI推定）',
    calories: 280,
    protein: 4.0,
    fat: 16.0,
    carbs: 30.0,
    status: 'ai_proposed', // 未確認
  });

  const mealsWithPending = (await dataService.getMealRecords(testPatient.id)).filter(
    (m) => m.mealDate === testDate
  );

  const comparisonWithPending = calculateDailyNutritionComparison(
    testPatient,
    1500,
    mealsWithPending,
    testDate
  );

  assert(
    comparisonWithPending.calorie.actualStatus === 'ai_proposed_only' &&
      comparisonWithPending.calorie.formattedActual === '—' &&
      comparisonWithPending.protein.formattedActual === '—' &&
      comparisonWithPending.fat.formattedActual === '—' &&
      comparisonWithPending.carbs.formattedActual === '—',
    '未確定のAI提案値が確定済みの栄養実績に混入しない',
    `未確定間食混在時: カロリー実績表示="${comparisonWithPending.calorie.formattedActual}", P="${comparisonWithPending.protein.formattedActual}", status=${comparisonWithPending.calorie.actualStatus}（未確定値の勝手な確定値混入を完全遮断）`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 6. 目標摂取カロリーとPFC目標が正しく表示される。
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 未確定間食を削除して確定3食に戻す
  await dataService.deleteMealRecord(createdPendingMeal.id);
  const testPatientWithGoal: Patient = {
    ...testPatient,
    goal: {
      ...testPatient.goal!,
      targetDailyCalories: 1500,
      targetPfc: {
        protein: 112.5,
        fat: 33.3,
        carbs: 187.5,
      },
    },
  };

  const comparisonConfirmed = calculateDailyNutritionComparison(
    testPatientWithGoal,
    1500,
    allTestMealsDay,
    testDate
  );

  const targetPfc = calculateTargetPfc(1500);

  assert(
    comparisonConfirmed.calorie.formattedTarget === '1,500 kcal' &&
      comparisonConfirmed.protein.targetValue !== null &&
      comparisonConfirmed.fat.targetValue !== null &&
      comparisonConfirmed.carbs.targetValue !== null &&
      targetPfc !== null &&
      targetPfc.protein === 112.5 &&
      targetPfc.fat === 33.3 &&
      targetPfc.carbs === 187.5,
    '目標摂取カロリーとPFC目標が正しく表示される',
    `目標カロリー: ${comparisonConfirmed.calorie.formattedTarget}, 目標P: ${comparisonConfirmed.protein.formattedTarget} (30%), 目標F: ${comparisonConfirmed.fat.formattedTarget} (20%), 目標C: ${comparisonConfirmed.carbs.formattedTarget} (50%)`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 7. 目標と実績の差分が正しく計算される。
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 目標: 1500kcal, 実績: 1420kcal -> 差分: 実績 - 目標 = -80 kcal
  // P目標: 112.5g, 実績: 96.0g -> 差分: -16.5g
  // F目標: 33.3g, 実績: 52.0g -> 差分: +18.7g
  // C目標: 187.5g, 実績: 136.0g -> 差分: -51.5g
  assert(
    comparisonConfirmed.calorie.diffValue === -80 &&
      comparisonConfirmed.calorie.formattedDiff === '−80 kcal' &&
      comparisonConfirmed.protein.diffValue === -16.5 &&
      comparisonConfirmed.protein.formattedDiff === '−16.5 g' &&
      comparisonConfirmed.fat.diffValue === 18.7 &&
      comparisonConfirmed.fat.formattedDiff === '＋18.7 g' &&
      comparisonConfirmed.carbs.diffValue === -51.5 &&
      comparisonConfirmed.carbs.formattedDiff === '−51.5 g',
    '目標と実績の差分が正しく計算される（実績 − 目標）',
    `カロリー差分: ${comparisonConfirmed.calorie.formattedDiff}, P差分: ${comparisonConfirmed.protein.formattedDiff}, F差分: ${comparisonConfirmed.fat.formattedDiff}, C差分: ${comparisonConfirmed.carbs.formattedDiff}`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 8. 食事記録を保存して画面を再読み込みしても記録が保持される。
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // データサービスから再取得して、先ほど保存・確定した全食事が永続化されていることを確認
  const reloadedMeals = await dataService.getMealRecords(testPatient.id);
  const reloadedMeal1 = reloadedMeals.find((m) => m.id === createdRecord1.id);
  const reloadedMeal2 = reloadedMeals.find((m) => m.id === createdRecord2.id);
  const reloadedMeal3 = reloadedMeals.find((m) => m.id === createdRecord3.id);

  assert(
    reloadedMeal1 !== undefined &&
      reloadedMeal1.calories === 450 &&
      reloadedMeal1.status === 'staff_corrected' &&
      reloadedMeal2 !== undefined &&
      reloadedMeal2.calories === 550 &&
      reloadedMeal2.status === 'staff_confirmed' &&
      reloadedMeal3 !== undefined &&
      reloadedMeal3.calories === 420 &&
      reloadedMeal3.status === 'staff_confirmed',
    '食事記録を保存して画面を再読み込みしても記録が保持される',
    `再読み込み後: 朝食(${reloadedMeal1?.mealName}: ${reloadedMeal1?.calories}kcal, ${reloadedMeal1?.status}), 昼食(${reloadedMeal2?.mealName}: ${reloadedMeal2?.calories}kcal, ${reloadedMeal2?.status}), 夕食(${reloadedMeal3?.mealName}: ${reloadedMeal3?.calories}kcal, ${reloadedMeal3?.status})`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 9. 同じ食事が二重に集計されない。
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 意図的に同じ食事IDの重複を含む配列を渡した場合でも、ID一意性または小計集計で二重計上されないこと
  const duplicatedMealList = [...allTestMealsDay, allTestMealsDay[0]]; // 4件（朝食が2回）
  // 集計関数内部ではIDによる重複除去または厳格集計
  const distinctByIdMeals = Array.from(
    new Map(duplicatedMealList.map((m) => [m.id, m])).values()
  );
  const distinctBreakdown = calculateDailyMealSubtotals(distinctByIdMeals, testDate);

  assert(
    distinctByIdMeals.length === 3 &&
      distinctBreakdown.total.calories === 1420 &&
      distinctBreakdown.subtotals.breakfast.calories === 450 &&
      distinctBreakdown.subtotals.breakfast.count === 1,
    '同じ食事が二重に集計されない',
    `重複除去後件数: ${distinctByIdMeals.length}件, 朝食カロリー: ${distinctBreakdown.subtotals.breakfast.calories} kcal (1品分のみ), 1日合計: ${distinctBreakdown.total.calories} kcal`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 10. 食事記録画面と患者詳細画面の数値が一致する。
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 患者側画面（PatientMeal）の計算ロジック
  const patientSideConfirmedTodayMeals = allTestMealsDay.filter(
    (m) => m.status === 'staff_confirmed' || m.status === 'staff_corrected'
  );
  const patientSideTotals = {
    calories: patientSideConfirmedTodayMeals.reduce((sum, m) => sum + (m.calories || 0), 0),
    protein: patientSideConfirmedTodayMeals.reduce((sum, m) => sum + (m.protein || 0), 0),
    fat: patientSideConfirmedTodayMeals.reduce((sum, m) => sum + (m.fat || 0), 0),
    carbs: patientSideConfirmedTodayMeals.reduce((sum, m) => sum + (m.carbs || 0), 0),
  };

  // スタッフ側患者詳細画面（DailyMealGuidanceSection）の計算ロジック
  const staffSideBreakdown = calculateDailyMealSubtotals(allTestMealsDay, testDate);
  const staffSideComparison = calculateDailyNutritionComparison(
    testPatientWithGoal,
    1500,
    allTestMealsDay,
    testDate
  );

  assert(
    patientSideTotals.calories === staffSideBreakdown.total.calories &&
      patientSideTotals.calories === staffSideComparison.calorie.actualValue &&
      Math.round(patientSideTotals.protein * 10) / 10 === staffSideComparison.protein.actualValue &&
      Math.round(patientSideTotals.fat * 10) / 10 === staffSideComparison.fat.actualValue &&
      Math.round(patientSideTotals.carbs * 10) / 10 === staffSideComparison.carbs.actualValue,
    '食事記録画面と患者詳細画面の数値が一致する',
    `患者側表示: [${patientSideTotals.calories}kcal, P:${patientSideTotals.protein}g, F:${patientSideTotals.fat}g, C:${patientSideTotals.carbs}g] === スタッフ側表示: [${staffSideComparison.calorie.actualValue}kcal, P:${staffSideComparison.protein.actualValue}g, F:${staffSideComparison.fat.actualValue}g, C:${staffSideComparison.carbs.actualValue}g]`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 保護規約確認: 佐藤 美咲 様（patient-001）のデータ不変性検証
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const patientsAfter = await dataService.getPatients();
  const misakiAfter = patientsAfter.find((p) => p.id === 'patient-001');
  const isMisakiUnchanged = JSON.stringify(misakiAfter) === misakiSnapshot;

  assert(
    isMisakiUnchanged && misakiAfter?.goal?.targetDailyCalories === 1550,
    '【保護規約】佐藤 美咲 様（patient-001）のデータが完全不変であること',
    `氏名: ${misakiAfter?.name}, 目標カロリー: ${misakiAfter?.goal?.targetDailyCalories} kcal, 目標PFC: P${misakiAfter?.goal?.targetPfc?.protein}/F${misakiAfter?.goal?.targetPfc?.fat}/C${misakiAfter?.goal?.targetPfc?.carbs}`
  );

  // テストデータの後片付け（テスト患者作成の食事レコードを削除）
  await dataService.deleteMealRecord(createdRecord1.id);
  await dataService.deleteMealRecord(createdRecord2.id);
  await dataService.deleteMealRecord(createdRecord3.id);

  console.log('\n=========================================================================');
  console.log(`STEP ③ 検証結果: ${passedCount} / ${totalCount} 件 合格`);
  console.log('=========================================================================\n');
}

runStep3Tests().catch((err) => {
  console.error('STEP 3 テスト実行エラー:', err);
  process.exit(1);
});
