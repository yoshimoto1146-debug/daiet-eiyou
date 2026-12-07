/**
 * 目標体重までの理論上の必要期間（週）計算ユーティリティ
 *
 * 【目的】
 * 現在実装済みの「理論上の週間減量ペース」を利用して、
 * 「現在の体重から目標体重まで、現在の理論ペースが続いた場合に何週間かかるか」を数学的に計算・表示する。
 *
 * 【計算式】
 * 必要減量量 ＝ 現在体重(currentWeight) − 目標体重(targetWeight)
 * 理論上の必要期間（週） ＝ 必要減量量 ÷ 理論上の週間減量ペース(weeklyWeightLossKg)
 * 小数第1位まで表示（例: 「目標体重までの理論期間：約17.2週間」）
 *
 * 【安全・免責】
 * ・AIによるペース判断・評価（「速すぎる」「遅い」等）は一切行わず、純粋な数学的計算値のみを提示。
 * ・「※現在のエネルギー収支から算出した理論値です。」
 * ・「※実際の体重変化は水分量・筋肉量・食事内容・活動量などにより変動します。」を明記。
 */

import { WeightLossPaceResult } from './weightLossPaceCalculator';

export type WeightLossDurationStatus =
  | 'calculable' // 計算可能
  | 'at_target' // 現在、目標体重と同じ
  | 'below_target' // 現在、目標体重を下回っている
  | 'uncalculated'; // 未計算

export interface WeightLossDurationResult {
  currentWeight: number | null; // 現在体重 (kg)
  targetWeight: number | null; // 目標体重 (kg)
  weightDiffKg: number | null; // 必要減量量 (kg)
  weeklyPaceKg: number | null; // 理論上の週間減量ペース (kg/週)
  estimatedWeeks: number | null; // 理論上の必要期間（週）
  status: WeightLossDurationStatus; // ステータス
  statusText: string; // 表示用フルテキスト（例: 「目標体重までの理論期間：約17.2週間」）
  shortText: string; // 短縮表示用（例: 「約17.2週間」「目標体重と同値」「目標体重以下」「未計算」）
  disclaimer: string; // 免責表記
  reason: string; // 計算内訳
}

/**
 * 現在の体重から目標体重までの理論上の必要期間（週）を計算する
 *
 * @param currentWeight 現在体重 (kg)
 * @param targetWeight 目標体重 (kg)
 * @param paceResult 既存の理論上の減量ペース計算結果 (WeightLossPaceResult)
 */
