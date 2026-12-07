import React, { useState, useMemo } from 'react';
import type { WeeklyWeightComparisonResult, WeeklyWeightComparisonPoint } from '../../utils/weightComparisonCalculator';
import { Sparkles, Calendar, Info } from 'lucide-react';

interface WeeklyWeightComparisonChartProps {
  comparison: WeeklyWeightComparisonResult;
  targetWeight?: number | null;
}

export const WeeklyWeightComparisonChart: React.FC<WeeklyWeightComparisonChartProps> = ({
  comparison,
  targetWeight,
}) => {
  // 選択中の週（初期値は直近の実測値がある週、なければweek 0）
  const initialActiveWeek = useMemo(() => {
    if (!comparison.points || comparison.points.length === 0) return null;
    const measuredPoints = comparison.points.filter((p) => p.actualWeightKg != null);
    if (measuredPoints.length > 0) {
      return measuredPoints[measuredPoints.length - 1].week;
    }
    return 0;
  }, [comparison.points]);

  const [activeWeek, setActiveWeek] = useState<number | null>(initialActiveWeek);

  // 安全条件チェック: 未計算またはデータなし
  if (
    comparison.status !== 'calculable' ||
    !comparison.points ||
    comparison.points.length === 0
  ) {
    return (
      <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-center">
        <span className="text-xs text-slate-400 font-medium">
          16週間の体重推移：未計算
        </span>
        <span className="text-[10px] text-slate-400 block mt-0.5">
          {comparison.reason}
        </span>
      </div>
    );
  }

  const points = comparison.points;
  const activePoint: WeeklyWeightComparisonPoint | undefined =
    activeWeek != null ? points.find((p) => p.week === activeWeek) : points[0];

  // SVG寸法・パディング設定
  const svgWidth = 560;
  const svgHeight = 220;
  const padLeft = 45;
  const padRight = 30;
  const padTop = 25;
  const padBottom = 35;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;

  // Y軸の最小値・最大値の算出
  const validWeights: number[] = [];
  points.forEach((p) => {
    if (p.theoreticalWeightKg != null && !isNaN(p.theoreticalWeightKg) && isFinite(p.theoreticalWeightKg)) {
      validWeights.push(p.theoreticalWeightKg);
    }
    if (p.actualWeightKg != null && !isNaN(p.actualWeightKg) && isFinite(p.actualWeightKg)) {
      validWeights.push(p.actualWeightKg);
    }
  });

  const hasTarget =
    targetWeight != null &&
    typeof targetWeight === 'number' &&
    !isNaN(targetWeight) &&
    isFinite(targetWeight) &&
    targetWeight > 0;

  if (hasTarget) {
    validWeights.push(targetWeight);
  }

  const rawMin = validWeights.length > 0 ? Math.min(...validWeights) : 50;
  const rawMax = validWeights.length > 0 ? Math.max(...validWeights) : 80;

  // 上下に適度な余白（1kg）を持たせる
  const yMin = Math.floor(rawMin - 0.5);
  const yMax = Math.ceil(rawMax + 0.5);
  const yRange = Math.max(yMax - yMin, 2);

  // 座標変換関数
  const getX = (week: number) => {
    return padLeft + (week / 16) * plotWidth;
  };

  const getY = (weight: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, weight));
    return padTop + plotHeight * (1 - (clamped - yMin) / yRange);
  };

  // 理論線のポリライン座標文字列
  const theoreticalPolyline = points
    .map((p) => `${getX(p.week)},${getY(p.theoreticalWeightKg)}`)
    .join(' ');

  // 実測値の連続区間セグメント（欠測週は補間せず、連続する週のみ線を結ぶ）
  const actualSegments: string[] = [];
  let currentSegment: string[] = [];

  points.forEach((p) => {
    if (p.actualWeightKg != null) {
      currentSegment.push(`${getX(p.week)},${getY(p.actualWeightKg)}`);
    } else {
      if (currentSegment.length > 1) {
        actualSegments.push(currentSegment.join(' '));
      }
      currentSegment = [];
    }
  });
  if (currentSegment.length > 1) {
    actualSegments.push(currentSegment.join(' '));
  }

  // Y軸のグリッド目盛り（4段階）
  const yTicks = [0, 0.333, 0.666, 1].map((ratio) => {
    const val = yMax - ratio * yRange;
    return {
      y: padTop + plotHeight * ratio,
      val: Math.round(val * 10) / 10,
    };
  });

  // X軸の目盛り週（代表: 0, 2, 4, 6, 8, 10, 12, 14, 16週）
  const xTicks = [0, 2, 4, 6, 8, 10, 12, 14, 16];

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-3 sm:p-4 shadow-xs space-y-3 select-none">
      {/* グラフ上部ヘッダー：タイトルと凡例 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-purple-600" />
          <h4 className="text-xs font-bold text-slate-800">
            16週間の体重推移（理論 vs InBody実測）
          </h4>
        </div>

        {/* 凡例 */}
        <div className="flex flex-wrap items-center gap-3 text-[10px]">
          {/* 理論体重 */}
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 bg-purple-500 rounded-full inline-block" />
            <span className="w-2 h-2 rounded-full bg-purple-500 -ml-2.5 border border-white" />
            <span className="text-slate-600 font-medium">理論体重</span>
          </div>

          {/* InBody実測体重 */}
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600 border border-white inline-block shadow-xs" />
            <span className="text-slate-600 font-medium">InBody実測体重</span>
          </div>

          {/* 目標体重（設定時のみ） */}
          {hasTarget && (
            <div className="flex items-center gap-1.5">
              <span className="w-4 h-0 border-b border-dashed border-emerald-500 inline-block" />
              <span className="text-emerald-700 font-medium">
                目標体重 ({targetWeight.toFixed(1)}kg)
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 選択中の週の詳細情報バナー（タップ/クリックで切り替え） */}
      {activePoint && (
        <div className="bg-slate-50/90 rounded-lg p-2.5 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200 text-[11px]">
              {activePoint.week === 0 ? '開始時 (week 0)' : `第 ${activePoint.week} 週`}
            </span>
            <span className="text-[10px] text-slate-400 hidden sm:inline">
              期間: {activePoint.weekStartDate} 〜 {activePoint.weekEndDate}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <div>
              <span className="text-slate-400 text-[10px] mr-1">理論:</span>
              <strong className="text-purple-700 font-bold">{activePoint.formattedTheoretical}</strong>
            </div>

            <div>
              <span className="text-slate-400 text-[10px] mr-1">実測:</span>
              {activePoint.actualWeightKg != null ? (
                <strong className="text-blue-700 font-bold">{activePoint.formattedActual}</strong>
              ) : (
                <span className="text-slate-400 font-normal">未測定</span>
              )}
            </div>

            {activePoint.differenceKg != null && (
              <div>
                <span className="text-slate-400 text-[10px] mr-1">実測差:</span>
                <strong
                  className={`font-bold ${
                    activePoint.differenceKg > 0
                      ? 'text-amber-700'
                      : activePoint.differenceKg < 0
                      ? 'text-emerald-700'
                      : 'text-slate-700'
                  }`}
                >
                  {activePoint.formattedDiff}
                </strong>
              </div>
            )}

            {activePoint.measurementDate && (
              <div className="text-[10px] text-slate-500 flex items-center gap-0.5">
                <Calendar className="w-3 h-3 text-slate-400" />
                <span>{activePoint.measurementDate}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SVGグラフ本体 */}
      <div className="relative w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-48 sm:h-56 overflow-visible"
        >
          {/* 1. Y軸水平グリッド線 & 目盛り数値 */}
          {yTicks.map((tick, idx) => (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={svgWidth - padRight}
                y2={tick.y}
                stroke="#f1f5f9"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <text
                x={padLeft - 6}
                y={tick.y + 3}
                textAnchor="end"
                fontSize="9"
                fill="#94a3b8"
                fontFamily="sans-serif"
              >
                {tick.val.toFixed(1)}
              </text>
            </g>
          ))}

          {/* 2. 目標体重の基準線（targetWeightが設定されている場合のみ） */}
          {hasTarget && (
            <g>
              <line
                x1={padLeft}
                y1={getY(targetWeight)}
                x2={svgWidth - padRight}
                y2={getY(targetWeight)}
                stroke="#10b981"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
              <text
                x={svgWidth - padRight}
                y={getY(targetWeight) - 4}
                textAnchor="end"
                fontSize="8.5"
                fontWeight="bold"
                fill="#059669"
                fontFamily="sans-serif"
              >
                目標 {targetWeight.toFixed(1)}kg
              </text>
            </g>
          )}

          {/* 3. 理論体重折れ線（week 0 〜 16 連続） */}
          <polyline
            fill="none"
            stroke="#8b5cf6"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={theoreticalPolyline}
          />

          {/* 4. 実測体重の折れ線（連続する週のみ描画、欠測区間は補間しない） */}
          {actualSegments.map((seg, idx) => (
            <polyline
              key={idx}
              fill="none"
              stroke="#2563eb"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={seg}
            />
          ))}

          {/* 5. アクティブ週の垂直ガイドライン */}
          {activePoint && (
            <line
              x1={getX(activePoint.week)}
              y1={padTop}
              x2={getX(activePoint.week)}
              y2={padTop + plotHeight}
              stroke="#a855f7"
              strokeWidth="1.2"
              strokeDasharray="2 2"
            />
          )}

          {/* 6. X軸目盛りラベル */}
          {xTicks.map((week) => (
            <g key={week}>
              <line
                x1={getX(week)}
                y1={padTop + plotHeight}
                x2={getX(week)}
                y2={padTop + plotHeight + 4}
                stroke="#cbd5e1"
                strokeWidth="1"
              />
              <text
                x={getX(week)}
                y={padTop + plotHeight + 14}
                textAnchor="middle"
                fontSize="9"
                fill={activeWeek === week ? '#7c3aed' : '#94a3b8'}
                fontWeight={activeWeek === week ? 'bold' : 'normal'}
                fontFamily="sans-serif"
              >
                {week === 0 ? '0週' : `${week}週`}
              </text>
            </g>
          ))}

          {/* 7. データプロット点 & タッチ判定エリア */}
          {points.map((p) => {
            const x = getX(p.week);
            const yTheo = getY(p.theoreticalWeightKg);
            const hasActual = p.actualWeightKg != null;
            const yAct = hasActual ? getY(p.actualWeightKg!) : null;
            const isActive = activeWeek === p.week;

            return (
              <g
                key={p.week}
                className="cursor-pointer"
                onClick={() => setActiveWeek(p.week)}
              >
                {/* 透明なタップ領域（スマホでの押しやすさを確保） */}
                <rect
                  x={x - 14}
                  y={padTop}
                  width="28"
                  height={plotHeight + 20}
                  fill="transparent"
                />

                {/* 理論体重の点（紫） */}
                <circle
                  cx={x}
                  cy={yTheo}
                  r={isActive ? '4.5' : '3'}
                  fill="#8b5cf6"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />

                {/* InBody実測体重の点（実測値が存在する週のみ青い点をプロット、未測定週はプロットなし） */}
                {hasActual && yAct != null && (
                  <>
                    {isActive && (
                      <circle
                        cx={x}
                        cy={yAct}
                        r="7"
                        fill="#3b82f6"
                        opacity="0.25"
                      />
                    )}
                    <circle
                      cx={x}
                      cy={yAct}
                      r={isActive ? '5' : '4'}
                      fill="#2563eb"
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* グラフ下部の案内・免責注記 */}
      <div className="space-y-1 pt-1 border-t border-slate-100 text-[10px] text-slate-400">
        <div className="flex items-center gap-1 text-slate-500 font-medium">
          <Info className="w-3 h-3 text-slate-400 shrink-0" />
          <span>各週のポイントをタップすると、その週の理論体重と実測値を詳細確認できます。</span>
        </div>
        <p className="leading-relaxed">
          ※理論体重は、現在のエネルギー収支から算出した数学的シミュレーションです。実際の体重変化は水分量・筋肉量・食事内容・活動量などにより変動します。
        </p>
      </div>
    </div>
  );
};
