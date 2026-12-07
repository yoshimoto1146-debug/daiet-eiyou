import type { MealRecord, Patient } from '../types';
import { calculateTargetPfc, type TargetPfcResult } from './pfcCalculator';
import type { InBodyBmrComparisonResult } from './bmrCalculator';

/**
 * 栄養素単体の比較項目
 */
export interface NutritionComparisonItem {
  key: 'calories' | 'protein' | 'fat' | 'carbs';
  label: string; // 'カロリー', 'P（タンパク質）', 'F（脂質）', 'C（炭水化物）'
  shortLabel: string; // 'カロリー', 'P', 'F', 'C'
  unit: 'kcal' | 'g';
  targetValue: number | null;
  formattedTarget: string; // 例: "1,600 kcal", "120 g", "未設定"
  actualValue: number | null;
  formattedActual: string; // 例: "1,520 kcal", "115 g", "—"
  diffValue: number | null; // 実績 − 目標
  formattedDiff: string; // 例: "−80 kcal", "＋5 g", "0 g", "—"
  targetStatus: 'calculable' | 'unset';
  actualStatus: 'recorded' | 'no_records' | 'ai_proposed_only' | 'invalid_data';
}

/**
 * 朝・昼・夕・間食の区分別小計
 */
export interface MealTypeSubtotal {
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  label: string; // '朝食', '昼食', '夕食', '間食'
  count: number;
  confirmedCount: number;
  pendingCount: number;
  calories: number; // 小計カロリー (kcal)
  protein: number; // 小計タンパク質 (g)
  fat: number; // 小計脂質 (g)
  carbs: number; // 小計炭水化物 (g)
  hasRecords: boolean;
  status: 'confirmed' | 'pending' | 'mixed' | 'none';
  mealNames: string[]; // メニュー一覧
}

/**
 * 1日の食事区分別小計および総合計集計結果
 */
export interface DailyMealNutritionBreakdown {
  targetDateStr: string;
  subtotals: {
    breakfast: MealTypeSubtotal;
    lunch: MealTypeSubtotal;
    dinner: MealTypeSubtotal;
    snack: MealTypeSubtotal;
  };
  total: {
    calories: number;
    protein: number;
    fat: number;
    carbs: number;
    count: number;
    confirmedCount: number;
    pendingCount: number;
    status: 'all_confirmed' | 'partially_confirmed' | 'pending_only' | 'no_records';
  };
}

/**
 * 1日の目標と実績の比較結果
 */
export interface DailyNutritionComparisonResult {
  targetDateStr: string; // YYYY-MM-DD
  calorie: NutritionComparisonItem;
  protein: NutritionComparisonItem;
  fat: NutritionComparisonItem;
  carbs: NutritionComparisonItem;
  pfcMode?: 'auto' | 'custom';
  targetPfcResult?: TargetPfcResult | null;
  inBodyComparison?: InBodyBmrComparisonResult | null;
  breakdown?: DailyMealNutritionBreakdown;
}

/**
 * グラム数値のフォーマット関数（整数は小数点なし、小数は小数第1位まで）
 * 未設定時は "未設定" または "—" を返す（無理に0gとして扱わない）
 */
export function formatNutritionGrams(
  val: number | null | undefined,
  fallback: '未設定' | '—' = '未設定'
): string {
  if (val === null || val === undefined || isNaN(val) || !isFinite(val)) {
    return fallback;
  }
  const rounded = Math.round(val * 10) / 10;
  const absRounded = Math.abs(rounded);
  const numStr = Number.isInteger(absRounded) ? `${absRounded}` : absRounded.toFixed(1);
  return `${rounded < 0 ? '−' : ''}${numStr} g`;
}

/**
 * カロリー数値のフォーマット関数
 * 未設定時は "未設定" または "—" を返す（無理に0kcalとして扱わない）
 */
export function formatNutritionCalories(
  val: number | null | undefined,
  fallback: '未設定' | '—' = '未設定'
): string {
  if (val === null || val === undefined || isNaN(val) || !isFinite(val)) {
    return fallback;
  }
  const rounded = Math.round(val);
  return `${rounded.toLocaleString()} kcal`;
}

