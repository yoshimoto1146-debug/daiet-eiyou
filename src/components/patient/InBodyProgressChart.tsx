import React, { useState, useMemo } from 'react';
import { InBodyRecord } from '../../types';
import { evaluateInBodyChange } from '../../utils/inbodyEvaluator';
import {
  Activity,
  Calendar,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Minus,
  AlertTriangle,
  Info,
  Clock,
} from 'lucide-react';

export type InBodyMetricKey =
  | 'weight'
  | 'bodyFatPercentage'
  | 'skeletalMuscleMass'
  | 'bodyFatMass'
  | 'bmr';

export type TimePeriodFilter = 'all' | '1m' | '2m' | '4m';

interface InBodyProgressChartProps {
  records: InBodyRecord[];
  targetWeight?: number | null;
  targetBodyFat?: number | null;
  initialWeight?: number | null;
  initialBodyFat?: number | null;
  showRecordList?: boolean;
}

const METRIC_CONFIG: Record<
  InBodyMetricKey,
  {
    label: string;
    shortLabel: string;
    unit: string;
    color: string;
    lineColor: string;
    areaColor: string;
    description: string;
    idealTrend: 'down' | 'up';
  }
> = {
  weight: {
    label: '体重',
    shortLabel: '体重',
    unit: 'kg',
    color: 'text-slate-800',
    lineColor: '#e11d48', // rose-600
    areaColor: 'rgba(225, 29, 72, 0.1)',
    description: '総体重の推移。筋肉を維持しながら落とすのが理想です。',
    idealTrend: 'down',
  },
  bodyFatPercentage: {
    label: '体脂肪率',
    shortLabel: '体脂肪率',
    unit: '%',
    color: 'text-amber-800',
    lineColor: '#d97706', // amber-600
    areaColor: 'rgba(217, 119, 6, 0.1)',
    description: '体重に占める体脂肪の割合。健康的に引き締める最重要指標です。',
    idealTrend: 'down',
  },
  skeletalMuscleMass: {
    label: '骨格筋量',
    shortLabel: '骨格筋量',
    unit: 'kg',
    color: 'text-emerald-800',
    lineColor: '#059669', // emerald-600
    areaColor: 'rgba(5, 150, 105, 0.12)',
    description: '基礎代謝を維持し、リバウンドを防ぐために落とさないことが目標です。',
    idealTrend: 'up',
  },
  bodyFatMass: {
    label: '体脂肪量',
    shortLabel: '体脂肪量',
    unit: 'kg',
    color: 'text-rose-800',
    lineColor: '#be123c', // rose-700
    areaColor: 'rgba(190, 18, 60, 0.1)',
    description: '体積の大きい脂肪の実重量。落ちるほどサイズダウンを実感できます。',
    idealTrend: 'down',
  },
  bmr: {
    label: '基礎代謝量',
    shortLabel: '基礎代謝',
    unit: 'kcal',
    color: 'text-indigo-800',
    lineColor: '#4f46e5', // indigo-600
    areaColor: 'rgba(79, 70, 229, 0.1)',
    description: '1日に何もしなくても消費されるカロリー。筋肉量と連動します。',
    idealTrend: 'up',
  },
};

