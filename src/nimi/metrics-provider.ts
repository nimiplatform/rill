import {
  getNimiShell,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import {
  applyCrossFilters,
  computeDimensionLeaderboard,
  computeMeasureValue,
  executeSqlQuery,
  filterByTimeRange,
} from '@/core/analytics';
import { loadWorkspace } from '@/core/seed';
import type {
  DataRow,
  Dataset,
  DimensionFilters,
  TimeRangeKey,
  WorkspaceState,
} from '@/core/types';

export const RILL_METRICS_INTEGRATION_ID = 'io.github.nimiplatform.rill.metrics.v1';
export const RILL_METRICS_DISPLAY_NAME = 'Rill · Operational BI Metrics & SQL';
export const RILL_METRICS_GET_SUMMARY_OP = 'metrics.get_summary';
export const RILL_METRICS_RUN_QUERY_OP = 'metrics.run_query';

export interface MetricsGetSummaryInput {
  readonly datasetId?: string;
  readonly timeRange?: TimeRangeKey;
  readonly filters?: Readonly<Record<string, readonly string[]>>;
}

export interface MetricsSummaryMeasureItem {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly format: string;
}

export interface MetricsGetSummaryOutput {
  readonly activeDataset: {
    readonly id: string;
    readonly tableName: string;
    readonly name: string;
    readonly totalRows: number;
    readonly filteredRows: number;
    readonly dateRange: { readonly start: string | null; readonly end: string | null };
  };
  readonly timeRange: TimeRangeKey;
  readonly measures: readonly MetricsSummaryMeasureItem[];
  readonly topDimension: {
    readonly column: string;
    readonly label: string;
    readonly entries: readonly { readonly value: string; readonly metricValue: number; readonly sharePct: number }[];
  } | null;
  readonly datasets: readonly {
    readonly id: string;
    readonly tableName: string;
    readonly name: string;
    readonly rowCount: number;
    readonly columns: readonly string[];
  }[];
  readonly savedModelCount: number;
}

export interface MetricsRunQueryInput {
  readonly sql: string;
  readonly datasetId?: string;
  readonly maxRows?: number;
}

export interface MetricsRunQueryOutput {
  readonly tableName: string;
  readonly columns: readonly string[];
  readonly rows: readonly DataRow[];
  readonly rowCount: number;
  readonly truncated: boolean;
  readonly executionMs: number;
}

export interface RillMetricsStoreBridge {
  readonly readWorkspace: () => WorkspaceState;
}

const VALID_TIME_RANGES = new Set<TimeRangeKey>(['7D', '30D', '90D', 'YTD']);

const METRICS_GET_SUMMARY_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    datasetId: { type: 'string', maxLength: 80 },
    timeRange: { type: 'string', enum: ['7D', '30D', '90D', 'YTD'] },
    filters: {
      type: 'object',
      additionalProperties: {
        type: 'array',
        items: { type: 'string' },
      },
    },
  },
});

const METRICS_GET_SUMMARY_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    activeDataset: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        tableName: { type: 'string' },
        name: { type: 'string' },
        totalRows: { type: 'integer' },
        filteredRows: { type: 'integer' },
        dateRange: {
          type: 'object',
          properties: {
            start: { type: ['string', 'null'] },
            end: { type: ['string', 'null'] },
          },
          required: ['start', 'end'],
        },
      },
      required: ['id', 'tableName', 'name', 'totalRows', 'filteredRows', 'dateRange'],
    },
    timeRange: { type: 'string' },
    measures: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          value: { type: 'number' },
          format: { type: 'string' },
        },
        required: ['id', 'label', 'value', 'format'],
      },
    },
    topDimension: {
      type: ['object', 'null'],
      properties: {
        column: { type: 'string' },
        label: { type: 'string' },
        entries: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              value: { type: 'string' },
              metricValue: { type: 'number' },
              sharePct: { type: 'number' },
            },
            required: ['value', 'metricValue', 'sharePct'],
          },
        },
      },
      required: ['column', 'label', 'entries'],
    },
    datasets: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          tableName: { type: 'string' },
          name: { type: 'string' },
          rowCount: { type: 'integer' },
          columns: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'tableName', 'name', 'rowCount', 'columns'],
      },
    },
    savedModelCount: { type: 'integer' },
  },
  required: [
    'activeDataset',
    'timeRange',
    'measures',
    'topDimension',
    'datasets',
    'savedModelCount',
  ],
});

const METRICS_RUN_QUERY_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    sql: { type: 'string', minLength: 1, maxLength: 4000 },
    datasetId: { type: 'string', maxLength: 80 },
    maxRows: { type: 'integer', minimum: 1, maximum: 500 },
  },
  required: ['sql'],
});

