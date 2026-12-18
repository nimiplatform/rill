import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart2,
  BookmarkPlus,
  Database,
  Download,
  FileCode2,
  Play,
  Sparkles,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import { executeSqlQuery, formatMetricValue } from '@/core/analytics';
import {
  importDatasetFromCsv,
  importDatasetFromJson,
  serializeRowsToCsv,
  serializeRowsToJson,
} from '@/core/io';
import type {
  CellValue,
  Dataset,
  SavedQueryModel,
  SqlQueryResult,
} from '@/core/types';

interface SqlWorkbenchViewProps {
  readonly datasets: readonly Dataset[];
  readonly activeDataset: Dataset;
  readonly savedModels: readonly SavedQueryModel[];
  readonly activeModelId: string | null;
  readonly sqlDraft: string;
  readonly titleDraft: string;
  readonly onChangeSqlDraft: (sql: string) => void;
  readonly onChangeTitleDraft: (title: string) => void;
  readonly onSelectDataset: (datasetId: string) => void;
  readonly onSelectModel: (model: SavedQueryModel) => void;
  readonly onSaveModel: (title: string, sql: string) => void;
  readonly onDeleteModel: (modelId: string) => void;
  readonly onImportedDataset: (dataset: Dataset) => void;
  readonly onDownloadFile: (fileName: string, content: string, mimeType: string) => void;
}

function formatCellDisplay(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? value.toLocaleString('en-US')
      : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return String(value);
}

