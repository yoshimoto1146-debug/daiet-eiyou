import { Patient, MealRecord, InBodyRecord } from '../types';
import { parseDateToYMD, getCalendarDaysDiff, addDaysToYmd } from './weightComparisonCalculator';

export interface OperationIssueTag {
  type: 'pending_meals' | 'no_meals_7days' | 'missing_info' | 'inbody_overdue';
  label: string;
  sublabel?: string;
  priority: number; // 1 = highest
  colorClass: string;
}

export interface PatientOperationStatus {
  patient: Patient;

  // 1. 食事確認待ち
  pendingMealsCount: number;
  hasPendingMeals: boolean;

  // 2. 基本情報の不足
  isMissingBasicInfo: boolean;
  missingFields: string[]; // e.g. ['身長', '開始体重', '目標体重']

  // 3. InBody測定状況
  hasNeverMeasuredInBody: boolean; // InBody未測定
  latestInBody: InBodyRecord | null;
  daysSinceLastInBody: number | null;
  isInBodyUnmeasured: boolean; // InBody記録が1件もない（未測定）
  totalInBodyCount: number;

  // 4. 過去7日間の食事記録状況
  mealsInPast7DaysCount: number;
  hasNoMealsInPast7Days: boolean;
  latestMeal: MealRecord | null;
  daysSinceLastMeal: number | null;
  totalMealCount: number;

  // 5. 4ヶ月コース進捗状況
  programWeek: number; // 第 X 週 (1〜16)
  elapsedDays: number; // 開始日からの経過日数
  courseProgressPercentage: number; // 0〜100%
  courseStatus: 'before_start' | 'in_progress' | 'completed';
  initialWeight: number | null;
  currentWeight: number | null;
  targetWeight: number | null;
  weightLossKg: number | null; // 開始体重 - 現在体重 (正の値 = 減量できた量)
  remainingToTargetKg: number | null; // 現在体重 - 目標体重 (正の値 = 残り)

  // 総合判定（客観的状態のみ）
  needsAction: boolean;
  issueTags: OperationIssueTag[];
  statusSortOrder: number; // 客観的状態優先順位 (1: 食事確認待ち, 2: 基本情報不足, 3: InBody未測定, 4: 7日間未記録, 5: 要対応なし)
}

export interface OperationalDashboardSummary {
  totalPatients: number;
  actionRequiredCount: number;
  pendingMealsTotalCount: number;
  pendingMealsPatientsCount: number;
  noMealsPast7DaysCount: number;
  inBodyUnmeasuredCount: number;
  missingInfoCount: number;
  healthyCount: number;
}

/**
 * 今日の日付（YYYY-MM-DD）を取得する
 */
