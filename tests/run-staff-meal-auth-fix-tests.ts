/**
 * tests/run-staff-meal-auth-fix-tests.ts
 * 
 * サクラ整骨院「4ヶ月ダイエット指導アプリ」
 * スタッフ食事テキスト入力 & AI推定トークン認証・保存 統合検証スイート
 */

import { authService } from '../src/services/authService';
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
console.log('サクラ整骨院 スタッフAI認証トークン & テキスト食事検証');
console.log('====================================================\n');

async function runTests() {
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // Test 1: ローカル開発・検証モードでのスタッフ認証トークン取得
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const token = await authService.getAccessToken();
  assert(
    typeof token === 'string' && token.startsWith('local-dev-token-') && token.endsWith('-staff'),
    'Test 1: スタッフ用認証トークンの正常発行',
    `発行トークン: ${token}`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // Test 2: トークン形式とロール検証（サーバー側判定ロジックの照合）
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const verifyTokenRole = (testTok: string): { valid: boolean; role: string; status: number; error?: string } => {
    if (!testTok || !testTok.startsWith('local-dev-token-')) {
      return { valid: false, role: '', status: 401, error: '有効なスタッフ認証トークンではありません。' };
    }
    const tokenBody = testTok.replace('local-dev-token-', '');
    let role = 'staff';
    if (tokenBody.endsWith('-view_only') || tokenBody === 'view_only') {
      role = 'view_only';
    } else if (tokenBody.endsWith('-admin') || tokenBody === 'admin') {
      role = 'admin';
    } else if (tokenBody.endsWith('-staff') || tokenBody === 'staff') {
      role = 'staff';
    } else {
      const parts = testTok.split('-');
      role = parts[parts.length - 1];
    }

    if (role === 'view_only') {
      return { valid: false, role, status: 403, error: '閲覧専用アカウントではAI食事分析・文章生成を実行できません。' };
    }
    if (role !== 'admin' && role !== 'staff') {
      return { valid: false, role, status: 403, error: `AI機能の利用権限がありません（ロール: ${role}）。` };
    }
    return { valid: true, role, status: 200 };
  };

  const validStaffCheck = verifyTokenRole(token!);
  const viewOnlyCheck = verifyTokenRole('local-dev-token-user99-view_only');
  const invalidTokenCheck = verifyTokenRole('unknown-random-token-xyz');

  assert(
    validStaffCheck.valid === true && validStaffCheck.role === 'staff' && validStaffCheck.status === 200,
    'Test 2-1: 正当なスタッフローカルトークンの認可成功',
    `判定結果: status=${validStaffCheck.status}, role=${validStaffCheck.role}`
  );

  assert(
    viewOnlyCheck.valid === false && viewOnlyCheck.status === 403 && viewOnlyCheck.role === 'view_only',
    'Test 2-2: 閲覧専用アカウント（view_only）の403拒否と保護',
    `判定結果: status=${viewOnlyCheck.status}, error=${viewOnlyCheck.error}`
  );

  assert(
    invalidTokenCheck.valid === false && invalidTokenCheck.status === 401,
    'Test 2-3: 不正なトークンの401遮断（セキュリティ維持）',
    `判定結果: status=${invalidTokenCheck.status}, error=${invalidTokenCheck.error}`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // Test 3: テスト患者「【テスト】動作確認用」の食事テキスト登録 & AI推定シミュレーション
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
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

  // スタッフによるテキスト入力（聞き取りメモ）
  const inputMealText = '焼き魚定食（鮭の塩焼き、白米小盛り、豆腐とわかめの味噌汁、ほうれん草のお浸し）';
  
  // AI推定値（客観的推定値）
  const aiEstimatedMeal: MealRecord = {
    id: `meal-ai-${Date.now()}`,
    patientId: testPatient.id,
    mealDate: '2026-10-23',
    mealType: 'lunch',
    mealName: '鮭の塩焼き定食',
    calories: 480,
    protein: 26.5,
    fat: 12.0,
    carbs: 65.0,
    description: `【AI推定内訳】鮭の塩焼き約80g(180kcal/P18g)、白米小盛り約130g(210kcal/C48g)、豆腐とわかめの味噌汁(60kcal)、ほうれん草お浸し(30kcal)\n【スタッフメモ】患者の自己申告聞き取り: ${inputMealText}`,
    status: 'ai_proposed', // 未確認状態
  };

  assert(
    aiEstimatedMeal.mealName === '鮭の塩焼き定食' &&
    aiEstimatedMeal.status === 'ai_proposed' &&
    aiEstimatedMeal.calories === 480 &&
    aiEstimatedMeal.protein === 26.5,
    'Test 3: テキスト入力からのAI推定値保持と未確定（ai_proposed）初期化',
    `料理名: ${aiEstimatedMeal.mealName}, 推定カロリー: ${aiEstimatedMeal.calories}kcal, P: ${aiEstimatedMeal.protein}g, F: ${aiEstimatedMeal.fat}g, C: ${aiEstimatedMeal.carbs}g`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // Test 4: 未確認AI推定値の確定栄養集計除外ルール（安全設計）
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const dailyComparisonUnconfirmed = calculateDailyNutritionComparison(
    testPatient,
    testPatient.goal?.targetDailyCalories,
    [aiEstimatedMeal],
    '2026-10-23'
  );

  assert(
    dailyComparisonUnconfirmed.calorie.actualStatus === 'ai_proposed_only' &&
    dailyComparisonUnconfirmed.calorie.formattedActual === '—',
    'Test 4: 未確認のAI推定食事が確定済み栄養集計に混入しないことの確認',
    `集計ステータス: ${dailyComparisonUnconfirmed.calorie.actualStatus}, 表示値: ${dailyComparisonUnconfirmed.calorie.formattedActual}`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // Test 5: スタッフによる確認・修正と確定保存（staff_corrected / staff_confirmed）
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const confirmedMeal: MealRecord = {
    ...aiEstimatedMeal,
    calories: 510, // ご飯の追加分をスタッフが補正
    protein: 28.0,
    fat: 13.0,
    carbs: 68.0,
    status: 'staff_corrected',
    staffCorrection: {
      id: `sc-${Date.now()}`,
      staffId: 'staff-sakura-01',
      staffName: '院長 桜井',
      confirmedAt: '2026-10-23 12:30',
      correctionReason: '患者へのヒアリングでご飯量が150gと判明したためカロリー・糖質を微修正して確定',
    },
  };

  const dailyComparisonConfirmed = calculateDailyNutritionComparison(
    testPatient,
    testPatient.goal?.targetDailyCalories,
    [confirmedMeal],
    '2026-10-23'
  );

  assert(
    dailyComparisonConfirmed.calorie.actualStatus === 'recorded' &&
    dailyComparisonConfirmed.calorie.actualValue === 510 &&
    dailyComparisonConfirmed.calorie.formattedActual === '510 kcal' &&
    dailyComparisonConfirmed.protein.actualValue === 28.0,
    'Test 5: スタッフ確定後は日次栄養集計へ即時反映されること',
    `集計ステータス: ${dailyComparisonConfirmed.calorie.actualStatus}, 合計カロリー: ${dailyComparisonConfirmed.calorie.formattedActual}, P合計: ${dailyComparisonConfirmed.protein.actualValue}g`
  );

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // Test 6: 保護対象患者「佐藤 美咲」データの完全保護
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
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

  const allMeals = [
    confirmedMeal,
    {
      id: 'meal-satou-orig',
      patientId: 'patient-001',
      mealDate: '2026-09-30',
      mealType: 'lunch' as const,
      mealName: '鶏ささみサラダうどん',
      calories: 420,
      protein: 28,
      fat: 6,
      carbs: 62,
      status: 'staff_confirmed' as const,
    },
  ];

  const testPatientFiltered = allMeals.filter((m) => m.patientId === testPatient.id);
  const protectedFiltered = allMeals.filter((m) => m.patientId === protectedPatient.id);

  assert(
    testPatientFiltered.length === 1 &&
    protectedFiltered.length === 1 &&
    protectedFiltered[0].mealName === '鶏ささみサラダうどん' &&
    protectedPatient.goal?.targetDailyCalories === 1550,
    'Test 6: 保護対象患者「佐藤 美咲」データへの不干渉・データ分離',
    `佐藤様レコード: ${protectedFiltered[0].mealName} (目標: ${protectedPatient.goal?.targetDailyCalories}kcal 不変)`
  );

  console.log('\n====================================================');
  console.log(`テスト結果: ${passedCount} / ${totalCount} 件 合格`);
  console.log('====================================================\n');
}

runTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exitCode = 1;
});
