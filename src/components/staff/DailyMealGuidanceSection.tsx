import React, { useMemo } from 'react';
import { InBodyRecord, MealRecord, Patient } from '../../types';
import {
  calculateDailyNutritionComparison,
} from '../../utils/dailyNutritionComparisonCalculator';
import { DailyMealAiAdviceCard } from './DailyMealAiAdviceCard';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Utensils,
  Clock,
  CheckCircle2,
  AlertCircle,
  Edit3,
  Bell,
  Scale,
  ListOrdered,
  FileText,
  Info,
  Sparkles,
  PlusCircle,
  Camera,
  Trash2,
} from 'lucide-react';

interface DailyMealGuidanceSectionProps {
  patient: Patient;
  meals: MealRecord[];
  calculatedTargetCalories: number | null | undefined;
  effectiveCurrentWeight?: number | null;
  inBodyRecords?: InBodyRecord[];
  todayDateStr: string;
  selectedDateStr: string;
  onSelectDate: (dateStr: string) => void;
  onOpenEditMeal: (meal: MealRecord) => void;
  onConfirmMeal: (mealId: string) => Promise<void>;
  onRequestDeleteMeal?: (meal: MealRecord) => void;
  confirmingId?: string | null;
  onNavigateAllMealsTab?: () => void;
  onNavigateWeeklyAnalysis?: () => void;
  onOpenTextMealModal?: (mealType?: MealRecord['mealType']) => void;
  onOpenPhotoMealModal?: (mealType?: MealRecord['mealType']) => void;
  onOpenCalorieReviewModal?: () => void;
}

// タイムゾーンずれを起こさない日付移動ヘルパー
function shiftDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d + days);
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// 日本語日付表記
function formatJapaneseDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
  const dayName = dayNames[dateObj.getDay()];
  return `${y}年${m}月${d}日 (${dayName})`;
}

