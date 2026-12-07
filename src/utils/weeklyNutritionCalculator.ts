import type { MealRecord, Patient, InBodyRecord } from '../types';
import {
  calculateDailyNutritionComparison,
  formatNutritionCalories,
  formatNutritionGrams,
  formatNutritionDiff,
} from './dailyNutritionComparisonCalculator';

/**
 * 7日間のうち1日分の分析データ
 */
export interface WeeklyMealDayItem {
  dateStr: string; // YYYY-MM-DD
  dayOfWeek: string; // '日' | '月' | ...
  formattedDate: string; // '10/2 (金)'
  isToday: boolean;
  isFuture: boolean;
  mealCount: number;
  hasBreakfast: boolean;
  hasLunch: boolean;
  hasDinner: boolean;
  hasSnack: boolean;
  confirmedCount: number;
  pendingCount: number;
  dayStatus: 'recorded' | 'pending_only' | 'no_records';
  dayStatusText: string; // '確定あり' | '確認待ちのみ' | '未記録'
  // 確定済み食事の合計値（確定食事が0件の場合はnull）
  calories: number | null;
  formattedCalories: string; // 例: '1,520 kcal' または '—'
  protein: number | null;
  formattedProtein: string; // 例: '88.5 g' または '—'
  fat: number | null;
  formattedFat: string; // 例: '42.0 g' または '—'
  carbs: number | null;
  formattedCarbs: string; // 例: '180.2 g' または '—'
  // 目標との差分（確定実績 − 目標）
  diffCalories: number | null;
  formattedDiffCalories: string; // 例: '−80 kcal' または '—'
}

/**
 * 期間中のInBody体重比較結果
 */
export interface WeeklyInBodyComparison {
  hasInBodyData: boolean;
  startWeight: number | null;
  formattedStartWeight: string; // 例: '70.2 kg' または '未測定'
  startDateText: string | null; // 例: '10/2 測定' または null
  endWeight: number | null;
  formattedEndWeight: string; // 例: '69.5 kg' または '未測定'
  endDateText: string | null; // 例: '10/8 測定' または null
  weightDiff: number | null; // endWeight - startWeight
  formattedWeightDiff: string; // 例: '−0.7 kg' または '—'
  note: string;
}

/**
 * 1週間の食事分析の全体計算結果
 */
export interface WeeklyMealAnalysisResult {
  period: {
    startDateStr: string; // YYYY-MM-DD
    endDateStr: string; // YYYY-MM-DD (基準日)
    formattedPeriod: string; // 例: '2026年10月2日〜10月8日'
  };
  days: WeeklyMealDayItem[];
  summary: {
    totalDays: 7;
    recordedDaysCount: number; // 食事記録が1件以上ある日数
    noRecordDaysCount: number; // 食事記録がない日数
    confirmedMealsCount: number; // 確定済み食事の合計件数
    pendingMealsCount: number; // スタッフ確認待ち食事の合計件数
    validConfirmedDaysCount: number; // 確定済みデータが存在する日数（平均計算の母数）
  };
  calorieAnalysis: {
    targetCalories: number | null;
    formattedTargetCalories: string; // '1,600 kcal' または '未計算'
    targetStatus: 'calculable' | 'unset';
    averageCalories: number | null;
    formattedAverageCalories: string; // 例: '1,540 kcal' または '—'
    diffAverageCalories: number | null; // average - target
    formattedDiffAverageCalories: string; // 例: '−60 kcal' または '—'
  };
  pfcAnalysis: {
    targetProtein: number | null;
    formattedTargetProtein: string;
    targetFat: number | null;
    formattedTargetFat: string;
    targetCarbs: number | null;
    formattedTargetCarbs: string;
    averageProtein: number | null;
    formattedAverageProtein: string;
    diffAverageProtein: number | null;
    formattedDiffAverageProtein: string;
    averageFat: number | null;
    formattedAverageFat: string;
    diffAverageFat: number | null;
    formattedDiffAverageFat: string;
    averageCarbs: number | null;
    formattedAverageCarbs: string;
    diffAverageCarbs: number | null;
    formattedDiffAverageCarbs: string;
  };
  inBodyComparison: WeeklyInBodyComparison;
}

/**
 * タイムゾーンずれを起こさない安全な日付加減算ユーティリティ
 */
export function shiftCalendarDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d + days);
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 日本語曜日を取得
 */
export function getJapaneseDayOfWeek(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
  return dayNames[dateObj.getDay()] || '';
}

