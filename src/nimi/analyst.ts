import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk/app';
import { executeSqlQuery } from '@/core/analytics';
import { generateRillId } from '@/core/seed';
import type { Dataset, SavedQueryModel, SqlQueryResult } from '@/core/types';
import { RILL_AI_MAX_TOKENS } from './runtime';

export { RILL_AI_MAX_TOKENS };

export const RILL_AI_SAMPLE_QUESTION =
  'Which region and plan tier drove the highest net revenue and margin this quarter? Write a SQL query and save a KPI breakdown';

export function getSampleQuestionForDataset(dataset: Dataset): string {
  if (dataset.tableName === 'ecommerce_fulfillment') {
    return 'Which fulfillment center and product category generated the highest GMV and net margin? Write a SQL query and save a KPI breakdown';
  }
  return RILL_AI_SAMPLE_QUESTION;
}

export interface AnalystInsightDraft {
  readonly title: string;
  readonly executiveSummary: string;
  readonly sqlQuery: string;
  readonly keyFindings: readonly string[];
}

export interface ParsedAnalystResponse {
  readonly valid: boolean;
  readonly draft: AnalystInsightDraft | null;
  readonly errorSummary: string | null;
}

export interface VerifiedAnalystResult {
  readonly ok: boolean;
  readonly draft: AnalystInsightDraft | null;
  readonly queryResult: SqlQueryResult | null;
  readonly errorMessage: string | null;
}

/**
 * Extracts a JSON object payload from fenced ```json blocks or mixed prose output.
 */
