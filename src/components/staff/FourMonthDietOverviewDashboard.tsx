import React, { useMemo } from 'react';
import type { Patient, InBodyRecord, MealRecord } from '../../types';
import type { SixteenWeekDietProgress } from '../../utils/dietProgressCalculator';
import type { WeeklyWeightComparisonResult } from '../../utils/weightComparisonCalculator';
import {
  calculateWeeklyMealAnalysis,
} from '../../utils/weeklyNutritionCalculator';
import {
  parseDateToYMD,
  getCalendarDaysDiff,
} from '../../utils/weightComparisonCalculator';
import { formatNutritionDiff } from '../../utils/dailyNutritionComparisonCalculator';
import { WeeklyWeightComparisonChart } from './WeeklyWeightComparisonChart';
import {
  Target,
  Scale,
  Calendar,
  Utensils,
  Activity,
  ArrowRight,
  TrendingDown,
  Layers,
  FileSpreadsheet,
  Info,
  Printer,
} from 'lucide-react';

interface FourMonthDietOverviewDashboardProps {
  patient: Patient;
  inBodyRecords: InBodyRecord[];
  meals: MealRecord[];
  calculatedTargetCalories: number | null | undefined;
  todayDietProgress: SixteenWeekDietProgress;
  todayWeightComparison: WeeklyWeightComparisonResult;
  effectiveTargetWeight: number | null | undefined;
  effectiveWeight: number | null | undefined;
  todayDateStr: string;
  onNavigateTab: (
    tab: 'daily_guidance' | 'weekly_analysis' | 'inbody' | 'meals' | 'goals'
  ) => void;
  onOpenPlanSheet?: () => void;
}

export const FourMonthDietOverviewDashboard: React.FC<
  FourMonthDietOverviewDashboardProps
