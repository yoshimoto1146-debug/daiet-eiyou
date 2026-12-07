import type { InBodyRecord } from '../types';
import type { WeeklyWeightProjectionResult } from './weeklyWeightProjectionCalculator';
import { DIET_COURSE_WEEKS } from './weightLossProjectionCalculator';

/**
 * 週単位の理論体重とInBody実測体重の比較データポイント
 */
export type WeeklyWeightComparisonPoint = {
  week: number; // 経過週数 (0 〜 16)
  theoreticalWeightKg: number; // 理論体重 (kg, 小数第2位)
  actualWeightKg: number | null; // InBody実測体重 (kg, 未測定時はnull)
  differenceKg: number | null; // 実測体重 − 理論体重 (kg, 符号付き, 未測定時はnull)
  measurementDate: string | null; // 実測日 (YYYY-MM-DD, 未測定時はnull)
  weekStartDate: string; // 当該週の開始日 (YYYY-MM-DD)
  weekEndDate: string; // 当該週の終了日 (YYYY-MM-DD)
  formattedTheoretical: string; // 例: "68.84kg"
  formattedActual: string; // 例: "69.20kg" または "未測定"
  formattedDiff: string; // 例: "+0.36kg", "-0.20kg", "—"
};

/**
 * 比較結果の計算ステータス
 */
export type WeeklyWeightComparisonStatus =
  | 'calculable' // 比較データ生成完了（17点保持）
  | 'uncalculated' // 理論推移が未計算、または安全条件を満たさない
  | 'invalid_start_date' // コース開始日が未設定または不正
  | 'no_projection'; // 理論体重データが存在しない

/**
 * 16週間週別実測比較結果
 */
export interface WeeklyWeightComparisonResult {
  programStartDate: string | null;
  programEndDate: string | null;
  points: WeeklyWeightComparisonPoint[]; // week 0 〜 16 の全17点
  milestonePoints: WeeklyWeightComparisonPoint[]; // 代表5点 [week 0, 4, 8, 12, 16]
  status: WeeklyWeightComparisonStatus;
  statusText: string;
  measuredWeeksCount: number; // 実測値が存在する週の数
  reason: string;
}

/**
 * YYYY-MM-DD または ISO日付文字列からローカル日付の年月日に分解する
 * （タイムゾーン変換による1日ズレを防ぐため文字列解析を使用）
 */
export function parseDateToYMD(dateStr: string | null | undefined): { year: number; month: number; day: number; ymd: string } | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (isNaN(year) || isNaN(month) || isNaN(day)) return null;
  const ymd = `${match[1]}-${match[2]}-${match[3]}`;
  return { year, month, day, ymd };
}

/**
 * 2つの YYYY-MM-DD 日付文字列間のカレンダー日数差を計算する (target - start)
 * UTCの同一年月日で比較するため、タイムゾーンや夏時間の影響を受けない
 */
export function getCalendarDaysDiff(startYmd: string, targetYmd: string): number | null {
  const p1 = parseDateToYMD(startYmd);
  const p2 = parseDateToYMD(targetYmd);
  if (!p1 || !p2) return null;
  const utc1 = Date.UTC(p1.year, p1.month - 1, p1.day);
  const utc2 = Date.UTC(p2.year, p2.month - 1, p2.day);
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  return Math.round((utc2 - utc1) / MS_PER_DAY);
}

/**
 * YYYY-MM-DD に指定日数を加算した YYYY-MM-DD を返す
 */
