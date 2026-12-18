import type {
  CellValue,
  DataRow,
  Dataset,
  DimensionFilters,
  DimensionLeaderboard,
  DimensionSpec,
  LeaderboardEntry,
  MeasureFormat,
  MeasureSpec,
  MeasureTimeSeries,
  SqlQueryResult,
  TimeRangeKey,
  TimeSeriesPoint,
} from './types';

// ---------------------------------------------------------------------------
// Real In-Browser Analytical SQL Engine (Zero eval / Zero Function)
// Supports: SELECT [DISTINCT], SUM, AVG, COUNT, MIN, MAX, WHERE, GROUP BY,
// HAVING, ORDER BY, LIMIT/OFFSET, arithmetic, CASE WHEN, scalar functions
// ---------------------------------------------------------------------------

type TokenKind =
  | 'ident'
  | 'number'
  | 'string'
  | 'op'
  | 'comma'
  | 'dot'
  | 'lparen'
  | 'rparen'
  | 'star'
  | 'semicolon'
  | 'eof';

interface Token {
  readonly kind: TokenKind;
  readonly value: string;
  readonly upper: string;
  readonly pos: number;
}

const FORBIDDEN_KEYWORDS = new Set([
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'CREATE',
  'TRUNCATE',
  'REPLACE',
  'MERGE',
  'GRANT',
  'REVOKE',
  'ATTACH',
  'DETACH',
  'PRAGMA',
  'EXEC',
  'EXECUTE',
  'CALL',
]);

const CLAUSE_KEYWORDS = new Set([
  'FROM',
  'WHERE',
  'GROUP',
  'HAVING',
  'ORDER',
  'LIMIT',
  'OFFSET',
  'UNION',
  'INTERSECT',
  'EXCEPT',
  'INTO',
  'SET',
  'VALUES',
]);

const AGGREGATE_FUNCS = new Set(['SUM', 'AVG', 'COUNT', 'MIN', 'MAX']);

export class SqlEngineError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'SqlEngineError';
    this.code = code;
  }
}

function tokenizeSql(input: string): Token[] {
  const tokens: Token[] = [];
  const len = input.length;
  let i = 0;

  while (i < len) {
    const ch = input[i]!;

    // Whitespace
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Single-line comment --
    if (ch === '-' && input[i + 1] === '-') {
      i += 2;
      while (i < len && input[i] !== '\n') i += 1;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && input[i + 1] === '*') {
      i += 2;
      while (i < len && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      if (i >= len) {
        throw new SqlEngineError('SQL_SYNTAX_ERROR', 'Unterminated block comment.');
      }
      i += 2;
      continue;
    }

    // Single-quoted string literal
    if (ch === "'") {
      const start = i;
      i += 1;
      let str = '';
      let closed = false;
      while (i < len) {
        if (input[i] === "'") {
          if (input[i + 1] === "'") {
            str += "'";
            i += 2;
            continue;
          }
          i += 1;
          closed = true;
          break;
        }
        str += input[i]!;
        i += 1;
      }
      if (!closed) {
        throw new SqlEngineError('SQL_SYNTAX_ERROR', `Unterminated string literal at position ${start}.`);
      }
      tokens.push({ kind: 'string', value: str, upper: str.toUpperCase(), pos: start });
      continue;
    }

    // Double-quoted or backtick-quoted identifier
    if (ch === '"' || ch === '`') {
      const quote = ch;
      const start = i;
      i += 1;
      let ident = '';
      let closed = false;
      while (i < len) {
        if (input[i] === quote) {
          if (input[i + 1] === quote) {
            ident += quote;
            i += 2;
            continue;
          }
          i += 1;
          closed = true;
          break;
        }
        ident += input[i]!;
        i += 1;
      }
      if (!closed) {
        throw new SqlEngineError('SQL_SYNTAX_ERROR', `Unterminated quoted identifier at position ${start}.`);
      }
      tokens.push({ kind: 'ident', value: ident, upper: ident.toUpperCase(), pos: start });
      continue;
    }

    // Numeric literal
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(input[i + 1] ?? ''))) {
      const start = i;
      let num = '';
      let seenDot = false;
      while (i < len) {
        const c = input[i]!;
        if (/[0-9]/.test(c)) {
          num += c;
          i += 1;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          num += c;
          i += 1;
        } else {
          break;
        }
      }
      tokens.push({ kind: 'number', value: num, upper: num, pos: start });
      continue;
    }

    // Identifier / keyword
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      let ident = '';
      while (i < len && /[A-Za-z0-9_$]/.test(input[i]!)) {
        ident += input[i]!;
        i += 1;
      }
      tokens.push({ kind: 'ident', value: ident, upper: ident.toUpperCase(), pos: start });
      continue;
    }

    // Two-character operators
    const two = input.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '!=' || two === '||') {
      tokens.push({ kind: 'op', value: two, upper: two, pos: i });
      i += 2;
      continue;
    }

    // Single-character punctuation & operators
    if (ch === ',') {
      tokens.push({ kind: 'comma', value: ',', upper: ',', pos: i });
      i += 1;
      continue;
    }
    if (ch === '.') {
      tokens.push({ kind: 'dot', value: '.', upper: '.', pos: i });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: '(', upper: '(', pos: i });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ')', upper: ')', pos: i });
      i += 1;
      continue;
    }
    if (ch === '*') {
      tokens.push({ kind: 'star', value: '*', upper: '*', pos: i });
      i += 1;
      continue;
    }
    if (ch === ';') {
      tokens.push({ kind: 'semicolon', value: ';', upper: ';', pos: i });
      i += 1;
      continue;
    }
    if ('=<>+-/%'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch, upper: ch, pos: i });
      i += 1;
      continue;
    }

    throw new SqlEngineError('SQL_SYNTAX_ERROR', `Unexpected character "${ch}" at position ${i}.`);
  }

  tokens.push({ kind: 'eof', value: '', upper: '', pos: len });
  return tokens;
}

// AST nodes
type Expr =
  | { readonly type: 'literal'; readonly value: CellValue }
  | { readonly type: 'column'; readonly name: string; readonly table?: string }
  | { readonly type: 'star' }
  | { readonly type: 'unary'; readonly op: 'NOT' | '-'; readonly expr: Expr }
  | { readonly type: 'binary'; readonly op: string; readonly left: Expr; readonly right: Expr }
  | {
      readonly type: 'in';
      readonly expr: Expr;
      readonly values: readonly Expr[];
      readonly negated: boolean;
    }
  | {
      readonly type: 'between';
      readonly expr: Expr;
      readonly low: Expr;
      readonly high: Expr;
      readonly negated: boolean;
    }
  | { readonly type: 'is_null'; readonly expr: Expr; readonly negated: boolean }
  | {
      readonly type: 'func';
      readonly name: string;
      readonly args: readonly Expr[];
      readonly distinct: boolean;
    }
  | {
      readonly type: 'case';
      readonly operand: Expr | null;
      readonly whens: readonly { readonly when: Expr; readonly then: Expr }[];
      readonly elseExpr: Expr | null;
    };

