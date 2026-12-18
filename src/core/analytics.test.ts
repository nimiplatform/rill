import { describe, expect, it } from 'vitest';
import {
  applyCrossFilters,
  computeDimensionLeaderboard,
  computeMeasureValue,
  computeTimeSeries,
  executeSqlQuery,
  filterByTimeRange,
  SqlEngineError,
  toggleDimensionFilter,
} from '@/core/analytics';
import {
  importDatasetFromCsv,
  importDatasetFromJson,
  serializeRowsToCsv,
  serializeRowsToJson,
} from '@/core/io';
import {
  buildEcommerceFulfillmentDataset,
  buildSaasTelemetryDataset,
  createInitialWorkspace,
} from '@/core/seed';

describe('Preloaded Operational Datasets', () => {
  it('seeds SaaS Telemetry with 180 rows across 6 months and E-Commerce with 120 rows', () => {
    const saas = buildSaasTelemetryDataset();
    const ecom = buildEcommerceFulfillmentDataset();

    expect(saas.rows).toHaveLength(180);
    expect(saas.tableName).toBe('saas_telemetry');
    expect(saas.dimensions.map((d) => d.column)).toEqual([
      'region',
      'plan',
      'channel',
      'product',
    ]);

    expect(ecom.rows).toHaveLength(120);
    expect(ecom.tableName).toBe('ecommerce_fulfillment');
    expect(ecom.measures).toHaveLength(4);
  });
});

describe('In-Browser Analytical SQL Engine (Zero eval)', () => {
  const workspace = createInitialWorkspace();
  const datasets = workspace.datasets;

  it('evaluates SELECT, WHERE, GROUP BY, SUM, AVG, COUNT, MIN, MAX, ORDER BY, and LIMIT', () => {
    const res = executeSqlQuery(
      `
      SELECT
        region,
        SUM(net_revenue) AS total_rev,
        ROUND(AVG(margin_pct), 2) AS avg_margin,
        COUNT(*) AS row_cnt,
        MIN(net_revenue) AS min_rev,
        MAX(net_revenue) AS max_rev
      FROM saas_telemetry
      WHERE date >= '2026-04-01' AND plan IN ('Enterprise', 'Growth')
      GROUP BY region
      ORDER BY total_rev DESC
      LIMIT 3
      `,
      datasets,
    );

    expect(res.tableName).toBe('saas_telemetry');
    expect(res.columns).toEqual([
      'region',
      'total_rev',
      'avg_margin',
      'row_cnt',
      'min_rev',
      'max_rev',
    ]);
    expect(res.rows.length).toBe(3);

    const rev0 = Number(res.rows[0]!.total_rev);
    const rev1 = Number(res.rows[1]!.total_rev);
    const rev2 = Number(res.rows[2]!.total_rev);
    expect(rev0).toBeGreaterThanOrEqual(rev1);
    expect(rev1).toBeGreaterThanOrEqual(rev2);
    expect(Number(res.rows[0]!.min_rev)).toBeLessThanOrEqual(Number(res.rows[0]!.max_rev));
  });

  it('supports arithmetic ratios, NULLIF, SUBSTR, HAVING, and positional/alias GROUP BY', () => {
    const res = executeSqlQuery(
      `
      SELECT
        SUBSTR(date, 1, 7) AS month,
        SUM(net_revenue) AS revenue,
        ROUND(SUM(gross_profit) * 100.0 / NULLIF(SUM(net_revenue), 0), 1) AS weighted_margin
      FROM saas_telemetry
      GROUP BY month
      HAVING SUM(net_revenue) > 100000
      ORDER BY month ASC
      `,
      datasets,
    );

    expect(res.rows.length).toBe(6);
    expect(res.rows[0]!.month).toBe('2026-01');
    expect(res.rows[5]!.month).toBe('2026-06');
    for (const row of res.rows) {
      expect(Number(row.weighted_margin)).toBeGreaterThan(50);
      expect(Number(row.weighted_margin)).toBeLessThan(90);
    }
  });

  it('supports COUNT(DISTINCT col), LIKE, BETWEEN, and CASE WHEN', () => {
    const res = executeSqlQuery(
      `
      SELECT
        CASE WHEN plan = 'Enterprise' THEN 'High-Touch' ELSE 'Self-Serve' END AS segment,
        COUNT(DISTINCT region) AS active_regions,
        COUNT(*) AS rows
      FROM saas_telemetry
      WHERE date BETWEEN '2026-01-01' AND '2026-03-31' AND region LIKE '%A%'
      GROUP BY segment
      ORDER BY rows DESC
      `,
      datasets,
    );

    expect(res.rows.length).toBe(2);
    expect(Number(res.rows[0]!.active_regions)).toBeGreaterThanOrEqual(1);
  });

  it('strictly blocks mutating SQL statements (read-only enforcement)', () => {
    expect(() => executeSqlQuery('DELETE FROM saas_telemetry', datasets)).toThrow(SqlEngineError);
    expect(() => executeSqlQuery('DROP TABLE saas_telemetry', datasets)).toThrow(/read-only/i);
    expect(() =>
      executeSqlQuery("UPDATE saas_telemetry SET net_revenue = 0 WHERE region = 'EMEA'", datasets),
    ).toThrow(SqlEngineError);
    expect(() =>
      executeSqlQuery('SELECT * FROM saas_telemetry; DROP TABLE saas_telemetry', datasets),
    ).toThrow(SqlEngineError);
  });
});