export function extractFencedJson(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fencedMatches = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (const match of fencedMatches) {
    const inner = match[1]?.trim();
    if (inner && inner.startsWith('{') && inner.endsWith('}')) {
      return inner;
    }
  }
  for (const match of fencedMatches) {
    const inner = match[1]?.trim();
    if (inner) {
      const first = inner.indexOf('{');
      const last = inner.lastIndexOf('}');
      if (first !== -1 && last > first) {
        return inner.slice(first, last + 1);
      }
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return null;
}

function repairControlCharsInJsonStrings(jsonText: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < jsonText.length; i += 1) {
    const ch = jsonText[i]!;
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

function parseJsonObjectLenient(rawText: string): Record<string, unknown> | null {
  const candidates: string[] = [];
  const extracted = extractFencedJson(rawText);
  if (extracted) {
    candidates.push(extracted);
    candidates.push(repairControlCharsInJsonStrings(extracted));
  }
  const trimmed = rawText.trim();
  if (trimmed && trimmed !== extracted) {
    candidates.push(trimmed);
    candidates.push(repairControlCharsInJsonStrings(trimmed));
  }

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function buildAnalystMessages(
  question: string,
  activeDataset: Dataset,
  allDatasets: readonly Dataset[],
): readonly NimiLocalAppTextMessage[] {
  const tablesSummary = allDatasets.map((ds) => {
    const dates = ds.dateColumn
      ? ds.rows
          .map((r) => r[ds.dateColumn!])
          .filter((v): v is string => typeof v === 'string')
          .sort()
      : [];
    return {
      tableName: ds.tableName,
      displayName: ds.name,
      rowCount: ds.rows.length,
      ...(dates.length > 0
        ? { dateRange: { min: dates[0], max: dates[dates.length - 1] } }
        : {}),
      columns: ds.columns.map((c) => ({ name: c.name, type: c.type })),
      sampleRow: ds.rows[0] ?? null,
    };
  });

  const systemPrompt = [
    'You are the Rill Operational BI & SQL Analyst.',
    'Translate the user business question into a concise executive analysis and a single read-only analytical SQL SELECT query that runs cleanly against the local in-browser SQL engine.',
    'SQL engine dialect rules:',
    '- Read-only single-table SELECT only (no JOIN, no CTE WITH clause, no subqueries, no DDL/DML).',
    '- Supported clauses: SELECT [DISTINCT], FROM <table>, WHERE, GROUP BY, HAVING, ORDER BY, LIMIT.',
    '- Supported aggregates: SUM, AVG, COUNT, MIN, MAX. Supported scalar helpers: ROUND, COALESCE, NULLIF, ABS, UPPER, LOWER, SUBSTR, LEFT, RIGHT, CASE WHEN.',
    '- Use exact tableName and column names from the provided schema.',
    'Return ONLY a strict ```json``` fenced block matching this exact schema:',
    '{',
    '  "title": "Concise KPI Model Title",',
    '  "executiveSummary": "1-2 sentence executive takeaway grounded in the schema and question.",',
    '  "sqlQuery": "SELECT region, plan, SUM(net_revenue) AS total_revenue, ROUND(SUM(gross_profit) * 100.0 / NULLIF(SUM(net_revenue), 0), 1) AS margin_pct FROM saas_telemetry WHERE date >= \'2026-04-01\' GROUP BY region, plan ORDER BY total_revenue DESC LIMIT 10",',
    '  "keyFindings": [',
    '    "Finding or analytical focus point 1",',
    '    "Finding or analytical focus point 2",',
    '    "Finding or analytical focus point 3"',
    '  ]',
    '}',
  ].join('\n');

  const userMessage = [
    `Active Dataset Table: ${activeDataset.tableName} (${activeDataset.name})`,
    '',
    `Business Question:\n${question.trim()}`,
    '',
    `Available Local Tables & Schemas:\n${JSON.stringify(tablesSummary, null, 2)}`,
  ].join('\n');

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userMessage },
  ];
}

function cleanSqlString(rawSql: string): string {
  let sql = rawSql.trim();
  const fenced = /^```(?:sql)?\s*([\s\S]*?)```$/i.exec(sql);
  if (fenced && fenced[1]) {
    sql = fenced[1].trim();
  }
  return sql;
}

/**
 * Parses and validates structured JSON output from the AI BI & SQL Analyst:
 * `{ title, executiveSummary, sqlQuery, keyFindings[] }`.
 */
export function parseAnalystResponse(rawText: string): ParsedAnalystResponse {
  const obj = parseJsonObjectLenient(rawText);
  if (!obj) {
    return {
      valid: false,
      draft: null,
      errorSummary:
        'Could not parse a valid structured JSON response from AI BI Analyst. Please retry.',
    };
  }

  const titleRaw = typeof obj.title === 'string' ? obj.title.trim() : '';
  const summaryRaw =
    typeof obj.executiveSummary === 'string'
      ? obj.executiveSummary.trim()
      : typeof obj.summary === 'string'
        ? obj.summary.trim()
        : '';
  const sqlRaw =
    typeof obj.sqlQuery === 'string'
      ? obj.sqlQuery
      : typeof obj.sql === 'string'
        ? obj.sql
        : '';
  const sqlQuery = cleanSqlString(sqlRaw);

  if (!sqlQuery) {
    return {
      valid: false,
      draft: null,
      errorSummary: 'AI response did not include a non-empty `sqlQuery`.',
    };
  }

  const rawFindings = Array.isArray(obj.keyFindings)
    ? obj.keyFindings
    : Array.isArray(obj.findings)
      ? obj.findings
      : [];
  const keyFindings = rawFindings
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);

  return {
    valid: true,
    draft: {
      title: titleRaw || 'AI KPI Breakdown Model',
      executiveSummary:
        summaryRaw || 'Generated analytical SQL model grounded in your local dataset.',
      sqlQuery,
      keyFindings:
        keyFindings.length > 0
          ? keyFindings
          : ['Validated analytical SQL breakdown ready to run and save.'],
    },
    errorSummary: null,
  };
}

/**
 * Parses an AI BI & SQL Analyst response AND executes the generated SQL live
 * against the local analytical engine to ensure only valid, runnable SQL is presented.
 */
export function parseAndVerifyAnalystResponse(
  rawText: string,
  datasets: readonly Dataset[],
  activeDatasetId: string,
): VerifiedAnalystResult {
  const parsed = parseAnalystResponse(rawText);
  if (!parsed.valid || !parsed.draft) {
    return {
      ok: false,
      draft: null,
      queryResult: null,
      errorMessage: parsed.errorSummary ?? 'Invalid AI response.',
    };
  }

  try {
    const queryResult = executeSqlQuery(parsed.draft.sqlQuery, datasets, activeDatasetId);
    return {
      ok: true,
      draft: parsed.draft,
      queryResult,
      errorMessage: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      draft: parsed.draft,
      queryResult: null,
      errorMessage: `Generated SQL failed local validation: ${msg}`,
    };
  }
}

export function createSavedModelFromAnalystDraft(
  draft: AnalystInsightDraft,
  datasetId: string,
  nowIso = new Date().toISOString(),
): SavedQueryModel {
  return {
    id: generateRillId('mdl'),
    title: draft.title,
    datasetId,
    sql: draft.sqlQuery,
    description: draft.executiveSummary,
    createdBy: 'ai',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