export function calculateWeightLossDuration(
  currentWeight: number | null | undefined,
  targetWeight: number | null | undefined,
  paceResult: WeightLossPaceResult | null | undefined
): WeightLossDurationResult {
  const defaultDisclaimer =
    '※現在のエネルギー収支から算出した理論値です。実際の体重変化は水分量・筋肉量・食事内容・活動量などにより変動します。';

  // 1. 安全条件: currentWeight / targetWeight の未設定・不正値チェック
  if (
    currentWeight === null ||
    currentWeight === undefined ||
    targetWeight === null ||
    targetWeight === undefined ||
    typeof currentWeight !== 'number' ||
    typeof targetWeight !== 'number' ||
    isNaN(currentWeight) ||
    isNaN(targetWeight) ||
    !isFinite(currentWeight) ||
    !isFinite(targetWeight) ||
    currentWeight <= 0 ||
    targetWeight <= 0
  ) {
    return {
      currentWeight: currentWeight ?? null,
      targetWeight: targetWeight ?? null,
      weightDiffKg: null,
      weeklyPaceKg: null,
      estimatedWeeks: null,
      status: 'uncalculated',
      statusText: '目標到達期間：未計算',
      shortText: '未計算',
      disclaimer: defaultDisclaimer,
      reason: '現在体重または目標体重が未設定・不正値です',
    };
  }

  // 2. 目標体重との差がない場合 (currentWeight === targetWeight)
  const diffKg = Math.round((currentWeight - targetWeight) * 100) / 100;
  if (Math.abs(diffKg) < 0.001 || currentWeight === targetWeight) {
    return {
      currentWeight,
      targetWeight,
      weightDiffKg: 0,
      weeklyPaceKg: paceResult?.weeklyWeightLossKg ?? null,
      estimatedWeeks: 0,
      status: 'at_target',
      statusText: '現在、目標体重と同じです',
      shortText: '目標体重と同値',
      disclaimer: defaultDisclaimer,
      reason: '現在体重と目標体重が一致しています',
    };
  }

  // 3. すでに目標体重を下回っている場合 (currentWeight < targetWeight)
  if (currentWeight < targetWeight) {
    return {
      currentWeight,
      targetWeight,
      weightDiffKg: diffKg,
      weeklyPaceKg: paceResult?.weeklyWeightLossKg ?? null,
      estimatedWeeks: null,
      status: 'below_target',
      statusText: '現在、目標体重を下回っています',
      shortText: '目標体重以下',
      disclaimer: defaultDisclaimer,
      reason: `現在体重(${currentWeight}kg)が目標体重(${targetWeight}kg)を下回っています`,
    };
  }

  // 4. 必要減量量 (現在体重 - 目標体重 > 0)
  const weightToLose = diffKg;

  // 5. 減量ペースの安全検証
  // 理論上の週間減量ペースが未計算・0以下・NaN・Infinityの場合
  if (
    !paceResult ||
    paceResult.status !== 'calculable' ||
    paceResult.weeklyWeightLossKg === null ||
    paceResult.weeklyWeightLossKg === undefined ||
    typeof paceResult.weeklyWeightLossKg !== 'number' ||
    isNaN(paceResult.weeklyWeightLossKg) ||
    !isFinite(paceResult.weeklyWeightLossKg) ||
    paceResult.weeklyWeightLossKg <= 0
  ) {
    const isSurplus = paceResult?.status === 'surplus';
    return {
      currentWeight,
      targetWeight,
      weightDiffKg: weightToLose,
      weeklyPaceKg: null,
      estimatedWeeks: null,
      status: 'uncalculated',
      statusText: '目標到達期間：未計算',
      shortText: isSurplus ? 'プラス収支' : '未計算',
      disclaimer: defaultDisclaimer,
      reason: isSurplus
        ? '現在はエネルギー収支がプラスのため、目標到達期間は未計算です'
        : '理論上の週間減量ペースが未計算です',
    };
  }

  const weeklyPace = paceResult.weeklyWeightLossKg;

  // 6. 理論上の必要期間（週） ＝ 必要減量量 ÷ 理論上の週間減量ペース
  const rawWeeks = weightToLose / weeklyPace;
  if (isNaN(rawWeeks) || !isFinite(rawWeeks) || rawWeeks <= 0) {
    return {
      currentWeight,
      targetWeight,
      weightDiffKg: weightToLose,
      weeklyPaceKg: weeklyPace,
      estimatedWeeks: null,
      status: 'uncalculated',
      statusText: '目標到達期間：未計算',
      shortText: '未計算',
      disclaimer: defaultDisclaimer,
      reason: '期間計算結果が不正です',
    };
  }

  // 小数第1位まで表示（四捨五入）
  const roundedWeeks = Math.round(rawWeeks * 10) / 10;

  return {
    currentWeight,
    targetWeight,
    weightDiffKg: weightToLose,
    weeklyPaceKg: weeklyPace,
    estimatedWeeks: roundedWeeks,
    status: 'calculable',
    statusText: `目標体重までの理論期間：約${roundedWeeks.toFixed(1)}週間`,
    shortText: `約${roundedWeeks.toFixed(1)}週間`,
    disclaimer: defaultDisclaimer,
    reason: `必要減量量 ${weightToLose.toFixed(1)} kg ÷ 週間ペース ${weeklyPace.toFixed(2)} kg/週 ＝ 約${roundedWeeks.toFixed(1)}週間`,
  };
}

/** ダイエットコース期間（週）: 4ヶ月＝16週間固定 */
export const DIET_COURSE_WEEKS = 16;

export type CourseComparisonType = 'shorter' | 'equal' | 'longer' | null;

