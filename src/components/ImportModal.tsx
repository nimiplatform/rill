import React, { useRef, useState } from 'react';
import { FileSpreadsheet, Upload, X } from 'lucide-react';
import { importDatasetFromCsv, importDatasetFromJson } from '@/core/io';
import type { Dataset } from '@/core/types';

interface ImportModalProps {
  readonly open: boolean;
  readonly existingTableNames: readonly string[];
  readonly onClose: () => void;
  readonly onImported: (dataset: Dataset) => void;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  open,
  existingTableNames,
  onClose,
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pasteName, setPasteName] = useState('custom_metrics.csv');
  const [pasteText, setPasteText] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const ingestText = (fileName: string, text: string) => {
    setError(null);
    try {
      const trimmed = text.trim();
      if (!trimmed) {
        setError('Please select or paste a non-empty CSV or JSON file.');
        return;
      }
      const isJson =
        fileName.toLowerCase().endsWith('.json') ||
        trimmed.startsWith('[') ||
        trimmed.startsWith('{');
      const dataset = isJson
        ? importDatasetFromJson(fileName, trimmed, existingTableNames)
        : importDatasetFromCsv(fileName, trimmed, existingTableNames);
      onImported(dataset);
      setPasteText('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    ingestText(file.name, text);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Import CSV or JSON Dataset"
    >
      <div
        className="w-full max-w-lg rounded-xl border p-5 shadow-xl"
        style={{
          backgroundColor: 'var(--rill-surface)',
          borderColor: 'var(--rill-border)',
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4" style={{ color: 'var(--rill-accent)' }} />
            <h2 className="text-sm font-bold">Import Local CSV / JSON Dataset</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="rounded p-1 hover:opacity-75"
            style={{ color: 'var(--rill-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFile(e.dataTransfer.files[0]);
          }}
          className="mb-4 flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-colors"
          style={{
            borderColor: dragging ? 'var(--rill-accent)' : 'var(--rill-border-strong)',
            backgroundColor: dragging ? 'var(--rill-accent-soft)' : 'var(--rill-surface-subtle)',
          }}
        >
          <Upload className="mb-2 h-6 w-6" style={{ color: 'var(--rill-accent)' }} />
          <p className="text-xs font-semibold">
            Drag &amp; drop a <code className="font-mono">.csv</code> or{' '}
            <code className="font-mono">.json</code> file here
          </p>
          <p className="mt-1 text-[11px]" style={{ color: 'var(--rill-muted)' }}>
            Parsed completely in-browser with automatic date, measure, and dimension inference.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-3 rounded-md px-3 py-1.5 text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--rill-accent)' }}
          >
            Browse Local File
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold" htmlFor="rill-paste-dataset-name">
              Or paste CSV / JSON rows directly
            </label>
            <input
              id="rill-paste-dataset-name"
              type="text"
              value={pasteName}
              onChange={(e) => setPasteName(e.target.value)}
              className="w-44 rounded border px-2 py-0.5 font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--rill-surface-subtle)',
                borderColor: 'var(--rill-border)',
                color: 'var(--rill-text)',
              }}
            />
          </div>
          <textarea
            rows={5}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'date,region,plan,net_revenue\n2026-06-01,North America,Enterprise,24000\n2026-06-02,EMEA,Growth,14500'}
            className="w-full rounded-lg border p-2.5 font-mono text-xs outline-none focus:ring-2"
            style={{
              backgroundColor: 'var(--rill-code-bg)',
              borderColor: 'var(--rill-border)',
              color: 'var(--rill-text)',
            }}
          />
        </div>

        {error && (
          <div
            className="mt-3 rounded-md border px-3 py-2 text-xs font-medium"
            style={{
              borderColor: 'var(--rill-negative)',
              backgroundColor: 'var(--rill-negative-soft)',
              color: 'var(--rill-negative)',
            }}
          >
            {error}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border px-3 py-1.5 text-xs font-medium"
            style={{
              borderColor: 'var(--rill-border)',
              color: 'var(--rill-text-secondary)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!pasteText.trim()}
            onClick={() => ingestText(pasteName, pasteText)}
            className="rounded-md px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-45"
            style={{ backgroundColor: 'var(--rill-accent)' }}
          >
            Import Pasted Data
          </button>
        </div>
      </div>
    </div>
  );
};