export const SqlWorkbenchView: React.FC<SqlWorkbenchViewProps> = ({
  datasets,
  activeDataset,
  savedModels,
  activeModelId,
  sqlDraft,
  titleDraft,
  onChangeSqlDraft,
  onChangeTitleDraft,
  onSelectDataset,
  onSelectModel,
  onSaveModel,
  onDeleteModel,
  onImportedDataset,
  onDownloadFile,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [executedSql, setExecutedSql] = useState(sqlDraft);
  const [chartMetricCol, setChartMetricCol] = useState<string>('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [importError, setImportError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  // Keep executed SQL synchronized when switching saved models
  const lastModelRef = useRef<string | null>(activeModelId);
  if (lastModelRef.current !== activeModelId) {
    lastModelRef.current = activeModelId;
    if (executedSql !== sqlDraft) {
      setExecutedSql(sqlDraft);
    }
  }

  const execution = useMemo<{
    readonly result: SqlQueryResult | null;
    readonly error: string | null;
  }>(() => {
    try {
      const result = executeSqlQuery(executedSql, datasets, activeDataset.id);
      return { result, error: null };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [executedSql, datasets, activeDataset.id]);

  // Detect label & numeric columns for instant SVG bar-chart preview
  const chartSpec = useMemo(() => {
    const res = execution.result;
    if (!res || res.rows.length === 0 || res.columns.length < 2) return null;

    const numericCols = res.columns.filter((col) =>
      res.rows.some((r) => typeof r[col] === 'number'),
    );
    const labelCols = res.columns.filter((col) => !numericCols.includes(col));

    if (numericCols.length === 0) return null;
    const metricCol = numericCols.includes(chartMetricCol) ? chartMetricCol : numericCols[0]!;
    const labelCol = labelCols[0] ?? res.columns[0]!;
    const secondaryLabelCol = labelCols.length >= 2 ? labelCols[1] : null;

    const bars = res.rows.slice(0, 12).map((row, idx) => {
      const rawVal = row[metricCol];
      const value = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : 0;
      const primary = String(row[labelCol] ?? `Row ${idx + 1}`);
      const label = secondaryLabelCol ? `${primary} · ${String(row[secondaryLabelCol] ?? '')}` : primary;
      return { label, value };
    });

    const maxAbs = Math.max(...bars.map((b) => Math.abs(b.value)), 1);
    return { numericCols, metricCol, bars, maxAbs };
  }, [execution.result, chartMetricCol]);

  const sortedRows = useMemo(() => {
    const res = execution.result;
    if (!res) return [];
    if (!sortCol || !res.columns.includes(sortCol)) return res.rows;
    return [...res.rows].sort((a, b) => {
      const va = a[sortCol] ?? null;
      const vb = b[sortCol] ?? null;
      if (va === vb) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      const cmp =
        typeof va === 'number' && typeof vb === 'number'
          ? va - vb
          : String(va).localeCompare(String(vb));
      return sortDir === 'desc' ? -cmp : cmp;
    });
  }, [execution.result, sortCol, sortDir]);

  const handleRun = () => {
    setExecutedSql(sqlDraft);
    setSortCol(null);
  };

  const handleDropFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const existingNames = datasets.map((d) => d.tableName);
      const isJson =
        file.name.toLowerCase().endsWith('.json') ||
        text.trim().startsWith('[') ||
        text.trim().startsWith('{');
      const ds = isJson
        ? importDatasetFromJson(file.name, text, existingNames)
        : importDatasetFromCsv(file.name, text, existingNames);
      onImportedDataset(ds);
      const previewSql = `SELECT * FROM ${ds.tableName} LIMIT 25`;
      onChangeSqlDraft(previewSql);
      onChangeTitleDraft(`${ds.name} Preview`);
      setExecutedSql(previewSql);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortCol(col);
      setSortDir('desc');
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-[1600px] grid-cols-1 gap-4 p-4 lg:grid-cols-12">
      {/* Left Sidebar: Saved Models + Tables & Importer */}
      <aside className="flex flex-col gap-4 lg:col-span-3">
        {/* Saved Query Models */}
        <section
          className="overflow-hidden rounded-xl border"
          style={{
            backgroundColor: 'var(--rill-surface)',
            borderColor: 'var(--rill-border)',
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
            <div className="flex items-center gap-1.5">
              <FileCode2 className="h-3.5 w-3.5" style={{ color: 'var(--rill-accent)' }} />
              <h2 className="text-xs font-bold uppercase tracking-wider">Saved Models</h2>
            </div>
            <span
              className="tabular-nums rounded-full px-1.5 py-0.2 text-[10px] font-bold"
              style={{
                backgroundColor: 'var(--rill-accent-soft)',
                color: 'var(--rill-accent)',
              }}
            >
              {savedModels.length}
            </span>
          </div>

          <div className="max-h-64 divide-y overflow-y-auto" style={{ borderColor: 'var(--rill-border)' }}>
            {savedModels.map((model) => {
              const isSelected = model.id === activeModelId;
              return (
                <div
                  key={model.id}
                  className="group flex items-center justify-between gap-2 px-3 py-2 transition-colors"
                  style={{
                    backgroundColor: isSelected ? 'var(--rill-accent-soft)' : 'transparent',
                    borderColor: 'var(--rill-border)',
                  }}
                >
                  <button
                    type="button"
                    data-testid={`rill-saved-model-${model.id}`}
                    onClick={() => {
                      onSelectModel(model);
                      setExecutedSql(model.sql);
                    }}
                    className="flex min-w-0 flex-1 flex-col text-left"
                  >
                    <span className="flex items-center gap-1.5 truncate text-xs font-semibold">
                      <span className="truncate">{model.title}</span>
                      {model.createdBy === 'ai' && (
                        <span
                          className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.2 text-[9px] font-bold text-white"
                          style={{ backgroundColor: 'var(--rill-accent)' }}
                        >
                          <Sparkles className="h-2.5 w-2.5" />
                          AI
                        </span>
                      )}
                    </span>
                    <span
                      className="mt-0.5 truncate font-mono text-[10px]"
                      style={{ color: 'var(--rill-muted)' }}
                    >
                      {model.sql.replace(/\s+/g, ' ').slice(0, 62)}
                    </span>
                  </button>

                  {savedModels.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteModel(model.id)}
                      aria-label={`Delete model ${model.title}`}
                      className="rounded p-1 opacity-50 transition-opacity hover:opacity-100"
                      style={{ color: 'var(--rill-muted)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Tables & Columns Schema Inspector */}
        <section
          className="overflow-hidden rounded-xl border"
          style={{
            backgroundColor: 'var(--rill-surface)',
            borderColor: 'var(--rill-border)',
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
            <div className="flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5" style={{ color: 'var(--rill-accent)' }} />
              <h2 className="text-xs font-bold uppercase tracking-wider">Tables &amp; Schema</h2>
            </div>
            <span className="text-[10px]" style={{ color: 'var(--rill-muted)' }}>
              {datasets.length} tables
            </span>
          </div>

          <div className="divide-y" style={{ borderColor: 'var(--rill-border)' }}>
            {datasets.map((ds) => {
              const isActive = ds.id === activeDataset.id;
              return (
                <div key={ds.id} className="p-3" style={{ borderColor: 'var(--rill-border)' }}>
                  <button
                    type="button"
                    onClick={() => onSelectDataset(ds.id)}
                    className="flex w-full items-center justify-between text-left"
                  >
                    <span
                      className="font-mono text-xs font-bold"
                      style={{ color: isActive ? 'var(--rill-accent)' : 'var(--rill-text)' }}
                    >
                      {ds.tableName}
                    </span>
                    <span
                      className="tabular-nums rounded px-1.5 py-0.5 text-[10px] font-medium"
                      style={{
                        backgroundColor: 'var(--rill-surface-subtle)',
                        color: 'var(--rill-muted)',
                      }}
                    >
                      {ds.rows.length} rows
                    </span>
                  </button>

                  {isActive && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {ds.columns.map((col) => (
                        <button
                          key={col.name}
                          type="button"
                          title={`Click to insert ${col.name} (${col.type})`}
                          onClick={() => onChangeSqlDraft(`${sqlDraft}${sqlDraft.endsWith(' ') || sqlDraft.endsWith('\n') ? '' : ' '}${col.name}`)}
                          className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors hover:opacity-80"
                          style={{
                            backgroundColor: 'var(--rill-surface-subtle)',
                            borderColor: 'var(--rill-border)',
                            color: 'var(--rill-text-secondary)',
                          }}
                        >
                          <span>{col.name}</span>
                          <span style={{ color: 'var(--rill-muted)' }}>
                            {col.type === 'number' ? '#' : col.type === 'date' ? 'dt' : 'abc'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Inline Drag-and-Drop CSV/JSON Dropzone */}
          <div className="border-t p-3" style={{ borderColor: 'var(--rill-border)' }}>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void handleDropFile(e.dataTransfer.files[0]);
              }}
              className="flex flex-col items-center rounded-lg border border-dashed p-3 text-center transition-colors"
              style={{
                borderColor: dragging ? 'var(--rill-accent)' : 'var(--rill-border-strong)',
                backgroundColor: dragging ? 'var(--rill-accent-soft)' : 'var(--rill-surface-subtle)',
              }}
            >
              <Upload className="mb-1 h-4 w-4" style={{ color: 'var(--rill-accent)' }} />
              <span className="text-[11px] font-semibold">Drop CSV or JSON table</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json,text/csv,application/json"
                className="hidden"
                onChange={(e) => void handleDropFile(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-1.5 text-[11px] font-semibold underline"
                style={{ color: 'var(--rill-accent)' }}
              >
                Choose file
              </button>
            </div>
            {importError && (
              <p className="mt-2 text-[11px] font-medium" style={{ color: 'var(--rill-negative)' }}>
                {importError}
              </p>
            )}
          </div>
        </section>
      </aside>

      {/* Right Main Area: SQL Console + Bar Chart Preview + Live Result Table */}
      <main className="flex flex-col gap-4 lg:col-span-9">
        {/* SQL Editor Card */}
        <section
          className="overflow-hidden rounded-xl border"
          style={{
            backgroundColor: 'var(--rill-surface)',
            borderColor: 'var(--rill-border)',
            boxShadow: 'var(--rill-shadow-card)',
          }}
        >
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5"
            style={{
              borderColor: 'var(--rill-border)',
              backgroundColor: 'var(--rill-surface-subtle)',
            }}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <label className="sr-only" htmlFor="rill-model-title-input">
                Query model title
              </label>
              <input
                id="rill-model-title-input"
                type="text"
                value={titleDraft}
                onChange={(e) => onChangeTitleDraft(e.target.value)}
                placeholder="Untitled SQL Model"
                className="min-w-0 flex-1 rounded-md border px-2.5 py-1 text-xs font-semibold outline-none focus:ring-2"
                style={{
                  backgroundColor: 'var(--rill-surface)',
                  borderColor: 'var(--rill-border)',
                  color: 'var(--rill-text)',
                }}
              />
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="rill-sql-run-btn"
                onClick={handleRun}
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-95"
                style={{ backgroundColor: 'var(--rill-accent)' }}
              >
                <Play className="h-3.5 w-3.5" />
                <span>Run SQL</span>
              </button>

              <button
                type="button"
                data-testid="rill-sql-save-btn"
                disabled={!sqlDraft.trim() || Boolean(execution.error)}
                onClick={() => {
                  setExecutedSql(sqlDraft);
                  onSaveModel(titleDraft.trim() || 'Saved SQL Model', sqlDraft);
                }}
                className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--rill-surface)',
                  borderColor: 'var(--rill-border-strong)',
                  color: 'var(--rill-text)',
                }}
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Save Model</span>
              </button>
            </div>
          </div>

          <div className="p-3">
            <label className="sr-only" htmlFor="rill-sql-editor">
              Read-only analytical SQL query
            </label>
            <textarea
              id="rill-sql-editor"
              data-testid="rill-sql-editor"
              rows={7}
              value={sqlDraft}
              onChange={(e) => onChangeSqlDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleRun();
                }
              }}
              spellCheck={false}
              className="font-mono w-full resize-y rounded-lg border p-3 text-xs leading-relaxed outline-none focus:ring-2"
              style={{
                backgroundColor: 'var(--rill-code-bg)',
                borderColor: 'var(--rill-border)',
                color: 'var(--rill-text)',
              }}
            />

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2" style={{ color: 'var(--rill-muted)' }}>
                <span className="font-mono">Ctrl+Enter to run</span>
                <span>·</span>
                {execution.result ? (
                  <span className="tabular-nums">
                    <strong style={{ color: 'var(--rill-text)' }}>{execution.result.rowCount}</strong>{' '}
                    rows · {execution.result.executionMs} ms · table{' '}
                    <code className="font-mono">{execution.result.tableName}</code>
                  </span>
                ) : (
                  <span style={{ color: 'var(--rill-negative)' }}>Query error</span>
                )}
              </div>

              {execution.result && execution.result.rows.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onDownloadFile(
                        `${execution.result!.tableName}_query_result.csv`,
                        serializeRowsToCsv(execution.result!.columns, execution.result!.rows),
                        'text/csv;charset=utf-8',
                      )
                    }
                    className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium hover:opacity-80"
                    style={{
                      borderColor: 'var(--rill-border)',
                      color: 'var(--rill-text-secondary)',
                    }}
                  >
                    <Download className="h-3 w-3" />
                    Result CSV
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onDownloadFile(
                        `${execution.result!.tableName}_query_result.json`,
                        serializeRowsToJson(execution.result!.rows),
                        'application/json;charset=utf-8',
                      )
                    }
                    className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium hover:opacity-80"
                    style={{
                      borderColor: 'var(--rill-border)',
                      color: 'var(--rill-text-secondary)',
                    }}
                  >
                    Result JSON
                  </button>
                </div>
              )}
            </div>

            {execution.error && (
              <div
                data-testid="rill-sql-error"
                className="mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs font-medium"
                style={{
                  borderColor: 'var(--rill-negative)',
                  backgroundColor: 'var(--rill-negative-soft)',
                  color: 'var(--rill-negative)',
                }}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{execution.error}</span>
              </div>
            )}
          </div>
        </section>

        {/* Instant SVG Bar-Chart Preview */}
        {chartSpec && (
          <section
            className="overflow-hidden rounded-xl border p-4"
            style={{
              backgroundColor: 'var(--rill-surface)',
              borderColor: 'var(--rill-border)',
              boxShadow: 'var(--rill-shadow-card)',
            }}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <BarChart2 className="h-4 w-4" style={{ color: 'var(--rill-accent)' }} />
                <h3 className="text-xs font-bold uppercase tracking-wider">
                  Instant Bar-Chart Preview
                </h3>
              </div>

              {chartSpec.numericCols.length > 1 && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span style={{ color: 'var(--rill-muted)' }}>Metric:</span>
                  <select
                    value={chartSpec.metricCol}
                    onChange={(e) => setChartMetricCol(e.target.value)}
                    className="rounded border px-2 py-0.5 font-mono text-xs"
                    style={{
                      backgroundColor: 'var(--rill-surface-subtle)',
                      borderColor: 'var(--rill-border)',
                      color: 'var(--rill-text)',
                    }}
                  >
                    {chartSpec.numericCols.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-2">
              {chartSpec.bars.map((bar, idx) => {
                const pct = Math.max(2, (Math.abs(bar.value) / chartSpec.maxAbs) * 100);
                const isPct = /(pct|percent|rate)/i.test(chartSpec.metricCol);
                const isCurrency = /(rev|profit|gmv|margin|cost|mrr|aov)/i.test(chartSpec.metricCol) && !isPct;
                const formatted = isPct
                  ? formatMetricValue(bar.value, 'percent')
                  : isCurrency
                    ? formatMetricValue(bar.value, 'currency')
                    : formatMetricValue(bar.value, 'number');
                return (
                  <div key={`${bar.label}-${idx}`} className="grid grid-cols-12 items-center gap-2 text-xs">
                    <div
                      className="col-span-4 truncate font-medium sm:col-span-3"
                      title={bar.label}
                      style={{ color: 'var(--rill-text-secondary)' }}
                    >
                      {bar.label}
                    </div>
                    <div className="col-span-6 sm:col-span-7">
                      <div
                        className="h-5 w-full overflow-hidden rounded"
                        style={{ backgroundColor: 'var(--rill-surface-subtle)' }}
                      >
                        <div
                          className="h-full rounded transition-all duration-200"
                          style={{
                            width: `${pct}%`,
                            background: 'linear-gradient(90deg, #4f46e5 0%, #3524c7 100%)',
                          }}
                        />
                      </div>
                    </div>
                    <div className="tabular-nums col-span-2 text-right font-mono font-semibold">
                      {formatted}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Live Result Table */}
        {execution.result && (
          <section
            className="overflow-hidden rounded-xl border"
            style={{
              backgroundColor: 'var(--rill-surface)',
              borderColor: 'var(--rill-border)',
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
              <div className="flex items-center gap-1.5">
                <Table2 className="h-3.5 w-3.5" style={{ color: 'var(--rill-accent)' }} />
                <h3 className="text-xs font-bold uppercase tracking-wider">Query Result Table</h3>
              </div>
              <span className="tabular-nums text-[11px]" style={{ color: 'var(--rill-muted)' }}>
                {sortedRows.length} rows × {execution.result.columns.length} columns
              </span>
            </div>

            <div className="max-h-[420px] overflow-auto">
              <table className="rill-table w-full text-left text-xs" data-testid="rill-sql-result-table">
                <thead>
                  <tr
                    className="sticky top-0 z-10"
                    style={{ backgroundColor: 'var(--rill-surface-subtle)' }}
                  >
                    {execution.result.columns.map((col) => {
                      const isNumeric = sortedRows.some((r) => typeof r[col] === 'number');
                      return (
                        <th
                          key={col}
                          className={`whitespace-nowrap px-3 py-2 font-mono text-[11px] font-bold ${isNumeric ? 'text-right' : 'text-left'}`}
                          style={{ color: 'var(--rill-text-secondary)' }}
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleSort(col)}
                            className="inline-flex items-center gap-1 hover:underline"
                          >
                            <span>{col}</span>
                            {sortCol === col && (
                              <span style={{ color: 'var(--rill-accent)' }}>
                                {sortDir === 'desc' ? '↓' : '↑'}
                              </span>
                            )}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={Math.max(1, execution.result.columns.length)}
                        className="px-4 py-8 text-center text-xs"
                        style={{ color: 'var(--rill-muted)' }}
                      >
                        Query executed successfully and returned 0 rows.
                      </td>
                    </tr>
                  ) : (
                    sortedRows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {execution.result!.columns.map((col) => {
                          const val = row[col];
                          const isNum = typeof val === 'number';
                          return (
                            <td
                              key={col}
                              className={`whitespace-nowrap px-3 py-2 ${isNum ? 'tabular-nums text-right font-mono' : 'text-left'}`}
                            >
                              {formatCellDisplay(val)}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