const METRICS_RUN_QUERY_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    tableName: { type: 'string' },
    columns: { type: 'array', items: { type: 'string' } },
    rows: { type: 'array', items: { type: 'object' } },
    rowCount: { type: 'integer' },
    truncated: { type: 'boolean' },
    executionMs: { type: 'number' },
  },
  required: ['tableName', 'columns', 'rows', 'rowCount', 'truncated', 'executionMs'],
});

export const RILL_METRICS_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: RILL_METRICS_GET_SUMMARY_OP,
      displayName: 'Get Rill operational KPI summary',
      description:
        'Return active dataset KPI measures, top dimension breakdown, dataset catalog, and saved model count from Rill.',
      inputSchemaJson: METRICS_GET_SUMMARY_INPUT_SCHEMA,
      outputSchemaJson: METRICS_GET_SUMMARY_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: RILL_METRICS_RUN_QUERY_OP,
      displayName: 'Run read-only analytical SQL query in Rill',
      description:
        'Execute a validated read-only SELECT query against local Rill operational datasets and return tabular rows.',
      inputSchemaJson: METRICS_RUN_QUERY_INPUT_SCHEMA,
      outputSchemaJson: METRICS_RUN_QUERY_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

function resolveDataset(workspace: WorkspaceState, datasetId?: string): Dataset {
  const needle = datasetId?.trim().toLowerCase() ?? '';
  if (needle) {
    const matched = workspace.datasets.find(
      (ds) =>
        ds.id.toLowerCase() === needle ||
        ds.tableName.toLowerCase() === needle ||
        ds.name.toLowerCase() === needle,
    );
    if (!matched) {
      throw new Error('RILL_DATASET_NOT_FOUND');
    }
    return matched;
  }
  const active =
    workspace.datasets.find((ds) => ds.id === workspace.activeDatasetId) ??
    workspace.datasets[0];
  if (!active) {
    throw new Error('RILL_DATASET_NOT_FOUND');
  }
  return active;
}

export function selectRillMetricsSummary(
  workspace: WorkspaceState,
  input: MetricsGetSummaryInput = {},
): MetricsGetSummaryOutput {
  const dataset = resolveDataset(workspace, input.datasetId);
  const timeRange: TimeRangeKey =
    input.timeRange && VALID_TIME_RANGES.has(input.timeRange)
      ? input.timeRange
      : workspace.timeRange;

  const filters: DimensionFilters =
    input.filters && typeof input.filters === 'object' ? input.filters : workspace.filters;

  const timePartition = filterByTimeRange(dataset.rows, dataset.dateColumn, timeRange);
  const filteredRows = applyCrossFilters(timePartition.currentRows, filters);

  const measures: MetricsSummaryMeasureItem[] = dataset.measures.map((m) => ({
    id: m.id,
    label: m.label,
    value: Number(computeMeasureValue(filteredRows, m).toFixed(2)),
    format: m.format,
  }));

  const primaryMeasure = dataset.measures[0];
  const primaryDimension = dataset.dimensions[0];
  let topDimension: MetricsGetSummaryOutput['topDimension'] = null;
  if (primaryMeasure && primaryDimension) {
    const board = computeDimensionLeaderboard(
      timePartition.currentRows,
      timePartition.priorRows,
      filters,
      primaryDimension,
      primaryMeasure,
      false,
    );
    topDimension = {
      column: primaryDimension.column,
      label: primaryDimension.label,
      entries: board.entries.slice(0, 8).map((e) => ({
        value: e.value,
        metricValue: Number(e.currentValue.toFixed(2)),
        sharePct: Number(e.sharePct.toFixed(1)),
      })),
    };
  }

  return {
    activeDataset: {
      id: dataset.id,
      tableName: dataset.tableName,
      name: dataset.name,
      totalRows: dataset.rows.length,
      filteredRows: filteredRows.length,
      dateRange: {
        start: timePartition.currentStart,
        end: timePartition.currentEnd,
      },
    },
    timeRange,
    measures,
    topDimension,
    datasets: workspace.datasets.map((ds) => ({
      id: ds.id,
      tableName: ds.tableName,
      name: ds.name,
      rowCount: ds.rows.length,
      columns: ds.columns.map((c) => c.name),
    })),
    savedModelCount: workspace.savedModels.length,
  };
}

