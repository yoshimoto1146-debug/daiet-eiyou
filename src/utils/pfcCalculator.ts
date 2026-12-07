/**
 * PFCバランス計算ユーティリティ
 *
 * 【目的】
 * 既存の食事記録から、対象日の
 * - タンパク質（P）
 * - 脂質（F）
 * - 炭水化物（C）
 * を集計し、それぞれのグラム数とエネルギー比率を計算・表示する。
 *
 * 【計算式】
 * Pのエネルギー = P(g) × 4 kcal
 * Fのエネルギー = F(g) × 9 kcal
 * Cのエネルギー = C(g) × 4 kcal
 *
 * PFC由来エネルギー合計 = Pエネルギー + Fエネルギー + Cエネルギー
 *
 * エネルギー比率：
 * P% = Pエネルギー ÷ PFC由来エネルギー合計 × 100
 * F% = Fエネルギー ÷ PFC由来エネルギー合計 × 100
 * C% = Cエネルギー ÷ PFC由来エネルギー合計 × 100
 *
 * 【安全・確定判定条件】
 * - 食事記録がない場合：「未計算」または「集計中」
 * - スタッフ未確認のAI提案値（status === 'ai_proposed'）が含まれている場合：
 *   PFCの正式な実績値として計算せず「集計中」
 * - P/F/Cのいずれかが欠落・不正値（NaN, Infinity, 負の値）の場合：
 *   勝手に0gとして扱わず、PFC比率は計算せず「集計中」または「未計算」
 * - 目標PFCやAI提案、減量予測等は行わず、実績データの計算・表示に限定
 */

import { MealRecord } from '../types';

export interface PfcMacroItem {
  key: 'P' | 'F' | 'C';
  label: string; // 'タンパク質' | '脂質' | '炭水化物'
  grams: number; // グラム数（合計）
  energyKcal: number; // エネルギー (kcal)
  percentage: number; // エネルギー比率 (%)
  formatted: string; // 例: "P：90g（30%）"
}

export interface PfcBalanceResult {
  status: 'calculable' | 'unconfirmed' | 'uncalculated'; // 計算可能 | 集計中(未確定) | 未計算
  statusText: string; // 表示用テキスト（例: 「P：90g（30%） F：40g（30%） C：150g（40%）」「PFC：集計中」「PFC：未計算」）
  totalPfcEnergy: number | null; // PFC由来エネルギー合計 (kcal)
  protein: PfcMacroItem | null;
  fat: PfcMacroItem | null;
  carbs: PfcMacroItem | null;
  reason: string; // 詳細理由・根拠
}

/**
 * グラム数値の丸め処理ヘルパー（整数ならそのまま、小数の場合は小数第1位まで）
 */