interface SelectItem {
  readonly expr: Expr;
  readonly alias: string | null;
  readonly rawLabel: string;
}

interface OrderByItem {
  readonly expr: Expr;
  readonly direction: 'ASC' | 'DESC';
}

interface SelectStatement {
  readonly distinct: boolean;
  readonly items: readonly SelectItem[];
  readonly fromTable: string | null;
  readonly tableAlias: string | null;
  readonly where: Expr | null;
  readonly groupBy: readonly Expr[];
  readonly having: Expr | null;
  readonly orderBy: readonly OrderByItem[];
  readonly limit: number | null;
  readonly offset: number;
}

class SqlParser {
  private readonly tokens: readonly Token[];
  private pos = 0;

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)]!;
  }

  private next(): Token {
    const tok = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos += 1;
    return tok;
  }

  private isKeyword(kw: string, offset = 0): boolean {
    const tok = this.peek(offset);
    return tok.kind === 'ident' && tok.upper === kw;
  }

  private matchKeyword(kw: string): boolean {
    if (this.isKeyword(kw)) {
      this.next();
      return true;
    }
    return false;
  }

  private expectKind(kind: TokenKind, expectedDesc: string): Token {
    const tok = this.peek();
    if (tok.kind !== kind) {
      throw new SqlEngineError(
        'SQL_SYNTAX_ERROR',
        `Expected ${expectedDesc} but found "${tok.value || 'end of query'}" at position ${tok.pos}.`,
      );
    }
    return this.next();
  }

  private expectKeyword(kw: string): Token {
    if (!this.isKeyword(kw)) {
      const tok = this.peek();
      throw new SqlEngineError(
        'SQL_SYNTAX_ERROR',
        `Expected keyword ${kw} but found "${tok.value || 'end of query'}" at position ${tok.pos}.`,
      );
    }
    return this.next();
  }

  parse(): SelectStatement {
    const first = this.peek();
    if (first.kind === 'eof') {
      throw new SqlEngineError('SQL_EMPTY', 'SQL query is empty.');
    }
    if (first.kind === 'ident' && FORBIDDEN_KEYWORDS.has(first.upper)) {
      throw new SqlEngineError(
        'SQL_READ_ONLY',
        `Statement "${first.upper}" is blocked. Only read-only SELECT queries are supported.`,
      );
    }
    if (!this.matchKeyword('SELECT')) {
      throw new SqlEngineError(
        'SQL_READ_ONLY',
        `Only read-only SELECT queries are supported (found "${first.value}").`,
      );
    }

    const distinct = this.matchKeyword('DISTINCT');

    const items: SelectItem[] = [];
    do {
      const startPos = this.pos;
      let expr: Expr;
      if (this.peek().kind === 'star') {
        this.next();
        expr = { type: 'star' };
      } else {
        expr = this.parseExpr();
      }
      const endPos = this.pos;

      let alias: string | null = null;
      if (this.matchKeyword('AS')) {
        alias = this.expectKind('ident', 'column alias').value;
      } else if (
        expr.type !== 'star' &&
        this.peek().kind === 'ident' &&
        !CLAUSE_KEYWORDS.has(this.peek().upper)
      ) {
        alias = this.next().value;
      }

      const rawLabel = this.deriveLabel(expr, startPos, endPos);
      items.push({ expr, alias, rawLabel });
    } while (this.peek().kind === 'comma' && this.next());

    let fromTable: string | null = null;
    let tableAlias: string | null = null;
    if (this.matchKeyword('FROM')) {
      const tableTok = this.expectKind('ident', 'table name');
      fromTable = tableTok.value;
      if (this.matchKeyword('AS')) {
        tableAlias = this.expectKind('ident', 'table alias').value;
      } else if (
        this.peek().kind === 'ident' &&
        !CLAUSE_KEYWORDS.has(this.peek().upper) &&
        this.peek().upper !== 'ON'
      ) {
        tableAlias = this.next().value;
      }
    }

    let where: Expr | null = null;
    if (this.matchKeyword('WHERE')) {
      where = this.parseExpr();
    }

    const groupBy: Expr[] = [];
    if (this.matchKeyword('GROUP')) {
      this.expectKeyword('BY');
      do {
        groupBy.push(this.parseExpr());
      } while (this.peek().kind === 'comma' && this.next());
    }

    let having: Expr | null = null;
    if (this.matchKeyword('HAVING')) {
      having = this.parseExpr();
    }

    const orderBy: OrderByItem[] = [];
    if (this.matchKeyword('ORDER')) {
      this.expectKeyword('BY');
      do {
        const expr = this.parseExpr();
        let direction: 'ASC' | 'DESC' = 'ASC';
        if (this.matchKeyword('ASC')) {
          direction = 'ASC';
        } else if (this.matchKeyword('DESC')) {
          direction = 'DESC';
        }
        // Optional NULLS FIRST / NULLS LAST tolerance
        if (this.matchKeyword('NULLS')) {
          if (!this.matchKeyword('FIRST')) {
            this.matchKeyword('LAST');
          }
        }
        orderBy.push({ expr, direction });
      } while (this.peek().kind === 'comma' && this.next());
    }

    let limit: number | null = null;
    if (this.matchKeyword('LIMIT')) {
      const numTok = this.expectKind('number', 'LIMIT integer');
      const parsed = Number.parseInt(numTok.value, 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new SqlEngineError('SQL_SYNTAX_ERROR', 'LIMIT must be a non-negative integer.');
      }
      limit = parsed;
    }

    let offset = 0;
    if (this.matchKeyword('OFFSET')) {
      const numTok = this.expectKind('number', 'OFFSET integer');
      const parsed = Number.parseInt(numTok.value, 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new SqlEngineError('SQL_SYNTAX_ERROR', 'OFFSET must be a non-negative integer.');
      }
      offset = parsed;
    }

    // Consume optional trailing semicolons, reject multiple statements
    while (this.peek().kind === 'semicolon') {
      this.next();
    }
    if (this.peek().kind !== 'eof') {
      throw new SqlEngineError(
        'SQL_SYNTAX_ERROR',
        `Unexpected token "${this.peek().value}" at position ${this.peek().pos}.`,
      );
    }

    return {
      distinct,
      items,
      fromTable,
      tableAlias,
      where,
      groupBy,
      having,
      orderBy,
      limit,
      offset,
    };
  }

  private deriveLabel(expr: Expr, startPos: number, endPos: number): string {
    if (expr.type === 'column') return expr.name;
    if (expr.type === 'func') {
      const argPart = expr.args
        .map((a) => (a.type === 'star' ? '*' : a.type === 'column' ? a.name : 'expr'))
        .join('_');
      return `${expr.name.toLowerCase()}_${argPart === '*' ? 'all' : argPart}`;
    }
    return this.tokens
      .slice(startPos, endPos)
      .map((t) => t.value)
      .join('');
  }

  private parseExpr(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.matchKeyword('OR')) {
      const right = this.parseAnd();
      left = { type: 'binary', op: 'OR', left, right };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseNot();
    while (this.matchKeyword('AND')) {
      const right = this.parseNot();
      left = { type: 'binary', op: 'AND', left, right };
    }
    return left;
  }

  private parseNot(): Expr {
    if (this.matchKeyword('NOT')) {
      return { type: 'unary', op: 'NOT', expr: this.parseNot() };
    }
    return this.parseComparison();
  }

  private parseComparison(): Expr {
    let left = this.parseAdditive();

    // IS [NOT] NULL
    if (this.matchKeyword('IS')) {
      const negated = this.matchKeyword('NOT');
      this.expectKeyword('NULL');
      return { type: 'is_null', expr: left, negated };
    }

    // [NOT] IN / BETWEEN / LIKE / ILIKE
    let negated = false;
    if (
      this.isKeyword('NOT') &&
      (this.isKeyword('IN', 1) ||
        this.isKeyword('BETWEEN', 1) ||
        this.isKeyword('LIKE', 1) ||
        this.isKeyword('ILIKE', 1))
    ) {
      this.next();
      negated = true;
    }

    if (this.matchKeyword('IN')) {
      this.expectKind('lparen', '"(" after IN');
      const values: Expr[] = [];
      if (this.peek().kind !== 'rparen') {
        do {
          values.push(this.parseExpr());
        } while (this.peek().kind === 'comma' && this.next());
      }
      this.expectKind('rparen', '")" after IN list');
      return { type: 'in', expr: left, values, negated };
    }

    if (this.matchKeyword('BETWEEN')) {
      const low = this.parseAdditive();
      this.expectKeyword('AND');
      const high = this.parseAdditive();
      return { type: 'between', expr: left, low, high, negated };
    }

    if (this.matchKeyword('LIKE') || this.matchKeyword('ILIKE')) {
      const op = this.tokens[this.pos - 1]!.upper;
      const right = this.parseAdditive();
      const cmp: Expr = { type: 'binary', op, left, right };
      return negated ? { type: 'unary', op: 'NOT', expr: cmp } : cmp;
    }

    const tok = this.peek();
    if (
      tok.kind === 'op' &&
      (tok.value === '=' ||
        tok.value === '!=' ||
        tok.value === '<>' ||
        tok.value === '<' ||
        tok.value === '<=' ||
        tok.value === '>' ||
        tok.value === '>=')
    ) {
      this.next();
      const right = this.parseAdditive();
      left = { type: 'binary', op: tok.value, left, right };
    }

    return left;
  }

  private parseAdditive(): Expr {
    let left = this.parseMultiplicative();
    while (
      this.peek().kind === 'op' &&
      (this.peek().value === '+' || this.peek().value === '-' || this.peek().value === '||')
    ) {
      const op = this.next().value;
      const right = this.parseMultiplicative();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  private parseMultiplicative(): Expr {
    let left = this.parseUnary();
    while (
      this.peek().kind === 'star' ||
      (this.peek().kind === 'op' && (this.peek().value === '/' || this.peek().value === '%'))
    ) {
      const op = this.next().value;
      const right = this.parseUnary();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  private parseUnary(): Expr {
    if (this.peek().kind === 'op' && this.peek().value === '-') {
      this.next();
      return { type: 'unary', op: '-', expr: this.parseUnary() };
    }
    if (this.peek().kind === 'op' && this.peek().value === '+') {
      this.next();
      return this.parseUnary();
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Expr {
    const tok = this.peek();

    if (tok.kind === 'lparen') {
      this.next();
      const inner = this.parseExpr();
      this.expectKind('rparen', '")"');
      return inner;
    }

    if (tok.kind === 'number') {
      this.next();
      return { type: 'literal', value: Number(tok.value) };
    }

    if (tok.kind === 'string') {
      this.next();
      return { type: 'literal', value: tok.value };
    }

    if (tok.kind === 'ident') {
      if (tok.upper === 'NULL') {
        this.next();
        return { type: 'literal', value: null };
      }
      if (tok.upper === 'TRUE') {
        this.next();
        return { type: 'literal', value: true };
      }
      if (tok.upper === 'FALSE') {
        this.next();
        return { type: 'literal', value: false };
      }
      if (tok.upper === 'CASE') {
        return this.parseCase();
      }

      // Function call
      if (this.peek(1).kind === 'lparen') {
        const fnName = this.next().upper;
        this.next(); // consume '('
        const distinct = this.matchKeyword('DISTINCT');
        const args: Expr[] = [];
        if (this.peek().kind !== 'rparen') {
          do {
            if (this.peek().kind === 'star') {
              this.next();
              args.push({ type: 'star' });
            } else {
              args.push(this.parseExpr());
            }
          } while (this.peek().kind === 'comma' && this.next());
        }
        this.expectKind('rparen', `")" for ${fnName}()`);
        return { type: 'func', name: fnName, args, distinct };
      }

      // Column reference (optional table.column)
      const first = this.next().value;
      if (this.peek().kind === 'dot') {
        this.next();
        if (this.peek().kind === 'star') {
          this.next();
          return { type: 'star' };
        }
        const col = this.expectKind('ident', 'column name after "."').value;
        return { type: 'column', table: first, name: col };
      }
      return { type: 'column', name: first };
    }

    throw new SqlEngineError(
      'SQL_SYNTAX_ERROR',
      `Unexpected token "${tok.value || 'end of query'}" at position ${tok.pos}.`,
    );
  }

  private parseCase(): Expr {
    this.expectKeyword('CASE');
    let operand: Expr | null = null;
    if (!this.isKeyword('WHEN')) {
      operand = this.parseExpr();
    }
    const whens: { when: Expr; then: Expr }[] = [];
    while (this.matchKeyword('WHEN')) {
      const whenExpr = this.parseExpr();
      this.expectKeyword('THEN');
      const thenExpr = this.parseExpr();
      whens.push({ when: whenExpr, then: thenExpr });
    }
    if (whens.length === 0) {
      throw new SqlEngineError('SQL_SYNTAX_ERROR', 'CASE expression requires at least one WHEN clause.');
    }
    let elseExpr: Expr | null = null;
    if (this.matchKeyword('ELSE')) {
      elseExpr = this.parseExpr();
    }
    this.expectKeyword('END');
    return { type: 'case', operand, whens, elseExpr };
  }
}

function containsAggregate(expr: Expr): boolean {
  switch (expr.type) {
    case 'func':
      return AGGREGATE_FUNCS.has(expr.name) || expr.args.some(containsAggregate);
    case 'unary':
      return containsAggregate(expr.expr);
    case 'binary':
      return containsAggregate(expr.left) || containsAggregate(expr.right);
    case 'in':
      return containsAggregate(expr.expr) || expr.values.some(containsAggregate);
    case 'between':
      return (
        containsAggregate(expr.expr) ||
        containsAggregate(expr.low) ||
        containsAggregate(expr.high)
      );
    case 'is_null':
      return containsAggregate(expr.expr);
    case 'case':
      return (
        (expr.operand ? containsAggregate(expr.operand) : false) ||
        expr.whens.some((w) => containsAggregate(w.when) || containsAggregate(w.then)) ||
        (expr.elseExpr ? containsAggregate(expr.elseExpr) : false)
      );
    default:
      return false;
  }
}

function toNumber(v: CellValue): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const trimmed = String(v).trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function isTruthy(v: CellValue): boolean {
  if (v === null || v === false || v === 0 || v === '') return false;
  return true;
}

function compareValues(a: CellValue, b: CellValue): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  const na = toNumber(a);
  const nb = toNumber(b);
  if (typeof a === 'number' && nb !== null) return a - nb;
  if (typeof b === 'number' && na !== null) return na - b;
  return String(a).localeCompare(String(b));
}

function matchLike(value: string, pattern: string, caseInsensitive: boolean): boolean {
  const src = caseInsensitive ? value.toLowerCase() : value;
  const pat = caseInsensitive ? pattern.toLowerCase() : pattern;
  let re = '^';
  for (let i = 0; i < pat.length; i += 1) {
    const ch = pat[i]!;
    if (ch === '%') {
      re += '[\\s\\S]*';
    } else if (ch === '_') {
      re += '.';
    } else {
      re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  re += '$';
  return new RegExp(re).test(src);
}

function resolveColumnValue(
  row: DataRow,
  colName: string,
  colIndexMap: ReadonlyMap<string, string>,
  aliasContext?: Readonly<Record<string, CellValue>>,
): CellValue {
  if (aliasContext) {
    if (colName in aliasContext) return aliasContext[colName] ?? null;
    const lowerAlias = colName.toLowerCase();
    for (const [k, v] of Object.entries(aliasContext)) {
      if (k.toLowerCase() === lowerAlias) return v;
    }
  }
  if (colName in row) return row[colName] ?? null;
  const canonical = colIndexMap.get(colName.toLowerCase());
  if (canonical !== undefined) return row[canonical] ?? null;
  throw new SqlEngineError('SQL_UNKNOWN_COLUMN', `Unknown column "${colName}".`);
}

function evalScalarFunc(name: string, args: readonly CellValue[]): CellValue {
  switch (name) {
    case 'ROUND': {
      const val = toNumber(args[0] ?? null);
      if (val === null) return null;
      const digits = args.length >= 2 ? Math.max(0, Math.min(8, Math.trunc(toNumber(args[1] ?? 0) ?? 0))) : 0;
      const factor = 10 ** digits;
      return Math.round((val + Number.EPSILON) * factor) / factor;
    }
    case 'ABS': {
      const val = toNumber(args[0] ?? null);
      return val === null ? null : Math.abs(val);
    }
    case 'COALESCE': {
      for (const a of args) {
        if (a !== null && a !== undefined) return a;
      }
      return null;
    }
    case 'NULLIF': {
      const a = args[0] ?? null;
      const b = args[1] ?? null;
      if (a === b) return null;
      if (a !== null && b !== null && compareValues(a, b) === 0) return null;
      return a;
    }
    case 'UPPER':
      return args[0] === null || args[0] === undefined ? null : String(args[0]).toUpperCase();
    case 'LOWER':
      return args[0] === null || args[0] === undefined ? null : String(args[0]).toLowerCase();
    case 'LENGTH':
    case 'LEN':
      return args[0] === null || args[0] === undefined ? null : String(args[0]).length;
    case 'SUBSTR':
    case 'SUBSTRING': {
      if (args[0] === null || args[0] === undefined) return null;
      const str = String(args[0]);
      const start1 = Math.trunc(toNumber(args[1] ?? 1) ?? 1);
      const start0 = Math.max(0, start1 - 1);
      if (args.length >= 3 && args[2] !== null) {
        const count = Math.max(0, Math.trunc(toNumber(args[2]!) ?? 0));
        return str.slice(start0, start0 + count);
      }
      return str.slice(start0);
    }
    case 'LEFT': {
      if (args[0] === null || args[0] === undefined) return null;
      const count = Math.max(0, Math.trunc(toNumber(args[1] ?? 0) ?? 0));
      return String(args[0]).slice(0, count);
    }
    case 'RIGHT': {
      if (args[0] === null || args[0] === undefined) return null;
      const str = String(args[0]);
      const count = Math.max(0, Math.trunc(toNumber(args[1] ?? 0) ?? 0));
      return count === 0 ? '' : str.slice(-count);
    }
    case 'CONCAT':
      return args.map((a) => (a === null || a === undefined ? '' : String(a))).join('');
    case 'IFNULL':
      return args[0] !== null && args[0] !== undefined ? args[0] : (args[1] ?? null);
    default:
      throw new SqlEngineError('SQL_UNKNOWN_FUNCTION', `Unsupported SQL function "${name}()".`);
  }
}

function evalExpr(
  expr: Expr,
  rows: readonly DataRow[],
  currentRow: DataRow,
  colIndexMap: ReadonlyMap<string, string>,
  aliasContext?: Readonly<Record<string, CellValue>>,
): CellValue {
  switch (expr.type) {
    case 'literal':
      return expr.value;

    case 'star':
      return '*';

    case 'column':
      return resolveColumnValue(currentRow, expr.name, colIndexMap, aliasContext);

    case 'unary': {
      const inner = evalExpr(expr.expr, rows, currentRow, colIndexMap, aliasContext);
      if (expr.op === 'NOT') {
        return !isTruthy(inner);
      }
      const n = toNumber(inner);
      return n === null ? null : -n;
    }

    case 'is_null': {
      const inner = evalExpr(expr.expr, rows, currentRow, colIndexMap, aliasContext);
      const isNull = inner === null || inner === undefined;
      return expr.negated ? !isNull : isNull;
    }

    case 'in': {
      const target = evalExpr(expr.expr, rows, currentRow, colIndexMap, aliasContext);
      if (target === null) return false;
      const matched = expr.values.some((v) => {
        const candidate = evalExpr(v, rows, currentRow, colIndexMap, aliasContext);
        return candidate !== null && compareValues(target, candidate) === 0;
      });
      return expr.negated ? !matched : matched;
    }

    case 'between': {
      const val = evalExpr(expr.expr, rows, currentRow, colIndexMap, aliasContext);
      const low = evalExpr(expr.low, rows, currentRow, colIndexMap, aliasContext);
      const high = evalExpr(expr.high, rows, currentRow, colIndexMap, aliasContext);
      if (val === null || low === null || high === null) return false;
      const inside = compareValues(val, low) >= 0 && compareValues(val, high) <= 0;
      return expr.negated ? !inside : inside;
    }

    case 'binary': {
      if (expr.op === 'AND') {
        const l = evalExpr(expr.left, rows, currentRow, colIndexMap, aliasContext);
        if (!isTruthy(l)) return false;
        return isTruthy(evalExpr(expr.right, rows, currentRow, colIndexMap, aliasContext));
      }
      if (expr.op === 'OR') {
        const l = evalExpr(expr.left, rows, currentRow, colIndexMap, aliasContext);
        if (isTruthy(l)) return true;
        return isTruthy(evalExpr(expr.right, rows, currentRow, colIndexMap, aliasContext));
      }

      const left = evalExpr(expr.left, rows, currentRow, colIndexMap, aliasContext);
      const right = evalExpr(expr.right, rows, currentRow, colIndexMap, aliasContext);

      if (expr.op === '||') {
        return `${left ?? ''}${right ?? ''}`;
      }

      if (expr.op === 'LIKE' || expr.op === 'ILIKE') {
        if (left === null || right === null) return false;
        return matchLike(String(left), String(right), expr.op === 'ILIKE');
      }

      if (
        expr.op === '+' ||
        expr.op === '-' ||
        expr.op === '*' ||
        expr.op === '/' ||
        expr.op === '%'
      ) {
        const nl = toNumber(left);
        const nr = toNumber(right);
        if (nl === null || nr === null) return null;
        if (expr.op === '+') return nl + nr;
        if (expr.op === '-') return nl - nr;
        if (expr.op === '*') return nl * nr;
        if (expr.op === '/') return nr === 0 ? null : nl / nr;
        return nr === 0 ? null : nl % nr;
      }

      if (left === null || right === null) return false;
      const cmp = compareValues(left, right);
      if (expr.op === '=') return cmp === 0;
      if (expr.op === '!=' || expr.op === '<>') return cmp !== 0;
      if (expr.op === '<') return cmp < 0;
      if (expr.op === '<=') return cmp <= 0;
      if (expr.op === '>') return cmp > 0;
      if (expr.op === '>=') return cmp >= 0;
      return false;
    }

    case 'case': {
      const opVal = expr.operand
        ? evalExpr(expr.operand, rows, currentRow, colIndexMap, aliasContext)
        : null;
      for (const branch of expr.whens) {
        const wVal = evalExpr(branch.when, rows, currentRow, colIndexMap, aliasContext);
        const matched = expr.operand
          ? opVal !== null && wVal !== null && compareValues(opVal, wVal) === 0
          : isTruthy(wVal);
        if (matched) {
          return evalExpr(branch.then, rows, currentRow, colIndexMap, aliasContext);
        }
      }
      return expr.elseExpr
        ? evalExpr(expr.elseExpr, rows, currentRow, colIndexMap, aliasContext)
        : null;
    }

    case 'func': {
      if (AGGREGATE_FUNCS.has(expr.name)) {
        if (expr.name === 'COUNT') {
          if (expr.args.length === 0 || expr.args[0]!.type === 'star') {
            return rows.length;
          }
          const arg = expr.args[0]!;
          const vals = rows
            .map((r) => evalExpr(arg, [r], r, colIndexMap))
            .filter((v) => v !== null && v !== undefined);
          if (expr.distinct) {
            return new Set(vals.map((v) => `${typeof v}:${String(v)}`)).size;
          }
          return vals.length;
        }

        if (expr.args.length !== 1) {
          throw new SqlEngineError(
            'SQL_SYNTAX_ERROR',
            `Aggregate function ${expr.name}() expects exactly 1 argument.`,
          );
        }
        const arg = expr.args[0]!;
        let rawVals = rows
          .map((r) => evalExpr(arg, [r], r, colIndexMap))
          .filter((v): v is Exclude<CellValue, null> => v !== null && v !== undefined);

        if (expr.distinct) {
          const seen = new Set<string>();
          rawVals = rawVals.filter((v) => {
            const key = `${typeof v}:${String(v)}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
        }

        if (rawVals.length === 0) {
          return expr.name === 'SUM' ? 0 : null;
        }

        if (expr.name === 'SUM' || expr.name === 'AVG') {
          let sum = 0;
          let count = 0;
          for (const v of rawVals) {
            const n = toNumber(v);
            if (n !== null) {
              sum += n;
              count += 1;
            }
          }
          if (count === 0) return expr.name === 'SUM' ? 0 : null;
          return expr.name === 'SUM' ? sum : sum / count;
        }

        if (expr.name === 'MIN') {
          return rawVals.reduce((best, cur) => (compareValues(cur, best) < 0 ? cur : best));
        }
        if (expr.name === 'MAX') {
          return rawVals.reduce((best, cur) => (compareValues(cur, best) > 0 ? cur : best));
        }
      }

      const evaluatedArgs = expr.args.map((a) =>
        evalExpr(a, rows, currentRow, colIndexMap, aliasContext),
      );
      return evalScalarFunc(expr.name, evaluatedArgs);
    }
  }
}

export function resolveTargetDataset(
  datasets: readonly Dataset[],
  fromTable: string | null,
  fallbackDatasetId?: string,
): Dataset {
  if (fromTable) {
    const needle = fromTable.trim().toLowerCase();
    const matched = datasets.find(
      (ds) =>
        ds.tableName.toLowerCase() === needle ||
        ds.id.toLowerCase() === needle ||
        ds.name.toLowerCase() === needle,
    );
    if (!matched) {
      const available = datasets.map((d) => d.tableName).join(', ');
      throw new SqlEngineError(
        'SQL_TABLE_NOT_FOUND',
        `Unknown table "${fromTable}". Available tables: ${available}.`,
      );
    }
    return matched;
  }

  const fallback =
    (fallbackDatasetId ? datasets.find((d) => d.id === fallbackDatasetId) : undefined) ??
    datasets[0];
  if (!fallback) {
    throw new SqlEngineError('SQL_TABLE_NOT_FOUND', 'No dataset available to query.');
  }
  return fallback;
}

export function executeSqlQuery(
  sql: string,
  datasets: readonly Dataset[],
  fallbackDatasetId?: string,
): SqlQueryResult {
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const tokens = tokenizeSql(sql);
  const stmt = new SqlParser(tokens).parse();
  const dataset = resolveTargetDataset(datasets, stmt.fromTable, fallbackDatasetId);

  const colIndexMap = new Map<string, string>();
  for (const col of dataset.columns) {
    colIndexMap.set(col.name.toLowerCase(), col.name);
  }
  if (dataset.rows.length > 0) {
    for (const key of Object.keys(dataset.rows[0]!)) {
      if (!colIndexMap.has(key.toLowerCase())) {
        colIndexMap.set(key.toLowerCase(), key);
      }
    }
  }

  // 1. WHERE filter
  const filteredRows = stmt.where
    ? dataset.rows.filter((row) => isTruthy(evalExpr(stmt.where!, [row], row, colIndexMap)))
    : [...dataset.rows];

  // Expand SELECT *
  const expandedItems: { readonly expr: Expr; readonly outName: string }[] = [];
  const usedNames = new Set<string>();
  const registerColName = (base: string): string => {
    let candidate = base;
    let idx = 2;
    while (usedNames.has(candidate)) {
      candidate = `${base}_${idx}`;
      idx += 1;
    }
    usedNames.add(candidate);
    return candidate;
  };

  for (const item of stmt.items) {
    if (item.expr.type === 'star') {
      for (const col of dataset.columns) {
        expandedItems.push({
          expr: { type: 'column', name: col.name },
          outName: registerColName(col.name),
        });
      }
    } else {
      expandedItems.push({
        expr: item.expr,
        outName: registerColName(item.alias ?? item.rawLabel),
      });
    }
  }

  const hasAggregates =
    stmt.groupBy.length > 0 ||
    stmt.having !== null ||
    expandedItems.some((item) => containsAggregate(item.expr)) ||
    stmt.orderBy.some((o) => containsAggregate(o.expr));

  // Build alias map for GROUP BY references (e.g. SELECT SUBSTR(date, 1, 7) AS month ... GROUP BY month)
  const selectExprByAlias = new Map<string, Expr>();
  for (const item of expandedItems) {
    selectExprByAlias.set(item.outName.toLowerCase(), item.expr);
  }

  const resolveGroupExpr = (rawExpr: Expr): Expr => {
    if (rawExpr.type === 'literal' && typeof rawExpr.value === 'number') {
      const idx = Math.trunc(rawExpr.value) - 1;
      if (idx >= 0 && idx < expandedItems.length) {
        return expandedItems[idx]!.expr;
      }
    }
    if (rawExpr.type === 'column' && !colIndexMap.has(rawExpr.name.toLowerCase())) {
      const aliased = selectExprByAlias.get(rawExpr.name.toLowerCase());
      if (aliased) return aliased;
    }
    return rawExpr;
  };

  interface ProjectedRow {
    readonly output: Record<string, CellValue>;
    readonly sourceRows: readonly DataRow[];
    readonly representative: DataRow;
  }

  let projected: ProjectedRow[];

  if (hasAggregates) {
    const groups = new Map<string, DataRow[]>();
    if (stmt.groupBy.length === 0) {
      groups.set('__all__', filteredRows);
    } else {
      const resolvedGroupExprs = stmt.groupBy.map(resolveGroupExpr);
      for (const row of filteredRows) {
        const keyParts = resolvedGroupExprs.map((gExpr) => {
          const val = evalExpr(gExpr, [row], row, colIndexMap);
          return `${typeof val}:${String(val)}`;
        });
        const key = keyParts.join('\u001f');
        const bucket = groups.get(key);
        if (bucket) {
          bucket.push(row);
        } else {
          groups.set(key, [row]);
        }
      }
    }

    projected = [];
    for (const groupRows of groups.values()) {
      if (stmt.groupBy.length > 0 && groupRows.length === 0) continue;
      const rep: DataRow = groupRows[0] ?? {};
      const out: Record<string, CellValue> = {};
      for (const item of expandedItems) {
        out[item.outName] = evalExpr(item.expr, groupRows, rep, colIndexMap, out);
      }
      if (stmt.having) {
        const keep = isTruthy(evalExpr(stmt.having, groupRows, rep, colIndexMap, out));
        if (!keep) continue;
      }
      projected.push({ output: out, sourceRows: groupRows, representative: rep });
    }
  } else {
    projected = filteredRows.map((row) => {
      const out: Record<string, CellValue> = {};
      for (const item of expandedItems) {
        out[item.outName] = evalExpr(item.expr, [row], row, colIndexMap, out);
      }
      return { output: out, sourceRows: [row], representative: row };
    });
  }

  // DISTINCT
  if (stmt.distinct) {
    const seen = new Set<string>();
    projected = projected.filter((entry) => {
      const sig = expandedItems
        .map((item) => {
          const v = entry.output[item.outName];
          return `${typeof v}:${String(v)}`;
        })
        .join('\u001f');
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    });
  }

  // ORDER BY
  if (stmt.orderBy.length > 0) {
    const orderKeyed = projected.map((entry) => ({
      entry,
      keys: stmt.orderBy.map((o) => {
        if (o.expr.type === 'literal' && typeof o.expr.value === 'number') {
          const idx = Math.trunc(o.expr.value) - 1;
          if (idx >= 0 && idx < expandedItems.length) {
            return entry.output[expandedItems[idx]!.outName] ?? null;
          }
        }
        return evalExpr(
          o.expr,
          entry.sourceRows,
          entry.representative,
          colIndexMap,
          entry.output,
        );
      }),
    }));

    orderKeyed.sort((a, b) => {
      for (let i = 0; i < stmt.orderBy.length; i += 1) {
        const cmp = compareValues(a.keys[i] ?? null, b.keys[i] ?? null);
        if (cmp !== 0) {
          return stmt.orderBy[i]!.direction === 'DESC' ? -cmp : cmp;
        }
      }
      return 0;
    });

    projected = orderKeyed.map((item) => item.entry);
  }

  // OFFSET / LIMIT
  const sliced =
    stmt.limit !== null
      ? projected.slice(stmt.offset, stmt.offset + stmt.limit)
      : stmt.offset > 0
        ? projected.slice(stmt.offset)
        : projected;

  const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    columns: expandedItems.map((i) => i.outName),
    rows: sliced.map((p) => p.output),
    rowCount: sliced.length,
    executionMs: Math.max(0.1, Number((endMs - startMs).toFixed(2))),
    tableName: dataset.tableName,
  };
}

// ---------------------------------------------------------------------------
// Multi-Dimensional Explore Rollup & Cross-Filter Engine
// ---------------------------------------------------------------------------

function parseIsoDayUtc(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function formatIsoDayUtc(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface TimeWindowPartition {
  readonly currentRows: readonly DataRow[];
  readonly priorRows: readonly DataRow[];
  readonly currentStart: string | null;
  readonly currentEnd: string | null;
  readonly priorStart: string | null;
  readonly priorEnd: string | null;
}

const DAY_MS = 86_400_000;

export function filterByTimeRange(
  rows: readonly DataRow[],
  dateColumn: string | null,
  timeRange: TimeRangeKey,
): TimeWindowPartition {
  if (!dateColumn || rows.length === 0) {
    return {
      currentRows: rows,
      priorRows: [],
      currentStart: null,
      currentEnd: null,
      priorStart: null,
      priorEnd: null,
    };
  }

  const stamped: { readonly row: DataRow; readonly ms: number }[] = [];
  let maxMs = -Infinity;
  let minMs = Infinity;

  for (const row of rows) {
    const raw = row[dateColumn];
    if (typeof raw !== 'string') continue;
    const ms = parseIsoDayUtc(raw);
    if (ms === null) continue;
    stamped.push({ row, ms });
    if (ms > maxMs) maxMs = ms;
    if (ms < minMs) minMs = ms;
  }

  if (stamped.length === 0 || !Number.isFinite(maxMs)) {
    return {
      currentRows: rows,
      priorRows: [],
      currentStart: null,
      currentEnd: null,
      priorStart: null,
      priorEnd: null,
    };
  }

  let currentStartMs: number;
  let priorStartMs: number;
  let priorEndMs: number;

  if (timeRange === 'YTD') {
    const maxDate = new Date(maxMs);
    const jan1Ms = Date.UTC(maxDate.getUTCFullYear(), 0, 1);
    currentStartMs = Math.max(minMs, jan1Ms);
    const halfSpan = Math.max(DAY_MS, Math.floor((maxMs - currentStartMs) / 2));
    // For YTD comparison when only current year is present, compare second half vs first half if prior year absent
    const priorYearStart = Date.UTC(maxDate.getUTCFullYear() - 1, 0, 1);
    const hasPriorYear = stamped.some((s) => s.ms < jan1Ms && s.ms >= priorYearStart);
    if (hasPriorYear) {
      priorStartMs = priorYearStart;
      priorEndMs = jan1Ms - DAY_MS;
    } else {
      priorStartMs = currentStartMs;
      priorEndMs = currentStartMs + halfSpan - DAY_MS;
    }
  } else {
    const windowDays = timeRange === '7D' ? 7 : timeRange === '30D' ? 30 : 90;
    currentStartMs = maxMs - (windowDays - 1) * DAY_MS;
    priorEndMs = currentStartMs - DAY_MS;
    priorStartMs = priorEndMs - (windowDays - 1) * DAY_MS;
  }

  const currentRows: DataRow[] = [];
  const priorRows: DataRow[] = [];

  for (const item of stamped) {
    if (item.ms >= currentStartMs && item.ms <= maxMs) {
      currentRows.push(item.row);
    }
    if (item.ms >= priorStartMs && item.ms <= priorEndMs) {
      priorRows.push(item.row);
    }
  }

  return {
    currentRows,
    priorRows,
    currentStart: formatIsoDayUtc(currentStartMs),
    currentEnd: formatIsoDayUtc(maxMs),
    priorStart: formatIsoDayUtc(priorStartMs),
    priorEnd: formatIsoDayUtc(priorEndMs),
  };
}

export function applyCrossFilters(
  rows: readonly DataRow[],
  filters: DimensionFilters,
  excludeDimension?: string,
): readonly DataRow[] {
  const activeEntries = Object.entries(filters).filter(
    ([dim, values]) => dim !== excludeDimension && values.length > 0,
  );
  if (activeEntries.length === 0) return rows;

  return rows.filter((row) =>
    activeEntries.every(([dim, allowed]) => {
      const val = row[dim];
      const str = val === null || val === undefined ? '(Null)' : String(val);
      return allowed.includes(str);
    }),
  );
}

export function toggleDimensionFilter(
  filters: DimensionFilters,
  dimension: string,
  value: string,
): DimensionFilters {
  const existing = filters[dimension] ?? [];
  const nextValues = existing.includes(value)
    ? existing.filter((v) => v !== value)
    : [...existing, value];

  const next: Record<string, readonly string[]> = {};
  for (const [k, v] of Object.entries(filters)) {
    if (k !== dimension && v.length > 0) {
      next[k] = v;
    }
  }
  if (nextValues.length > 0) {
    next[dimension] = nextValues;
  }
  return next;
}

export function computeMeasureValue(rows: readonly DataRow[], measure: MeasureSpec): number {
  if (rows.length === 0) return 0;

  if (measure.aggregation === 'count') {
    return rows.length;
  }

  if (measure.aggregation === 'ratio' && measure.denominatorColumn) {
    let num = 0;
    let den = 0;
    for (const row of rows) {
      const n = toNumber(row[measure.column] ?? null);
      const d = toNumber(row[measure.denominatorColumn] ?? null);
      if (n !== null) num += n;
      if (d !== null) den += d;
    }
    if (den === 0) return 0;
    return (num / den) * (measure.multiplier ?? 1);
  }

  let sum = 0;
  let count = 0;
  for (const row of rows) {
    const n = toNumber(row[measure.column] ?? null);
    if (n !== null) {
      sum += n;
      count += 1;
    }
  }
  if (count === 0) return 0;
  return measure.aggregation === 'avg' ? sum / count : sum;
}

export function computeDeltaPct(current: number, prior: number | null): number | null {
  if (prior === null || Math.abs(prior) < 1e-9) return null;
  return ((current - prior) / Math.abs(prior)) * 100;
}

function bucketRowsByDate(
  rows: readonly DataRow[],
  dateColumn: string | null,
  bucketToWeek: boolean,
): readonly { readonly key: string; readonly label: string; readonly rows: readonly DataRow[] }[] {
  if (!dateColumn) return [];
  const map = new Map<string, DataRow[]>();
  for (const row of rows) {
    const raw = row[dateColumn];
    if (typeof raw !== 'string') continue;
    const ms = parseIsoDayUtc(raw);
    if (ms === null) continue;
    let key = formatIsoDayUtc(ms);
    if (bucketToWeek) {
      const d = new Date(ms);
      const dayOfWeek = (d.getUTCDay() + 6) % 7; // Monday = 0
      key = formatIsoDayUtc(ms - dayOfWeek * DAY_MS);
    }
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }

  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, bucketRows]) => ({
      key,
      label: key.slice(5),
      rows: bucketRows,
    }));
}

export function computeTimeSeries(
  currentRows: readonly DataRow[],
  priorRows: readonly DataRow[],
  dateColumn: string | null,
  measure: MeasureSpec,
  compareEnabled: boolean,
): MeasureTimeSeries {
  const currentTotal = computeMeasureValue(currentRows, measure);
  const priorTotal =
    compareEnabled && priorRows.length > 0 ? computeMeasureValue(priorRows, measure) : null;
  const deltaAbs = priorTotal !== null ? currentTotal - priorTotal : null;
  const deltaPct = computeDeltaPct(currentTotal, priorTotal);

  const distinctDates = new Set(
    dateColumn
      ? currentRows
          .map((r) => r[dateColumn])
          .filter((v): v is string => typeof v === 'string')
      : [],
  );
  const bucketToWeek = distinctDates.size > 40;

  const currentBuckets = bucketRowsByDate(currentRows, dateColumn, bucketToWeek);
  const priorBuckets =
    compareEnabled && priorRows.length > 0
      ? bucketRowsByDate(priorRows, dateColumn, bucketToWeek)
      : [];

  const points: TimeSeriesPoint[] = currentBuckets.map((bucket, idx) => {
    const priorBucket =
      priorBuckets.length > 0
        ? priorBuckets[
            Math.min(
              priorBuckets.length - 1,
              Math.floor((idx / Math.max(1, currentBuckets.length)) * priorBuckets.length),
            )
          ]
        : undefined;
    return {
      date: bucket.key,
      label: bucket.label,
      value: computeMeasureValue(bucket.rows, measure),
      priorValue: priorBucket ? computeMeasureValue(priorBucket.rows, measure) : null,
    };
  });

  return {
    measure,
    currentTotal,
    priorTotal,
    deltaAbs,
    deltaPct,
    points,
  };
}

export function computeDimensionLeaderboard(
  currentTimeRows: readonly DataRow[],
  priorTimeRows: readonly DataRow[],
  filters: DimensionFilters,
  dimension: DimensionSpec,
  measure: MeasureSpec,
  compareEnabled: boolean,
): DimensionLeaderboard {
  // Apply all cross-filters EXCEPT this dimension's own filter so siblings remain selectable
  const scopedCurrent = applyCrossFilters(currentTimeRows, filters, dimension.column);
  const scopedPrior = applyCrossFilters(priorTimeRows, filters, dimension.column);
  const selectedSet = new Set(filters[dimension.column] ?? []);

  const currentGroups = new Map<string, DataRow[]>();
  for (const row of scopedCurrent) {
    const raw = row[dimension.column];
    const key = raw === null || raw === undefined ? '(Null)' : String(raw);
    const list = currentGroups.get(key);
    if (list) list.push(row);
    else currentGroups.set(key, [row]);
  }

  const priorGroups = new Map<string, DataRow[]>();
  if (compareEnabled && scopedPrior.length > 0) {
    for (const row of scopedPrior) {
      const raw = row[dimension.column];
      const key = raw === null || raw === undefined ? '(Null)' : String(raw);
      const list = priorGroups.get(key);
      if (list) list.push(row);
      else priorGroups.set(key, [row]);
    }
  }

  const rawEntries = [...currentGroups.entries()].map(([value, groupRows]) => {
    const currentValue = computeMeasureValue(groupRows, measure);
    const priorBucket = priorGroups.get(value);
    const priorValue =
      compareEnabled && priorBucket && priorBucket.length > 0
        ? computeMeasureValue(priorBucket, measure)
        : null;
    return {
      value,
      currentValue,
      priorValue,
      rowCount: groupRows.length,
      selected: selectedSet.has(value),
    };
  });

  rawEntries.sort((a, b) => b.currentValue - a.currentValue || a.value.localeCompare(b.value));

  const totalForShare =
    measure.aggregation === 'ratio' || measure.aggregation === 'avg'
      ? Math.max(...rawEntries.map((e) => Math.abs(e.currentValue)), 1)
      : rawEntries.reduce((sum, e) => sum + Math.max(0, e.currentValue), 0);

  const entries: LeaderboardEntry[] = rawEntries.map((entry) => ({
    ...entry,
    sharePct:
      totalForShare > 0
        ? Math.min(100, (Math.max(0, entry.currentValue) / totalForShare) * 100)
        : 0,
    deltaPct: computeDeltaPct(entry.currentValue, entry.priorValue),
  }));

  return {
    dimension,
    total: computeMeasureValue(scopedCurrent, measure),
    entries,
  };
}

export function formatMetricValue(value: number, format: MeasureFormat): string {
  if (!Number.isFinite(value)) return '—';
  switch (format) {
    case 'currency': {
      const abs = Math.abs(value);
      const sign = value < 0 ? '-' : '';
      if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
      if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
      return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
    }
    case 'percent':
      return `${value.toFixed(1)}%`;
    case 'compact': {
      const abs = Math.abs(value);
      const sign = value < 0 ? '-' : '';
      if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
      if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
      return `${sign}${Math.round(abs).toLocaleString('en-US')}`;
    }
    case 'number':
    default:
      return Number.isInteger(value)
        ? value.toLocaleString('en-US')
        : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
}
