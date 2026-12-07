/**
 * 理論上の減量ペース計算ユーティリティ
 *
 * 【目的】
 * 現在のカロリー収支から、理論上の減量ペースを計算・表示する。
 *
 * 【基本計算】
 * 脂肪1kg相当のエネルギーを 7,200 kcal として計算する。
 * 1日あたりのエネルギー赤字 ＝ TDEE − 実際の摂取カロリー
 * 7日間の理論的エネルギー赤字 ＝ 1日あたりの赤字 × 7
 * 理論上の週間体重減少量 ＝ 7日間のエネルギー赤字 ÷ 7,200
 *
 * 【重要・免責】
 * これはあくまで「理論上の推定値」です。
 * 実際の体重変化は水分、体脂肪、筋肉量、食事内容、活動量などによって変動するため、
 * 実際の減量結果を保証する表現は一切行わず、必ず「理論上」「推定」を明記します。
 *
 * 【入力データ】
 * 既存の TDEE、実際の摂取カロリー、および既存のカロリー収支（CalorieBalanceResult）を利用します。
 */

import { CalorieBalanceResult } from './calorieBalanceCalculator';

/** 脂肪1kg消費に必要なエネルギー（kcal） */
export const FAT_CALORIES_PER_KG = 7200;

export interface WeightLossPaceResult {
  dailyDeficitKcal: number | null; // 1日あたりのエネルギー赤字 (kcal)
  weeklyDeficitKcal: number | null; // 7日間の理論的エネルギー赤字 (kcal)
  weeklyWeightLossKg: number | null; // 理論上の週間体重減少量 (kg)
  status: 'calculable' | 'surplus' | 'zero' | 'uncalculated'; // 計算可能 | プラス収支(算出対象外) | 収支ゼロ | 未計算
  statusText: string; // 表示用テキスト（例: 「理論上の週間減量ペース：約0.29 kg/週」）
  shortText: string; // 短縮表示（例: 「理論上 約0.29 kg/週」「算出対象外」「未計算」）
  isDeficit: boolean; // エネルギー赤字（マイナス収支）状態かどうか
  disclaimer: string; // 免責表記
  reason: string; // 計算内訳
}

/**
 * 既存のカロリー収支結果から理論上の週間減量ペースを計算する
 *
 * @param balanceResult 既存のカロリー収支計算結果 (CalorieBalanceResult)
 */
