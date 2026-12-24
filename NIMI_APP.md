# Rill — Operational BI Explorer & SQL Modeling Console

Rill is a local-first operational business intelligence explorer and analytical SQL workbench inspired by Rill Data. Inspect multi-dimensional operational metrics with interactive SVG time-series sparklines and period-over-period comparisons, cross-filter every KPI and dimension leaderboard in one click, author and run read-only analytical SQL models directly in the browser, import CSV or JSON datasets locally, and invoke an optional **AI BI & SQL Analyst** on demand.

## First Steps

1. **Explore live operational datasets right away** — Rill opens directly into a local workspace preloaded with *SaaS Revenue & Usage Telemetry* (180 multi-dimensional rows across 6 months, regions, plan tiers, channels, and product lines) and *E-Commerce Fulfillment & Margins* (120 rows across regions, categories, fulfillment centers, and channels). No sign-in, external warehouse, or backend database is required.
2. **Cross-filter KPIs and Dimension Leaderboards** — Click any value in a dimension leaderboard (such as `North America`, `Enterprise`, or `Product-Led`) to cross-filter every KPI card, SVG time-series sparkline, period-over-period delta badge, and every other dimension breakdown simultaneously. Switch time windows (`7D`, `30D`, `90D`, `YTD`) or toggle prior-period comparison at any time.
3. **Model with the In-Browser Analytical SQL Console** — Switch to **SQL Models** to run read-only `SELECT` queries supporting `SUM`, `AVG`, `COUNT`, `MIN`, `MAX`, `WHERE`, `GROUP BY`, `HAVING`, `ORDER BY`, and `LIMIT`, inspect live tabular results alongside an automatic SVG bar-chart preview, and save reusable query models to your workspace.
4. **Import and Export CSV or JSON** — Drag and drop local `.csv` or `.json` files to add new operational tables that immediately work across both the Explore dashboard and SQL console, or export any dataset or SQL query result to CSV or JSON.

## Optional AI BI & SQL Analyst (Nimi Runtime)

Click **AI Analyst** in the top toolbar whenever you want on-demand AI assistance powered by your connected Nimi PC (`bi_analyst` text generation slot):

- Ask a natural-language business question (or click the built-in sample question) about the active dataset.
- Rill generates a structured executive summary, key findings, and an analytical SQL query, then validates and executes that SQL live against your local dataset so you can verify real numbers before saving.
- Click **Run & Save Query Model** to persist the query model into your workspace and open its full live result table and bar chart.

If Nimi is not connected yet or the `bi_analyst` slot is unconfigured, invoking the AI Analyst opens Nimi Center to guide setup while keeping all local datasets, cross-filters, and saved query models intact.

## Cross-App Metrics Integration

When connected to Nimi Runtime, Rill passively provides the local integration `io.github.nimiplatform.rill.metrics.v1` exposing two read-only operations for approved Nimi Apps: `metrics.get_summary` (workspace dataset list, KPI totals, and dimension breakdown) and `metrics.run_query` (validated read-only SQL execution against local datasets).

## Data & Privacy

- All datasets, saved SQL models, cross-filter selections, and theme preferences are stored locally in your browser's `localStorage` on this device.
- Rill makes no direct third-party network requests and collects no telemetry.
- Only the natural-language question and active dataset schema summary you explicitly submit inside the **AI BI & SQL Analyst** drawer are sent to your configured Nimi Runtime model slot.
- Export portable CSV or JSON files at any time.

## Limitations

- This standalone local-first edition evaluates analytical SQL completely in the browser without the upstream Go runtime, DuckDB/ClickHouse connectors, S3/GCS cloud ingestion, or Rill Cloud multi-user deployment server.
- Supported SQL is intentionally read-only single-table analytical `SELECT` (`WHERE`, `GROUP BY`, `HAVING`, `ORDER BY`, `LIMIT`, aggregates, arithmetic, and common scalar helpers); DDL/DML writes and multi-table joins are not executed locally.

## Help & Upstream Project

- [Nimi fork](https://github.com/nimiplatform/rill) · [Report an issue](https://github.com/nimiplatform/nimi/issues)
- Upstream Rill project (Apache-2.0 License): https://github.com/rilldata/rill
- Upstream Rill documentation: https://docs.rilldata.com