/**
 * 実績 − 目標 の差分表示フォーマット関数
 *
 * 表示ルール:
 * - 実績 − 目標 で統一
 * - プラスの場合：「＋80 kcal」「＋5 g」（または「＋5.5 g」）
 * - マイナスの場合：「−80 kcal」「−5 g」（または「−5.5 g」）
 * - 差が0の場合：「0 kcal」「0 g」
 * - 目標または実績がない場合：「—」
 * - AIや定性的な評価判定（順調・注意・危険等）は一切含めない決定論的出力
 */
export function formatNutritionDiff(
  diff: number | null | undefined,
  unit: 'kcal' | 'g'
): string {
  if (diff === null || diff === undefined || isNaN(diff) || !isFinite(diff)) {
    return '—';
  }

  // -0 の防止
  const safeDiff = Object.is(diff, -0) || diff === 0 ? 0 : diff;

  if (unit === 'kcal') {
    const rounded = Math.round(safeDiff);
    if (rounded > 0) {
      return `＋${rounded.toLocaleString()} kcal`;
    } else if (rounded < 0) {
      return `−${Math.abs(rounded).toLocaleString()} kcal`;
    } else {
      return '0 kcal';
    }
  } else {
    // グラム単位 (整数はそのまま、小数は小数第1位)
    const rounded = Math.round(safeDiff * 10) / 10;
    const absVal = Math.abs(rounded);
    const numStr = Number.isInteger(absVal) ? `${absVal}` : absVal.toFixed(1);
    if (rounded > 0) {
      return `＋${numStr} g`;
    } else if (rounded < 0) {
      return `−${numStr} g`;
    } else {
      return '0 g';
    }
  }
}

/**
 * 1日の目標カロリー・目標PFCと食事実績の比較を計算する決定論的純粋関数
 *
 * 【PFC目標計算ルール】
 * PFCの目標グラム数が未設定の場合、既存の目標カロリーと目標比率（30 / 20 / 50%）から計算して表示する（DB保存はしない）。
 * - P目標kcal = 目標カロリー × 0.30 -> P目標g = P目標kcal ÷ 4 kcal/g
 * - F目標kcal = 目標カロリー × 0.20 -> F目標g = F目標kcal ÷ 9 kcal/g
 * - C目標kcal = 目標カロリー × 0.50 -> C目標g = C目標kcal ÷ 4 kcal/g
 *
 * 【データ未設定時ルール】
 * - 目標または実績が未設定の場合は「未設定」または「—」と表示し、無理に0で計算しない。
 * - 食事記録がない場合：実績「—」、差「—」
 * - AI提案（未確定）のみでスタッフ確認前の場合：未確定のため集計せず実績「—」、差「—」
 * - 差は「実績 − 目標」
 */