/**
 * 体重数値のフォーマットヘルパー（小数第1位）
 */
function formatWeight(w: number | null | undefined): string {
  if (w === null || w === undefined || isNaN(w) || !isFinite(w) || w <= 0) {
    return '未測定';
  }
  return `${w.toFixed(1)} kg`;
}

/**
 * 体重差分のフォーマットヘルパー
 */
function formatWeightDiff(diff: number | null | undefined): string {
  if (diff === null || diff === undefined || isNaN(diff) || !isFinite(diff)) {
    return '—';
  }
  const safeDiff = Object.is(diff, -0) || Math.abs(diff) < 0.0001 ? 0 : diff;
  const rounded = Math.round(safeDiff * 10) / 10;
  if (rounded > 0) {
    return `＋${rounded.toFixed(1)} kg`;
  } else if (rounded < 0) {
    return `−${Math.abs(rounded).toFixed(1)} kg`;
  } else {
    return '0.0 kg';
  }
}

/**
 * 1週間の食事分析を計算する純粋関数
 *
 * @param patient 患者データ
 * @param meals 食事記録リスト
 * @param inBodyRecords InBody測定記録リスト
 * @param calculatedTargetCalories 1日目標摂取カロリー（既存の決定論的計算結果）
 * @param endDateStr 分析基準日 (YYYY-MM-DD)
 * @param todayDateStr 本日の日付 (YYYY-MM-DD)
 */
