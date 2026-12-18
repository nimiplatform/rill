import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiRequireRuntimeResult } from '@nimiplatform/app-shell';
import { App } from '@/App';
import { RILL_STORAGE_KEY } from '@/core/seed';
import { setRequireRuntimeOverride } from '@/nimi/runtime';

function makeMockStreamingRuntime(responseText: string) {
  return vi.fn(async (): Promise<NimiRequireRuntimeResult> => {
    const controller = new AbortController();
    return {
      ok: true,
      scope: {
        signal: controller.signal,
        client: {
          ai: {
            text: {
              streamTurn: vi.fn(async () => ({
                cancel: vi.fn(),
                async *[Symbol.asyncIterator]() {
                  yield { type: 'delta', text: responseText };
                  yield { type: 'completed' };
                },
              })),
            },
          },
        },
      },
    } as unknown as NimiRequireRuntimeResult;
  });
}

describe('Rill App UI, Cross-Filtering, AI Save-Model Flow & Transient Retention', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setRequireRuntimeOverride(null);
  });

  afterEach(() => {
    setRequireRuntimeOverride(null);
  });

  it('opens immediately in local-first Explore mode with zero Nimi chrome and supports live cross-filtering', () => {
    render(<App />);

    // Zero <nimi-model-pill> mounted outside on-demand AI drawer
    expect(document.querySelector('nimi-model-pill')).toBeNull();
    expect(screen.queryByTestId('rill-ai-drawer')).toBeNull();

    // Navigation & saved model count visible
    expect(screen.getByTestId('rill-nav-explore')).toBeInTheDocument();
    expect(screen.getByTestId('rill-nav-sql')).toBeInTheDocument();
    expect(screen.getByTestId('rill-model-count')).toHaveTextContent('3');

    // Capture unfiltered Net Revenue KPI card text
    const kpiCard = screen.getByTestId('rill-kpi-card-m-net-revenue');
    const beforeText = kpiCard.textContent ?? '';

    // Click "North America" in Region leaderboard to cross-filter everything
    fireEvent.click(screen.getByTestId('rill-dim-region-North America'));

    expect(screen.getByTestId('rill-filter-pill-region-North America')).toBeInTheDocument();
    const afterText = kpiCard.textContent ?? '';
    expect(afterText).not.toBe(beforeText);

    // Clear all filters restores original metric
    fireEvent.click(screen.getByTestId('rill-clear-filters-btn'));
    expect(screen.queryByTestId('rill-filter-pill-region-North America')).toBeNull();
    expect(kpiCard.textContent).toBe(beforeText);
  });

  it('runs the full on-demand AI BI Analyst flow: sample -> generate -> validate -> 1-click Save Model', async () => {
    const aiPayload = JSON.stringify({
      title: 'Q2 Top Region & Plan Breakdown',
      executiveSummary:
        'North America Enterprise led Q2 net revenue with strong gross margin efficiency.',
      sqlQuery:
        "SELECT region, plan, SUM(net_revenue) AS total_revenue, ROUND(SUM(gross_profit) * 100.0 / NULLIF(SUM(net_revenue), 0), 1) AS margin_pct FROM saas_telemetry WHERE date >= '2026-04-01' GROUP BY region, plan ORDER BY total_revenue DESC LIMIT 6",
      keyFindings: [
        'Enterprise plans contribute the highest net revenue per cohort.',
        'Margins remain resilient across top regions.',
      ],
    });

    const mockRequire = makeMockStreamingRuntime(`\`\`\`json\n${aiPayload}\n\`\`\``);
    setRequireRuntimeOverride(mockRequire);

    render(<App />);
    expect(screen.getByTestId('rill-model-count')).toHaveTextContent('3');

    // Open on-demand AI BI & SQL Analyst Drawer
    fireEvent.click(screen.getByTestId('rill-open-ai-btn'));
    const drawer = screen.getByTestId('rill-ai-drawer');
    expect(drawer).toBeInTheDocument();
    expect(drawer.querySelector('nimi-model-pill[slot-id="bi_analyst"]')).not.toBeNull();

    // Populate sample business question
    fireEvent.click(screen.getByTestId('rill-ai-sample-btn'));
    const input = screen.getByTestId('rill-ai-input') as HTMLTextAreaElement;
    expect(input.value).toMatch(/highest net revenue and margin/i);

    // Generate & validate SQL live
    fireEvent.click(screen.getByTestId('rill-ai-generate-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('rill-ai-save-btn')).toBeInTheDocument();
    });
    expect(mockRequire).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: 'AI BI Analyst',
        slotId: 'bi_analyst',
      }),
    );

    // 1-click Run & Save Query Model -> increments rill-model-count and opens SQL result table
    fireEvent.click(screen.getByTestId('rill-ai-save-btn'));

    expect(screen.getByTestId('rill-model-count')).toHaveTextContent('4');
    const resultTable = screen.getByTestId('rill-sql-result-table');
    expect(resultTable).toBeInTheDocument();
    expect(resultTable.textContent).toContain('total_revenue');
    expect(resultTable.textContent).toContain('margin_pct');

    // Persisted to localStorage
    const savedRaw = window.localStorage.getItem(RILL_STORAGE_KEY);
    expect(savedRaw).toContain('Q2 Top Region & Plan Breakdown');
  });

  it('surfaces validation error in rill-ai-error when AI generates invalid SQL', async () => {
    const badSqlPayload = JSON.stringify({
      title: 'Broken Query',
      executiveSummary: 'References nonexistent table',
      sqlQuery: 'SELECT * FROM nonexistent_table',
      keyFindings: ['None'],
    });
    setRequireRuntimeOverride(makeMockStreamingRuntime(badSqlPayload));

    render(<App />);
    fireEvent.click(screen.getByTestId('rill-open-ai-btn'));
    fireEvent.click(screen.getByTestId('rill-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('rill-ai-generate-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('rill-ai-error')).toBeInTheDocument();
    });
    expect(screen.getByTestId('rill-ai-error').textContent).toMatch(/nonexistent_table/i);
    expect(screen.queryByTestId('rill-ai-save-btn')).toBeNull();
  });

  it('retains local cross-filters and saved query models across transient Nimi disconnect', () => {
    const shell = document.createElement('nimi-shell');
    shell.setAttribute('app-id', 'io.github.nimiplatform.rill');
    document.body.appendChild(shell);

    try {
      render(<App />);

      // Apply a local cross-filter
      fireEvent.click(screen.getByTestId('rill-dim-region-EMEA'));
      expect(screen.getByTestId('rill-filter-pill-region-EMEA')).toBeInTheDocument();

      // Simulate transient disconnect (scope: null, retained: true)
      act(() => {
        shell.dispatchEvent(
          new CustomEvent('nimi:scope-change', {
            detail: { scope: null, retained: true, reason: 'transient-disconnect' },
          }),
        );
      });

      // Local filters and saved models remain completely intact
      expect(screen.getByTestId('rill-filter-pill-region-EMEA')).toBeInTheDocument();
      expect(screen.getByTestId('rill-model-count')).toHaveTextContent('3');
    } finally {
      document.body.removeChild(shell);
    }
  });
});
