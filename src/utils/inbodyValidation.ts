import { InBodySheetAnalysisResult } from '../types';

export interface FieldValidationWarning {
  field: keyof InBodySheetAnalysisResult;
  label: string;
  value: number | string | null | undefined;
  type: 'danger' | 'warning' | 'info';
  message: string;
}

export interface InBodyValidationResult {
  isValid: boolean;
  warnings: FieldValidationWarning[];
  sanitizedData: InBodySheetAnalysisResult;
  hasCriticalErrors: boolean;
  consistencyNotes: string[];
}

/**
 * 生理学的妥当範囲の定義
 */
export const INBODY_PHYSIOLOGICAL_RANGES = {
  weight: { min: 20, max: 250, label: '体重', unit: 'kg' },
  skeletalMuscleMass: { min: 5, max: 80, label: '骨格筋量', unit: 'kg' },
  bodyFatMass: { min: 1, max: 120, label: '体脂肪量', unit: 'kg' },
  bodyFatPercentage: { min: 3, max: 70, label: '体脂肪率', unit: '%' },
  bmr: { min: 500, max: 3500, label: '基礎代謝量', unit: 'kcal' },
  totalBodyWater: { min: 10, max: 100, label: '体水分量', unit: 'kg' },
  visceralFatLevel: { min: 1, max: 20, label: '内臓脂肪レベル', unit: '' },
  inBodyScore: { min: 0, max: 100, label: 'InBody点数', unit: '点' },
} as const;

/**
 * 日時文字列の安全な検証とフォーマット正規化
 * YYYY-MM-DD または YYYY-MM-DD HH:mm 形式をサポート
 */