export const DailyMealGuidanceSection: React.FC<DailyMealGuidanceSectionProps> = ({
  patient,
  meals,
  calculatedTargetCalories,
  effectiveCurrentWeight,
  inBodyRecords,
  todayDateStr,
  selectedDateStr,
  onSelectDate,
  onOpenEditMeal,
  onConfirmMeal,
  onRequestDeleteMeal,
  confirmingId,
  onNavigateAllMealsTab,
  onNavigateWeeklyAnalysis,
  onOpenTextMealModal,
  onOpenPhotoMealModal,
  onOpenCalorieReviewModal,
}) => {
  const isToday = selectedDateStr === todayDateStr;
  const isFuture = selectedDateStr > todayDateStr;

  // 1日の目標・実績比較および朝・昼・夕・間食の各小計を計算
  const comparison = useMemo(() => {
    return calculateDailyNutritionComparison(
      patient,
      calculatedTargetCalories,
      meals,
      selectedDateStr
    );
  }, [patient, calculatedTargetCalories, meals, selectedDateStr]);

  const breakdown = comparison.breakdown;

  // 指定日の該当患者の食事記録
  const dayMeals = useMemo(() => {
    return meals.filter(
      (m) => m.patientId === patient.id && m.mealDate === selectedDateStr
    );
  }, [meals, patient.id, selectedDateStr]);

  // 食事区分順に並び替え: 朝食 → 昼食 → 夕食 → 間食
  const sortedDayMeals = useMemo(() => {
    const orderMap: Record<string, number> = {
      breakfast: 1,
      lunch: 2,
      dinner: 3,
      snack: 4,
    };
    return [...dayMeals].sort((a, b) => {
      const ordA = orderMap[a.mealType] || 99;
      const ordB = orderMap[b.mealType] || 99;
      if (ordA !== ordB) return ordA - ordB;
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
  }, [dayMeals]);

  // 各食事区分の記録有無
  const hasBreakfast = dayMeals.some((m) => m.mealType === 'breakfast');
  const hasLunch = dayMeals.some((m) => m.mealType === 'lunch');
  const hasDinner = dayMeals.some((m) => m.mealType === 'dinner');
  const hasSnack = dayMeals.some((m) => m.mealType === 'snack');

  // 確認待ち（ai_proposed）および確定済み件数
  const pendingMeals = dayMeals.filter((m) => m.status === 'ai_proposed');
  const confirmedMeals = dayMeals.filter(
    (m) => m.status === 'staff_confirmed' || m.status === 'staff_corrected'
  );
  const pendingCount = pendingMeals.length;
  const confirmedCount = confirmedMeals.length;

  const getMealTypeLabel = (type: string) => {
    switch (type) {
      case 'breakfast': return '朝食';
      case 'lunch': return '昼食';
      case 'dinner': return '夕食';
      case 'snack': return '間食';
      default: return type;
    }
  };

  const getMealTypeBadgeClass = (type: string) => {
    switch (type) {
      case 'breakfast': return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'lunch': return 'bg-blue-50 text-blue-800 border-blue-200';
      case 'dinner': return 'bg-purple-50 text-purple-800 border-purple-200';
      case 'snack': return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      default: return 'bg-slate-50 text-slate-800 border-slate-200';
    }
  };

  const mealSlots: Array<{
    key: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    label: string;
    badgeStyle: string;
    subBg: string;
  }> = [
    { key: 'breakfast', label: '朝食', badgeStyle: 'bg-amber-100 text-amber-900 border-amber-300', subBg: 'bg-amber-50/50 border-amber-100' },
    { key: 'lunch', label: '昼食', badgeStyle: 'bg-blue-100 text-blue-900 border-blue-300', subBg: 'bg-blue-50/50 border-blue-100' },
    { key: 'dinner', label: '夕食', badgeStyle: 'bg-purple-100 text-purple-900 border-purple-300', subBg: 'bg-purple-50/50 border-purple-100' },
    { key: 'snack', label: '間食', badgeStyle: 'bg-emerald-100 text-emerald-900 border-emerald-300', subBg: 'bg-emerald-50/50 border-emerald-100' },
  ];

  return (
    <div className="bg-white p-4 sm:p-5 rounded-2xl border-2 border-slate-200 shadow-xs space-y-4">
      {/* 画面セクション見出し */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-3 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
            <Utensils className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              1日の食事指導・摂取カロリー集計
            </h3>
            <p className="text-[11px] text-slate-500">
              朝・昼・夕・間食の各小計カロリーと1日合計、目標カロリーとの比較をまとめて確認
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {onNavigateWeeklyAnalysis && (
            <button
              type="button"
              onClick={onNavigateWeeklyAnalysis}
              className="px-2.5 py-1 text-xs font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100/70 border border-indigo-200 rounded-lg transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
              title="7日間の推移・カロリー一覧を分析"
            >
              <Calendar className="w-3.5 h-3.5 text-indigo-600" />
              <span>1週間の食事分析</span>
            </button>
          )}
          {onNavigateAllMealsTab && (
            <button
              type="button"
              onClick={onNavigateAllMealsTab}
              className="px-2.5 py-1 text-xs font-bold text-slate-600 hover:text-rose-600 bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
            >
              <span>食事全履歴</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* ① 日付選択バー */}
      <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectDate(shiftDateStr(selectedDateStr, -1))}
            className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
            title="前日へ"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 px-3 py-1 bg-white rounded-lg border border-slate-200 font-bold text-xs sm:text-sm text-slate-900">
            <Calendar className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <span>＜ {formatJapaneseDate(selectedDateStr)} ＞</span>
            {isToday && (
              <span className="text-[10px] bg-rose-50 text-rose-700 px-1.5 py-0.2 rounded font-bold border border-rose-200">
                今日
              </span>
            )}
            {isFuture && (
              <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-medium">
                未来日
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onSelectDate(shiftDateStr(selectedDateStr, 1))}
            className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
            title="翌日へ"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!isToday && (
            <button
              type="button"
              onClick={() => onSelectDate(todayDateStr)}
              className="px-2.5 py-1 text-xs font-bold rounded-lg bg-white border border-slate-300 hover:border-rose-400 text-slate-700 hover:text-rose-600 transition-all cursor-pointer shadow-2xs"
            >
              今日へ戻る
            </button>
          )}

          <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200 text-[11px] text-slate-600">
            <span className="text-[10px] text-slate-400">日付指定:</span>
            <input
              type="date"
              value={selectedDateStr}
              onChange={(e) => {
                if (e.target.value) onSelectDate(e.target.value);
              }}
              className="text-xs text-slate-800 font-medium focus:outline-none cursor-pointer bg-transparent"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {onOpenTextMealModal && (
              <button
                type="button"
                onClick={() => onOpenTextMealModal()}
                className="px-3 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-lg flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs shrink-0"
                title="この日の食事内容をテキスト入力"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>＋食事をテキスト入力</span>
              </button>
            )}

            {onOpenPhotoMealModal && (
              <button
                type="button"
                onClick={() => onOpenPhotoMealModal()}
                className="px-3 py-1.5 text-xs font-bold bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs shrink-0"
                title="食事写真を撮影・選択してAI栄養推定"
              >
                <Camera className="w-3.5 h-3.5 text-rose-600" />
                <span>＋写真からAI解析</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ② 朝食・昼食・夕食・間食の小計カード */}
      <div className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <Utensils className="w-3.5 h-3.5 text-rose-600" />
            <span>食事区分別の小計（朝食・昼食・夕食・間食）</span>
          </span>
          <span className="text-[11px] text-slate-500">
            登録件数: <strong className="text-slate-800">{dayMeals.length}件</strong>
            （確定: <strong className="text-emerald-700">{confirmedCount}件</strong> / 確認待ち: <strong className={pendingCount > 0 ? 'text-amber-700' : 'text-slate-600'}>{pendingCount}件</strong>）
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {mealSlots.map((slot) => {
            const sub = breakdown?.subtotals[slot.key];
            const hasData = sub && sub.hasRecords;
            const isConfirmed = sub && sub.status === 'confirmed';
            const isPending = sub && sub.status === 'pending';
            const isMixed = sub && sub.status === 'mixed';

            return (
              <div
                key={slot.key}
                className={`p-3 rounded-xl border transition-all flex flex-col justify-between ${
                  hasData
                    ? isConfirmed
                      ? 'bg-white border-slate-200 shadow-2xs'
                      : 'bg-amber-50/40 border-amber-300 shadow-2xs'
                    : 'bg-slate-50/80 border-dashed border-slate-200 text-slate-400'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${slot.badgeStyle}`}>
                      {slot.label}
                    </span>
                    {hasData ? (
                      isConfirmed ? (
                        <span className="text-[9px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200 flex items-center gap-0.5">
                          <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                          確定済 ({sub.count}品)
                        </span>
                      ) : isPending ? (
                        <span className="text-[9px] font-bold text-amber-900 bg-amber-100 px-1.5 py-0.2 rounded border border-amber-300 flex items-center gap-0.5">
                          <Bell className="w-2.5 h-2.5 text-amber-600" />
                          確認待ち ({sub.count}品)
                        </span>
                      ) : (
                        <span className="text-[9px] font-bold text-amber-800 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                          一部未確定 ({sub.count}品)
                        </span>
                      )
                    ) : (
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-slate-400">未記録</span>
                        {onOpenTextMealModal && (
                          <button
                            type="button"
                            onClick={() => onOpenTextMealModal(slot.key)}
                            className="text-[9px] font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-1.5 py-0.2 rounded border border-rose-200 transition-colors cursor-pointer"
                            title={`${slot.label}をテキスト入力`}
                          >
                            ＋入力
                          </button>
                        )}
                        {onOpenPhotoMealModal && (
                          <button
                            type="button"
                            onClick={() => onOpenPhotoMealModal(slot.key)}
                            className="text-[9px] font-bold text-rose-700 hover:text-rose-800 bg-white hover:bg-rose-50 px-1.5 py-0.2 rounded border border-rose-300 transition-colors cursor-pointer flex items-center gap-0.5"
                            title={`${slot.label}の写真をAI解析`}
                          >
                            <Camera className="w-2.5 h-2.5 text-rose-600" />
                            <span>写真</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 小計カロリー */}
                  <div className="py-2">
                    <div className="flex items-baseline justify-between">
                      <span className="text-[10px] text-slate-500">小計カロリー</span>
                      <span className="text-sm font-bold text-slate-900">
                        {hasData
                          ? sub.calories > 0
                            ? `${sub.calories} kcal`
                            : isPending
                            ? '未算定'
                            : '0 kcal'
                          : '—'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 登録品目名 */}
                <div className="pt-1.5 border-t border-slate-100 text-[10px] text-slate-500">
                  <span className="font-semibold text-slate-600 block">品目:</span>
                  <span className="truncate block" title={sub?.mealNames.join('、') || 'なし'}>
                    {sub && sub.mealNames.length > 0 ? sub.mealNames.join('、') : '—'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* 状態ステータス概要 */}
        {dayMeals.length === 0 ? (
          <div className="p-2.5 bg-white rounded-lg border border-slate-200 text-center text-xs text-slate-500">
            この日の食事記録はありません（未記録のため実績値は 0 kcal ではなく「—」として扱われます）。
          </div>
        ) : (
          <div className="flex items-center justify-between text-xs text-slate-600 bg-white p-2.5 rounded-lg border border-slate-200 flex-wrap gap-2">
            <div className="flex items-center gap-3">
              <span>全記録: <strong className="text-slate-900">{dayMeals.length}件</strong></span>
              <span>確定済み: <strong className="text-emerald-700">{confirmedCount}件</strong></span>
              <span>確認待ち: <strong className={pendingCount > 0 ? 'text-amber-700' : 'text-slate-600'}>{pendingCount}件</strong></span>
            </div>
            {pendingCount > 0 ? (
              <span className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md font-medium">
                ※確認待ちがあるため確定集計は保留中です（確定ボタンで即時反映）
              </span>
            ) : (
              <span className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md font-medium">
                ✓ すべて確定済み（1日の集計に全反映中）
              </span>
            )}
          </div>
        )}
      </div>

      {/* 確認待ちへの目立つ導線（その日に確認待ちがある場合） */}
      {pendingCount > 0 && (
        <div className="bg-amber-50 border-2 border-amber-300 p-3 rounded-xl flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-600 shrink-0" />
            <div>
              <span className="font-bold text-amber-950 block">
                この日の食事にスタッフ確認待ちが {pendingCount}件 あります
              </span>
              <span className="text-[11px] text-amber-800">
                スタッフが内容（食品名・分量・カロリー）を確認して確定するまで集計には反映されません。下の食事一覧から「確認・修正して確定」または「この内容で確定」を押してください。
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ③ 目標カロリーへの評価（適正・不足・超過・途中経過） */}
      {(() => {
        const confirmedHasB = confirmedMeals.some((m) => m.mealType === 'breakfast');
        const confirmedHasL = confirmedMeals.some((m) => m.mealType === 'lunch');
        const confirmedHasD = confirmedMeals.some((m) => m.mealType === 'dinner');
        const isProgressPartial =
          dayMeals.length > 0 &&
          (pendingCount > 0 || !confirmedHasB || !confirmedHasL || !confirmedHasD);

        const targetVal = comparison.calorie.targetValue;
        const diffVal = comparison.calorie.diffValue;
        let evalLabel: '適正' | '不足' | '超過' | null = null;
        let evalBadgeClass = 'bg-slate-100 text-slate-600 border-slate-200';
        if (
          comparison.calorie.actualStatus === 'recorded' &&
          targetVal != null &&
          diffVal != null
        ) {
          const tolerance = Math.max(100, Math.round(targetVal * 0.1));
          if (Math.abs(diffVal) <= tolerance) {
            evalLabel = '適正';
            evalBadgeClass = 'bg-emerald-50 text-emerald-800 border-emerald-200';
          } else if (diffVal < 0) {
            evalLabel = '不足';
            evalBadgeClass = 'bg-blue-50 text-blue-800 border-blue-200';
          } else {
            evalLabel = '超過';
            evalBadgeClass = 'bg-rose-50 text-rose-800 border-rose-200';
          }
        }

        return (
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 flex-wrap gap-2">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Scale className="w-3.5 h-3.5 text-rose-500" />
                目標カロリーへの評価（1日の総摂取カロリー）
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {isProgressPartial && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                    途中経過
                  </span>
                )}
                {evalLabel ? (
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${evalBadgeClass}`}>
                    判定: {evalLabel}
                  </span>
                ) : (
                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                    {comparison.calorie.actualStatus === 'no_records'
                      ? '未記録'
                      : comparison.calorie.actualStatus === 'ai_proposed_only'
                      ? '確認待ち'
                      : '目標未設定'}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center text-xs pt-0.5">
              <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                <span className="text-[10px] text-slate-500 block mb-0.5 font-medium">目標カロリー</span>
                <span className="text-sm sm:text-base font-bold text-slate-800 block">
                  {comparison.calorie.formattedTarget}
                </span>
              </div>

              <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                <span className="text-[10px] text-slate-500 block mb-0.5 font-medium">現在の摂取カロリー</span>
                <span className="text-sm sm:text-base font-bold text-slate-900 block">
                  {comparison.calorie.formattedActual}
                </span>
              </div>

              <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                <span className="text-[10px] text-slate-500 block mb-0.5 font-medium">目標との差 (現在−目標)</span>
                <span className="text-sm sm:text-base font-bold text-slate-900 block">
                  {comparison.calorie.formattedDiff}
                </span>
              </div>
            </div>

            <div className="text-[10px] text-slate-500 space-y-0.5 pt-0.5">
              {comparison.calorie.actualStatus === 'no_records' && (
                <p>※食事記録が存在しないため実績は「—」です（0 kcal扱いなし）。</p>
              )}
              {comparison.calorie.actualStatus === 'ai_proposed_only' && (
                <p>※未確定の食事記録があるため、確定するまで摂取カロリー集計は「—」（途中経過）です。</p>
              )}
              {comparison.calorie.actualStatus === 'recorded' && (
                <p>
                  {isProgressPartial
                    ? '※確定済みの食事記録のみの途中経過です（未記録の食事区分または確認待ちがあります）。'
                    : '※確定済み食事記録に基づく1日合計です。'}
                </p>
              )}
            </div>
          </div>
        );
      })()}

      {/* ④ 毎日のAI食事アドバイス（統一評価方針） */}
      <DailyMealAiAdviceCard
        patient={patient}
        meals={meals}
        calculatedTargetCalories={calculatedTargetCalories}
        selectedDateStr={selectedDateStr}
        effectiveCurrentWeight={effectiveCurrentWeight}
        inBodyRecords={inBodyRecords}
        onOpenCalorieReviewModal={onOpenCalorieReviewModal}
      />

      {/* ⑥ 食事記録一覧 (朝食 → 昼食 → 夕食 → 間食 の順) */}
      <div className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <ListOrdered className="w-3.5 h-3.5 text-slate-600" />
            本日の食事記録一覧 ({sortedDayMeals.length}件)
          </span>
          <span className="text-[10px] text-slate-400">朝食・昼食・夕食・間食 順</span>
        </div>

        {sortedDayMeals.length === 0 ? (
          <div className="p-6 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
            {formatJapaneseDate(selectedDateStr)} の食事記録はありません。
          </div>
        ) : (
          <div className="space-y-2.5">
            {sortedDayMeals.map((m) => {
              const isUncalculated =
                m.calories === 0 &&
                m.protein === 0 &&
                m.fat === 0 &&
                m.carbs === 0;

              return (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-xl border space-y-2.5 transition-all ${
                    m.status === 'ai_proposed'
                      ? 'bg-amber-50/20 border-amber-300'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  {/* ヘッダー: 食事区分、食事名、登録日時、ステータス */}
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${getMealTypeBadgeClass(
                            m.mealType
                          )}`}
                        >
                          {getMealTypeLabel(m.mealType)}
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-slate-900">
                          {m.mealName}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
                        <span className="flex items-center gap-0.5">
                          <Clock className="w-3 h-3 text-slate-400" />
                          登録日時: {m.createdAt}
                        </span>
                        <span>食事日: {m.mealDate}</span>
                      </div>
                    </div>

                    {/* ステータスバッジ */}
                    {m.status === 'staff_confirmed' ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                        スタッフ確認済み
                      </span>
                    ) : m.status === 'staff_corrected' ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-blue-500" />
                        スタッフ修正済み
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                        <Bell className="w-3 h-3 text-amber-600" />
                        未確認（確認待ち）
                      </span>
                    )}
                  </div>

                  {/* 補足メモ・分量 */}
                  {m.description && (
                    <div className="text-[11px] text-slate-600 bg-slate-50/80 p-2 rounded-lg border border-slate-100 flex items-start gap-1.5 whitespace-pre-wrap">
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span>{m.description}</span>
                    </div>
                  )}

                  {/* 栄養値（未算定安全表示 vs 算定値） */}
                  {isUncalculated ? (
                    <div className="bg-amber-50 p-2 rounded-lg border border-amber-200 text-xs text-amber-900 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-semibold text-[11px]">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        栄養値：未算定（スタッフ確認・算定待ち）
                      </span>
                      <span className="text-[10px] text-amber-700 font-medium">
                        ※0 kcal等の実績値として扱われません
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {m.status === 'ai_proposed' && (
                        <div className="text-[10px] font-semibold text-amber-800 flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-amber-600" />
                          <span>推定値（未確認のため1日合計・AIアドバイスには未反映）</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-xs bg-slate-50/80 px-3 py-2 rounded-lg border border-slate-100">
                        <span className="text-[11px] text-slate-500 font-medium">摂取カロリー</span>
                        <span className="font-bold text-slate-900">{m.calories} kcal</span>
                      </div>
                    </div>
                  )}

                  {/* スタッフ確定・修正履歴カード（確定者・確定日時・修正理由・元の値） */}
                  {m.staffCorrection && (
                    <div className="text-[10px] bg-slate-50 p-2 rounded-lg border border-slate-200 text-slate-700 space-y-1">
                      <div className="flex justify-between items-baseline font-semibold">
                        <span>確定者: {m.staffCorrection.staffName || '担当スタッフ'}</span>
                        <span className="text-slate-500">
                          {m.staffCorrection.confirmedAt
                            ? new Date(m.staffCorrection.confirmedAt).toLocaleDateString('ja-JP', {
                                year: 'numeric',
                                month: 'short',
                                day: 'numeric',
                              })
                            : ''}{' '}
                          確定
                        </span>
                      </div>
                      {m.staffCorrection.correctionReason && (
                        <div className="text-slate-800">
                          <strong>スタッフメモ / 修正理由: </strong>
                          {m.staffCorrection.correctionReason}
                        </div>
                      )}
                      {m.staffCorrection.originalValue && (
                        <div className="text-slate-500 text-[9px] pt-0.5 border-t border-slate-200/50 flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
                          <span>
                            元の値: {m.staffCorrection.originalValue.calories ?? '—'} kcal
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* アクションボタンバー */}
                  <div className="pt-1 flex items-center justify-end gap-2 border-t border-slate-100 flex-wrap">
                    {onRequestDeleteMeal && (
                      <button
                        type="button"
                        onClick={() => onRequestDeleteMeal(m)}
                        className="px-2.5 py-1.5 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1 transition-all cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        削除
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenEditMeal(m)}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs transition-all cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      {m.status === 'ai_proposed'
                        ? isUncalculated
                          ? '確認・算定する'
                          : '確認・修正して確定'
                        : '再編集・再修正'}
                    </button>

                    {m.status === 'ai_proposed' && !isUncalculated && m.calories > 0 && (
                      <button
                        type="button"
                        disabled={confirmingId === m.id}
                        onClick={() => onConfirmMeal(m.id)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs transition-all cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {confirmingId === m.id ? '確定中...' : 'この内容で確定'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ⑦ スタッフが確認すべきポイント（事実情報のみ・AI主観評価0） */}
      <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1.5">
        <span className="font-bold text-slate-800 flex items-center gap-1 text-[11px]">
          <Info className="w-3.5 h-3.5 text-slate-500" />
          本日の指導・確認ファクト（客観的事実情報）
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-600 pt-0.5">
          <div>
            食事区分: <strong className="text-slate-800">{hasBreakfast ? '朝食あり' : '朝食なし'} / {hasLunch ? '昼食あり' : '昼食なし'}</strong>
          </div>
          <div>
            夕食・間食: <strong className="text-slate-800">{hasDinner ? '夕食あり' : '夕食なし'} / {hasSnack ? '間食あり' : '間食なし'}</strong>
          </div>
          <div>
            確定状況: <strong className="text-slate-800">確定{confirmedCount}件 / 未確{pendingCount}件</strong>
          </div>
          <div>
            目標設定: <strong className="text-slate-800">{comparison.calorie.targetStatus === 'calculable' ? '目標値設定済' : '目標値未設定'}</strong>
          </div>
        </div>
        <p className="text-[10px] text-slate-400 leading-relaxed">
          ※上記は登録データに基づく客観的事実情報です。過不足の判定や医学的・指導的アドバイスはスタッフの臨床判断により行ってください。
        </p>
      </div>
    </div>
  );
};
