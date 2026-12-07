import type { InBodyRecord, MealRecord, Patient } from '../types';
import { calculateTargetPfc } from './pfcCalculator';
import { calculateWeightBasedCalorieStandards } from './calorieTargetCalculator';
import {
  formatNutritionCalories,
  formatNutritionGrams,
  formatNutritionDiff,
} from './dailyNutritionComparisonCalculator';

export type DailyCalorieTargetSource = 'individual_confirmed' | 'standard_calculated' | 'unset';

export interface DailyConfirmedMealItem {
  id: string;
  mealType: MealRecord['mealType'];
  mealTypeLabel: string;
  mealName: string;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  description?: string;
}

export interface DailyAdviceWeightBaselines {
  currentWeightKg: number | null;
  targetWeightKg: number | null;
  currentWeightBaselineCalories: number | null; // 現在体重 × 34
  targetWeightBaselineCalories: number | null; // 目標体重 × 34
  calorieAdjustmentWidth: number | null; // 現在体重基準 − 目標体重基準
  formattedCurrentBaseline: string;
  formattedTargetBaseline: string;
  formattedAdjustmentWidth: string;
}

export interface DailyAdviceSlotCalories {
  breakfast: number | null;
  lunch: number | null;
  dinner: number | null;
  snack: number | null;
  breakfastCount: number;
  lunchCount: number;
  dinnerCount: number;
  snackCount: number;
  pendingSlots: Array<'breakfast' | 'lunch' | 'dinner' | 'snack'>;
  formattedBreakfast: string;
  formattedLunch: string;
  formattedDinner: string;
  formattedSnack: string;
}

export interface DailyAdviceProgressStatus {
  isInProgress: boolean;
  isDinnerOrSnackMissing: boolean;
  hasSnackRecords: boolean;
  statusSummaryLabel: string;
}

export interface DailyAdviceWeightProgressContext {
  initialWeightKg: number | null;
  currentWeightKg: number | null;
  targetWeightKg: number | null;
  weightChangeFromStartKg: number | null;
  remainingToTargetKg: number | null;
  recentInBodyChangeKg: number | null;
  recentInBodyDaysSpan: number | null;
  latestInBodyDate: string | null;
  activityLevel?: string;
  healthConsiderations?: string[];
}

export interface DailyMealAdviceAnalysis {
  targetDateStr: string;
  target: {
    calories: number | null;
    formattedCalories: string;
    source: DailyCalorieTargetSource;
    sourceLabel: string;
    pfcMode: 'auto' | 'custom';
    protein: number | null;
    formattedProtein: string;
    fat: number | null;
    formattedFat: string;
    carbs: number | null;
    formattedCarbs: string;
    pRatio: number | null;
    fRatio: number | null;
    cRatio: number | null;
  };
  weightBaselines: DailyAdviceWeightBaselines;
  actual: {
    status: 'all_confirmed' | 'partially_confirmed' | 'pending_only' | 'no_records';
    confirmedMealsCount: number;
    pendingMealsCount: number;
    calories: number | null;
    formattedCalories: string;
    protein: number | null;
    formattedProtein: string;
    fat: number | null;
    formattedFat: string;
    carbs: number | null;
    formattedCarbs: string;
  };
  slotCalories: DailyAdviceSlotCalories;
  progress: DailyAdviceProgressStatus;
  weightProgressContext: DailyAdviceWeightProgressContext;
  comparison: {
    calories: {
      diff: number | null;
      formattedDiff: string;
      achievementPercent: number | null;
      status: 'on_target' | 'under' | 'over' | 'unset';
    };
    protein: {
      diff: number | null;
      formattedDiff: string;
      achievementPercent: number | null;
      status: 'sufficient' | 'slightly_low' | 'insufficient' | 'high' | 'unset';
    };
    fat: {
      diff: number | null;
      formattedDiff: string;
      achievementPercent: number | null;
      status: 'on_target' | 'under' | 'over' | 'unset';
    };
    carbs: {
      diff: number | null;
      formattedDiff: string;
      achievementPercent: number | null;
      status: 'on_target' | 'under' | 'over' | 'unset';
    };
  };
  mealSlots: {
    recordedConfirmedSlots: Array<'breakfast' | 'lunch' | 'dinner' | 'snack'>;
    unrecordedMainSlots: Array<'breakfast' | 'lunch' | 'dinner'>;
    nextLikelyMealLabel: string;
  };
  confirmedMeals: DailyConfirmedMealItem[];
  canGenerate: boolean;
}