export interface CourseComparisonResult {
  courseWeeks: number; // 16
  theoreticalWeeks: number | null; // 理論到達期間 (週)
  diffWeeks: number | null; // theoreticalWeeks - 16
  absDiffWeeks: number | null; // |theoreticalWeeks - 16|
  comparisonType: CourseComparisonType; // 'shorter' | 'equal' | 'longer' | null
  status: 'calculable' | 'uncalculated'; // 計算可能 | 未計算
  diffText: string; // 表示用テキスト（例: 「4ヶ月コースとの差：約1.2週間」）
  comparisonText: string; // 比較判定（「4ヶ月コース期間より長い理論期間です」など）
  shortText: string; // 短縮表示用（例: 「+1.2週」「同値」「-1.2週」「未計算」）
  reason: string; // 計算内訳
}

/**
 * 「4ヶ月（16週間）コース期間」と「目標体重までの理論期間」を数学的に比較する
 *
 * @param durationResult calculateWeightLossDuration の計算結果
 */
export function compareWeightLossDurationWithCourse(
  durationResult: WeightLossDurationResult | null | undefined
): CourseComparisonResult {
  // 1. 安全条件: durationResultが計算可能でない場合、または数値が不正な場合
  if (
    !durationResult ||
    durationResult.status !== 'calculable' ||
    durationResult.estimatedWeeks === null ||
    durationResult.estimatedWeeks === undefined ||
    typeof durationResult.estimatedWeeks !== 'number' ||
    isNaN(durationResult.estimatedWeeks) ||
    !isFinite(durationResult.estimatedWeeks) ||
    durationResult.estimatedWeeks <= 0
  ) {
    return {
      courseWeeks: DIET_COURSE_WEEKS,
      theoreticalWeeks: null,
      diffWeeks: null,
      absDiffWeeks: null,
      comparisonType: null,
      status: 'uncalculated',
      diffText: 'コース期間との比較：未計算',
      comparisonText: 'コース期間との比較：未計算',
      shortText: '未計算',
      reason: durationResult?.statusText ? `${durationResult.statusText}のため比較対象外` : '理論到達期間が未計算です',
    };
  }

  const theoreticalWeeks = durationResult.estimatedWeeks;
  // コース期間との差: theoreticalWeeks - 16
  const diffWeeks = Math.round((theoreticalWeeks - DIET_COURSE_WEEKS) * 10) / 10;
  const absDiffWeeks = Math.round(Math.abs(diffWeeks) * 10) / 10;

  // 2. 数学的比較結果の判定
  // theoreticalWeeks < 16: 「4ヶ月コース期間より短い理論期間です」
  // theoreticalWeeks === 16: 「4ヶ月コース期間と同じ理論期間です」
  // theoreticalWeeks > 16: 「4ヶ月コース期間より長い理論期間です」
  if (Math.abs(diffWeeks) < 0.001) {
    return {
      courseWeeks: DIET_COURSE_WEEKS,
      theoreticalWeeks,
      diffWeeks: 0,
      absDiffWeeks: 0,
      comparisonType: 'equal',
      status: 'calculable',
      diffText: '4ヶ月コースとの差：0.0週間',
      comparisonText: '4ヶ月コース期間と同じ理論期間です',
      shortText: 'コースと同値',
      reason: `理論期間(${theoreticalWeeks.toFixed(1)}週)とコース期間(16週)が一致`,
    };
  }

  if (theoreticalWeeks < DIET_COURSE_WEEKS) {
    return {
      courseWeeks: DIET_COURSE_WEEKS,
      theoreticalWeeks,
      diffWeeks,
      absDiffWeeks,
      comparisonType: 'shorter',
      status: 'calculable',
      diffText: `4ヶ月コースとの差：約${absDiffWeeks.toFixed(1)}週間`,
      comparisonText: '4ヶ月コース期間より短い理論期間です',
      shortText: `コースより約${absDiffWeeks.toFixed(1)}週短い`,
      reason: `理論期間 ${theoreticalWeeks.toFixed(1)}週 − コース 16週 ＝ ${diffWeeks.toFixed(1)}週`,
    };
  }

  return {
    courseWeeks: DIET_COURSE_WEEKS,
    theoreticalWeeks,
    diffWeeks,
    absDiffWeeks,
    comparisonType: 'longer',
    status: 'calculable',
    diffText: `4ヶ月コースとの差：約${absDiffWeeks.toFixed(1)}週間`,
    comparisonText: '4ヶ月コース期間より長い理論期間です',
    shortText: `コースより約${absDiffWeeks.toFixed(1)}週長い`,
    reason: `理論期間 ${theoreticalWeeks.toFixed(1)}週 − コース 16週 ＝ +${diffWeeks.toFixed(1)}週`,
  };
}

