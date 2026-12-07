import type {
  MealAnalysisDishItem,
  MealAnalysisResult,
  MealRecord,
} from '../types';

export interface DishNutritionTotals {
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
}

export interface MealEstimationBaseline {
  mealName: string;
  estimatedPortion: string;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  itemsSignature: string;
}

/**
 * 小数第1位への丸め
 */
export function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 0以上の有限数値へサニタイズ（不正値は null）
 */
export function sanitizeNonNegativeNumber(value: unknown): number | null {
  if (typeof value === 'string') {
    if (!value.trim()) return null;
    const parsed = Number(value);
    if (!isFinite(parsed) || isNaN(parsed) || parsed < 0) return null;
    return parsed;
  }
  if (typeof value !== 'number' || !isFinite(value) || isNaN(value) || value < 0) {
    return null;
  }
  return value;
}

/**
 * 複数料理の個別栄養値から合計カロリー・PFCを算出
 * - カロリーは整数丸め
 * - P/F/C は小数第1位まで丸め
 */
export function sumDishNutrition(
  items: MealAnalysisDishItem[] | null | undefined
): DishNutritionTotals {
  if (!Array.isArray(items) || items.length === 0) {
    return { calories: 0, protein: 0, fat: 0, carbs: 0 };
  }

  let calories = 0;
  let protein = 0;
  let fat = 0;
  let carbs = 0;

  for (const item of items) {
    const cal = sanitizeNonNegativeNumber(item?.calories) ?? 0;
    const p = sanitizeNonNegativeNumber(item?.protein) ?? 0;
    const f = sanitizeNonNegativeNumber(item?.fat) ?? 0;
    const c = sanitizeNonNegativeNumber(item?.carbs) ?? 0;

    calories += cal;
    protein += p;
    fat += f;
    carbs += c;
  }

  return {
    calories: Math.round(calories),
    protein: roundOneDecimal(protein),
    fat: roundOneDecimal(fat),
    carbs: roundOneDecimal(carbs),
  };
}

/**
 * PFCグラム数からAtwater係数 (P=4, F=9, C=4 kcal/g) に基づく参考エネルギーを算出
 */
export function calculatePfcEnergyKcal(
  protein: number,
  fat: number,
  carbs: number
): number {
  const p = sanitizeNonNegativeNumber(protein) ?? 0;
  const f = sanitizeNonNegativeNumber(fat) ?? 0;
  const c = sanitizeNonNegativeNumber(carbs) ?? 0;
  return Math.round(p * 4 + f * 9 + c * 4);
}

/**
 * AI解析APIレスポンスを正規化・検証する
 * - 複数料理 (items) が存在する場合は料理別内訳をサニタイズし、合計値と整合させる
 * - 分量が未指定（手入力で量未入力時）は「一般的な成人1人前基準」フラグ・目安を補完する
 */
export function normalizeMealAnalysisResult(
  raw: any,
  options?: {
    hadQuantityInput?: boolean;
    inputMode?: 'photo' | 'text';
  }
): MealAnalysisResult {
  if (!raw || typeof raw.mealName !== 'string' || !raw.mealName.trim()) {
    throw new Error('AIから有効な料理名を取得できませんでした。');
  }

  const rawCal = sanitizeNonNegativeNumber(raw.calories);
  const rawP = sanitizeNonNegativeNumber(raw.protein);
  const rawF = sanitizeNonNegativeNumber(raw.fat);
  const rawC = sanitizeNonNegativeNumber(raw.carbs);

  const normalizedItems: MealAnalysisDishItem[] = [];
  if (Array.isArray(raw.items)) {
    for (const item of raw.items) {
      if (!item || typeof item.dishName !== 'string' || !item.dishName.trim()) {
        continue;
      }
      const itemCal = sanitizeNonNegativeNumber(item.calories);
      const itemP = sanitizeNonNegativeNumber(item.protein);
      const itemF = sanitizeNonNegativeNumber(item.fat);
      const itemC = sanitizeNonNegativeNumber(item.carbs);

      if (itemCal === null || itemP === null || itemF === null || itemC === null) {
        continue;
      }

      normalizedItems.push({
        dishName: item.dishName.trim(),
        portion:
          typeof item.portion === 'string' && item.portion.trim()
            ? item.portion.trim()
            : '一般的な成人1人前相当',
        ingredients:
          typeof item.ingredients === 'string' && item.ingredients.trim()
            ? item.ingredients.trim()
            : undefined,
        calories: Math.round(itemCal),
        protein: roundOneDecimal(itemP),
        fat: roundOneDecimal(itemF),
        carbs: roundOneDecimal(itemC),
      });
    }
  }

  let calories: number;
  let protein: number;
  let fat: number;
  let carbs: number;

  if (normalizedItems.length > 0) {
    const summed = sumDishNutrition(normalizedItems);
    calories = summed.calories;
    protein = summed.protein;
    fat = summed.fat;
    carbs = summed.carbs;
  } else {
    if (rawCal === null || rawP === null || rawF === null || rawC === null) {
      throw new Error('AIから有効な栄養数値（カロリー・PFC）を取得できませんでした。');
    }
    calories = Math.round(rawCal);
    protein = roundOneDecimal(rawP);
    fat = roundOneDecimal(rawF);
    carbs = roundOneDecimal(rawC);
  }

  const isStandardServingFallback =
    typeof raw.isStandardServingFallback === 'boolean'
      ? raw.isStandardServingFallback
      : options?.inputMode === 'text' && options?.hadQuantityInput === false;

  const estimatedPortion =
    typeof raw.estimatedPortion === 'string' && raw.estimatedPortion.trim()
      ? raw.estimatedPortion.trim()
      : isStandardServingFallback
      ? '一般的な成人1人前相当（量未入力のため標準基準で推定）'
      : normalizedItems.length > 0
      ? normalizedItems.map((i) => `${i.dishName}: ${i.portion}`).join('、')
      : '1人前相当（推定）';

  return {
    mealName: raw.mealName.trim(),
    estimatedPortion,
    isStandardServingFallback,
    calories,
    protein,
    fat,
    carbs,
    description:
      typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.trim()
        : undefined,
    items: normalizedItems.length > 0 ? normalizedItems : undefined,
  };
}

