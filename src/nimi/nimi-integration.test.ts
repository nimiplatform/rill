import { describe, expect, it, vi } from 'vitest';
import type { NimiAppScope, NimiShellElement } from '@nimiplatform/app-shell';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { createInitialWorkspace } from '@/core/seed';
import {
  parseAnalystResponse,
  parseAndVerifyAnalystResponse,
} from '@/nimi/analyst';
import {
  dispatchRillMetricsOperation,
  requestRillIntegrationRuntime,
  resolveIntegrationProviderFromScope,
  RILL_METRICS_GET_SUMMARY_OP,
  RILL_METRICS_INTEGRATION_ID,
  RILL_METRICS_OPERATIONS,
  RILL_METRICS_RUN_QUERY_OP,
  serveRillMetricsIntegrationScope,
} from '@/nimi/metrics-provider';
import {
  attachPassiveNimiLifecycle,
  registerActiveNimiOperation,
} from '@/nimi/runtime';

describe('AI BI & SQL Analyst Response Parser & Live Validator', () => {
  const workspace = createInitialWorkspace();

  it('extracts structured JSON from fenced blocks and verifies SQL live against local data', () => {
    const rawResponse = [
      'Here is your quarterly revenue and margin analysis:',
      '```json',
      JSON.stringify(
        {
          title: 'Q2 Region & Plan Revenue Leaders',
          executiveSummary:
            'North America Enterprise leads quarterly revenue with strong gross margins.',
          sqlQuery:
            "SELECT region, plan, SUM(net_revenue) AS total_revenue, ROUND(SUM(gross_profit) * 100.0 / NULLIF(SUM(net_revenue), 0), 1) AS margin_pct FROM saas_telemetry WHERE date >= '2026-04-01' GROUP BY region, plan ORDER BY total_revenue DESC LIMIT 5",
          keyFindings: [
            'Enterprise tier drives highest margin efficiency.',
            'North America leads total revenue across Q2 cohorts.',
          ],
        },
        null,
        2,
      ),
      '```',
    ].join('\n');

    const parsed = parseAnalystResponse(rawResponse);
    expect(parsed.valid).toBe(true);
    expect(parsed.draft?.title).toBe('Q2 Region & Plan Revenue Leaders');
    expect(parsed.draft?.keyFindings).toHaveLength(2);

    const verified = parseAndVerifyAnalystResponse(
      rawResponse,
      workspace.datasets,
      workspace.activeDatasetId,
    );
    expect(verified.ok).toBe(true);
    expect(verified.queryResult?.rows.length).toBe(5);
    expect(verified.queryResult?.columns).toEqual([
      'region',
      'plan',
      'total_revenue',
      'margin_pct',
    ]);
  });

  it('rejects malformed payloads and invalid or mutating SQL queries', () => {
    const badJson = parseAnalystResponse('No json object here at all');
    expect(badJson.valid).toBe(false);

    const badSql = parseAndVerifyAnalystResponse(
      JSON.stringify({
        title: 'Invalid Drop',
        executiveSummary: 'Should fail validation',
        sqlQuery: 'DROP TABLE saas_telemetry',
        keyFindings: ['Nope'],
      }),
      workspace.datasets,
      workspace.activeDatasetId,
    );
    expect(badSql.ok).toBe(false);
    expect(badSql.errorMessage).toMatch(/read-only|failed local validation/i);
  });
});

