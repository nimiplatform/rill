> **Independent Nimi adaptation** of [rilldata/rill](https://github.com/rilldata/rill)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# Rill (Nimi App Adaptation)

Local-first operational BI explorer and analytical SQL workbench adapted from [rilldata/rill](https://github.com/rilldata/rill) (baseline commit `8e8751b`, Apache-2.0 License) for Nimi (`managed-web` + `web` carriers).

## Features

- **Explore Metrics Dashboard**: Clickable dimension leaderboard cross-filtering, interactive SVG time-series sparklines, `7D | 30D | 90D | YTD` time windows, and prior-period delta comparison.
- **In-Browser Analytical SQL Engine**: Zero-`eval` read-only SQL parser and evaluator (`SELECT`, `SUM`, `AVG`, `COUNT`, `MIN`, `MAX`, `WHERE`, `GROUP BY`, `HAVING`, `ORDER BY`, `LIMIT`, arithmetic & scalar functions) with instant SVG bar-chart preview and saved query models.
- **CSV / JSON Ingestion & Export**: Drag-and-drop CSV/JSON dataset importer with automatic schema/measure inference plus CSV/JSON export, persisted in `localStorage`.
- **On-Demand AI BI & SQL Analyst**: Uses Nimi Runtime `bi_analyst` (`text.generate`) slot behind `requireNimiRuntime`, validates generated SQL live against the local dataset, and provides 1-click query model saving.
- **Cross-App Integration**: Passively serves `io.github.nimiplatform.rill.metrics.v1` (`metrics.get_summary`, `metrics.run_query`).

## Development Commands

```bash
pnpm install
pnpm exec nimi-app sync
pnpm exec tsc --noEmit
pnpm test
pnpm run build
pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```

## License

Preserved upstream [Apache License 2.0](./LICENSE.md).