export function addDaysToYmd(ymdStr: string, days: number): string | null {
  const p = parseDateToYMD(ymdStr);
  if (!p) return null;
  const targetDate = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  const y = targetDate.getUTCFullYear();
  const m = String(targetDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(targetDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 「16週間の週別理論体重推移」と既存の「InBody測定履歴」を対応させ、
 * week 0 〜 week 16（計17点）の理論体重と実測体重の比較データを数学的に生成する
 *
 * 【週の基準（コース開始日基準）】
 * week 0: 開始日（day 0 〜 6）
 * week 1: 開始日から7日後（day 7 〜 13）
 * ...
 * week 16: 開始日から112日後（day 112 〜 終了日/118日後）
 *
 * 【複数実測時の採用ルール】
 * 同じ週に複数のInBody実測値がある場合、その週で最も新しい測定日の実測体重を採用
 * （過去のInBodyデータは一切変更・削除しない）
 *
 * 【差分計算】
 * differenceKg ＝ actualWeightKg − theoreticalWeightKg （符号保持）
 *
 * 【未測定週】
 * actualWeightKg = null, differenceKg = null, measurementDate = null, 表示「未測定」「—」
 *
 * @param projectionResult 16週間の理論推移計算結果
 * @param inBodyRecords 患者のInBody測定履歴
 * @param programStartDate コース開始日 (YYYY-MM-DD)
 * @param programEndDate コース終了日 (YYYY-MM-DD, 任意)
 */
export function calculateWeeklyWeightComparison(
  projectionResult: WeeklyWeightProjectionResult | null | undefined,
  inBodyRecords: InBodyRecord[] | null | undefined,
  programStartDate: string | null | undefined,
  programEndDate?: string | null | undefined
): WeeklyWeightComparisonResult {
  // 1. 安全条件: コース開始日の検証
  const parsedStart = parseDateToYMD(programStartDate);
  if (!parsedStart) {
    return {
      programStartDate: programStartDate ?? null,
      programEndDate: programEndDate ?? null,
      points: [],
      milestonePoints: [],
      status: 'invalid_start_date',
      statusText: '実測比較：コース開始日未設定',
      measuredWeeksCount: 0,
      reason: 'コース開始日(programStartDate)が未設定または不正です',
    };
  }

  const startYmd = parsedStart.ymd;

  // 2. 安全条件: 理論体重推移データの検証
  if (!projectionResult || projectionResult.status !== 'calculable' || projectionResult.points.length !== DIET_COURSE_WEEKS + 1) {
    return {
      programStartDate: startYmd,
      programEndDate: programEndDate ?? null,
      points: [],
      milestonePoints: [],
      status: 'no_projection',
      statusText: '実測比較：理論体重推移が未計算',
      measuredWeeksCount: 0,
      reason: projectionResult?.reason ?? '週別理論体重推移が未計算です',
    };
  }

  // 3. 有効なInBody実測値の抽出（不正値・体重未登録の除外）
  // 既存データは一切改変せず、抽出・参照のみ行う
  const validInBodyList = (inBodyRecords ?? []).filter((rec) => {
    return (
      rec != null &&
      rec.weight != null &&
      typeof rec.weight === 'number' &&
      !isNaN(rec.weight) &&
      isFinite(rec.weight) &&
      rec.weight > 0 &&
      rec.measuredAt != null &&
      typeof rec.measuredAt === 'string' &&
      rec.measuredAt.trim() !== ''
    );
  });

  // 4. week 0 〜 week 16（計17点）の比較データポイント作成
  const points: WeeklyWeightComparisonPoint[] = [];
  let measuredWeeksCount = 0;

  // コース終了日までの日数差（設定されている場合）
  const endDaysDiff = programEndDate ? getCalendarDaysDiff(startYmd, programEndDate) : null;

  for (let week = 0; week <= DIET_COURSE_WEEKS; week++) {
    const theoreticalPoint = projectionResult.points.find((p) => p.week === week);
    const theoreticalWeightKg = theoreticalPoint?.projectedWeightKg ?? 0;

    // 当該週の開始日数・終了日数を算出
    const startDayOffset = week * 7;
    let endDayOffset = week * 7 + 6;

    // week 16 の場合はコース終了日を超えないよう考慮
    if (week === DIET_COURSE_WEEKS && endDaysDiff != null && endDaysDiff >= startDayOffset) {
      endDayOffset = Math.max(startDayOffset, Math.min(startDayOffset + 6, endDaysDiff));
    }

    const weekStartDate = addDaysToYmd(startYmd, startDayOffset) ?? startYmd;
    const weekEndDate = addDaysToYmd(startYmd, endDayOffset) ?? weekStartDate;

    // 当該週（startDayOffset 〜 endDayOffset）に測定されたInBody記録を探す
    const matchingRecords = validInBodyList.filter((rec) => {
      const recDate = parseDateToYMD(rec.measuredAt);
      if (!recDate) return false;
      const dayDiff = getCalendarDaysDiff(startYmd, recDate.ymd);
      if (dayDiff === null) return false;
      return dayDiff >= startDayOffset && dayDiff <= endDayOffset;
    });

    let actualWeightKg: number | null = null;
    let differenceKg: number | null = null;
    let measurementDate: string | null = null;
    let formattedActual = '未測定';
    let formattedDiff = '—';

    if (matchingRecords.length > 0) {
      // 同じ週に複数実測値がある場合: その週で最も新しい測定日を採用
      const sortedRecords = [...matchingRecords].sort((a, b) => {
        // ISO string または YYYY-MM-DD HH:mm 等の時刻情報を含めて比較
        const timeA = new Date(a.measuredAt.includes('T') ? a.measuredAt : a.measuredAt.replace(' ', 'T')).getTime();
        const timeB = new Date(b.measuredAt.includes('T') ? b.measuredAt : b.measuredAt.replace(' ', 'T')).getTime();
        if (!isNaN(timeA) && !isNaN(timeB)) {
          return timeB - timeA;
        }
        return b.measuredAt.localeCompare(a.measuredAt);
      });

      const latestRecord = sortedRecords[0];
      const parsedRecDate = parseDateToYMD(latestRecord.measuredAt);

      actualWeightKg = Math.round((latestRecord.weight as number) * 100) / 100;
      // differenceKg ＝ 実測体重 − 理論体重 （符号保持）
      differenceKg = Math.round((actualWeightKg - theoreticalWeightKg) * 100) / 100;
      measurementDate = parsedRecDate?.ymd ?? latestRecord.measuredAt.split(' ')[0].split('T')[0];

      formattedActual = `${actualWeightKg.toFixed(2)}kg`;
      if (differenceKg > 0) {
        formattedDiff = `+${differenceKg.toFixed(2)}kg`;
      } else if (differenceKg === 0) {
        formattedDiff = '0.00kg';
      } else {
        formattedDiff = `${differenceKg.toFixed(2)}kg`; // 負数はマイナス記号付き
      }

      measuredWeeksCount++;
    }

    points.push({
      week,
      theoreticalWeightKg,
      actualWeightKg,
      differenceKg,
      measurementDate,
      weekStartDate,
      weekEndDate,
      formattedTheoretical: `${theoreticalWeightKg.toFixed(2)}kg`,
      formattedActual,
      formattedDiff,
    });
  }

  // 代表5点（0週 / 4週 / 8週 / 12週 / 16週）の抽出
  const milestoneWeeks = [0, 4, 8, 12, 16];
  const milestonePoints = points.filter((p) => milestoneWeeks.includes(p.week));

  return {
    programStartDate: startYmd,
    programEndDate: programEndDate ?? null,
    points,
    milestonePoints,
    status: 'calculable',
    statusText: `実測比較：${measuredWeeksCount}/17週の測定データ対応完了`,
    measuredWeeksCount,
    reason: `コース開始日(${startYmd})を基準に、週単位で最新のInBody実測体重と理論推移を比較（計17点）`,
  };
}