export function calculateDailyNutritionComparison(
  patient: Patient | null | undefined,
  calculatedTargetCalories: number | null | undefined,
  meals: MealRecord[] | null | undefined,
  targetDateStr: string,
  inBodyComparison?: InBodyBmrComparisonResult | null
): DailyNutritionComparisonResult {
  // ==========================================
  // 1. 目標値（Target）の算出
  // 優先順位:
  // 1. 有効なスタッフ確定目標カロリー（isConfirmed === true かつ confirmedCalories === goal.targetDailyCalories）
  // 2. 動的計算値（calculatedTargetCalories：健常成人向け Harris-Benedict / TDEE）
  // 3. 上記のいずれにも該当しない場合、未計算（null）とする。
  //    ※ 解除前の残存値や初期値1600kcalを、未計算時に推奨値であるかのように再利用・フォールバックしない。
  // ==========================================
  const calorieConf = patient?.goal?.calorieConfirmation;
  const isIndividualConfirmed =
    calorieConf?.isConfirmed === true &&
    typeof calorieConf.confirmedCalories === 'number' &&
    patient?.goal?.targetDailyCalories !== undefined &&
    Math.round(calorieConf.confirmedCalories) === Math.round(patient.goal.targetDailyCalories);

  const rawTargetCalories = isIndividualConfirmed
    ? calorieConf.confirmedCalories
    : (calculatedTargetCalories ?? null);

  const isTargetCaloriesValid =
    rawTargetCalories !== null &&
    rawTargetCalories !== undefined &&
    typeof rawTargetCalories === 'number' &&
    !isNaN(rawTargetCalories) &&
    isFinite(rawTargetCalories) &&
    rawTargetCalories > 0;

  const validTargetCalories = isTargetCaloriesValid ? Math.round(rawTargetCalories) : null;

  let targetCaloriesStatus: 'calculable' | 'unset' = 'unset';
  let formattedTargetCalories = '未設定';

  if (validTargetCalories !== null) {
    targetCaloriesStatus = 'calculable';
    formattedTargetCalories = formatNutritionCalories(validTargetCalories);
  } else {
    targetCaloriesStatus = 'unset';
    formattedTargetCalories = '未設定';
  }

  // PFC目標値: calculateTargetPfc ユーティリティにより統一計算
  // - 自動計算モード: 目標摂取カロリーの変更にPFC（P:30%, F:20%, C:50%）を追従
  // - スタッフ個別設定（isCustom === true または既存の個別設定値）: 勝手に上書きせず保持
  const targetPfcResult = calculateTargetPfc(validTargetCalories, patient?.goal?.targetPfc);

  const validTargetP = targetPfcResult ? targetPfcResult.protein : null;
  const validTargetF = targetPfcResult ? targetPfcResult.fat : null;
  const validTargetC = targetPfcResult ? targetPfcResult.carbs : null;
  const pfcMode = targetPfcResult ? targetPfcResult.mode : 'auto';

  const pfcTargetStatus: 'calculable' | 'unset' =
    validTargetP !== null && validTargetF !== null && validTargetC !== null
      ? 'calculable'
      : 'unset';

  const formattedTargetP = formatNutritionGrams(validTargetP, '未設定');
  const formattedTargetF = formatNutritionGrams(validTargetF, '未設定');
  const formattedTargetC = formatNutritionGrams(validTargetC, '未設定');

  // ==========================================
  // 2. 実績値（Actual）の集計
  // ==========================================
  const dayMeals = Array.isArray(meals)
    ? meals.filter((m) => m && m.mealDate === targetDateStr)
    : [];

  let actualCalories: number | null = null;
  let actualProtein: number | null = null;
  let actualFat: number | null = null;
  let actualCarbs: number | null = null;

  let actualStatus: 'recorded' | 'no_records' | 'ai_proposed_only' | 'invalid_data' = 'no_records';
  let formattedActualCalories = '—';
  let formattedActualProtein = '—';
  let formattedActualFat = '—';
  let formattedActualCarbs = '—';

  if (dayMeals.length === 0) {
    // 当日の食事記録が存在しない: 実績を「—」（未記録）
    actualStatus = 'no_records';
    formattedActualCalories = '—';
    formattedActualProtein = '—';
    formattedActualFat = '—';
    formattedActualCarbs = '—';
  } else {
    // AI提案値（未確認）のチェック
    const confirmedMeals = dayMeals.filter(
      (m) => m.status === 'staff_confirmed' || m.status === 'staff_corrected'
    );
    const hasUnconfirmed = dayMeals.some((m) => m.status === 'ai_proposed');

    // 未確認のAI提案値がある場合は集計に反映させず保留「—」
    if (confirmedMeals.length === 0 && hasUnconfirmed) {
      actualStatus = 'ai_proposed_only';
      formattedActualCalories = '—';
      formattedActualProtein = '—';
      formattedActualFat = '—';
      formattedActualCarbs = '—';
    } else if (hasUnconfirmed) {
      // 確定・未確定混在時は完全な1日合計が出せないため安全のため保留
      actualStatus = 'ai_proposed_only';
      formattedActualCalories = '—';
      formattedActualProtein = '—';
      formattedActualFat = '—';
      formattedActualCarbs = '—';
    } else {
      // すべて確定済みの食事レコードを集計
      let hasInvalidCalorie = false;
      let hasInvalidP = false;
      let hasInvalidF = false;
      let hasInvalidC = false;

      let sumCalories = 0;
      let sumP = 0;
      let sumF = 0;
      let sumC = 0;

      for (const m of dayMeals) {
        // カロリー
        if (
          typeof m.calories !== 'number' ||
          isNaN(m.calories) ||
          !isFinite(m.calories) ||
          m.calories < 0
        ) {
          hasInvalidCalorie = true;
        } else {
          sumCalories += m.calories;
        }

        // P
        if (
          typeof m.protein !== 'number' ||
          isNaN(m.protein) ||
          !isFinite(m.protein) ||
          m.protein < 0
        ) {
          hasInvalidP = true;
        } else {
          sumP += m.protein;
        }

        // F
        if (
          typeof m.fat !== 'number' ||
          isNaN(m.fat) ||
          !isFinite(m.fat) ||
          m.fat < 0
        ) {
          hasInvalidF = true;
        } else {
          sumF += m.fat;
        }

        // C
        if (
          typeof m.carbs !== 'number' ||
          isNaN(m.carbs) ||
          !isFinite(m.carbs) ||
          m.carbs < 0
        ) {
          hasInvalidC = true;
        } else {
          sumC += m.carbs;
        }
      }

      actualStatus = 'recorded';

      // カロリー
      if (!hasInvalidCalorie) {
        actualCalories = Math.round(sumCalories);
        formattedActualCalories = formatNutritionCalories(actualCalories);
      } else {
        actualStatus = 'invalid_data';
        formattedActualCalories = '—';
      }

      // P
      if (!hasInvalidP) {
        actualProtein = Math.round(sumP * 10) / 10;
        formattedActualProtein = formatNutritionGrams(actualProtein, '—');
      } else {
        actualStatus = 'invalid_data';
        formattedActualProtein = '—';
      }

      // F
      if (!hasInvalidF) {
        actualFat = Math.round(sumF * 10) / 10;
        formattedActualFat = formatNutritionGrams(actualFat, '—');
      } else {
        actualStatus = 'invalid_data';
        formattedActualFat = '—';
      }

      // C
      if (!hasInvalidC) {
        actualCarbs = Math.round(sumC * 10) / 10;
        formattedActualCarbs = formatNutritionGrams(actualCarbs, '—');
      } else {
        actualStatus = 'invalid_data';
        formattedActualCarbs = '—';
      }
    }
  }

  // ==========================================
  // 3. 差分（実績 − 目標）の算出
  // ==========================================
  const calorieDiff =
    actualCalories !== null && validTargetCalories !== null
      ? actualCalories - validTargetCalories
      : null;

  const proteinDiff =
    actualProtein !== null && validTargetP !== null
      ? Math.round((actualProtein - validTargetP) * 10) / 10
      : null;

  const fatDiff =
    actualFat !== null && validTargetF !== null
      ? Math.round((actualFat - validTargetF) * 10) / 10
      : null;

  const carbsDiff =
    actualCarbs !== null && validTargetC !== null
      ? Math.round((actualCarbs - validTargetC) * 10) / 10
      : null;

  return {
    targetDateStr,
    calorie: {
      key: 'calories',
      label: 'カロリー',
      shortLabel: 'カロリー',
      unit: 'kcal',
      targetValue: validTargetCalories,
      formattedTarget: formattedTargetCalories,
      actualValue: actualCalories,
      formattedActual: formattedActualCalories,
      diffValue: calorieDiff,
      formattedDiff: formatNutritionDiff(calorieDiff, 'kcal'),
      targetStatus: targetCaloriesStatus,
      actualStatus,
    },
    protein: {
      key: 'protein',
      label: 'タンパク質（P）',
      shortLabel: 'P',
      unit: 'g',
      targetValue: validTargetP,
      formattedTarget: formattedTargetP,
      actualValue: actualProtein,
      formattedActual: formattedActualProtein,
      diffValue: proteinDiff,
      formattedDiff: formatNutritionDiff(proteinDiff, 'g'),
      targetStatus: pfcTargetStatus,
      actualStatus,
    },
    fat: {
      key: 'fat',
      label: '脂質（F）',
      shortLabel: 'F',
      unit: 'g',
      targetValue: validTargetF,
      formattedTarget: formattedTargetF,
      actualValue: actualFat,
      formattedActual: formattedActualFat,
      diffValue: fatDiff,
      formattedDiff: formatNutritionDiff(fatDiff, 'g'),
      targetStatus: pfcTargetStatus,
      actualStatus,
    },
    carbs: {
      key: 'carbs',
      label: '炭水化物（C）',
      shortLabel: 'C',
      unit: 'g',
      targetValue: validTargetC,
      formattedTarget: formattedTargetC,
      actualValue: actualCarbs,
      formattedActual: formattedActualCarbs,
      diffValue: carbsDiff,
      formattedDiff: formatNutritionDiff(carbsDiff, 'g'),
      targetStatus: pfcTargetStatus,
      actualStatus,
    },
    pfcMode,
    targetPfcResult,
    inBodyComparison: inBodyComparison ?? null,
    breakdown: calculateDailyMealSubtotals(meals, targetDateStr),
  };
}

