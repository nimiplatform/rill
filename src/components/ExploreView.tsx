import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Check,
  Filter,
  GitCompareArrows,
  X,
} from 'lucide-react';
import {
  applyCrossFilters,
  computeDimensionLeaderboard,
  computeTimeSeries,
  filterByTimeRange,
  formatMetricValue,
} from '@/core/analytics';
import type {
  Dataset,
  DimensionFilters,
  MeasureTimeSeries,
  TimeRangeKey,
} from '@/core/types';

interface ExploreViewProps {
  readonly dataset: Dataset;
  readonly timeRange: TimeRangeKey;
  readonly compareEnabled: boolean;
  readonly selectedMeasureId: string;
  readonly filters: DimensionFilters;
  readonly onChangeTimeRange: (range: TimeRangeKey) => void;
  readonly onToggleCompare: () => void;
  readonly onSelectMeasure: (measureId: string) => void;
  readonly onToggleFilter: (dimension: string, value: string) => void;
  readonly onClearFilters: () => void;
}

const TIME_RANGES: readonly TimeRangeKey[] = ['7D', '30D', '90D', 'YTD'];

interface SparklineCardProps {
  readonly series: MeasureTimeSeries;
  readonly selected: boolean;
  readonly compareEnabled: boolean;
  readonly onSelect: () => void;
}

const SparklineCard: React.FC<SparklineCardProps> = ({
  series,
  selected,
  compareEnabled,
  onSelect,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const { measure, currentTotal, deltaPct, points } = series;

  const width = 340;
  const height = 88;
  const padX = 6;
  const padY = 10;

  const { linePath, areaPath, priorPath, coords } = useMemo(() => {
    if (points.length === 0) {
      return { linePath: '', areaPath: '', priorPath: '', coords: [] as { x: number; y: number }[] };
    }
    const vals: number[] = [];
    for (const p of points) {
      vals.push(p.value);
      if (compareEnabled && p.priorValue !== null) vals.push(p.priorValue);
    }
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const span = Math.max(maxVal - minVal, Math.abs(maxVal) * 0.08, 1);
    const yMin = Math.max(0, minVal - span * 0.12);
    const yMax = maxVal + span * 0.1;
    const ySpan = Math.max(yMax - yMin, 1);

    const stepX = points.length > 1 ? (width - padX * 2) / (points.length - 1) : 0;
    const mapY = (v: number) =>
      height - padY - ((v - yMin) / ySpan) * (height - padY * 2);

    const pts = points.map((p, idx) => ({
      x: padX + idx * stepX,
      y: mapY(p.value),
    }));

    const line = pts
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
      .join(' ');
    const area =
      pts.length > 0
        ? `${line} L${pts[pts.length - 1]!.x.toFixed(1)},${(height - padY).toFixed(1)} L${pts[0]!.x.toFixed(1)},${(height - padY).toFixed(1)} Z`
        : '';

    let prior = '';
    if (compareEnabled) {
      const priorPts = points
        .map((p, idx) =>
          p.priorValue !== null ? { x: padX + idx * stepX, y: mapY(p.priorValue) } : null,
        )
        .filter((p): p is { x: number; y: number } => p !== null);
      prior = priorPts
        .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
        .join(' ');
    }

    return { linePath: line, areaPath: area, priorPath: prior, coords: pts };
  }, [points, compareEnabled]);

  const hoveredPoint = hoverIdx !== null ? points[hoverIdx] : null;
  const hoveredCoord = hoverIdx !== null ? coords[hoverIdx] : null;
  const displayValue = hoveredPoint ? hoveredPoint.value : currentTotal;
  const gradId = `rill-spark-${measure.id}`;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      data-testid={`rill-kpi-card-${measure.id}`}
      className="group relative flex flex-col rounded-xl border p-4 text-left transition-all"
      style={{
        backgroundColor: 'var(--rill-surface)',
        borderColor: selected ? 'var(--rill-accent-mid)' : 'var(--rill-border)',
        boxShadow: selected
          ? '0 0 0 2px var(--rill-accent-ring), var(--rill-shadow-card)'
          : 'var(--rill-shadow-card)',
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-xs font-semibold" style={{ color: 'var(--rill-text-secondary)' }}>
              {measure.label}
            </h3>
            {selected && (
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: 'var(--rill-accent-soft)',
                  color: 'var(--rill-accent)',
                }}
              >
                Ranking
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-baseline gap-2">
            <span className="tabular-nums text-2xl font-bold tracking-tight">
              {formatMetricValue(displayValue, measure.format)}
            </span>

            {compareEnabled && deltaPct !== null && !hoveredPoint && (
              <span
                className="tabular-nums inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor:
                    deltaPct >= 0 ? 'var(--rill-positive-soft)' : 'var(--rill-negative-soft)',
                  color: deltaPct >= 0 ? 'var(--rill-positive)' : 'var(--rill-negative)',
                }}
              >
                {deltaPct >= 0 ? (
                  <ArrowUpRight className="h-3 w-3" />
                ) : (
                  <ArrowDownRight className="h-3 w-3" />
                )}
                {deltaPct >= 0 ? '+' : ''}
                {deltaPct.toFixed(1)}%
              </span>
            )}

            {hoveredPoint && (
              <span className="font-mono text-[11px]" style={{ color: 'var(--rill-muted)' }}>
                {hoveredPoint.date}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* SVG Time-Series Sparkline */}
      <div
        className="mt-3 h-[88px] w-full"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          if (points.length === 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(rect.width, 1)));
          const idx = Math.round(relX * (points.length - 1));
          setHoverIdx(idx);
        }}
      >
        {points.length > 0 ? (
          <svg
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
            aria-label={`${measure.label} time series trend`}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--rill-accent-mid)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--rill-accent-mid)" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Subtle horizontal baseline */}
            <line
              x1={padX}
              y1={height - padY}
              x2={width - padX}
              y2={height - padY}
              stroke="var(--rill-border)"
              strokeWidth="1"
            />

            {priorPath && (
              <path
                d={priorPath}
                fill="none"
                stroke="var(--rill-muted)"
                strokeWidth="1.5"
                strokeDasharray="3 3"
                opacity="0.6"
              />
            )}

            {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

            {linePath && (
              <path
                d={linePath}
                fill="none"
                stroke="var(--rill-accent-mid)"
                strokeWidth="2.2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {hoveredCoord && (
              <>
                <line
                  x1={hoveredCoord.x}
                  y1={padY}
                  x2={hoveredCoord.x}
                  y2={height - padY}
                  stroke="var(--rill-accent-mid)"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
                <circle
                  cx={hoveredCoord.x}
                  cy={hoveredCoord.y}
                  r="4"
                  fill="var(--rill-accent)"
                  stroke="var(--rill-surface)"
                  strokeWidth="2"
                />
              </>
            )}
          </svg>
        ) : (
          <div
            className="flex h-full items-center justify-center rounded-md text-xs"
            style={{
              backgroundColor: 'var(--rill-surface-subtle)',
              color: 'var(--rill-muted)',
            }}
          >
            No time-series points in selected range
          </div>
        )}
      </div>

      {points.length >= 2 && (
        <div
          className="mt-1 flex items-center justify-between font-mono text-[10px]"
          style={{ color: 'var(--rill-muted)' }}
        >
          <span>{points[0]!.date}</span>
          <span>{measure.description}</span>
          <span>{points[points.length - 1]!.date}</span>
        </div>
      )}
    </div>
  );
};

