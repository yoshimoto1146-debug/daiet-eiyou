import React from 'react';
import type { DailyNutritionComparisonResult } from '../../utils/dailyNutritionComparisonCalculator';
import { Target, Calendar, AlertTriangle, PieChart } from 'lucide-react';

interface DailyNutritionComparisonCardProps {
  comparison: DailyNutritionComparisonResult;
  selectedDateStr: string;
  todayDateStr: string;
  latestMealDate?: string | null;
  onSelectDate?: (dateStr: string) => void;
}

export const DailyNutritionComparisonCard: React.FC<DailyNutritionComparisonCardProps> = ({
  comparison,
  selectedDateStr,
  todayDateStr,
  latestMealDate,
  onSelectDate,
}) => {
  const isToday = selectedDateStr === todayDateStr;
  const items = [
    comparison.calorie,
    comparison.protein,
    comparison.fat,
    comparison.carbs,
  ];

  return (
    <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
      {/* カードヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <Target className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                {isToday ? '今日の目標と実績' : `目標と実績 (${selectedDateStr})`}
              </h4>
              {comparison.pfcMode && (
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    comparison.pfcMode === 'auto'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  }`}
                >
                  {comparison.pfcMode === 'auto' ? 'PFC自動連動 (30/20/50%)' : 'PFC個別設定'}
                </span>
              )}
            </div>
            <span className="text-[10px] text-slate-400 block">
              1日の目標値（カロリー・PFC）と実際の食事記録の比較
            </span>
          </div>
        </div>

        {/* 日付切り替えコントロール */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* 本日ボタン */}
          <button
            type="button"
            onClick={() => onSelectDate?.(todayDateStr)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              isToday
                ? 'bg-rose-50 text-rose-700 border border-rose-200 shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            今日
          </button>

          {/* 直近記録日ボタン（直近記録日が本日と異なる場合のみ表示） */}
          {latestMealDate && latestMealDate !== todayDateStr && (
            <button
              type="button"
              onClick={() => onSelectDate?.(latestMealDate)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer ${
                selectedDateStr === latestMealDate
                  ? 'bg-rose-50 text-rose-700 border border-rose-200 shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Calendar className="w-3 h-3 text-slate-500" />
              直近 ({latestMealDate})
            </button>
          )}

          {/* 任意日付ピッカー */}
          <div className="flex items-center gap-1 bg-slate-50 px-2 py-0.5 rounded-lg border border-slate-200 text-slate-600 text-[11px]">
            <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
            <input
              type="date"
              value={selectedDateStr}
              onChange={(e) => {
                if (e.target.value) onSelectDate?.(e.target.value);
              }}
              className="bg-transparent text-[11px] text-slate-700 font-medium focus:outline-none cursor-pointer"
              title="日付を指定して比較"
            />
          </div>
        </div>
      </div>

      {/* InBody実測基礎代謝量との差が有意な場合の確認案内（目標は自動変更せずスタッフ確認用） */}
      {comparison.inBodyComparison?.hasSignificantDifference && comparison.inBodyComparison.noticeMessage && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2 shadow-2xs">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5 leading-relaxed text-[11px]">
            <div className="flex items-center gap-1.5 font-bold text-amber-950">
              <span>InBody実測基礎代謝量との比較・確認</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${comparison.inBodyComparison.statusBadge.color}`}>
                {comparison.inBodyComparison.statusBadge.label}
              </span>
            </div>
            <p className="text-amber-800">{comparison.inBodyComparison.noticeMessage}</p>
          </div>
        </div>
      )}

      {/* 比較テーブル（項目 / 目標 / 実績 / 差） */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-100 text-slate-500 text-[11px]">
              <th className="py-2 px-2.5 font-semibold">項目</th>
              <th className="py-2 px-2.5 font-semibold text-right">目標</th>
              <th className="py-2 px-2.5 font-semibold text-right">実績</th>
              <th className="py-2 px-2.5 font-semibold text-right">差</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((item) => {
              const isDiffZero = item.diffValue === 0;
              const isDiffPositive = item.diffValue !== null && item.diffValue > 0;
              const isDiffNegative = item.diffValue !== null && item.diffValue < 0;

              return (
                <tr key={item.key} className="hover:bg-slate-50/60 transition-colors">
                  {/* 項目 */}
                  <td className="py-2.5 px-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-slate-900">{item.shortLabel}</span>
                      {item.label !== item.shortLabel && (
                        <span className="text-[10px] text-slate-400 hidden sm:inline">
                          ({item.label.replace(/^.*（(.*)）$/, '$1')})
                        </span>
                      )}
                    </div>
                  </td>

                  {/* 目標 */}
                  <td className="py-2.5 px-2.5 text-right font-medium text-slate-600">
                    {item.formattedTarget}
                  </td>

                  {/* 実績 */}
                  <td className="py-2.5 px-2.5 text-right font-bold text-slate-900">
                    {item.formattedActual}
                  </td>

                  {/* 差 */}
                  <td className="py-2.5 px-2.5 text-right">
                    <span
                      className={`font-bold inline-block px-1.5 py-0.5 rounded text-[11px] ${
                        isDiffPositive
                          ? 'text-amber-800 bg-amber-50'
                          : isDiffNegative
                          ? 'text-indigo-800 bg-indigo-50'
                          : isDiffZero
                          ? 'text-slate-800 bg-slate-100'
                          : 'text-slate-400'
                      }`}
                    >
                      {item.formattedDiff}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 4項目カードグリッド（スマートフォン・タブレットでの視覚的確認用） */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-1 border-t border-slate-100 text-xs">
        {items.map((item) => (
          <div
            key={item.key}
            className="bg-slate-50/80 p-2.5 rounded-xl border border-slate-100 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between pb-1 border-b border-slate-200/50 text-[11px]">
              <span className="font-bold text-slate-700">{item.shortLabel}</span>
              <span className="text-[10px] text-slate-400">{item.unit}</span>
            </div>
            <div className="mt-1.5 space-y-1 text-[11px]">
              <div className="flex justify-between items-baseline text-slate-500">
                <span>目標:</span>
                <span className="font-medium text-slate-700">{item.formattedTarget}</span>
              </div>
              <div className="flex justify-between items-baseline text-slate-500">
                <span>実績:</span>
                <span className="font-bold text-slate-900">{item.formattedActual}</span>
              </div>
              <div className="flex justify-between items-baseline pt-1 border-t border-slate-200/50 font-bold">
                <span className="text-slate-500">差:</span>
                <span className="text-slate-900">{item.formattedDiff}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* 朝・昼・夕・間食の各小計（breakdown） */}
      {comparison.breakdown && (
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold text-slate-700">各食の小計（朝・昼・夕・間食）</span>
            <span className="text-[10px] text-slate-400">確定済み数値を合算</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {([
              { key: 'breakfast' as const, label: '朝食', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
              { key: 'lunch' as const, label: '昼食', badge: 'bg-blue-50 text-blue-800 border-blue-200' },
              { key: 'dinner' as const, label: '夕食', badge: 'bg-purple-50 text-purple-800 border-purple-200' },
              { key: 'snack' as const, label: '間食', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
            ]).map((slot) => {
              const sub = comparison.breakdown?.subtotals[slot.key];
              const hasData = sub && sub.hasRecords;
              return (
                <div
                  key={slot.key}
                  className={`p-2 rounded-xl border ${
                    hasData ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-100 text-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                    <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${slot.badge}`}>
                      {slot.label}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {hasData ? `${sub.count}件` : '未記録'}
                    </span>
                  </div>
                  <div className="mt-1 text-center">
                    <span className="text-xs font-bold text-slate-800 block">
                      {hasData ? `${sub.calories} kcal` : '—'}
                    </span>
                    <span className="text-[9px] text-slate-400 block mt-0.5">
                      {hasData ? `P:${sub.protein}g F:${sub.fat}g C:${sub.carbs}g` : 'P/F/C: —'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