describe('Multi-Dimension Cross-Filtering & Time-Range Rollups', () => {
  const saas = buildSaasTelemetryDataset();
  const netRevenueMeasure = saas.measures[0]!;

  it('slices 7D, 30D, 90D, and YTD windows with prior-period comparisons', () => {
    const w7 = filterByTimeRange(saas.rows, saas.dateColumn, '7D');
    const w30 = filterByTimeRange(saas.rows, saas.dateColumn, '30D');
    const w90 = filterByTimeRange(saas.rows, saas.dateColumn, '90D');
    const wYtd = filterByTimeRange(saas.rows, saas.dateColumn, 'YTD');

    expect(w7.currentRows).toHaveLength(7);
    expect(w7.priorRows).toHaveLength(7);
    expect(w30.currentRows).toHaveLength(30);
    expect(w30.priorRows).toHaveLength(30);
    expect(w90.currentRows).toHaveLength(90);
    expect(w90.priorRows).toHaveLength(90);
    expect(wYtd.currentRows).toHaveLength(180);

    const ts = computeTimeSeries(
      w90.currentRows,
      w90.priorRows,
      saas.dateColumn,
      netRevenueMeasure,
      true,
    );
    expect(ts.currentTotal).toBeGreaterThan(0);
    expect(ts.priorTotal).toBeGreaterThan(0);
    expect(ts.deltaPct).not.toBeNull();
    expect(ts.points.length).toBeGreaterThan(5);
  });

  it('cross-filters KPI totals and other leaderboards while keeping sibling options clickable', () => {
    const window90 = filterByTimeRange(saas.rows, saas.dateColumn, '90D');
    const unfilteredRev = computeMeasureValue(window90.currentRows, netRevenueMeasure);

    const filters1 = toggleDimensionFilter({}, 'region', 'North America');
    const filteredRows1 = applyCrossFilters(window90.currentRows, filters1);
    const filteredRev1 = computeMeasureValue(filteredRows1, netRevenueMeasure);

    expect(filteredRows1.length).toBeLessThan(window90.currentRows.length);
    expect(filteredRev1).toBeLessThan(unfilteredRev);
    expect(filteredRows1.every((r) => r.region === 'North America')).toBe(true);

    // Region leaderboard still shows all 4 regions with North America marked selected
    const regionBoard = computeDimensionLeaderboard(
      window90.currentRows,
      window90.priorRows,
      filters1,
      saas.dimensions[0]!,
      netRevenueMeasure,
      true,
    );
    expect(regionBoard.entries).toHaveLength(4);
    expect(regionBoard.entries.find((e) => e.value === 'North America')?.selected).toBe(true);
    expect(regionBoard.entries.find((e) => e.value === 'EMEA')?.selected).toBe(false);

    // Plan leaderboard sums to North America's filtered revenue
    const planBoard = computeDimensionLeaderboard(
      window90.currentRows,
      window90.priorRows,
      filters1,
      saas.dimensions[1]!,
      netRevenueMeasure,
      true,
    );
    const planSum = planBoard.entries.reduce((acc, e) => acc + e.currentValue, 0);
    expect(planSum).toBe(filteredRev1);

    // Clicking North America again toggles the filter cleanly off
    const filtersReset = toggleDimensionFilter(filters1, 'region', 'North America');
    expect(Object.keys(filtersReset)).toHaveLength(0);
  });
});

describe('CSV and JSON Import / Export', () => {
  it('parses RFC 4180 CSV with quoted commas, infers schema, and round-trips CSV/JSON', () => {
    const csv = [
      'date,account_name,region,arr,margin_pct',
      '2026-06-01,"Acme, Inc.",North America,"$42,500",81.5%',
      '2026-06-02,"Globex ""Core""",EMEA,28000,74.2',
    ].join('\r\n');

    const imported = importDatasetFromCsv('Q2 Accounts.csv', csv, ['saas_telemetry']);
    expect(imported.tableName).toBe('q2_accounts');
    expect(imported.dateColumn).toBe('date');
    expect(imported.rows).toHaveLength(2);
    expect(imported.rows[0]!.account_name).toBe('Acme, Inc.');
    expect(imported.rows[0]!.arr).toBe(42500);
    expect(imported.rows[0]!.margin_pct).toBe(81.5);
    expect(imported.rows[1]!.account_name).toBe('Globex "Core"');
    expect(imported.measures.length).toBeGreaterThanOrEqual(2);
    expect(imported.dimensions.some((d) => d.column === 'region')).toBe(true);

    // Query the imported table directly with the SQL engine
    const sqlRes = executeSqlQuery(
      'SELECT region, SUM(arr) AS total_arr FROM q2_accounts GROUP BY region ORDER BY total_arr DESC',
      [imported],
    );
    expect(sqlRes.rows[0]!.region).toBe('North America');
    expect(sqlRes.rows[0]!.total_arr).toBe(42500);

    // Serialize back to CSV & JSON and re-import JSON
    const exportedCsv = serializeRowsToCsv(
      imported.columns.map((c) => c.name),
      imported.rows,
    );
    expect(exportedCsv).toContain('"Acme, Inc."');
    expect(exportedCsv).toContain('"Globex ""Core"""');

    const exportedJson = serializeRowsToJson(imported.rows);
    const reimported = importDatasetFromJson('accounts_backup.json', exportedJson, [
      'q2_accounts',
    ]);
    expect(reimported.rows).toHaveLength(2);
    expect(reimported.rows[0]!.arr).toBe(42500);
  });
});
