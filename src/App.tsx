import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toggleDimensionFilter } from '@/core/analytics';
import { serializeRowsToCsv, serializeRowsToJson } from '@/core/io';
import { generateRillId, loadWorkspace, saveWorkspace } from '@/core/seed';
import type {
  ActiveView,
  Dataset,
  SavedQueryModel,
  TimeRangeKey,
  WorkspaceState,
} from '@/core/types';
import {
  createSavedModelFromAnalystDraft,
  type AnalystInsightDraft,
} from '@/nimi/analyst';
import { attachRillMetricsIntegrationProvider } from '@/nimi/metrics-provider';
import { attachPassiveNimiLifecycle } from '@/nimi/runtime';
import { AiAnalystDrawer } from '@/components/AiAnalystDrawer';
import { ExploreView } from '@/components/ExploreView';
import { ImportModal } from '@/components/ImportModal';
import { SqlWorkbenchView } from '@/components/SqlWorkbenchView';
import { TopBar } from '@/components/TopBar';

function detectSystemDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function triggerFileDownload(fileName: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const App: React.FC = () => {
  const [workspace, setWorkspace] = useState<WorkspaceState>(() => loadWorkspace());
  const [systemDark, setSystemDark] = useState<boolean>(() => detectSystemDark());
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const initialModel = useMemo(
    () =>
      workspace.savedModels.find((m) => m.id === workspace.activeModelId) ??
      workspace.savedModels[0] ??
      null,
    // Only used for initial draft hydration
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [sqlDraft, setSqlDraft] = useState<string>(
    initialModel?.sql ?? 'SELECT * FROM saas_telemetry LIMIT 25',
  );
  const [titleDraft, setTitleDraft] = useState<string>(
    initialModel?.title ?? 'SaaS Revenue Breakdown',
  );

  const workspaceRef = useRef<WorkspaceState>(workspace);
  workspaceRef.current = workspace;

  // Persist local workspace changes
  useEffect(() => {
    saveWorkspace(workspace);
  }, [workspace]);

  // Listen to OS color-scheme changes for surface_tone: auto
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const resolvedTheme: 'light' | 'dark' =
    workspace.theme === 'auto' ? (systemDark ? 'dark' : 'light') : workspace.theme;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = resolvedTheme;
    }
  }, [resolvedTheme]);

  // Passive Nimi lifecycle & cross-app metrics integration provider (zero startup prompts)
  useEffect(() => {
    const detachLifecycle = attachPassiveNimiLifecycle({
      // Local datasets, saved SQL models, and cross-filters stay strictly intact on transient disconnect
      onTransientDisconnect: () => undefined,
    });
    const detachProvider = attachRillMetricsIntegrationProvider({
      store: {
        readWorkspace: () => workspaceRef.current,
      },
    });
    return () => {
      detachProvider();
      detachLifecycle();
    };
  }, []);

  const activeDataset = useMemo(
    () =>
      workspace.datasets.find((ds) => ds.id === workspace.activeDatasetId) ??
      workspace.datasets[0]!,
    [workspace.datasets, workspace.activeDatasetId],
  );

  const handleSelectDataset = useCallback((datasetId: string) => {
    setWorkspace((prev) => {
      const target = prev.datasets.find((d) => d.id === datasetId);
      if (!target) return prev;
      return {
        ...prev,
        activeDatasetId: target.id,
        selectedMeasureId: target.measures[0]?.id ?? '',
        filters: {},
      };
    });
  }, []);

  const handleChangeView = useCallback((view: ActiveView) => {
    setWorkspace((prev) => ({ ...prev, activeView: view }));
  }, []);

  const handleChangeTimeRange = useCallback((timeRange: TimeRangeKey) => {
    setWorkspace((prev) => ({ ...prev, timeRange }));
  }, []);

  const handleToggleCompare = useCallback(() => {
    setWorkspace((prev) => ({ ...prev, compareEnabled: !prev.compareEnabled }));
  }, []);

  const handleSelectMeasure = useCallback((measureId: string) => {
    setWorkspace((prev) => ({ ...prev, selectedMeasureId: measureId }));
  }, []);

  const handleToggleFilter = useCallback((dimension: string, value: string) => {
    setWorkspace((prev) => ({
      ...prev,
      filters: toggleDimensionFilter(prev.filters, dimension, value),
    }));
  }, []);

  const handleClearFilters = useCallback(() => {
    setWorkspace((prev) => ({ ...prev, filters: {} }));
  }, []);

  const handleToggleTheme = useCallback(() => {
    setWorkspace((prev) => {
      const current = prev.theme === 'auto' ? (systemDark ? 'dark' : 'light') : prev.theme;
      return { ...prev, theme: current === 'dark' ? 'light' : 'dark' };
    });
  }, [systemDark]);

  const handleSelectModel = useCallback((model: SavedQueryModel) => {
    setSqlDraft(model.sql);
    setTitleDraft(model.title);
    setWorkspace((prev) => ({
      ...prev,
      activeModelId: model.id,
      activeView: 'sql',
    }));
  }, []);

  const handleSaveModel = useCallback((title: string, sql: string) => {
    const now = new Date().toISOString();
    const nextModel: SavedQueryModel = {
      id: generateRillId('mdl'),
      title: title.trim() || 'Saved SQL Model',
      datasetId: workspaceRef.current.activeDatasetId,
      sql: sql.trim(),
      createdBy: 'user',
      createdAt: now,
      updatedAt: now,
    };
    setWorkspace((prev) => ({
      ...prev,
      savedModels: [nextModel, ...prev.savedModels],
      activeModelId: nextModel.id,
    }));
  }, []);

  const handleDeleteModel = useCallback((modelId: string) => {
    setWorkspace((prev) => {
      if (prev.savedModels.length <= 1) return prev;
      const remaining = prev.savedModels.filter((m) => m.id !== modelId);
      const nextActive =
        prev.activeModelId === modelId ? (remaining[0]?.id ?? null) : prev.activeModelId;
      return {
        ...prev,
        savedModels: remaining,
        activeModelId: nextActive,
      };
    });
  }, []);

  const handleSaveAndRunAiModel = useCallback(
    (draft: AnalystInsightDraft, datasetId: string) => {
      const newModel = createSavedModelFromAnalystDraft(draft, datasetId);
      setSqlDraft(newModel.sql);
      setTitleDraft(newModel.title);
      setWorkspace((prev) => ({
        ...prev,
        activeDatasetId: datasetId,
        activeView: 'sql',
        savedModels: [newModel, ...prev.savedModels],
        activeModelId: newModel.id,
      }));
    },
    [],
  );

  const handleImportedDataset = useCallback((dataset: Dataset) => {
    setWorkspace((prev) => ({
      ...prev,
      activeDatasetId: dataset.id,
      selectedMeasureId: dataset.measures[0]?.id ?? '',
      filters: {},
      datasets: [...prev.datasets, dataset],
    }));
  }, []);

  const handleExportDatasetCsv = useCallback(() => {
    const csv = serializeRowsToCsv(
      activeDataset.columns.map((c) => c.name),
      activeDataset.rows,
    );
    triggerFileDownload(`${activeDataset.tableName}.csv`, csv, 'text/csv;charset=utf-8');
  }, [activeDataset]);

  const handleExportDatasetJson = useCallback(() => {
    const json = serializeRowsToJson(activeDataset.rows);
    triggerFileDownload(
      `${activeDataset.tableName}.json`,
      json,
      'application/json;charset=utf-8',
    );
  }, [activeDataset]);

  return (
    <div className="flex min-h-screen flex-col">
      <TopBar
        datasets={workspace.datasets}
        activeDataset={activeDataset}
        activeView={workspace.activeView}
        modelCount={workspace.savedModels.length}
        resolvedTheme={resolvedTheme}
        aiOpen={aiDrawerOpen}
        onSelectDataset={handleSelectDataset}
        onChangeView={handleChangeView}
        onOpenImport={() => setImportModalOpen(true)}
        onExportCsv={handleExportDatasetCsv}
        onExportJson={handleExportDatasetJson}
        onToggleTheme={handleToggleTheme}
        onToggleAi={() => setAiDrawerOpen((prev) => !prev)}
      />

      <div className="flex-1">
        {workspace.activeView === 'explore' ? (
          <ExploreView
            dataset={activeDataset}
            timeRange={workspace.timeRange}
            compareEnabled={workspace.compareEnabled}
            selectedMeasureId={workspace.selectedMeasureId}
            filters={workspace.filters}
            onChangeTimeRange={handleChangeTimeRange}
            onToggleCompare={handleToggleCompare}
            onSelectMeasure={handleSelectMeasure}
            onToggleFilter={handleToggleFilter}
            onClearFilters={handleClearFilters}
          />
        ) : (
          <SqlWorkbenchView
            datasets={workspace.datasets}
            activeDataset={activeDataset}
            savedModels={workspace.savedModels}
            activeModelId={workspace.activeModelId}
            sqlDraft={sqlDraft}
            titleDraft={titleDraft}
            onChangeSqlDraft={setSqlDraft}
            onChangeTitleDraft={setTitleDraft}
            onSelectDataset={handleSelectDataset}
            onSelectModel={handleSelectModel}
            onSaveModel={handleSaveModel}
            onDeleteModel={handleDeleteModel}
            onImportedDataset={handleImportedDataset}
            onDownloadFile={triggerFileDownload}
          />
        )}
      </div>

      <ImportModal
        open={importModalOpen}
        existingTableNames={workspace.datasets.map((d) => d.tableName)}
        onClose={() => setImportModalOpen(false)}
        onImported={handleImportedDataset}
      />

      <AiAnalystDrawer
        open={aiDrawerOpen}
        activeDataset={activeDataset}
        allDatasets={workspace.datasets}
        onClose={() => setAiDrawerOpen(false)}
        onSaveAndRunModel={handleSaveAndRunAiModel}
      />
    </div>
  );
};

export default App;
