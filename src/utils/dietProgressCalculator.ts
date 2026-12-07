import type { Patient } from '../types';
import type { WeeklyWeightComparisonResult } from './weightComparisonCalculator';
import type { WeightLossProjectionResult } from './weightLossProjectionCalculator';
import { parseDateToYMD, getCalendarDaysDiff } from './weightComparisonCalculator';

/**
 * 16週間ダイエット進捗サマリーの計算結果
 */
export interface SixteenWeekDietProgress {
  // ① 開始体重
  initialWeightKg: number | null;
  formattedInitialWeight: string; // 例: "70.0 kg" または "未設定"

  // ② 現在体重
  currentWeightKg: number | null;
  formattedCurrentWeight: string; // 例: "67.8 kg" または "未設定"

  // ③ 目標体重
  targetWeightKg: number | null;
  formattedTargetWeight: string; // 例: "65.0 kg" または "未設定"

  // ④ 実測減少量 (開始体重 − 現在体重: 減量できた量を「2.2 kg」のように正の値、体重増加時はマイナス実数を保持)
  actualWeightLossKg: number | null;
  formattedActualWeightLoss: string; // 例: "2.2 kg", "−1.0 kg", "0.0 kg", "—"

  // ⑤ 目標まで残り (現在体重 − 目標体重: 達成後はマイナス表示を維持)
  remainingToTargetKg: number | null;
  formattedRemainingToTarget: string; // 例: "2.8 kg", "-1.0 kg", "0.0 kg", "—"

  // ⑥ コース進捗
  courseProgressStatus: 'before_start' | 'in_progress' | 'completed' | 'unset';
  courseProgressText: string; // "コース開始前" | "○週目 / 16週" | "16週終了" | "未設定"
  currentWeekIndex: number | null; // 0 〜 16 または null

  // ⑦ 現在週の理論体重
  currentWeekTheoreticalKg: number | null;
  formattedCurrentWeekTheoretical: string; // 例: "67.7 kg" または "未計算"

  // ⑧ 現在の実測体重 (現在週のInBody)
  currentWeekActualKg: number | null;
  formattedCurrentWeekActual: string; // 例: "67.8 kg" または "未測定"

  // ⑨ 理論体重との差 (実測体重 − 理論体重)
  currentWeekDiffKg: number | null;
  formattedCurrentWeekDiff: string; // 例: "+0.1 kg", "-0.2 kg", "0.0 kg", "—"

  // ⑩ 16週終了時の理論体重
  projectedEndWeightKg: number | null;
  formattedProjectedEndWeight: string; // 例: "65.4 kg" または "未計算"
}

/**
 * 既存の計算結果（理論体重推移、InBody実測比較、16週到達体重など）を再利用し、
 * 患者の現在の16週間ダイエット進捗サマリーを純粋な数学的データとして生成する
 *
 * 【計算・判定ルール】
 * ① 開始体重: patient.profile.initialWeight (未設定時は "未設定")
 * ② 現在体重: currentWeight (未設定時は "未設定")
 * ③ 目標体重: targetWeight (未設定時は "未設定")
 * ④ 実測減少量: 開始体重 − 現在体重 (未設定時は "—")
 * ⑤ 目標まで残り: 現在体重 − 目標体重 (未設定時は "—", 目標以下でも丸めず実数を保持)
 * ⑥ コース進捗:
 *    - 開始前: "コース開始前"
 *    - コース中: "○週目 / 16週" (week 0 = day 0〜6, week 1 = day 7〜13...)
 *    - 終了後: "16週終了"
 * ⑦ 現在週の理論体重: 現在週の理論値 (未計算時は "未計算")
 * ⑧ 現在の実測体重: 現在週のInBody実測値 (未測定時は "未測定")
 * ⑨ 理論体重との差: 実測体重 − 理論体重 (未測定/未計算時は "—")
 * ⑩ 16週終了時の理論体重: calculateSixteenWeekProjectedWeight の値 (未計算時は "未計算")
 */
