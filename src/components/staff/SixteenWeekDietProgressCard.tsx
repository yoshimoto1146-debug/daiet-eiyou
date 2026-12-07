import React from 'react';
import type { SixteenWeekDietProgress } from '../../utils/dietProgressCalculator';
import { Target, Scale, Clock, TrendingDown } from 'lucide-react';

interface SixteenWeekDietProgressCardProps {
  progress: SixteenWeekDietProgress;
}

export const SixteenWeekDietProgressCard: React.FC<SixteenWeekDietProgressCardProps> = ({ progress }) => {
  return (
    <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
      {/* ヘッダー：タイトルとコース進捗バッジ */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <Target className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-slate-900">
              16週間ダイエット進捗
            </h4>
            <span className="text-[10px] text-slate-400 block">
              体重推移と現在週の達成状況サマリー
            </span>
          </div>
        </div>

        {/* コース進捗バッジ */}
        <span
          className={`text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${
            progress.courseProgressStatus === 'in_progress'
              ? 'bg-rose-50 text-rose-700 border-rose-200'
              : progress.courseProgressStatus === 'completed'
              ? 'bg-purple-50 text-purple-700 border-purple-200'
              : 'bg-slate-50 text-slate-500 border-slate-200'
          }`}
        >
          {progress.courseProgressText}
        </span>
      </div>

      {/* グリッドレイアウト：スマートフォン・タブレット・PC対応 */}
      <div className="space-y-2.5 text-xs">
        {/* セクション 1: 基本体重 ＆ 実測減少量・目標残り */}
        <div className="bg-slate-50 p-2.5 sm:p-3 rounded-xl border border-slate-100 grid grid-cols-2 sm:grid-cols-3 gap-2 text-left">
          {/* ① 開始体重 */}
          <div>
            <span className="text-[10px] text-slate-400 block font-medium">① 開始体重</span>
            <span className="text-xs sm:text-sm font-bold text-slate-800 block mt-0.5">
              {progress.formattedInitialWeight}
            </span>
          </div>

          {/* ② 現在体重 */}
          <div>
            <span className="text-[10px] text-slate-400 block font-medium">② 現在体重</span>
            <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
              {progress.formattedCurrentWeight}
            </span>
          </div>

          {/* ③ 目標体重 */}
          <div>
            <span className="text-[10px] text-slate-400 block font-medium">③ 目標体重</span>
            <span className="text-xs sm:text-sm font-bold text-rose-700 block mt-0.5">
              {progress.formattedTargetWeight}
            </span>
          </div>

          {/* ④ 実測減少量 */}
          <div className="pt-2 border-t border-slate-200/60">
            <span className="text-[10px] text-slate-400 block font-medium">④ 実測減少量</span>
            <span
              className={`text-xs sm:text-sm font-bold block mt-0.5 ${
                progress.actualWeightLossKg != null
                  ? progress.actualWeightLossKg < 0
                    ? 'text-emerald-700'
                    : progress.actualWeightLossKg > 0
                    ? 'text-amber-700'
                    : 'text-slate-800'
                  : 'text-slate-400 font-normal'
              }`}
            >
              {progress.formattedActualWeightLoss}
            </span>
          </div>

          {/* ⑤ 目標まで残り */}
          <div className="pt-2 border-t border-slate-200/60">
            <span className="text-[10px] text-slate-400 block font-medium">⑤ 目標まで残り</span>
            <span
              className={`text-xs sm:text-sm font-bold block mt-0.5 ${
                progress.remainingToTargetKg != null
                  ? progress.remainingToTargetKg > 0
                    ? 'text-slate-900'
                    : 'text-emerald-700 font-extrabold'
                  : 'text-slate-400 font-normal'
              }`}
            >
              {progress.formattedRemainingToTarget}
            </span>
          </div>

          {/* ⑥ コース進捗 */}
          <div className="pt-2 border-t border-slate-200/60">
            <span className="text-[10px] text-slate-400 block font-medium">⑥ コース進捗</span>
            <span className="text-xs sm:text-sm font-bold text-indigo-700 block mt-0.5">
              {progress.courseProgressText}
            </span>
          </div>
        </div>

        {/* セクション 2: 現在週の理論 vs 実測 ＆ 16週終了時理論値 */}
        <div className="bg-slate-50 p-2.5 sm:p-3 rounded-xl border border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2 text-left">
          {/* ⑦ 現在週の理論体重 */}
          <div>
            <span className="text-[10px] text-slate-400 block font-medium">⑦ 現在週の理論体重</span>
            <span
              className={`text-xs sm:text-sm font-bold block mt-0.5 ${
                progress.currentWeekTheoreticalKg != null
                  ? 'text-purple-700'
                  : 'text-slate-400 font-normal'
              }`}
            >
              {progress.formattedCurrentWeekTheoretical}
            </span>
          </div>

          {/* ⑧ 現在週の実測体重 */}
          <div>
            <span className="text-[10px] text-slate-400 block font-medium">⑧ 現在週の実測体重</span>
            <span
              className={`text-xs sm:text-sm font-bold block mt-0.5 ${
                progress.currentWeekActualKg != null
                  ? 'text-blue-700'
                  : 'text-slate-400 font-normal'
              }`}
            >
              {progress.formattedCurrentWeekActual}
            </span>
          </div>

          {/* ⑨ 理論との差 */}
          <div>
            <span className="text-[10px] text-slate-400 block font-medium">⑨ 理論との差</span>
            <span
              className={`text-xs sm:text-sm font-bold block mt-0.5 ${
                progress.currentWeekDiffKg != null
                  ? progress.currentWeekDiffKg > 0
                    ? 'text-amber-700'
                    : progress.currentWeekDiffKg < 0
                    ? 'text-emerald-700'
                    : 'text-slate-700'
                  : 'text-slate-400 font-normal'
              }`}
            >
              {progress.formattedCurrentWeekDiff}
            </span>
          </div>

          {/* ⑩ 16週終了時の理論体重 */}
          <div>
            <span className="text-[10px] text-slate-400 block font-medium">⑩ 16週終了時の理論体重</span>
            <span
              className={`text-xs sm:text-sm font-bold block mt-0.5 ${
                progress.projectedEndWeightKg != null
                  ? 'text-purple-700'
                  : 'text-slate-400 font-normal'
              }`}
            >
              {progress.formattedProjectedEndWeight}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
