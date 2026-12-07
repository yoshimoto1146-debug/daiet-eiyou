import React, { useMemo } from 'react';
import type { Patient, MealRecord, InBodyRecord } from '../../types';
import {
  calculateWeeklyMealAnalysis,
  shiftCalendarDate,
} from '../../utils/weeklyNutritionCalculator';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Utensils,
  Bell,
  Scale,
  ListOrdered,
  Info,
  Activity,
  ArrowRight,
} from 'lucide-react';
import { WeeklyMealAiAdviceCard } from './WeeklyMealAiAdviceCard';

interface WeeklyMealAnalysisSectionProps {
  patient: Patient;
  meals: MealRecord[];
  inBodyRecords: InBodyRecord[];
  calculatedTargetCalories: number | null | undefined;
  todayDateStr: string;
  selectedEndDateStr: string;
  onSelectEndDate: (dateStr: string) => void;
  onNavigateDailyGuidanceWithDate: (dateStr: string) => void;
}

export const WeeklyMealAnalysisSection: React.FC<WeeklyMealAnalysisSectionProps> = ({
  patient,
  meals,
  inBodyRecords,
  calculatedTargetCalories,
  todayDateStr,
  selectedEndDateStr,
  onSelectEndDate,
  onNavigateDailyGuidanceWithDate,
}) => {
  // 決定論的純粋計算関数（AI評価なし・外部依存なし）
  const analysis = useMemo(() => {
    return calculateWeeklyMealAnalysis(
      patient,
      meals,
      inBodyRecords,
      calculatedTargetCalories,
      selectedEndDateStr,
      todayDateStr
    );
  }, [
    patient,
    meals,
    inBodyRecords,
    calculatedTargetCalories,
    selectedEndDateStr,
    todayDateStr,
  ]);

  const { period, days, summary, calorieAnalysis, inBodyComparison } = analysis;

  const isCurrentWeek = selectedEndDateStr === todayDateStr;

  // カロリーグラフ用の最大値計算（スケール調整用）
  const maxCaloriesForChart = useMemo(() => {
    const validCals = days
      .map((d) => d.calories)
      .filter((c): c is number => c !== null && c > 0);
    const target = calorieAnalysis.targetCalories || 0;
    const maxVal = Math.max(...validCals, target, 1800);
    return Math.ceil(maxVal * 1.15); // 上部に余白
  }, [days, calorieAnalysis.targetCalories]);

  return (
    <div className="bg-white p-4 sm:p-5 rounded-2xl border-2 border-slate-200 shadow-xs space-y-4">
      {/* 画面ヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
            <Calendar className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              1週間の食事分析
            </h3>
            <p className="text-[11px] text-slate-500">
              直近7日間の確定済み食事・摂取カロリーおよび記録状況の客観的一覧
            </p>
          </div>
        </div>

        {/* 1日食事指導画面への直接切り替えリンク */}
        <button
          type="button"
          onClick={() => onNavigateDailyGuidanceWithDate(selectedEndDateStr)}
          className="px-2.5 py-1 text-xs font-bold text-slate-700 hover:text-rose-600 bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
          title="基準日の1日食事指導を開く"
        >
          <Utensils className="w-3.5 h-3.5 text-rose-500" />
          <span>1日指導画面へ</span>
          <ArrowRight className="w-3 h-3 text-slate-400" />
        </button>
      </div>

      {/* ① 期間表示 & ナビゲーションバー */}
      <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* 日・週 移動ボタン群 */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => onSelectEndDate(shiftCalendarDate(selectedEndDateStr, -7))}
              className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
              title="前週（-7日）へ"
            >
              前週
            </button>
            <button
              type="button"
              onClick={() => onSelectEndDate(shiftCalendarDate(selectedEndDateStr, -1))}
              className="p-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
              title="前日（-1日）へ"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* 期間タイトルバッジ */}
            <div className="flex items-center gap-1.5 px-3 py-1 bg-white rounded-lg border border-slate-200 font-bold text-xs sm:text-sm text-slate-900 shadow-2xs">
              <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span>{period.formattedPeriod}</span>
              {isCurrentWeek && (
                <span className="text-[10px] bg-indigo-50 text-indigo-700 px-1.5 py-0.2 rounded font-bold border border-indigo-200">
                  直近
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => onSelectEndDate(shiftCalendarDate(selectedEndDateStr, 1))}
              className="p-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
              title="翌日（+1日）へ"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onSelectEndDate(shiftCalendarDate(selectedEndDateStr, 7))}
              className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
              title="次週（+7日）へ"
            >
              次週
            </button>
          </div>

          {/* 今週へ戻る & 日付指定 */}
          <div className="flex items-center gap-2 flex-wrap">
            {!isCurrentWeek && (
              <button
                type="button"
                onClick={() => onSelectEndDate(todayDateStr)}
                className="px-2.5 py-1 text-xs font-bold rounded-lg bg-white border border-slate-300 hover:border-indigo-400 text-slate-700 hover:text-indigo-600 transition-all cursor-pointer shadow-2xs"
              >
                今日基準へ戻る
              </button>
            )}

            <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200 text-[11px] text-slate-600">
              <span className="text-[10px] text-slate-400">基準日:</span>
              <input
                type="date"
                value={selectedEndDateStr}
                onChange={(e) => {
                  if (e.target.value) onSelectEndDate(e.target.value);
                }}
                className="text-xs text-slate-800 font-medium focus:outline-none cursor-pointer bg-transparent"
                title="基準日を変更"
              />
            </div>
          </div>
        </div>

        <p className="text-[10px] text-slate-400 leading-relaxed">
          ※基準日（終了日）を含む直近7日間を集計しています。未記録日を0 kcalとして平均に含めず、欠測として安全に処理しています。
        </p>
      </div>

      {/* ② 食事記録状況サマリー */}
      <div className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <Utensils className="w-3.5 h-3.5 text-slate-600" />
            7日間の記録状況サマリー
          </span>
          <span className="text-[10px] text-slate-400">全7日間</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
          {/* 記録日数 */}
          <div className="bg-white p-2.5 rounded-lg border border-slate-200">
            <span className="text-[10px] text-slate-400 block font-medium">食事記録あり</span>
            <div className="mt-1 flex items-baseline justify-center gap-1">
              <span className="text-base font-bold text-slate-900">{summary.recordedDaysCount}</span>
              <span className="text-[10px] text-slate-400">/ 7日</span>
            </div>
          </div>

          {/* 未記録日数 */}
          <div className="bg-white p-2.5 rounded-lg border border-slate-200">
            <span className="text-[10px] text-slate-400 block font-medium">未記録日数</span>
            <div className="mt-1 flex items-baseline justify-center gap-1">
              <span
                className={`text-base font-bold ${
                  summary.noRecordDaysCount > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {summary.noRecordDaysCount}
              </span>
              <span className="text-[10px] text-slate-400">日</span>
            </div>
          </div>

          {/* 確定済み食事数 */}
          <div className="bg-white p-2.5 rounded-lg border border-slate-200">
            <span className="text-[10px] text-slate-400 block font-medium">確定済み食事</span>
            <div className="mt-1 flex items-baseline justify-center gap-1">
              <span className="text-base font-bold text-emerald-700">
                {summary.confirmedMealsCount}
              </span>
              <span className="text-[10px] text-slate-400">件</span>
            </div>
          </div>

          {/* 確認待ち食事数 */}
          <div className="bg-white p-2.5 rounded-lg border border-slate-200">
            <span className="text-[10px] text-slate-400 block font-medium">確認待ち件数</span>
            <div className="mt-1 flex items-baseline justify-center gap-1">
              <span
                className={`text-base font-bold ${
                  summary.pendingMealsCount > 0 ? 'text-amber-700' : 'text-slate-600'
                }`}
              >
                {summary.pendingMealsCount}
              </span>
              <span className="text-[10px] text-slate-400">件</span>
            </div>
          </div>
        </div>

        {summary.pendingMealsCount > 0 && (
          <div className="mt-1 bg-amber-50 border border-amber-300 p-2 rounded-lg flex items-center gap-2 text-xs text-amber-900">
            <Bell className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>
              期間内にスタッフ確認待ちの食事が <strong>{summary.pendingMealsCount}件</strong>{' '}
              あります（未確定の食事は確定するまで実績集計から除外されます）。
            </span>
          </div>
        )}
      </div>

      {/* ④ カロリー分析 ＆ ⑫ グラフ */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Scale className="w-3.5 h-3.5 text-rose-500" />
            7日間の摂取カロリー分析（確定実績のみ集計）
          </span>
          <span className="text-[10px] text-slate-400">kcal</span>
        </div>

        {/* 3枚の統計指標カード */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center text-xs">
          {/* 平均摂取カロリー */}
          <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
            <span className="text-[10px] text-slate-500 block font-medium">
              確定日平均摂取カロリー
            </span>
            <span className="text-base font-bold text-slate-900 block mt-0.5">
              {calorieAnalysis.formattedAverageCalories}
            </span>
            <span className="text-[9px] text-slate-400 block mt-0.5">
              {summary.validConfirmedDaysCount > 0
                ? `確定データが存在する ${summary.validConfirmedDaysCount}日間の平均`
                : '※確定済みデータが存在しません'}
            </span>
          </div>

          {/* 目標摂取カロリー */}
          <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
            <span className="text-[10px] text-slate-500 block font-medium">1日目標カロリー</span>
            <span className="text-base font-bold text-slate-800 block mt-0.5">
              {calorieAnalysis.formattedTargetCalories}
            </span>
            <span className="text-[9px] text-slate-400 block mt-0.5">
              {calorieAnalysis.targetStatus === 'calculable'
                ? '設定済み減量目標値'
                : '目標カロリー未計算'}
            </span>
          </div>

          {/* 平均実績 − 目標 */}
          <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
            <span className="text-[10px] text-slate-500 block font-medium">
              目標との差 (平均 − 目標)
            </span>
            <span className="text-base font-bold text-slate-900 block mt-0.5">
              {calorieAnalysis.formattedDiffAverageCalories}
            </span>
            <span className="text-[9px] text-slate-400 block mt-0.5">
              {calorieAnalysis.diffAverageCalories !== null
                ? calorieAnalysis.diffAverageCalories > 0
                  ? '目標比プラス傾向'
                  : calorieAnalysis.diffAverageCalories < 0
                  ? '目標比マイナス傾向'
                  : '目標値と一致'
                : '比較データ不足'}
            </span>
          </div>
        </div>

        {/* ⑫ レスポンシブSVGグラフ（目標 vs 確定実績） */}
        <div className="pt-2">
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5 flex-wrap gap-2">
            <span className="font-semibold text-slate-700">日別カロリー推移グラフ</span>
            <div className="flex items-center gap-3 text-[10px]">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500 inline-block" />
                確定実績 (kcal)
              </span>
              {calorieAnalysis.targetCalories !== null && (
                <span className="flex items-center gap-1">
                  <span className="w-3 border-t-2 border-dashed border-rose-500 inline-block" />
                  目標線 ({calorieAnalysis.targetCalories.toLocaleString()} kcal)
                </span>
              )}
            </div>
          </div>

          <div className="bg-slate-50/50 p-2 rounded-xl border border-slate-200 overflow-x-auto">
            <svg
              viewBox="0 0 420 150"
              className="w-full h-36 min-w-[340px]"
              aria-label="7日間の目標カロリー対確定実績カロリー推移グラフ"
            >
              {/* 背景グリッド線 */}
              <line x1="30" y1="20" x2="410" y2="20" stroke="#e2e8f0" strokeWidth="1" />
              <line x1="30" y1="65" x2="410" y2="65" stroke="#e2e8f0" strokeWidth="1" />
              <line x1="30" y1="110" x2="410" y2="110" stroke="#cbd5e1" strokeWidth="1" />

              {/* 目標カロリー基準線（破線） */}
              {calorieAnalysis.targetCalories !== null && (
                (() => {
                  const targetY =
                    110 -
                    (calorieAnalysis.targetCalories / maxCaloriesForChart) * 90;
                  return (
                    <g>
                      <line
                        x1="30"
                        y1={targetY}
                        x2="410"
                        y2={targetY}
                        stroke="#f43f5e"
                        strokeWidth="1.5"
                        strokeDasharray="4 3"
                      />
                      <text
                        x="32"
                        y={Math.max(14, targetY - 4)}
                        fill="#e11d48"
                        fontSize="9"
                        fontWeight="bold"
                      >
                        目標 {calorieAnalysis.targetCalories} kcal
                      </text>
                    </g>
                  );
                })()
              )}

              {/* 7日間の各バー＆ラベル */}
              {days.map((d, idx) => {
                const xCenter = 55 + idx * 52;
                const barWidth = 24;
                const xLeft = xCenter - barWidth / 2;

                const hasCalories = d.calories !== null && d.calories > 0;
                const barHeight = hasCalories
                  ? Math.min(90, Math.max(4, (d.calories! / maxCaloriesForChart) * 90))
                  : 0;
                const barY = 110 - barHeight;

                return (
                  <g key={d.dateStr}>
                    {/* 日付ラベル（X軸） */}
                    <text
                      x={xCenter}
                      y="124"
                      textAnchor="middle"
                      fontSize="9"
                      fill={d.isToday ? '#4338ca' : '#64748b'}
                      fontWeight={d.isToday ? 'bold' : 'normal'}
                    >
                      {d.formattedDate.split(' ')[0]}
                    </text>
                    <text
                      x={xCenter}
                      y="136"
                      textAnchor="middle"
                      fontSize="8"
                      fill={d.isToday ? '#4338ca' : '#94a3b8'}
                      fontWeight={d.isToday ? 'bold' : 'normal'}
                    >
                      ({d.dayOfWeek})
                    </text>

                    {/* 実績バー（データがある日のみ描画、未記録は0にせず欠測表示） */}
                    {hasCalories ? (
                      <g>
                        <rect
                          x={xLeft}
                          y={barY}
                          width={barWidth}
                          height={barHeight}
                          rx="4"
                          fill="#6366f1"
                          opacity={d.isToday ? 1 : 0.85}
                        />
                        {/* バーの上の数値ラベル */}
                        <text
                          x={xCenter}
                          y={Math.max(18, barY - 4)}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="bold"
                          fill="#312e81"
                        >
                          {d.calories}
                        </text>
                      </g>
                    ) : (
                      <g>
                        {/* 欠測プレースホルダー（勝手に0 kcalのバーを描画しない） */}
                        <rect
                          x={xLeft}
                          y="96"
                          width={barWidth}
                          height="14"
                          rx="3"
                          fill="#f1f5f9"
                          stroke="#cbd5e1"
                          strokeWidth="1"
                          strokeDasharray="2 2"
                        />
                        <text
                          x={xCenter}
                          y="106"
                          textAnchor="middle"
                          fontSize="7.5"
                          fill="#94a3b8"
                        >
                          {d.dayStatus === 'pending_only' ? '待ち' : '—'}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </div>

      {/* ⑥ 1週間の一覧表（7日間の日別記録状況） */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <ListOrdered className="w-3.5 h-3.5 text-slate-600" />
            7日間の日別記録一覧表
          </span>
          <span className="text-[10px] text-slate-400">
            日付をタップして該当日の1日食事指導へ移動
          </span>
        </div>

        {/* スマホ対応レスポンシブテーブル */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
          <table className="w-full text-left text-xs min-w-[460px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[10px]">
              <tr>
                <th className="py-2 px-2.5 font-semibold">日付</th>
                <th className="py-2 px-2 font-semibold text-center">記録</th>
                <th className="py-2 px-2 font-semibold text-center">区分内訳</th>
                <th className="py-2 px-2 font-semibold text-center">確定</th>
                <th className="py-2 px-2 font-semibold text-center">待ち</th>
                <th className="py-2 px-2.5 font-semibold text-right">確定kcal</th>
                <th className="py-2 px-2.5 font-semibold text-right">目標差</th>
                <th className="py-2 px-2.5 font-semibold text-center">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700 text-xs">
              {days.map((d) => (
                <tr
                  key={d.dateStr}
                  className={`hover:bg-slate-50/80 transition-colors ${
                    d.isToday ? 'bg-indigo-50/30 font-medium' : ''
                  }`}
                >
                  {/* 日付 */}
                  <td className="py-2 px-2.5 whitespace-nowrap">
                    <span className="font-bold text-slate-900 block">
                      {d.formattedDate}
                    </span>
                    {d.isToday && (
                      <span className="text-[9px] text-indigo-600 font-bold">本日</span>
                    )}
                  </td>

                  {/* 記録有無 */}
                  <td className="py-2 px-2 text-center whitespace-nowrap">
                    {d.mealCount > 0 ? (
                      <span className="text-emerald-700 font-bold">○ あり</span>
                    ) : (
                      <span className="text-slate-400">— 未記録</span>
                    )}
                  </td>

                  {/* 4区分内訳 */}
                  <td className="py-2 px-2 text-center whitespace-nowrap">
                    <div className="flex items-center justify-center gap-1 text-[10px]">
                      <span
                        className={d.hasBreakfast ? 'font-bold text-amber-700' : 'text-slate-300'}
                        title={d.hasBreakfast ? '朝食あり' : '朝食なし'}
                      >
                        朝{d.hasBreakfast ? '○' : '—'}
                      </span>
                      <span
                        className={d.hasLunch ? 'font-bold text-blue-700' : 'text-slate-300'}
                        title={d.hasLunch ? '昼食あり' : '昼食なし'}
                      >
                        昼{d.hasLunch ? '○' : '—'}
                      </span>
                      <span
                        className={d.hasDinner ? 'font-bold text-purple-700' : 'text-slate-300'}
                        title={d.hasDinner ? '夕食あり' : '夕食なし'}
                      >
                        夕{d.hasDinner ? '○' : '—'}
                      </span>
                      <span
                        className={d.hasSnack ? 'font-bold text-emerald-700' : 'text-slate-300'}
                        title={d.hasSnack ? '間食あり' : '間食なし'}
                      >
                        間{d.hasSnack ? '○' : '—'}
                      </span>
                    </div>
                  </td>

                  {/* 確定件数 */}
                  <td className="py-2 px-2 text-center whitespace-nowrap">
                    <span
                      className={`text-[11px] font-bold ${
                        d.confirmedCount > 0 ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {d.confirmedCount}件
                    </span>
                  </td>

                  {/* 確認待ち件数 */}
                  <td className="py-2 px-2 text-center whitespace-nowrap">
                    {d.pendingCount > 0 ? (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                        {d.pendingCount}件
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">0</span>
                    )}
                  </td>

                  {/* 確定kcal */}
                  <td className="py-2 px-2.5 text-right font-bold whitespace-nowrap text-slate-900">
                    {d.formattedCalories}
                  </td>

                  {/* 目標差 */}
                  <td className="py-2 px-2.5 text-right font-semibold whitespace-nowrap text-slate-800">
                    {d.formattedDiffCalories}
                  </td>

                  {/* 1日指導への移動ボタン */}
                  <td className="py-2 px-2.5 text-center whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onNavigateDailyGuidanceWithDate(d.dateStr)}
                      className="px-2 py-0.5 text-[11px] font-bold text-rose-600 hover:text-white hover:bg-rose-600 bg-rose-50 border border-rose-200 rounded-md transition-all cursor-pointer shadow-2xs"
                      title={`${d.formattedDate}の1日食事指導を開く`}
                    >
                      1日指導
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ⑧ InBody体重データとの比較カード */}
      <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2.5">
        <div className="flex items-center justify-between border-b border-slate-200/60 pb-1.5">
          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-indigo-600" />
            InBody測定体重との比較（実測データのみ）
          </span>
          <span className="text-[10px] text-slate-400">kg</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center text-xs">
          {/* 期間開始時点の体重 */}
          <div className="bg-white p-2.5 rounded-lg border border-slate-200">
            <span className="text-[10px] text-slate-400 block font-medium">
              期間開始付近の測定体重
            </span>
            <span className="text-base font-bold text-slate-900 block mt-0.5">
              {inBodyComparison.formattedStartWeight}
            </span>
            <span className="text-[9px] text-slate-400 block mt-0.5">
              {inBodyComparison.startDateText ?? '—'}
            </span>
          </div>

          {/* 期間終了時点の体重 */}
          <div className="bg-white p-2.5 rounded-lg border border-slate-200">
            <span className="text-[10px] text-slate-400 block font-medium">
              期間終了付近の測定体重
            </span>
            <span className="text-base font-bold text-slate-900 block mt-0.5">
              {inBodyComparison.formattedEndWeight}
            </span>
            <span className="text-[9px] text-slate-400 block mt-0.5">
              {inBodyComparison.endDateText ?? '—'}
            </span>
          </div>

          {/* 体重差 */}
          <div className="bg-white p-2.5 rounded-lg border border-slate-200">
            <span className="text-[10px] text-slate-400 block font-medium">
              体重変化 (終了 − 開始)
            </span>
            <span
              className={`text-base font-bold block mt-0.5 ${
                inBodyComparison.weightDiff !== null
                  ? inBodyComparison.weightDiff < 0
                    ? 'text-emerald-700'
                    : inBodyComparison.weightDiff > 0
                    ? 'text-rose-700'
                    : 'text-slate-900'
                  : 'text-slate-400 font-normal'
              }`}
            >
              {inBodyComparison.formattedWeightDiff}
            </span>
            <span className="text-[9px] text-slate-400 block mt-0.5">
              {inBodyComparison.note}
            </span>
          </div>
        </div>

        <p className="text-[10px] text-slate-400 leading-relaxed">
          ※InBody実測データが存在しない場合は「未測定」と表示し、推測や補間は一切行っていません。
        </p>
      </div>

      {/* ⑨ AI食事アドバイス作成支援カード（Gemini連携） */}
      <WeeklyMealAiAdviceCard
        patient={patient}
        analysis={analysis}
      />

      {/* ⑩ 客観的事実情報の明示 */}
      <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
        <span className="font-bold text-slate-800 flex items-center gap-1 text-[11px]">
          <Info className="w-3.5 h-3.5 text-slate-500" />
          スタッフ指導用客観的事実情報
        </span>
        <p className="text-[10px] text-slate-400 leading-relaxed">
          ※本画面の数値は、患者登録データおよびスタッフ確定済みの食事記録に基づく純粋な決定論的集計結果です。
          食事の過不足や栄養バランスの評価、医学的・指導的なアドバイスはスタッフの臨床判断により行ってください。
        </p>
      </div>
    </div>
  );
};
