import type {
  DataRow,
  Dataset,
  SavedQueryModel,
  WorkspaceState,
} from './types';

export const RILL_STORAGE_KEY = 'nimi.rill.workspace.v1';

// Deterministic Mulberry32 PRNG so preloaded datasets are reproducible and tiny in bundle size
function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addDaysIso(startIso: string, days: number): string {
  const [y, m, d] = startIso.split('-').map(Number);
  const ms = Date.UTC(y!, m! - 1, d!) + days * 86_400_000;
  const dt = new Date(ms);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function buildSaasTelemetryDataset(): Dataset {
  const rand = createPrng(20260401);
  const regions = [
    { name: 'North America', weight: 1.52, marginBias: 0.05 },
    { name: 'EMEA', weight: 1.18, marginBias: 0.02 },
    { name: 'APAC', weight: 0.96, marginBias: -0.01 },
    { name: 'LATAM', weight: 0.64, marginBias: -0.03 },
  ] as const;

  const plans = [
    { name: 'Enterprise', revBase: 16800, marginBase: 0.81, seats: 95 },
    { name: 'Growth', revBase: 9400, marginBase: 0.74, seats: 54 },
    { name: 'Pro', revBase: 4800, marginBase: 0.68, seats: 28 },
    { name: 'Starter', revBase: 1950, marginBase: 0.61, seats: 12 },
  ] as const;

  const channels = [
    { name: 'Direct Sales', mult: 1.24 },
    { name: 'Product-Led', mult: 1.12 },
    { name: 'Partner', mult: 0.91 },
    { name: 'Inbound', mult: 0.86 },
  ] as const;

  const products = [
    { name: 'Analytics Core', mult: 1.18 },
    { name: 'AI Copilot', mult: 1.15 },
    { name: 'Data Pipelines', mult: 0.94 },
    { name: 'Governance', mult: 0.82 },
  ] as const;

  // 180 rows spanning 6 months (2026-01-01 .. 2026-06-29, 1 operational cohort record per day)
  const rows: DataRow[] = [];
  for (let day = 0; day < 180; day += 1) {
    const date = addDaysIso('2026-01-01', day);
    const region = regions[(day + Math.floor(day / 16)) % regions.length]!;
    const plan = plans[(day * 3 + Math.floor(day / 7)) % plans.length]!;
    const channel = channels[(day * 5 + Math.floor(day / 11)) % channels.length]!;
    const product = products[(day * 7 + Math.floor(day / 13)) % products.length]!;

    // Upward growth trend across the 6 months + smooth weekly seasonality
    const growthFactor = 1 + (day / 180) * 0.34;
    const seasonal = 1 + 0.08 * Math.sin((day / 14) * Math.PI);
    const jitter = 0.88 + rand() * 0.26;

    const netRevenue = Math.round(
      plan.revBase * region.weight * channel.mult * product.mult * growthFactor * seasonal * jitter,
    );
    const marginRatio = Math.max(
      0.46,
      Math.min(0.89, plan.marginBase + region.marginBias + (rand() - 0.45) * 0.07),
    );
    const cost = Math.round(netRevenue * (1 - marginRatio));
    const grossProfit = netRevenue - cost;
    const marginPct = Number(((grossProfit / Math.max(1, netRevenue)) * 100).toFixed(1));
    const activeWorkspaces = Math.max(
      4,
      Math.round(plan.seats * region.weight * (0.9 + (day / 180) * 0.25) * (0.85 + rand() * 0.3)),
    );
    const queriesRun = Math.round(activeWorkspaces * (420 + rand() * 260));
    const expansionMrr = Math.round(netRevenue * (0.07 + rand() * 0.11));
    const churnedMrr = Math.round(netRevenue * (0.015 + rand() * 0.032));

    rows.push({
      date,
      region: region.name,
      plan: plan.name,
      channel: channel.name,
      product: product.name,
      net_revenue: netRevenue,
      cost,
      gross_profit: grossProfit,
      margin_pct: marginPct,
      active_workspaces: activeWorkspaces,
      queries_run: queriesRun,
      expansion_mrr: expansionMrr,
      churned_mrr: churnedMrr,
    });
  }

  return {
    id: 'ds-saas-telemetry',
    tableName: 'saas_telemetry',
    name: 'SaaS Revenue & Usage Telemetry',
    description:
      '180 daily operational revenue, margin, workspace adoption, and query volume cohorts across 6 months, 4 regions, 4 plan tiers, 4 acquisition channels, and 4 product lines.',
    dateColumn: 'date',
    columns: [
      { name: 'date', label: 'Date', type: 'date' },
      { name: 'region', label: 'Region', type: 'string' },
      { name: 'plan', label: 'Plan Tier', type: 'string' },
      { name: 'channel', label: 'Channel', type: 'string' },
      { name: 'product', label: 'Product Line', type: 'string' },
      { name: 'net_revenue', label: 'Net Revenue', type: 'number' },
      { name: 'cost', label: 'Cloud & COGS', type: 'number' },
      { name: 'gross_profit', label: 'Gross Profit', type: 'number' },
      { name: 'margin_pct', label: 'Margin %', type: 'number' },
      { name: 'active_workspaces', label: 'Active Workspaces', type: 'number' },
      { name: 'queries_run', label: 'Queries Run', type: 'number' },
      { name: 'expansion_mrr', label: 'Expansion MRR', type: 'number' },
      { name: 'churned_mrr', label: 'Churned MRR', type: 'number' },
    ],
    measures: [
      {
        id: 'm-net-revenue',
        label: 'Net Revenue',
        description: 'Total recognized net recurring & usage revenue',
        aggregation: 'sum',
        column: 'net_revenue',
        format: 'currency',
      },
      {
        id: 'm-gross-margin',
        label: 'Gross Margin',
        description: 'Weighted gross profit divided by net revenue',
        aggregation: 'ratio',
        column: 'gross_profit',
        denominatorColumn: 'net_revenue',
        multiplier: 100,
        format: 'percent',
      },
      {
        id: 'm-gross-profit',
        label: 'Gross Profit',
        description: 'Net revenue minus cloud infrastructure & support COGS',
        aggregation: 'sum',
        column: 'gross_profit',
        format: 'currency',
      },
      {
        id: 'm-active-workspaces',
        label: 'Active Workspaces',
        description: 'Total active customer workspaces across cohorts',
        aggregation: 'sum',
        column: 'active_workspaces',
        format: 'compact',
      },
    ],
    dimensions: [
      { column: 'region', label: 'Region' },
      { column: 'plan', label: 'Plan Tier' },
      { column: 'channel', label: 'Acquisition Channel' },
      { column: 'product', label: 'Product Line' },
    ],
    rows,
    source: 'seed',
    createdAt: '2026-06-29T00:00:00.000Z',
    updatedAt: '2026-06-29T00:00:00.000Z',
  };
}

export function buildEcommerceFulfillmentDataset(): Dataset {
  const rand = createPrng(20260628);
  const regions = [
    { name: 'US West', mult: 1.32, shipRate: 0.085 },
    { name: 'US East', mult: 1.44, shipRate: 0.078 },
    { name: 'EU Central', mult: 1.08, shipRate: 0.094 },
    { name: 'APAC Hub', mult: 0.92, shipRate: 0.088 },
  ] as const;

  const categories = [
    { name: 'Electronics', aov: 248, cogsRate: 0.64 },
    { name: 'Home & Living', aov: 142, cogsRate: 0.54 },
    { name: 'Apparel', aov: 89, cogsRate: 0.46 },
    { name: 'Outdoor Gear', aov: 176, cogsRate: 0.52 },
  ] as const;

  const centers = ['Reno FC', 'Newark FC', 'Frankfurt FC', 'Tokyo FC'] as const;
  const channels = [
    { name: 'Direct Web', mult: 1.22, feeRate: 0.025 },
    { name: 'Mobile App', mult: 1.15, feeRate: 0.02 },
    { name: 'Marketplace', mult: 0.96, feeRate: 0.11 },
  ] as const;

  // 120 rows across 4 months (2026-03-01 .. 2026-06-28)
  const rows: DataRow[] = [];
  for (let day = 0; day < 120; day += 1) {
    const date = addDaysIso('2026-03-01', day);
    const regionIdx = (day + Math.floor(day / 12)) % regions.length;
    const region = regions[regionIdx]!;
    const category = categories[(day * 3 + Math.floor(day / 5)) % categories.length]!;
    const center = centers[regionIdx]!;
    const channel = channels[(day * 5 + Math.floor(day / 9)) % channels.length]!;

    const trend = 1 + (day / 120) * 0.24;
    const weekendWave = 1 + 0.1 * Math.cos((day / 7) * Math.PI * 2);
    const orders = Math.max(
      18,
      Math.round((64 + rand() * 44) * region.mult * channel.mult * trend * weekendWave),
    );
    const unitsFulfilled = Math.round(orders * (1.35 + rand() * 0.65));
    const gmv = Math.round(orders * category.aov * (0.9 + rand() * 0.22));
    const cogs = Math.round(gmv * (category.cogsRate + (rand() - 0.5) * 0.05));
    const shippingCost = Math.round(gmv * (region.shipRate + (rand() - 0.5) * 0.015));
    const platformFee = Math.round(gmv * channel.feeRate);
    const netMargin = gmv - cogs - shippingCost - platformFee;
    const returnRatePct = Number((2.2 + rand() * 4.8).toFixed(1));

    rows.push({
      date,
      region: region.name,
      category: category.name,
      fulfillment_center: center,
      channel: channel.name,
      orders,
      units_fulfilled: unitsFulfilled,
      gmv,
      cogs,
      shipping_cost: shippingCost,
      net_margin: netMargin,
      return_rate_pct: returnRatePct,
    });
  }

  return {
    id: 'ds-ecommerce-fulfillment',
    tableName: 'ecommerce_fulfillment',
    name: 'E-Commerce Fulfillment & Margins',
    description:
      '120 daily fulfillment cohorts tracking GMV, COGS, shipping expenses, net margin, order volume, units shipped, and return rates across 4 hubs.',
    dateColumn: 'date',
    columns: [
      { name: 'date', label: 'Date', type: 'date' },
      { name: 'region', label: 'Region', type: 'string' },
      { name: 'category', label: 'Category', type: 'string' },
      { name: 'fulfillment_center', label: 'Fulfillment Center', type: 'string' },
      { name: 'channel', label: 'Channel', type: 'string' },
      { name: 'orders', label: 'Orders', type: 'number' },
      { name: 'units_fulfilled', label: 'Units Fulfilled', type: 'number' },
      { name: 'gmv', label: 'GMV', type: 'number' },
      { name: 'cogs', label: 'COGS', type: 'number' },
      { name: 'shipping_cost', label: 'Shipping Cost', type: 'number' },
      { name: 'net_margin', label: 'Net Margin', type: 'number' },
      { name: 'return_rate_pct', label: 'Return Rate %', type: 'number' },
    ],
    measures: [
      {
        id: 'm-gmv',
        label: 'Gross Merchandise Value',
        description: 'Total gross sales volume across fulfilled orders',
        aggregation: 'sum',
        column: 'gmv',
        format: 'currency',
      },
      {
        id: 'm-net-margin-pct',
        label: 'Net Margin %',
        description: 'Net margin after COGS, shipping, and channel fees',
        aggregation: 'ratio',
        column: 'net_margin',
        denominatorColumn: 'gmv',
        multiplier: 100,
        format: 'percent',
      },
      {
        id: 'm-units',
        label: 'Units Fulfilled',
        description: 'Total physical units picked, packed, and shipped',
        aggregation: 'sum',
        column: 'units_fulfilled',
        format: 'compact',
      },
      {
        id: 'm-aov',
        label: 'Avg Order Value',
        description: 'Gross merchandise value divided by order count',
        aggregation: 'ratio',
        column: 'gmv',
        denominatorColumn: 'orders',
        multiplier: 1,
        format: 'currency',
      },
    ],
    dimensions: [
      { column: 'region', label: 'Region' },
      { column: 'category', label: 'Product Category' },
      { column: 'fulfillment_center', label: 'Fulfillment Center' },
      { column: 'channel', label: 'Sales Channel' },
    ],
    rows,
    source: 'seed',
    createdAt: '2026-06-28T00:00:00.000Z',
    updatedAt: '2026-06-28T00:00:00.000Z',
  };
}

export function buildSeedSavedModels(): readonly SavedQueryModel[] {
  const ts = '2026-06-29T00:00:00.000Z';
  return [
    {
      id: 'mdl-saas-region-plan',
      title: 'Revenue & Margin by Region and Plan',
      datasetId: 'ds-saas-telemetry',
      description: 'Ranks region and plan cohorts by net revenue, gross profit, and weighted margin %.',
      sql: [
        'SELECT',
        '  region,',
        '  plan,',
        '  SUM(net_revenue) AS total_revenue,',
        '  SUM(gross_profit) AS total_profit,',
        '  ROUND(SUM(gross_profit) * 100.0 / NULLIF(SUM(net_revenue), 0), 1) AS margin_pct,',
        '  COUNT(*) AS cohorts',
        'FROM saas_telemetry',
        'GROUP BY region, plan',
        'ORDER BY total_revenue DESC',
        'LIMIT 12',
      ].join('\n'),
      createdBy: 'seed',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'mdl-saas-monthly-growth',
      title: 'Monthly Revenue & Workspace Rollup',
      datasetId: 'ds-saas-telemetry',
      description: 'Monthly trend of net revenue, expansion MRR, and active workspaces.',
      sql: [
        'SELECT',
        '  SUBSTR(date, 1, 7) AS month,',
        '  SUM(net_revenue) AS net_revenue,',
        '  SUM(expansion_mrr) AS expansion_mrr,',
        '  SUM(active_workspaces) AS active_workspaces',
        'FROM saas_telemetry',
        'GROUP BY month',
        'ORDER BY month ASC',
      ].join('\n'),
      createdBy: 'seed',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'mdl-ecom-hub-margins',
      title: 'Fulfillment Hub GMV & Margin Efficiency',
      datasetId: 'ds-ecommerce-fulfillment',
      description: 'Compares GMV, shipping cost, and net margin percentage across fulfillment hubs.',
      sql: [
        'SELECT',
        '  fulfillment_center,',
        '  category,',
        '  SUM(gmv) AS total_gmv,',
        '  SUM(net_margin) AS total_margin,',
        '  ROUND(SUM(net_margin) * 100.0 / NULLIF(SUM(gmv), 0), 1) AS margin_pct,',
        '  SUM(orders) AS total_orders',
        'FROM ecommerce_fulfillment',
        'GROUP BY fulfillment_center, category',
        'ORDER BY total_margin DESC',
        'LIMIT 10',
      ].join('\n'),
      createdBy: 'seed',
      createdAt: ts,
      updatedAt: ts,
    },
  ];
}

export function createInitialWorkspace(): WorkspaceState {
  const saas = buildSaasTelemetryDataset();
  const ecom = buildEcommerceFulfillmentDataset();
  const savedModels = buildSeedSavedModels();

  return {
    version: 1,
    activeDatasetId: saas.id,
    activeView: 'explore',
    timeRange: '90D',
    compareEnabled: true,
    selectedMeasureId: saas.measures[0]!.id,
    filters: {},
    datasets: [saas, ecom],
    savedModels,
    activeModelId: savedModels[0]!.id,
    theme: 'auto',
  };
}

export function loadWorkspace(): WorkspaceState {
  const fallback = createInitialWorkspace();
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(RILL_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fallback;
    }
    const obj = parsed as Partial<WorkspaceState>;
    if (
      obj.version !== 1 ||
      !Array.isArray(obj.datasets) ||
      obj.datasets.length === 0 ||
      !Array.isArray(obj.savedModels)
    ) {
      return fallback;
    }
    const datasets = obj.datasets as readonly Dataset[];
    const activeDataset =
      datasets.find((d) => d.id === obj.activeDatasetId) ?? datasets[0]!;
    const selectedMeasureId =
      activeDataset.measures.find((m) => m.id === obj.selectedMeasureId)?.id ??
      activeDataset.measures[0]?.id ??
      '';
    return {
      ...fallback,
      ...obj,
      version: 1,
      activeDatasetId: activeDataset.id,
      selectedMeasureId,
      filters: obj.filters && typeof obj.filters === 'object' ? obj.filters : {},
    };
  } catch {
    return fallback;
  }
}

export function saveWorkspace(workspace: WorkspaceState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(RILL_STORAGE_KEY, JSON.stringify(workspace));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function generateRillId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}