> = ({
  patient,
  inBodyRecords,
  meals,
  calculatedTargetCalories,
  todayDietProgress,
  todayWeightComparison,
  effectiveTargetWeight,
  effectiveWeight,
  todayDateStr,
  onNavigateTab,
  onOpenPlanSheet,
}) => {
  // ① コース進捗情報の整理
  const formattedStartDate = useMemo(() => {
    const p = parseDateToYMD(patient.programStartDate);
    if (!p) return '未設定';
    return `${p.year}年${p.month}月${p.day}日`;
  }, [patient.programStartDate]);

  const progressInfo = useMemo(() => {
    const status = todayDietProgress.courseProgressStatus;
    const currentWeek = todayDietProgress.currentWeekIndex;

    if (status === 'unset' || currentWeek == null) {
      return {
        currentWeekText: '未計算',
        weekRatioText: '16週間中 — 週',
        progressRateText: '未計算',
        percent: null,
        statusLabel: '未設定',
      };
    }

    if (status === 'before_start') {
      return {
        currentWeekText: 'コース開始前',
        weekRatioText: '16週間中 0週目',
        progressRateText: '0.0%',
        percent: 0,
        statusLabel: '開始前',
      };
    }

    if (status === 'completed') {
      return {
        currentWeekText: '16週終了',
        weekRatioText: '16週間中 16週 (修了)',
        progressRateText: '100.0%',
        percent: 100,
        statusLabel: '修了',
      };
    }

    // in_progress: 週インデックス基準で進捗率を算出 (例: 7週 / 16週 = 43.8%)
    const percent = Math.min(
      100,
      Math.max(0, Math.round((currentWeek / 16) * 1000) / 10)
    );
    return {
      currentWeekText: `現在 ${currentWeek}週目`,
      weekRatioText: `16週間中 ${currentWeek}週`,
      progressRateText: `コース進捗 ${percent.toFixed(1)}%`,
      percent,
      statusLabel: `現在 ${currentWeek}週目 / 16週`,
    };
  }, [todayDietProgress]);

  // ② 体重進捗情報の整理（客観的数値変化のみ、減量成功等の評価なし）
  const weightProgressInfo = useMemo(() => {
    const initial = todayDietProgress.initialWeightKg;
    const current = todayDietProgress.currentWeightKg;
    const target = todayDietProgress.targetWeightKg;

    // 実際の体重変化 (開始体重 − 現在体重)
    // 70.0kg → 67.8kg の場合「−2.2kg」
    // 70.0kg → 71.0kg の場合「＋1.0kg」
    let changeText = '—';
    if (initial != null && current != null) {
      const diff = Math.round((current - initial) * 10) / 10;
      if (diff < 0) {
        changeText = `−${Math.abs(diff).toFixed(1)} kg`;
      } else if (diff > 0) {
        changeText = `＋${diff.toFixed(1)} kg`;
      } else {
        changeText = '0.0 kg';
      }
    }

    // 目標まで残り (現在体重 − 目標体重)
    let remainingText = '—';
    if (current != null && target != null) {
      const diff = Math.round((current - target) * 10) / 10;
      if (diff > 0) {
        remainingText = `あと ${diff.toFixed(1)} kg`;
      } else if (diff === 0) {
        remainingText = '目標到達 (0.0 kg)';
      } else {
        remainingText = `${diff.toFixed(1)} kg (目標達成)`;
      }
    }

    return {
      initialText: todayDietProgress.formattedInitialWeight,
      currentText: todayDietProgress.formattedCurrentWeight,
      targetText: todayDietProgress.formattedTargetWeight,
      changeText,
      remainingText,
    };
  }, [todayDietProgress]);

  // ④・⑤ 既存の1週間食事分析の計算結果を再利用（Gemini呼び出しなし、TypeScript完結）
  const weeklyMealAnalysis = useMemo(() => {
    return calculateWeeklyMealAnalysis(
      patient,
      meals,
      inBodyRecords,
      calculatedTargetCalories,
      todayDateStr,
      todayDateStr
    );
  }, [patient, meals, inBodyRecords, calculatedTargetCalories, todayDateStr]);

  // ⑥ InBody変化の整理（コース開始に最も近い適切な記録 vs 最新の記録）
  const inBodyProgressInfo = useMemo(() => {
    const valid = inBodyRecords
      .filter(
        (r) =>
          r.weight != null &&
          typeof r.weight === 'number' &&
          !isNaN(r.weight) &&
          r.weight > 0
      )
      .sort((a, b) => {
        const timeA = new Date(
          a.measuredAt.includes('T') ? a.measuredAt : a.measuredAt.replace(' ', 'T')
        ).getTime();
        const timeB = new Date(
          b.measuredAt.includes('T') ? b.measuredAt : b.measuredAt.replace(' ', 'T')
        ).getTime();
        if (!isNaN(timeA) && !isNaN(timeB)) return timeA - timeB;
        return a.measuredAt.localeCompare(b.measuredAt);
      });

    if (valid.length === 0) {
      return {
        hasData: false,
        totalCount: 0,
        initialRecord: null,
        latestRecord: null,
        isSame: false,
        initialWeightText: '未測定',
        latestWeightText: '未測定',
        weightDiffText: '未測定',
        initialBodyFatText: '未測定',
        latestBodyFatText: '未測定',
        bodyFatDiffText: '未測定',
        initialMuscleText: '未測定',
        latestMuscleText: '未測定',
        muscleDiffText: '未測定',
      };
    }

    // コース開始に最も近い適切な記録
    let initialRecord: InBodyRecord = valid[0];
    const startYmd = parseDateToYMD(patient.programStartDate)?.ymd;
    if (startYmd) {
      let minDaysDiff = Infinity;
      for (const r of valid) {
        const recYmd = parseDateToYMD(r.measuredAt)?.ymd;
        if (recYmd) {
          const d = Math.abs(getCalendarDaysDiff(startYmd, recYmd) ?? Infinity);
          if (d < minDaysDiff) {
            minDaysDiff = d;
            initialRecord = r;
          }
        }
      }
    }

    // 最新の記録
    const latestRecord = valid[valid.length - 1];
    const isSame = initialRecord.id === latestRecord.id;

    // 体重変化
    const wInit = initialRecord.weight!;
    const wLatest = latestRecord.weight!;
    let weightDiffText = '—';
    if (!isSame) {
      const diff = Math.round((wLatest - wInit) * 10) / 10;
      if (diff < 0) {
        weightDiffText = `−${Math.abs(diff).toFixed(1)} kg`;
      } else if (diff > 0) {
        weightDiffText = `＋${diff.toFixed(1)} kg`;
      } else {
        weightDiffText = '0.0 kg';
      }
    } else {
      weightDiffText = '初回基準値のみ';
    }

    // 体脂肪率変化
    const bfInit = initialRecord.bodyFatPercentage;
    const bfLatest = latestRecord.bodyFatPercentage;
    let bodyFatDiffText = '—';
    if (bfInit != null && bfLatest != null && !isSame) {
      const diff = Math.round((bfLatest - bfInit) * 10) / 10;
      if (diff < 0) {
        bodyFatDiffText = `−${Math.abs(diff).toFixed(1)}%`;
      } else if (diff > 0) {
        bodyFatDiffText = `＋${diff.toFixed(1)}%`;
      } else {
        bodyFatDiffText = '0.0%';
      }
    } else if (isSame && bfLatest != null) {
      bodyFatDiffText = '初回基準値のみ';
    }

    // 骨格筋量変化
    const smInit = initialRecord.skeletalMuscleMass;
    const smLatest = latestRecord.skeletalMuscleMass;
    let muscleDiffText = '—';
    if (smInit != null && smLatest != null && !isSame) {
      const diff = Math.round((smLatest - smInit) * 10) / 10;
      if (diff < 0) {
        muscleDiffText = `−${Math.abs(diff).toFixed(1)} kg`;
      } else if (diff > 0) {
        muscleDiffText = `＋${diff.toFixed(1)} kg`;
      } else {
        muscleDiffText = '0.0 kg';
      }
    } else if (isSame && smLatest != null) {
      muscleDiffText = '初回基準値のみ';
    }

    return {
      hasData: true,
      totalCount: valid.length,
      initialRecord,
      latestRecord,
      isSame,
      initialWeightText: `${wInit.toFixed(1)} kg`,
      latestWeightText: `${wLatest.toFixed(1)} kg`,
      weightDiffText,
      initialBodyFatText: bfInit != null ? `${bfInit.toFixed(1)}%` : '未測定',
      latestBodyFatText: bfLatest != null ? `${bfLatest.toFixed(1)}%` : '未測定',
      bodyFatDiffText,
      initialMuscleText: smInit != null ? `${smInit.toFixed(1)} kg` : '未測定',
      latestMuscleText: smLatest != null ? `${smLatest.toFixed(1)} kg` : '未測定',
      muscleDiffText,
    };
  }, [inBodyRecords, patient.programStartDate]);

  return (
    <div className="space-y-4 text-slate-800">
      {/* 画面トップバナー */}
      <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white p-4 rounded-2xl shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-rose-400">
                サクラ整骨院 ダイエットプログラム
              </span>
              <span className="text-[10px] bg-slate-700/80 text-slate-300 px-2 py-0.5 rounded-full">
                スタッフ客観カルテ
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white mt-1">
              4ヶ月ダイエット総合進捗ダッシュボード
            </h3>
            <p className="text-[11px] text-slate-300 mt-0.5">
              16週間の体重推移・InBody測定・直近の食事状況を客観的な数値で一元把握します。
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0 flex-wrap">
            {onOpenPlanSheet && (
              <button
                type="button"
                onClick={onOpenPlanSheet}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1 shadow-xs cursor-pointer active:scale-95"
                title="16週ダイエット指導計画シートを印刷・PDF保存"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>指導計画シート印刷 (PDF)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('weekly_analysis')}
              className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
            >
              <Utensils className="w-3.5 h-3.5" />
              <span>1週間食事分析へ</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('daily_guidance')}
              className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
            >
              <span>今日の指導へ</span>
            </button>
          </div>
        </div>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ① コース進捗 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Target className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                ① コース進捗
              </h4>
              <span className="text-[10px] text-slate-400 block">
                4ヶ月 (16週間) コースの経過日数と到達率
              </span>
            </div>
          </div>

          <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full border border-indigo-100">
            {progressInfo.statusLabel}
          </span>
        </div>

        {/* コース進捗バー */}
        {progressInfo.percent !== null && (
          <div className="space-y-1.5 bg-slate-50 p-3 rounded-xl border border-slate-100">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-slate-700">{progressInfo.weekRatioText}</span>
              <span className="text-rose-600">{progressInfo.progressRateText}</span>
            </div>
            <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-rose-500 to-indigo-600 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(0, progressInfo.percent))}%` }}
              />
            </div>
            <div className="flex justify-between text-[9px] text-slate-400 pt-0.5">
              <span>開始 (0週)</span>
              <span>4週</span>
              <span>8週 (中間)</span>
              <span>12週</span>
              <span>16週 (終了)</span>
            </div>
          </div>
        )}

        {/* 主要情報グリッド */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-medium">
              コース開始日
            </span>
            <span className="text-xs sm:text-sm font-bold text-slate-800 block mt-0.5">
              {formattedStartDate}
            </span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-medium">
              現在の週
            </span>
            <span className="text-xs sm:text-sm font-bold text-indigo-700 block mt-0.5">
              {progressInfo.currentWeekText}
            </span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-medium">
              これまでの体重変化
            </span>
            <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
              {weightProgressInfo.changeText}
            </span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-medium">
              目標まで残り
            </span>
            <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
              {weightProgressInfo.remainingText}
            </span>
          </div>
        </div>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ② 体重進捗 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                ② 体重進捗
              </h4>
              <span className="text-[10px] text-slate-400 block">
                開始体重から現在・目標までの推移と実績差分
              </span>
            </div>
          </div>

          <span className="text-[10px] text-slate-400">
            ※実測値・設定値のみ表示（推測値なし）
          </span>
        </div>

        {/* 体重フローカード: 開始 → 現在 → 目標 */}
        <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
          <div className="grid grid-cols-3 gap-2 text-center">
            {/* 開始体重 */}
            <div className="p-2 bg-white rounded-lg border border-slate-200/70">
              <span className="text-[10px] text-slate-400 block font-medium">
                開始体重
              </span>
              <span className="text-sm sm:text-base font-bold text-slate-800 block mt-0.5">
                {weightProgressInfo.initialText}
              </span>
            </div>

            {/* 現在体重 */}
            <div className="p-2 bg-white rounded-lg border border-slate-200/70">
              <span className="text-[10px] text-slate-400 block font-medium">
                現在体重
              </span>
              <span className="text-sm sm:text-base font-bold text-slate-900 block mt-0.5">
                {weightProgressInfo.currentText}
              </span>
            </div>

            {/* 目標体重 */}
            <div className="p-2 bg-white rounded-lg border border-rose-200/80 bg-rose-50/30">
              <span className="text-[10px] text-rose-500 block font-medium">
                目標体重
              </span>
              <span className="text-sm sm:text-base font-bold text-rose-700 block mt-0.5">
                {weightProgressInfo.targetText}
              </span>
            </div>
          </div>

          {/* 変化量と目標残り */}
          <div className="grid grid-cols-2 gap-2 mt-2 pt-2 border-t border-slate-200/60 text-xs">
            <div className="flex items-center justify-between px-2 py-1 bg-white rounded-lg border border-slate-200/50">
              <span className="text-[11px] text-slate-500">実際に変化した量:</span>
              <span className="font-bold text-slate-900 text-xs sm:text-sm">
                {weightProgressInfo.changeText}
              </span>
            </div>

            <div className="flex items-center justify-between px-2 py-1 bg-white rounded-lg border border-slate-200/50">
              <span className="text-[11px] text-slate-500">目標まであと:</span>
              <span className="font-bold text-slate-900 text-xs sm:text-sm">
                {weightProgressInfo.remainingText}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ③ 16週間 理論 vs 実測 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <TrendingDown className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                ③ 16週間 理論体重 vs InBody実測体重
              </h4>
              <span className="text-[10px] text-slate-400 block">
                理論推移ラインと各週InBody実測点の比較（未測定週は欠損処理）
              </span>
            </div>
          </div>
        </div>

        {/* 既存のWeeklyWeightComparisonChartをそのまま再利用 */}
        <WeeklyWeightComparisonChart
          comparison={todayWeightComparison}
          targetWeight={effectiveTargetWeight}
        />
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ④ 食事状況 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Utensils className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                ④ 食事状況 (直近7日間)
              </h4>
              <span className="text-[10px] text-slate-400 block">
                期間: {weeklyMealAnalysis.period.formattedPeriod}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('weekly_analysis')}
            className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-0.5"
          >
            <span>1週間分析を見る</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        {/* 食事記録件数グリッド */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-medium">
              食事記録日数
            </span>
            <span className="text-xs sm:text-sm font-bold text-slate-800 block mt-0.5">
              {weeklyMealAnalysis.summary.recordedDaysCount} / 7日
            </span>
            <span className="text-[10px] text-slate-400 block mt-0.5">
              未記録: {weeklyMealAnalysis.summary.noRecordDaysCount}日
            </span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-medium">
              確定済み食事数
            </span>
            <span className="text-xs sm:text-sm font-bold text-emerald-700 block mt-0.5">
              {weeklyMealAnalysis.summary.confirmedMealsCount} 食
            </span>
            <span className="text-[10px] text-slate-400 block mt-0.5">
              スタッフ確定済み
            </span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-medium">
              確認待ち件数
            </span>
            <span
              className={`text-xs sm:text-sm font-bold block mt-0.5 ${
                weeklyMealAnalysis.summary.pendingMealsCount > 0
                  ? 'text-amber-600'
                  : 'text-slate-500'
              }`}
            >
              {weeklyMealAnalysis.summary.pendingMealsCount} 食
            </span>
            <span className="text-[10px] text-slate-400 block mt-0.5">
              スタッフ確認待ち
            </span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-medium">
              有効確定日数 (母数)
            </span>
            <span className="text-xs sm:text-sm font-bold text-indigo-700 block mt-0.5">
              {weeklyMealAnalysis.summary.validConfirmedDaysCount} 日
            </span>
            <span className="text-[10px] text-slate-400 block mt-0.5">
              平均算出対象日
            </span>
          </div>
        </div>

        {/* カロリー比較カード */}
        <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-800">
              1日平均摂取カロリー vs 目標カロリー
            </span>
            <span className="text-[10px] text-slate-400">
              ※確定済み食事のみ集計
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="p-2 bg-white rounded-lg border border-slate-200/70">
              <span className="text-[10px] text-slate-400 block font-medium">
                平均摂取カロリー
              </span>
              <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
                {weeklyMealAnalysis.calorieAnalysis.averageCalories != null
                  ? `${weeklyMealAnalysis.calorieAnalysis.averageCalories.toLocaleString()} kcal`
                  : '未計算'}
              </span>
            </div>

            <div className="p-2 bg-white rounded-lg border border-slate-200/70">
              <span className="text-[10px] text-slate-400 block font-medium">
                目標カロリー
              </span>
              <span className="text-xs sm:text-sm font-bold text-slate-700 block mt-0.5">
                {weeklyMealAnalysis.calorieAnalysis.targetCalories != null
                  ? `${weeklyMealAnalysis.calorieAnalysis.targetCalories.toLocaleString()} kcal`
                  : '未設定'}
              </span>
            </div>

            <div className="p-2 bg-white rounded-lg border border-slate-200/70">
              <span className="text-[10px] text-slate-400 block font-medium">
                目標との差 (実績 − 目標)
              </span>
              <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
                {weeklyMealAnalysis.calorieAnalysis.diffAverageCalories != null
                  ? formatNutritionDiff(
                      weeklyMealAnalysis.calorieAnalysis.diffAverageCalories,
                      'kcal'
                    )
                  : '—'}
              </span>
            </div>
          </div>

          {weeklyMealAnalysis.summary.pendingMealsCount > 0 && (
            <p className="text-[10px] text-amber-700 mt-2 bg-amber-50/70 p-2 rounded-lg border border-amber-200/60 leading-relaxed">
              ※現在スタッフ確認待ちの食事（{weeklyMealAnalysis.summary.pendingMealsCount}件）があります。未確定データは正式な実績集計から除外されています。
            </p>
          )}
        </div>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ⑤ InBody変化 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                ⑤ InBody体組成変化 (開始基準 vs 最新実測)
              </h4>
              <span className="text-[10px] text-slate-400 block">
                累計測定回数: {inBodyProgressInfo.totalCount}回
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('inbody')}
            className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-0.5"
          >
            <span>InBody履歴を見る</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        {inBodyProgressInfo.hasData ? (
          <div className="space-y-2">
            {/* 測定日メタデータ */}
            <div className="flex items-center justify-between text-[11px] text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-100">
              <span>
                初回測定日:{' '}
                <strong className="text-slate-800">
                  {inBodyProgressInfo.initialRecord?.measuredAt?.split(' ')[0] ?? '—'}
                </strong>
              </span>
              <span>
                最新測定日:{' '}
                <strong className="text-slate-800">
                  {inBodyProgressInfo.latestRecord?.measuredAt?.split(' ')[0] ?? '—'}
                </strong>
              </span>
            </div>

            {/* 指標テーブル/グリッド */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              {/* 体重変化 */}
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 block font-medium">
                  体重
                </span>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xs text-slate-500">
                    {inBodyProgressInfo.initialWeightText} → {inBodyProgressInfo.latestWeightText}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900">
                    {inBodyProgressInfo.weightDiffText}
                  </span>
                </div>
              </div>

              {/* 体脂肪率変化 */}
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 block font-medium">
                  体脂肪率
                </span>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xs text-slate-500">
                    {inBodyProgressInfo.initialBodyFatText} → {inBodyProgressInfo.latestBodyFatText}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900">
                    {inBodyProgressInfo.bodyFatDiffText}
                  </span>
                </div>
              </div>

              {/* 骨格筋量変化 */}
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 block font-medium">
                  骨格筋量
                </span>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xs text-slate-500">
                    {inBodyProgressInfo.initialMuscleText} → {inBodyProgressInfo.latestMuscleText}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900">
                    {inBodyProgressInfo.muscleDiffText}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 text-center">
            <span className="text-xs text-slate-400 font-medium">
              InBody測定記録：未測定
            </span>
            <span className="text-[10px] text-slate-400 block mt-0.5">
              InBody測定履歴がまだ登録されていません。測定後に実績が表示されます。
            </span>
          </div>
        )}
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ⑥ 詳細画面への導線 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                ⑥ 詳細指導画面への導線
              </h4>
              <span className="text-[10px] text-slate-400 block">
                各機能の詳細画面へ直接切り替えます
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {/* 1週間の食事分析 */}
          <button
            type="button"
            onClick={() => onNavigateTab('weekly_analysis')}
            className="p-3 bg-slate-50 hover:bg-rose-50/60 border border-slate-200 hover:border-rose-200 rounded-xl transition-all text-left flex items-center justify-between group cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-bold text-slate-900 block group-hover:text-rose-600">
                  1週間の食事分析を見る
                </span>
                <span className="text-[10px] text-slate-500 block">
                  直近7日間の日別食事記録・AI食事アドバイス作成支援
                </span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-rose-600 transition-colors shrink-0" />
          </button>

          {/* 1日食事指導 */}
          <button
            type="button"
            onClick={() => onNavigateTab('daily_guidance')}
            className="p-3 bg-slate-50 hover:bg-rose-50/60 border border-slate-200 hover:border-rose-200 rounded-xl transition-all text-left flex items-center justify-between group cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                <Utensils className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-bold text-slate-900 block group-hover:text-rose-600">
                  1日の食事指導を見る
                </span>
                <span className="text-[10px] text-slate-500 block">
                  本日の食事内容・写真解析・カロリー収支・未確定の確認
                </span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-rose-600 transition-colors shrink-0" />
          </button>

          {/* InBody測定 */}
          <button
            type="button"
            onClick={() => onNavigateTab('inbody')}
            className="p-3 bg-slate-50 hover:bg-rose-50/60 border border-slate-200 hover:border-rose-200 rounded-xl transition-all text-left flex items-center justify-between group cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-bold text-slate-900 block group-hover:text-rose-600">
                  InBody履歴を見る
                </span>
                <span className="text-[10px] text-slate-500 block">
                  体組成測定履歴・新規InBody測定登録・時系列変化
                </span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-rose-600 transition-colors shrink-0" />
          </button>

          {/* 食事全履歴 */}
          <button
            type="button"
            onClick={() => onNavigateTab('meals')}
            className="p-3 bg-slate-50 hover:bg-rose-50/60 border border-slate-200 hover:border-rose-200 rounded-xl transition-all text-left flex items-center justify-between group cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-bold text-slate-900 block group-hover:text-rose-600">
                  食事全履歴を見る
                </span>
                <span className="text-[10px] text-slate-500 block">
                  全期間の食事リスト ({meals.length}件)・手動追加・修正
                </span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-rose-600 transition-colors shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
};
