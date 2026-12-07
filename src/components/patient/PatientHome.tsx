import React, { useMemo } from 'react';
import {
  Patient,
  MealRecord,
  WeeklyGoal,
  BodyMeasurement,
  InBodyRecord,
  GENETIC_TYPE_OPTIONS,
} from '../../types';
import {
  Calendar,
  Target,
  Scale,
  Utensils,
  Plus,
  Activity,
  ArrowRight,
  Clock,
  Info,
  CheckCircle2,
  Dna,
} from 'lucide-react';
import { calculateLogicalTargetCalories } from '../../utils/calorieTargetCalculator';
import { calculateDailyNutritionComparison } from '../../utils/dailyNutritionComparisonCalculator';
import {
  parseDateToYMD,
  getCalendarDaysDiff,
} from '../../utils/weightComparisonCalculator';

interface PatientHomeProps {
  patient: Patient;
  meals: MealRecord[];
  inBodyRecords: InBodyRecord[];
  weeklyGoals: WeeklyGoal[];
  latestMeasurement?: BodyMeasurement;
  onNavigateTab: (tab: any) => void;
}

export const PatientHome: React.FC<PatientHomeProps> = ({
  patient,
  meals,
  inBodyRecords,
  onNavigateTab,
}) => {
  const todayDateStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  // 1. 最新のInBody測定から体重を取得
  const sortedInBodyDesc = useMemo(() => {
    return [...inBodyRecords]
      .filter((r) => r.weight != null && typeof r.weight === 'number' && r.weight > 0)
      .sort((a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime());
  }, [inBodyRecords]);

  const latestInBodyWeight = sortedInBodyDesc[0]?.weight ?? null;
  const currentWeightExplicit = patient.profile?.currentWeight;
  const effectiveWeight: number | null =
    currentWeightExplicit !== undefined
      ? currentWeightExplicit
      : (latestInBodyWeight ?? patient.profile?.initialWeight ?? null);
  const initialWeight: number | null = patient.profile?.initialWeight ?? null;
  const targetWeight: number | null =
    patient.profile?.targetWeight ?? patient.goal?.targetWeight ?? null;

  // 2. ① 4ヶ月ダイエット進捗（コース進捗・週数・体重変化・目標残り）
  const courseProgress = useMemo(() => {
    const parsedStart = parseDateToYMD(patient.programStartDate);
    if (!parsedStart) {
      return {
        weekRatioText: '16週間中 — 週',
        currentWeekText: '未設定',
        progressRateText: '未計算',
        progressPercent: null,
      };
    }

    const diffDays = getCalendarDaysDiff(parsedStart.ymd, todayDateStr);
    if (diffDays === null) {
      return {
        weekRatioText: '16週間中 — 週',
        currentWeekText: '未設定',
        progressRateText: '未計算',
        progressPercent: null,
      };
    }

    if (diffDays < 0) {
      return {
        weekRatioText: 'コース開始前',
        currentWeekText: '開始前',
        progressRateText: '0.0%',
        progressPercent: 0,
      };
    }

    const rawWeek = Math.floor(diffDays / 7);
    const currentWeek = Math.min(16, Math.max(0, rawWeek));
    const isCompleted = diffDays > 118;

    if (isCompleted) {
      return {
        weekRatioText: '16週終了 / 16週',
        currentWeekText: '16週修了',
        progressRateText: '100.0%',
        progressPercent: 100,
      };
    }

    const percent = Math.min(100, Math.max(0, Math.round((currentWeek / 16) * 1000) / 10));
    return {
      weekRatioText: `${currentWeek}週目 / 16週`,
      currentWeekText: `${currentWeek}週目`,
      progressRateText: `${percent.toFixed(1)}%`,
      progressPercent: percent,
    };
  }, [patient.programStartDate, todayDateStr]);

  // 体重変化量 (開始体重 − 現在体重)
  const weightChange = useMemo(() => {
    if (initialWeight == null || effectiveWeight == null) {
      return { changeText: '—', remainingText: '—' };
    }

    const diff = Math.round((effectiveWeight - initialWeight) * 10) / 10;
    let changeText = '±0.0kg';
    if (diff < 0) {
      changeText = `${Math.abs(diff).toFixed(1)}kg減`;
    } else if (diff > 0) {
      changeText = `＋${diff.toFixed(1)}kg増`;
    }

    let remainingText = '—';
    if (targetWeight != null) {
      const remDiff = Math.round((effectiveWeight - targetWeight) * 10) / 10;
      if (remDiff > 0) {
        remainingText = `目標まであと ${remDiff.toFixed(1)}kg`;
      } else if (remDiff === 0) {
        remainingText = '目標到達 (0.0kg)';
      } else {
        remainingText = `目標達成 (目標より${Math.abs(remDiff).toFixed(1)}kg下回る)`;
      }
    }

    return { changeText, remainingText };
  }, [initialWeight, effectiveWeight, targetWeight]);

  // 3. ② 今日の目標（目標カロリー：目標体重 × 34 ロジカルダイエット方式）
  const calculatedTargetCalories = useMemo(() => {
    return calculateLogicalTargetCalories(targetWeight);
  }, [targetWeight]);

  const nutritionComparison = useMemo(() => {
    return calculateDailyNutritionComparison(
      patient,
      calculatedTargetCalories,
      meals,
      todayDateStr
    );
  }, [patient, calculatedTargetCalories, meals, todayDateStr]);

  const isTargetCalculable = nutritionComparison.calorie.targetStatus === 'calculable';

  // 4. ③ 今日の食事記録（朝食・昼食・夕食・間食 ＆ 確定実績集計）
  const todayMeals = useMemo(() => {
    return meals.filter((m) => m.mealDate === todayDateStr);
  }, [meals, todayDateStr]);

  const confirmedTodayMeals = useMemo(() => {
    return todayMeals.filter(
      (m) => m.status === 'staff_confirmed' || m.status === 'staff_corrected'
    );
  }, [todayMeals]);

  const hasConfirmedMeals = confirmedTodayMeals.length > 0;
  const confirmedTotals = useMemo(() => {
    return confirmedTodayMeals.reduce(
      (acc, cur) => ({
        calories: acc.calories + (cur.calories || 0),
        protein: acc.protein + (cur.protein || 0),
        fat: acc.fat + (cur.fat || 0),
        carbs: acc.carbs + (cur.carbs || 0),
      }),
      { calories: 0, protein: 0, fat: 0, carbs: 0 }
    );
  }, [confirmedTodayMeals]);

  const mealCategories = [
    { type: 'breakfast', label: '朝食' },
    { type: 'lunch', label: '昼食' },
    { type: 'dinner', label: '夕食' },
    { type: 'snack', label: '間食' },
  ] as const;

  // 5. ④ 最近の体重変化（InBody直近2回の変化）
  const inBodyChangeInfo = useMemo(() => {
    const validInBodyAsc = inBodyRecords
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

    if (validInBodyAsc.length === 0) {
      return {
        hasData: false,
        isSingle: false,
        prevWeight: null,
        prevDate: null,
        latestWeight: null,
        latestDate: null,
        diffText: '未測定',
      };
    }

    if (validInBodyAsc.length === 1) {
      const single = validInBodyAsc[0];
      return {
        hasData: true,
        isSingle: true,
        prevWeight: null,
        prevDate: null,
        latestWeight: `${single.weight!.toFixed(1)}kg`,
        latestDate: single.measuredAt.split(' ')[0],
        diffText: '次回の測定で変化を確認できます',
      };
    }

    const prev = validInBodyAsc[validInBodyAsc.length - 2];
    const latest = validInBodyAsc[validInBodyAsc.length - 1];
    const diff = Math.round((latest.weight! - prev.weight!) * 10) / 10;
    let diffText = '0.0kg';
    if (diff < 0) {
      diffText = `−${Math.abs(diff).toFixed(1)}kg`;
    } else if (diff > 0) {
      diffText = `＋${diff.toFixed(1)}kg`;
    }

    return {
      hasData: true,
      isSingle: false,
      prevWeight: `${prev.weight!.toFixed(1)}kg`,
      prevDate: prev.measuredAt.split(' ')[0],
      latestWeight: `${latest.weight!.toFixed(1)}kg`,
      latestDate: latest.measuredAt.split(' ')[0],
      diffText,
    };
  }, [inBodyRecords]);

  return (
    <div className="space-y-4 pb-20 text-slate-800">
      {/* 画面トップ：最重要導線「今日の食事を記録する」ボタン */}
      <div className="bg-white p-3.5 rounded-2xl border border-rose-200 shadow-xs flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Utensils className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-bold text-slate-900 block">
              毎日の食事を記録しましょう
            </span>
            <span className="text-[10px] text-slate-500 block">
              送信後、スタッフが確認・栄養算定を行います
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('meal')}
          className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-1 shrink-0 shadow-xs cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>記録する</span>
        </button>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ① 4ヶ月ダイエット進捗 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        {/* ヘッダー */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                ① 4ヶ月ダイエット進捗
              </h3>
              <span className="text-[10px] text-slate-400 block">
                プログラムの現在位置と体重推移
              </span>
            </div>
          </div>

          <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200">
            {courseProgress.weekRatioText}
          </span>
        </div>

        {/* コース進捗バー */}
        {courseProgress.progressPercent !== null && (
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-slate-700">コース進行度</span>
              <span className="text-rose-600">{courseProgress.progressRateText}</span>
            </div>
            <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-rose-500 to-rose-600 rounded-full transition-all duration-500"
                style={{ width: `${courseProgress.progressPercent}%` }}
              />
            </div>
            <div className="flex justify-between text-[9px] text-slate-400">
              <span>開始 (0週)</span>
              <span>8週 (中間)</span>
              <span>16週 (完了)</span>
            </div>
          </div>
        )}

        {/* 体重フロー（開始 → 現在 → 目標） */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-medium">開始体重</span>
            <span className="text-xs sm:text-sm font-bold text-slate-800 block mt-0.5">
              {initialWeight != null ? `${initialWeight.toFixed(1)}kg` : '未設定'}
            </span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-medium">現在体重</span>
            <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
              {effectiveWeight != null ? `${effectiveWeight.toFixed(1)}kg` : '未測定'}
            </span>
          </div>

          <div className="bg-rose-50/50 p-2.5 rounded-xl border border-rose-100">
            <span className="text-[10px] text-rose-500 block font-medium">目標体重</span>
            <span className="text-xs sm:text-sm font-bold text-rose-700 block mt-0.5">
              {targetWeight != null ? `${targetWeight.toFixed(1)}kg` : '未設定'}
            </span>
          </div>
        </div>

        {/* 変化量と目標残り */}
        <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-slate-100">
          <div className="bg-slate-50 p-2 rounded-xl border border-slate-100 flex items-center justify-between">
            <span className="text-[10px] text-slate-500">これまでの変化:</span>
            <span className="font-bold text-slate-900 text-xs sm:text-sm">
              {weightChange.changeText}
            </span>
          </div>

          <div className="bg-slate-50 p-2 rounded-xl border border-slate-100 flex items-center justify-between">
            <span className="text-[10px] text-slate-500">目標まで:</span>
            <span className="font-bold text-slate-900 text-xs sm:text-sm">
              {weightChange.remainingText}
            </span>
          </div>
        </div>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ② 今日の目標 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Target className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                ② 今日の目標
              </h3>
              <span className="text-[10px] text-slate-400 block">
                スタッフ設定・1日の推奨摂取目安
              </span>
            </div>
          </div>
        </div>

        {isTargetCalculable ? (
          <div className="space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
              {/* カロリー */}
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-500 block font-medium">
                  目標エネルギー
                </span>
                <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
                  {nutritionComparison.calorie.targetValue?.toLocaleString()} kcal
                </span>
              </div>

              {/* タンパク質 */}
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-500 block font-medium">
                  タンパク質 (P)
                </span>
                <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
                  {nutritionComparison.protein.targetValue?.toFixed(1)} g
                </span>
              </div>

              {/* 脂質 */}
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-500 block font-medium">
                  脂質 (F)
                </span>
                <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
                  {nutritionComparison.fat.targetValue?.toFixed(1)} g
                </span>
              </div>

              {/* 炭水化物 */}
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-500 block font-medium">
                  炭水化物 (C)
                </span>
                <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
                  {nutritionComparison.carbs.targetValue?.toFixed(1)} g
                </span>
              </div>
            </div>

            {/* 遺伝子検査結果に基づく体質アドバイス（スタッフ登録済みの場合のみ） */}
            {patient.profile?.geneticTest?.status === 'tested' && (
              <div className="bg-indigo-50/60 p-2.5 rounded-xl border border-indigo-100 flex items-start gap-2 text-[11px] text-indigo-950">
                <Dna className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-bold flex items-center gap-1.5 flex-wrap">
                    <span>体質タイプ:</span>
                    <span className="text-indigo-700">
                      {GENETIC_TYPE_OPTIONS.find((opt) => opt.value === patient.profile?.geneticTest?.type)?.shortLabel ||
                        patient.profile?.geneticTest?.type}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-600 leading-tight">
                    {GENETIC_TYPE_OPTIONS.find((opt) => opt.value === patient.profile?.geneticTest?.type)?.description}
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-center text-xs text-slate-500">
            現在、目標値を計算できません（基本プロファイル登録後に表示されます）
          </div>
        )}
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ③ 今日の食事記録 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Utensils className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                ③ 今日の食事記録
              </h3>
              <span className="text-[10px] text-slate-400 block">
                朝食・昼食・夕食・間食の記録状況
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('meal')}
            className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-0.5"
          >
            <span>記録画面へ</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        {/* 1. 今日の栄養実績（確定済みのみ集計） */}
        <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800">今日の実績 (確定済み)</span>
            <span className="text-[10px] text-slate-400">
              ※スタッフ確認済みデータのみ
            </span>
          </div>

          {hasConfirmedMeals ? (
            <div className="space-y-2 text-xs">
              <div className="bg-white p-2.5 rounded-lg border border-slate-200/70 flex items-center justify-between">
                <span className="text-slate-600 text-[11px]">エネルギー:</span>
                <span className="font-bold text-slate-900 text-xs sm:text-sm">
                  {Math.round(confirmedTotals.calories).toLocaleString()} /{' '}
                  {nutritionComparison.calorie.targetValue
                    ? `${nutritionComparison.calorie.targetValue.toLocaleString()} kcal`
                    : '—'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 text-center bg-white p-2 rounded-lg border border-slate-200/70 text-[11px]">
                <div>
                  <span className="text-[9px] text-slate-400 block">タンパク質 (P)</span>
                  <span className="font-bold text-slate-800 block mt-0.5">
                    {confirmedTotals.protein.toFixed(1)}g
                  </span>
                  <span className="text-[9px] text-slate-400 block">
                    目標: {nutritionComparison.protein.targetValue?.toFixed(1) ?? '—'}g
                  </span>
                </div>
                <div>
                  <span className="text-[9px] text-slate-400 block">脂質 (F)</span>
                  <span className="font-bold text-slate-800 block mt-0.5">
                    {confirmedTotals.fat.toFixed(1)}g
                  </span>
                  <span className="text-[9px] text-slate-400 block">
                    目標: {nutritionComparison.fat.targetValue?.toFixed(1) ?? '—'}g
                  </span>
                </div>
                <div>
                  <span className="text-[9px] text-slate-400 block">炭水化物 (C)</span>
                  <span className="font-bold text-slate-800 block mt-0.5">
                    {confirmedTotals.carbs.toFixed(1)}g
                  </span>
                  <span className="text-[9px] text-slate-400 block">
                    目標: {nutritionComparison.carbs.targetValue?.toFixed(1) ?? '—'}g
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3 bg-white rounded-lg border border-slate-200/60 text-center">
              <span className="text-xs text-slate-500 font-medium block">
                まだ確定した食事記録がありません
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                食事を記録すると、スタッフ確認後に正式な実績として集計されます。
              </span>
            </div>
          )}
        </div>

        {/* 2. 食事区分ごとの本日の記録一覧 */}
        <div className="space-y-2">
          {mealCategories.map((cat) => {
            const catMeals = todayMeals.filter((m) => m.mealType === cat.type);
            const isUnrecorded = catMeals.length === 0;

            return (
              <div
                key={cat.type}
                className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                    <span>{cat.label}</span>
                  </div>

                  {isUnrecorded ? (
                    <span className="text-[10px] font-medium text-slate-400 bg-slate-200/60 px-2 py-0.5 rounded-md">
                      未記録
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-500">
                      {catMeals.length} 件記録
                    </span>
                  )}
                </div>

                {isUnrecorded ? (
                  <div className="flex items-center justify-between pt-1 text-slate-400 text-[11px]">
                    <span>記録がありません</span>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('meal')}
                      className="text-[10px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" />
                      <span>記録する</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5 pt-0.5">
                    {catMeals.map((m) => {
                      const isPending = m.status === 'ai_proposed';
                      const isConfirmed =
                        m.status === 'staff_confirmed' || m.status === 'staff_corrected';

                      return (
                        <div
                          key={m.id}
                          className="bg-white p-2 rounded-lg border border-slate-200/60 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="text-xs font-bold text-slate-800 block truncate">
                              {m.mealName}
                            </span>
                            {isConfirmed ? (
                              <span className="text-[10px] text-emerald-700 font-semibold block mt-0.5">
                                {Math.round(m.calories)} kcal (P {m.protein}g / F {m.fat}g / C {m.carbs}g)
                              </span>
                            ) : (
                              <span className="text-[10px] text-amber-700 block mt-0.5">
                                スタッフ栄養算定中
                              </span>
                            )}
                          </div>

                          <div className="shrink-0">
                            {isPending ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-0.5">
                                <Clock className="w-2.5 h-2.5" />
                                <span>スタッフ確認待ち</span>
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-0.5">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                <span>確認済み</span>
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ④ 最近の体重変化 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                ④ 最近の体重変化
              </h3>
              <span className="text-[10px] text-slate-400 block">
                InBody測定の推移
              </span>
            </div>
          </div>
        </div>

        {inBodyChangeInfo.hasData ? (
          inBodyChangeInfo.isSingle ? (
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-1.5 text-center text-xs">
              <div className="text-slate-500">初回測定: {inBodyChangeInfo.latestDate}</div>
              <div className="text-base sm:text-lg font-bold text-slate-900">
                {inBodyChangeInfo.latestWeight}
              </div>
              <div className="text-[10px] text-slate-400">
                次回の測定で変化を確認できます
              </div>
            </div>
          ) : (
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-2">
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                {/* 前回 */}
                <div className="p-2 bg-white rounded-lg border border-slate-200/70">
                  <span className="text-[9px] text-slate-400 block">
                    前回 ({inBodyChangeInfo.prevDate})
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-700 block mt-0.5">
                    {inBodyChangeInfo.prevWeight}
                  </span>
                </div>

                {/* 今回 */}
                <div className="p-2 bg-white rounded-lg border border-slate-200/70">
                  <span className="text-[9px] text-slate-400 block">
                    今回 ({inBodyChangeInfo.latestDate})
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
                    {inBodyChangeInfo.latestWeight}
                  </span>
                </div>

                {/* 変化 */}
                <div className="p-2 bg-white rounded-lg border border-slate-200/70">
                  <span className="text-[9px] text-slate-400 block">変化量</span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 block mt-0.5">
                    {inBodyChangeInfo.diffText}
                  </span>
                </div>
              </div>

              {/* 開始時からの変化量 & 目標体重との差 */}
              {(initialWeight != null || targetWeight != null) && (
                <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-600 px-1">
                  {initialWeight != null && effectiveWeight != null && (
                    <span>
                      開始時比: <strong className={effectiveWeight - initialWeight <= 0 ? 'text-emerald-700' : 'text-amber-700'}>
                        {effectiveWeight - initialWeight <= 0 ? '' : '+'}{(effectiveWeight - initialWeight).toFixed(1)}kg
                      </strong>
                    </span>
                  )}
                  {targetWeight != null && effectiveWeight != null && (
                    <span>
                      目標まで: <strong className="text-rose-600">
                        {effectiveWeight <= targetWeight
                          ? '達成！'
                          : `あと ${(effectiveWeight - targetWeight).toFixed(1)}kg`}
                      </strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          )
        ) : (
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-center text-xs text-slate-500">
            まだInBody測定記録がありません（整骨院での測定後に反映されます）
          </div>
        )}
      </div>

      {/* ━━━━━━━━━━━━━━━━━━ ⑤ 食事記録への導線 ━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-gradient-to-br from-rose-500 to-rose-600 rounded-2xl p-4 text-white shadow-xs space-y-3">
        <div className="flex items-center gap-2">
          <Utensils className="w-5 h-5 text-rose-100" />
          <h3 className="text-sm font-bold text-white">
            ⑤ 今日の食事を記録する
          </h3>
        </div>

        <p className="text-xs text-rose-100 leading-relaxed">
          朝食・昼食・夕食・間食の内容をテキストで詳しくご記入ください。送信された内容はスタッフが確認し、正確なカロリーとPFC（タンパク質・脂質・炭水化物）を算定します。
        </p>

        <button
          type="button"
          onClick={() => onNavigateTab('meal')}
          className="w-full py-3 px-4 bg-white hover:bg-rose-50 active:scale-[0.99] text-rose-700 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4 text-rose-600" />
          <span>食事記録画面を開く</span>
        </button>
      </div>
    </div>
  );
};