function getMealTypeLabel(mealType: MealRecord['mealType']): string {
  switch (mealType) {
    case 'breakfast':
      return '朝食';
    case 'lunch':
      return '昼食';
    case 'dinner':
      return '夕食';
    case 'snack':
      return '間食';
    default:
      return '食事';
  }
}

function toValidNonNegativeNumber(val: unknown): number {
  if (typeof val !== 'number' || !isFinite(val) || isNaN(val) || val < 0) {
    return 0;
  }
  return val;
}

function toValidPositiveNumber(val: unknown): number | null {
  if (typeof val !== 'number' || !isFinite(val) || isNaN(val) || val <= 0) {
    return null;
  }
  return val;
}

function roundOneDecimal(val: number): number {
  return Math.round(val * 10) / 10;
}

function formatSlotCalorieLabel(
  value: number | null,
  isPending: boolean,
  emptyLabel: string
): string {
  if (value !== null) {
    return `${value.toLocaleString()} kcal`;
  }
  if (isPending) {
    return '確認待ち（未確定のため集計除外）';
  }
  return emptyLabel;
}

/**
 * 毎日のAI食事アドバイス生成用の決定論的栄養・目標分析純粋関数
 *
 * 【厳格遵守ルール】
 * 1. 個別目標カロリーが有効に確定されている場合（isConfirmed === true かつ targetDailyCalories と一致）はその確定値を優先。
 * 2. 未確定の場合は標準計算値（calculatedTargetCalories = 目標体重 × 34）を使用。
 * 3. 現在体重 × 34、目標体重 × 34、その差（目標に向けたカロリー調整幅）を算出（実績や体重減少量と混同しない）。
 * 4. 朝食・昼食・夕食・間食の区分別カロリーを確定済み記録のみで算出し、未入力時間帯は null（0kcal扱い禁止）。
 * 5. 未確定（ai_proposed）の食事記録は確定した摂取量として一切扱わない。
 */
