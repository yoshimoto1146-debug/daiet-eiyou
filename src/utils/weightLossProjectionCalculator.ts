import type { WeightLossPaceResult } from './weightLossPaceCalculator';

/**
 * 当院の標準ダイエットコース期間（週間）
 */
export const DIET_COURSE_WEEKS = 16;

/**
 * 16週間理論到達体重シミュレーションの計算状態
 */
export type WeightLossProjectionStatus =
  | 'calculable' // 計算可能（正常に16週間後理論体重を算出）
  | 'at_target' // 現在、目標体重と同値
  | 'below_target' // 現在、目標体重を下回っている
  | 'uncalculated' // 未計算（体重・減量ペース未設定、食事記録なし、異常値など）
  | 'zero_or_negative_pace'; // ペースが0または体重増加ペース（減量シミュレーション対象外）

/**
 * 16週間後理論到達体重シミュレーション計算結果
 */
export interface WeightLossProjectionResult {
  currentWeight: number | null; // 現在体重 (kg)
  targetWeight: number | null; // 目標体重 (kg)
  weeklyWeightLossKg: number | null; // 理論上の週間減量ペース (kg/週)
  courseWeeks: number; // 16
  projectedLossKg: number | null; // 16週間の理論減量量 (kg) = weeklyWeightLossKg × 16
  projectedWeight: number | null; // 16週間後の理論到達体重 (kg) = currentWeight − projectedLossKg
  weightDiffFromTarget: number | null; // 16週間後の理論到達体重 − 目標体重 (kg)
  status: WeightLossProjectionStatus;
  statusText: string; // 表示用テキスト（例: 「16週間後の理論到達体重：約65.36kg」）
  shortText: string; // 短縮表示用（例: 「約65.36kg」）
  diffText: string | null; // 目標体重との差分テキスト（例: 「目標体重との差：約+0.36kg」）
  diffShortText: string | null; // 目標体重差の短縮表示（例: 「目標比 約+0.36kg」）
  disclaimer: string; // 公式免責事項注記
  reason: string; // 計算内訳
}

/**
 * 現在の理論上の減量ペースが16週間（4ヶ月）継続した場合の「16週間後の理論上の到達体重」を数学的に算出する
 *
 * 【計算式】
 * 16週間の理論減量量 ＝ weeklyWeightLossKg × 16
 * 16週間後の理論到達体重 ＝ currentWeight − (weeklyWeightLossKg × 16)
 * 目標体重との差 ＝ 16週間後の理論到達体重 − targetWeight
 * （※小数第2位まで四捨五入）
 *
 * 【安全条件】
 * 以下の場合は未計算または対象外として処理：
 * ・currentWeight が未設定、<= 0、NaN、Infinity
 * ・weeklyWeightLossKg が未設定、<= 0、NaN、Infinity、未計算
 * ・currentWeight === targetWeight の場合は「現在、目標体重と同じです」
 * ・currentWeight < targetWeight の場合は「現在、目標体重を下回っています」
 *
 * @param currentWeight 現在体重 (kg)
 * @param weeklyWeightLossInput 理論上の週間減量ペース (kg/週, 数値またはWeightLossPaceResult)
 * @param targetWeight 目標体重 (kg, 任意)
 */
