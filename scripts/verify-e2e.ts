/**
 * サクラ整骨院 4ヶ月ダイエット指導 アプリケーション
 * 実機・スタッフ・患者 エンドツーエンド検証スクリプト
 * 
 * 目的:
 * 「入力したデータが正しく保存され、スタッフが確認・算定し、
 *   その結果が計算・集計され、患者側にも正しく表示され、リロード後も一致する」
 * ことを自動検証する。
 */

import { authService } from '../src/services/authService';
import { dataService } from '../src/services/dataService';
import {
  calculateBmr,
  calculateTdee,
  calculateTargetCalories,
  calculateDailyCalorieBalance,
  calculateDailyPfcBalance,
  calculateWeightLossPace,
  calculateSixteenWeekProjectedWeight,
  calculateWeeklyWeightProjection,
  calculateWeeklyWeightComparison,
  calculateSixteenWeekDietProgress,
  calculateDailyNutritionComparison,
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

async function runVerification() {
  console.log('====================================================');
  console.log('サクラ整骨院 4ヶ月ダイエット指導 E2E総合検証開始');
  console.log('====================================================\n');

  // -------------------------------------------------------------------------
  // STEP 9-1: スタッフログイン検証
  // -------------------------------------------------------------------------
  console.log('--- STEP 9-1: スタッフログイン検証 ---');
  
  // 1. ログイン前
  await authService.signOut();
  const initialUser = await authService.getCurrentStaffUser();
  assert('STEP 9-1', '初期状態/ログアウト後の未認証確認', initialUser === null, `User should be null, got: ${JSON.stringify(initialUser)}`);

  // 2. スタッフログイン
  const loginRes = await authService.signInWithPassword('director@sakurai.clinic', 'sakura2026pass');
  assert('STEP 9-1', 'スタッフログイン実行', loginRes.user !== null && !loginRes.error, `Login error: ${loginRes.error}`);
  assert('STEP 9-1', 'スタッフロール検証', loginRes.user?.role === 'staff' || loginRes.user?.role === 'admin', `Role: ${loginRes.user?.role}`);

  // 3. リロード（再取得）時のセッション維持
  const currentUser = await authService.getCurrentStaffUser();
  assert('STEP 9-1', 'リロード後セッション維持確認', currentUser !== null && currentUser.email === 'director@sakurai.clinic', `Current user: ${JSON.stringify(currentUser)}`);

  // 4. スタッフ編集権限チェック (requireStaffEditorSession)
  let sessionOk = false;
  try {
    const editorSession = await authService.requireStaffEditorSession();
    sessionOk = Boolean(editorSession.role === 'staff' || editorSession.role === 'admin');
  } catch (e: any) {
    console.error('requireStaffEditorSession error:', e.message);
  }
  assert('STEP 9-1', 'スタッフ編集権限の検証', sessionOk);

  // -------------------------------------------------------------------------
  // STEP 9-2: 患者基本情報の保存テスト
  // -------------------------------------------------------------------------
  console.log('\n--- STEP 9-2: 患者基本情報の保存テスト ---');

  const testPatientInput = {
    name: '検証用テスト患者_山下健太',
    nameKana: 'ヤマシタ ケンタ',
    gender: 'male' as const,
    birthDate: '1988-04-12',
    height: 172.5,
    initialWeight: 78.0,
    targetWeight: 68.0,
    notes: 'E2E検証用。4ヶ月で10kg減量と体幹安定を目指す。',
  };

  const createdPatient = await dataService.createPatient(testPatientInput);
  assert('STEP 9-2', '患者基本情報の新規作成', Boolean(createdPatient.id && createdPatient.name === testPatientInput.name));
  assert('STEP 9-2', '患者属性値の正確性 (身長・初期体重・目標体重)', 
    createdPatient.profile?.height === 172.5 &&
    createdPatient.profile?.initialWeight === 78.0 &&
    createdPatient.profile?.targetWeight === 68.0
  );
  assert('STEP 9-2', '未測定項目のNULL保全（0化け禁止）',
    createdPatient.profile?.currentWeight === null &&
    createdPatient.profile?.bodyFatPercentage === null
  );

  // リロード・再取得後のデータ整合性
  const reloadedPatient = await dataService.getPatientById(createdPatient.id);
  assert('STEP 9-2', '再取得時の患者データ完全一致', 
    Boolean(reloadedPatient && reloadedPatient.id === createdPatient.id && reloadedPatient.name === testPatientInput.name)
  );

  // 患者情報更新テスト
  const updatedPatient = await dataService.updatePatient({
    id: createdPatient.id,
    name: '検証用テスト患者_山下健太(改)',
    nameKana: 'ヤマシタ ケンタ',
    gender: 'male',
    birthDate: '1988-04-12',
    height: 172.5,
    initialWeight: 78.0,
    targetWeight: 67.0, // 目標体重を67kgに改定
    notes: 'E2E検証更新確認済み。目標を67kgに変更。',
  });
  assert('STEP 9-2', '患者カルテ更新の反映', updatedPatient.name.includes('(改)') && updatedPatient.profile?.targetWeight === 67.0);

  // -------------------------------------------------------------------------
  // STEP 9-3: InBody測定記録の保存・反映テスト
  // -------------------------------------------------------------------------
  console.log('\n--- STEP 9-3: InBody測定記録の保存・反映テスト ---');

  const inbodyRecord1 = await dataService.addInBodyRecord({
    patientId: createdPatient.id,
    measuredAt: '2026-10-01 10:00',
    recordType: 'measured',
    measurementCondition: '初回カウンセリング時（施術前）',
    weight: 78.0,
    skeletalMuscleMass: 31.5,
    bodyFatMass: 22.0,
    bodyFatPercentage: 28.2,
    bmr: 1580,
    totalBodyWater: 42.0,
    visceralFatLevel: 9,
    inBodyScore: 71,
    staffComment: '初回測定完了。骨格筋量を落とさず脂肪のみを落とす方針で指導開始。',
  });
  assert('STEP 9-3', '第1回InBody記録の登録', Boolean(inbodyRecord1.id && inbodyRecord1.weight === 78.0));

  const inbodyRecord2 = await dataService.addInBodyRecord({
    patientId: createdPatient.id,
    measuredAt: '2026-10-08 11:00',
    recordType: 'measured',
    measurementCondition: '第2週来院時',
    weight: 76.8,
    skeletalMuscleMass: 31.6,
    bodyFatMass: 20.7,
    bodyFatPercentage: 26.9,
    bmr: 1585,
    totalBodyWater: 42.2,
    visceralFatLevel: 8,
    inBodyScore: 73,
    staffComment: '2週目測定。筋肉量微増しつつ脂肪のみで-1.2kg！素晴らしいペースです。',
  });
  assert('STEP 9-3', '第2回InBody記録の登録', Boolean(inbodyRecord2.id && inbodyRecord2.weight === 76.8));

  // InBody記録一覧取得と時系列順序検証
  const patientInBodyList = await dataService.getInBodyRecords(createdPatient.id);
  assert('STEP 9-3', 'InBody記録の時系列取得', 
    patientInBodyList.length === 2 && 
    patientInBodyList[0].weight === 78.0 && 
    patientInBodyList[1].weight === 76.8
  );

  // 最新体重の判定
  const latestInBody = [...patientInBodyList].sort(
    (a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime()
  )[0];
  assert('STEP 9-3', '最新InBody体重の正確な抽出', latestInBody?.weight === 76.8);

  // InBody更新テスト
  const updatedInBody = await dataService.updateInBodyRecord(
    inbodyRecord2.id,
    { staffComment: 'コメント修正確認' },
    '院長 桜井',
    '誤字修正'
  );
  assert('STEP 9-3', 'InBody編集更新と履歴保持', updatedInBody.staffComment === 'コメント修正確認' && updatedInBody.editHistory.length > 0);

  // -------------------------------------------------------------------------
  // STEP 9-4: 患者側での食事記録・保存テスト
  // -------------------------------------------------------------------------
  console.log('\n--- STEP 9-4: 患者側での食事記録・保存テスト ---');

  const todayStr = createdPatient.programStartDate || new Date().toISOString().split('T')[0];
  const newMeal = await dataService.addMealRecord({
    patientId: createdPatient.id,
    mealDate: todayStr,
    mealType: 'breakfast',
    mealName: '玄米ごはん、サバの塩焼き、ほうれん草のお浸し、豆腐の味噌汁',
    calories: 0, // 患者入力時点では0（未算定）
    protein: 0,
    fat: 0,
    carbs: 0,
    description: '患者メモ: 自宅で和朝食。腹八分目を意識しました。',
    status: 'ai_proposed', // 未確認・算定待ち
  });

  assert('STEP 9-4', '患者食事記録の登録', Boolean(newMeal.id && newMeal.mealName.includes('サバの塩焼き')));
  assert('STEP 9-4', '未確認状態(ai_proposed)での登録保持', newMeal.status === 'ai_proposed');

  // 要確認リスト（pending reviews）への反映検証
  const pendingReviews = await dataService.getPendingReviews();
  const hasInPending = pendingReviews.pendingMeals.some((m) => m.id === newMeal.id);
  assert('STEP 9-4', 'スタッフ要確認リストへの即時反映', hasInPending);

  // -------------------------------------------------------------------------
  // STEP 9-5: スタッフ側での食事確認・算定・承認テスト
  // -------------------------------------------------------------------------
  console.log('\n--- STEP 9-5: スタッフ側での食事確認・算定・承認テスト ---');

  // スタッフによる栄養価算定と承認確定 (correctMealRecord)
  await dataService.correctMealRecord(
    newMeal.id,
    {
      calories: 520,
      protein: 28.5,
      fat: 14.2,
      carbs: 68.0,
      mealName: '玄米ごはん、サバの塩焼き、ほうれん草のお浸し、豆腐の味噌汁（栄養算定済み）',
    },
    '写真および聞き取り内容に基づき栄養価を算定・確定',
    '院長 桜井'
  );

  // 再取得して確認
  let patientMeals = await dataService.getMealRecords(createdPatient.id);
  const correctedMeal = patientMeals.find((m) => m.id === newMeal.id);
  assert('STEP 9-5', '食事のスタッフ修正確定ステータス変更', correctedMeal?.status === 'staff_corrected');
  assert('STEP 9-5', '算定されたカロリー・PFCの正確な永続化', 
    correctedMeal?.calories === 520 &&
    correctedMeal?.protein === 28.5 &&
    correctedMeal?.fat === 14.2 &&
    correctedMeal?.carbs === 68.0
  );
  assert('STEP 9-5', 'スタッフ修正履歴の記録', Boolean(correctedMeal?.staffCorrection?.staffName === '院長 桜井'));

  // 保留リストから除外されたことを検証
  const pendingAfterCorrect = await dataService.getPendingReviews();
  const stillPendingAfterCorrect = pendingAfterCorrect.pendingMeals.some((m) => m.id === newMeal.id);
  assert('STEP 9-5', '修正確定後の要確認リストからの除外確認', !stillPendingAfterCorrect);

  // 2件目の食事でそのまま承認確定 (confirmMealRecord) をテスト
  const meal2 = await dataService.addMealRecord({
    patientId: createdPatient.id,
    mealDate: todayStr,
    mealType: 'lunch',
    mealName: '鶏むね肉のサラダチキンと雑穀米おにぎり',
    calories: 450,
    protein: 32.0,
    fat: 8.5,
    carbs: 58.0,
    description: 'コンビニ昼食',
    status: 'ai_proposed',
  });
  await dataService.confirmMealRecord(meal2.id, '院長 桜井');
  patientMeals = await dataService.getMealRecords(createdPatient.id);
  const confirmedMeal2 = patientMeals.find((m) => m.id === meal2.id);
  assert('STEP 9-5', '食事のそのまま承認確定(confirmMealRecord)', confirmedMeal2?.status === 'staff_confirmed');

  // -------------------------------------------------------------------------
  // STEP 9-6: 総合進捗計算・理論体重 vs 実測体重・1日の食事指導・1週間の食事分析の計算結果検証
  // -------------------------------------------------------------------------
  console.log('\n--- STEP 9-6: 総合進捗・栄養・体重比較の各種計算ロジック検証 ---');

  // 1. BMR & TDEE 計算
  const effectiveWeight = latestInBody.weight;
  const effectiveTargetWeight = updatedPatient.profile?.targetWeight;

  const bmr = calculateBmr({
    height: updatedPatient.profile?.height,
    weight: effectiveWeight,
    gender: updatedPatient.gender,
    birthDate: updatedPatient.birthDate,
  });
  assert('STEP 9-6', '基礎代謝(BMR)の計算', typeof bmr === 'number' && bmr > 1400 && bmr < 1800, `BMR: ${bmr}`);

  const tdee = calculateTdee(bmr, updatedPatient.profile?.activityLevel);
  assert('STEP 9-6', '1日消費カロリー(TDEE)の計算', typeof tdee === 'number' && tdee > 1800, `TDEE: ${tdee}`);

  const targetCalories = calculateTargetCalories(bmr, tdee);
  assert('STEP 9-6', '目標摂取カロリーの計算', typeof targetCalories === 'number' && targetCalories > bmr!, `Target: ${targetCalories}`);

  // 2. カロリー収支と理論減量ペース
  const todayCalorieBalance = calculateDailyCalorieBalance(patientMeals, todayStr, tdee);
  const todayWeightLossPace = calculateWeightLossPace(todayCalorieBalance);
  assert('STEP 9-6', 'カロリー収支の算出', typeof todayCalorieBalance.actualIntakeCalories === 'number');

  // 3. 週別理論体重推移
  const weeklyProjection = calculateWeeklyWeightProjection(
    effectiveWeight,
    todayWeightLossPace,
    effectiveTargetWeight
  );
  assert('STEP 9-6', '週別理論体重推移（全17週または算出ステータス）', 
    weeklyProjection.status === 'calculable' ? weeklyProjection.points.length === 17 : weeklyProjection.status !== undefined
  );

  // 4. 理論体重 vs InBody実測体重の比較
  const weightComparison = calculateWeeklyWeightComparison(
    weeklyProjection,
    patientInBodyList,
    updatedPatient.programStartDate,
    updatedPatient.programEndDate
  );
  assert('STEP 9-6', '理論推移とInBody実測比較の整合性', 
    weightComparison.status === 'calculable' || weightComparison.status === 'no_projection' || weightComparison.status === 'uncalculated',
    `Status: ${weightComparison.status}, points: ${weightComparison.points.length}`
  );

  // 5. 16週到達理論体重
  const projectedEndWeight = calculateSixteenWeekProjectedWeight(
    effectiveWeight,
    todayWeightLossPace,
    effectiveTargetWeight
  );

  // 6. 16週間ダイエット進捗サマリー
  const dietProgress = calculateSixteenWeekDietProgress(
    updatedPatient,
    effectiveWeight,
    effectiveTargetWeight,
    weightComparison,
    projectedEndWeight,
    todayStr
  );
  assert('STEP 9-6', '16週間ダイエット進捗ステータス', 
    dietProgress.courseProgressStatus === 'in_progress' || dietProgress.courseProgressStatus === 'completed',
    `Status: ${dietProgress.courseProgressStatus}`
  );
  assert('STEP 9-6', '体重減少量の算出', 
    dietProgress.actualWeightLossKg !== null && dietProgress.actualWeightLossKg > 0,
    `Loss: ${dietProgress.actualWeightLossKg} kg`
  );

  // 7. 1日の食事指導・栄養比較
  const dailyNutrition = calculateDailyNutritionComparison(
    updatedPatient,
    targetCalories,
    patientMeals,
    todayStr
  );
  assert('STEP 9-6', '1日栄養比較（確定食事のみの集計: 520 + 450 = 970 kcal）', 
    dailyNutrition.calorie.actualValue === 970 &&
    dailyNutrition.protein.actualValue === (28.5 + 32.0) &&
    dailyNutrition.fat.actualValue === (14.2 + 8.5) &&
    dailyNutrition.carbs.actualValue === (68.0 + 58.0),
    `Calories: ${dailyNutrition.calorie.actualValue}, P: ${dailyNutrition.protein.actualValue}, F: ${dailyNutrition.fat.actualValue}, C: ${dailyNutrition.carbs.actualValue}`
  );

  // 8. 1週間の食事分析
  const weeklyAnalysis = calculateWeeklyMealAnalysis(
    updatedPatient,
    patientMeals,
    patientInBodyList,
    targetCalories,
    todayStr,
    todayStr
  );
  assert('STEP 9-6', '週間食事分析の集計実行', 
    weeklyAnalysis.summary.recordedDaysCount >= 1 &&
    weeklyAnalysis.calorieAnalysis.averageCalories === 970,
    `Recorded days: ${weeklyAnalysis.summary.recordedDaysCount}, averageCalories: ${weeklyAnalysis.calorieAnalysis.averageCalories}`
  );

  // -------------------------------------------------------------------------
  // STEP 9-7: スタッフ運用ダッシュボード判定ロジック検証
  // -------------------------------------------------------------------------
  console.log('\n--- STEP 9-7: スタッフ運用ダッシュボード判定ロジック検証 ---');

  const allPatients = await dataService.getPatients();
  const allMeals = await dataService.getAllMealRecords();
  const allInBodies = await dataService.getAllInBodyRecords();
  const pendingReviews2 = await dataService.getPendingReviews();

  const opStatus = calculatePatientOperationStatus(
    updatedPatient,
    allMeals,
    allInBodies,
    pendingReviews2.pendingMeals,
    todayStr
  );

  assert('STEP 9-7', '患者運用ステータス算出', typeof opStatus.needsAction === 'boolean');
  assert('STEP 9-7', '確定済みのため未確認保留タグなし', !opStatus.issueTags.some((i) => i.type === 'pending_meals'));

  const allStatuses = allPatients.map((p) =>
    calculatePatientOperationStatus(
      p,
      allMeals,
      allInBodies,
      pendingReviews2.pendingMeals,
      todayStr
    )
  );

  const dashSummary = buildOperationalDashboardSummary(allStatuses);
  assert('STEP 9-7', '運用ダッシュボードサマリー集計', 
    dashSummary.totalPatients >= 2 &&
    typeof dashSummary.actionRequiredCount === 'number'
  );

  // -------------------------------------------------------------------------
  // STEP 9-8: リロード後整合性・クリーンアップ
  // -------------------------------------------------------------------------
  console.log('\n--- STEP 9-8: リロード後整合性・クリーンアップ ---');

  // 再取得して全てのデータが保持されているか確認
  const finalPatient = await dataService.getPatientById(updatedPatient.id);
  const finalInBody = await dataService.getInBodyRecords(updatedPatient.id);
  const finalMeals = await dataService.getMealRecords(updatedPatient.id);

  assert('STEP 9-8', 'リロード後の患者基本情報整合性', finalPatient?.id === updatedPatient.id && finalPatient?.profile?.targetWeight === 67.0);
  assert('STEP 9-8', 'リロード後のInBody記録件数と数値整合性', finalInBody.length === 2 && finalInBody[1].weight === 76.8);
  assert('STEP 9-8', 'リロード後の確定食事記録と数値整合性', finalMeals.length === 2);

  // クリーンアップ (テスト用データ削除)
  await dataService.deleteMealRecord(newMeal.id);
  await dataService.deleteMealRecord(meal2.id);
  await dataService.deleteInBodyRecord(inbodyRecord1.id);
  await dataService.deleteInBodyRecord(inbodyRecord2.id);

  const cleanMeals = await dataService.getMealRecords(updatedPatient.id);
  const cleanInBody = await dataService.getInBodyRecords(updatedPatient.id);
  assert('STEP 9-8', 'テスト後クリーンアップの正常性', cleanMeals.length === 0 && cleanInBody.length === 0);

  // 総括
  console.log('\n====================================================');
  console.log('検証結果サマリー');
  console.log('====================================================');
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;
  console.log(`総テスト項目数: ${results.length}`);
  console.log(`合格: ${passedCount}`);
  console.log(`不合格: ${failedCount}`);

  if (failedCount === 0) {
    console.log('🎉 すべてのE2E検証項目に合格しました！');
  } else {
    console.error('⚠️ 不合格項目があります。');
    process.exit(1);
  }
}

runVerification().catch((err) => {
  console.error('Fatal verification error:', err);
  process.exit(1);
});