export type RequiredWeightLossStatus =
  | 'calculable' // 計算可能
  | 'at_target' // 目標体重と同値
  | 'below_target' // 目標体重以下
  | 'uncalculated'; // 未計算

export interface RequiredWeeklyWeightLossResult {
  currentWeight: number | null; // 現在体重 (kg)
  targetWeight: number | null; // 目標体重 (kg)
  weightToLoseKg: number | null; // 必要減量量 (kg)
  courseWeeks: number; // 16
  requiredWeeklyKg: number | null; // 16週間で必要な週間減量量 (kg/週)
  currentWeeklyKg: number | null; // 現在の理論減量ペース (kg/週)
  paceDiffKg: number | null; // 現在理論ペース - 必要ペース (kg/週)
  status: RequiredWeightLossStatus;
  statusText: string; // 表示用テキスト（例: 「16週間で必要な減量ペース：約0.31kg/週」）
  shortText: string; // 短縮表示用（例: 「約0.31kg/週」）
  diffText: string | null; // 差分テキスト（例: 「差：約-0.02kg/週」）
  reason: string; // 計算内訳
}

/**
 * 16週間（4ヶ月）で目標体重に到達するために必要な週間減量量を数学的に逆算する
 *
 * 【計算式】
 * 必要減量量 ＝ currentWeight − targetWeight
 * 必要な週間減量量 ＝ (currentWeight − targetWeight) / 16
 * 小数第2位まで表示（例: 「16週間で必要な減量ペース：約0.31kg/週」）
 *
 * @param currentWeight 現在体重 (kg)
 * @param targetWeight 目標体重 (kg)
 * @param currentTheoreticalWeeklyPace 現在の理論減量ペース (kg/週, 任意)
 */
