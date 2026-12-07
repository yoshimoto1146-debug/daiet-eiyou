/**
 * 基礎代謝（BMR: Basal Metabolic Rate）計算ユーティリティ
 *
 * 計算式: Harris-Benedict式（改訂版）
 * 男性: BMR = 88.362 + (13.397 × 体重kg) + (4.799 × 身長cm) − (5.677 × 年齢)
 * 女性: BMR = 447.593 + (9.247 × 体重kg) + (3.098 × 身長cm) − (4.330 × 年齢)
 *
 * 制約事項:
 * - 身長、体重、年齢、性別のいずれかが未設定・不足している場合は計算しない（nullを返す）
 * - 0以下や不正な数値（NaN, 無限大など）は計算しない
 * - 勝手なダミー値による補完は行わない
 */

import type { InBodyRecord } from '../types';

export interface BmrCalculationParams {
  height?: number | null; // 身長 (cm)
  weight?: number | null; // 体重 (kg)
  gender?: 'male' | 'female' | 'other' | string | null; // 性別
  birthDate?: string | null; // 生年月日 (YYYY-MM-DD)
  age?: number | null; // 年齢（明示指定の場合）
}

/**
 * 生年月日から満年齢を計算（0以下や無効日付、プレースホルダーはnull）
 */
export function calculateAgeFromBirthDate(birthDateStr?: string | null): number | null {
  if (!birthDateStr || birthDateStr === '1900-01-01' || birthDateStr.trim() === '') {
    return null;
  }

  const birth = new Date(birthDateStr);
  if (isNaN(birth.getTime())) {
    return null;
  }

  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }

  // 0歳以下または130歳超の異常値は計算対象外（未計算）
  return age > 0 && age <= 130 ? age : null;
}

/**
 * Harris-Benedict式（改訂版）による基礎代謝量（kcal/日）の計算
 * 入力値が完全かつ正当な数値である場合のみ数値を返し、それ以外は null を返す
 */
export function calculateBmr(params: BmrCalculationParams): number | null {
  const { height, weight, gender, birthDate, age: explicitAge } = params;

  // 1. 性別の検証（male または female のみ。otherや未指定は改訂版計算式の対象外としてnull）
  if (!gender || (gender !== 'male' && gender !== 'female')) {
    return null;
  }

  // 2. 身長の検証（正の数値かつ0以下は不可）
  if (typeof height !== 'number' || isNaN(height) || height <= 0) {
    return null;
  }

  // 3. 体重の検証（正の数値かつ0以下は不可）
  if (typeof weight !== 'number' || isNaN(weight) || weight <= 0) {
    return null;
  }

  // 4. 年齢の検証（明示的指定または生年月日から算出、正の整数のみ）
  const resolvedAge =
    typeof explicitAge === 'number' && !isNaN(explicitAge) && explicitAge > 0
      ? explicitAge
      : calculateAgeFromBirthDate(birthDate);

  if (resolvedAge === null || resolvedAge <= 0) {
    return null;
  }

  // 5. Harris-Benedict式（改訂版）の計算
  let rawBmr: number;
  if (gender === 'male') {
    rawBmr = 88.362 + (13.397 * weight) + (4.799 * height) - (5.677 * resolvedAge);
  } else {
    rawBmr = 447.593 + (9.247 * weight) + (3.098 * height) - (4.330 * resolvedAge);
  }

  // 0以下または異常値は計算不可（null）
  if (!isFinite(rawBmr) || rawBmr <= 0) {
    return null;
  }

  // 表示ルールに合わせて四捨五入（整数kcal）
  return Math.round(rawBmr);
}

/**
 * 基礎代謝の表示用フォーマット
 * 計算可能な場合: 「○○ kcal/日」
 * 計算不可の場合: 「未計算」
 */
export function formatBmr(params: BmrCalculationParams): string {
  const bmr = calculateBmr(params);
  if (bmr === null) {
    return '未計算';
  }
  return `${bmr.toLocaleString()} kcal/日`;
}

/**
 * InBody実測基礎代謝量と推定基礎代謝量の比較結果
 */