function formatGrams(g: number): string {
  const rounded = Math.round(g * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}g` : `${rounded.toFixed(1)}g`;
}

/**
 * P, F, C の合計グラム数からPFCバランスを計算する純粋関数
 *
 * @param proteinGrams タンパク質 (g)
 * @param fatGrams 脂質 (g)
 * @param carbsGrams 炭水化物 (g)
 * @param isConfirmed 確定フラグ（未確定時は「集計中」判定）
 */
export function calculatePfcFromGrams(
  proteinGrams: number | null | undefined,
  fatGrams: number | null | undefined,
  carbsGrams: number | null | undefined,
  isConfirmed: boolean = true
): PfcBalanceResult {
  // 1. 欠落・不正値チェック（勝手に0gとして扱わない）
  if (
    proteinGrams === null ||
    proteinGrams === undefined ||
    typeof proteinGrams !== 'number' ||
    fatGrams === null ||
    fatGrams === undefined ||
    typeof fatGrams !== 'number' ||
    carbsGrams === null ||
    carbsGrams === undefined ||
    typeof carbsGrams !== 'number'
  ) {
    return {
      status: 'uncalculated',
      statusText: 'PFC：未計算',
      totalPfcEnergy: null,
      protein: null,
      fat: null,
      carbs: null,
      reason: 'P/F/Cデータに欠落があります',
    };
  }

  // 2. 数値安全性チェック（NaN, Infinity, 負の値は不正）
  if (
    isNaN(proteinGrams) ||
    !isFinite(proteinGrams) ||
    proteinGrams < 0 ||
    isNaN(fatGrams) ||
    !isFinite(fatGrams) ||
    fatGrams < 0 ||
    isNaN(carbsGrams) ||
    !isFinite(carbsGrams) ||
    carbsGrams < 0
  ) {
    return {
      status: 'uncalculated',
      statusText: 'PFC：未計算',
      totalPfcEnergy: null,
      protein: null,
      fat: null,
      carbs: null,
      reason: 'P/F/Cデータに不正な数値（負数または非数）が含まれています',
    };
  }

  // 3. 確定状態チェック（AI提案等で未確定の場合は集計中）
  if (!isConfirmed) {
    return {
      status: 'unconfirmed',
      statusText: 'PFC：集計中',
      totalPfcEnergy: null,
      protein: null,
      fat: null,
      carbs: null,
      reason: '未確定の食事記録が含まれています',
    };
  }

  // 4. エネルギー計算式
  // Pのエネルギー = P(g) × 4 kcal
  // Fのエネルギー = F(g) × 9 kcal
  // Cのエネルギー = C(g) × 4 kcal
  const pEnergy = proteinGrams * 4;
  const fEnergy = fatGrams * 9;
  const cEnergy = carbsGrams * 4;

  // PFC由来エネルギー合計 = Pエネルギー + Fエネルギー + Cエネルギー
  const totalEnergy = pEnergy + fEnergy + cEnergy;

  // 0除算防止およびエネルギー安全性チェック
  if (isNaN(totalEnergy) || !isFinite(totalEnergy) || totalEnergy <= 0) {
    return {
      status: 'uncalculated',
      statusText: 'PFC：未計算',
      totalPfcEnergy: null,
      protein: null,
      fat: null,
      carbs: null,
      reason: 'PFCエネルギー合計が0以下です',
    };
  }

  // エネルギー比率計算（%）
  // P% = Pエネルギー ÷ PFC由来エネルギー合計 × 100
  // F% = Fエネルギー ÷ PFC由来エネルギー合計 × 100
  // C% = Cエネルギー ÷ PFC由来エネルギー合計 × 100
  const pPercent = (pEnergy / totalEnergy) * 100;
  const fPercent = (fEnergy / totalEnergy) * 100;
  const cPercent = (cEnergy / totalEnergy) * 100;

  const pRoundedPct = Math.round(pPercent);
  const fRoundedPct = Math.round(fPercent);
  const cRoundedPct = Math.round(cPercent);

  const proteinItem: PfcMacroItem = {
    key: 'P',
    label: 'タンパク質',
    grams: proteinGrams,
    energyKcal: Math.round(pEnergy * 10) / 10,
    percentage: pRoundedPct,
    formatted: `P：${formatGrams(proteinGrams)}（${pRoundedPct}%）`,
  };

  const fatItem: PfcMacroItem = {
    key: 'F',
    label: '脂質',
    grams: fatGrams,
    energyKcal: Math.round(fEnergy * 10) / 10,
    percentage: fRoundedPct,
    formatted: `F：${formatGrams(fatGrams)}（${fRoundedPct}%）`,
  };

  const carbsItem: PfcMacroItem = {
    key: 'C',
    label: '炭水化物',
    grams: carbsGrams,
    energyKcal: Math.round(cEnergy * 10) / 10,
    percentage: cRoundedPct,
    formatted: `C：${formatGrams(carbsGrams)}（${cRoundedPct}%）`,
  };

  return {
    status: 'calculable',
    statusText: `${proteinItem.formatted}  ${fatItem.formatted}  ${carbsItem.formatted}`,
    totalPfcEnergy: Math.round(totalEnergy * 10) / 10,
    protein: proteinItem,
    fat: fatItem,
    carbs: carbsItem,
    reason: `PFC由来エネルギー合計: ${Math.round(totalEnergy).toLocaleString()} kcal (P: ${Math.round(pEnergy)} kcal, F: ${Math.round(fEnergy)} kcal, C: ${Math.round(cEnergy)} kcal)`,
  };
}

/**
 * 対象日（YYYY-MM-DD）の食事記録リスト（MealRecord[]）からPFCバランスを計算する関数
 *
 * @param meals 食事記録リスト
 * @param targetDateStr 対象日 (YYYY-MM-DD)
 */
export function calculateDailyPfcBalance(
  meals: MealRecord[] | undefined | null,
  targetDateStr: string
): PfcBalanceResult {
  // 1. 食事記録データ配列の安全性検証
  if (!meals || !Array.isArray(meals)) {
    return {
      status: 'unconfirmed',
      statusText: 'PFC：集計中',
      totalPfcEnergy: null,
      protein: null,
      fat: null,
      carbs: null,
      reason: '食事記録データが未登録',
    };
  }

  // 2. 指定日の食事記録を取得
  const dayMeals = meals.filter((m) => m && m.mealDate === targetDateStr);

  // 食事記録がない場合：0と誤認させず「集計中」
  if (dayMeals.length === 0) {
    return {
      status: 'unconfirmed',
      statusText: 'PFC：集計中',
      totalPfcEnergy: null,
      protein: null,
      fat: null,
      carbs: null,
      reason: '当日の食事記録が未登録',
    };
  }

  // 3. スタッフ未確認のAI提案値（status === 'ai_proposed'）のチェック
  // 含まれている場合は正式な実績値として計算せず「集計中」
  const hasUnconfirmedMeal = dayMeals.some((m) => m.status === 'ai_proposed');
  if (hasUnconfirmedMeal) {
    return {
      status: 'unconfirmed',
      statusText: 'PFC：集計中',
      totalPfcEnergy: null,
      protein: null,
      fat: null,
      carbs: null,
      reason: 'スタッフ未確認の食事記録あり（AI提案確認中）',
    };
  }

  // 4. P/F/Cのいずれかが欠落・不正値のチェック
  // 勝手に0gとして扱わず、PFC比率は計算せず「未計算」とする
  for (const m of dayMeals) {
    // 欠落チェック: undefined, null, または number 型以外
    if (
      m.protein === undefined ||
      m.protein === null ||
      typeof m.protein !== 'number' ||
      m.fat === undefined ||
      m.fat === null ||
      typeof m.fat !== 'number' ||
      m.carbs === undefined ||
      m.carbs === null ||
      typeof m.carbs !== 'number'
    ) {
      return {
        status: 'uncalculated',
        statusText: 'PFC：未計算',
        totalPfcEnergy: null,
        protein: null,
        fat: null,
        carbs: null,
        reason: 'P/F/Cのいずれかに未登録・欠落データが存在します',
      };
    }

    // 不正値チェック: NaN, Infinity, 負の値
    if (
      isNaN(m.protein) ||
      !isFinite(m.protein) ||
      m.protein < 0 ||
      isNaN(m.fat) ||
      !isFinite(m.fat) ||
      m.fat < 0 ||
      isNaN(m.carbs) ||
      !isFinite(m.carbs) ||
      m.carbs < 0
    ) {
      return {
        status: 'uncalculated',
        statusText: 'PFC：未計算',
        totalPfcEnergy: null,
        protein: null,
        fat: null,
        carbs: null,
        reason: 'P/F/Cに不正な数値（負数または非数）が含まれています',
      };
    }
  }

  // 5. 確定した各マクロ栄養素の合計グラム数を算出
  const totalProtein = dayMeals.reduce((sum, m) => sum + m.protein, 0);
  const totalFat = dayMeals.reduce((sum, m) => sum + m.fat, 0);
  const totalCarbs = dayMeals.reduce((sum, m) => sum + m.carbs, 0);

  // 6. PFCバランスの算出
  return calculatePfcFromGrams(totalProtein, totalFat, totalCarbs, true);
}

/**
 * 目標PFC計算結果
 */
export interface TargetPfcResult {
  protein: number; // g (小数第1位四捨五入)
  fat: number; // g (小数第1位四捨五入)
  carbs: number; // g (小数第1位四捨五入)
  proteinKcal: number;
  fatKcal: number;
  carbsKcal: number;
  totalPfcKcal: number;
  isCustom: boolean; // 個別設定かどうか
  mode: 'auto' | 'custom';
  formattedProtein: string;
  formattedFat: string;
  formattedCarbs: string;
  pRatio: number; // %
  fRatio: number; // %
  cRatio: number; // %
}

/**
 * 目標摂取カロリーから基本比率（P: 30%, F: 20%, C: 50%）に基づく目標グラム数を計算
 * P(g) ＝ 目標摂取カロリー × 0.30 ÷ 4
 * F(g) ＝ 目標摂取カロリー × 0.20 ÷ 9
 * C(g) ＝ 目標摂取カロリー × 0.50 ÷ 4
 *
 * 【規則】
 * 1. 自動計算モード: 目標摂取カロリーの変更にPFC目標を完全追従させる。
 * 2. スタッフ個別設定（isCustom === true、または既存の明示的カスタム値）: 勝手に上書きせず保持。
 * 3. 欠落・不正値（0以下、NaN、Infinity）は未計算（null）を返す。
 *
 * @param targetCalories 目標摂取カロリー (kcal/日)
 * @param customPfc スタッフ個別設定PFC（設定されている場合は優先）
 */
export function calculateTargetPfc(
  targetCalories: number | null | undefined,
  customPfc?: {
    protein?: number | null;
    fat?: number | null;
    carbs?: number | null;
    isCustom?: boolean;
  } | null
): TargetPfcResult | null {
  // 1. スタッフ個別設定PFCの判定
  // - isCustom === true の場合は明示的個別設定として優先
  // - isCustom === undefined かつ有効なP/F/C値が存在する場合も既存患者データ保護のため個別設定として維持
  // - isCustom === false の場合は自動計算モードとして強制再計算
  const hasCustomGrams =
    customPfc != null &&
    typeof customPfc.protein === 'number' &&
    !isNaN(customPfc.protein) &&
    isFinite(customPfc.protein) &&
    customPfc.protein > 0 &&
    typeof customPfc.fat === 'number' &&
    !isNaN(customPfc.fat) &&
    isFinite(customPfc.fat) &&
    customPfc.fat > 0 &&
    typeof customPfc.carbs === 'number' &&
    !isNaN(customPfc.carbs) &&
    isFinite(customPfc.carbs) &&
    customPfc.carbs > 0;

  const isExplicitCustom = customPfc?.isCustom === true;
  const isExplicitAuto = customPfc?.isCustom === false;

  if (hasCustomGrams && (isExplicitCustom || !isExplicitAuto)) {
    const p = Math.round(customPfc!.protein! * 10) / 10;
    const f = Math.round(customPfc!.fat! * 10) / 10;
    const c = Math.round(customPfc!.carbs! * 10) / 10;
    const pKcal = Math.round(p * 4);
    const fKcal = Math.round(f * 9);
    const cKcal = Math.round(c * 4);
    const totalKcal = pKcal + fKcal + cKcal;

    return {
      protein: p,
      fat: f,
      carbs: c,
      proteinKcal: pKcal,
      fatKcal: fKcal,
      carbsKcal: cKcal,
      totalPfcKcal: totalKcal,
      isCustom: true,
      mode: 'custom',
      formattedProtein: `${Number.isInteger(p) ? p : p.toFixed(1)}g`,
      formattedFat: `${Number.isInteger(f) ? f : f.toFixed(1)}g`,
      formattedCarbs: `${Number.isInteger(c) ? c : c.toFixed(1)}g`,
      pRatio: totalKcal > 0 ? Math.round((pKcal / totalKcal) * 100) : 30,
      fRatio: totalKcal > 0 ? Math.round((fKcal / totalKcal) * 100) : 20,
      cRatio: totalKcal > 0 ? Math.round((cKcal / totalKcal) * 100) : 50,
    };
  }

  // 2. 自動計算モード: 目標摂取カロリーの安全検証
  if (
    targetCalories === null ||
    targetCalories === undefined ||
    typeof targetCalories !== 'number' ||
    isNaN(targetCalories) ||
    !isFinite(targetCalories) ||
    targetCalories <= 0
  ) {
    return null;
  }

  // 3. 自動計算式（P: 30%, F: 20%, C: 50%）
  // P(g) ＝ 目標摂取カロリー × 0.30 ÷ 4
  // F(g) ＝ 目標摂取カロリー × 0.20 ÷ 9
  // C(g) ＝ 目標摂取カロリー × 0.50 ÷ 4
  const roundedCalories = Math.round(targetCalories);
  const pGrams = Math.round(((roundedCalories * 0.30) / 4) * 10) / 10;
  const fGrams = Math.round(((roundedCalories * 0.20) / 9) * 10) / 10;
  const cGrams = Math.round(((roundedCalories * 0.50) / 4) * 10) / 10;

  const pKcal = Math.round(pGrams * 4);
  const fKcal = Math.round(fGrams * 9);
  const cKcal = Math.round(cGrams * 4);
  const totalKcal = pKcal + fKcal + cKcal;

  return {
    protein: pGrams,
    fat: fGrams,
    carbs: cGrams,
    proteinKcal: pKcal,
    fatKcal: fKcal,
    carbsKcal: cKcal,
    totalPfcKcal: totalKcal,
    isCustom: false,
    mode: 'auto',
    formattedProtein: `${Number.isInteger(pGrams) ? pGrams : pGrams.toFixed(1)}g`,
    formattedFat: `${Number.isInteger(fGrams) ? fGrams : fGrams.toFixed(1)}g`,
    formattedCarbs: `${Number.isInteger(cGrams) ? cGrams : cGrams.toFixed(1)}g`,
    pRatio: 30,
    fRatio: 20,
    cRatio: 50,
  };
}

