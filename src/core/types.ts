export type CellValue = string | number | boolean | null;

export type DataRow = Readonly<Record<string, CellValue>>;

export type ColumnType = 'date' | 'number' | 'string' | 'boolean';

export interface ColumnSchema {
  readonly name: string;
  readonly label: string;
  readonly type: ColumnType;
}

export type MeasureAggregation = 'sum' | 'avg' | 'count' | 'ratio';

export type MeasureFormat = 'currency' | 'percent' | 'number' | 'compact';

export interface MeasureSpec {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly aggregation: MeasureAggregation;
  readonly column: string;
  readonly denominatorColumn?: string;
  readonly multiplier?: number;
  readonly format: MeasureFormat;
}

export interface DimensionSpec {
  readonly column: string;
  readonly label: string;
}

export interface Dataset {
  readonly id: string;
  readonly tableName: string;
  readonly name: string;
  readonly description: string;
  readonly dateColumn: string | null;
  readonly columns: readonly ColumnSchema[];
  readonly measures: readonly MeasureSpec[];
  readonly dimensions: readonly DimensionSpec[];
  readonly rows: readonly DataRow[];
  readonly source: 'seed' | 'import';
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SavedQueryModel {
  readonly id: string;
  readonly title: string;
  readonly datasetId: string;
  readonly sql: string;
  readonly description?: string;
  readonly createdBy: 'seed' | 'user' | 'ai';
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type TimeRangeKey = '7D' | '30D' | '90D' | 'YTD';

export type ActiveView = 'explore' | 'sql';

export type ThemePreference = 'auto' | 'light' | 'dark';

export type DimensionFilters = Readonly<Record<string, readonly string[]>>;

export interface WorkspaceState {
  readonly version: 1;
  readonly activeDatasetId: string;
  readonly activeView: ActiveView;
  readonly timeRange: TimeRangeKey;
  readonly compareEnabled: boolean;
  readonly selectedMeasureId: string;
  readonly filters: DimensionFilters;
  readonly datasets: readonly Dataset[];
  readonly savedModels: readonly SavedQueryModel[];
  readonly activeModelId: string | null;
  readonly theme: ThemePreference;
}

export interface SqlQueryResult {
  readonly columns: readonly string[];
  readonly rows: readonly DataRow[];
  readonly rowCount: number;
  readonly executionMs: number;
  readonly tableName: string;
}

export interface TimeSeriesPoint {
  readonly date: string;
  readonly label: string;
  readonly value: number;
  readonly priorValue: number | null;
}

export interface MeasureTimeSeries {
  readonly measure: MeasureSpec;
  readonly currentTotal: number;
  readonly priorTotal: number | null;
  readonly deltaAbs: number | null;
  readonly deltaPct: number | null;
  readonly points: readonly TimeSeriesPoint[];
}

export interface LeaderboardEntry {
  readonly value: string;
  readonly currentValue: number;
  readonly priorValue: number | null;
  readonly sharePct: number;
  readonly deltaPct: number | null;
  readonly rowCount: number;
  readonly selected: boolean;
}

export interface DimensionLeaderboard {
  readonly dimension: DimensionSpec;
  readonly total: number;
  readonly entries: readonly LeaderboardEntry[];
}