export interface InBodyBmrComparisonResult {
  hasInBodyBmr: boolean;
  inBodyBmr: number | null; // InBody実測基礎代謝量 (kcal/日)
  inBodyMeasuredAt: string | null; // 測定日時
  estimatedBmr: number | null; // Harris-Benedict推定基礎代謝量 (kcal/日)
  diffBmr: number | null; // 実測 − 推定 (kcal)
  diffPercentage: number | null; // 差の割合 (%) (diff / estimated * 100)
  hasSignificantDifference: boolean; // 有意な差（±100kcal以上、または±8%以上）があるか
  statusBadge: {
    label: string;
    color: string;
    description: string;
  };
  noticeMessage: string | null; // スタッフ助言メッセージ（目標は自動変更せず、確認を促す）
}

/**
 * InBody最新実測基礎代謝量とHarris-Benedict推定値の比較関数
 *
 * 【設計原則】
 * 1. 既存のInBody記録から最新の正当なbmrを安全に取得。
 * 2. 実測値がない・不正値の場合は既存の計算（Harris-Benedict）を壊さない。
 * 3. InBody実測値だけで目標摂取カロリーを自動変更しない。
 * 4. 実測値と推定値に大きな差がある場合（±100kcal以上または±8%以上）、スタッフが気付けるよう通知情報を生成。
 */