export function calculateWeightLossPace(
  balanceResult: CalorieBalanceResult | null | undefined
): WeightLossPaceResult {
  const defaultDisclaimer =
    '※理論上の推定値です。実際の体重変化は水分、筋肉量、食事内容、活動量等により変動し、減量結果を保証するものではありません。';

  // 1. 未確定・未計算・欠損チェック
  if (
    !balanceResult ||
    balanceResult.status !== 'calculable' ||
    balanceResult.tdee === null ||
    balanceResult.tdee === undefined ||
    balanceResult.actualIntakeCalories === null ||
    balanceResult.actualIntakeCalories === undefined ||
    balanceResult.calorieBalance === null ||
    balanceResult.calorieBalance === undefined
  ) {
    const isUnconfirmed = balanceResult?.status === 'unconfirmed';
    return {
      dailyDeficitKcal: null,
      weeklyDeficitKcal: null,
      weeklyWeightLossKg: null,
      status: 'uncalculated',
      statusText: '減量ペース：未計算',
      shortText: isUnconfirmed ? '集計中' : '未計算',
      isDeficit: false,
      disclaimer: defaultDisclaimer,
      reason: isUnconfirmed
        ? 'カロリー収支が集計中のため未計算'
        : 'TDEEまたは摂取カロリーが未確定・未計算',
    };
  }

  const { tdee, actualIntakeCalories, calorieBalance } = balanceResult;

  // 2. 数値安全性チェック（NaN, Infinity, 0以下等）
  if (
    isNaN(tdee) ||
    !isFinite(tdee) ||
    tdee <= 0 ||
    isNaN(actualIntakeCalories) ||
    !isFinite(actualIntakeCalories) ||
    actualIntakeCalories <= 0 ||
    isNaN(calorieBalance) ||
    !isFinite(calorieBalance)
  ) {
    return {
      dailyDeficitKcal: null,
      weeklyDeficitKcal: null,
      weeklyWeightLossKg: null,
      status: 'uncalculated',
      statusText: '減量ペース：未計算',
      shortText: '未計算',
      isDeficit: false,
      disclaimer: defaultDisclaimer,
      reason: '計算に必要な数値が不正です',
    };
  }

  // 3. カロリー収支がプラスの場合（摂取カロリー > TDEE）
  // 誤解を防ぐためマイナスの減量値は表示せず、算出対象外とする
  if (calorieBalance > 0 || balanceResult.balanceType === 'positive') {
    return {
      dailyDeficitKcal: 0,
      weeklyDeficitKcal: 0,
      weeklyWeightLossKg: 0,
      status: 'surplus',
      statusText: '現在はエネルギー収支がプラスのため、減量ペースは算出対象外',
      shortText: '算出対象外（プラス収支）',
      isDeficit: false,
      disclaimer: defaultDisclaimer,
      reason: `摂取カロリー(${actualIntakeCalories.toLocaleString()} kcal)がTDEE(${tdee.toLocaleString()} kcal)を上回っているため減量ペースは算出されません`,
    };
  }

  // 4. カロリー収支がゼロの場合（摂取カロリー ＝ TDEE）
  if (calorieBalance === 0 || balanceResult.balanceType === 'zero') {
    return {
      dailyDeficitKcal: 0,
      weeklyDeficitKcal: 0,
      weeklyWeightLossKg: 0,
      status: 'zero',
      statusText: '現在はエネルギー収支が均衡しているため、減量ペースは算出対象外',
      shortText: '算出対象外（収支ゼロ）',
      isDeficit: false,
      disclaimer: defaultDisclaimer,
      reason: '摂取カロリーと消費カロリーが均衡しています',
    };
  }

  // 5. マイナス収支の場合の減量ペース計算
  // 1日あたりのエネルギー赤字 ＝ TDEE − 実際の摂取カロリー (＝ -calorieBalance)
  const dailyDeficit = tdee - actualIntakeCalories;
  if (dailyDeficit <= 0) {
    return {
      dailyDeficitKcal: 0,
      weeklyDeficitKcal: 0,
      weeklyWeightLossKg: 0,
      status: 'zero',
      statusText: '現在はエネルギー収支が均衡しているため、減量ペースは算出対象外',
      shortText: '算出対象外',
      isDeficit: false,
      disclaimer: defaultDisclaimer,
      reason: 'エネルギー赤字が存在しません',
    };
  }

  // 7日間の理論的エネルギー赤字 ＝ 1日あたりの赤字 × 7
  const weeklyDeficit = dailyDeficit * 7;

  // 理論上の週間体重減少量 ＝ 7日間のエネルギー赤字 ÷ 7,200
  const rawWeeklyLossKg = weeklyDeficit / FAT_CALORIES_PER_KG;
  if (isNaN(rawWeeklyLossKg) || !isFinite(rawWeeklyLossKg) || rawWeeklyLossKg <= 0) {
    return {
      dailyDeficitKcal: null,
      weeklyDeficitKcal: null,
      weeklyWeightLossKg: null,
      status: 'uncalculated',
      statusText: '減量ペース：未計算',
      shortText: '未計算',
      isDeficit: false,
      disclaimer: defaultDisclaimer,
      reason: '理論上の減量ペース計算結果が不正です',
    };
  }

  // 小数第2位に四捨五入（例: 0.29 kg/週）
  const roundedWeeklyLoss = Math.round(rawWeeklyLossKg * 100) / 100;

  return {
    dailyDeficitKcal: dailyDeficit,
    weeklyDeficitKcal: weeklyDeficit,
    weeklyWeightLossKg: roundedWeeklyLoss,
    status: 'calculable',
    statusText: `理論上の週間減量ペース：約${roundedWeeklyLoss.toFixed(2)} kg/週`,
    shortText: `理論上 約${roundedWeeklyLoss.toFixed(2)} kg/週`,
    isDeficit: true,
    disclaimer: defaultDisclaimer,
    reason: `理論上の推定: 1日赤字 ${dailyDeficit.toLocaleString()} kcal × 7日 ＝ ${weeklyDeficit.toLocaleString()} kcal ÷ 7,200`,
  };
}