export function analyzeDailyMealForAdvice(
  patient: Patient | null | undefined,
  calculatedTargetCalories: number | null | undefined,
  meals: MealRecord[] | null | undefined,
  targetDateStr: string,
  options?: {
    effectiveCurrentWeight?: number | null;
    inBodyRecords?: InBodyRecord[] | null;
  }
): DailyMealAdviceAnalysis {
  // 0. 現在体重・目標体重・体重変化トレンドの決定論的抽出
  const validInBodyWithWeight = Array.isArray(options?.inBodyRecords)
    ? [...options.inBodyRecords]
        .filter((r) => r && toValidPositiveNumber(r.weight) !== null && r.measuredAt)
        .sort((a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime())
    : [];

  const latestInBody = validInBodyWithWeight[0] ?? null;
  const previousInBody = validInBodyWithWeight[1] ?? null;

  const resolvedCurrentWeight =
    toValidPositiveNumber(options?.effectiveCurrentWeight) ??
    (patient?.profile?.currentWeight !== undefined
      ? toValidPositiveNumber(patient.profile.currentWeight)
      : toValidPositiveNumber(latestInBody?.weight) ??
        toValidPositiveNumber(patient?.profile?.initialWeight));

  const resolvedTargetWeight =
    toValidPositiveNumber(patient?.profile?.targetWeight) ??
    toValidPositiveNumber(patient?.goal?.targetWeight);

  const resolvedInitialWeight =
    toValidPositiveNumber(patient?.profile?.initialWeight) ??
    toValidPositiveNumber(patient?.goal?.initialWeight);

  const rawStandards = calculateWeightBasedCalorieStandards(
    resolvedCurrentWeight,
    resolvedTargetWeight
  );

  const weightBaselines: DailyAdviceWeightBaselines = {
    ...rawStandards,
    formattedCurrentBaseline: formatNutritionCalories(
      rawStandards.currentWeightBaselineCalories,
      '未設定'
    ),
    formattedTargetBaseline: formatNutritionCalories(
      rawStandards.targetWeightBaselineCalories,
      '未設定'
    ),
    formattedAdjustmentWidth:
      rawStandards.calorieAdjustmentWidth !== null
        ? formatNutritionDiff(rawStandards.calorieAdjustmentWidth, 'kcal')
        : '—',
  };

  // 1. 目標カロリー解決（個別確定優先 -> 未確定なら標準計算値 or 目標体重×34）
  const fallbackCalculatedTarget =
    typeof calculatedTargetCalories === 'number' &&
    isFinite(calculatedTargetCalories) &&
    !isNaN(calculatedTargetCalories) &&
    calculatedTargetCalories > 0
      ? Math.round(calculatedTargetCalories)
      : rawStandards.targetWeightBaselineCalories;

  const calorieConf = patient?.goal?.calorieConfirmation;
  const isIndividualConfirmed =
    calorieConf?.isConfirmed === true &&
    typeof calorieConf.confirmedCalories === 'number' &&
    isFinite(calorieConf.confirmedCalories) &&
    calorieConf.confirmedCalories > 0 &&
    patient?.goal?.targetDailyCalories !== undefined &&
    Math.round(calorieConf.confirmedCalories) === Math.round(patient.goal.targetDailyCalories);

  let targetCalories: number | null = null;
  let targetSource: DailyCalorieTargetSource = 'unset';
  let sourceLabel = '未設定';

  if (isIndividualConfirmed && calorieConf) {
    targetCalories = Math.round(calorieConf.confirmedCalories);
    targetSource = 'individual_confirmed';
    sourceLabel = '個別確定目標';
  } else if (fallbackCalculatedTarget !== null && fallbackCalculatedTarget > 0) {
    targetCalories = fallbackCalculatedTarget;
    targetSource = 'standard_calculated';
    sourceLabel = '標準計算値（目標体重×34）';
  }

  // 2. 患者ごとのPFC目標値（g）解決（内部データ互換用）
  const targetPfcResult = calculateTargetPfc(targetCalories, patient?.goal?.targetPfc);
  const targetProtein = targetPfcResult ? targetPfcResult.protein : null;
  const targetFat = targetPfcResult ? targetPfcResult.fat : null;
  const targetCarbs = targetPfcResult ? targetPfcResult.carbs : null;
  const pfcMode = targetPfcResult ? targetPfcResult.mode : 'auto';

  // 3. 対象日かつ該当患者の食事を抽出（未確定 ai_proposed は確定集計から厳密除外）
  const patientMeals = Array.isArray(meals)
    ? meals.filter((m) => m && m.mealDate === targetDateStr && (!patient?.id || m.patientId === patient.id))
    : [];

  const confirmedRaw = patientMeals.filter(
    (m) => m.status === 'staff_confirmed' || m.status === 'staff_corrected'
  );
  const pendingRaw = patientMeals.filter((m) => m.status === 'ai_proposed');

  const slotOrder: Record<MealRecord['mealType'], number> = {
    breakfast: 1,
    lunch: 2,
    dinner: 3,
    snack: 4,
  };

  const sortedConfirmed = [...confirmedRaw].sort((a, b) => {
    const diff = (slotOrder[a.mealType] || 99) - (slotOrder[b.mealType] || 99);
    if (diff !== 0) return diff;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });

  const confirmedMeals: DailyConfirmedMealItem[] = sortedConfirmed.map((m) => ({
    id: m.id,
    mealType: m.mealType,
    mealTypeLabel: getMealTypeLabel(m.mealType),
    mealName: m.mealName,
    calories: Math.round(toValidNonNegativeNumber(m.calories)),
    protein: roundOneDecimal(toValidNonNegativeNumber(m.protein)),
    fat: roundOneDecimal(toValidNonNegativeNumber(m.fat)),
    carbs: roundOneDecimal(toValidNonNegativeNumber(m.carbs)),
    description: m.description,
  }));

  const confirmedCount = confirmedMeals.length;
  const pendingCount = pendingRaw.length;

  let actualStatus: DailyMealAdviceAnalysis['actual']['status'] = 'no_records';
  if (confirmedCount > 0 && pendingCount === 0) {
    actualStatus = 'all_confirmed';
  } else if (confirmedCount > 0 && pendingCount > 0) {
    actualStatus = 'partially_confirmed';
  } else if (confirmedCount === 0 && pendingCount > 0) {
    actualStatus = 'pending_only';
  }

  // 4. 確定済み食事のみから実摂取量を合計 & 時間帯別カロリー（未入力はnull）
  const hasConfirmed = confirmedCount > 0;
  const actualCalories = hasConfirmed
    ? Math.round(confirmedMeals.reduce((sum, m) => sum + m.calories, 0))
    : null;
  const actualProtein = hasConfirmed
    ? roundOneDecimal(confirmedMeals.reduce((sum, m) => sum + m.protein, 0))
    : null;
  const actualFat = hasConfirmed
    ? roundOneDecimal(confirmedMeals.reduce((sum, m) => sum + m.fat, 0))
    : null;
  const actualCarbs = hasConfirmed
    ? roundOneDecimal(confirmedMeals.reduce((sum, m) => sum + m.carbs, 0))
    : null;

  const getSlotSummary = (slot: MealRecord['mealType']) => {
    const slotConfirmed = confirmedMeals.filter((m) => m.mealType === slot);
    const hasPendingInSlot = pendingRaw.some((m) => m.mealType === slot);
    if (slotConfirmed.length === 0) {
      return { calories: null as number | null, count: 0, hasPendingInSlot };
    }
    return {
      calories: Math.round(slotConfirmed.reduce((sum, m) => sum + m.calories, 0)),
      count: slotConfirmed.length,
      hasPendingInSlot,
    };
  };

  const bSlot = getSlotSummary('breakfast');
  const lSlot = getSlotSummary('lunch');
  const dSlot = getSlotSummary('dinner');
  const sSlot = getSlotSummary('snack');

  const pendingSlots: Array<'breakfast' | 'lunch' | 'dinner' | 'snack'> = [];
  if (bSlot.hasPendingInSlot) pendingSlots.push('breakfast');
  if (lSlot.hasPendingInSlot) pendingSlots.push('lunch');
  if (dSlot.hasPendingInSlot) pendingSlots.push('dinner');
  if (sSlot.hasPendingInSlot) pendingSlots.push('snack');

  const slotCalories: DailyAdviceSlotCalories = {
    breakfast: bSlot.calories,
    lunch: lSlot.calories,
    dinner: dSlot.calories,
    snack: sSlot.calories,
    breakfastCount: bSlot.count,
    lunchCount: lSlot.count,
    dinnerCount: dSlot.count,
    snackCount: sSlot.count,
    pendingSlots,
    formattedBreakfast: formatSlotCalorieLabel(
      bSlot.calories,
      bSlot.hasPendingInSlot,
      '未入力（0kcal扱いなし）'
    ),
    formattedLunch: formatSlotCalorieLabel(
      lSlot.calories,
      lSlot.hasPendingInSlot,
      '未入力（0kcal扱いなし）'
    ),
    formattedDinner: formatSlotCalorieLabel(
      dSlot.calories,
      dSlot.hasPendingInSlot,
      '未入力（0kcal扱いなし）'
    ),
    formattedSnack: formatSlotCalorieLabel(
      sSlot.calories,
      sSlot.hasPendingInSlot,
      '記録なし（未入力）'
    ),
  };

  // 5. 目標との差分・達成率・判定ステータス計算
  const calDiff =
    actualCalories !== null && targetCalories !== null ? actualCalories - targetCalories : null;
  const calPct =
    actualCalories !== null && targetCalories !== null && targetCalories > 0
      ? Math.round((actualCalories / targetCalories) * 100)
      : null;
  let calStatus: DailyMealAdviceAnalysis['comparison']['calories']['status'] = 'unset';
  if (calDiff !== null && targetCalories !== null) {
    const tol = Math.max(100, Math.round(targetCalories * 0.1));
    if (Math.abs(calDiff) <= tol) {
      calStatus = 'on_target';
    } else if (calDiff < 0) {
      calStatus = 'under';
    } else {
      calStatus = 'over';
    }
  }

  const pDiff =
    actualProtein !== null && targetProtein !== null
      ? roundOneDecimal(actualProtein - targetProtein)
      : null;
  const pPct =
    actualProtein !== null && targetProtein !== null && targetProtein > 0
      ? Math.round((actualProtein / targetProtein) * 100)
      : null;
  let pStatus: DailyMealAdviceAnalysis['comparison']['protein']['status'] = 'unset';
  if (pPct !== null) {
    if (pPct > 130) pStatus = 'high';
    else if (pPct >= 90) pStatus = 'sufficient';
    else if (pPct >= 70) pStatus = 'slightly_low';
    else pStatus = 'insufficient';
  }

  const fDiff =
    actualFat !== null && targetFat !== null ? roundOneDecimal(actualFat - targetFat) : null;
  const fPct =
    actualFat !== null && targetFat !== null && targetFat > 0
      ? Math.round((actualFat / targetFat) * 100)
      : null;
  let fStatus: DailyMealAdviceAnalysis['comparison']['fat']['status'] = 'unset';
  if (fPct !== null) {
    if (fPct > 110) fStatus = 'over';
    else if (fPct < 75) fStatus = 'under';
    else fStatus = 'on_target';
  }

  const cDiff =
    actualCarbs !== null && targetCarbs !== null ? roundOneDecimal(actualCarbs - targetCarbs) : null;
  const cPct =
    actualCarbs !== null && targetCarbs !== null && targetCarbs > 0
      ? Math.round((actualCarbs / targetCarbs) * 100)
      : null;
  let cStatus: DailyMealAdviceAnalysis['comparison']['carbs']['status'] = 'unset';
  if (cPct !== null) {
    if (cPct > 110) cStatus = 'over';
    else if (cPct < 80) cStatus = 'under';
    else cStatus = 'on_target';
  }

  // 6. 記録済みの食事区分から「途中経過判定」「次の食事」ターゲットを特定
  const slotSet = new Set(confirmedMeals.map((m) => m.mealType));
  const recordedConfirmedSlots: Array<'breakfast' | 'lunch' | 'dinner' | 'snack'> = [];
  (['breakfast', 'lunch', 'dinner', 'snack'] as const).forEach((s) => {
    if (slotSet.has(s)) recordedConfirmedSlots.push(s);
  });
  const unrecordedMainSlots: Array<'breakfast' | 'lunch' | 'dinner'> = [];
  (['breakfast', 'lunch', 'dinner'] as const).forEach((s) => {
    if (!slotSet.has(s)) unrecordedMainSlots.push(s);
  });

  const isInProgress = pendingCount > 0 || unrecordedMainSlots.length > 0;
  const isDinnerOrSnackMissing = !slotSet.has('dinner') || !slotSet.has('snack');
  const hasSnackRecords = slotSet.has('snack');

  let statusSummaryLabel = '未記録';
  if (hasConfirmed) {
    if (unrecordedMainSlots.length > 0 && pendingCount > 0) {
      statusSummaryLabel = '途中経過（未入力の食事区分・確認待ちあり）';
    } else if (unrecordedMainSlots.length > 0) {
      const recordedNames = recordedConfirmedSlots.map(getMealTypeLabel).join('・');
      statusSummaryLabel = `途中経過（${recordedNames}のみ確定・未入力あり）`;
    } else if (pendingCount > 0) {
      statusSummaryLabel = '途中経過（確認待ちの記録あり）';
    } else if (!hasSnackRecords) {
      statusSummaryLabel = '朝・昼・夕 確定済み（間食の入力なし）';
    } else {
      statusSummaryLabel = '1日分（朝・昼・夕・間食）確定済み';
    }
  } else if (pendingCount > 0) {
    statusSummaryLabel = '確認待ちのみ（確定済み食事なし）';
  }

  let nextLikelyMealLabel = '次の食事';
  if (!slotSet.has('breakfast') && (slotSet.has('lunch') || slotSet.has('dinner'))) {
    nextLikelyMealLabel = '次の食事（明日の朝食など）';
  } else if (slotSet.has('breakfast') && !slotSet.has('lunch')) {
    nextLikelyMealLabel = '昼食';
  } else if (!slotSet.has('dinner')) {
    nextLikelyMealLabel = '夕食';
  } else {
    nextLikelyMealLabel = '翌日の食事（または夜の軽食調整）';
  }

  // 7. 体重・ペース・体調コンテキスト（目標見直し判断サポート用）
  const weightChangeFromStartKg =
    resolvedCurrentWeight !== null && resolvedInitialWeight !== null
      ? roundOneDecimal(resolvedCurrentWeight - resolvedInitialWeight)
      : null;

  const remainingToTargetKg =
    resolvedCurrentWeight !== null && resolvedTargetWeight !== null
      ? roundOneDecimal(resolvedCurrentWeight - resolvedTargetWeight)
      : null;

  let recentInBodyChangeKg: number | null = null;
  let recentInBodyDaysSpan: number | null = null;
  if (latestInBody?.weight != null && previousInBody?.weight != null) {
    recentInBodyChangeKg = roundOneDecimal(latestInBody.weight - previousInBody.weight);
    const diffMs =
      new Date(latestInBody.measuredAt).getTime() - new Date(previousInBody.measuredAt).getTime();
    if (isFinite(diffMs) && diffMs > 0) {
      recentInBodyDaysSpan = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
    }
  }

  const healthConsiderations = Array.isArray(patient?.profile?.medicalHistory)
    ? patient.profile.medicalHistory.filter(Boolean)
    : undefined;

  const weightProgressContext: DailyAdviceWeightProgressContext = {
    initialWeightKg: resolvedInitialWeight,
    currentWeightKg: resolvedCurrentWeight,
    targetWeightKg: resolvedTargetWeight,
    weightChangeFromStartKg,
    remainingToTargetKg,
    recentInBodyChangeKg,
    recentInBodyDaysSpan,
    latestInBodyDate: latestInBody?.measuredAt ?? null,
    activityLevel: patient?.profile?.activityLevel,
    healthConsiderations:
      healthConsiderations && healthConsiderations.length > 0 ? healthConsiderations : undefined,
  };

  return {
    targetDateStr,
    target: {
      calories: targetCalories,
      formattedCalories: formatNutritionCalories(targetCalories, '未設定'),
      source: targetSource,
      sourceLabel,
      pfcMode,
      protein: targetProtein,
      formattedProtein: formatNutritionGrams(targetProtein, '未設定'),
      fat: targetFat,
      formattedFat: formatNutritionGrams(targetFat, '未設定'),
      carbs: targetCarbs,
      formattedCarbs: formatNutritionGrams(targetCarbs, '未設定'),
      pRatio: targetPfcResult ? targetPfcResult.pRatio : null,
      fRatio: targetPfcResult ? targetPfcResult.fRatio : null,
      cRatio: targetPfcResult ? targetPfcResult.cRatio : null,
    },
    weightBaselines,
    actual: {
      status: actualStatus,
      confirmedMealsCount: confirmedCount,
      pendingMealsCount: pendingCount,
      calories: actualCalories,
      formattedCalories: formatNutritionCalories(actualCalories, '—'),
      protein: actualProtein,
      formattedProtein: formatNutritionGrams(actualProtein, '—'),
      fat: actualFat,
      formattedFat: formatNutritionGrams(actualFat, '—'),
      carbs: actualCarbs,
      formattedCarbs: formatNutritionGrams(actualCarbs, '—'),
    },
    slotCalories,
    progress: {
      isInProgress,
      isDinnerOrSnackMissing,
      hasSnackRecords,
      statusSummaryLabel,
    },
    weightProgressContext,
    comparison: {
      calories: {
        diff: calDiff,
        formattedDiff: formatNutritionDiff(calDiff, 'kcal'),
        achievementPercent: calPct,
        status: calStatus,
      },
      protein: {
        diff: pDiff,
        formattedDiff: formatNutritionDiff(pDiff, 'g'),
        achievementPercent: pPct,
        status: pStatus,
      },
      fat: {
        diff: fDiff,
        formattedDiff: formatNutritionDiff(fDiff, 'g'),
        achievementPercent: fPct,
        status: fStatus,
      },
      carbs: {
        diff: cDiff,
        formattedDiff: formatNutritionDiff(cDiff, 'g'),
        achievementPercent: cPct,
        status: cStatus,
      },
    },
    mealSlots: {
      recordedConfirmedSlots,
      unrecordedMainSlots,
      nextLikelyMealLabel,
    },
    confirmedMeals,
    canGenerate: hasConfirmed,
  };
}