export const ExploreView: React.FC<ExploreViewProps> = ({
  dataset,
  timeRange,
  compareEnabled,
  selectedMeasureId,
  filters,
  onChangeTimeRange,
  onToggleCompare,
  onSelectMeasure,
  onToggleFilter,
  onClearFilters,
}) => {
  const activeMeasure =
    dataset.measures.find((m) => m.id === selectedMeasureId) ?? dataset.measures[0]!;

  const timePartition = useMemo(
    () => filterByTimeRange(dataset.rows, dataset.dateColumn, timeRange),
    [dataset.rows, dataset.dateColumn, timeRange],
  );

  const filteredCurrentRows = useMemo(
    () => applyCrossFilters(timePartition.currentRows, filters),
    [timePartition.currentRows, filters],
  );

  const filteredPriorRows = useMemo(
    () => applyCrossFilters(timePartition.priorRows, filters),
    [timePartition.priorRows, filters],
  );

  const measureSeriesList = useMemo(
    () =>
      dataset.measures.map((m) =>
        computeTimeSeries(
          filteredCurrentRows,
          filteredPriorRows,
          dataset.dateColumn,
          m,
          compareEnabled,
        ),
      ),
    [dataset.measures, dataset.dateColumn, filteredCurrentRows, filteredPriorRows, compareEnabled],
  );

  const leaderboards = useMemo(
    () =>
      dataset.dimensions.map((dim) =>
        computeDimensionLeaderboard(
          timePartition.currentRows,
          timePartition.priorRows,
          filters,
          dim,
          activeMeasure,
          compareEnabled,
        ),
      ),
    [
      dataset.dimensions,
      timePartition.currentRows,
      timePartition.priorRows,
      filters,
      activeMeasure,
      compareEnabled,
    ],
  );

  const activeFilterChips = useMemo(() => {
    const chips: { readonly dimension: string; readonly label: string; readonly value: string }[] =
      [];
    for (const [dim, values] of Object.entries(filters)) {
      const dimMeta = dataset.dimensions.find((d) => d.column === dim);
      for (const val of values) {
        chips.push({ dimension: dim, label: dimMeta?.label ?? dim, value: val });
      }
    }
    return chips;
  }, [filters, dataset.dimensions]);

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-4">
      {/* Control Strip: Time Range, Comparison Toggle, Active Cross-Filter Pills */}
      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
        style={{
          backgroundColor: 'var(--rill-surface)',
          borderColor: 'var(--rill-border)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Time Range Selector */}
          <div className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" style={{ color: 'var(--rill-muted)' }} />
            <div
              role="group"
              aria-label="Time range"
              className="flex items-center rounded-lg border p-0.5"
              style={{
                backgroundColor: 'var(--rill-surface-subtle)',
                borderColor: 'var(--rill-border)',
              }}
            >
              {TIME_RANGES.map((range) => {
                const isActive = timeRange === range;
                return (
                  <button
                    key={range}
                    type="button"
                    data-testid={`rill-range-${range}`}
                    onClick={() => onChangeTimeRange(range)}
                    className="rounded-md px-2.5 py-1 text-xs font-semibold transition-all"
                    style={
                      isActive
                        ? {
                            backgroundColor: 'var(--rill-accent)',
                            color: '#ffffff',
                          }
                        : { color: 'var(--rill-text-secondary)' }
                    }
                  >
                    {range}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Period Comparison Toggle */}
          <button
            type="button"
            data-testid="rill-compare-toggle"
            onClick={onToggleCompare}
            className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors"
            style={
              compareEnabled
                ? {
                    backgroundColor: 'var(--rill-accent-soft)',
                    borderColor: 'var(--rill-accent-mid)',
                    color: 'var(--rill-accent)',
                  }
                : {
                    backgroundColor: 'var(--rill-surface-subtle)',
                    borderColor: 'var(--rill-border)',
                    color: 'var(--rill-text-secondary)',
                  }
            }
          >
            <GitCompareArrows className="h-3.5 w-3.5" />
            <span>Compare: {compareEnabled ? 'Prior Period' : 'Off'}</span>
          </button>

          {/* Active Window Info */}
          <span className="tabular-nums text-xs" style={{ color: 'var(--rill-muted)' }}>
            {timePartition.currentStart && timePartition.currentEnd
              ? `${timePartition.currentStart} → ${timePartition.currentEnd} · `
              : ''}
            <strong style={{ color: 'var(--rill-text)' }}>{filteredCurrentRows.length}</strong> /{' '}
            {dataset.rows.length} rows
          </span>
        </div>

        {/* Active Cross-Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {activeFilterChips.length === 0 ? (
            <span
              className="inline-flex items-center gap-1 text-xs"
              style={{ color: 'var(--rill-muted)' }}
            >
              <Filter className="h-3 w-3" />
              Click any dimension value to cross-filter
            </span>
          ) : (
            <>
              {activeFilterChips.map((chip) => (
                <button
                  key={`${chip.dimension}:${chip.value}`}
                  type="button"
                  data-testid={`rill-filter-pill-${chip.dimension}-${chip.value}`}
                  onClick={() => onToggleFilter(chip.dimension, chip.value)}
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-opacity hover:opacity-80"
                  style={{
                    backgroundColor: 'var(--rill-accent-soft)',
                    borderColor: 'var(--rill-accent-mid)',
                    color: 'var(--rill-accent)',
                  }}
                >
                  <span style={{ color: 'var(--rill-muted)' }}>{chip.label}:</span>
                  <span>{chip.value}</span>
                  <X className="h-3 w-3" />
                </button>
              ))}
              <button
                type="button"
                data-testid="rill-clear-filters-btn"
                onClick={onClearFilters}
                className="rounded-md px-2 py-0.5 text-xs font-semibold underline-offset-2 hover:underline"
                style={{ color: 'var(--rill-negative)' }}
              >
                Clear all
              </button>
            </>
          )}
        </div>
      </section>

      {/* Main Split Operational BI Layout: Left KPI Time-Series | Right Dimension Leaderboards */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: KPI Cards & SVG Sparklines */}
        <div className="flex flex-col gap-3 xl:col-span-5">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--rill-muted)' }}>
              Measures &amp; Time Series
            </h2>
            <span className="text-[11px]" style={{ color: 'var(--rill-muted)' }}>
              Click a KPI to rank leaderboards
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">
            {measureSeriesList.map((series) => (
              <SparklineCard
                key={series.measure.id}
                series={series}
                selected={series.measure.id === activeMeasure.id}
                compareEnabled={compareEnabled}
                onSelect={() => onSelectMeasure(series.measure.id)}
              />
            ))}
          </div>
        </div>

        {/* Right: Interactive Cross-Filtering Dimension Leaderboards */}
        <div className="flex flex-col gap-3 xl:col-span-7">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--rill-muted)' }}>
              Dimension Leaderboards
            </h2>
            <span className="text-[11px]" style={{ color: 'var(--rill-muted)' }}>
              Ranked by <strong style={{ color: 'var(--rill-text)' }}>{activeMeasure.label}</strong>
            </span>
          </div>

          {leaderboards.length === 0 ? (
            <div
              className="rounded-xl border p-8 text-center text-xs"
              style={{
                backgroundColor: 'var(--rill-surface)',
                borderColor: 'var(--rill-border)',
                color: 'var(--rill-muted)',
              }}
            >
              No categorical dimensions detected for this dataset. Use the SQL Models console to inspect columns.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {leaderboards.map((board) => {
                const selectedCount = (filters[board.dimension.column] ?? []).length;
                return (
                  <div
                    key={board.dimension.column}
                    data-testid={`rill-leaderboard-${board.dimension.column}`}
                    className="flex flex-col overflow-hidden rounded-xl border"
                    style={{
                      backgroundColor: 'var(--rill-surface)',
                      borderColor:
                        selectedCount > 0 ? 'var(--rill-accent-mid)' : 'var(--rill-border)',
                      boxShadow: 'var(--rill-shadow-card)',
                    }}
                  >
                    <div
                      className="flex items-center justify-between border-b px-3.5 py-2.5"
                      style={{
                        borderColor: 'var(--rill-border)',
                        backgroundColor: 'var(--rill-surface-subtle)',
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <h3 className="text-xs font-bold">{board.dimension.label}</h3>
                        {selectedCount > 0 && (
                          <span
                            className="rounded-full px-1.5 py-0.2 text-[10px] font-bold text-white"
                            style={{ backgroundColor: 'var(--rill-accent)' }}
                          >
                            {selectedCount} active
                          </span>
                        )}
                      </div>
                      <span
                        className="tabular-nums text-[11px] font-semibold"
                        style={{ color: 'var(--rill-muted)' }}
                      >
                        {activeMeasure.label}
                      </span>
                    </div>

                    <div className="divide-y" style={{ borderColor: 'var(--rill-border)' }}>
                      {board.entries.length === 0 ? (
                        <div
                          className="px-3.5 py-6 text-center text-xs"
                          style={{ color: 'var(--rill-muted)' }}
                        >
                          No matching rows for current filters
                        </div>
                      ) : (
                        board.entries.slice(0, 8).map((entry) => (
                          <button
                            key={entry.value}
                            type="button"
                            data-testid={`rill-dim-${board.dimension.column}-${entry.value}`}
                            onClick={() => onToggleFilter(board.dimension.column, entry.value)}
                            className="relative flex w-full items-center justify-between gap-2 overflow-hidden px-3.5 py-2 text-left text-xs transition-colors hover:opacity-95"
                            style={{
                              borderColor: 'var(--rill-border)',
                            }}
                          >
                            {/* Proportional Rill Bar Fill */}
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-y-0 left-0 transition-all duration-200"
                              style={{
                                width: `${Math.max(entry.sharePct, 2)}%`,
                                backgroundColor: entry.selected
                                  ? 'var(--rill-accent-bar-selected)'
                                  : 'var(--rill-accent-bar)',
                              }}
                            />

                            <span className="relative z-10 flex min-w-0 items-center gap-2">
                              <span
                                className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-xs border"
                                style={
                                  entry.selected
                                    ? {
                                        backgroundColor: 'var(--rill-accent)',
                                        borderColor: 'var(--rill-accent)',
                                        color: '#ffffff',
                                      }
                                    : {
                                        borderColor: 'var(--rill-border-strong)',
                                        backgroundColor: 'var(--rill-surface)',
                                      }
                                }
                              >
                                {entry.selected && <Check className="h-2.5 w-2.5" />}
                              </span>
                              <span
                                className={`truncate ${entry.selected ? 'font-bold' : 'font-medium'}`}
                              >
                                {entry.value}
                              </span>
                            </span>

                            <span className="relative z-10 flex shrink-0 items-center gap-2 tabular-nums">
                              <span className="font-semibold">
                                {formatMetricValue(entry.currentValue, activeMeasure.format)}
                              </span>
                              <span
                                className="w-10 text-right text-[11px]"
                                style={{ color: 'var(--rill-muted)' }}
                              >
                                {entry.sharePct.toFixed(0)}%
                              </span>
                              {compareEnabled && entry.deltaPct !== null && (
                                <span
                                  className="w-12 text-right text-[10px] font-semibold"
                                  style={{
                                    color:
                                      entry.deltaPct >= 0
                                        ? 'var(--rill-positive)'
                                        : 'var(--rill-negative)',
                                  }}
                                >
                                  {entry.deltaPct >= 0 ? '+' : ''}
                                  {entry.deltaPct.toFixed(0)}%
                                </span>
                              )}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
