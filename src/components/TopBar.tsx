import React from 'react';
import {
  BarChart3,
  Code2,
  Database,
  Download,
  Moon,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import type { ActiveView, Dataset } from '@/core/types';
import { RillLogoBadge } from './RillLogo';

interface TopBarProps {
  readonly datasets: readonly Dataset[];
  readonly activeDataset: Dataset;
  readonly activeView: ActiveView;
  readonly modelCount: number;
  readonly resolvedTheme: 'light' | 'dark';
  readonly aiOpen: boolean;
  readonly onSelectDataset: (datasetId: string) => void;
  readonly onChangeView: (view: ActiveView) => void;
  readonly onOpenImport: () => void;
  readonly onExportCsv: () => void;
  readonly onExportJson: () => void;
  readonly onToggleTheme: () => void;
  readonly onToggleAi: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  datasets,
  activeDataset,
  activeView,
  modelCount,
  resolvedTheme,
  aiOpen,
  onSelectDataset,
  onChangeView,
  onOpenImport,
  onExportCsv,
  onExportJson,
  onToggleTheme,
  onToggleAi,
}) => {
  return (
    <header
      className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5"
      style={{
        backgroundColor: 'var(--rill-header-bg)',
        borderColor: 'var(--rill-border)',
      }}
    >
      {/* Left: Brand + Active Dataset Selector */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2">
          <RillLogoBadge size={28} />
          <div className="flex flex-col leading-none">
            <span className="text-sm font-bold tracking-tight">Rill</span>
            <span
              className="text-[10px] font-medium uppercase tracking-wider"
              style={{ color: 'var(--rill-muted)' }}
            >
              Operational BI
            </span>
          </div>
        </div>

        <span
          className="hidden h-5 w-px sm:inline-block"
          style={{ backgroundColor: 'var(--rill-border)' }}
        />

        <div className="flex items-center gap-1.5">
          <Database className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--rill-accent-mid)' }} />
          <label className="sr-only" htmlFor="rill-dataset-select">
            Active Dataset
          </label>
          <select
            id="rill-dataset-select"
            value={activeDataset.id}
            onChange={(e) => onSelectDataset(e.target.value)}
            className="max-w-[230px] truncate rounded-md border px-2 py-1 text-xs font-semibold outline-none transition-colors focus:ring-2"
            style={{
              backgroundColor: 'var(--rill-surface-subtle)',
              borderColor: 'var(--rill-border)',
              color: 'var(--rill-text)',
            }}
          >
            {datasets.map((ds) => (
              <option key={ds.id} value={ds.id}>
                {ds.name} ({ds.rows.length})
              </option>
            ))}
          </select>
          <span
            className="hidden rounded px-1.5 py-0.5 font-mono text-[11px] lg:inline-block"
            style={{
              backgroundColor: 'var(--rill-surface-subtle)',
              color: 'var(--rill-muted)',
            }}
          >
            {activeDataset.tableName}
          </span>
        </div>
      </div>

      {/* Center: Primary Navigation Tabs */}
      <nav
        aria-label="Workspace views"
        className="flex items-center rounded-lg border p-0.5"
        style={{
          backgroundColor: 'var(--rill-surface-subtle)',
          borderColor: 'var(--rill-border)',
        }}
      >
        <button
          type="button"
          data-testid="rill-nav-explore"
          onClick={() => onChangeView('explore')}
          className="flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-all"
          style={
            activeView === 'explore'
              ? {
                  backgroundColor: 'var(--rill-surface)',
                  color: 'var(--rill-accent)',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                }
              : { color: 'var(--rill-text-secondary)' }
          }
        >
          <BarChart3 className="h-3.5 w-3.5" />
          <span>Explore</span>
        </button>

        <button
          type="button"
          data-testid="rill-nav-sql"
          onClick={() => onChangeView('sql')}
          className="flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-all"
          style={
            activeView === 'sql'
              ? {
                  backgroundColor: 'var(--rill-surface)',
                  color: 'var(--rill-accent)',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                }
              : { color: 'var(--rill-text-secondary)' }
          }
        >
          <Code2 className="h-3.5 w-3.5" />
          <span>SQL Models</span>
          <span
            data-testid="rill-model-count"
            className="tabular-nums rounded-full px-1.5 py-0.2 text-[10px] font-bold"
            style={{
              backgroundColor: 'var(--rill-accent-soft)',
              color: 'var(--rill-accent)',
            }}
          >
            {modelCount}
          </span>
        </button>
      </nav>

      {/* Right: Data IO, Theme, On-Demand AI Analyst */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenImport}
          title="Import local CSV or JSON dataset"
          className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors hover:opacity-90"
          style={{
            backgroundColor: 'var(--rill-surface)',
            borderColor: 'var(--rill-border)',
            color: 'var(--rill-text-secondary)',
          }}
        >
          <Upload className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Import</span>
        </button>

        <div
          className="hidden items-center overflow-hidden rounded-md border md:flex"
          style={{
            borderColor: 'var(--rill-border)',
            backgroundColor: 'var(--rill-surface)',
          }}
        >
          <button
            type="button"
            onClick={onExportCsv}
            title="Export active dataset as CSV"
            className="flex items-center gap-1 border-r px-2 py-1.5 text-xs font-medium transition-colors hover:opacity-80"
            style={{
              borderColor: 'var(--rill-border)',
              color: 'var(--rill-text-secondary)',
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={onExportJson}
            title="Export active dataset as JSON"
            className="px-2 py-1.5 text-xs font-medium transition-colors hover:opacity-80"
            style={{ color: 'var(--rill-text-secondary)' }}
          >
            JSON
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="flex h-8 w-8 items-center justify-center rounded-md border transition-colors hover:opacity-85"
          style={{
            backgroundColor: 'var(--rill-surface)',
            borderColor: 'var(--rill-border)',
            color: 'var(--rill-text-secondary)',
          }}
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          data-testid="rill-open-ai-btn"
          onClick={onToggleAi}
          className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-all hover:opacity-95"
          style={{
            background: aiOpen
              ? 'var(--rill-accent-hover)'
              : 'linear-gradient(135deg, #4f46e5 0%, #3524c7 100%)',
          }}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>AI Analyst</span>
        </button>
      </div>
    </header>
  );
};
