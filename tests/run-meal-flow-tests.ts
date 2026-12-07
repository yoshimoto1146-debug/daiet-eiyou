import { calculateDailyNutritionComparison, calculateDailyMealSubtotals } from '../src/utils/dailyNutritionComparisonCalculator';
import { MealRecord, Patient } from '../src/types';
import { dataService } from '../src/services/dataService';

async function runMealFlowTests() {
  console.log('====================================================');
  console.log('サクラ整骨院 食事記録確認・修正・確定・栄養集計 検証テスト');
  console.log('====================================================');

  let passed = 0;
  let total = 0;

  function assert(name: string, condition: boolean, detail: string) {
    total++;
    if (condition) {
      console.log(`✅ [PASS] Test ${total}: ${name}`);
      console.log(`    詳細: ${detail}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] Test ${total}: ${name}`);
      console.error(`    詳細: ${detail}`);
      process.exitCode = 1;
    }
  }

  const mockPatient: Patient = {
    id: 'test-patient-meal',
    name: '田中 花子',
    birthDate: '1988-05-15',
    gender: 'female',
    height: 158,
    initialWeight: 65,
    currentWeight: 63,
    targetWeight: 55,
    activityLevel: 'light',
    goal: {
      targetDailyCalories: 1600,
      targetPfc: {
        protein: 120,
        fat: 36,
        carbs: 200,
      },
    },
    createdAt: '2026-01-01',
  };

  const testDate = '2026-03-15';

  // 1. 小計集計テスト（未登録時の安全な挙動）
  const emptyBreakdown = calculateDailyMealSubtotals([], testDate);
  assert(
    '未登録日の小計・合計集計',
    emptyBreakdown.total.status === 'no_records' &&
    emptyBreakdown.subtotals.breakfast.calories === 0 &&
    emptyBreakdown.subtotals.breakfast.count === 0 &&
    emptyBreakdown.total.calories === 0,
    `未登録日は安全に0件かつstatus=no_records (totalStatus: ${emptyBreakdown.total.status})`
  );

  // 2. 朝・昼・夕・間食の各小計と確定済み合算の検証
  const testMeals: MealRecord[] = [
    {
      id: 'm1',
      patientId: 'test-patient-meal',
      mealDate: testDate,
      mealType: 'breakfast',
      mealName: 'ご飯、納豆、味噌汁',
      calories: 450,
      protein: 18,
      fat: 10,
      carbs: 72,
      createdAt: '08:00',
      status: 'staff_confirmed',
    },
    {
      id: 'm2',
      patientId: 'test-patient-meal',
      mealDate: testDate,
      mealType: 'lunch',
      mealName: '鶏胸肉定食',
      calories: 650,
      protein: 45,
      fat: 15,
      carbs: 80,
      createdAt: '12:30',
      status: 'staff_confirmed',
    },
    {
      id: 'm3',
      patientId: 'test-patient-meal',
      mealDate: testDate,
      mealType: 'dinner',
      mealName: '焼き魚、サラダ',
      calories: 400,
      protein: 30,
      fat: 12,
      carbs: 40,
      createdAt: '19:00',
      status: 'staff_confirmed',
    },
    {
      id: 'm4',
      patientId: 'test-patient-meal',
      mealDate: testDate,
      mealType: 'snack',
      mealName: 'ギリシャヨーグルト',
      calories: 100,
      protein: 10,
      fat: 0,
      carbs: 15,
      createdAt: '15:30',
      status: 'staff_confirmed',
    },
  ];

  const breakdown = calculateDailyMealSubtotals(testMeals, testDate);
  const expectedTotalCal = 450 + 650 + 400 + 100; // 1600 kcal
  const expectedTotalP = 18 + 45 + 30 + 10; // 103 g
  const expectedTotalF = 10 + 15 + 12 + 0; // 37 g
  const expectedTotalC = 72 + 80 + 40 + 15; // 207 g

  assert(
    '各食小計（朝・昼・夕・間食）の正確性',
    breakdown.subtotals.breakfast.calories === 450 &&
    breakdown.subtotals.lunch.calories === 650 &&
    breakdown.subtotals.dinner.calories === 400 &&
    breakdown.subtotals.snack.calories === 100,
    `朝: ${breakdown.subtotals.breakfast.calories} kcal, 昼: ${breakdown.subtotals.lunch.calories} kcal, 夕: ${breakdown.subtotals.dinner.calories} kcal, 間食: ${breakdown.subtotals.snack.calories} kcal`
  );

  assert(
    '1日総合計の集計正確性',
    breakdown.total.calories === expectedTotalCal &&
    breakdown.total.protein === expectedTotalP &&
    breakdown.total.fat === expectedTotalF &&
    breakdown.total.carbs === expectedTotalC &&
    breakdown.total.status === 'all_confirmed',
    `総カロリー: ${breakdown.total.calories} kcal, P: ${breakdown.total.protein}g, F: ${breakdown.total.fat}g, C: ${breakdown.total.carbs}g`
  );

  // 3. 未確定（ai_proposed）が混在する場合の安全性検証
  const mixedMeals: MealRecord[] = [
    ...testMeals.slice(0, 3), // 朝、昼、夕は確定済み (1500 kcal)
    {
      id: 'm-pending',
      patientId: 'test-patient-meal',
      mealDate: testDate,
      mealType: 'snack',
      mealName: 'ケーキ（推定）',
      calories: 350,
      protein: 5,
      fat: 18,
      carbs: 42,
      createdAt: '16:00',
      status: 'ai_proposed', // 未確認
    },
  ];

  const mixedBreakdown = calculateDailyMealSubtotals(mixedMeals, testDate);
  assert(
    '未確定記録混在時の小計ステータス分離',
    mixedBreakdown.subtotals.snack.status === 'pending' &&
    mixedBreakdown.subtotals.snack.pendingCount === 1 &&
    mixedBreakdown.subtotals.snack.confirmedCount === 0 &&
    mixedBreakdown.total.status === 'partially_confirmed',
    `間食status: ${mixedBreakdown.subtotals.snack.status}, totalStatus: ${mixedBreakdown.total.status}`
  );

  // 4. 目標との比較（実績 − 目標）の検証
  const comparison = calculateDailyNutritionComparison(
    mockPatient,
    1600,
    testMeals,
    testDate
  );
  assert(
    '目標カロリーとの比較差分計算',
    comparison.calorie.targetValue === 1600 &&
    comparison.calorie.actualValue === 1600 &&
    comparison.calorie.diffValue === 0 &&
    comparison.calorie.formattedDiff === '0 kcal',
    `目標: ${comparison.calorie.formattedTarget}, 実績: ${comparison.calorie.formattedActual}, 差: ${comparison.calorie.formattedDiff}`
  );

  // 5. 食事の追加 -> 修正確定 -> DB/LocalStorage保存の統合検証
  const addedMeal = await dataService.addMealRecord({
    patientId: 'test-patient-meal',
    mealDate: '2026-03-16',
    mealType: 'lunch',
    mealName: 'ラーメン（AI推定値）',
    calories: 750,
    protein: 20,
    fat: 28,
    carbs: 105,
    description: '醤油ラーメン1杯',
    status: 'ai_proposed',
  });

  assert(
    '初期AI食事記録の登録（status: ai_proposed）',
    addedMeal.id !== undefined &&
    addedMeal.status === 'ai_proposed' &&
    addedMeal.mealName === 'ラーメン（AI推定値）',
    `登録ID: ${addedMeal.id}, status: ${addedMeal.status}`
  );

  // スタッフによる修正確定（日付変更、食品名変更、PFC補正、分量追記）
  const newDate = '2026-03-17';
  await dataService.correctMealRecord(
    addedMeal.id,
    {
      mealDate: newDate,
      mealType: 'dinner',
      mealName: 'チャーシュー麺',
      calories: 820,
      protein: 32,
      fat: 30,
      carbs: 100,
      description: '【分量】大盛り1杯\n【詳細】スープ半分残し',
    },
    '写真照合によりチャーシュー増量およびスープ残しを反映',
    '院長 桜井'
  );

  // 保存後のレコードを再取得
  const allMeals = await dataService.getMealRecords('test-patient-meal');
  const savedCorrected = allMeals.find((m) => m.id === addedMeal.id);

  assert(
    'スタッフ修正確定後の永続化・ステータス更新 (staff_corrected)',
    savedCorrected !== undefined &&
    savedCorrected.status === 'staff_corrected' &&
    savedCorrected.mealDate === newDate &&
    savedCorrected.mealType === 'dinner' &&
    savedCorrected.mealName === 'チャーシュー麺' &&
    savedCorrected.calories === 820 &&
    savedCorrected.protein === 32,
    `更新後: ${savedCorrected?.mealDate} ${savedCorrected?.mealType} ${savedCorrected?.mealName} (${savedCorrected?.calories} kcal, status: ${savedCorrected?.status})`
  );

  assert(
    '修正前AI推定値スナップショットの保全（混同防止）',
    savedCorrected?.staffCorrection?.originalValue !== undefined &&
    savedCorrected?.staffCorrection?.originalValue.calories === 750 &&
    savedCorrected?.staffCorrection?.originalValue.mealName === 'ラーメン（AI推定値）' &&
    savedCorrected?.staffCorrection?.staffName === '院長 桜井',
    `元の値: ${savedCorrected?.staffCorrection?.originalValue?.mealName} (${savedCorrected?.staffCorrection?.originalValue?.calories} kcal), 確定者: ${savedCorrected?.staffCorrection?.staffName}`
  );

  // 直接確定テスト（confirmMealRecord）
  const mealToConfirm = await dataService.addMealRecord({
    patientId: 'test-patient-meal',
    mealDate: '2026-03-18',
    mealType: 'breakfast',
    mealName: '納豆ご飯',
    calories: 380,
    protein: 15,
    fat: 6,
    carbs: 65,
    status: 'ai_proposed',
  });

  await dataService.confirmMealRecord(mealToConfirm.id, '担当スタッフ');
  const allMealsAfterConfirm = await dataService.getMealRecords('test-patient-meal');
  const confirmedResult = allMealsAfterConfirm.find((m) => m.id === mealToConfirm.id);

  assert(
    'スタッフ確認確定の永続化 (status: staff_confirmed)',
    confirmedResult !== undefined &&
    confirmedResult.status === 'staff_confirmed' &&
    confirmedResult.staffCorrection?.staffName === '担当スタッフ',
    `確定後status: ${confirmedResult?.status}, 確定スタッフ: ${confirmedResult?.staffCorrection?.staffName}`
  );

  // クリーンアップ
  await dataService.deleteMealRecord(addedMeal.id);
  await dataService.deleteMealRecord(mealToConfirm.id);

  console.log('====================================================');
  console.log(`食事フロー統合検証: ${passed} / ${total} 件 合格`);
  console.log('====================================================');
}

runMealFlowTests().catch((e) => {
  console.error('Test execution failed:', e);
  process.exit(1);
});
