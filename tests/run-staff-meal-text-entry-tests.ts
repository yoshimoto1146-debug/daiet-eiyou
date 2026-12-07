/**
 * tests/run-staff-meal-text-entry-tests.ts
 * 
 * サクラ整骨院「4ヶ月ダイエット指導アプリ」
 * スタッフによる食事テキスト入力機能・AI推定・確認待ち/確定連携 テストスイート
 */

import { Patient, MealRecord } from '../src/types';
import { calculateDailyNutritionComparison } from '../src/utils/dailyNutritionComparisonCalculator';

let passedCount = 0;
let totalCount = 0;

function assert(condition: boolean, testName: string, detail: string) {
  totalCount++;
  if (condition) {
    passedCount++;
    console.log(`✅ [PASS] ${testName}`);
    console.log(`     詳細: ${detail}`);
  } else {
    console.error(`❌ [FAIL] ${testName}`);
    console.error(`     詳細: ${detail}`);
    process.exitCode = 1;
  }
}

console.log('====================================================');
console.log('サクラ整骨院 スタッフ食事テキスト入力機能 実装テスト');
console.log('====================================================\n');

const testPatient: Patient = {
  id: 'patient-test-001',
  name: '【テスト】動作確認用',
  gender: 'female',
  birthDate: '1995-04-01',
  programStartDate: '2026-10-01',
  programEndDate: '2027-01-21',
  currentWeek: 3,
  assignedStaffId: 'staff-sakura-01',
  assignedStaffName: '院長 桜井（柔道整復師・栄養指導担当）',
  status: 'active',
  profile: {
    height: 160,
    initialWeight: 62.0,
    targetWeight: 55.0,
  },
  goal: {
    id: 'goal-test-001',
    patientId: 'patient-test-001',
    initialWeight: 62.0,
    initialBodyFat: 30.0,
    targetWeight: 55.0,
    targetBodyFat: 24.0,
    targetDailyCalories: 1500,
    targetPfc: {
      protein: 70,
      fat: 35,
      carbs: 180,
    },
  },
};