export function calculateRequiredWeeklyWeightLoss(
  currentWeight: number | null | undefined,
  targetWeight: number | null | undefined,
  currentTheoreticalWeeklyPace?: number | null | undefined
): RequiredWeeklyWeightLossResult {
  // 1. 安全条件: 未設定・0以下・NaN・Infinity・不正値のチェック
  if (
    currentWeight === null ||
    currentWeight === undefined ||
    targetWeight === null ||
    targetWeight === undefined ||
    typeof currentWeight !== 'number' ||
    typeof targetWeight !== 'number' ||
    isNaN(currentWeight) ||
    isNaN(targetWeight) ||
    !isFinite(currentWeight) ||
    !isFinite(targetWeight) ||
    currentWeight <= 0 ||
    targetWeight <= 0
  ) {
    return {
      currentWeight: currentWeight ?? null,
      targetWeight: targetWeight ?? null,
      weightToLoseKg: null,
      courseWeeks: DIET_COURSE_WEEKS,
      requiredWeeklyKg: null,
      currentWeeklyKg: null,
      paceDiffKg: null,
      status: 'uncalculated',
      statusText: '16週間で必要な減量ペース：未計算',
      shortText: '未計算',
      diffText: null,
      reason: '現在体重または目標体重が未設定・不正値です',
    };
  }

  // 2. 目標体重との差がない場合 (currentWeight === targetWeight)
  const diffKg = Math.round((currentWeight - targetWeight) * 100) / 100;
  if (Math.abs(diffKg) < 0.001 || currentWeight === targetWeight) {
    return {
      currentWeight,
      targetWeight,
      weightToLoseKg: 0,
      courseWeeks: DIET_COURSE_WEEKS,
      requiredWeeklyKg: 0,
      currentWeeklyKg: currentTheoreticalWeeklyPace ?? null,
      paceDiffKg: null,
      status: 'at_target',
      statusText: '現在、目標体重と同じです',
      shortText: '目標体重と同値',
      diffText: null,
      reason: '現在体重と目標体重が一致しています',
    };
  }

  // 3. すでに目標体重を下回っている場合 (currentWeight < targetWeight)
  if (currentWeight < targetWeight) {
    return {
      currentWeight,
      targetWeight,
      weightToLoseKg: diffKg,
      courseWeeks: DIET_COURSE_WEEKS,
      requiredWeeklyKg: null,
      currentWeeklyKg: currentTheoreticalWeeklyPace ?? null,
      paceDiffKg: null,
      status: 'below_target',
      statusText: '現在、目標体重を下回っています',
      shortText: '目標体重以下',
      diffText: null,
      reason: `現在体重(${currentWeight}kg)が目標体重(${targetWeight}kg)を下回っています`,
    };
  }

  // 4. 必要減量量 (kg)
  const weightToLose = diffKg;

  // 5. 16週間で必要な週間減量量 ＝ 必要減量量 ÷ 16
  const rawRequiredWeekly = weightToLose / DIET_COURSE_WEEKS;
  if (isNaN(rawRequiredWeekly) || !isFinite(rawRequiredWeekly) || rawRequiredWeekly <= 0) {
    return {
      currentWeight,
      targetWeight,
      weightToLoseKg: weightToLose,
      courseWeeks: DIET_COURSE_WEEKS,
      requiredWeeklyKg: null,
      currentWeeklyKg: null,
      paceDiffKg: null,
      status: 'uncalculated',
      statusText: '16週間で必要な減量ペース：未計算',
      shortText: '未計算',
      diffText: null,
      reason: '必要ペース計算結果が不正です',
    };
  }

  // 小数第2位まで四捨五入
  const roundedRequiredWeekly = Math.round(rawRequiredWeekly * 100) / 100;

  // 6. 現在の理論減量ペースとの比較（利用可能な場合）
  let paceDiffKg: number | null = null;
  let diffText: string | null = null;
  let currentWeeklyKg: number | null = null;

  if (
    currentTheoreticalWeeklyPace != null &&
    typeof currentTheoreticalWeeklyPace === 'number' &&
    !isNaN(currentTheoreticalWeeklyPace) &&
    isFinite(currentTheoreticalWeeklyPace) &&
    currentTheoreticalWeeklyPace > 0
  ) {
    currentWeeklyKg = Math.round(currentTheoreticalWeeklyPace * 100) / 100;
    // current theoretical weekly pace - required weekly pace
    paceDiffKg = Math.round((currentWeeklyKg - roundedRequiredWeekly) * 100) / 100;
    diffText =
      paceDiffKg > 0
        ? `差：約+${paceDiffKg.toFixed(2)}kg/週`
        : paceDiffKg === 0
        ? '差：0.00kg/週'
        : `差：約${paceDiffKg.toFixed(2)}kg/週`;
  }

  const reason =
    currentWeeklyKg != null && diffText != null
      ? `必要減量 ${weightToLose.toFixed(1)}kg ÷ 16週 ＝ 約${roundedRequiredWeekly.toFixed(2)}kg/週 (現在理論: 約${currentWeeklyKg.toFixed(2)}kg/週, ${diffText})`
      : `必要減量 ${weightToLose.toFixed(1)}kg ÷ 16週 ＝ 約${roundedRequiredWeekly.toFixed(2)}kg/週`;

  return {
    currentWeight,
    targetWeight,
    weightToLoseKg: weightToLose,
    courseWeeks: DIET_COURSE_WEEKS,
    requiredWeeklyKg: roundedRequiredWeekly,
    currentWeeklyKg,
    paceDiffKg,
    status: 'calculable',
    statusText: `16週間で必要な減量ペース：約${roundedRequiredWeekly.toFixed(2)}kg/週`,
    shortText: `約${roundedRequiredWeekly.toFixed(2)}kg/週`,
    diffText,
    reason,
  };
}