export const InBodyProgressChart: React.FC<InBodyProgressChartProps> = ({
  records,
  targetWeight,
  targetBodyFat,
  initialWeight,
  initialBodyFat,
  showRecordList = true,
}) => {
  const [selectedMetric, setSelectedMetric] = useState<InBodyMetricKey>('weight');
  const [selectedPeriod, setSelectedPeriod] = useState<TimePeriodFilter>('all');
  const [activePointIndex, setActivePointIndex] = useState<number | null>(null);

  // 時系列昇順ソート & 期間フィルタリング
  const filteredRecords = useMemo(() => {
    if (!records || records.length === 0) return [];
    const sorted = [...records].sort(
      (a, b) => new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime()
    );

    if (selectedPeriod === 'all') return sorted;

    const now = new Date(sorted[sorted.length - 1].measuredAt).getTime();
    let daysCutoff = 120; // 4m
    if (selectedPeriod === '1m') daysCutoff = 31;
    if (selectedPeriod === '2m') daysCutoff = 62;
    if (selectedPeriod === '4m') daysCutoff = 120;

    const cutoffTime = now - daysCutoff * 24 * 60 * 60 * 1000;
    const res = sorted.filter((r) => new Date(r.measuredAt).getTime() >= cutoffTime);
    return res.length > 0 ? res : sorted;
  }, [records, selectedPeriod]);

  // 全体に対する総合多角評価
  const evaluation = useMemo(() => {
    return evaluateInBodyChange(records);
  }, [records]);

  const metricConfig = METRIC_CONFIG[selectedMetric];

  // SVGグラフのスケール計算
  const chartData = useMemo(() => {
    const points: Array<{
      record: InBodyRecord;
      value: number | undefined;
      dateLabel: string;
      timeLabel: string;
    }> = filteredRecords.map((r) => {
      const val = r[selectedMetric];
      const dateObj = new Date(r.measuredAt);
      const m = isNaN(dateObj.getMonth()) ? '' : `${dateObj.getMonth() + 1}/${dateObj.getDate()}`;
      const t = isNaN(dateObj.getHours())
        ? ''
        : `${String(dateObj.getHours()).padStart(2, '0')}:${String(dateObj.getMinutes()).padStart(2, '0')}`;
      return {
        record: r,
        value: typeof val === 'number' && !isNaN(val) ? val : undefined,
        dateLabel: m || r.measuredAt.split(' ')[0],
        timeLabel: t,
      };
    });

    const validValues = points
      .map((p) => p.value)
      .filter((v): v is number => v !== undefined);

    if (selectedMetric === 'weight' && targetWeight != null && targetWeight > 0) {
      validValues.push(targetWeight);
    }
    if (selectedMetric === 'weight' && initialWeight != null && initialWeight > 0) {
      validValues.push(initialWeight);
    }
    if (selectedMetric === 'bodyFatPercentage' && targetBodyFat != null && targetBodyFat > 0) {
      validValues.push(targetBodyFat);
    }
    if (selectedMetric === 'bodyFatPercentage' && initialBodyFat != null && initialBodyFat > 0) {
      validValues.push(initialBodyFat);
    }

    if (validValues.length === 0) {
      return { points, minVal: 0, maxVal: 100, hasData: false };
    }

    const min = Math.min(...validValues);
    const max = Math.max(...validValues);
    const padding = (max - min) * 0.18 || min * 0.05 || 1;

    return {
      points,
      minVal: Math.floor((min - padding) * 10) / 10,
      maxVal: Math.ceil((max + padding) * 10) / 10,
      hasData: true,
    };
  }, [filteredRecords, selectedMetric, targetWeight, targetBodyFat, initialWeight, initialBodyFat]);

  const activePoint =
    activePointIndex !== null && chartData.points[activePointIndex]
      ? chartData.points[activePointIndex]
      : chartData.points[chartData.points.length - 1];

  // SVG viewBox サイズ
  const svgWidth = 340;
  const svgHeight = 160;
  const padLeft = 40;
  const padRight = 20;
  const padTop = 20;
  const padBottom = 30;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;

  const getX = (idx: number, total: number) => {
    if (total <= 1) return padLeft + plotWidth / 2;
    return padLeft + (idx / (total - 1)) * plotWidth;
  };

  const getY = (val: number, min: number, max: number) => {
    if (max === min) return padTop + plotHeight / 2;
    return padTop + plotHeight - ((val - min) / (max - min)) * plotHeight;
  };

  // ポリラインパス作成（undefined の箇所は線分を切断）
  const polylineSegments = useMemo(() => {
    const segments: string[] = [];
    let currentSegment: string[] = [];

    chartData.points.forEach((p, idx) => {
      if (p.value !== undefined) {
        const x = getX(idx, chartData.points.length);
        const y = getY(p.value, chartData.minVal, chartData.maxVal);
        currentSegment.push(`${x},${y}`);
      } else {
        if (currentSegment.length > 0) {
          segments.push(currentSegment.join(' '));
          currentSegment = [];
        }
      }
    });

    if (currentSegment.length > 0) {
      segments.push(currentSegment.join(' '));
    }

    return segments;
  }, [chartData]);

  const getRecordTypeBadge = (type: string) => {
    switch (type) {
      case 'measured':
        return (
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">
            実測値
          </span>
        );
      case 'estimated':
        return (
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
            推定値
          </span>
        );
      case 'corrected':
        return (
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800">
            修正値
          </span>
        );
      default:
        return null;
    }
  };

  if (!records || records.length === 0) {
    return (
      <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center space-y-2 shadow-xs">
        <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
          <Activity className="w-5 h-5" />
        </div>
        <h4 className="text-xs font-bold text-slate-700">InBody測定記録がありません</h4>
        <p className="text-[11px] text-slate-500 max-w-sm mx-auto leading-relaxed">
          整骨院での来院時InBody測定データが登録されると、体重・体脂肪率・骨格筋量などの推移グラフと目標比較が自動表示されます。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 1. 多角的体組成 総合評価カード (重要: 体重だけで判断しない) */}
      {evaluation && (
        <div className="bg-white p-4 rounded-2xl border-2 border-rose-200/80 shadow-xs space-y-3">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-8 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 block">
                  整骨院 InBody 体組成複合評価
                </span>
                <h3 className="text-sm font-extrabold text-slate-900 leading-tight">
                  {evaluation.headline}
                </h3>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${evaluation.badgeColor}`}
            >
              {evaluation.badgeLabel}
            </span>
          </div>

          <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            {evaluation.description}
          </p>

          {/* 指標別の変化ステータス一覧 */}
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="bg-slate-50 p-2 rounded-xl">
              <span className="text-[10px] text-slate-400 block font-medium">体重変化</span>
              <div className="font-extrabold text-slate-800 flex items-center justify-center gap-0.5 mt-0.5">
                {evaluation.weightDelta !== undefined ? (
                  <>
                    {evaluation.weightDelta < 0 ? (
                      <TrendingDown className="w-3.5 h-3.5 text-emerald-600" />
                    ) : evaluation.weightDelta > 0 ? (
                      <TrendingUp className="w-3.5 h-3.5 text-amber-600" />
                    ) : (
                      <Minus className="w-3.5 h-3.5 text-slate-400" />
                    )}
                    <span>{evaluation.weightDelta > 0 ? `+${evaluation.weightDelta}` : evaluation.weightDelta}kg</span>
                  </>
                ) : (
                  <span className="text-slate-400 text-[10px]">データ不足</span>
                )}
              </div>
            </div>

            <div className="bg-slate-50 p-2 rounded-xl">
              <span className="text-[10px] text-slate-400 block font-medium">骨格筋量</span>
              <div className="font-extrabold text-slate-800 flex items-center justify-center gap-0.5 mt-0.5">
                {evaluation.muscleDelta !== undefined ? (
                  <>
                    {evaluation.muscleDelta > 0 ? (
                      <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                    ) : evaluation.muscleDelta < 0 ? (
                      <TrendingDown className="w-3.5 h-3.5 text-amber-600" />
                    ) : (
                      <Minus className="w-3.5 h-3.5 text-slate-400" />
                    )}
                    <span>{evaluation.muscleDelta > 0 ? `+${evaluation.muscleDelta}` : evaluation.muscleDelta}kg</span>
                  </>
                ) : (
                  <span className="text-slate-400 text-[10px]">データ不足</span>
                )}
              </div>
            </div>

            <div className="bg-slate-50 p-2 rounded-xl">
              <span className="text-[10px] text-slate-400 block font-medium">体脂肪率</span>
              <div className="font-extrabold text-slate-800 flex items-center justify-center gap-0.5 mt-0.5">
                {evaluation.fatPctDelta !== undefined ? (
                  <>
                    {evaluation.fatPctDelta < 0 ? (
                      <TrendingDown className="w-3.5 h-3.5 text-emerald-600" />
                    ) : evaluation.fatPctDelta > 0 ? (
                      <TrendingUp className="w-3.5 h-3.5 text-rose-600" />
                    ) : (
                      <Minus className="w-3.5 h-3.5 text-slate-400" />
                    )}
                    <span>{evaluation.fatPctDelta > 0 ? `+${evaluation.fatPctDelta}` : evaluation.fatPctDelta}%</span>
                  </>
                ) : (
                  <span className="text-slate-400 text-[10px]">データ不足</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. グラフ操作部: 指標切り替え & 期間切り替え */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-bold text-slate-900 text-sm">
            <Activity className="w-4 h-4 text-rose-600" />
            InBody 時系列推移グラフ
          </div>

          {/* 期間切り替え (全期間 / 1ヶ月 / 2ヶ月 / 4ヶ月) */}
          <div className="flex bg-slate-100 p-0.5 rounded-lg text-[10px]">
            {(
              [
                { key: 'all', label: '全期間' },
                { key: '1m', label: '1ヶ月' },
                { key: '2m', label: '2ヶ月' },
                { key: '4m', label: '4ヶ月' },
              ] as const
            ).map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setSelectedPeriod(p.key)}
                className={`px-2 py-0.5 rounded-md font-semibold transition-all ${
                  selectedPeriod === p.key
                    ? 'bg-white text-rose-700 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* 指標タブ (体重 / 体脂肪率 / 骨格筋量 / 体脂肪量 / 基礎代謝量) */}
        <div className="grid grid-cols-5 gap-1 text-[11px]">
          {(
            [
              'weight',
              'bodyFatPercentage',
              'skeletalMuscleMass',
              'bodyFatMass',
              'bmr',
            ] as InBodyMetricKey[]
          ).map((key) => {
            const cfg = METRIC_CONFIG[key];
            const isSelected = selectedMetric === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setSelectedMetric(key);
                  setActivePointIndex(null);
                }}
                className={`py-1.5 px-1 rounded-xl text-center font-bold border transition-all ${
                  isSelected
                    ? 'bg-rose-50 border-rose-400 text-rose-700 shadow-xs'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <div className="text-[10px] leading-tight truncate">{cfg.shortLabel}</div>
              </button>
            );
          })}
        </div>

        {/* 選択指標の説明 */}
        <div className="text-[11px] text-slate-500 flex items-center gap-1 bg-slate-50 p-2 rounded-lg">
          <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>{metricConfig.description}</span>
        </div>

        {/* SVGグラフ本体 */}
        <div className="relative pt-2">
          {chartData.hasData ? (
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="w-full h-44 overflow-visible select-none"
            >
              {/* グリッド横線 */}
              {[0, 0.5, 1].map((ratio) => {
                const y = padTop + plotHeight * ratio;
                const val =
                  chartData.maxVal - ratio * (chartData.maxVal - chartData.minVal);
                return (
                  <g key={ratio}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={svgWidth - padRight}
                      y2={y}
                      stroke="#f1f5f9"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="9"
                      fill="#94a3b8"
                      fontFamily="sans-serif"
                    >
                      {Math.round(val * 10) / 10}
                    </text>
                  </g>
                );
              })}

              {/* 目標ライン（体重） */}
              {selectedMetric === 'weight' && targetWeight != null && targetWeight > 0 && chartData.hasData && (
                <g>
                  <line
                    x1={padLeft}
                    y1={getY(targetWeight, chartData.minVal, chartData.maxVal)}
                    x2={svgWidth - padRight}
                    y2={getY(targetWeight, chartData.minVal, chartData.maxVal)}
                    stroke="#e11d48"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                    opacity="0.8"
                  />
                  <text
                    x={svgWidth - padRight}
                    y={Math.max(padTop + 10, getY(targetWeight, chartData.minVal, chartData.maxVal) - 4)}
                    textAnchor="end"
                    fontSize="8.5"
                    fill="#e11d48"
                    fontWeight="bold"
                    fontFamily="sans-serif"
                  >
                    目標 {targetWeight}kg
                  </text>
                </g>
              )}

              {/* 目標ライン（体脂肪率） */}
              {selectedMetric === 'bodyFatPercentage' && targetBodyFat != null && targetBodyFat > 0 && chartData.hasData && (
                <g>
                  <line
                    x1={padLeft}
                    y1={getY(targetBodyFat, chartData.minVal, chartData.maxVal)}
                    x2={svgWidth - padRight}
                    y2={getY(targetBodyFat, chartData.minVal, chartData.maxVal)}
                    stroke="#d97706"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                    opacity="0.8"
                  />
                  <text
                    x={svgWidth - padRight}
                    y={Math.max(padTop + 10, getY(targetBodyFat, chartData.minVal, chartData.maxVal) - 4)}
                    textAnchor="end"
                    fontSize="8.5"
                    fill="#d97706"
                    fontWeight="bold"
                    fontFamily="sans-serif"
                  >
                    目標 {targetBodyFat}%
                  </text>
                </g>
              )}

              {/* 折れ線描画 */}
              {polylineSegments.map((seg, i) => (
                <polyline
                  key={i}
                  fill="none"
                  stroke={metricConfig.lineColor}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={seg}
                />
              ))}

              {/* データプロット点 */}
              {chartData.points.map((p, idx) => {
                const x = getX(idx, chartData.points.length);
                const hasVal = p.value !== undefined;
                const y = hasVal
                  ? getY(p.value!, chartData.minVal, chartData.maxVal)
                  : padTop + plotHeight / 2;

                const isCurrent =
                  activePoint && activePoint.record.id === p.record.id;

                return (
                  <g
                    key={p.record.id}
                    className="cursor-pointer"
                    onClick={() => setActivePointIndex(idx)}
                  >
                    {/* X軸日付ラベル */}
                    <text
                      x={x}
                      y={svgHeight - 10}
                      textAnchor="middle"
                      fontSize="9"
                      fill={isCurrent ? '#e11d48' : '#94a3b8'}
                      fontWeight={isCurrent ? 'bold' : 'normal'}
                      fontFamily="sans-serif"
                    >
                      {p.dateLabel}
                    </text>

                    {hasVal ? (
                      <>
                        {isCurrent && (
                          <circle
                            cx={x}
                            cy={y}
                            r="8"
                            fill={metricConfig.lineColor}
                            opacity="0.2"
                          />
                        )}
                        <circle
                          cx={x}
                          cy={y}
                          r={isCurrent ? '5' : '3.5'}
                          fill={isCurrent ? '#ffffff' : metricConfig.lineColor}
                          stroke={metricConfig.lineColor}
                          strokeWidth="2"
                        />
                      </>
                    ) : (
                      /* 欠損値：0にせず「データ不足」として×表示 */
                      <g transform={`translate(${x - 4}, ${y - 4})`}>
                        <line x1="0" y1="0" x2="8" y2="8" stroke="#cbd5e1" strokeWidth="2" />
                        <line x1="8" y1="0" x2="0" y2="8" stroke="#cbd5e1" strokeWidth="2" />
                        <text
                          x="4"
                          y="18"
                          fontSize="8"
                          fill="#94a3b8"
                          textAnchor="middle"
                        >
                          データ不足
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          ) : (
            <div className="h-40 flex items-center justify-center bg-slate-50 rounded-xl text-xs text-slate-400">
              該当期間の測定データがありません。
            </div>
          )}
        </div>

        {/* 選択したプロット点の詳細カード */}
        {activePoint && (
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1.5 transition-all">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                <Calendar className="w-3.5 h-3.5 text-rose-600" />
                <span>測定日時: {activePoint.record.measuredAt}</span>
              </div>
              <div className="flex items-center gap-1">
                {getRecordTypeBadge(activePoint.record.recordType)}
              </div>
            </div>

            <div className="flex items-baseline justify-between pt-1 border-t border-slate-200/60">
              <span className="text-slate-600 font-medium">
                {metricConfig.label} 測定結果:
              </span>
              <div className="text-right">
                <span className="text-base font-black text-rose-600">
                  {activePoint.value !== undefined ? (
                    <>
                      {activePoint.value} <span className="text-xs font-normal">{metricConfig.unit}</span>
                    </>
                  ) : (
                    <span className="text-xs text-slate-400 font-bold">データ不足（未計測）</span>
                  )}
                </span>
                {/* 体重選択時の開始時比・目標差 */}
                {selectedMetric === 'weight' && activePoint.value != null && (
                  <div className="text-[10px] space-x-1.5 mt-0.5">
                    {initialWeight != null && (
                      <span className={activePoint.value <= initialWeight ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                        開始時比: {activePoint.value <= initialWeight ? '' : '+'}{(activePoint.value - initialWeight).toFixed(1)}kg
                      </span>
                    )}
                    {targetWeight != null && (
                      <span className={activePoint.value <= targetWeight ? 'text-purple-700 font-bold' : 'text-rose-600 font-semibold'}>
                        {activePoint.value <= targetWeight ? '目標達成！' : `目標まであと ${(activePoint.value - targetWeight).toFixed(1)}kg`}
                      </span>
                    )}
                  </div>
                )}
                {/* 体脂肪率選択時の開始時比・目標差 */}
                {selectedMetric === 'bodyFatPercentage' && activePoint.value != null && (
                  <div className="text-[10px] space-x-1.5 mt-0.5">
                    {initialBodyFat != null && initialBodyFat > 0 && (
                      <span className={activePoint.value <= initialBodyFat ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                        開始時比: {activePoint.value <= initialBodyFat ? '' : '+'}{(activePoint.value - initialBodyFat).toFixed(1)}%
                      </span>
                    )}
                    {targetBodyFat != null && (
                      <span className={activePoint.value <= targetBodyFat ? 'text-purple-700 font-bold' : 'text-amber-700 font-semibold'}>
                        {activePoint.value <= targetBodyFat ? '目標達成！' : `目標まであと ${(activePoint.value - targetBodyFat).toFixed(1)}%`}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {activePoint.record.measurementCondition && (
              <div className="text-[11px] text-slate-500 flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-400" />
                <span>測定条件: {activePoint.record.measurementCondition}</span>
              </div>
            )}

            {activePoint.record.staffComment && (
              <div className="text-[11px] text-slate-700 bg-white p-2 rounded-lg border border-slate-200 mt-1">
                <strong className="text-slate-900">担当コメント: </strong>
                {activePoint.record.staffComment}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. 過去のInBody測定履歴カード一覧（履歴保存・測定条件確認） */}
      {showRecordList && (
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-rose-600" />
            全InBody測定履歴・測定条件 ({records.length}件)
          </h3>

          <div className="space-y-2.5">
            {records.map((rec) => (
              <div
                key={rec.id}
                className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{rec.measuredAt}</span>
                  <div className="flex items-center gap-1.5">
                    {getRecordTypeBadge(rec.recordType)}
                    {rec.inBodyScore && (
                      <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                        {rec.inBodyScore}点
                      </span>
                    )}
                  </div>
                </div>

                {rec.measurementCondition && (
                  <div className="text-[11px] text-slate-500">
                    条件: {rec.measurementCondition}
                  </div>
                )}

                {/* 5指標サマリー */}
                <div className="grid grid-cols-5 gap-1 text-[10px] text-center pt-1 border-t border-slate-200/60">
                  <div className="bg-white p-1 rounded">
                    <span className="text-slate-400 block">体重</span>
                    <span className="font-bold">
                      {rec.weight != null && !isNaN(rec.weight) ? `${rec.weight}kg` : '—'}
                    </span>
                  </div>
                  <div className="bg-white p-1 rounded">
                    <span className="text-slate-400 block">骨格筋</span>
                    <span className="font-bold text-emerald-700">
                      {rec.skeletalMuscleMass != null && !isNaN(rec.skeletalMuscleMass) ? `${rec.skeletalMuscleMass}kg` : '—'}
                    </span>
                  </div>
                  <div className="bg-white p-1 rounded">
                    <span className="text-slate-400 block">体脂肪率</span>
                    <span className="font-bold text-rose-600">
                      {rec.bodyFatPercentage != null && !isNaN(rec.bodyFatPercentage) ? `${rec.bodyFatPercentage}%` : '—'}
                    </span>
                  </div>
                  <div className="bg-white p-1 rounded">
                    <span className="text-slate-400 block">脂肪量</span>
                    <span className="font-bold">
                      {rec.bodyFatMass != null && !isNaN(rec.bodyFatMass) ? `${rec.bodyFatMass}kg` : '—'}
                    </span>
                  </div>
                  <div className="bg-white p-1 rounded">
                    <span className="text-slate-400 block">基礎代謝</span>
                    <span className="font-bold text-indigo-700">
                      {rec.bmr != null && !isNaN(rec.bmr) ? `${rec.bmr}kcal` : '—'}
                    </span>
                  </div>
                </div>

                {rec.editHistory && rec.editHistory.length > 0 && (
                  <div className="text-[10px] text-purple-700 pt-1 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-purple-600" />
                    <span>スタッフ修正履歴あり ({rec.editHistory.length}回)</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