describe('Rill Cross-App Integration Provider (io.github.nimiplatform.rill.metrics.v1)', () => {
  const workspace = createInitialWorkspace();
  const store = { readWorkspace: () => workspace };

  it('declares metrics.get_summary and metrics.run_query with retryPolicy none and supportsCancel false', () => {
    expect(RILL_METRICS_INTEGRATION_ID).toBe('io.github.nimiplatform.rill.metrics.v1');
    expect(RILL_METRICS_OPERATIONS).toHaveLength(2);
    for (const op of RILL_METRICS_OPERATIONS) {
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
      expect(op.effect).toBe('read');
    }
    expect(RILL_METRICS_OPERATIONS.map((o) => o.name)).toEqual([
      RILL_METRICS_GET_SUMMARY_OP,
      RILL_METRICS_RUN_QUERY_OP,
    ]);
  });

  it('dispatches metrics.get_summary and metrics.run_query accurately', () => {
    const summary = dispatchRillMetricsOperation(
      store,
      RILL_METRICS_GET_SUMMARY_OP,
      JSON.stringify({
        datasetId: 'saas_telemetry',
        timeRange: '30D',
        filters: { region: ['North America'] },
      }),
    ) as {
      activeDataset: { tableName: string; filteredRows: number };
      measures: { id: string; value: number }[];
      savedModelCount: number;
    };

    expect(summary.activeDataset.tableName).toBe('saas_telemetry');
    expect(summary.activeDataset.filteredRows).toBeGreaterThan(0);
    expect(summary.activeDataset.filteredRows).toBeLessThan(30);
    expect(summary.measures.length).toBe(4);
    expect(summary.savedModelCount).toBe(3);

    const queryOut = dispatchRillMetricsOperation(
      store,
      RILL_METRICS_RUN_QUERY_OP,
      JSON.stringify({
        sql: 'SELECT plan, SUM(net_revenue) AS rev FROM saas_telemetry GROUP BY plan ORDER BY rev DESC',
      }),
    ) as { columns: string[]; rows: Record<string, unknown>[]; rowCount: number };

    expect(queryOut.columns).toEqual(['plan', 'rev']);
    expect(queryOut.rowCount).toBe(4);
    expect(Number(queryOut.rows[0]!.rev)).toBeGreaterThan(0);
  });

  it('registers, polls, completes calls, and unregisters cleanly via scope.client.integration', async () => {
    const controller = new AbortController();
    let polled = 0;

    const provider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn().mockResolvedValue({
        targetRef: 'tgt-rill-1',
        integrationId: RILL_METRICS_INTEGRATION_ID,
      }),
      pollProvider: vi.fn().mockImplementation(async () => {
        polled += 1;
        if (polled === 1) {
          return {
            calls: [
              {
                callId: 'call-1',
                targetRef: 'tgt-rill-1',
                operation: RILL_METRICS_GET_SUMMARY_OP,
                inputJson: '{}',
              },
            ],
          };
        }
        controller.abort();
        return { calls: [] };
      }),
      completeProvider: vi.fn().mockResolvedValue(undefined),
      unregisterProvider: vi.fn().mockResolvedValue(undefined),
    };

    const fakeScope = {
      signal: controller.signal,
      client: { integration: provider },
    } as unknown as NimiAppScope;

    expect(resolveIntegrationProviderFromScope(fakeScope)).toBe(provider);

    await serveRillMetricsIntegrationScope(provider, store, controller.signal);

    expect(provider.registerProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: RILL_METRICS_INTEGRATION_ID,
      }),
    );
    expect(provider.completeProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        callId: 'call-1',
        errorCode: '',
      }),
    );
    expect(provider.unregisterProvider).toHaveBeenCalledWith({
      targetRef: 'tgt-rill-1',
    });
  });

  it('omits action when requesting runtime for integration operations', async () => {
    const requireSpy = vi.fn().mockResolvedValue({ ok: false, prompted: false });
    await requestRillIntegrationRuntime({
      feature: 'Rill Metrics Integration',
      silent: true,
      requireRuntimeFn: requireSpy,
    });
    expect(requireSpy).toHaveBeenCalledTimes(1);
    const passedOpts = requireSpy.mock.calls[0]![0] as Record<string, unknown>;
    expect(passedOpts.feature).toBe('Rill Metrics Integration');
    expect('action' in passedOpts).toBe(false);
  });
});

describe('Passive Nimi Lifecycle & Transient Disconnect Retention', () => {
  it('aborts in-flight AI work on transient disconnect while retaining local state', () => {
    const fakeShell = document.createElement('div') as unknown as NimiShellElement;
    const abortOp = vi.fn();
    const onTransientDisconnect = vi.fn();
    const onAccountSessionCleared = vi.fn();

    const unregister = registerActiveNimiOperation(abortOp);
    const detach = attachPassiveNimiLifecycle(
      { onTransientDisconnect, onAccountSessionCleared },
      { shell: fakeShell },
    );

    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'transient-disconnect' },
      }),
    );

    expect(abortOp).toHaveBeenCalledTimes(1);
    expect(onTransientDisconnect).toHaveBeenCalledTimes(1);
    expect(onAccountSessionCleared).not.toHaveBeenCalled();

    unregister();
    detach();
  });
});