export function runRillMetricsQuery(
  workspace: WorkspaceState,
  input: MetricsRunQueryInput,
): MetricsRunQueryOutput {
  const sql = input.sql?.trim() ?? '';
  if (!sql) {
    throw new Error('RILL_SQL_REQUIRED');
  }
  const fallbackDataset = input.datasetId
    ? resolveDataset(workspace, input.datasetId)
    : resolveDataset(workspace);

  const maxRows =
    typeof input.maxRows === 'number' && Number.isFinite(input.maxRows)
      ? Math.max(1, Math.min(500, Math.floor(input.maxRows)))
      : 100;

  const result = executeSqlQuery(sql, workspace.datasets, fallbackDataset.id);
  const truncated = result.rows.length > maxRows;

  return {
    tableName: result.tableName,
    columns: result.columns,
    rows: truncated ? result.rows.slice(0, maxRows) : result.rows,
    rowCount: result.rowCount,
    truncated,
    executionMs: result.executionMs,
  };
}

export function createDefaultRillMetricsStore(): RillMetricsStoreBridge {
  return {
    readWorkspace: () => loadWorkspace(),
  };
}

export function dispatchRillMetricsOperation(
  store: RillMetricsStoreBridge,
  operation: string,
  inputJson: string,
): unknown {
  let parsed: unknown = {};
  if (inputJson && inputJson.trim()) {
    try {
      parsed = JSON.parse(inputJson);
    } catch {
      throw new Error('RILL_INVALID_INPUT');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('RILL_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  if (operation === RILL_METRICS_GET_SUMMARY_OP) {
    let filters: Record<string, readonly string[]> | undefined;
    if (obj.filters && typeof obj.filters === 'object' && !Array.isArray(obj.filters)) {
      filters = {};
      for (const [k, v] of Object.entries(obj.filters as Record<string, unknown>)) {
        if (Array.isArray(v)) {
          filters[k] = v.map((item) => String(item));
        }
      }
    }
    return selectRillMetricsSummary(store.readWorkspace(), {
      datasetId: typeof obj.datasetId === 'string' ? obj.datasetId : undefined,
      timeRange:
        typeof obj.timeRange === 'string' &&
        VALID_TIME_RANGES.has(obj.timeRange as TimeRangeKey)
          ? (obj.timeRange as TimeRangeKey)
          : undefined,
      filters,
    });
  }

  if (operation === RILL_METRICS_RUN_QUERY_OP) {
    if (typeof obj.sql !== 'string' || !obj.sql.trim()) {
      throw new Error('RILL_SQL_REQUIRED');
    }
    return runRillMetricsQuery(store.readWorkspace(), {
      sql: obj.sql,
      datasetId: typeof obj.datasetId === 'string' ? obj.datasetId : undefined,
      maxRows: typeof obj.maxRows === 'number' ? obj.maxRows : undefined,
    });
  }

  throw new Error('RILL_UNSUPPORTED_OPERATION');
}

export async function serveRillMetricsIntegrationScope(
  provider: NimiAppIntegrationProvider,
  store: RillMetricsStoreBridge,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: RILL_METRICS_INTEGRATION_ID,
    displayName: RILL_METRICS_DISPLAY_NAME,
    skill:
      'Inspect Rill operational BI KPI summaries and run read-only analytical SQL queries over local datasets.',
    operations: [...RILL_METRICS_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('RILL_TARGET_MISMATCH');
          }
          const payload = dispatchRillMetricsOperation(
            store,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^RILL_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'RILL_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk/app`.
 */
export function resolveIntegrationProviderFromScope(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * On-demand runtime helper for integration operations.
 * Intentionally omits `action` when calling `requireNimiRuntime` per Nimi integration contract.
 */
export async function requestRillIntegrationRuntime(
  options: {
    readonly feature?: string;
    readonly silent?: boolean;
    readonly signal?: AbortSignal;
    readonly requireRuntimeFn?: (
      opts?: NimiRequireRuntimeOptions,
    ) => Promise<NimiRequireRuntimeResult>;
  } = {},
): Promise<NimiRequireRuntimeResult> {
  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  return requireFn({
    feature: options.feature ?? 'Rill Metrics Integration',
    ...(options.silent !== undefined ? { silent: options.silent } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

/**
 * Passively attaches to `<nimi-shell>` and serves `io.github.nimiplatform.rill.metrics.v1`
 * whenever a connected Runtime scope exposes `scope.client.integration`.
 */
export function attachRillMetricsIntegrationProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly store?: RillMetricsStoreBridge;
  } = {},
): () => void {
  const store = options.store ?? createDefaultRillMetricsStore();

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveIntegrationProviderFromScope(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveRillMetricsIntegrationScope(provider, store, controller.signal)
      .catch(() => undefined)
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