export function getTodayYmd(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 個別患者の運用状態を算出する純粋計算関数
 */
export function calculatePatientOperationStatus(
  patient: Patient,
  allMeals: MealRecord[],
  allInBodies: InBodyRecord[],
  pendingMeals: MealRecord[],
  todayYmd: string = getTodayYmd()
): PatientOperationStatus {
  // ① 食事確認待ち (ai_proposed)
  const patientPending = pendingMeals.filter(
    (m) => m.patientId === patient.id && m.status === 'ai_proposed'
  );
  const pendingMealsCount = patientPending.length;
  const hasPendingMeals = pendingMealsCount > 0;

  // ② 基本情報の不足判定 (身長、開始体重、目標体重)
  const missingFields: string[] = [];
  const heightVal = patient.profile?.height;
  if (heightVal == null || typeof heightVal !== 'number' || isNaN(heightVal) || heightVal <= 0) {
    missingFields.push('身長');
  }

  const initialWeightVal = patient.profile?.initialWeight;
  if (
    initialWeightVal == null ||
    typeof initialWeightVal !== 'number' ||
    isNaN(initialWeightVal) ||
    initialWeightVal <= 0
  ) {
    missingFields.push('開始体重');
  }

  const targetWeightVal = patient.profile?.targetWeight;
  if (
    targetWeightVal == null ||
    typeof targetWeightVal !== 'number' ||
    isNaN(targetWeightVal) ||
    targetWeightVal <= 0
  ) {
    missingFields.push('目標体重');
  }

  const isMissingBasicInfo = missingFields.length > 0;

  // ③ InBody測定状況（InBody未測定判定のみ。14日ルール等の任意ルールは持たない）
  const patientInBodies = allInBodies
    .filter((ib) => ib.patientId === patient.id)
    .sort((a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime());

  const totalInBodyCount = patientInBodies.length;
  const latestInBody = patientInBodies[0] || null;
  const hasNeverMeasuredInBody = totalInBodyCount === 0;
  const isInBodyUnmeasured = hasNeverMeasuredInBody;

  let daysSinceLastInBody: number | null = null;
  if (latestInBody) {
    const ymdParsed = parseDateToYMD(latestInBody.measuredAt);
    if (ymdParsed) {
      daysSinceLastInBody = getCalendarDaysDiff(ymdParsed.ymd, todayYmd);
    }
  }

  // ④ 過去7日間の食事記録状況
  const patientMeals = allMeals
    .filter((m) => m.patientId === patient.id)
    .sort((a, b) => b.mealDate.localeCompare(a.mealDate));

  const totalMealCount = patientMeals.length;
  const latestMeal = patientMeals[0] || null;

  let daysSinceLastMeal: number | null = null;
  if (latestMeal) {
    daysSinceLastMeal = getCalendarDaysDiff(latestMeal.mealDate, todayYmd);
  }

  const sevenDaysAgoYmd = addDaysToYmd(todayYmd, -7) || todayYmd;
  const mealsInPast7Days = patientMeals.filter(
    (m) => m.mealDate >= sevenDaysAgoYmd && m.mealDate <= todayYmd
  );
  const mealsInPast7DaysCount = mealsInPast7Days.length;
  const hasNoMealsInPast7Days = mealsInPast7DaysCount === 0;

  // ⑤ 4ヶ月コース進捗状況
  const startDate = patient.programStartDate || todayYmd;
  const rawElapsed = getCalendarDaysDiff(startDate, todayYmd);
  const elapsedDays = rawElapsed != null ? rawElapsed : 0;

  let courseStatus: 'before_start' | 'in_progress' | 'completed' = 'in_progress';
  let programWeek = patient.currentWeek || 1;

  if (elapsedDays < 0) {
    courseStatus = 'before_start';
    programWeek = 0;
  } else if (elapsedDays >= 112) {
    courseStatus = 'completed';
    programWeek = 16;
  } else {
    courseStatus = 'in_progress';
    programWeek = Math.min(16, Math.max(1, Math.floor(elapsedDays / 7) + 1));
  }

  const courseProgressPercentage = Math.min(
    100,
    Math.max(0, Math.round((Math.max(0, elapsedDays) / 112) * 100))
  );

  // 体重変化（開始体重、最新体重、目標体重）
  const initialWeight =
    initialWeightVal != null && initialWeightVal > 0 ? initialWeightVal : null;

  // 現在体重: 最新InBody実測体重を最優先、次にprofile.currentWeight、なければinitialWeight
  let currentWeight: number | null = null;
  if (latestInBody && latestInBody.weight != null && latestInBody.weight > 0) {
    currentWeight = latestInBody.weight;
  } else if (
    patient.profile?.currentWeight != null &&
    patient.profile.currentWeight > 0
  ) {
    currentWeight = patient.profile.currentWeight;
  } else if (initialWeight != null) {
    currentWeight = initialWeight;
  }

  const targetWeight =
    targetWeightVal != null && targetWeightVal > 0 ? targetWeightVal : null;

  let weightLossKg: number | null = null;
  if (initialWeight != null && currentWeight != null) {
    weightLossKg = Math.round((initialWeight - currentWeight) * 10) / 10;
  }

  let remainingToTargetKg: number | null = null;
  if (currentWeight != null && targetWeight != null) {
    remainingToTargetKg = Math.round((currentWeight - targetWeight) * 10) / 10;
  }

  // ⑥ 客観的状態タグと表示優先順位の決定
  // 状態の有無のみで決定（スコア計算は一切行わない）:
  // 1. 食事確認待ちあり
  // 2. 基本情報不足
  // 3. InBody未測定
  // 4. 7日間未記録
  // 5. 要対応なし
  const issueTags: OperationIssueTag[] = [];

  // 1: 食事確認待ち
  if (hasPendingMeals) {
    issueTags.push({
      type: 'pending_meals',
      label: `食事確認待ち ${pendingMealsCount}件`,
      sublabel: 'スタッフ算定・確定が必要です',
      priority: 1,
      colorClass: 'bg-amber-100 text-amber-900 border-amber-300',
    });
  }

  // 2: 基本情報不足
  if (isMissingBasicInfo) {
    issueTags.push({
      type: 'missing_info',
      label: `基本情報不足 (${missingFields.join('・')}未設定)`,
      sublabel: '指導目標の設定が必要です',
      priority: 2,
      colorClass: 'bg-slate-100 text-slate-800 border-slate-300',
    });
  }

  // 3: InBody未測定
  if (isInBodyUnmeasured) {
    issueTags.push({
      type: 'inbody_overdue',
      label: 'InBody未測定',
      sublabel: '初回測定を行ってください',
      priority: 3,
      colorClass: 'bg-indigo-100 text-indigo-900 border-indigo-300',
    });
  }

  // 4: 過去7日間食事記録なし
  if (hasNoMealsInPast7Days) {
    let sublabel = '7日間記録なし';
    if (daysSinceLastMeal != null) {
      sublabel = `最終記録: ${daysSinceLastMeal}日前`;
    } else if (totalMealCount === 0) {
      sublabel = '食事記録履歴なし';
    }

    issueTags.push({
      type: 'no_meals_7days',
      label: '過去7日間 記録なし',
      sublabel,
      priority: 4,
      colorClass: 'bg-rose-100 text-rose-900 border-rose-300',
    });
  }

  // 客観的状態の有無に基づく並び順（主観スコアなし）
  let statusSortOrder = 5; // 要対応なし
  if (hasPendingMeals) {
    statusSortOrder = 1;
  } else if (isMissingBasicInfo) {
    statusSortOrder = 2;
  } else if (isInBodyUnmeasured) {
    statusSortOrder = 3;
  } else if (hasNoMealsInPast7Days) {
    statusSortOrder = 4;
  }

  // 総合対応判定
  const needsAction = issueTags.length > 0;

  return {
    patient,
    pendingMealsCount,
    hasPendingMeals,
    isMissingBasicInfo,
    missingFields,
    hasNeverMeasuredInBody,
    latestInBody,
    daysSinceLastInBody,
    isInBodyUnmeasured,
    totalInBodyCount,
    mealsInPast7DaysCount,
    hasNoMealsInPast7Days,
    latestMeal,
    daysSinceLastMeal,
    totalMealCount,
    programWeek,
    elapsedDays,
    courseProgressPercentage,
    courseStatus,
    initialWeight,
    currentWeight,
    targetWeight,
    weightLossKg,
    remainingToTargetKg,
    needsAction,
    issueTags,
    statusSortOrder,
  };
}

/**
 * 全患者の運用状況とサマリーを集計する
 */
export function buildOperationalDashboardSummary(
  statuses: PatientOperationStatus[]
): OperationalDashboardSummary {
  const totalPatients = statuses.length;
  const actionRequiredCount = statuses.filter((s) => s.needsAction).length;
  const pendingMealsTotalCount = statuses.reduce(
    (sum, s) => sum + s.pendingMealsCount,
    0
  );
  const pendingMealsPatientsCount = statuses.filter((s) => s.hasPendingMeals).length;
  const noMealsPast7DaysCount = statuses.filter(
    (s) => s.hasNoMealsInPast7Days
  ).length;
  const inBodyUnmeasuredCount = statuses.filter((s) => s.isInBodyUnmeasured).length;
  const missingInfoCount = statuses.filter((s) => s.isMissingBasicInfo).length;
  const healthyCount = statuses.filter((s) => !s.needsAction).length;

  return {
    totalPatients,
    actionRequiredCount,
    pendingMealsTotalCount,
    pendingMealsPatientsCount,
    noMealsPast7DaysCount,
    inBodyUnmeasuredCount,
    missingInfoCount,
    healthyCount,
  };
}