export function calculateWeeklyMealAnalysis(
  patient: Patient | null | undefined,
  meals: MealRecord[] | null | undefined,
  inBodyRecords: InBodyRecord[] | null | undefined,
  calculatedTargetCalories: number | null | undefined,
  endDateStr: string,
  todayDateStr: string = new Date().toISOString().split('T')[0]
): WeeklyMealAnalysisResult {
  // 1. 7日間の期間（開始日: 基準日 - 6日、終了日: 基準日）
  const startDateStr = shiftCalendarDate(endDateStr, -6);

  const [startY, startM, startD] = startDateStr.split('-').map(Number);
  const [endY, endM, endD] = endDateStr.split('-').map(Number);
  const formattedPeriod =
    startY === endY
      ? `${startY}年${startM}月${startD}日〜${endM}月${endD}日`
      : `${startY}年${startM}月${startD}日〜${endY}年${endM}月${endD}日`;

  // 2. 目標値（Target）の算出：既存の calculateDailyNutritionComparison を再利用
  const baselineTargetComparison = calculateDailyNutritionComparison(
    patient,
    calculatedTargetCalories,
    meals,
    endDateStr
  );

  const targetCalories = baselineTargetComparison.calorie.targetValue;
  const targetCaloriesStatus = baselineTargetComparison.calorie.targetStatus;
  const formattedTargetCalories =
    targetCaloriesStatus === 'calculable' && targetCalories !== null
      ? formatNutritionCalories(targetCalories)
      : '未計算';

  const targetProtein = baselineTargetComparison.protein.targetValue;
  const formattedTargetProtein = baselineTargetComparison.protein.formattedTarget;
  const targetFat = baselineTargetComparison.fat.targetValue;
  const formattedTargetFat = baselineTargetComparison.fat.formattedTarget;
  const targetCarbs = baselineTargetComparison.carbs.targetValue;
  const formattedTargetCarbs = baselineTargetComparison.carbs.formattedTarget;

  // 3. 7日間の各日付の配列を生成
  const days: WeeklyMealDayItem[] = [];
  const safeMeals = Array.isArray(meals) ? meals : [];
  const patientId = patient?.id;

  for (let i = 0; i < 7; i++) {
    const curDateStr = shiftCalendarDate(startDateStr, i);
    const dayOfWeek = getJapaneseDayOfWeek(curDateStr);
    const [, curM, curD] = curDateStr.split('-').map(Number);
    const formattedDate = `${curM}/${curD} (${dayOfWeek})`;
    const isToday = curDateStr === todayDateStr;
    const isFuture = curDateStr > todayDateStr;

    // 該当日の患者食事記録
    const dayMeals = safeMeals.filter(
      (m) => (!patientId || m.patientId === patientId) && m.mealDate === curDateStr
    );

    const mealCount = dayMeals.length;
    const hasBreakfast = dayMeals.some((m) => m.mealType === 'breakfast');
    const hasLunch = dayMeals.some((m) => m.mealType === 'lunch');
    const hasDinner = dayMeals.some((m) => m.mealType === 'dinner');
    const hasSnack = dayMeals.some((m) => m.mealType === 'snack');

    // 確定済み食事（staff_confirmed, staff_corrected）
    const confirmedMeals = dayMeals.filter(
      (m) => m.status === 'staff_confirmed' || m.status === 'staff_corrected'
    );
    // 未確定食事（ai_proposed）
    const pendingMeals = dayMeals.filter((m) => m.status === 'ai_proposed');

    const confirmedCount = confirmedMeals.length;
    const pendingCount = pendingMeals.length;

    let dayStatus: 'recorded' | 'pending_only' | 'no_records' = 'no_records';
    let dayStatusText = '未記録';

    let dayCalories: number | null = null;
    let dayProtein: number | null = null;
    let dayFat: number | null = null;
    let dayCarbs: number | null = null;

    if (mealCount === 0) {
      dayStatus = 'no_records';
      dayStatusText = '未記録';
    } else if (confirmedCount === 0) {
      dayStatus = 'pending_only';
      dayStatusText = '確認待ちのみ';
    } else {
      dayStatus = 'recorded';
      dayStatusText = '確定あり';

      // 確定済み食事のみを集計
      dayCalories = Math.round(
        confirmedMeals.reduce((sum, m) => sum + (typeof m.calories === 'number' ? m.calories : 0), 0)
      );
      dayProtein =
        Math.round(
          confirmedMeals.reduce((sum, m) => sum + (typeof m.protein === 'number' ? m.protein : 0), 0) * 10
        ) / 10;
      dayFat =
        Math.round(
          confirmedMeals.reduce((sum, m) => sum + (typeof m.fat === 'number' ? m.fat : 0), 0) * 10
        ) / 10;
      dayCarbs =
        Math.round(
          confirmedMeals.reduce((sum, m) => sum + (typeof m.carbs === 'number' ? m.carbs : 0), 0) * 10
        ) / 10;
    }

    const formattedCalories =
      dayCalories !== null ? formatNutritionCalories(dayCalories) : '—';
    const formattedProtein =
      dayProtein !== null ? formatNutritionGrams(dayProtein, '—') : '—';
    const formattedFat =
      dayFat !== null ? formatNutritionGrams(dayFat, '—') : '—';
    const formattedCarbs =
      dayCarbs !== null ? formatNutritionGrams(dayCarbs, '—') : '—';

    // 確定実績 − 目標
    let diffCalories: number | null = null;
    let formattedDiffCalories = '—';
    if (dayCalories !== null && targetCalories !== null) {
      diffCalories = dayCalories - targetCalories;
      formattedDiffCalories = formatNutritionDiff(diffCalories, 'kcal');
    }

    days.push({
      dateStr: curDateStr,
      dayOfWeek,
      formattedDate,
      isToday,
      isFuture,
      mealCount,
      hasBreakfast,
      hasLunch,
      hasDinner,
      hasSnack,
      confirmedCount,
      pendingCount,
      dayStatus,
      dayStatusText,
      calories: dayCalories,
      formattedCalories,
      protein: dayProtein,
      formattedProtein,
      fat: dayFat,
      formattedFat,
      carbs: dayCarbs,
      formattedCarbs,
      diffCalories,
      formattedDiffCalories,
    });
  }

  // 4. サマリー集計
  const recordedDaysCount = days.filter((d) => d.mealCount > 0).length;
  const noRecordDaysCount = days.filter((d) => d.mealCount === 0).length;
  const confirmedMealsCount = days.reduce((sum, d) => sum + d.confirmedCount, 0);
  const pendingMealsCount = days.reduce((sum, d) => sum + d.pendingCount, 0);

  // 確定データが存在する日（平均の母数）
  const daysWithConfirmedIntake = days.filter((d) => d.calories !== null);
  const validConfirmedDaysCount = daysWithConfirmedIntake.length;

  // 5. カロリー平均計算（未記録日や未確定日は0 kcalとせず除外）
  let averageCalories: number | null = null;
  let formattedAverageCalories = '—';
  let diffAverageCalories: number | null = null;
  let formattedDiffAverageCalories = '—';

  if (validConfirmedDaysCount > 0) {
    const sumCalories = daysWithConfirmedIntake.reduce((sum, d) => sum + (d.calories ?? 0), 0);
    averageCalories = Math.round(sumCalories / validConfirmedDaysCount);
    formattedAverageCalories = formatNutritionCalories(averageCalories);

    if (targetCalories !== null) {
      diffAverageCalories = averageCalories - targetCalories;
      formattedDiffAverageCalories = formatNutritionDiff(diffAverageCalories, 'kcal');
    }
  }

  // 6. PFC平均計算（未記録日や未確定日は除外）
  let averageProtein: number | null = null;
  let formattedAverageProtein = '—';
  let diffAverageProtein: number | null = null;
  let formattedDiffAverageProtein = '—';

  let averageFat: number | null = null;
  let formattedAverageFat = '—';
  let diffAverageFat: number | null = null;
  let formattedDiffAverageFat = '—';

  let averageCarbs: number | null = null;
  let formattedAverageCarbs = '—';
  let diffAverageCarbs: number | null = null;
  let formattedDiffAverageCarbs = '—';

  if (validConfirmedDaysCount > 0) {
    const sumProtein = daysWithConfirmedIntake.reduce((sum, d) => sum + (d.protein ?? 0), 0);
    const sumFat = daysWithConfirmedIntake.reduce((sum, d) => sum + (d.fat ?? 0), 0);
    const sumCarbs = daysWithConfirmedIntake.reduce((sum, d) => sum + (d.carbs ?? 0), 0);

    averageProtein = Math.round((sumProtein / validConfirmedDaysCount) * 10) / 10;
    averageFat = Math.round((sumFat / validConfirmedDaysCount) * 10) / 10;
    averageCarbs = Math.round((sumCarbs / validConfirmedDaysCount) * 10) / 10;

    formattedAverageProtein = formatNutritionGrams(averageProtein, '—');
    formattedAverageFat = formatNutritionGrams(averageFat, '—');
    formattedAverageCarbs = formatNutritionGrams(averageCarbs, '—');

    if (targetProtein !== null) {
      diffAverageProtein = Math.round((averageProtein - targetProtein) * 10) / 10;
      formattedDiffAverageProtein = formatNutritionDiff(diffAverageProtein, 'g');
    }
    if (targetFat !== null) {
      diffAverageFat = Math.round((averageFat - targetFat) * 10) / 10;
      formattedDiffAverageFat = formatNutritionDiff(diffAverageFat, 'g');
    }
    if (targetCarbs !== null) {
      diffAverageCarbs = Math.round((averageCarbs - targetCarbs) * 10) / 10;
      formattedDiffAverageCarbs = formatNutritionDiff(diffAverageCarbs, 'g');
    }
  }

  // 7. InBody体重変化分析
  const inBodyComparison = evaluateWeeklyInBody(
    inBodyRecords,
    startDateStr,
    endDateStr
  );

  return {
    period: {
      startDateStr,
      endDateStr,
      formattedPeriod,
    },
    days,
    summary: {
      totalDays: 7,
      recordedDaysCount,
      noRecordDaysCount,
      confirmedMealsCount,
      pendingMealsCount,
      validConfirmedDaysCount,
    },
    calorieAnalysis: {
      targetCalories,
      formattedTargetCalories,
      targetStatus: targetCaloriesStatus,
      averageCalories,
      formattedAverageCalories,
      diffAverageCalories,
      formattedDiffAverageCalories,
    },
    pfcAnalysis: {
      targetProtein,
      formattedTargetProtein,
      targetFat,
      formattedTargetFat,
      targetCarbs,
      formattedTargetCarbs,
      averageProtein,
      formattedAverageProtein,
      diffAverageProtein,
      formattedDiffAverageProtein,
      averageFat,
      formattedAverageFat,
      diffAverageFat,
      formattedDiffAverageFat,
      averageCarbs,
      formattedAverageCarbs,
      diffAverageCarbs,
      formattedDiffAverageCarbs,
    },
    inBodyComparison,
  };
}