/**
 * 料理別内訳の変更検出用シグネチャ生成
 */
export function buildDishItemsSignature(
  items: MealAnalysisDishItem[] | null | undefined
): string {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items
    .map(
      (i) =>
        `${i.dishName.trim()}|${i.portion.trim()}|${Math.round(i.calories)}|${roundOneDecimal(i.protein)}|${roundOneDecimal(i.fat)}|${roundOneDecimal(i.carbs)}`
    )
    .join(';;');
}

/**
 * スタッフ修正有無を考慮して保存時のMealRecord.statusを決定する
 */
export function determineConfirmedMealStatus(
  baseline: MealEstimationBaseline | null,
  current: MealEstimationBaseline,
  asConfirmed: boolean
): MealRecord['status'] {
  if (!asConfirmed) {
    return 'ai_proposed';
  }
  if (!baseline) {
    return 'staff_corrected';
  }

  const isModified =
    current.mealName.trim() !== baseline.mealName.trim() ||
    current.estimatedPortion.trim() !== baseline.estimatedPortion.trim() ||
    Math.round(current.calories) !== Math.round(baseline.calories) ||
    roundOneDecimal(current.protein) !== roundOneDecimal(baseline.protein) ||
    roundOneDecimal(current.fat) !== roundOneDecimal(baseline.fat) ||
    roundOneDecimal(current.carbs) !== roundOneDecimal(baseline.carbs) ||
    current.itemsSignature !== baseline.itemsSignature;

  return isModified ? 'staff_corrected' : 'staff_confirmed';
}

/**
 * 既存の Supabase meal_records.description カラムへ互換性を保ったまま
 * 推定食事量・料理別内訳・AI補足・スタッフメモを構造化保存する
 * ※ MealEditModal の extractPortionAndDescription (/【分量】([^\n]+)/) と完全互換
 */
export function buildMealDescriptionWithEstimate(params: {
  portion?: string;
  items?: MealAnalysisDishItem[];
  aiDescription?: string;
  staffMemo?: string;
  isStandardServingFallback?: boolean;
}): string | undefined {
  const parts: string[] = [];

  const trimmedPortion = params.portion?.trim();
  if (trimmedPortion) {
    const portionLine =
      params.isStandardServingFallback && !trimmedPortion.includes('成人1人前')
        ? `${trimmedPortion}（量未入力のため一般的な成人1人前基準で推定）`
        : trimmedPortion;
    parts.push(`【分量】${portionLine}`);
  } else if (params.isStandardServingFallback) {
    parts.push('【分量】一般的な成人1人前（標準基準で推定）');
  }

  if (Array.isArray(params.items) && params.items.length > 0) {
    const validItems = params.items.filter((i) => i && i.dishName && i.dishName.trim());
    if (validItems.length > 0) {
      const lines = validItems.map((item) => {
        const ing = item.ingredients?.trim() ? ` [${item.ingredients.trim()}]` : '';
        const portion = item.portion?.trim() ? `（${item.portion.trim()}）` : '';
        return `・${item.dishName.trim()}${portion}: ${Math.round(item.calories)}kcal / P:${roundOneDecimal(item.protein)}g・F:${roundOneDecimal(item.fat)}g・C:${roundOneDecimal(item.carbs)}g${ing}`;
      });
      parts.push(`【料理別内訳】\n${lines.join('\n')}`);
    }
  }

  const trimmedAiDesc = params.aiDescription?.trim();
  if (trimmedAiDesc) {
    parts.push(`【AI推定内訳】${trimmedAiDesc}`);
  }

  const trimmedMemo = params.staffMemo?.trim();
  if (trimmedMemo) {
    parts.push(`【スタッフメモ】${trimmedMemo}`);
  }

  return parts.length > 0 ? parts.join('\n') : undefined;
}
