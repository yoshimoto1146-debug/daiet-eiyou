/**
 * カロリー収支計算ユーティリティ
 *
 * 【計算式】
 * カロリー収支 ＝ 実際の摂取カロリー − 1日の消費カロリー（TDEE）
 *
 * 【表示例】
 * - 摂取 1,800 kcal、TDEE 2,000 kcal → −200 kcal（マイナス収支）
 * - 摂取 2,200 kcal、TDEE 2,000 kcal → ＋200 kcal（プラス収支）
 * - 摂取 2,000 kcal、TDEE 2,000 kcal → 0 kcal（収支ゼロ）
 *
 * 【安全条件】
 * - TDEEが未計算の場合は「未計算」（null）
 * - 当日の食事記録がない場合や、摂取カロリーが不完全・未確定の場合は、
 *   0 kcalと誤認させず「集計中」または「未計算」と判定する
 * - 摂取カロリーが確定している場合のみ計算する（AI未確認の提案値が含まれる場合は集計中）
 * - NaN、Infinity、不正値（0以下等）は計算しない
 * - マイナス収支を「必ず痩せる」と表現しない（客観的事実のみ）
 * - 体重減少量や目標達成日を予測しない
 * - 目標摂取カロリーや正式な目標値を自動変更しない
 */

import { MealRecord } from '../types';

export type CalorieBalanceType = 'negative' | 'positive' | 'zero';

export interface CalorieBalanceResult {
  calorieBalance: number | null; // intake - tdee
  actualIntakeCalories: number | null; // 確定した摂取カロリー合計
  tdee: number | null; // 1日の消費カロリー
  status: 'calculable' | 'unconfirmed' | 'uncalculated'; // 計算可能 | 集計中(未確定) | 未計算
  statusText: string; // 表示用テキスト（例: 「−200 kcal」「集計中」「未計算」）
  balanceType: CalorieBalanceType | null; // マイナス収支 | プラス収支 | 収支ゼロ
  balanceLabel: string; // 「マイナス収支」 | 「プラス収支」 | 「収支ゼロ」 | 「集計中」 | 「未計算」
  reason: string; // 詳細説明 / 根拠
}

/**
 * 基本的なカロリー収支計算関数
 *
 * @param actualIntakeCalories 確定した実摂取カロリー (kcal)
 * @param tdee 1日の消費カロリー (kcal)
 * @param isConfirmed 摂取カロリーが確定しているかどうか（未確定時は集計中とする）
 */
export function calculateCalorieBalance(
  actualIntakeCalories: number | null | undefined,
  tdee: number | null | undefined,
  isConfirmed: boolean = true
): CalorieBalanceResult {
  // 1. TDEEの安全検証
  if (
    tdee === null ||
    tdee === undefined ||
    typeof tdee !== 'number' ||
    isNaN(tdee) ||
    !isFinite(tdee) ||
    tdee <= 0
  ) {
    return {
      calorieBalance: null,
      actualIntakeCalories: null,
      tdee: null,
      status: 'uncalculated',
      statusText: '未計算',
      balanceType: null,
      balanceLabel: '未計算',
      reason: '1日の消費カロリー(TDEE)が未計算',
    };
  }

  // 2. 摂取カロリーの安全検証
  if (
    actualIntakeCalories === null ||
    actualIntakeCalories === undefined ||
    typeof actualIntakeCalories !== 'number' ||
    isNaN(actualIntakeCalories) ||
    !isFinite(actualIntakeCalories) ||
    actualIntakeCalories <= 0
  ) {
    return {
      calorieBalance: null,
      actualIntakeCalories: null,
      tdee,
      status: 'uncalculated',
      statusText: '未計算',
      balanceType: null,
      balanceLabel: '未計算',
      reason: '摂取カロリーが未登録・未計算',
    };
  }

  // 3. 摂取カロリー確定フラグの検証
  if (!isConfirmed) {
    return {
      calorieBalance: null,
      actualIntakeCalories: Math.round(actualIntakeCalories),
      tdee,
      status: 'unconfirmed',
      statusText: '集計中',
      balanceType: null,
      balanceLabel: '集計中',
      reason: '摂取カロリーが未確定（確認待ちの食事記録あり）',
    };
  }

  // 4. カロリー収支 ＝ 実際の摂取カロリー − TDEE
  const rawBalance = actualIntakeCalories - tdee;
  if (isNaN(rawBalance) || !isFinite(rawBalance)) {
    return {
      calorieBalance: null,
      actualIntakeCalories: Math.round(actualIntakeCalories),
      tdee,
      status: 'uncalculated',
      statusText: '未計算',
      balanceType: null,
      balanceLabel: '未計算',
      reason: '計算結果が不正な数値',
    };
  }

  const balance = Math.round(rawBalance);
  const roundedIntake = Math.round(actualIntakeCalories);

  if (balance < 0) {
    return {
      calorieBalance: balance,
      actualIntakeCalories: roundedIntake,
      tdee,
      status: 'calculable',
      statusText: `−${Math.abs(balance).toLocaleString()} kcal`,
      balanceType: 'negative',
      balanceLabel: 'マイナス収支',
      reason: `摂取 ${roundedIntake.toLocaleString()} kcal − TDEE ${tdee.toLocaleString()} kcal`,
    };
  } else if (balance > 0) {
    return {
      calorieBalance: balance,
      actualIntakeCalories: roundedIntake,
      tdee,
      status: 'calculable',
      statusText: `＋${balance.toLocaleString()} kcal`,
      balanceType: 'positive',
      balanceLabel: 'プラス収支',
      reason: `摂取 ${roundedIntake.toLocaleString()} kcal − TDEE ${tdee.toLocaleString()} kcal`,
    };
  } else {
    return {
      calorieBalance: 0,
      actualIntakeCalories: roundedIntake,
      tdee,
      status: 'calculable',
      statusText: '0 kcal',
      balanceType: 'zero',
      balanceLabel: '収支ゼロ',
      reason: `摂取 ${roundedIntake.toLocaleString()} kcal − TDEE ${tdee.toLocaleString()} kcal`,
    };
  }
}

