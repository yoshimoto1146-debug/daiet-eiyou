/**
 * 目標摂取カロリー計算ユーティリティ
 *
 * 【計算式】
 * 目標摂取カロリー ＝ max(TDEE × 0.80, BMR × 1.20)
 *
 * 【設計方針】
 * - TDEEから一定量（20%カット: TDEE × 0.80）を差し引いた減量用カロリーを基本値とする
 * - 過度なカロリー制限による代謝低下や筋肉減少を防ぐため、BMR × 1.20 を安全下限値とする
 * - 目標摂取カロリーがBMR（基礎代謝）を下回らないよう安全条件を適用
 *
 * 【安全条件】
 * - BMRが計算できない場合 → 未計算（null）
 * - TDEEが計算できない場合 → 未計算（null）
 * - BMR、TDEEが0以下 → 未計算（null）
 * - NaN / Infinityなどの不正値 → 未計算（null）
 * - ダミー値による補完は禁止
 * - 目標摂取カロリーがBMRを下回らないようにする
 * - 小数点以下は四捨五入して整数kcal/日で表示
 */

export interface CalorieTargetCalculationResult {
  targetCalories: number | null;
  baseDeficitCalories: number | null; // TDEE × 0.80
  safeLowerBoundCalories: number | null; // BMR × 1.20
  isLowerBoundApplied: boolean; // 安全下限が適用されたかどうか
}

/**
 * 目標摂取カロリー（kcal/日）の計算
 *
 * @param bmr 基礎代謝量 (kcal/日)
 * @param tdee 1日の総消費カロリー (kcal/日)
 * @returns 整数kcal/日、または未計算時は null
 */
export function calculateTargetCalories(
  bmr: number | null | undefined,
  tdee: number | null | undefined
): number | null {
  // 1. BMRの安全検証
  if (
    bmr === null ||
    bmr === undefined ||
    typeof bmr !== 'number' ||
    isNaN(bmr) ||
    !isFinite(bmr) ||
    bmr <= 0
  ) {
    return null;
  }

  // 2. TDEEの安全検証
  if (
    tdee === null ||
    tdee === undefined ||
    typeof tdee !== 'number' ||
    isNaN(tdee) ||
    !isFinite(tdee) ||
    tdee <= 0
  ) {
    return null;
  }

  // 3. 計算式: max(TDEE × 0.80, BMR × 1.20)
  const baseDeficit = tdee * 0.80;
  const safeLowerBound = bmr * 1.20;
  let target = Math.max(baseDeficit, safeLowerBound);

  // 4. 安全条件: 目標摂取カロリーがBMRを下回らないようにする
  if (target < bmr) {
    target = bmr;
  }

  // 5. 不正値チェック
  if (isNaN(target) || !isFinite(target) || target <= 0) {
    return null;
  }

  // 6. 小数点以下は四捨五入して整数kcal/日で返す
  return Math.round(target);
}

/**
 * 詳細な計算結果（下限適用の有無など）を取得する関数
 */
export function getCalorieTargetDetails(
  bmr: number | null | undefined,
  tdee: number | null | undefined
): CalorieTargetCalculationResult {
  const targetCalories = calculateTargetCalories(bmr, tdee);
  if (targetCalories === null || bmr == null || tdee == null) {
    return {
      targetCalories: null,
      baseDeficitCalories: null,
      safeLowerBoundCalories: null,
      isLowerBoundApplied: false,
    };
  }

  const baseDeficitCalories = Math.round(tdee * 0.80);
  const safeLowerBoundCalories = Math.round(bmr * 1.20);
  const isLowerBoundApplied = safeLowerBoundCalories > baseDeficitCalories;

  return {
    targetCalories,
    baseDeficitCalories,
    safeLowerBoundCalories,
    isLowerBoundApplied,
  };
}

/**
 * 目標摂取カロリーの表示フォーマット
 * 計算可能な場合: 「○○ kcal/日」
 * 計算不可の場合: 「未計算」
 */
export function formatTargetCalories(
  bmr: number | null | undefined,
  tdee: number | null | undefined
): string {
  const target = calculateTargetCalories(bmr, tdee);
  if (target === null) {
    return '未計算';
  }
  return `${target.toLocaleString()} kcal/日`;
}

/**
 * ロジカルダイエット方式による目標摂取カロリー計算
 * 計算式: 目標摂取カロリー ＝ 目標体重（kg）× 34（整数kcal/日に四捨五入）
 */
export function calculateLogicalTargetCalories(
  targetWeight: number | null | undefined
): number | null {
  if (
    targetWeight === null ||
    targetWeight === undefined ||
    typeof targetWeight !== 'number' ||
    isNaN(targetWeight) ||
    !isFinite(targetWeight) ||
    targetWeight <= 0
  ) {
    return null;
  }
  return Math.round(targetWeight * 34);
}

/**
 * 統一カロリー指導基準（現在体重基準・目標体重基準・目標に向けたカロリー調整幅）
 *
 * 【計算式】
 * - 現在体重の基準カロリー ＝ 現在体重（kg）× 34
 * - 目標体重の基準カロリー ＝ 目標体重（kg）× 34
 * - 目標に向けたカロリー調整幅 ＝ 現在体重の基準カロリー − 目標体重の基準カロリー
 *
 * ※注意: カロリー調整幅は設定上の基準差分であり、実際の摂取カロリーや体重の減少量そのものではありません。
 */
export interface WeightBasedCalorieStandards {
  currentWeightKg: number | null;
  targetWeightKg: number | null;
  currentWeightBaselineCalories: number | null;
  targetWeightBaselineCalories: number | null;
  calorieAdjustmentWidth: number | null;
}

function toValidPositiveWeightKg(weight: number | null | undefined): number | null {
  if (
    weight === null ||
    weight === undefined ||
    typeof weight !== 'number' ||
    isNaN(weight) ||
    !isFinite(weight) ||
    weight <= 0
  ) {
    return null;
  }
  return Math.round(weight * 10) / 10;
}

export function calculateWeightBasedCalorieStandards(
  currentWeight: number | null | undefined,
  targetWeight: number | null | undefined
): WeightBasedCalorieStandards {
  const currentWeightKg = toValidPositiveWeightKg(currentWeight);
  const targetWeightKg = toValidPositiveWeightKg(targetWeight);

  const currentWeightBaselineCalories = calculateLogicalTargetCalories(currentWeightKg);
  const targetWeightBaselineCalories = calculateLogicalTargetCalories(targetWeightKg);

  const calorieAdjustmentWidth =
    currentWeightBaselineCalories !== null && targetWeightBaselineCalories !== null
      ? currentWeightBaselineCalories - targetWeightBaselineCalories
      : null;

  return {
    currentWeightKg,
    targetWeightKg,
    currentWeightBaselineCalories,
    targetWeightBaselineCalories,
    calorieAdjustmentWidth,
  };
}


