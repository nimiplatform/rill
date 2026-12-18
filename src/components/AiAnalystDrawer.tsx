import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  CheckCircle2,
  Loader2,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import type { Dataset, SqlQueryResult } from '@/core/types';
import {
  buildAnalystMessages,
  getSampleQuestionForDataset,
  parseAndVerifyAnalystResponse,
  type AnalystInsightDraft,
} from '@/nimi/analyst';
import { streamBiAnalystTurn } from '@/nimi/runtime';

interface AiAnalystDrawerProps {
  readonly open: boolean;
  readonly activeDataset: Dataset;
  readonly allDatasets: readonly Dataset[];
  readonly onClose: () => void;
  readonly onSaveAndRunModel: (draft: AnalystInsightDraft, datasetId: string) => void;
}

export const AiAnalystDrawer: React.FC<AiAnalystDrawerProps> = ({
  open,
  activeDataset,
  allDatasets,
  onClose,
  onSaveAndRunModel,
}) => {
  const [question, setQuestion] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamPreview, setStreamPreview] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [verifiedDraft, setVerifiedDraft] = useState<AnalystInsightDraft | null>(null);
  const [verifiedResult, setVerifiedResult] = useState<SqlQueryResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const handleSample = () => {
    setQuestion(getSampleQuestionForDataset(activeDataset));
    setErrorMessage(null);
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const handleGenerate = async () => {
    const trimmed = question.trim();
    if (!trimmed || streaming) return;

    setErrorMessage(null);
    setVerifiedDraft(null);
    setVerifiedResult(null);
    setStreamPreview('');
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const messages = buildAnalystMessages(trimmed, activeDataset, allDatasets);
      const outcome = await streamBiAnalystTurn({
        feature: 'AI BI Analyst',
        messages,
        signal: controller.signal,
        onDelta: (_chunk, fullText) => {
          setStreamPreview(fullText);
        },
      });

      if (outcome.status === 'connection-required' || outcome.status === 'canceled') {
        return;
      }

      if (outcome.status === 'failed') {
        setErrorMessage(outcome.message);
        return;
      }

      const verified = parseAndVerifyAnalystResponse(
        outcome.text,
        allDatasets,
        activeDataset.id,
      );

      if (!verified.ok || !verified.draft || !verified.queryResult) {
        setErrorMessage(verified.errorMessage ?? 'AI response could not be validated.');
        return;
      }

      setVerifiedDraft(verified.draft);
      setVerifiedResult(verified.queryResult);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setStreaming(false);
    }
  };

  const handleSave = () => {
    if (!verifiedDraft) return;
    onSaveAndRunModel(verifiedDraft, activeDataset.id);
  };

  return (
    <aside
      data-testid="rill-ai-drawer"
      aria-label="AI BI & SQL Analyst"
      className="fixed inset-y-0 right-0 z-30 flex w-full max-w-md flex-col border-l"
      style={{
        backgroundColor: 'var(--rill-surface)',
        borderColor: 'var(--rill-border)',
        boxShadow: 'var(--rill-shadow-drawer)',
      }}
    >
      {/* Drawer Header with On-Demand Model Pill (ONLY place nimi-model-pill is mounted) */}
      <div
        className="flex flex-col gap-2.5 border-b px-4 py-3"
        style={{
          borderColor: 'var(--rill-border)',
          backgroundColor: 'var(--rill-surface-subtle)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-lg text-white"
              style={{
                background: 'linear-gradient(135deg, #4f46e5 0%, #3524c7 100%)',
              }}
            >
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold leading-tight">AI BI &amp; SQL Analyst</h2>
              <p className="text-[11px]" style={{ color: 'var(--rill-muted)' }}>
                On-demand natural language to verified SQL
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              handleCancel();
              onClose();
            }}
            aria-label="Close AI Analyst drawer"
            className="rounded-md p-1.5 transition-opacity hover:opacity-75"
            style={{ color: 'var(--rill-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <nimi-model-pill slot-id="bi_analyst"></nimi-model-pill>
          <span
            className="truncate font-mono text-[10px]"
            style={{ color: 'var(--rill-muted)' }}
          >
            {activeDataset.tableName} ({activeDataset.rows.length} rows)
          </span>
        </div>
      </div>

      {/* Drawer Content */}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor="rill-ai-question-input" className="text-xs font-semibold">
              Business Question
            </label>
            <button
              type="button"
              data-testid="rill-ai-sample-btn"
              onClick={handleSample}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold transition-colors hover:opacity-85"
              style={{
                backgroundColor: 'var(--rill-accent-soft)',
                color: 'var(--rill-accent)',
              }}
            >
              <Wand2 className="h-3 w-3" />
              Sample Question
            </button>
          </div>

          <textarea
            id="rill-ai-question-input"
            data-testid="rill-ai-input"
            rows={4}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question about revenue, margins, regions, plans, or fulfillment hubs..."
            className="w-full rounded-lg border p-2.5 text-xs leading-relaxed outline-none focus:ring-2"
            style={{
              backgroundColor: 'var(--rill-code-bg)',
              borderColor: 'var(--rill-border)',
              color: 'var(--rill-text)',
            }}
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="rill-ai-generate-btn"
              disabled={!question.trim() || streaming}
              onClick={() => void handleGenerate()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition-opacity disabled:opacity-45"
              style={{
                background: 'linear-gradient(135deg, #4f46e5 0%, #3524c7 100%)',
              }}
            >
              {streaming ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Analyzing &amp; Verifying SQL...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Analyze &amp; Generate SQL</span>
                </>
              )}
            </button>

            {streaming && (
              <button
                type="button"
                onClick={handleCancel}
                className="flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-semibold"
                style={{
                  borderColor: 'var(--rill-border-strong)',
                  color: 'var(--rill-text-secondary)',
                }}
              >
                <Square className="h-3 w-3" />
                Stop
              </button>
            )}
          </div>

          <p className="text-[11px]" style={{ color: 'var(--rill-muted)' }}>
            AI output notice: SQL queries and summaries are AI-generated via Nimi Runtime and executed live locally to verify results before saving.
          </p>
        </div>

        {/* Error Box */}
        {errorMessage && (
          <div
            data-testid="rill-ai-error"
            role="alert"
            className="flex items-start gap-2 rounded-lg border p-3 text-xs font-medium"
            style={{
              borderColor: 'var(--rill-negative)',
              backgroundColor: 'var(--rill-negative-soft)',
              color: 'var(--rill-negative)',
            }}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Streaming Preview */}
        {streaming && streamPreview && (
          <div
            className="rounded-lg border p-3"
            style={{
              backgroundColor: 'var(--rill-code-bg)',
              borderColor: 'var(--rill-border)',
            }}
          >
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--rill-muted)' }}>
              Live Stream
            </div>
            <pre className="font-mono max-h-40 overflow-auto whitespace-pre-wrap text-[11px]">
              {streamPreview}
            </pre>
          </div>
        )}

        {/* Verified Structured Insight & Live SQL Preview */}
        {verifiedDraft && verifiedResult && (
          <div
            className="flex flex-col gap-3 rounded-xl border p-3.5"
            style={{
              backgroundColor: 'var(--rill-surface-subtle)',
              borderColor: 'var(--rill-accent-mid)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: 'var(--rill-positive-soft)',
                    color: 'var(--rill-positive)',
                  }}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  Live-verified · {verifiedResult.rowCount} rows ({verifiedResult.executionMs} ms)
                </span>
                <h3 className="mt-1.5 text-sm font-bold">{verifiedDraft.title}</h3>
              </div>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: 'var(--rill-text-secondary)' }}>
              {verifiedDraft.executiveSummary}
            </p>

            {verifiedDraft.keyFindings.length > 0 && (
              <ul className="space-y-1 pl-4 text-xs" style={{ color: 'var(--rill-text-secondary)' }}>
                {verifiedDraft.keyFindings.map((finding, idx) => (
                  <li key={idx} className="list-disc">
                    {finding}
                  </li>
                ))}
              </ul>
            )}

            <div>
              <div
                className="mb-1 text-[10px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--rill-muted)' }}
              >
                Validated Analytical SQL
              </div>
              <pre
                className="font-mono overflow-x-auto rounded-lg border p-2.5 text-[11px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--rill-code-bg)',
                  borderColor: 'var(--rill-border)',
                }}
              >
                {verifiedDraft.sqlQuery}
              </pre>
            </div>

            {/* Compact Live Result Preview */}
            {verifiedResult.rows.length > 0 && (
              <div
                className="overflow-x-auto rounded-lg border"
                style={{
                  backgroundColor: 'var(--rill-surface)',
                  borderColor: 'var(--rill-border)',
                }}
              >
                <table className="rill-table w-full text-left text-[11px]">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--rill-surface-subtle)' }}>
                      {verifiedResult.columns.map((col) => (
                        <th key={col} className="whitespace-nowrap px-2 py-1.5 font-mono font-bold">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {verifiedResult.rows.slice(0, 5).map((row, idx) => (
                      <tr key={idx}>
                        {verifiedResult.columns.map((col) => {
                          const v = row[col];
                          return (
                            <td
                              key={col}
                              className={`whitespace-nowrap px-2 py-1 ${typeof v === 'number' ? 'tabular-nums font-mono' : ''}`}
                            >
                              {v === null || v === undefined ? '—' : String(v)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <button
              type="button"
              data-testid="rill-ai-save-btn"
              onClick={handleSave}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-95"
              style={{ backgroundColor: 'var(--rill-accent)' }}
            >
              <BookmarkCheck className="h-4 w-4" />
              <span>Run &amp; Save Query Model</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