/**
 * 対象日の食事記録から朝・昼・夕・間食の各小計および1日合計を計算する決定論的集計関数
 *
 * @param meals 食事記録リスト
 * @param targetDateStr 対象日 (YYYY-MM-DD)
 */
export function calculateDailyMealSubtotals(
  meals: MealRecord[] | null | undefined,
  targetDateStr: string
): DailyMealNutritionBreakdown {
  const dayMeals = Array.isArray(meals)
    ? meals.filter((m) => m && m.mealDate === targetDateStr)
    : [];

  const types: Array<{ type: 'breakfast' | 'lunch' | 'dinner' | 'snack'; label: string }> = [
    { type: 'breakfast', label: '朝食' },
    { type: 'lunch', label: '昼食' },
    { type: 'dinner', label: '夕食' },
    { type: 'snack', label: '間食' },
  ];

  const subtotals = {} as DailyMealNutritionBreakdown['subtotals'];

  let totalCalories = 0;
  let totalProtein = 0;
  let totalFat = 0;
  let totalCarbs = 0;
  let totalCount = 0;
  let totalConfirmed = 0;
  let totalPending = 0;

  for (const { type, label } of types) {
    const typeMeals = dayMeals.filter((m) => m.mealType === type);
    const count = typeMeals.length;
    const confirmedMeals = typeMeals.filter(
      (m) => m.status === 'staff_confirmed' || m.status === 'staff_corrected'
    );
    const pendingMeals = typeMeals.filter((m) => m.status === 'ai_proposed');
    const confirmedCount = confirmedMeals.length;
    const pendingCount = pendingMeals.length;

    // 小計値: 確定済みレコードを安全に合算（負数・非数は0扱い、小数は四捨五入）
    let subCal = 0;
    let subP = 0;
    let subF = 0;
    let subC = 0;

    for (const m of confirmedMeals) {
      if (typeof m.calories === 'number' && isFinite(m.calories) && m.calories > 0) {
        subCal += m.calories;
      }
      if (typeof m.protein === 'number' && isFinite(m.protein) && m.protein > 0) {
        subP += m.protein;
      }
      if (typeof m.fat === 'number' && isFinite(m.fat) && m.fat > 0) {
        subF += m.fat;
      }
      if (typeof m.carbs === 'number' && isFinite(m.carbs) && m.carbs > 0) {
        subC += m.carbs;
      }
    }

    let status: MealTypeSubtotal['status'] = 'none';
    if (count > 0) {
      if (pendingCount === 0 && confirmedCount > 0) {
        status = 'confirmed';
      } else if (confirmedCount === 0 && pendingCount > 0) {
        status = 'pending';
      } else {
        status = 'mixed';
      }
    }

    subtotals[type] = {
      mealType: type,
      label,
      count,
      confirmedCount,
      pendingCount,
      calories: Math.round(subCal),
      protein: Math.round(subP * 10) / 10,
      fat: Math.round(subF * 10) / 10,
      carbs: Math.round(subC * 10) / 10,
      hasRecords: count > 0,
      status,
      mealNames: typeMeals.map((m) => m.mealName).filter(Boolean),
    };

    totalCalories += subCal;
    totalProtein += subP;
    totalFat += subF;
    totalCarbs += subC;
    totalCount += count;
    totalConfirmed += confirmedCount;
    totalPending += pendingCount;
  }

  let totalStatus: DailyMealNutritionBreakdown['total']['status'] = 'no_records';
  if (totalCount === 0) {
    totalStatus = 'no_records';
  } else if (totalPending === 0 && totalConfirmed > 0) {
    totalStatus = 'all_confirmed';
  } else if (totalConfirmed > 0 && totalPending > 0) {
    totalStatus = 'partially_confirmed';
  } else {
    totalStatus = 'pending_only';
  }

  return {
    targetDateStr,
    subtotals,
    total: {
      calories: Math.round(totalCalories),
      protein: Math.round(totalProtein * 10) / 10,
      fat: Math.round(totalFat * 10) / 10,
      carbs: Math.round(totalCarbs * 10) / 10,
      count: totalCount,
      confirmedCount: totalConfirmed,
      pendingCount: totalPending,
      status: totalStatus,
    },
  };
}