/**
 * 期間中のInBody測定記録から体重変化を算出するヘルパー
 */
function evaluateWeeklyInBody(
  inBodyRecords: InBodyRecord[] | null | undefined,
  startDateStr: string,
  endDateStr: string
): WeeklyInBodyComparison {
  if (!inBodyRecords || !Array.isArray(inBodyRecords) || inBodyRecords.length === 0) {
    return {
      hasInBodyData: false,
      startWeight: null,
      formattedStartWeight: '未測定',
      startDateText: null,
      endWeight: null,
      formattedEndWeight: '未測定',
      endDateText: null,
      weightDiff: null,
      formattedWeightDiff: '—',
      note: 'InBody測定記録が登録されていません',
    };
  }

  // 有効な体重測定があるレコードを日付昇順でソート
  const validRecords = inBodyRecords
    .filter((r) => r && r.weight != null && !isNaN(r.weight) && r.weight > 0)
    .map((r) => {
      const datePart = (r.measuredAt || '').split(' ')[0].split('T')[0];
      return {
        id: r.id,
        date: datePart,
        weight: r.weight!,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  if (validRecords.length === 0) {
    return {
      hasInBodyData: false,
      startWeight: null,
      formattedStartWeight: '未測定',
      startDateText: null,
      endWeight: null,
      formattedEndWeight: '未測定',
      endDateText: null,
      weightDiff: null,
      formattedWeightDiff: '—',
      note: '体重値が記録されたInBodyデータがありません',
    };
  }

  // 期間内（startDateStr 〜 endDateStr）のレコードを抽出
  const recordsInPeriod = validRecords.filter(
    (r) => r.date >= startDateStr && r.date <= endDateStr
  );

  if (recordsInPeriod.length >= 2) {
    // 期間内に2件以上測定がある場合：最初と最後
    const firstRec = recordsInPeriod[0];
    const lastRec = recordsInPeriod[recordsInPeriod.length - 1];
    const diff = Math.round((lastRec.weight - firstRec.weight) * 10) / 10;
    const [, fM, fD] = firstRec.date.split('-').map(Number);
    const [, lM, lD] = lastRec.date.split('-').map(Number);

    return {
      hasInBodyData: true,
      startWeight: firstRec.weight,
      formattedStartWeight: formatWeight(firstRec.weight),
      startDateText: `${fM}/${fD} 測定`,
      endWeight: lastRec.weight,
      formattedEndWeight: formatWeight(lastRec.weight),
      endDateText: `${lM}/${lD} 測定`,
      weightDiff: diff,
      formattedWeightDiff: formatWeightDiff(diff),
      note: `期間内に ${recordsInPeriod.length}回のInBody測定があります`,
    };
  }

  if (recordsInPeriod.length === 1) {
    const currentRec = recordsInPeriod[0];
    const [, cM, cD] = currentRec.date.split('-').map(Number);

    // 期間開始日より前の直近レコード（直近のベースライン）があるか確認
    const priorRecords = validRecords.filter((r) => r.date < startDateStr);
    if (priorRecords.length > 0) {
      const closestPrior = priorRecords[priorRecords.length - 1];
      const [, pM, pD] = closestPrior.date.split('-').map(Number);
      const diff = Math.round((currentRec.weight - closestPrior.weight) * 10) / 10;

      return {
        hasInBodyData: true,
        startWeight: closestPrior.weight,
        formattedStartWeight: formatWeight(closestPrior.weight),
        startDateText: `${pM}/${pD} 測定 (直近過去)`,
        endWeight: currentRec.weight,
        formattedEndWeight: formatWeight(currentRec.weight),
        endDateText: `${cM}/${cD} 測定`,
        weightDiff: diff,
        formattedWeightDiff: formatWeightDiff(diff),
        note: `直近過去測定(${pM}/${pD})との比較`,
      };
    } else {
      // 過去レコードがない場合は1回測定のみ
      return {
        hasInBodyData: true,
        startWeight: currentRec.weight,
        formattedStartWeight: formatWeight(currentRec.weight),
        startDateText: `${cM}/${cD} 測定`,
        endWeight: null,
        formattedEndWeight: '未測定',
        endDateText: null,
        weightDiff: null,
        formattedWeightDiff: '—',
        note: '期間内の測定は1回のみです（比較対象の測定がありません）',
      };
    }
  }

  // 期間内に測定がない場合：期間前後の測定があるか確認
  const priorRecords = validRecords.filter((r) => r.date < startDateStr);
  if (priorRecords.length > 0) {
    const latestPrior = priorRecords[priorRecords.length - 1];
    const [, pM, pD] = latestPrior.date.split('-').map(Number);

    return {
      hasInBodyData: false,
      startWeight: null,
      formattedStartWeight: '未測定',
      startDateText: null,
      endWeight: null,
      formattedEndWeight: '未測定',
      endDateText: null,
      weightDiff: null,
      formattedWeightDiff: '—',
      note: `この7日間のInBody測定はありません（直近測定: ${pM}/${pD} ${latestPrior.weight.toFixed(1)}kg）`,
    };
  }

  return {
    hasInBodyData: false,
    startWeight: null,
    formattedStartWeight: '未測定',
    startDateText: null,
    endWeight: null,
    formattedEndWeight: '未測定',
    endDateText: null,
    weightDiff: null,
    formattedWeightDiff: '—',
    note: 'この7日間のInBody測定はありません',
  };
}
