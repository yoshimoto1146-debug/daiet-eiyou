/**
 * 1日の消費カロリー（TDEE: Total Daily Energy Expenditure）計算ユーティリティ
 *
 * 計算式: TDEE = BMR（基礎代謝量） × 活動係数
 *
 * 活動係数（国際基準 / 厚労省・Harris-Benedict改訂基準準拠）:
 * - ほぼ運動なし: 1.2
 * - 軽い運動: 1.375
 * - 中程度の運動: 1.55
 * - 激しい運動: 1.725
 * - 非常に激しい運動: 1.9
 *
 * 制約事項:
 * - BMRが計算できない（null, undefined, 0以下, NaN, Infinity等）場合はTDEEも「未計算」（null）
 * - 活動量が未設定（undefined, null, 空文字, 不明な値）の場合も「未計算」（null）
 * - ダミーの活動量を自動設定しない
 * - 勝手に1.2などの初期値を適用しない
 * - 0以下、NaN、Infinityなどの不正値は計算しない
 * - 結果は整数kcal/日（四捨五入）として計算・表示
 */

export interface ActivityLevelInfo {
  multiplier: number;
  label: string;
  description: string;
}

export const ACTIVITY_LEVEL_MAP: Record<string, ActivityLevelInfo> = {
  // 1. ほぼ運動なし (1.2)
  sedentary: {
    multiplier: 1.2,
    label: 'ほぼ運動なし',
    description: '生活の大部分が座位、運動習慣なし',
  },
  none: {
    multiplier: 1.2,
    label: 'ほぼ運動なし',
    description: '生活の大部分が座位、運動習慣なし',
  },
  'ほぼ運動なし': {
    multiplier: 1.2,
    label: 'ほぼ運動なし',
    description: '生活の大部分が座位、運動習慣なし',
  },

  // 2. 軽い運動 (1.375)
  light: {
    multiplier: 1.375,
    label: '軽い運動',
    description: '通勤・家事・軽い運動（週1〜3日程度）',
  },
  '軽い運動': {
    multiplier: 1.375,
    label: '軽い運動',
    description: '通勤・家事・軽い運動（週1〜3日程度）',
  },

  // 3. 中程度の運動 (1.55)
  moderate: {
    multiplier: 1.55,
    label: '中程度の運動',
    description: '立ち仕事・適度な運動（週3〜5日程度）',
  },
  '中程度の運動': {
    multiplier: 1.55,
    label: '中程度の運動',
    description: '立ち仕事・適度な運動（週3〜5日程度）',
  },

  // 4. 激しい運動 (1.725)
  high: {
    multiplier: 1.725,
    label: '激しい運動',
    description: '肉体労働・ハードなトレーニング（週6〜7日）',
  },
  heavy: {
    multiplier: 1.725,
    label: '激しい運動',
    description: '肉体労働・ハードなトレーニング（週6〜7日）',
  },
  '激しい運動': {
    multiplier: 1.725,
    label: '激しい運動',
    description: '肉体労働・ハードなトレーニング（週6〜7日）',
  },

  // 5. 非常に激しい運動 (1.9)
  very_high: {
    multiplier: 1.9,
    label: '非常に激しい運動',
    description: 'アスリート・激しい肉体労働（1日2回など）',
  },
  extreme: {
    multiplier: 1.9,
    label: '非常に激しい運動',
    description: 'アスリート・激しい肉体労働（1日2回など）',
  },
  '非常に激しい運動': {
    multiplier: 1.9,
    label: '非常に激しい運動',
    description: 'アスリート・激しい肉体労働（1日2回など）',
  },
};

/**
 * 活動量文字列から活動係数を取得
 * 未設定（null, undefined, 空文字）や不正な値の場合は null を返す（勝手なデフォルト適用はしない）
 */
export function getActivityMultiplier(activityLevel?: string | null): number | null {
  if (!activityLevel || typeof activityLevel !== 'string') {
    return null;
  }
  const trimmed = activityLevel.trim();
  if (trimmed === '') {
    return null;
  }
  const directMatch = ACTIVITY_LEVEL_MAP[trimmed];
  if (directMatch) {
    return directMatch.multiplier;
  }
  const lowerMatch = ACTIVITY_LEVEL_MAP[trimmed.toLowerCase()];
  if (lowerMatch) {
    return lowerMatch.multiplier;
  }
  return null;
}

/**
 * 活動量の日本語ラベル（補助表示用）を取得
 */
export function getActivityLevelLabel(activityLevel?: string | null): string | null {
  if (!activityLevel || typeof activityLevel !== 'string') {
    return null;
  }
  const trimmed = activityLevel.trim();
  if (trimmed === '') {
    return null;
  }
  const match = ACTIVITY_LEVEL_MAP[trimmed] || ACTIVITY_LEVEL_MAP[trimmed.toLowerCase()];
  if (match) {
    return `${match.label} (×${match.multiplier})`;
  }
  return null;
}

/**
 * 1日の消費カロリー（TDEE: kcal/日）の計算
 *
 * 入力値が正当であり、かつ活動係数が取得可能な場合のみ整数値を返す。
 * それ以外（BMR未計算、活動量未設定、0以下、NaN、Infinity等）は null を返す。
 */
export function calculateTdee(
  bmr: number | null | undefined,
  activityLevel?: string | null
): number | null {
  // 1. BMRの正当性検証（null, undefined, 0以下, NaN, Infinity は不可）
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

  // 2. 活動係数の検証（未設定、不正値は未計算としてnull）
  const multiplier = getActivityMultiplier(activityLevel);
  if (
    multiplier === null ||
    typeof multiplier !== 'number' ||
    isNaN(multiplier) ||
    !isFinite(multiplier) ||
    multiplier <= 0
  ) {
    return null;
  }

  // 3. TDEE = BMR × 活動係数
  const rawTdee = bmr * multiplier;

  // 4. 計算結果の正当性検証
  if (isNaN(rawTdee) || !isFinite(rawTdee) || rawTdee <= 0) {
    return null;
  }

  // 5. 整数kcal/日として四捨五入
  return Math.round(rawTdee);
}

/**
 * 1日の消費カロリーの表示フォーマット
 * 計算可能な場合: 「○○ kcal/日」
 * 計算不可の場合: 「未計算」
 */
export function formatTdee(
  bmr: number | null | undefined,
  activityLevel?: string | null
): string {
  const tdee = calculateTdee(bmr, activityLevel);
  if (tdee === null) {
    return '未計算';
  }
  return `${tdee.toLocaleString()} kcal/日`;
}