export function validateAndFormatMeasuredAt(rawDate: string | null | undefined): {
  formattedDate: string | null;
  warning?: FieldValidationWarning;
} {
  if (!rawDate || typeof rawDate !== 'string' || !rawDate.trim()) {
    return { formattedDate: null };
  }

  const trimmed = rawDate.trim();

  // YYYY-MM-DD HH:mm または YYYY/MM/DD HH:mm または YYYY-MM-DD
  const regexIsoLike = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/;
  const match = trimmed.match(regexIsoLike);

  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    const day = parseInt(match[3], 10);
    const hour = match[4] ? parseInt(match[4], 10) : null;
    const minute = match[5] ? parseInt(match[5], 10) : null;

    const currentYear = new Date().getFullYear();
    if (year < 2000 || year > currentYear + 1 || month < 1 || month > 12 || day < 1 || day > 31) {
      return {
        formattedDate: trimmed,
        warning: {
          field: 'measuredAt',
          label: '測定日時',
          value: trimmed,
          type: 'warning',
          message: `測定日時の数値が不自然です (${trimmed})。原本の測定日を確認してください。`,
        },
      };
    }

    const pad = (n: number) => String(n).padStart(2, '0');
    let normalized = `${year}-${pad(month)}-${pad(day)}`;
    if (hour !== null && minute !== null && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      normalized += ` ${pad(hour)}:${pad(minute)}`;
    }

    return { formattedDate: normalized };
  }

  // 日付オブジェクトパース試行
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    const normalized = `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
    return { formattedDate: normalized };
  }

  return {
    formattedDate: trimmed,
    warning: {
      field: 'measuredAt',
      label: '測定日時',
      value: trimmed,
      type: 'warning',
      message: `測定日時の形式を認識できませんでした (${trimmed})。手動で確認・修正してください。`,
    },
  };
}

/**
 * AI抽出データの包括的バリデーション
 * - 生理学的妥当範囲（外れ値検出）
 * - 相互整合性（体重 ≒ 骨格筋量 + 体脂肪量 + その他、体脂肪量 ≒ 体重 × 体脂肪率）
 * - 日時フォーマット検証
 */
export function validateInBodyExtractedData(
  data: InBodySheetAnalysisResult
): InBodyValidationResult {
  const warnings: FieldValidationWarning[] = [];
  const consistencyNotes: string[] = [];
  let hasCriticalErrors = false;

  const sanitized: InBodySheetAnalysisResult = { ...data };

  // 1. 各項目の生理学的範囲チェック
  (Object.keys(INBODY_PHYSIOLOGICAL_RANGES) as Array<keyof typeof INBODY_PHYSIOLOGICAL_RANGES>).forEach(
    (field) => {
      const val = data[field];
      if (typeof val === 'number' && !isNaN(val)) {
        const config = INBODY_PHYSIOLOGICAL_RANGES[field];
        if (val < config.min || val > config.max) {
          warnings.push({
            field,
            label: config.label,
            value: val,
            type: 'warning',
            message: `${config.label}の値 (${val}${config.unit}) は通常の想定範囲 (${config.min}〜${config.max}${config.unit}) から外れています。用紙原本を確認してください。`,
          });
        }
      }
    }
  );

  // 2. 日時チェック
  const dateCheck = validateAndFormatMeasuredAt(data.measuredAt);
  if (dateCheck.warning) {
    warnings.push(dateCheck.warning);
  }
  if (dateCheck.formattedDate) {
    sanitized.measuredAt = dateCheck.formattedDate;
  }

  // 3. 相互整合性チェック: 体脂肪率と体脂肪量・体重の整合性
  // 理想式: 体脂肪量 ≒ 体重 * (体脂肪率 / 100)
  if (
    typeof sanitized.weight === 'number' &&
    typeof sanitized.bodyFatPercentage === 'number' &&
    typeof sanitized.bodyFatMass === 'number'
  ) {
    const calculatedFatMass = Math.round((sanitized.weight * (sanitized.bodyFatPercentage / 100)) * 10) / 10;
    const diff = Math.abs(calculatedFatMass - sanitized.bodyFatMass);

    // 許容誤差: 2.0kg以上乖離している場合はOCR誤読の可能性が高い
    if (diff > 2.0) {
      warnings.push({
        field: 'bodyFatMass',
        label: '体脂肪量・体脂肪率の整合性',
        value: `${sanitized.bodyFatMass}kg (計算値: 約${calculatedFatMass}kg)`,
        type: 'warning',
        message: `体脂肪量 (${sanitized.bodyFatMass}kg) と体脂肪率 (${sanitized.bodyFatPercentage}%) × 体重 (${sanitized.weight}kg) の計算値 (約${calculatedFatMass}kg) に乖離 (${diff.toFixed(1)}kg) があります。原本の数値を再確認してください。`,
      });
      consistencyNotes.push(`体脂肪量の乖離: 抽出値${sanitized.bodyFatMass}kg vs 計算値${calculatedFatMass}kg`);
    }
  }

  // 4. 相互整合性チェック: 体重と骨格筋量・体脂肪量の関係
  // （骨格筋量 + 体脂肪量）は絶対に総体重を超えないはず
  if (
    typeof sanitized.weight === 'number' &&
    typeof sanitized.skeletalMuscleMass === 'number' &&
    typeof sanitized.bodyFatMass === 'number'
  ) {
    const sum = sanitized.skeletalMuscleMass + sanitized.bodyFatMass;
    if (sum > sanitized.weight + 0.5) {
      warnings.push({
        field: 'weight',
        label: '体重と筋肉・脂肪の合計',
        value: `合計 ${sum.toFixed(1)}kg > 体重 ${sanitized.weight}kg`,
        type: 'danger',
        message: `骨格筋量 (${sanitized.skeletalMuscleMass}kg) + 体脂肪量 (${sanitized.bodyFatMass}kg) の合計 (${sum.toFixed(1)}kg) が体重 (${sanitized.weight}kg) を超えています。数値が誤って読み取られた可能性があります。`,
      });
      hasCriticalErrors = true;
      consistencyNotes.push(`筋肉+脂肪の合計 (${sum.toFixed(1)}kg) が体重 (${sanitized.weight}kg) を超過`);
    }
  }

  // 5. 相互整合性チェック: 体水分量と体重の関係
  // 体水分量は通常、体重の45%〜75%程度
  if (typeof sanitized.weight === 'number' && typeof sanitized.totalBodyWater === 'number') {
    if (sanitized.totalBodyWater > sanitized.weight) {
      warnings.push({
        field: 'totalBodyWater',
        label: '体水分量',
        value: `${sanitized.totalBodyWater}kg`,
        type: 'danger',
        message: `体水分量 (${sanitized.totalBodyWater}kg) が総体重 (${sanitized.weight}kg) を超えています。誤読の可能性が高いため確認してください。`,
      });
      hasCriticalErrors = true;
    }
  }

  return {
    isValid: warnings.length === 0,
    warnings,
    sanitizedData: sanitized,
    hasCriticalErrors,
    consistencyNotes,
  };
}
