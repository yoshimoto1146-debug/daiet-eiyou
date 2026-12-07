import type { WeightLossPaceResult } from './weightLossPaceCalculator';
import { DIET_COURSE_WEEKS } from './weightLossProjectionCalculator';

/**
 * 週ごとの理論体重推移ポイント（week 0 〜 16）
 */
export type WeeklyWeightProjectionPoint = {
  week: number; // 経過週数 (0 〜 16)
  projectedWeightKg: number; // 理論体重 (kg, 小数第2位)
  targetDifferenceKg: number | null; // 理論体重 − 目標体重 (kg, 符号付き, 目標体重未設定時はnull)
  formattedWeight: string; // 表示用体重 (例: "70.00kg")
  formattedDiff: string | null; // 表示用差分 (例: "+5.00kg", "-0.36kg", "0.00kg")
};

/**
 * 16週間の理論推移の計算状態
 */
export type WeeklyWeightProjectionStatus =
  | 'calculable' // 正常に週別推移データを算出（17点）
  | 'at_target' // 現在、目標体重と同値
  | 'below_target' // 現在、目標体重を下回っている
  | 'uncalculated' // 未計算（体重・減量ペース未設定、食事記録未確定、異常値など）
  | 'zero_or_negative_pace'; // ペースが0または体重増加ペース（減量シミュレーション対象外）

/**
 * 16週間週別理論推移シミュレーション結果
 */
export interface WeeklyWeightProjectionResult {
  currentWeight: number | null; // 現在体重 (kg)
  targetWeight: number | null; // 目標体重 (kg)
  weeklyWeightLossKg: number | null; // 理論上の週間減量ペース (kg/週)
  courseWeeks: number; // 16
  points: WeeklyWeightProjectionPoint[]; // week 0 〜 16 の全17点
  milestonePoints: WeeklyWeightProjectionPoint[]; // 代表値 [week 0, 4, 8, 12, 16]
  status: WeeklyWeightProjectionStatus;
  statusText: string; // 表示用テキスト（例: 「16週間の理論推移：算出完了」または「16週間の理論推移：未計算」）
  disclaimer: string; // 公式免責事項注記
  reason: string; // 内訳説明
}

/**
 * 現在の理論上の週間減量ペースが16週間一定で継続した場合の、
 * week 0 〜 week 16（計17点）の週ごとの理論体重を数学的に算出する
 *
 * 【計算式】
 * week 0 ＝ currentWeight
 * 各週（week k）の理論体重 ＝ currentWeight − (weeklyWeightLossKg × k)
 * 目標体重との差 ＝ 各週理論体重 − targetWeight
 * （※小数第2位まで四捨五入）
 *
 * 【代表点】
 * week 0, 4, 8, 12, 16
 *
 * 【安全条件】
 * 以下の場合は週別推移データを生成しない（points: []）：
 * ・currentWeight が未設定、<= 0、NaN、Infinity
 * ・weeklyWeightLossKg が未設定、<= 0、NaN、Infinity、未計算
 * ・currentWeight === targetWeight の場合は「現在、目標体重と同じです」
 * ・currentWeight < targetWeight の場合は「現在、目標体重を下回っています」
 *
 * @param currentWeight 現在体重 (kg)
 * @param weeklyWeightLossInput 理論上の週間減量ペース (kg/週, 数値またはWeightLossPaceResult)
 * @param targetWeight 目標体重 (kg, 任意)
 */
export function calculateWeeklyWeightProjection(
  currentWeight: number | null | undefined,
  weeklyWeightLossInput: number | WeightLossPaceResult | null | undefined,
  targetWeight?: number | null | undefined
): WeeklyWeightProjectionResult {
  const DISCLAIMER_TEXT =
    '※現在のエネルギー収支から算出した理論シミュレーションです。実際の体重変化は水分量・筋肉量・食事内容・活動量などにより変動します。';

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
      points: [],
      milestonePoints: [],
      status: 'uncalculated',
      statusText: '16週間の理論推移：未計算',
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
        points: [],
        milestonePoints: [],
        status: 'at_target',
        statusText: '現在、目標体重と同じです',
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
        points: [],
        milestonePoints: [],
        status: 'below_target',
        statusText: '現在、目標体重を下回っています',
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
      points: [],
      milestonePoints: [],
      status: 'uncalculated',
      statusText: '16週間の理論推移：未計算',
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
      points: [],
      milestonePoints: [],
      status: 'zero_or_negative_pace',
      statusText: '16週間の理論推移：未計算',
      disclaimer: DISCLAIMER_TEXT,
      reason: `現在の理論ペース(${weeklyPace.toFixed(2)}kg/週)が0以下のため減量シミュレーション対象外です`,
    };
  }

  // 4. week 0 〜 week 16（計17点）の数学的シミュレーション生成
  const points: WeeklyWeightProjectionPoint[] = [];

  for (let week = 0; week <= DIET_COURSE_WEEKS; week++) {
    // 各週理論体重 ＝ currentWeight − (weeklyWeightLossKg × 経過週数)
    const rawWeight = currentWeight - weeklyPace * week;
    const roundedWeight = Math.round(rawWeight * 100) / 100;

    let targetDiff: number | null = null;
    let formattedDiff: string | null = null;

    if (hasValidTarget) {
      targetDiff = Math.round((roundedWeight - targetWeight) * 100) / 100;
      if (targetDiff > 0) {
        formattedDiff = `+${targetDiff.toFixed(2)}kg`;
      } else if (targetDiff === 0) {
        formattedDiff = '0.00kg';
      } else {
        formattedDiff = `${targetDiff.toFixed(2)}kg`; // 負数はマイナス記号付き
      }
    }

    points.push({
      week,
      projectedWeightKg: roundedWeight,
      targetDifferenceKg: targetDiff,
      formattedWeight: `${roundedWeight.toFixed(2)}kg`,
      formattedDiff,
    });
  }

  // 5. 代表点（0週、4週、8週、12週、16週）の抽出
  const milestoneWeeks = [0, 4, 8, 12, 16];
  const milestonePoints = points.filter((p) => milestoneWeeks.includes(p.week));

  const week0Weight = points[0]?.projectedWeightKg.toFixed(2) ?? '';
  const week16Weight = points[DIET_COURSE_WEEKS]?.projectedWeightKg.toFixed(2) ?? '';

  return {
    currentWeight,
    targetWeight: hasValidTarget ? targetWeight : null,
    weeklyWeightLossKg: weeklyPace,
    courseWeeks: DIET_COURSE_WEEKS,
    points,
    milestonePoints,
    status: 'calculable',
    statusText: `16週間の理論推移：開始 ${week0Weight}kg → 16週後 約${week16Weight}kg`,
    disclaimer: DISCLAIMER_TEXT,
    reason: `理論ペース約${weeklyPace.toFixed(2)}kg/週が16週間継続した場合の週別シミュレーション（全17点）`,
  };
}