/**
 * 特定の日付（デフォルトは当日）の食事記録配列からカロリー収支を算出する関数
 *
 * @param meals 食事記録リスト
 * @param targetDateStr 対象日 (YYYY-MM-DD)
 * @param tdee 1日の消費カロリー
 */
export function calculateDailyCalorieBalance(
  meals: MealRecord[] | undefined | null,
  targetDateStr: string,
  tdee: number | null | undefined
): CalorieBalanceResult {
  // 1. TDEEが未計算の場合
  if (
    tdee === null ||
    tdee === undefined ||
    typeof tdee !== 'number' ||
    isNaN(tdee) ||
    !isFinite(tdee) ||
    tdee <= 0
  ) {
    return {
      calorieBalance: null,
      actualIntakeCalories: null,
      tdee: null,
      status: 'uncalculated',
      statusText: '未計算',
      balanceType: null,
      balanceLabel: '未計算',
      reason: '1日の消費カロリー(TDEE)が未計算',
    };
  }

  // 2. 指定日の食事記録を取得
  const dayMeals = Array.isArray(meals)
    ? meals.filter((m) => m && m.mealDate === targetDateStr)
    : [];

  // 当日の食事記録がない場合: 0 kcalと誤認させず「集計中」または「未計算」
  if (dayMeals.length === 0) {
    return {
      calorieBalance: null,
      actualIntakeCalories: null,
      tdee,
      status: 'unconfirmed',
      statusText: '集計中',
      balanceType: null,
      balanceLabel: '集計中',
      reason: '当日の食事記録が未登録',
    };
  }

  // 3. 摂取カロリーが不完全・未確定かどうかの安全判定
  // - AI提案値（未確認: ai_proposed）が含まれている場合は未確定
  // - カロリーが0以下または無効値のレコードがある場合は不完全
  const hasUnconfirmedMeal = dayMeals.some((m) => m.status === 'ai_proposed');
  const hasInvalidCalories = dayMeals.some(
    (m) =>
      typeof m.calories !== 'number' ||
      isNaN(m.calories) ||
      !isFinite(m.calories) ||
      m.calories <= 0
  );

  if (hasUnconfirmedMeal) {
    return {
      calorieBalance: null,
      actualIntakeCalories: null,
      tdee,
      status: 'unconfirmed',
      statusText: '集計中',
      balanceType: null,
      balanceLabel: '集計中',
      reason: 'スタッフ未確認の食事記録あり（AI提案確認中）',
    };
  }

  if (hasInvalidCalories) {
    return {
      calorieBalance: null,
      actualIntakeCalories: null,
      tdee,
      status: 'uncalculated',
      statusText: '未計算',
      balanceType: null,
      balanceLabel: '未計算',
      reason: '不完全なカロリーデータあり',
    };
  }

  // 4. 確定した合計摂取カロリーの算出
  const totalIntake = dayMeals.reduce((sum, m) => sum + m.calories, 0);
  if (isNaN(totalIntake) || !isFinite(totalIntake) || totalIntake <= 0) {
    return {
      calorieBalance: null,
      actualIntakeCalories: null,
      tdee,
      status: 'uncalculated',
      statusText: '未計算',
      balanceType: null,
      balanceLabel: '未計算',
      reason: '摂取カロリーが不正',
    };
  }

  // 5. カロリー収支の計算
  return calculateCalorieBalance(totalIntake, tdee, true);
}
