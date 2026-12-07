import { InBodyRecord } from '../types';

export interface InBodyEvaluationResult {
  category: 'excellent' | 'warning_muscle' | 'positive_muscle_gain' | 'recomp' | 'attention_fat' | 'stable' | 'initial';
  badgeLabel: string;
  badgeColor: string; // Tailwind color classes
  headline: string;
  description: string;
  weightDelta?: number;
  muscleDelta?: number;
  fatMassDelta?: number;
  fatPctDelta?: number;
  bmrDelta?: number;
  previousDate?: string;
  latestDate: string;
  metricsSummary: {
    weightStatus: 'down' | 'up' | 'stable' | 'unknown';
    muscleStatus: 'down' | 'up' | 'stable' | 'unknown';
    fatStatus: 'down' | 'up' | 'stable' | 'unknown';
  };
}

/**
 * 複数のInBody指標（体重・体脂肪・骨格筋・基礎代謝）を複合評価
 * ※AIによる医学的診断・病名判断ではなく、時系列の客観的な体組成変化の可視化ロジック
 */
export function evaluateInBodyChange(records: InBodyRecord[]): InBodyEvaluationResult | null {
  if (!records || records.length === 0) return null;

  // 昇順にソートされた最新レコードと前回レコード
  const validRecords = records.filter((r) => r.weight != null && !isNaN(r.weight) && r.weight > 0);
  if (validRecords.length === 0) return null;

  const latest = validRecords[validRecords.length - 1];

  if (validRecords.length === 1) {
    return {
      category: 'initial',
      badgeLabel: '初回基準値',
      badgeColor: 'bg-blue-100 text-blue-800 border-blue-200',
      headline: 'プログラム開始時の基準測定データ',
      description:
        '4ヶ月プログラムの初回計測データです。今後の定期測定と比較して、骨格筋を落とさず体脂肪のみを減らせているかを追跡します。',
      latestDate: latest.measuredAt,
      metricsSummary: {
        weightStatus: 'stable',
        muscleStatus: 'stable',
        fatStatus: 'stable',
      },
    };
  }

  const prev = validRecords[validRecords.length - 2];

  // 欠損値（データ不足）を考慮し、存在する場合のみ差分計算
  const hasWeight = latest.weight != null && !isNaN(latest.weight) && prev.weight != null && !isNaN(prev.weight);
  const hasMuscle = latest.skeletalMuscleMass != null && !isNaN(latest.skeletalMuscleMass) && prev.skeletalMuscleMass != null && !isNaN(prev.skeletalMuscleMass);
  const hasFatMass = latest.bodyFatMass != null && !isNaN(latest.bodyFatMass) && prev.bodyFatMass != null && !isNaN(prev.bodyFatMass);
  const hasFatPct = latest.bodyFatPercentage != null && !isNaN(latest.bodyFatPercentage) && prev.bodyFatPercentage != null && !isNaN(prev.bodyFatPercentage);
  const hasBmr = latest.bmr != null && !isNaN(latest.bmr) && prev.bmr != null && !isNaN(prev.bmr);

  const weightDelta = hasWeight ? Math.round((latest.weight! - prev.weight!) * 10) / 10 : undefined;
  const muscleDelta = hasMuscle ? Math.round((latest.skeletalMuscleMass! - prev.skeletalMuscleMass!) * 10) / 10 : undefined;
  const fatMassDelta = hasFatMass ? Math.round((latest.bodyFatMass! - prev.bodyFatMass!) * 10) / 10 : undefined;
  const fatPctDelta = hasFatPct ? Math.round((latest.bodyFatPercentage! - prev.bodyFatPercentage!) * 10) / 10 : undefined;
  const bmrDelta = hasBmr ? Math.round((latest.bmr! - prev.bmr!) * 10) / 10 : undefined;

  // 判定フラグ (微小な変動誤差 ±0.1kg は維持とみなす)
  const isWeightDown = weightDelta !== undefined && weightDelta < -0.1;
  const isWeightUp = weightDelta !== undefined && weightDelta > 0.1;
  const isWeightStable = weightDelta !== undefined && Math.abs(weightDelta) <= 0.1;

  const isMuscleDown = muscleDelta !== undefined && muscleDelta < -0.15;
  const isMuscleUp = muscleDelta !== undefined && muscleDelta > 0.1;
  const isMuscleStable = muscleDelta !== undefined && Math.abs(muscleDelta) <= 0.15;

  const isFatDown = (fatMassDelta !== undefined && fatMassDelta < -0.1) || (fatPctDelta !== undefined && fatPctDelta < -0.1);
  const isFatUp = (fatMassDelta !== undefined && fatMassDelta > 0.1) || (fatPctDelta !== undefined && fatPctDelta > 0.1);

  const metricsSummary = {
    weightStatus: isWeightDown ? 'down' : isWeightUp ? 'up' : hasWeight ? 'stable' : 'unknown',
    muscleStatus: isMuscleDown ? 'down' : isMuscleUp ? 'up' : hasMuscle ? 'stable' : 'unknown',
    fatStatus: isFatDown ? 'down' : isFatUp ? 'up' : (hasFatMass || hasFatPct) ? 'stable' : 'unknown',
  } as const;

  // パターン 1: 体重↓ ＋ 体脂肪↓ ＋ 骨格筋維持または微増（最良の体質改善）
  if (isWeightDown && isFatDown && (isMuscleStable || isMuscleUp)) {
    return {
      category: 'excellent',
      badgeLabel: '良好な除脂肪',
      badgeColor: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      headline: '理想的な変化（筋肉維持・脂肪減少）',
      description:
        '骨格筋量と基礎代謝をしっかり維持しながら、体脂肪のみが減少しています。リバウンドしにくく健康的な、最も理想的なダイエット推移です。',
      weightDelta,
      muscleDelta,
      fatMassDelta,
      fatPctDelta,
      bmrDelta,
      previousDate: prev.measuredAt,
      latestDate: latest.measuredAt,
      metricsSummary,
    };
  }

  // パターン 2: 体重↓ ＋ 体脂肪↓ ＋ 骨格筋↓（筋肉減少のアラート）
  if (isWeightDown && isMuscleDown) {
    return {
      category: 'warning_muscle',
      badgeLabel: '筋肉量 要確認',
      badgeColor: 'bg-amber-100 text-amber-900 border-amber-300',
      headline: '筋肉量について確認が必要な状態',
      description:
        '体重は減少していますが、骨格筋量も同時に低下傾向にあります。タンパク質摂取量の確保（手のひら1杯分毎食）や基礎代謝の低下に注意が必要です。スタッフと食事・運動を見直しましょう。',
      weightDelta,
      muscleDelta,
      fatMassDelta,
      fatPctDelta,
      bmrDelta,
      previousDate: prev.measuredAt,
      latestDate: latest.measuredAt,
      metricsSummary,
    };
  }

  // パターン 3: 体重↑ ＋ 骨格筋↑（筋肉増による好循環。体重だけで悪化と判断しない）
  if (isWeightUp && isMuscleUp && !isFatUp) {
    return {
      category: 'positive_muscle_gain',
      badgeLabel: '代謝向上（筋量増加）',
      badgeColor: 'bg-indigo-100 text-indigo-900 border-indigo-300',
      headline: '骨格筋量アップによる好循環',
      description:
        '体重の数値は微増していますが、骨格筋量と基礎代謝が向上し、体脂肪は増えていません。体重のみで悪化と判断せず、代謝の土台が作られている良好な変化です。',
      weightDelta,
      muscleDelta,
      fatMassDelta,
      fatPctDelta,
      bmrDelta,
      previousDate: prev.measuredAt,
      latestDate: latest.measuredAt,
      metricsSummary,
    };
  }

  // パターン 4: 体重維持 ＋ 体脂肪↓ ＋ 骨格筋↑（リコンポジション・体型引き締め）
  if ((isWeightStable || isWeightDown) && isFatDown && isMuscleUp) {
    return {
      category: 'recomp',
      badgeLabel: '体型引き締め進行',
      badgeColor: 'bg-teal-100 text-teal-900 border-teal-300',
      headline: '体組成改善（脂肪減・筋量増）',
      description:
        '体脂肪が減少し、骨格筋量が増加しています。体重計の数字以上に、ウエストや姿勢・見た目の引き締まりが大きく進む理想的な体質変化です。',
      weightDelta,
      muscleDelta,
      fatMassDelta,
      fatPctDelta,
      bmrDelta,
      previousDate: prev.measuredAt,
      latestDate: latest.measuredAt,
      metricsSummary,
    };
  }

  // パターン 5: 体脂肪↑（食事や活動量のペース見直し）
  if (isFatUp && (isWeightUp || isWeightStable)) {
    return {
      category: 'attention_fat',
      badgeLabel: '生活習慣確認推奨',
      badgeColor: 'bg-rose-100 text-rose-900 border-rose-300',
      headline: '体脂肪量・水分バランスの確認推奨',
      description:
        '体脂肪量または体脂肪率が増加傾向にあります。外食での脂質や間食の頻度、就寝前の炭水化物量をスタッフと一緒に見直してみましょう。',
      weightDelta,
      muscleDelta,
      fatMassDelta,
      fatPctDelta,
      bmrDelta,
      previousDate: prev.measuredAt,
      latestDate: latest.measuredAt,
      metricsSummary,
    };
  }

  // その他安定推移
  return {
    category: 'stable',
    badgeLabel: '安定推移',
    badgeColor: 'bg-slate-100 text-slate-800 border-slate-200',
    headline: '全体として安定した体組成バランス',
    description:
      '大きなブレなく推移しています。継続的な水分摂取と整骨院のストレッチ・EMSケアを続け、次回の変化に繋げていきましょう。',
    weightDelta,
    muscleDelta,
    fatMassDelta,
    fatPctDelta,
    bmrDelta,
    previousDate: prev.measuredAt,
    latestDate: latest.measuredAt,
    metricsSummary,
  };
}