export function calculateSixteenWeekDietProgress(
  patient: Patient,
  currentWeight: number | null | undefined,
  targetWeight: number | null | undefined,
  weightComparison: WeeklyWeightComparisonResult | null | undefined,
  projectedWeight: WeightLossProjectionResult | null | undefined,
  todayDateStr: string
): SixteenWeekDietProgress {
  // ① 開始体重
  const initialWeight =
    patient.profile?.initialWeight != null &&
    typeof patient.profile.initialWeight === 'number' &&
    !isNaN(patient.profile.initialWeight) &&
    isFinite(patient.profile.initialWeight) &&
    patient.profile.initialWeight > 0
      ? patient.profile.initialWeight
      : null;

  const formattedInitialWeight =
    initialWeight != null ? `${initialWeight.toFixed(1)} kg` : '未設定';

  // ② 現在体重
  const validCurrentWeight =
    currentWeight != null &&
    typeof currentWeight === 'number' &&
    !isNaN(currentWeight) &&
    isFinite(currentWeight) &&
    currentWeight > 0
      ? currentWeight
      : null;

  const formattedCurrentWeight =
    validCurrentWeight != null ? `${validCurrentWeight.toFixed(1)} kg` : '未設定';

  // ③ 目標体重
  const validTargetWeight =
    targetWeight != null &&
    typeof targetWeight === 'number' &&
    !isNaN(targetWeight) &&
    isFinite(targetWeight) &&
    targetWeight > 0
      ? targetWeight
      : null;

  const formattedTargetWeight =
    validTargetWeight != null ? `${validTargetWeight.toFixed(1)} kg` : '未設定';

  // ④ 実測減少量 (開始体重 − 現在体重: 減量時は「2.2 kg」のように正の値、体重増加時はマイナス実数を保持)
  let actualWeightLossKg: number | null = null;
  let formattedActualWeightLoss = '—';

  if (initialWeight != null && validCurrentWeight != null) {
    const rawDiff = Math.round((initialWeight - validCurrentWeight) * 10) / 10;
    actualWeightLossKg = Object.is(rawDiff, -0) || rawDiff === 0 ? 0 : rawDiff;
    if (actualWeightLossKg > 0) {
      formattedActualWeightLoss = `${actualWeightLossKg.toFixed(1)} kg`;
    } else if (actualWeightLossKg === 0) {
      formattedActualWeightLoss = '0.0 kg';
    } else {
      formattedActualWeightLoss = `−${Math.abs(actualWeightLossKg).toFixed(1)} kg`;
    }
  }

  // ⑤ 目標まで残り (現在体重 − 目標体重: すでに目標以下の場合はマイナス値を保持)
  let remainingToTargetKg: number | null = null;
  let formattedRemainingToTarget = '—';

  if (validCurrentWeight != null && validTargetWeight != null) {
    remainingToTargetKg = Math.round((validCurrentWeight - validTargetWeight) * 10) / 10;
    if (remainingToTargetKg > 0) {
      formattedRemainingToTarget = `${remainingToTargetKg.toFixed(1)} kg`;
    } else if (remainingToTargetKg === 0) {
      formattedRemainingToTarget = '0.0 kg';
    } else {
      formattedRemainingToTarget = `${remainingToTargetKg.toFixed(1)} kg`; // 負号を維持
    }
  }

  // ⑥ コース進捗の算出 (既存の週区切り day 0〜6 = week 0, day 7〜13 = week 1... と一致)
  let courseProgressStatus: 'before_start' | 'in_progress' | 'completed' | 'unset' = 'unset';
  let courseProgressText = '未設定';
  let currentWeekIndex: number | null = null;

  const parsedStart = parseDateToYMD(patient.programStartDate);
  if (!parsedStart) {
    courseProgressStatus = 'unset';
    courseProgressText = '未設定';
  } else {
    const diffDays = getCalendarDaysDiff(parsedStart.ymd, todayDateStr);
    if (diffDays === null) {
      courseProgressStatus = 'unset';
      courseProgressText = '未設定';
    } else if (diffDays < 0) {
      courseProgressStatus = 'before_start';
      courseProgressText = 'コース開始前';
      currentWeekIndex = null;
    } else {
      // コース終了日の判定
      const endDiff = patient.programEndDate
        ? getCalendarDaysDiff(parsedStart.ymd, patient.programEndDate)
        : null;

      const isCompleted =
        (endDiff != null && diffDays > endDiff) ||
        (endDiff == null && diffDays > 118);

      if (isCompleted) {
        courseProgressStatus = 'completed';
        courseProgressText = '16週終了';
        currentWeekIndex = 16;
      } else {
        const rawWeek = Math.floor(diffDays / 7);
        currentWeekIndex = Math.min(16, Math.max(0, rawWeek));
        courseProgressStatus = 'in_progress';
        courseProgressText = `${currentWeekIndex}週目 / 16週`;
      }
    }
  }

  // ⑦ 現在週の理論体重、⑧ 現在の実測体重、⑨ 理論との差
  let currentWeekTheoreticalKg: number | null = null;
  let formattedCurrentWeekTheoretical = '未計算';

  let currentWeekActualKg: number | null = null;
  let formattedCurrentWeekActual = '未測定';

  let currentWeekDiffKg: number | null = null;
  let formattedCurrentWeekDiff = '—';

  if (
    currentWeekIndex != null &&
    weightComparison &&
    weightComparison.status === 'calculable' &&
    weightComparison.points.length > 0
  ) {
    const weekPoint = weightComparison.points.find((p) => p.week === currentWeekIndex);
    if (weekPoint) {
      currentWeekTheoreticalKg = weekPoint.theoreticalWeightKg;
      formattedCurrentWeekTheoretical = `${weekPoint.theoreticalWeightKg.toFixed(1)} kg`;

      if (weekPoint.actualWeightKg != null) {
        currentWeekActualKg = weekPoint.actualWeightKg;
        formattedCurrentWeekActual = `${weekPoint.actualWeightKg.toFixed(1)} kg`;

        // 理論との差 ＝ 実測体重 − 理論体重
        currentWeekDiffKg = Math.round((weekPoint.actualWeightKg - weekPoint.theoreticalWeightKg) * 10) / 10;
        if (currentWeekDiffKg > 0) {
          formattedCurrentWeekDiff = `+${currentWeekDiffKg.toFixed(1)} kg`;
        } else if (currentWeekDiffKg === 0) {
          formattedCurrentWeekDiff = '0.0 kg';
        } else {
          formattedCurrentWeekDiff = `${currentWeekDiffKg.toFixed(1)} kg`; // 負号を維持
        }
      }
    }
  }

  // ⑩ 16週終了時の理論体重
  let projectedEndWeightKg: number | null = null;
  let formattedProjectedEndWeight = '未計算';

  if (
    projectedWeight &&
    (projectedWeight.status === 'calculable' || projectedWeight.status === 'at_target') &&
    projectedWeight.projectedWeight != null
  ) {
    projectedEndWeightKg = projectedWeight.projectedWeight;
    formattedProjectedEndWeight = `${projectedWeight.projectedWeight.toFixed(1)} kg`;
  }

  return {
    initialWeightKg: initialWeight,
    formattedInitialWeight,
    currentWeightKg: validCurrentWeight,
    formattedCurrentWeight,
    targetWeightKg: validTargetWeight,
    formattedTargetWeight,
    actualWeightLossKg,
    formattedActualWeightLoss,
    remainingToTargetKg,
    formattedRemainingToTarget,
    courseProgressStatus,
    courseProgressText,
    currentWeekIndex,
    currentWeekTheoreticalKg,
    formattedCurrentWeekTheoretical,
    currentWeekActualKg,
    formattedCurrentWeekActual,
    currentWeekDiffKg,
    formattedCurrentWeekDiff,
    projectedEndWeightKg,
    formattedProjectedEndWeight,
  };
}
