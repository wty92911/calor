import { useState } from "react";
import type { CalorieSeriesPoint, WeightTrendPoint } from "../api/types";
import {
  formatKcal,
  formatShortDate,
  formatSignedDelta,
  formatWeight,
} from "../utils/format";

interface WeightTrendChartProps {
  series: WeightTrendPoint[];
  targetWeightKg?: number | null;
}

export function WeightTrendChart({
  series,
  targetWeightKg,
}: WeightTrendChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/40 px-4 text-xs text-[var(--cal-ink-secondary)]">
        记录至少 1 次体重后自动生成实测散点与 7 日平滑趋势线
      </div>
    );
  }

  const activeIndex =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < series.length
      ? hoverIdx
      : series.length - 1;
  const activePoint = series[activeIndex] ?? series[series.length - 1]!;

  const values: number[] = [];
  for (const pt of series) {
    values.push(pt.weight_kg, pt.ewma_kg);
  }
  if (typeof targetWeightKg === "number" && Number.isFinite(targetWeightKg)) {
    // Include target weight in Y-domain if reasonably close so dashed goal line is visible.
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    if (Math.abs(targetWeightKg - rawMin) <= 12 || Math.abs(targetWeightKg - rawMax) <= 12) {
      values.push(targetWeightKg);
    }
  }

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const spread = Math.max(0.8, rawMax - rawMin);
  const yMin = Math.floor((rawMin - spread * 0.18) * 2) / 2;
  const yMax = Math.ceil((rawMax + spread * 0.18) * 2) / 2;
  const yRange = Math.max(0.5, yMax - yMin);

  const width = 640;
  const height = 220;
  const padLeft = 44;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xOf = (idx: number): number => {
    if (series.length <= 1) {
      return padLeft + plotW / 2;
    }
    return padLeft + (idx / (series.length - 1)) * plotW;
  };

  const yOf = (val: number): number => {
    const ratio = (val - yMin) / yRange;
    return padTop + plotH - ratio * plotH;
  };

  const ewmaPoints = series
    .map((pt, idx) => `${xOf(idx).toFixed(1)},${yOf(pt.ewma_kg).toFixed(1)}`)
    .join(" ");

  const yTicks = [0, 0.33, 0.67, 1].map((t) => yMin + yRange * t);

  const xTickIndices: number[] = [];
  if (series.length <= 7) {
    for (let i = 0; i < series.length; i += 1) {
      xTickIndices.push(i);
    }
  } else {
    const steps = 5;
    for (let s = 0; s <= steps; s += 1) {
      xTickIndices.push(Math.round((s / steps) * (series.length - 1)));
    }
  }

  const showTargetLine =
    typeof targetWeightKg === "number" &&
    targetWeightKg >= yMin &&
    targetWeightKg <= yMax;

  const colWidth = series.length > 1 ? plotW / series.length : plotW;

  return (
    <div className="space-y-2.5">
      {/* Precision Instrument Readout Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/60 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          <span className="font-medium text-[var(--cal-ink)]">
            {activePoint.date}
          </span>
          <span className="text-[var(--cal-ink-secondary)]">
            实测{" "}
            <strong className="font-semibold text-[var(--cal-ink)]">
              {formatWeight(activePoint.weight_kg)} kg
            </strong>
          </span>
          <span className="text-[var(--cal-ink-secondary)]">
            7日平滑{" "}
            <strong className="font-semibold text-[var(--cal-ok)]">
              {formatWeight(activePoint.ewma_kg)} kg
            </strong>
          </span>
          <span className="text-[var(--cal-ink-muted)]">
            波动{" "}
            {formatSignedDelta(activePoint.weight_kg - activePoint.ewma_kg, 2)} kg
          </span>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-[var(--cal-ink-secondary)]">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[var(--cal-ink-muted)]" />
            实测点
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-3.5 bg-[var(--cal-ink)]" />
            EWMA 平滑
          </span>
          {typeof targetWeightKg === "number" && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <span className="inline-block h-0.5 w-3.5 border-t border-dashed border-[var(--cal-ok)]" />
              目标 {formatWeight(targetWeightKg)} kg
            </span>
          )}
        </div>
      </div>

      {/* Responsive SVG Canvas */}
      <div
        className="w-full select-none overflow-hidden"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full"
          role="img"
          aria-label="体重实测与 7 日平滑趋势图"
        >
          {/* Horizontal Hairline Grid & Y Labels */}
          {yTicks.map((tickVal, idx) => {
            const y = yOf(tickVal);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="var(--cal-border)"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize={10}
                  fill="var(--cal-ink-muted)"
                  className="tabular-nums"
                >
                  {tickVal.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Target Weight Dashed Reference */}
          {showTargetLine && typeof targetWeightKg === "number" && (
            <g>
              <line
                x1={padLeft}
                y1={yOf(targetWeightKg)}
                x2={width - padRight}
                y2={yOf(targetWeightKg)}
                stroke="var(--cal-ok)"
                strokeWidth={1.25}
                strokeDasharray="4 4"
              />
              <text
                x={width - padRight - 2}
                y={yOf(targetWeightKg) - 5}
                textAnchor="end"
                fontSize={10}
                fill="var(--cal-ok)"
                className="tabular-nums"
              >
                目标 {targetWeightKg.toFixed(1)}
              </text>
            </g>
          )}

          {/* Active Hairline Cursor */}
          <line
            x1={xOf(activeIndex)}
            y1={padTop}
            x2={xOf(activeIndex)}
            y2={padTop + plotH}
            stroke="var(--cal-border)"
            strokeWidth={1}
            strokeDasharray="2 2"
          />

          {/* 7-day EWMA Trend Polyline */}
          {series.length > 1 && (
            <polyline
              fill="none"
              stroke="var(--cal-ink)"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={ewmaPoints}
            />
          )}

          {/* Raw Weigh-in Dots */}
          {series.map((pt, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <g key={pt.date}>
                <circle
                  cx={xOf(idx)}
                  cy={yOf(pt.weight_kg)}
                  r={isSelected ? 4.2 : 2.8}
                  fill={isSelected ? "var(--cal-surface)" : "var(--cal-ink-muted)"}
                  stroke={isSelected ? "var(--cal-ink)" : "none"}
                  strokeWidth={isSelected ? 1.8 : 0}
                />
                {isSelected && (
                  <circle
                    cx={xOf(idx)}
                    cy={yOf(pt.ewma_kg)}
                    r={3.8}
                    fill="var(--cal-ok)"
                  />
                )}
              </g>
            );
          })}

          {/* X-axis Date Labels */}
          {Array.from(new Set(xTickIndices)).map((idx) => {
            const pt = series[idx];
            if (!pt) {
              return null;
            }
            return (
              <text
                key={pt.date}
                x={xOf(idx)}
                y={height - 7}
                textAnchor="middle"
                fontSize={10}
                fill="var(--cal-ink-muted)"
                className="tabular-nums"
              >
                {formatShortDate(pt.date)}
              </text>
            );
          })}

          {/* Invisible Hover / Touch Hit Columns */}
          {series.map((pt, idx) => {
            const cx = xOf(idx);
            return (
              <rect
                key={`hit-${pt.date}`}
                x={Math.max(padLeft, cx - colWidth / 2)}
                y={padTop}
                width={colWidth}
                height={plotH}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoverIdx(idx)}
                onClick={() => setHoverIdx(idx)}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}

interface CalorieBalanceChartProps {
  series: CalorieSeriesPoint[];
}

export function CalorieBalanceChart({ series }: CalorieBalanceChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/40 px-4 text-xs text-[var(--cal-ink-secondary)]">
        暂无区间热量记录
      </div>
    );
  }

  const activeIndex =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < series.length
      ? hoverIdx
      : series.length - 1;
  const activePoint = series[activeIndex] ?? series[series.length - 1]!;

  const maxVal = Math.max(
    1800,
    ...series.map((d) => Math.max(d.intake_kcal, d.target_kcal, d.net_kcal)),
  );
  const yMax = Math.ceil((maxVal * 1.12) / 200) * 200;

  const width = 640;
  const height = 200;
  const padLeft = 44;
  const padRight = 16;
  const padTop = 14;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yOf = (val: number): number => {
    const clamped = Math.max(0, Math.min(yMax, val));
    return padTop + plotH - (clamped / yMax) * plotH;
  };

  const slotW = plotW / Math.max(1, series.length);
  const barW = Math.max(3, Math.min(20, slotW * 0.62));

  const targetPolyline = series
    .map((pt, idx) => {
      const cx = padLeft + idx * slotW + slotW / 2;
      return `${cx.toFixed(1)},${yOf(pt.target_kcal).toFixed(1)}`;
    })
    .join(" ");

  const yTicks = [0, 0.5, 1].map((t) => Math.round(yMax * t));

  const xTickIndices: number[] = [];
  if (series.length <= 7) {
    for (let i = 0; i < series.length; i += 1) {
      xTickIndices.push(i);
    }
  } else {
    const steps = 5;
    for (let s = 0; s <= steps; s += 1) {
      xTickIndices.push(Math.round((s / steps) * (series.length - 1)));
    }
  }

  return (
    <div className="space-y-2.5">
      {/* Selected Day Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/60 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          <span className="font-medium text-[var(--cal-ink)]">
            {activePoint.date}
          </span>
          <span className="text-[var(--cal-ink-secondary)]">
            摄入{" "}
            <strong className="font-semibold text-[var(--cal-ink)]">
              {formatKcal(activePoint.intake_kcal)}
            </strong>
          </span>
          <span className="text-[var(--cal-ink-secondary)]">
            运动{" "}
            <strong className="font-semibold text-[var(--cal-exercise)]">
              {formatKcal(activePoint.exercise_kcal)}
            </strong>
          </span>
          <span className="text-[var(--cal-ink-secondary)]">
            净值{" "}
            <strong className="font-semibold text-[var(--cal-ink)]">
              {formatKcal(activePoint.net_kcal)}
            </strong>
          </span>
          <span className="text-[var(--cal-ink-muted)]">
            目标 {formatKcal(activePoint.target_kcal)} kcal
          </span>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-[var(--cal-ink-secondary)]">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-xs bg-[var(--cal-ok)]" />
            达标
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-xs bg-[var(--cal-over)]" />
            超预算
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-3.5 border-t border-dashed border-[var(--cal-ink-secondary)]" />
            目标线
          </span>
        </div>
      </div>

      <div
        className="w-full select-none overflow-hidden"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full"
          role="img"
          aria-label="每日热量摄入与预算对比图"
        >
          {yTicks.map((tickVal) => {
            const y = yOf(tickVal);
            return (
              <g key={tickVal}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="var(--cal-border)"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize={10}
                  fill="var(--cal-ink-muted)"
                  className="tabular-nums"
                >
                  {tickVal}
                </text>
              </g>
            );
          })}

          {/* Bars */}
          {series.map((pt, idx) => {
            const cx = padLeft + idx * slotW + slotW / 2;
            const barTop = yOf(pt.intake_kcal);
            const barBottom = padTop + plotH;
            const barHeight = Math.max(
              pt.intake_kcal > 0 ? 2 : 0,
              barBottom - barTop,
            );
            const effectiveLimit = pt.target_kcal + pt.exercise_kcal;
            const isOver = pt.intake_kcal > Math.max(1, effectiveLimit) * 1.03;
            const isSelected = idx === activeIndex;

            let fill = "var(--cal-border)";
            if (pt.intake_kcal > 0) {
              fill = isOver ? "var(--cal-over)" : "var(--cal-ok)";
            }

            return (
              <g key={pt.date}>
                {isSelected && (
                  <rect
                    x={padLeft + idx * slotW}
                    y={padTop}
                    width={slotW}
                    height={plotH}
                    fill="var(--cal-surface-muted)"
                    opacity={0.65}
                  />
                )}
                <rect
                  x={cx - barW / 2}
                  y={pt.intake_kcal > 0 ? barTop : barBottom - 1.5}
                  width={barW}
                  height={pt.intake_kcal > 0 ? barHeight : 1.5}
                  rx={1.5}
                  fill={fill}
                  opacity={isSelected ? 1 : 0.86}
                />
                {pt.exercise_kcal > 0 && (
                  <line
                    x1={cx - barW / 2}
                    y1={barBottom + 3}
                    x2={cx + barW / 2}
                    y2={barBottom + 3}
                    stroke="var(--cal-exercise)"
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                )}
              </g>
            );
          })}

          {/* Target Hairline Reference */}
          {series.length > 1 ? (
            <polyline
              fill="none"
              stroke="var(--cal-ink-secondary)"
              strokeWidth={1.25}
              strokeDasharray="4 3"
              points={targetPolyline}
            />
          ) : (
            <line
              x1={padLeft}
              y1={yOf(series[0]!.target_kcal)}
              x2={width - padRight}
              y2={yOf(series[0]!.target_kcal)}
              stroke="var(--cal-ink-secondary)"
              strokeWidth={1.25}
              strokeDasharray="4 3"
            />
          )}

          {/* X-axis Labels */}
          {Array.from(new Set(xTickIndices)).map((idx) => {
            const pt = series[idx];
            if (!pt) {
              return null;
            }
            const cx = padLeft + idx * slotW + slotW / 2;
            return (
              <text
                key={pt.date}
                x={cx}
                y={height - 6}
                textAnchor="middle"
                fontSize={10}
                fill="var(--cal-ink-muted)"
                className="tabular-nums"
              >
                {formatShortDate(pt.date)}
              </text>
            );
          })}

          {/* Hit Columns */}
          {series.map((pt, idx) => (
            <rect
              key={`hit-${pt.date}`}
              x={padLeft + idx * slotW}
              y={padTop}
              width={slotW}
              height={plotH}
              fill="transparent"
              className="cursor-crosshair"
              onMouseEnter={() => setHoverIdx(idx)}
              onClick={() => setHoverIdx(idx)}
            />
          ))}
        </svg>
      </div>
    </div>
  );
}