export function compareInBodyWithEstimatedBmr(
  inBodyRecords: InBodyRecord[] | null | undefined,
  estimatedBmr: number | null | undefined
): InBodyBmrComparisonResult {
  // 1. 最新の有効なInBody記録から基礎代謝量を取得
  const validRecords = Array.isArray(inBodyRecords)
    ? [...inBodyRecords]
        .filter(
          (r) =>
            r &&
            r.bmr != null &&
            typeof r.bmr === 'number' &&
            !isNaN(r.bmr) &&
            isFinite(r.bmr) &&
            r.bmr > 0
        )
        .sort((a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime())
    : [];

  const latest = validRecords[0];
  const inBodyBmr = latest ? Math.round(latest.bmr!) : null;
  const inBodyMeasuredAt = latest ? latest.measuredAt : null;

  if (inBodyBmr === null || estimatedBmr === null || estimatedBmr === undefined || estimatedBmr <= 0) {
    return {
      hasInBodyBmr: inBodyBmr !== null,
      inBodyBmr,
      inBodyMeasuredAt,
      estimatedBmr: estimatedBmr ?? null,
      diffBmr: null,
      diffPercentage: null,
      hasSignificantDifference: false,
      statusBadge: {
        label: inBodyBmr !== null ? '推定値未計算' : 'InBody実測なし',
        color: 'bg-slate-100 text-slate-600 border-slate-200',
        description:
          inBodyBmr !== null
            ? '基本身体データが不足しているため推定BMRが未計算です'
            : 'InBody測定での基礎代謝量データがありません（推定式のみ使用）',
      },
      noticeMessage: null,
    };
  }

  // 実測 − 推定
  const diffBmr = inBodyBmr - estimatedBmr;
  const diffPercentage = Math.round((diffBmr / estimatedBmr) * 1000) / 10;
  const absDiff = Math.abs(diffBmr);

  // 差が100kcal以上、または8%以上の乖離を「有意な差」と判定
  const hasSignificantDifference = absDiff >= 100 || Math.abs(diffPercentage) >= 8.0;

  let badgeLabel = '実測と推定が近似';
  let badgeColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  let badgeDesc = `InBody実測値（${inBodyBmr.toLocaleString()} kcal）とHarris-Benedict推定値（${estimatedBmr.toLocaleString()} kcal）の差は ${diffBmr >= 0 ? '+' : ''}${diffBmr} kcal（${diffPercentage >= 0 ? '+' : ''}${diffPercentage}%）です。`;
  let noticeMessage: string | null = null;

  if (hasSignificantDifference) {
    if (diffBmr > 0) {
      badgeLabel = `実測が推定より高め（+${diffBmr} kcal）`;
      badgeColor = 'bg-blue-50 text-blue-700 border-blue-200';
      badgeDesc = `骨格筋量が多い等の理由により、InBody実測BMRが計算推定式より高めです。`;
      noticeMessage = `【確認推奨】InBody実測基礎代謝量（${inBodyBmr.toLocaleString()} kcal）がHarris-Benedict推定値（${estimatedBmr.toLocaleString()} kcal）より ${diffBmr} kcal 高くなっています。必要に応じてスタッフ個別目標の確認・設定をご検討ください。（※目標値は自動変更されません）`;
    } else {
      badgeLabel = `実測が推定より低め（${diffBmr} kcal）`;
      badgeColor = 'bg-amber-50 text-amber-800 border-amber-300';
      badgeDesc = `体脂肪率高め・筋肉量少なめ等の理由により、InBody実測BMRが計算推定式より低めです。`;
      noticeMessage = `【確認推奨】InBody実測基礎代謝量（${inBodyBmr.toLocaleString()} kcal）がHarris-Benedict推定値（${estimatedBmr.toLocaleString()} kcal）より ${Math.abs(diffBmr)} kcal 低くなっています。過度な減量制限にならないよう、スタッフ個別目標の確認・設定をご検討ください。（※目標値は自動変更されません）`;
    }
  }

  return {
    hasInBodyBmr: true,
    inBodyBmr,
    inBodyMeasuredAt,
    estimatedBmr,
    diffBmr,
    diffPercentage,
    hasSignificantDifference,
    statusBadge: {
      label: badgeLabel,
      color: badgeColor,
      description: badgeDesc,
    },
    noticeMessage,
  };
}

// 1日の消費カロリー（TDEE）関連の再エクスポート
export {
  calculateTdee,
  formatTdee,
  getActivityMultiplier,
  getActivityLevelLabel,
} from './tdeeCalculator';

// 目標摂取カロリー関連の再エクスポート
export {
  calculateTargetCalories,
  formatTargetCalories,
  getCalorieTargetDetails,
} from './calorieTargetCalculator';

// カロリー収支関連の再エクスポート
export {
  calculateCalorieBalance,
  calculateDailyCalorieBalance,
} from './calorieBalanceCalculator';
export type {
  CalorieBalanceResult,
  CalorieBalanceType,
} from './calorieBalanceCalculator';

// PFCバランス関連の再エクスポート
export {
  calculatePfcFromGrams,
  calculateDailyPfcBalance,
  calculateTargetPfc,
} from './pfcCalculator';
export type {
  PfcMacroItem,
  PfcBalanceResult,
  TargetPfcResult,
} from './pfcCalculator';

// 理論上の減量ペース関連の再エクスポート
export {
  calculateWeightLossPace,
  FAT_CALORIES_PER_KG,
} from './weightLossPaceCalculator';
export type {
  WeightLossPaceResult,
} from './weightLossPaceCalculator';

// 目標体重までの理論期間、コース比較、および16週必要減量ペース関連の再エクスポート
export {
  calculateWeightLossDuration,
  compareWeightLossDurationWithCourse,
  calculateRequiredWeeklyWeightLoss,
  DIET_COURSE_WEEKS,
} from './weightLossDurationCalculator';
export type {
  WeightLossDurationResult,
  WeightLossDurationStatus,
  CourseComparisonResult,
  CourseComparisonType,
  RequiredWeeklyWeightLossResult,
  RequiredWeightLossStatus,
} from './weightLossDurationCalculator';

// 16週間後理論到達体重シミュレーション関連の再エクスポート
export {
  calculateSixteenWeekProjectedWeight,
} from './weightLossProjectionCalculator';
export type {
  WeightLossProjectionResult,
  WeightLossProjectionStatus,
} from './weightLossProjectionCalculator';

// 16週間の週別理論体重推移シミュレーション関連の再エクスポート
export {
  calculateWeeklyWeightProjection,
} from './weeklyWeightProjectionCalculator';
export type {
  WeeklyWeightProjectionPoint,
  WeeklyWeightProjectionResult,
  WeeklyWeightProjectionStatus,
} from './weeklyWeightProjectionCalculator';

// 理論体重とInBody実測体重の週別比較関連の再エクスポート
export {
  calculateWeeklyWeightComparison,
} from './weightComparisonCalculator';
export type {
  WeeklyWeightComparisonPoint,
  WeeklyWeightComparisonResult,
  WeeklyWeightComparisonStatus,
} from './weightComparisonCalculator';

// 16週間ダイエット進捗サマリー関連の再エクスポート
export {
  calculateSixteenWeekDietProgress,
} from './dietProgressCalculator';
export type {
  SixteenWeekDietProgress,
} from './dietProgressCalculator';

// 1日の目標と食事実績の比較関連の再エクスポート
export {
  calculateDailyNutritionComparison,
  formatNutritionDiff,
} from './dailyNutritionComparisonCalculator';
export type {
  DailyNutritionComparisonResult,
  NutritionComparisonItem,
} from './dailyNutritionComparisonCalculator';