export function calculateSixteenWeekProjectedWeight(
  currentWeight: number | null | undefined,
  weeklyWeightLossInput: number | WeightLossPaceResult | null | undefined,
  targetWeight?: number | null | undefined
): WeightLossProjectionResult {
  const DISCLAIMER_TEXT =
    '※現在のエネルギー収支から算出した理論値です。実際の体重変化は水分量・筋肉量・食事内容・活動量などにより変動します。';

  // 1. 現在体重の安全条件チェック
  if (
    currentWeight === null ||
    currentWeight === undefined ||
    typeof currentWeight !== 'number' ||
    isNaN(currentWeight) ||
    !isFinite(currentWeight) ||
    currentWeight <= 0
  ) {
    return {
      currentWeight: currentWeight ?? null,
      targetWeight: targetWeight ?? null,
      weeklyWeightLossKg: null,
      courseWeeks: DIET_COURSE_WEEKS,
      projectedLossKg: null,
      projectedWeight: null,
      weightDiffFromTarget: null,
      status: 'uncalculated',
      statusText: '16週間後の理論到達体重：未計算',
      shortText: '未計算',
      diffText: null,
      diffShortText: null,
      disclaimer: DISCLAIMER_TEXT,
      reason: '現在体重が未設定または不正値です',
    };
  }

  // 2. 目標体重が設定されている場合の既存仕様チェック（同値・下回り判定）
  const hasValidTarget =
    targetWeight != null &&
    typeof targetWeight === 'number' &&
    !isNaN(targetWeight) &&
    isFinite(targetWeight) &&
    targetWeight > 0;

  if (hasValidTarget) {
    const diffKg = Math.round((currentWeight - targetWeight) * 100) / 100;
    if (Math.abs(diffKg) < 0.001 || currentWeight === targetWeight) {
      return {
        currentWeight,
        targetWeight,
        weeklyWeightLossKg: null,
        courseWeeks: DIET_COURSE_WEEKS,
        projectedLossKg: 0,
        projectedWeight: currentWeight,
        weightDiffFromTarget: 0,
        status: 'at_target',
        statusText: '現在、目標体重と同じです',
        shortText: '目標体重と同値',
        diffText: '目標体重との差：0.00kg',
        diffShortText: '目標比 0.00kg',
        disclaimer: DISCLAIMER_TEXT,
        reason: '現在体重と目標体重が一致しています',
      };
    }

    if (currentWeight < targetWeight) {
      return {
        currentWeight,
        targetWeight,
        weeklyWeightLossKg: null,
        courseWeeks: DIET_COURSE_WEEKS,
        projectedLossKg: null,
        projectedWeight: null,
        weightDiffFromTarget: null,
        status: 'below_target',
        statusText: '現在、目標体重を下回っています',
        shortText: '目標体重以下',
        diffText: null,
        diffShortText: null,
        disclaimer: DISCLAIMER_TEXT,
        reason: `現在体重(${currentWeight.toFixed(1)}kg)が目標体重(${targetWeight.toFixed(1)}kg)を下回っています`,
      };
    }
  }

  // 3. 理論上の週間減量ペースの抽出と安全条件チェック
  let weeklyPace: number | null = null;
  if (typeof weeklyWeightLossInput === 'number') {
    weeklyPace = weeklyWeightLossInput;
  } else if (weeklyWeightLossInput && typeof weeklyWeightLossInput === 'object') {
    if (weeklyWeightLossInput.status === 'calculable' && weeklyWeightLossInput.weeklyWeightLossKg != null) {
      weeklyPace = weeklyWeightLossInput.weeklyWeightLossKg;
    }
  }

  if (
    weeklyPace === null ||
    weeklyPace === undefined ||
    typeof weeklyPace !== 'number' ||
    isNaN(weeklyPace) ||
    !isFinite(weeklyPace)
  ) {
    return {
      currentWeight,
      targetWeight: hasValidTarget ? targetWeight : null,
      weeklyWeightLossKg: null,
      courseWeeks: DIET_COURSE_WEEKS,
      projectedLossKg: null,
      projectedWeight: null,
      weightDiffFromTarget: null,
      status: 'uncalculated',
      statusText: '16週間後の理論到達体重：未計算',
      shortText: '未計算',
      diffText: null,
      diffShortText: null,
      disclaimer: DISCLAIMER_TEXT,
      reason: '現在の理論減量ペースが未計算または食事記録が未確定です',
    };
  }

  if (weeklyPace <= 0) {
    return {
      currentWeight,
      targetWeight: hasValidTarget ? targetWeight : null,
      weeklyWeightLossKg: weeklyPace,
      courseWeeks: DIET_COURSE_WEEKS,
      projectedLossKg: null,
      projectedWeight: null,
      weightDiffFromTarget: null,
      status: 'zero_or_negative_pace',
      statusText: '16週間後の理論到達体重：未計算',
      shortText: '未計算',
      diffText: null,
      diffShortText: null,
      disclaimer: DISCLAIMER_TEXT,
      reason: `現在の理論ペース(${weeklyPace.toFixed(2)}kg/週)が0以下のため減量シミュレーション対象外です`,
    };
  }

  // 4. 数学的シミュレーション計算
  // 16週間の理論減量量: weeklyWeightLossKg × 16
  const rawProjectedLoss = weeklyPace * DIET_COURSE_WEEKS;
  const roundedProjectedLoss = Math.round(rawProjectedLoss * 100) / 100;

  // 16週間後の理論到達体重: currentWeight − (weeklyWeightLossKg × 16)
  const rawProjectedWeight = currentWeight - rawProjectedLoss;
  const roundedProjectedWeight = Math.round(rawProjectedWeight * 100) / 100;

  if (isNaN(roundedProjectedWeight) || !isFinite(roundedProjectedWeight)) {
    return {
      currentWeight,
      targetWeight: hasValidTarget ? targetWeight : null,
      weeklyWeightLossKg: weeklyPace,
      courseWeeks: DIET_COURSE_WEEKS,
      projectedLossKg: null,
      projectedWeight: null,
      weightDiffFromTarget: null,
      status: 'uncalculated',
      statusText: '16週間後の理論到達体重：未計算',
      shortText: '未計算',
      diffText: null,
      diffShortText: null,
      disclaimer: DISCLAIMER_TEXT,
      reason: 'シミュレーション計算結果が不正値です',
    };
  }

  // 5. 目標体重との数学的比較（targetWeight が設定されている場合のみ）
  let weightDiffFromTarget: number | null = null;
  let diffText: string | null = null;
  let diffShortText: string | null = null;

  if (hasValidTarget) {
    // 16週間後の理論到達体重 − targetWeight
    weightDiffFromTarget = Math.round((roundedProjectedWeight - targetWeight) * 100) / 100;
    if (weightDiffFromTarget > 0) {
      diffText = `目標体重との差：約+${weightDiffFromTarget.toFixed(2)}kg`;
      diffShortText = `目標比 約+${weightDiffFromTarget.toFixed(2)}kg`;
    } else if (weightDiffFromTarget === 0) {
      diffText = '目標体重との差：0.00kg';
      diffShortText = '目標比 0.00kg';
    } else {
      // 負数の場合は '-' 記号を自動保持
      diffText = `目標体重との差：約${weightDiffFromTarget.toFixed(2)}kg`;
      diffShortText = `目標比 約${weightDiffFromTarget.toFixed(2)}kg`;
    }
  }

  const reason = hasValidTarget && diffText != null
    ? `理論ペース約${weeklyPace.toFixed(2)}kg/週 × 16週 ＝ 減量量約${roundedProjectedLoss.toFixed(2)}kg, 16週後理論体重: 約${roundedProjectedWeight.toFixed(2)}kg (${diffText})`
    : `理論ペース約${weeklyPace.toFixed(2)}kg/週 × 16週 ＝ 減量量約${roundedProjectedLoss.toFixed(2)}kg, 16週後理論体重: 約${roundedProjectedWeight.toFixed(2)}kg`;

  return {
    currentWeight,
    targetWeight: hasValidTarget ? targetWeight : null,
    weeklyWeightLossKg: weeklyPace,
    courseWeeks: DIET_COURSE_WEEKS,
    projectedLossKg: roundedProjectedLoss,
    projectedWeight: roundedProjectedWeight,
    weightDiffFromTarget,
    status: 'calculable',
    statusText: `16週間後の理論到達体重：約${roundedProjectedWeight.toFixed(2)}kg`,
    shortText: `約${roundedProjectedWeight.toFixed(2)}kg`,
    diffText,
    diffShortText,
    disclaimer: DISCLAIMER_TEXT,
    reason,
  };
}
