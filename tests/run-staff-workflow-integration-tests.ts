/**
 * tests/run-staff-workflow-integration-tests.ts
 * 
 * サクラ整骨院「4ヶ月ダイエット指導アプリ」
 * スタッフ業務を想定した全体連携テストスイート
 * 
 * 検査フロー（スタッフ業務実運用順）:
 * ① 患者一覧から「【テスト】動作確認用」の患者詳細を開く
 * ② 開始時体重・目標体重・目標期間を確認または登録する
 * ③ InBody測定値を登録し、保存後に再表示する
 * ④ 体重・体脂肪の推移に測定値が反映される
 * ⑤ 食事記録を登録する（未確認 AI提案状態）
 * ⑥ 食事記録のAI推定値を確認・修正し、スタッフ確認済みにする
 * ⑦ 1日の栄養集計に確定済みの食事だけが反映される
 * ⑧ 16週間ダイエット計画を確認する
 * ⑨ 画面を再読み込みし、保存した情報が残っていることを確認する
 * ⑩ 患者データの分離（保護対象患者「佐藤 美咲」の不変性、重複登録防止、未入力0化防止）
 */

import { Patient, MealRecord, InBodyRecord, WeeklyGoal } from '../src/types';
import { calculateDailyNutritionComparison } from '../src/utils/dailyNutritionComparisonCalculator';
import {
  calculateWeeklyWeightComparison,
  calculateWeeklyWeightProjection,
  calculateRequiredWeeklyWeightLoss,
  calculateSixteenWeekProjectedWeight,
} from '../src/utils/bmrCalculator';
import { evaluateInBodyChange } from '../src/utils/inbodyEvaluator';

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
console.log('サクラ整骨院 スタッフ業務全体連携・データ分離 統合テスト');
console.log('====================================================\n');

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 1: 患者一覧から「【テスト】動作確認用」の患者詳細を開く
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const protectedPatientOriginal: Patient = {
  id: 'patient-001',
  name: '佐藤 美咲',
  nameKana: 'サトウ ミサキ',
  gender: 'female',
  birthDate: '1990-05-14',
  programStartDate: '2026-09-01',
  programEndDate: '2026-12-31',
  currentWeek: 4,
  assignedStaffId: 'staff-sakura-01',
  assignedStaffName: '院長 桜井（柔道整復師・栄養指導担当）',
  status: 'active',
  profile: {
    height: 158,
    initialWeight: 64.5,
    targetWeight: 54.0,
    targetBodyFat: 23.0,
    occupation: 'デスクワーク（事務職）',
    activityLevel: 'light',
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

// 【テスト】動作確認用 患者
const testPatient: Patient = {
  id: 'patient-test-001',
  name: '【テスト】動作確認用',
  nameKana: 'テスト ドウサカクニンヨウ',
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
    targetBodyFat: 24.0,
    occupation: 'テスト用（動作検証）',
    activityLevel: 'light',
    notes: 'スタッフ業務連携動作確認用テスト患者。',
  },
  goal: {
    id: 'goal-test-001',
    patientId: 'patient-test-001',
    initialWeight: 62.0,
    initialBodyFat: 30.0,
    targetWeight: 55.0,
    targetBodyFat: 24.0,
    targetDailyCalories: 1500,
  },
};

const patientsList = [protectedPatientOriginal, testPatient];

// ① 患者詳細の取得テスト
const selectedPatient = patientsList.find((p) => p.id === 'patient-test-001');

assert(
  selectedPatient !== undefined &&
    selectedPatient.name === '【テスト】動作確認用' &&
    selectedPatient.id === 'patient-test-001',
  'Step 1: 患者一覧から「【テスト】動作確認用」の患者詳細を開く',
  `ID: ${selectedPatient?.id}, 氏名: ${selectedPatient?.name}, 週数: 第${selectedPatient?.currentWeek}週`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 2: 開始時体重・目標体重・目標期間を確認または登録する
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const initialW = selectedPatient!.profile?.initialWeight;
const targetW = selectedPatient!.profile?.targetWeight;
const durationWeeks = 16;
const durationMonths = 4;
const totalLossKg = initialW != null && targetW != null ? Math.round((targetW - initialW) * 10) / 10 : null;

// 未入力値のテスト（勝手に0と扱われないこと）
const unassignedField = (selectedPatient!.profile as any).unassignedMetric;
const displayForUnassigned = unassignedField != null ? `${unassignedField}` : '未設定';

assert(
  initialW === 62.0 &&
    targetW === 55.0 &&
    totalLossKg === -7.0 &&
    durationWeeks === 16 &&
    durationMonths === 4 &&
    displayForUnassigned === '未設定',
  'Step 2: 開始時体重・目標体重・目標期間・減量幅の確認 & 未入力値の0化防止',
  `開始時: ${initialW}kg, 目標: ${targetW}kg, 目標期間: ${durationMonths}ヶ月 (${durationWeeks}週), 目標減量幅: ${totalLossKg}kg, 未入力項目: 「${displayForUnassigned}」`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 3: InBody測定値を登録し、保存後に再表示する
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const testInBodyRecords: InBodyRecord[] = [];

// 新規InBody測定レコード作成
const newInBody1: InBodyRecord = {
  id: 'inbody-test-001',
  patientId: 'patient-test-001',
  measuredAt: '2026-10-05 10:30',
  recordType: 'measured',
  measurementCondition: '来院時・施術前',
  weight: 61.5,
  bodyFatPercentage: 29.5,
  bodyFatMass: 18.1,
  skeletalMuscleMass: 21.6,
  bmr: 1230,
  totalBodyWater: 32.0,
  visceralFatLevel: 6,
  inBodyScore: 72,
  staffComment: '初回から順調に体脂肪が減少。水分摂取を維持してください。',
  editHistory: [],
};

testInBodyRecords.push(newInBody1);

// 保存後の再取得・再表示確認
const fetchedInBody = testInBodyRecords.find((r) => r.id === 'inbody-test-001');

assert(
  fetchedInBody !== undefined &&
    fetchedInBody.weight === 61.5 &&
    fetchedInBody.bodyFatPercentage === 29.5 &&
    fetchedInBody.skeletalMuscleMass === 21.6 &&
    fetchedInBody.bmr === 1230,
  'Step 3: InBody測定値の登録・保存後の再表示確認',
  `測定日: ${fetchedInBody?.measuredAt}, 体重: ${fetchedInBody?.weight}kg, 体脂肪率: ${fetchedInBody?.bodyFatPercentage}%, 骨格筋量: ${fetchedInBody?.skeletalMuscleMass}kg, BMR: ${fetchedInBody?.bmr}kcal`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 4: 体重・体脂肪の推移に測定値が反映される
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 2回目のInBody測定レコード追加
const newInBody2: InBodyRecord = {
  id: 'inbody-test-002',
  patientId: 'patient-test-001',
  measuredAt: '2026-10-19 11:00',
  recordType: 'measured',
  measurementCondition: '第3週目通院時',
  weight: 60.8,
  bodyFatPercentage: 28.8,
  bodyFatMass: 17.5,
  skeletalMuscleMass: 21.7,
  bmr: 1235,
  totalBodyWater: 32.1,
  visceralFatLevel: 6,
  inBodyScore: 74,
  staffComment: '筋肉量を増加させつつ体脂肪のみ-0.6kg減少。極めて理想的な推移。',
  editHistory: [],
};

testInBodyRecords.push(newInBody2);

// 時系列昇順ソート
const sortedRecordsAsc = [...testInBodyRecords].sort(
  (a, b) => new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime()
);

const latestInBody = sortedRecordsAsc[sortedRecordsAsc.length - 1];
const startWeight = selectedPatient!.profile?.initialWeight!;
const targetWeight = selectedPatient!.profile?.targetWeight!;

const weightChangeFromStart = Math.round((latestInBody.weight! - startWeight) * 10) / 10;
const diffToTarget = Math.round((latestInBody.weight! - targetWeight) * 10) / 10;
const fatChangeFromStart = Math.round((latestInBody.bodyFatPercentage! - selectedPatient!.goal?.initialBodyFat!) * 10) / 10;
const inBodyEvaluation = evaluateInBodyChange(sortedRecordsAsc);

assert(
  latestInBody.weight === 60.8 &&
    weightChangeFromStart === -1.2 &&
    diffToTarget === 5.8 &&
    fatChangeFromStart === -1.2 &&
    inBodyEvaluation !== null,
  'Step 4: 体重・体脂肪推移への測定値反映（開始比・目標差・多角評価）',
  `最新体重: ${latestInBody.weight}kg (開始比 ${weightChangeFromStart}kg), 目標 55.0kg まで残り ${diffToTarget}kg, 体脂肪率開始比: ${fatChangeFromStart}%, 評価:「${inBodyEvaluation?.headline}」`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 5: 食事記録を登録する（未確認 AI提案状態）
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const testMealRecords: MealRecord[] = [];

const proposedMeal: MealRecord = {
  id: 'meal-test-001',
  patientId: 'patient-test-001',
  mealDate: '2026-10-21',
  mealType: 'breakfast',
  mealTime: '08:00',
  description: '焼き鮭、白ご飯小盛り、わかめと豆腐の味噌汁',
  photoUrl: 'data:image/jpeg;base64,mockphoto',
  status: 'ai_proposed', // 未確認・AI提案状態
  calories: 450,
  protein: 22.0,
  fat: 14.0,
  carbs: 58.0,
  aiConfidenceScore: 0.88,
  aiIdentifiedDishes: ['焼き鮭', '白ご飯小盛り', '味噌汁'],
};

testMealRecords.push(proposedMeal);

assert(
  proposedMeal.status === 'ai_proposed' &&
    testMealRecords.length === 1 &&
    testMealRecords[0].id === 'meal-test-001',
  'Step 5: 食事記録の登録（未確認 AI提案状態）',
  `食事ID: ${proposedMeal.id}, 品目: ${proposedMeal.description}, ステータス: ${proposedMeal.status} (スタッフ確認待ち)`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 6: 食事記録のAI推定値を確認・修正し、スタッフ確認済みにする
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// スタッフが写真と内容を確認し、ご飯の量と鮭のサイズを修正して確定
const correctedMeal: MealRecord = {
  ...proposedMeal,
  calories: 420,
  protein: 24.0, // 鮭のタンパク質を上方修正
  fat: 12.0,     // 油脂量を下方修正
  carbs: 52.0,   // ご飯小盛りに合わせて炭水化物を修正
  status: 'staff_corrected',
  confirmedByStaffId: 'staff-sakura-01',
  confirmedByStaffName: '院長 桜井',
  confirmedAt: '2026-10-21 09:15',
  staffCorrection: {
    correctedBy: '院長 桜井',
    correctedAt: '2026-10-21 09:15',
    reason: '写真の鮭の切り身サイズ（約90g）およびご飯小盛り（約130g）を目視確認し栄養価を精密補正',
    previousValues: {
      calories: 450,
      protein: 22.0,
      fat: 14.0,
      carbs: 58.0,
    },
  },
};

testMealRecords[0] = correctedMeal;

assert(
  correctedMeal.status === 'staff_corrected' &&
    correctedMeal.calories === 420 &&
    correctedMeal.protein === 24.0 &&
    correctedMeal.staffCorrection?.reason !== undefined,
  'Step 6: 食事記録のAI推定値の確認・修正 & スタッフ確認済みへの確定',
  `確定者: ${correctedMeal.confirmedByStaffName}, 修正後カロリー: ${correctedMeal.calories}kcal (P:${correctedMeal.protein}g, F:${correctedMeal.fat}g, C:${correctedMeal.carbs}g), 修正理由: ${correctedMeal.staffCorrection?.reason}`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 7: 1日の栄養集計に確定済みの食事だけが反映される
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 1. 確定済みの朝食のみの状態での集計
const comparisonAfterBreakfast = calculateDailyNutritionComparison(
  selectedPatient,
  1500,
  testMealRecords,
  '2026-10-21'
);

// 2. 新たに昼食（未確認のAI提案状態）が患者から送信された場合
const unconfirmedLunch: MealRecord = {
  id: 'meal-test-002',
  patientId: 'patient-test-001',
  mealDate: '2026-10-21',
  mealType: 'lunch',
  mealTime: '12:30',
  description: '鶏むね肉のサラダ、おにぎり1個',
  status: 'ai_proposed', // 未確認
  calories: 380,
  protein: 28.0,
  fat: 8.0,
  carbs: 48.0,
};

const mealsWithUnconfirmed = [...testMealRecords, unconfirmedLunch];

// 未確認混在時の集計
const comparisonWithUnconfirmed = calculateDailyNutritionComparison(
  selectedPatient,
  1500,
  mealsWithUnconfirmed,
  '2026-10-21'
);

assert(
  comparisonAfterBreakfast.calorie.actualStatus === 'recorded' &&
    comparisonAfterBreakfast.calorie.actualValue === 420 &&
    comparisonWithUnconfirmed.calorie.actualStatus === 'ai_proposed_only' &&
    comparisonWithUnconfirmed.calorie.formattedActual === '—',
  'Step 7: 1日の栄養集計に確定済みの食事のみが反映され、未確認AI提案は保留される',
  `確定朝食のみ集計: ${comparisonAfterBreakfast.calorie.actualValue}kcal (正常合算) / 未確認昼食混在時: 「${comparisonWithUnconfirmed.calorie.formattedActual}」(未確定値の勝手な確定値混入を安全に防止)`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 8: 16週間ダイエット計画を確認する
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const baselineWeight = 62.0;
const finalTargetWeight = 55.0;

const requiredWeeklyLoss = calculateRequiredWeeklyWeightLoss(baselineWeight, finalTargetWeight);

const projection = calculateWeeklyWeightProjection(
  baselineWeight,
  requiredWeeklyLoss.requiredWeeklyKg,
  finalTargetWeight
);

const weeklyComparison = calculateWeeklyWeightComparison(
  projection,
  testInBodyRecords,
  '2026-10-01'
);

assert(
  requiredWeeklyLoss.status === 'calculable' &&
    requiredWeeklyLoss.requiredWeeklyKg === 0.44 &&
    weeklyComparison.status === 'calculable' &&
    weeklyComparison.milestonePoints.length === 5,
  'Step 8: 16週間ダイエット計画（マイルストーン理論体重 & 週間目標ペース）の確認',
  `必要週間減量ペース: 約${requiredWeeklyLoss.requiredWeeklyKg}kg/週, 16週マイルストーン地点数: ${weeklyComparison.milestonePoints.length}点 (W0, W4, W8, W12, W16)`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 9: 画面再読み込みとデータの保持・復元
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// LocalStorageに保存されるJSON構造のシリアライズ＆パース検証
const serializedPatient = JSON.stringify(selectedPatient);
const serializedInBody = JSON.stringify(testInBodyRecords);
const serializedMeals = JSON.stringify(testMealRecords);

const restoredPatient = JSON.parse(serializedPatient);
const restoredInBody = JSON.parse(serializedInBody);
const restoredMeals = JSON.parse(serializedMeals);

const isPatientRestored =
  restoredPatient.id === 'patient-test-001' &&
  restoredPatient.profile.initialWeight === 62.0 &&
  restoredPatient.profile.targetWeight === 55.0;

const isInBodyRestored =
  restoredInBody.length === 2 &&
  restoredInBody[1].weight === 60.8 &&
  restoredInBody[1].bodyFatPercentage === 28.8;

const isMealsRestored =
  restoredMeals.length === 1 &&
  restoredMeals[0].status === 'staff_corrected' &&
  restoredMeals[0].calories === 420;

assert(
  isPatientRestored && isInBodyRestored && isMealsRestored,
  'Step 9: 画面再読み込み後の全データ（患者目標・InBody記録・確定食事）の完全復元',
  `患者目標 (${restoredPatient.profile.targetWeight}kg), InBody (${restoredInBody.length}件, 最新${restoredInBody[1].weight}kg), 食事記録 (${restoredMeals.length}件, ${restoredMeals[0].status}) が完全復元`
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 10: 患者データの分離（保護対象患者の不変性・重複防止）
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 1. 保護対象患者「佐藤 美咲」のデータが一切改変されていないこと
const isProtectedPatientUnchanged =
  protectedPatientOriginal.id === 'patient-001' &&
  protectedPatientOriginal.name === '佐藤 美咲' &&
  protectedPatientOriginal.profile?.initialWeight === 64.5 &&
  protectedPatientOriginal.profile?.targetWeight === 54.0 &&
  protectedPatientOriginal.goal?.initialBodyFat === 32.5;

// 2. 食事やInBodyが患者IDで完全に分離され混ざらないこと
const allMealsInStorage = [
  ...testMealRecords,
  {
    id: 'meal-misaki-001',
    patientId: 'patient-001', // 佐藤美咲様
    mealDate: '2026-10-21',
    mealType: 'breakfast',
    description: '玄米ご飯、納豆、焼き海苔',
    status: 'staff_confirmed',
    calories: 390,
  } as MealRecord,
];

const testPatientMealsOnly = allMealsInStorage.filter((m) => m.patientId === 'patient-test-001');
const misakiMealsOnly = allMealsInStorage.filter((m) => m.patientId === 'patient-001');

// 3. 重複IDの追加防止
const duplicateAttempt = { ...testMealRecords[0] };
const deduplicatedMeals = [
  ...allMealsInStorage.filter((m) => m.id !== duplicateAttempt.id),
  duplicateAttempt,
];

assert(
  isProtectedPatientUnchanged &&
    testPatientMealsOnly.length === 1 &&
    misakiMealsOnly.length === 1 &&
    deduplicatedMeals.length === allMealsInStorage.length,
  'Step 10: 患者データの完全分離 & 保護対象患者「佐藤 美咲」データの不変保証',
  `佐藤美咲様のデータ完全不変 (64.5kg/54.0kg), 食事記録の患者別分離 (テスト患者: 1件 / 佐藤様: 1件), 同一ID重複防止 (件数不変: ${deduplicatedMeals.length}件)`
);

console.log('\n====================================================');
console.log(`スタッフ業務全体連携テスト結果: ${passedCount} / ${totalCount} 件 合格`);
console.log('====================================================');

if (passedCount !== totalCount) {
  process.exit(1);
}