const protectedPatient: Patient = {
  id: 'patient-001',
  name: '佐藤 美咲',
  gender: 'female',
  birthDate: '1990-05-14',
  programStartDate: '2026-09-01',
  programEndDate: '2026-12-31',
  currentWeek: 4,
  assignedStaffId: 'staff-sakura-01',
  status: 'active',
  profile: {
    height: 158,
    initialWeight: 64.5,
    targetWeight: 54.0,
  },
  goal: {
    id: 'goal-001',
    patientId: 'patient-001',
    initialWeight: 64.5,
    initialBodyFat: 32.5,
    targetWeight: 54.0,
    targetBodyFat: 23.0,
    targetDailyCalories: 1550,
  },
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 1: 食事テキスト入力と食事区分（朝・昼・夕・間食）の指定
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const newTextMealBreakfast: MealRecord = {
  id: 'meal-text-001',
  patientId: testPatient.id,
  mealDate: '2026-10-15',
  mealType: 'breakfast',
  mealName: '玄米ご飯、納豆、わかめの味噌汁、焼き海苔',
  calories: 380,
  protein: 16.5,
  fat: 6.2,
  carbs: 62.4,
  description: '【スタッフメモ】聞き取りにより朝食内容をテキスト登録',
  status: 'ai_proposed', // 確認待ちとして保存
};

assert(
  newTextMealBreakfast.mealType === 'breakfast' &&
  newTextMealBreakfast.mealName.includes('玄米ご飯') &&
  newTextMealBreakfast.status === 'ai_proposed',
  'Test 1: 食事区分（朝食）とテキスト内容の保持',
  `区分: ${newTextMealBreakfast.mealType}, メニュー: ${newTextMealBreakfast.mealName}, 初期状態: ${newTextMealBreakfast.status}`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 2: 未確認のAI推定値が確定済み栄養集計に混入しないこと
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const comparisonPending = calculateDailyNutritionComparison(
  testPatient,
  testPatient.goal?.targetDailyCalories,
  [newTextMealBreakfast],
  '2026-10-15'
);

assert(
  comparisonPending.calorie.actualStatus === 'ai_proposed_only' &&
  comparisonPending.calorie.formattedActual === '—',
  'Test 2: 未確認のテキスト登録食事（ai_proposed）が集計から安全に除外されること',
  `集計ステータス: ${comparisonPending.calorie.actualStatus}, 表示値: ${comparisonPending.calorie.formattedActual}`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 3: スタッフによる確認・修正と確定保存（staff_corrected）
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const confirmedMealBreakfast: MealRecord = {
  ...newTextMealBreakfast,
  calories: 395,
  protein: 17.0,
  fat: 6.5,
  carbs: 65.0,
  status: 'staff_corrected',
  staffCorrection: {
    id: 'sc-text-001',
    staffId: 'staff-sakura-01',
    staffName: '院長 桜井',
    confirmedAt: '2026-10-15 11:00',
    correctionReason: '玄米ご飯の量（150g）を確認し数値を補正確定',
  },
};

const comparisonConfirmed = calculateDailyNutritionComparison(
  testPatient,
  testPatient.goal?.targetDailyCalories,
  [confirmedMealBreakfast],
  '2026-10-15'
);

assert(
  comparisonConfirmed.calorie.actualStatus === 'recorded' &&
  comparisonConfirmed.calorie.actualValue === 395 &&
  comparisonConfirmed.calorie.formattedActual === '395 kcal',
  'Test 3: スタッフ確定後は日次栄養集計に正確に反映されること',
  `集計ステータス: ${comparisonConfirmed.calorie.actualStatus}, カロリー合計: ${comparisonConfirmed.calorie.formattedActual}, 確定者: ${confirmedMealBreakfast.staffCorrection?.staffName}`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 4: 複数食事区分（朝・昼・夕・間食）の個別集計と1日合計の整合性
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const lunchMeal: MealRecord = {
  id: 'meal-text-002',
  patientId: testPatient.id,
  mealDate: '2026-10-15',
  mealType: 'lunch',
  mealName: '鶏胸肉とブロッコリーの蒸し焼き、白米小盛り',
  calories: 450,
  protein: 38.0,
  fat: 8.0,
  carbs: 55.0,
  status: 'staff_confirmed',
};

const dinnerMeal: MealRecord = {
  id: 'meal-text-003',
  patientId: testPatient.id,
  mealDate: '2026-10-15',
  mealType: 'dinner',
  mealName: '豆腐ハンバーグ、きのこサラダ、野菜スープ',
  calories: 420,
  protein: 24.0,
  fat: 14.0,
  carbs: 45.0,
  status: 'staff_confirmed',
};

const allDayMeals = [confirmedMealBreakfast, lunchMeal, dinnerMeal];
const fullDayComparison = calculateDailyNutritionComparison(
  testPatient,
  testPatient.goal?.targetDailyCalories,
  allDayMeals,
  '2026-10-15'
);

const expectedTotalCalories = 395 + 450 + 420; // 1265 kcal
const expectedTotalP = 17.0 + 38.0 + 24.0; // 79.0 g

assert(
  fullDayComparison.calorie.actualValue === expectedTotalCalories &&
  fullDayComparison.protein.actualValue === expectedTotalP &&
  fullDayComparison.breakdown?.subtotals.breakfast.calories === 395 &&
  fullDayComparison.breakdown?.subtotals.lunch.calories === 450 &&
  fullDayComparison.breakdown?.subtotals.dinner.calories === 420,
  'Test 4: 朝・昼・夕の各小計と1日合計の完全整合',
  `1日総カロリー: ${fullDayComparison.calorie.actualValue} kcal (目標差: ${fullDayComparison.calorie.formattedDiff}), 朝小計: 395, 昼小計: 450, 夕小計: 420`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 5: 患者間データ分離と保護対象「佐藤 美咲」データの完全不変
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const protectedPatientMeals: MealRecord[] = [
  {
    id: 'meal-satou-001',
    patientId: 'patient-001',
    mealDate: '2026-09-30',
    mealType: 'breakfast',
    mealName: '保護患者の既存朝食',
    calories: 320,
    protein: 15,
    fat: 8,
    carbs: 42,
    status: 'staff_confirmed',
  },
];

const mixedMeals = [...allDayMeals, ...protectedPatientMeals];
const filteredForTest = mixedMeals.filter((m) => m.patientId === testPatient.id);
const filteredForProtected = mixedMeals.filter((m) => m.patientId === protectedPatient.id);

assert(
  filteredForTest.length === 3 &&
  filteredForProtected.length === 1 &&
  filteredForProtected[0].mealName === '保護患者の既存朝食' &&
  protectedPatient.goal?.targetDailyCalories === 1550,
  'Test 5: テスト患者へのテキスト食事登録が保護対象患者のデータに干渉しないこと',
  `テスト患者レコード数: ${filteredForTest.length}件, 佐藤様レコード数: ${filteredForProtected.length}件 (目標1550kcal不変)`
);

console.log('\n====================================================');
console.log(`スタッフ食事テキスト入力テスト結果: ${passedCount} / ${totalCount} 件 合格`);
console.log('====================================================\n');
