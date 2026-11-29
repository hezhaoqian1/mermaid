// cspell:ignore accdescr acctitle attr autonumber bigint bigserial bytea cherrypick chevrotain classdef classdiagram clob datetime descr erdiagram float32 float64 fullwidth gitgraph guid int32 int64 jsonb kanban langium levenshtein linkstyle mindmap multiword nvarchar quadrantchart sankey sequencediagram smallint statediagram timestamptz tinyint treemap uint unquoted varbinary varchar xychart zenuml
import { directiveRegex, matchFrontMatter, normalizeHtmlTagQuotes } from './diagram-api/regexes.js';

export interface MermaidErrorDiagnostic {
  code?: string;
  message: string;
  line: number;
  column: number;
  visualColumn: number;
  endLine?: number;
  endColumn?: number;
  sourceLine: string;
  pointer: string;
  hint?: string;
  /** Ready-to-copy corrected source line when a concrete fix can be generated. */
  suggestion?: string;
  diagramType?: string;
  formatted: string;
}

export interface DiagnosticError extends Error {
  diagnostic?: MermaidErrorDiagnostic;
}

export interface BuildErrorDiagnosticOptions {
  cleanedText?: string;
  diagramType?: string;
  frontmatterLineOffset?: number;
}

export interface ClassDiagramBlockEntry {
  kind: 'class' | 'namespace';
  /** 1-based raw line number */
  line: number;
  /** 1-based column of the opening keyword */
  col: number;
  name?: string;
  rawLine: string;
}

export interface ClassDiagramLineContext {
  /** Whether the line is inside a `class ... { ... }` body */
  inClassBody: boolean;
  /** Whether the line is inside a `namespace ... { ... }` body */
  inNamespaceBody: boolean;
  /** Whether the line is inside an `accDescr { ... }` multi-line block */
  inAccDescr: boolean;
}

export interface ClassDiagramStructure {
  /** Unclosed `class` / `namespace` blocks remaining on the stack at EOF */
  unclosedBlocks: ClassDiagramBlockEntry[];
  /** First nested `{` found inside an already-open `class { ... }` body (e.g. method body) */
  nestedBraceInClass?: {
    line: number;
    col: number;
    classLine: number;
    className?: string;
    rawLine: string;
  };
  /** Context at the start of each raw line, indexed by 0-based raw line index. */
  lineContexts: ClassDiagramLineContext[];
}

export interface ErDiagramBlockEntry {
  kind: 'entity' | 'subgraph';
  /** 1-based raw line number */
  line: number;
  /** 1-based column of the opening entity name or `subgraph` keyword */
  col: number;
  name?: string;
  rawLine: string;
}

export interface ErDiagramLineContext {
  /** Whether the line starts inside an open `ENTITY { ... }` attribute block */
  inEntityBlock: boolean;
  /** Whether the line starts inside an open `subgraph ... end` block */
  inSubgraph: boolean;
  /** Whether the line starts inside an `accDescr { ... }` multi-line block */
  inAccDescr: boolean;
}

export interface ErDiagramStructure {
  /** Unclosed `subgraph` and `ENTITY {` blocks at EOF (outermost-to-innermost; open entity last) */
  unclosedBlocks: ErDiagramBlockEntry[];
  /** First illegal nested `{` inside an already-open entity `{ ... }` block */
  nestedBraceInEntity?: {
    line: number;
    col: number;
    entityLine: number;
    entityName?: string;
    rawLine: string;
  };
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: ErDiagramLineContext[];
}

export interface InlineEntityBlockSpan {
  openIdx: number;
  closeIdx: number;
}

export interface StateDiagramBlockEntry {
  kind: 'composite' | 'note';
  /** 1-based raw line of opening `state ... {` or multi-line `note ...` */
  line: number;
  /** 1-based column of `state` or `note` */
  col: number;
  name?: string;
  rawLine: string;
}

export interface StateDiagramLineContext {
  /** Whether the line starts inside an open composite `state ... { ... }` block */
  inCompositeState: boolean;
  /** Nesting depth of open composite `state ... { ... }` blocks at line start */
  compositeDepth: number;
  /** Whether the line starts inside an open multi-line `note ... end note` block */
  inNoteBlock: boolean;
  /** Whether the line starts inside an open `accDescr { ... }` multi-line block */
  inAccDescr: boolean;
}

export interface StateDiagramStructure {
  /** Outermost-to-innermost unclosed composite states and active multi-line note at EOF */
  unclosedBlocks: StateDiagramBlockEntry[];
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: StateDiagramLineContext[];
  /** Whether at least one composite `state ... {` block remains unclosed at EOF (O(1) lookup) */
  hasUnclosedComposite?: boolean;
  /** 1-based raw line of an unclosed multi-line `note ...` block reaching EOF, if any (O(1) lookup) */
  unclosedNoteLine?: number;
  /** 1-based raw line of an unclosed `state "..."` multi-line string reaching EOF, if any */
  unclosedStateQuoteLine?: number;
}

export interface GanttTaskEntry {
  /** 1-based raw line of the task declaration */
  line: number;
  /** 0-based column index of the task's metadata delimiter `:` */
  colonIdx: number;
  /** Effective task ID (explicit ID or auto-generated `taskN`) */
  id: string;
  /** Whether the task explicitly declared a 3-field ID */
  hasExplicitId: boolean;
}

export interface GanttLineContext {
  /** Whether the line starts inside an open `accDescr { ... }` multi-line block */
  inAccDescr: boolean;
  /** Whether the line starts inside an open `%%{ ... }%%` directive */
  inDirective: boolean;
  /** Most recently declared task prior to this line, if any */
  prevTask?: GanttTaskEntry;
}

export interface GanttDiagramStructure {
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: GanttLineContext[];
  /** Final effective diagram-wide `dateFormat` value (`''` if unset) */
  lastDateFormat: string;
  /** 1-based raw line numbers of all `excludes` declarations */
  excludesLines: number[];
  /** Parsed task declarations in source order */
  tasks: GanttTaskEntry[];
  /** Explicit task ID mapped to 1-based raw line number */
  explicitTaskIds: Map<string, number>;
  /** 1-based raw line of an unclosed `accDescr {` reaching EOF, if any */
  unclosedAccDescrLine?: number;
  /** 1-based raw line of an unclosed `click ... href "` reaching EOF, if any */
  unclosedClickHrefLine?: number;
  /** 1-based raw line of an unclosed `click ... call <name>` (missing `(`) reaching EOF, if any */
  unclosedClickCallLine?: number;
  /** 1-based raw line of an unclosed `click ... call <name>(...` (missing `)`) reaching EOF, if any */
  unclosedClickArgsLine?: number;
}

export interface GitGraphLineContext {
  /** Whether the line starts inside an open `accDescr { ... }` multi-line block */
  inAccDescr: boolean;
  /** Whether the line starts inside an open `%%{ ... }%%` directive */
  inDirective: boolean;
}

export interface GitGraphToken {
  /** Raw token text (including quotes for quoted string tokens) */
  raw: string;
  /** Unquoted value for string tokens, or `raw` for unquoted tokens */
  value: string;
  /** Whether the token was quoted with `"` or `'` */
  quoted: boolean;
  /** 0-based start character index in the raw line */
  start: number;
  /** 0-based exclusive end character index in the raw line */
  end: number;
}

export type GitGraphParsedEvent =
  | { kind: 'commit'; line: number; id?: string; hasExplicitId: boolean }
  | { kind: 'branch'; line: number; name: string; order?: number }
  | { kind: 'checkout'; line: number; branch: string }
  | { kind: 'merge'; line: number; branch: string; id?: string }
  | { kind: 'cherry-pick'; line: number; id?: string; parent?: string };

export interface GitGraphSimCommit {
  id: string;
  branch: string;
  parents: string[];
  isMerge: boolean;
}

export interface GitGraphSimState {
  currBranch: string;
  headId: string | null;
  branches: Map<string, string | null>;
  commits: Map<string, GitGraphSimCommit>;
  seq: number;
}

export interface GitGraphDiagramStructure {
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: GitGraphLineContext[];
  /** Effective configured main branch name (from frontmatter/directive, default `'main'`) */
  mainBranchName: string;
  /** Compact parsed statement events in source order for O(N) simulation */
  events: GitGraphParsedEvent[];
  /** First declared 1-based raw line for every explicitly declared branch */
  allDeclaredBranches: Map<string, number>;
  /** 1-based raw line of an unclosed `accDescr {` reaching EOF, if any */
  unclosedAccDescrLine?: number;
}

export interface MindmapLineContext {
  /** Whether the line starts inside a multi-line `%%{ ... }%%` directive */
  inDirective: boolean;
  /** Whether the line is a full-line `%%` comment stripped by `cleanupComments` (length exceeding 2) */
  isComment: boolean;
  /** Whether the line starts inside an open `<NODE>`, `<NSTR>`, `<NSTR2>`, or `<ICON>` construct */
  startedInsideOpenConstruct: boolean;
  /** Lexer state active at the start of the line */
  startState: 'INITIAL' | 'NODE' | 'NSTR' | 'NSTR2' | 'ICON';
}

export interface MindmapNodeEntry {
  /** 1-based raw line number where the node starts */
  line: number;
  /** 1-based raw column of the node's first non-whitespace character */
  col: number;
  /** Leading whitespace length (`SPACELIST.length`, 0 when unindented) */
  indent: number;
  /** Whether the node started on the same line as the `mindmap` header (e.g. `mindmap LR`) */
  onHeaderLine: boolean;
  /** Raw node ID text (or descr if `nodeWithoutId`) */
  id: string;
  /** Shape opening delimiter if shaped, otherwise undefined */
  openDelim?: string;
}

export interface MindmapOpenConstruct {
  kind: 'node' | 'quote' | 'markdown_quote' | 'icon';
  /** 1-based raw line of the opening delimiter (`[`, `(`, `"`, markdown quote, or `::icon(`) */
  openLine: number;
  /** 1-based raw column of the opening delimiter */
  openCol: number;
  /** Exact opening delimiter (`[`, `(`, `((`, `{{`, `)`, `))`, `(-`, `-)`, `"`, markdown quote, or `::icon(`) */
  openDelim: string;
  /** Outer shape delimiter when `kind` is `'quote'` or `'markdown_quote'` */
  shapeDelim?: string;
  /** 1-based raw column of outer shape delimiter when `kind` is `'quote'` or `'markdown_quote'` */
  shapeCol?: number;
  /** Whether this construct reached EOF without closing */
  unclosedAtEof: boolean;
  /** 1-based raw line where the construct closed on a different line than `openLine` */
  closedOnLine?: number;
  /** Whether a subsequent token on `closedOnLine` triggered a parse error */
  causedErrorOnCloseLine?: boolean;
}

export interface MindmapDiagramStructure {
  /** 0-based index of the `mindmap` header line in `rawLines` */
  headerIdx: number;
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: MindmapLineContext[];
  /** Parsed nodes in source order */
  nodes: MindmapNodeEntry[];
  /** First root node (if any) */
  rootNode?: MindmapNodeEntry;
  /** True when the root node came from trailing text on `headerIdx` (e.g. `mindmap LR`) */
  headerTrailingRoot: boolean;
  /** 1-based raw column of trailing whitespace on `headerIdx` when Rule 6 fails */
  headerTrailingWhitespaceCol?: number;
  /** 1-based raw line of the first blank line immediately after `headerIdx` when Rule 6 fails */
  headerBlankLineAfter?: number;
  /** Invalid header keyword starting with `mindmap` (e.g. `mindmaps`, `mindmapDiagram`) */
  headerBadKeyword?: string;
  /** True when `headerIdx` has a valid `mindmap` keyword followed by no statements at EOF */
  isEmptyMindmap: boolean;
  /** First node with `indent <= rootNode.indent` */
  firstMultipleRoot?: MindmapNodeEntry;
  /** First `::icon(...)` or `:::...` encountered before any node was defined */
  firstDecorationBeforeRoot?: {
    kind: 'icon' | 'class';
    line: number;
    col: number;
  };
  /** Unclosed constructs at EOF or cross-line constructs that closed with an error on `closedOnLine` */
  openConstructs: MindmapOpenConstruct[];
  /** Map from 1-based raw line number to the first failed construct opened on that line */
  failedConstructByOpenLine: Map<number, MindmapOpenConstruct>;
  /** 1-based raw lines with an empty `:::` followed by newline */
  emptyClassLines: number[];
  /** 1-based raw lines where a closed shape was immediately followed by `:::` or `::icon(` */
  inlineDecorationLines: Map<number, { kind: 'icon' | 'class'; col: number }>;
  /** 1-based raw lines with bare `{` or `}` lexical errors or `}` inside `<NODE>` */
  bareBraceLines: Map<number, { col: number; inNode: boolean }>;
  /** 1-based raw lines in body where `mindmap` matched the `MINDMAP` keyword */
  keywordAsNodeLines: Map<number, number>;
  /** 1-based raw lines whose statement and terminating `stop` parsed cleanly without error */
  validStatementLines: Set<number>;
  /** Whether the full diagram lexed and parsed cleanly with zero syntax/semantic errors */
  valid: boolean;
}

export interface PieLineContext {
  /** Whether the line starts inside a multi-line `%%{ ... }%%` directive */
  inDirective: boolean;
  /** Whether the line starts inside a multi-line `accDescr { ... }` block */
  inAccDescr: boolean;
  /** Whether the line starts inside a multi-line quoted slice label (`"..."` / `'...'`) */
  inMultilineString: boolean;
  /** Whether the line is a full-line `%%` comment */
  isComment: boolean;
}

export interface PieSectionEntry {
  /** 1-based raw line where the slice starts */
  line: number;
  /** 1-based raw line where the slice value sits */
  valueLine: number;
  /** 1-based raw column of the slice value token */
  valueCol: number;
  /** Unquoted slice label */
  label: string;
  /** Numeric slice value */
  value: number;
}

export interface PieDiagramStructure {
  /** 0-based index of the `pie` header line in `rawLines` */
  headerIdx: number;
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: PieLineContext[];
  /** Whether `showData` appeared validly right after `pie` on `headerIdx` */
  hasShowDataOnHeader: boolean;
  /** Parsed slice sections in source order */
  sections: PieSectionEntry[];
  /** First slice with a negative value (`value < 0`), if any */
  firstNegativeSection?: PieSectionEntry;
  /** 1-based raw line of an unclosed `accDescr {` reaching EOF, if any */
  unclosedAccDescrLine?: number;
  /** 1-based raw line & column of an unclosed quoted string reaching EOF, if any */
  unclosedString?: { line: number; col: number; quote: '"' | "'" };
  /** 1-based raw lines whose pie statement parsed cleanly without error */
  validStatementLines: Set<number>;
  /** Whether the full pie diagram lexed, parsed, and passed semantic checks (`value >= 0`) */
  valid: boolean;
}

export interface TimelineLineContext {
  /** Line is inside or completely consumed by a `%%{...}%%` directive */
  inDirective: boolean;
  /** Line is inside an `accDescr { ... }` multi-line block */
  inAccDescr: boolean;
  /** Line is a `%%` or `#` comment */
  isComment: boolean;
}

export interface TimelineDiagramStructure {
  /** 0-based index of the `timeline` header line in `rawLines` */
  headerIdx: number;
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: TimelineLineContext[];
  /** Direction specified on the header (`LR` default or `TD`) */
  direction: 'LR' | 'TD';
  /** Number of time periods parsed cleanly */
  periodCount: number;
  /** First `: event` appearing before any time period, if any */
  firstOrphanEvent?: { line: number; col: number };
  /** First `INVALID` colon (missing space after `:` or trailing empty `:`), if any */
  firstInvalidColon?: { line: number; col: number };
  /** 1-based raw line of an unclosed `accDescr {` reaching EOF, if any */
  unclosedAccDescrLine?: number;
  /** 1-based raw lines whose timeline statement parsed cleanly without error */
  validStatementLines: Set<number>;
  /** Whether the full timeline diagram lexed, parsed, and passed semantic checks cleanly */
  valid: boolean;
}

export interface JourneyLineContext {
  /** Line is inside or completely consumed by a `%%{...}%%` directive */
  inDirective: boolean;
  /** Line is inside an `accDescr { ... }` multi-line block */
  inAccDescr: boolean;
  /** Line is a `%%` or `#` comment */
  isComment: boolean;
}

export interface JourneyDiagramStructure {
  /** 0-based index of the `journey` header line in `rawLines` */
  headerIdx: number;
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: JourneyLineContext[];
  /** Number of tasks (`taskName taskData`) parsed cleanly */
  taskCount: number;
  /** First `INVALID` semicolon (`;`) encountered outside comments/accDescr, if any */
  firstInvalidSemicolon?: { line: number; col: number };
  /** First line where a task missed `: <score>` or had bare trailing `:`, if any */
  firstMissingTaskData?: { line: number; col: number };
  /** First unexpected `taskData` (e.g. `section Phase 1: Morning` or orphan `: 5: Me`), if any */
  firstUnexpectedTaskData?: { line: number; col: number };
  /** 1-based raw line of an unclosed `accDescr {` reaching EOF, if any */
  unclosedAccDescrLine?: number;
  /** 1-based raw lines whose journey statement parsed cleanly without error */
  validStatementLines: Set<number>;
  /** Whether the full journey diagram lexed and parsed cleanly */
  valid: boolean;
}

export interface XyChartLineContext {
  /** Line is inside or completely consumed by a `%%{...}%%` directive */
  inDirective: boolean;
  /** Line is inside an `accDescr { ... }` multi-line block */
  inAccDescr: boolean;
  /** Line starts inside an unclosed `"..."` double-quoted multi-line string */
  inQuote: boolean;
  /** Line is a `%%` comment */
  isComment: boolean;
}

export interface XyChartDiagramStructure {
  /** 0-based index of the `xychart` / `xychart-beta` header line in `rawLines` */
  headerIdx: number;
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: XyChartLineContext[];
  /** Chart orientation if explicitly declared (`vertical` or `horizontal`) */
  orientation?: 'vertical' | 'horizontal';
  /** Number of `bar` / `line` plots parsed cleanly */
  plotCount: number;
  /** 1-based raw line of an unclosed double-quoted string reaching EOF, if any */
  unclosedQuoteLine?: number;
  /** 1-based raw line of an unclosed `accDescr {` reaching EOF, if any */
  unclosedAccDescrLine?: number;
  /** First statement-level syntax failure line/col observed by the scanner, if any */
  firstError?: { line: number; col: number };
  /** 1-based raw lines whose xychart statements parsed cleanly without error */
  validStatementLines: Set<number>;
  /** Whether the full xychart diagram lexes and parses cleanly */
  valid: boolean;
}

export interface QuadrantLineContext {
  /** Line is inside or completely consumed by a `%%{...}%%` directive */
  inDirective: boolean;
  /** Line is inside an `accDescr { ... }` multi-line block */
  inAccDescr: boolean;
  /** Line starts inside an unclosed `"..."` double-quoted multi-line string */
  inQuote: boolean;
  /** Line is a `%%` comment */
  isComment: boolean;
}

export interface QuadrantDiagramStructure {
  /** 0-based index of the `quadrantChart` header line in `rawLines` */
  headerIdx: number;
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: QuadrantLineContext[];
  /** Number of data points parsed cleanly */
  pointCount: number;
  /** 1-based raw line of an unclosed double-quoted string reaching EOF, if any */
  unclosedQuoteLine?: number;
  /** 1-based raw line of an unclosed `accDescr {` reaching EOF, if any */
  unclosedAccDescrLine?: number;
  /** First statement-level syntax or style failure line/col observed by the scanner, if any */
  firstError?: { line: number; col: number };
  /** 1-based raw lines whose quadrantChart statements parsed cleanly without error */
  validStatementLines: Set<number>;
  /** Whether the full quadrantChart diagram lexes, parses, and passes style validation cleanly */
  valid: boolean;
}

export interface SankeyLineContext {
  /** Line is inside or completely consumed by a `%%{...}%%` directive */
  inDirective: boolean;
  /** Line contains an inline `%%{...}%%` directive on a non-directive line */
  hasInlineDirective: boolean;
  /** Line starts inside a multi-line RFC-4180 `"..."` CSV quoted field */
  inQuote: boolean;
  /** Line is a full-line `%%` comment stripped by `cleanupComments` (trimmed length exceeding 2) */
  isComment: boolean;
}

export interface SankeyLinkEntry {
  /** Trimmed unescaped source node ID */
  source: string;
  /** Trimmed unescaped target node ID */
  target: string;
  /** 1-based raw line number where the CSV record starts */
  line: number;
}

export interface SankeyCycleInfo {
  /** 1-based raw line number of the cycle-closing link */
  backEdgeLine: number;
  /** Source node ID of the cycle-closing link */
  source: string;
  /** Target node ID of the cycle-closing link */
  target: string;
  /** Ordered node IDs forming the cycle (e.g. `['A', 'B', 'A']` or `['A', 'A']`) */
  path: string[];
}

export interface SankeyDiagramStructure {
  /** 0-based index of the `sankey` / `sankey-beta` header line in `rawLines` */
  headerIdx: number;
  /** Context at the start of each raw line, indexed by 0-based raw line index */
  lineContexts: SankeyLineContext[];
  /** Parsed CSV links in source order (populated for all valid 3-column records) */
  links: SankeyLinkEntry[];
  /** First cycle detected in O(V+E) DFS (`d3-sankey` throws `Error: circular link`), if any */
  firstCycle?: SankeyCycleInfo;
  /** 1-based raw line of an unclosed `"..."` CSV quoted field reaching EOF, if any */
  unclosedQuoteLine?: number;
  /** First disallowed non-ASCII, tab, or `#\w+;` entity observed on an active CSV line, if any */
  firstDisallowedChar?: {
    line: number;
    col: number;
    kind: 'non-ascii' | 'tab' | 'entity';
    token: string;
  };
  /** First syntax failure line/col observed by the scanner, if any */
  firstError?: { line: number; col: number };
  /** 1-based raw lines whose CSV records (or valid header) parsed cleanly without error */
  validStatementLines: Set<number>;
  /** Whether the full Sankey diagram lexes and parses cleanly in live `sankey.jison` */
  valid: boolean;
}

export interface DiagnosticLocation {
  first_line?: number;
  last_line?: number;
  first_column?: number;
  last_column?: number;
}

const diagnosticLocations = new WeakMap<object, DiagnosticLocation>();

/**
 * Registers source coordinates for a semantic error without attaching a synthetic `error.hash`
 * property (preserving the D-011 downstream contract for errors that do not carry a Jison hash).
 */
export function registerDiagnosticLocation(error: object, loc: DiagnosticLocation): void {
  diagnosticLocations.set(error, loc);
}

interface JisonLocationLike {
  first_line?: unknown;
  last_line?: unknown;
  first_column?: unknown;
  last_column?: unknown;
}

interface JisonHashLike {
  line?: unknown;
  loc?: JisonLocationLike;
  text?: unknown;
  token?: unknown;
  expected?: unknown;
}

interface LangiumLexerErrorLike {
  line?: unknown;
  column?: unknown;
}

interface LangiumTokenLike {
  startLine?: unknown;
  startColumn?: unknown;
  endLine?: unknown;
  endColumn?: unknown;
}

interface LangiumParserErrorLike {
  token?: LangiumTokenLike;
  previousToken?: LangiumTokenLike;
}

interface DiagnosticMistakeMatch {
  code: string;
  line: number;
  column: number;
  hint: string;
  suggestion?: string;
}

interface FullwidthRule {
  token: string;
  ascii: string;
}

const FULLWIDTH_RULES: readonly FullwidthRule[] = [
  { token: '——>', ascii: '-->' },
  { token: '—>', ascii: '-->' },
  { token: '：', ascii: ':' },
  { token: '；', ascii: ';' },
  { token: '（', ascii: '(' },
  { token: '）', ascii: ')' },
  { token: '【', ascii: '[' },
  { token: '】', ascii: ']' },
  { token: '｛', ascii: '{' },
  { token: '｝', ascii: '}' },
  { token: '“', ascii: '"' },
  { token: '”', ascii: '"' },
  { token: '‘', ascii: "'" },
  { token: '’', ascii: "'" },
  { token: '，', ascii: ',' },
];

const SEQUENCE_FREE_TEXT_DECLARATION_RE =
  /^\s*(?:participant|actor|create|box|loop|alt|else|opt|par_over|par|and|critical|option|break|title|acctitle|accdescr)(?=[\s#;]|$)/i;
const NON_SEQUENCE_FREE_TEXT_DECLARATION_RE = /^\s*(?:title|section|acctitle|accdescr)(?=\s|$)/i;
const SEQUENCE_NON_MESSAGE_LINE_RE =
  /^\s*(?:participant|actor|create|destroy|activate|deactivate|box|loop|alt|else|opt|par_over|par|and|critical|option|break|rect|note|title|autonumber|end|links?|properties|details|acctitle|accdescr)(?=[\s#;]|$)/i;
const MAX_FULLWIDTH_ISSUES_PER_LINE = 6;
const MAX_SUGGESTION_LENGTH = 160;

interface MappedPosition {
  line: number;
  columnShift: number;
}

interface ExtractedParserPosition {
  cleanedLine: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  hasExplicitPosition: boolean;
}

const KNOWN_DIAGRAM_KEYWORDS = [
  'flowchart',
  'flowchart-v2',
  'flowchart-elk',
  'graph',
  'sequenceDiagram',
  'classDiagram',
  'classDiagram-v2',
  'stateDiagram',
  'stateDiagram-v2',
  'erDiagram',
  'gantt',
  'pie',
  'journey',
  'gitGraph',
  'mindmap',
  'timeline',
  'quadrantChart',
  'requirementDiagram',
  'sankey-beta',
  'sankey',
  'xychart-beta',
  'xychart',
  'block-beta',
  'packet-beta',
  'kanban',
  'architecture-beta',
  'radar-beta',
  'treemap-beta',
  'C4Context',
  'C4Container',
  'C4Component',
  'C4Dynamic',
  'C4Deployment',
  'zenuml',
] as const;

const isWideCharCode = (code: number): boolean =>
  (code >= 0x2e80 && code <= 0x2fdf) ||
  (code >= 0x3000 && code <= 0x9fff) ||
  (code >= 0xac00 && code <= 0xd7af) ||
  (code >= 0xf900 && code <= 0xfaff) ||
  (code >= 0xfe10 && code <= 0xfe19) ||
  (code >= 0xfe30 && code <= 0xfe6b) ||
  (code >= 0xff01 && code <= 0xff60) ||
  (code >= 0xffe0 && code <= 0xffe6) ||
  (code >= 0x20000 && code <= 0x2fffd) ||
  (code >= 0x30000 && code <= 0x3fffd);

/**
 * Returns the monospace display column width of a string using UAX #11 East Asian
 * Wide/Full-width ranges (CJK Unified/Compatibility/Supplementary Extensions, Hangul,
 * and full-width forms, excluding half-width Katakana/Hangul) as width 2; ASCII,
 * half-width, and emoji code points count as width 1.
 */
export function getVisualColumnWidth(str: string): number {
  let width = 0;
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0;
    width += isWideCharCode(code) ? 2 : 1;
  }
  return width;
}

const isXmlControlCode = (code: number): boolean =>
  (code >= 0x00 && code <= 0x08) ||
  code === 0x0b ||
  code === 0x0c ||
  (code >= 0x0e && code <= 0x1f) ||
  code === 0xfffe ||
  code === 0xffff;

/**
 * Strips XML 1.0 non-printable control characters so source excerpts remain safe for SVG text.
 */
const stripXmlControlChars = (str: string): string => {
  let out = '';
  let lastClean = 0;
  for (let i = 0; i < str.length; i++) {
    if (isXmlControlCode(str.charCodeAt(i))) {
      out += str.slice(lastClean, i);
      lastClean = i + 1;
    }
  }
  return lastClean === 0 ? str : out + str.slice(lastClean);
};

const normalizeNewlines = (text: string): string => text.replace(/\r\n?/g, '\n');

const clampPositiveInt = (value: number, max: number): number => {
  if (!Number.isFinite(value) || value < 1) {
    return 1;
  }
  const rounded = Math.floor(value);
  return max > 0 ? Math.min(rounded, max) : rounded;
};

const toPositiveIntOrUndefined = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  return undefined;
};

const computeVisualColumn = (sourceLine: string, column: number): number => {
  const safeCol = Math.max(1, Math.min(column, sourceLine.length + 1));
  return getVisualColumnWidth(sourceLine.slice(0, safeCol - 1)) + 1;
};

const buildPointer = (visualColumn: number): string =>
  ' '.repeat(Math.max(0, visualColumn - 1)) + '^';

/**
 * Formats a diagnostic into a human-readable multi-line snippet with aligned caret, hint,
 * and optional ready-to-copy corrected source line.
 */
export function formatErrorDiagnostic(diagnostic: MermaidErrorDiagnostic): string {
  const lineStr = String(diagnostic.line);
  const gutterPad = ' '.repeat(lineStr.length);
  const lines = [
    `Syntax error at line ${diagnostic.line}, column ${diagnostic.column}:`,
    `  ${lineStr} | ${diagnostic.sourceLine}`,
    `  ${gutterPad} | ${diagnostic.pointer}`,
  ];
  if (diagnostic.hint) {
    lines.push(`Hint: ${diagnostic.hint}`);
  }
  if (diagnostic.suggestion) {
    lines.push('Try:', `  ${diagnostic.suggestion}`);
  }
  return lines.join('\n');
}

const extractRawErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  if (error !== null && typeof error === 'object') {
    if ('str' in error && typeof (error as { str?: unknown }).str === 'string') {
      return (error as { str: string }).str;
    }
    if ('message' in error && typeof (error as { message?: unknown }).message === 'string') {
      return (error as { message: string }).message;
    }
  }
  try {
    return String(error);
  } catch {
    return Object.prototype.toString.call(error);
  }
};

const extractJisonHash = (error: unknown): JisonHashLike | undefined => {
  if (error !== null && typeof error === 'object' && 'hash' in error) {
    const hash = (error as { hash?: unknown }).hash;
    if (hash !== null && typeof hash === 'object') {
      return hash as JisonHashLike;
    }
  }
  return undefined;
};

const extractLangiumPosition = (error: unknown): ExtractedParserPosition | undefined => {
  if (error === null || typeof error !== 'object') {
    return undefined;
  }
  const outer = error as {
    result?: unknown;
    lexerErrors?: unknown;
    parserErrors?: unknown;
  };
  const source =
    outer.result !== null &&
    typeof outer.result === 'object' &&
    ('lexerErrors' in outer.result || 'parserErrors' in outer.result)
      ? (outer.result as { lexerErrors?: unknown; parserErrors?: unknown })
      : outer;

  let lexerPos: ExtractedParserPosition | undefined;
  if (Array.isArray(source.lexerErrors) && source.lexerErrors.length > 0) {
    const first = source.lexerErrors[0] as LangiumLexerErrorLike | undefined;
    const line = toPositiveIntOrUndefined(first?.line);
    if (line !== undefined) {
      lexerPos = {
        cleanedLine: line,
        column: toPositiveIntOrUndefined(first?.column) ?? 1,
        hasExplicitPosition: true,
      };
    }
  }

  let parserPos: ExtractedParserPosition | undefined;
  if (Array.isArray(source.parserErrors) && source.parserErrors.length > 0) {
    const first = source.parserErrors[0] as LangiumParserErrorLike | undefined;
    const token = first?.token;
    const line = toPositiveIntOrUndefined(token?.startLine);
    if (line !== undefined) {
      const startCol = toPositiveIntOrUndefined(token?.startColumn) ?? 1;
      const rawEndLine = toPositiveIntOrUndefined(token?.endLine);
      const rawEndCol = toPositiveIntOrUndefined(token?.endColumn);
      const validEnd =
        rawEndLine !== undefined &&
        rawEndLine >= line &&
        (rawEndLine > line || (rawEndCol !== undefined && rawEndCol >= startCol));
      parserPos = {
        cleanedLine: line,
        column: startCol,
        endLine: validEnd ? rawEndLine : undefined,
        endColumn: validEnd ? rawEndCol : undefined,
        hasExplicitPosition: true,
      };
    } else if (first?.previousToken) {
      const prev = first.previousToken;
      const prevEndLine = toPositiveIntOrUndefined(prev.endLine);
      const prevStartLine = toPositiveIntOrUndefined(prev.startLine);
      const prevLine = prevEndLine ?? prevStartLine;
      if (prevLine !== undefined) {
        const sameLine =
          prevEndLine === undefined || prevStartLine === undefined || prevEndLine === prevStartLine;
        const prevEndCol =
          toPositiveIntOrUndefined(prev.endColumn) ??
          (sameLine ? toPositiveIntOrUndefined(prev.startColumn) : undefined);
        parserPos = {
          cleanedLine: prevLine,
          column: prevEndCol !== undefined ? prevEndCol + 1 : 1,
          hasExplicitPosition: true,
        };
      }
    }
  }

  if (lexerPos && parserPos) {
    return parserPos.cleanedLine < lexerPos.cleanedLine ? parserPos : lexerPos;
  }
  return lexerPos ?? parserPos;
};

const isCommentRawLine = (line: string): boolean => {
  const trimmed = line.trimStart();
  return trimmed.startsWith('%%') && !trimmed.startsWith('%%{');
};

const stripInlineDirectives = (line: string): string => {
  directiveRegex.lastIndex = 0;
  return line.replace(directiveRegex, '');
};

const linesMatchPreprocessed = (rawLine: string, cleanedLine: string): boolean => {
  if (rawLine === cleanedLine) {
    return true;
  }
  const rawTrim = rawLine.trim();
  const cleanTrim = cleanedLine.trim();
  if (rawTrim === cleanTrim) {
    return true;
  }
  if (rawLine.includes('%%{')) {
    const withoutDirectives = stripInlineDirectives(rawLine).trim();
    if (withoutDirectives === cleanTrim) {
      return true;
    }
  }
  // Account for `normalizeHtmlTagQuotes` replacing double-quoted HTML attributes with single quotes
  if (
    rawTrim.includes('<') &&
    rawTrim.includes('="') &&
    normalizeHtmlTagQuotes(rawTrim) === cleanTrim
  ) {
    return true;
  }
  if (
    rawTrim.includes('"') &&
    cleanTrim.includes("'") &&
    rawTrim.replace(/"/g, "'") === cleanTrim
  ) {
    return true;
  }
  return false;
};

const computeFrontmatterLineOffset = (normalizedRaw: string, explicitOffset?: number): number => {
  if (typeof explicitOffset === 'number' && Number.isFinite(explicitOffset) && explicitOffset > 0) {
    return Math.floor(explicitOffset);
  }
  const match = matchFrontMatter(normalizedRaw);
  if (!match) {
    return 0;
  }
  return (normalizedRaw.slice(0, match.length).match(/\n/g) ?? []).length;
};

/**
 * Maps a 1-based line number in preprocessed `cleanedText` back to the exact 1-based line
 * number in `rawText`, accounting for YAML frontmatter, `%%` comment lines, `%%{...}%%`
 * directives, leading blank lines removed by `trimStart()`, and the trailing `\n` appended
 * by `Diagram.fromText`.
 */
const mapCleanedLineToRawLine = (
  cleanedLine: number,
  rawLines: readonly string[],
  cleanedText: string | undefined,
  frontmatterLineOffset: number
): MappedPosition => {
  if (rawLines.length === 0) {
    return { line: 1, columnShift: 0 };
  }
  if (!cleanedText) {
    return {
      line: clampPositiveInt(cleanedLine + frontmatterLineOffset, rawLines.length),
      columnShift: 0,
    };
  }

  const cleanedLines = normalizeNewlines(cleanedText).split('\n');
  const clampedCleanedIdx = Math.max(0, Math.min(cleanedLine - 1, cleanedLines.length - 1));

  let rawIdx = Math.max(0, Math.min(frontmatterLineOffset, rawLines.length - 1));
  let mappedRawIdx = rawIdx;
  let inMultilineDirective = false;

  for (let cIdx = 0; cIdx <= clampedCleanedIdx; cIdx++) {
    const cLine = cleanedLines[cIdx];
    const cTrim = cLine.trim();

    while (rawIdx < rawLines.length) {
      const rLine = rawLines[rawIdx];
      const rTrim = rLine.trim();

      if (inMultilineDirective) {
        if (rLine.includes('}%%')) {
          inMultilineDirective = false;
        }
        rawIdx++;
        continue;
      }

      if (rTrim === '' && cTrim !== '') {
        rawIdx++;
        continue;
      }

      if (rLine === '' && cLine.length > 0 && cTrim === '') {
        rawIdx++;
        continue;
      }

      if (isCommentRawLine(rLine) && !linesMatchPreprocessed(rLine, cLine)) {
        rawIdx++;
        continue;
      }

      if (rTrim.startsWith('%%{')) {
        if (!rLine.includes('}%%')) {
          inMultilineDirective = true;
          rawIdx++;
          continue;
        }
        const strippedDir = stripInlineDirectives(rLine);
        if (
          (strippedDir.trim() === '' && cTrim !== '') ||
          (strippedDir === '' && cLine.length > 0)
        ) {
          rawIdx++;
          continue;
        }
      }

      if (linesMatchPreprocessed(rLine, cLine)) {
        mappedRawIdx = rawIdx;
        rawIdx++;
        break;
      }

      // Bounded lookahead in case an extra blank/directive line was collapsed
      let foundAhead = -1;
      for (let look = rawIdx + 1; look < Math.min(rawLines.length, rawIdx + 6); look++) {
        if (linesMatchPreprocessed(rawLines[look], cLine)) {
          foundAhead = look;
          break;
        }
      }
      if (foundAhead !== -1) {
        mappedRawIdx = foundAhead;
        rawIdx = foundAhead + 1;
        break;
      }

      mappedRawIdx = rawIdx;
      rawIdx++;
      break;
    }
  }

  let columnShift = 0;
  if (clampedCleanedIdx === 0) {
    const rawLine = rawLines[mappedRawIdx] ?? '';
    const firstCleaned = cleanedLines[0] ?? '';
    if (rawLine.length > firstCleaned.length && rawLine.endsWith(firstCleaned)) {
      columnShift = rawLine.length - firstCleaned.length;
    }
  }

  return { line: mappedRawIdx + 1, columnShift };
};

const extractCaretColumnFromMessage = (
  message: string,
  cleanedLineText: string | undefined
): number | undefined => {
  const lines = normalizeNewlines(message).split('\n');
  for (let i = 1; i < lines.length; i++) {
    const caretIdx = lines[i].indexOf('^');
    if (caretIdx !== -1 && /^-+\^$/.test(lines[i])) {
      const snippet = lines[i - 1] ?? '';
      if (!snippet.startsWith('...')) {
        return caretIdx + 1;
      }
      if (cleanedLineText) {
        const cleanSnippet = snippet.replace(/^\.{3}/, '').replace(/\.{3}$/, '');
        const matchPos = cleanedLineText.indexOf(cleanSnippet);
        if (matchPos !== -1) {
          return Math.max(1, matchPos + (caretIdx - 3) + 1);
        }
      }
    }
  }
  return undefined;
};

const extractParserPosition = (
  error: unknown,
  message: string,
  cleanedText: string | undefined,
  advanceJisonLookaheadLine = false
): ExtractedParserPosition => {
  // 1. Jison `hash.loc` or registered semantic location (1-based lines, 0-based columns)
  const hash = extractJisonHash(error);
  const loc =
    hash?.loc ??
    (error !== null && typeof error === 'object' ? diagnosticLocations.get(error) : undefined);
  const locLine = toPositiveIntOrUndefined(loc?.first_line);
  if (locLine !== undefined) {
    const rawFirstCol =
      typeof loc?.first_column === 'number' &&
      Number.isFinite(loc.first_column) &&
      loc.first_column >= 0
        ? Math.floor(loc.first_column) + 1
        : 1;
    const endLine = toPositiveIntOrUndefined(loc?.last_line);
    const endColumn =
      typeof loc?.last_column === 'number' &&
      Number.isFinite(loc.last_column) &&
      loc.last_column >= 0
        ? Math.floor(loc.last_column) + 1
        : undefined;

    // Jison attaches the previously shifted token's location as `hash.loc`, while `hash.line`
    // (0-based lexer line) and `hash.text` (matched token text) describe the rejected lookahead
    // token. In `classDiagram`, `<namespace-body>` newlines and skipped `<class-body>` `\n`
    // leave `hash.loc.first_line` on the prior line, so advance to the offending token line.
    if (
      advanceJisonLookaheadLine &&
      hash?.loc &&
      typeof hash.line === 'number' &&
      Number.isFinite(hash.line) &&
      hash.line >= 0
    ) {
      const tokenLine = Math.floor(hash.line) + 1;
      const trimmedToken = typeof hash.text === 'string' ? hash.text.trim() : '';
      if (
        tokenLine > locLine &&
        trimmedToken.length > 0 &&
        !trimmedToken.includes('\n') &&
        !trimmedToken.includes('\r')
      ) {
        if (cleanedText !== undefined) {
          const cleanedLines = normalizeNewlines(cleanedText).split('\n');
          if (tokenLine <= cleanedLines.length) {
            const tokenLineText = cleanedLines[tokenLine - 1] ?? '';
            const tokenColIdx = tokenLineText.indexOf(trimmedToken);
            if (tokenColIdx !== -1) {
              return {
                cleanedLine: tokenLine,
                column: tokenColIdx + 1,
                endLine: tokenLine,
                endColumn: tokenColIdx + trimmedToken.length + 1,
                hasExplicitPosition: true,
              };
            }
            if (endLine === tokenLine && loc?.last_column === 0) {
              return {
                cleanedLine: tokenLine,
                column: 1,
                endLine: tokenLine,
                hasExplicitPosition: true,
              };
            }
          }
        } else if (endLine === tokenLine && loc?.last_column === 0) {
          return {
            cleanedLine: tokenLine,
            column: 1,
            endLine: tokenLine,
            hasExplicitPosition: true,
          };
        }
      }
    }

    return {
      cleanedLine: locLine,
      column: rawFirstCol,
      endLine,
      endColumn,
      hasExplicitPosition: true,
    };
  }

  // 2. Structured Langium `lexerErrors` / `parserErrors` (1-based, guard -1/NaN)
  const langiumPos = extractLangiumPosition(error);
  if (langiumPos) {
    return langiumPos;
  }

  // 3. Langium / Chevrotain message format (`Lexer/Parse error on line L, column C`, 1-based)
  const lineColMatch = /(?:lexer|parse|lexical) error on line (\d+),\s*column (\d+)/i.exec(message);
  if (lineColMatch) {
    return {
      cleanedLine: Math.max(1, Number.parseInt(lineColMatch[1], 10)),
      column: Math.max(1, Number.parseInt(lineColMatch[2], 10)),
      hasExplicitPosition: true,
    };
  }

  // 4. Jison Parse / Lexical error message line + optional caret snippet
  const lineOnlyMatch = /(?:parse|lexical|lexer) error on line (\d+)/i.exec(message);
  if (lineOnlyMatch) {
    const cleanedLine = Math.max(1, Number.parseInt(lineOnlyMatch[1], 10));
    const cleanedLines = cleanedText ? normalizeNewlines(cleanedText).split('\n') : undefined;
    const cleanedLineText = cleanedLines?.[Math.min(cleanedLine - 1, cleanedLines.length - 1)];
    const caretCol = extractCaretColumnFromMessage(message, cleanedLineText);
    return {
      cleanedLine,
      column: caretCol ?? 1,
      hasExplicitPosition: true,
    };
  }

  // 5. Fallback to `hash.line` when finite and >= 1
  if (hash && (typeof hash.line === 'number' || typeof hash.line === 'string')) {
    const parsedLine = toPositiveIntOrUndefined(Number(hash.line));
    if (parsedLine !== undefined) {
      return {
        cleanedLine: parsedLine,
        column: 1,
        hasExplicitPosition: true,
      };
    }
  }

  return {
    cleanedLine: 1,
    column: 1,
    hasExplicitPosition: false,
  };
};

const findFirstDiagramHeaderLineIndex = (rawLines: readonly string[], startIdx: number): number => {
  let inDirective = false;
  for (let i = startIdx; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (inDirective) {
      if (rawLines[i].includes('}%%')) {
        inDirective = false;
      }
      continue;
    }
    if (trimmed === '' || isCommentRawLine(rawLines[i])) {
      continue;
    }
    if (trimmed.startsWith('%%{')) {
      if (!rawLines[i].includes('}%%')) {
        inDirective = true;
        continue;
      }
      if (stripInlineDirectives(rawLines[i]).trim() === '') {
        continue;
      }
    }
    return i;
  }
  return Math.min(startIdx, Math.max(0, rawLines.length - 1));
};

const levenshteinDistance = (a: string, b: string): number => {
  const m = a.length;
  const n = b.length;
  if (m === 0) {
    return n;
  }
  if (n === 0) {
    return m;
  }
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = Array.from({ length: n + 1 }, () => 0);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
};

const findUnclosedFrontmatter = (
  normalizedRaw: string,
  rawLines: readonly string[]
): DiagnosticMistakeMatch | undefined => {
  if (matchFrontMatter(normalizedRaw)) {
    return undefined;
  }
  for (const [index, rawLine] of rawLines.entries()) {
    const trimmed = rawLine.trim();
    if (trimmed === '') {
      continue;
    }
    if (/^---(?:\s|$)/.test(trimmed)) {
      const col = rawLine.indexOf('---') + 1;
      const line = index + 1;
      return {
        code: 'FRONTMATTER_UNCLOSED',
        line,
        column: col,
        hint: `YAML frontmatter opened on line ${line} is missing a closing '---' line.`,
        suggestion: '---',
      };
    }
    break;
  }
  return undefined;
};

const normalizeGitGraphHeaderRest = (headerRest: string | undefined): string | undefined => {
  if (headerRest === undefined) {
    return undefined;
  }
  const trimmed = headerRest.trim();
  if (trimmed.length === 0 || (trimmed.startsWith('%%') && !trimmed.startsWith('%%{'))) {
    return headerRest;
  }
  if (/^[:：](?:\s*%%.*)?$/.test(trimmed)) {
    return ':';
  }
  const dirMatch = /^(?:[:：]\s*)?(lr|tb|bt|td|rl)(?:\s*[:：])?(\s*%%.*)?$/i.exec(trimmed);
  if (dirMatch) {
    const dir = dirMatch[1].toUpperCase();
    if (dir === 'RL') {
      return undefined;
    }
    const normalizedDir = dir === 'TD' ? 'TB' : dir;
    const trailingComment = dirMatch[2] ?? '';
    return ` ${normalizedDir}:${trailingComment}`;
  }
  return undefined;
};

const normalizeMindmapHeaderRest = (headerRest: string | undefined): string | undefined => {
  if (headerRest === undefined) {
    return undefined;
  }
  const trimmed = headerRest.trim();
  if (trimmed.length === 0) {
    // Strip trailing whitespace: `mindmap   \n  root` fails Rule 6 (`[\s]+[\n]` -> SPACELINE).
    return '';
  }
  if (trimmed.startsWith('%%') && !trimmed.startsWith('%%{')) {
    return ` ${trimmed}`;
  }
  const suffixMatch =
    /^(?:[:：]\s*)?(?:lr|tb|bt|td|rl|-?beta|-?v\d+)(?:\s*[:：])?(\s*%%(?!{).*)?$/i.exec(trimmed) ??
    /^[:：](\s*%%(?!{).*)?$/.exec(trimmed);
  if (suffixMatch) {
    const comment = suffixMatch[1]?.trim();
    return comment ? ` ${comment}` : '';
  }
  return undefined;
};

const normalizePieHeaderRest = (headerRest: string | undefined): string | undefined => {
  if (headerRest === undefined) {
    return undefined;
  }
  const trimmed = headerRest.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.startsWith('%%') && !trimmed.startsWith('%%{')) {
    return ` ${trimmed}`;
  }
  // `showData` (any case / `show_data` / `show-data` / `show data`) + optional `title ...` or `%%` comment
  const showDataMatch =
    /^show[\t _-]?data(?:([\t ]+title(?:[\t ][^\n\r]*|))|([\t ]*%%(?!{).*)|)$/i.exec(trimmed);
  if (showDataMatch) {
    const titleRest = showDataMatch[1]?.trimEnd() ?? '';
    const comment = showDataMatch[2]?.trim();
    if (titleRest) {
      const cleanTitle = titleRest.trimStart();
      return ` showData title${cleanTitle.slice(5)}`;
    }
    return comment ? ` showData ${comment}` : ' showData';
  }
  // Valid `title ...` (requires space after `title`, never glued `title:`)
  if (/^title(?:[\t ][^\n\r]*|)$/i.test(trimmed) && !/^title[:：]/i.test(trimmed)) {
    const body = trimmed.slice(5);
    return ` title${body.trimEnd()}`;
  }
  // Common bad suffixes (`:`, `;`, `chart`, `diagram`, direction) + optional `%%` comment
  const suffixMatch =
    /^(?:[:;：；]\s*)?(?:chart|diagram|lr|tb|bt|td|rl|-?v\d+)(?:\s*[:;：；])?(\s*%%(?!{).*)?$/i.exec(
      trimmed
    ) ?? /^[:;：；](\s*%%(?!{).*)?$/.exec(trimmed);
  if (suffixMatch) {
    const comment = suffixMatch[1]?.trim();
    return comment ? ` ${comment}` : '';
  }
  return undefined;
};

const normalizeTimelineHeaderRest = (headerRest: string | undefined): string | undefined => {
  if (headerRest === undefined) {
    return undefined;
  }
  const trimmed = headerRest.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.startsWith('%%') && !trimmed.startsWith('%%{')) {
    return ` ${trimmed}`;
  }
  // Valid direction (`LR` / `TD`) + optional `%%` comment
  const dirMatch = /^(lr|td)(?:[\t ]*(%%(?!{).*)|)$/i.exec(trimmed);
  if (dirMatch) {
    const dir = dirMatch[1].toUpperCase();
    const comment = dirMatch[2]?.trim();
    return comment ? ` ${dir} ${comment}` : ` ${dir}`;
  }
  // Common bad suffixes (`:`, `;`, `chart`, `diagram`, `tb`/`rl`/`bt`) + optional `%%` comment
  const suffixMatch =
    /^(?:[:;：；][\t ]*)?(?:chart|diagram|tb|bt|rl|-?v\d+)(?:[\t ]*[:;：；])?([\t ]*%%(?!{).*)?$/i.exec(
      trimmed
    ) ?? /^[:;：；]([\t ]*%%(?!{).*)?$/.exec(trimmed);
  if (suffixMatch) {
    const comment = suffixMatch[1]?.trim();
    return comment ? ` ${comment}` : '';
  }
  return undefined;
};

const normalizeJourneyHeaderRest = (headerRest: string | undefined): string | undefined => {
  if (headerRest === undefined) {
    return undefined;
  }
  const trimmed = headerRest.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if ((trimmed.startsWith('%%') && !trimmed.startsWith('%%{')) || trimmed.startsWith('#')) {
    return ` ${trimmed}`;
  }
  // Common bad suffixes (`:`, `;`, `chart`, `diagram`, direction) + optional `%%` or `#` comment
  const suffixMatch =
    /^(?:[:;：；][\t ]*)?(?:chart|diagram|lr|tb|bt|td|rl|-?v\d+)(?:[\t ]*[:;：；])?([\t ]*(?:%%(?!{)|#).*)?$/i.exec(
      trimmed
    ) ?? /^[:;：；]([\t ]*(?:%%(?!{)|#).*)?$/.exec(trimmed);
  if (suffixMatch) {
    const comment = suffixMatch[1]?.trim();
    return comment ? ` ${comment}` : '';
  }
  return undefined;
};

const normalizeXyChartHeaderRest = (headerRest: string | undefined): string | undefined => {
  if (headerRest === undefined) {
    return undefined;
  }
  const trimmed = headerRest.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.startsWith('%%') && !trimmed.startsWith('%%{')) {
    return ` ${trimmed}`;
  }
  const orientMatch =
    /^(?:[:;：；][\t ]*)?(vertical|horizontal)(?:[\t ]*[:;：；])?([\t ]*%%(?!{).*)?$/i.exec(
      trimmed
    );
  if (orientMatch) {
    const orient = orientMatch[1].toLowerCase();
    const comment = orientMatch[2]?.trim();
    return comment ? ` ${orient} ${comment}` : ` ${orient}`;
  }
  const suffixMatch =
    /^(?:[:;：；][\t ]*)?(?:lr|tb|bt|td|rl|chart|diagram|-?v\d+)(?:[\t ]*[:;：；])?([\t ]*%%(?!{).*)?$/i.exec(
      trimmed
    ) ?? /^[:;：；]([\t ]*%%(?!{).*)?$/.exec(trimmed);
  if (suffixMatch) {
    const comment = suffixMatch[1]?.trim();
    return comment ? ` ${comment}` : '';
  }
  return undefined;
};

const normalizeQuadrantHeaderRest = (headerRest: string | undefined): string | undefined => {
  if (headerRest === undefined) {
    return undefined;
  }
  const trimmed = headerRest.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.startsWith('%%') && !trimmed.startsWith('%%{')) {
    return ` ${trimmed}`;
  }
  const suffixMatch =
    /^(?:[:;：；][\t ]*)?(?:lr|tb|bt|td|rl|-?beta|-?v\d+|diagram)(?:[\t ]*[:;：；])?([\t ]*%%(?!{).*)?$/i.exec(
      trimmed
    ) ?? /^[:;：；]([\t ]*%%(?!{).*)?$/.exec(trimmed);
  if (suffixMatch) {
    const comment = suffixMatch[1]?.trim();
    return comment ? ` ${comment}` : '';
  }
  return undefined;
};

const normalizeSankeyHeaderRest = (headerRest: string | undefined): string | undefined => {
  if (headerRest === undefined) {
    return undefined;
  }
  const trimmed = headerRest.trim();
  if (trimmed.length === 0) {
    return '';
  }
  // `sankey.jison` rejects inline `%%` comments and any trailing characters on the header line
  if (trimmed.startsWith('%%') && !trimmed.startsWith('%%{')) {
    return '';
  }
  const suffixMatch =
    /^(?:[:;：；][\t ]*)?(?:lr|tb|bt|td|rl|-?v\d+|diagram|chart)(?:[\t ]*[:;：；])?(?:[\t ]*%%(?!{).*)?$/i.exec(
      trimmed
    ) ?? /^[:;：；](?:[\t ]*%%(?!{).*)?$/.exec(trimmed);
  if (suffixMatch) {
    return '';
  }
  return undefined;
};

const detectUnknownDiagramHeader = (
  error: unknown,
  message: string,
  rawLines: readonly string[],
  headerIdx: number,
  diagramType: string | undefined
): DiagnosticMistakeMatch | undefined => {
  const headerLine = rawLines[headerIdx] ?? '';
  const headerLineNumber = headerIdx + 1;

  // Missing space between `graph`/`flowchart` and direction (e.g. `graphTD`, `flowchartLR`)
  const missingSpaceMatch = /^(\s*)(graph|flowchart)(td|tb|bt|rl|lr)(?=\s|;|$)/i.exec(headerLine);
  if (missingSpaceMatch) {
    const keyword = missingSpaceMatch[2];
    const dir = missingSpaceMatch[3];
    const fixedHeader =
      headerLine.length <= MAX_SUGGESTION_LENGTH
        ? `${keyword} ${dir}${headerLine.slice(missingSpaceMatch[0].length)}`
        : undefined;
    return {
      code: 'HEADER_MISSING_SPACE',
      line: headerLineNumber,
      column: missingSpaceMatch[1].length + keyword.length + 1,
      hint: `Missing space between diagram keyword and direction. Did you mean '${keyword} ${dir}'?`,
      suggestion: fixedHeader,
    };
  }

  const isUnknownDiagram =
    (error instanceof Error && error.name === 'UnknownDiagramError') ||
    /no diagram type detected/i.test(message) ||
    (diagramType === undefined && /diagram .* not found/i.test(message));

  if (!isUnknownDiagram) {
    return undefined;
  }

  const tokenMatch = /^(\s*)([^\s:;{]+)/.exec(headerLine);
  if (!tokenMatch) {
    return {
      code: 'UNKNOWN_DIAGRAM',
      line: headerLineNumber,
      column: 1,
      hint: "Unrecognized diagram header. Start with a valid Mermaid diagram keyword such as 'flowchart TD', 'sequenceDiagram', 'classDiagram', 'stateDiagram-v2', 'erDiagram', or 'gantt'.",
    };
  }

  const token = tokenMatch[2];
  const displayToken = token.length > 40 ? `${token.slice(0, 37)}...` : token;
  const column = tokenMatch[1].length + 1;
  const lowerToken = token.toLowerCase();
  const headerRest =
    headerLine.length <= MAX_SUGGESTION_LENGTH ? headerLine.slice(tokenMatch[0].length) : undefined;

  for (const canonical of KNOWN_DIAGRAM_KEYWORDS) {
    if (canonical.toLowerCase() === lowerToken && canonical !== token) {
      const normalizedRest =
        canonical === 'gitGraph'
          ? normalizeGitGraphHeaderRest(headerRest)
          : canonical === 'mindmap'
            ? normalizeMindmapHeaderRest(headerRest)
            : canonical === 'pie'
              ? normalizePieHeaderRest(headerRest)
              : canonical === 'timeline'
                ? normalizeTimelineHeaderRest(headerRest)
                : canonical === 'journey'
                  ? normalizeJourneyHeaderRest(headerRest)
                  : canonical === 'xychart' || canonical === 'xychart-beta'
                    ? normalizeXyChartHeaderRest(headerRest)
                    : canonical === 'quadrantChart'
                      ? normalizeQuadrantHeaderRest(headerRest)
                      : canonical === 'sankey' || canonical === 'sankey-beta'
                        ? normalizeSankeyHeaderRest(headerRest)
                        : headerRest;
      return {
        code: 'HEADER_CASE_MISMATCH',
        line: headerLineNumber,
        column,
        hint: `Diagram headers are case-sensitive. Did you mean '${canonical}'?`,
        suggestion: normalizedRest !== undefined ? `${canonical}${normalizedRest}` : undefined,
      };
    }
  }

  if (lowerToken.length >= 3) {
    let bestKeyword: string | undefined;
    let bestDist = 3;
    for (const canonical of KNOWN_DIAGRAM_KEYWORDS) {
      if (Math.abs(lowerToken.length - canonical.length) > 2) {
        continue;
      }
      const dist = levenshteinDistance(lowerToken, canonical.toLowerCase());
      if (dist < bestDist) {
        bestDist = dist;
        bestKeyword = canonical;
      }
    }
    if (bestKeyword && bestDist <= 2) {
      const normalizedRest =
        bestKeyword === 'gitGraph'
          ? normalizeGitGraphHeaderRest(headerRest)
          : bestKeyword === 'mindmap'
            ? normalizeMindmapHeaderRest(headerRest)
            : bestKeyword === 'pie'
              ? normalizePieHeaderRest(headerRest)
              : bestKeyword === 'timeline'
                ? normalizeTimelineHeaderRest(headerRest)
                : bestKeyword === 'journey'
                  ? normalizeJourneyHeaderRest(headerRest)
                  : bestKeyword === 'xychart' || bestKeyword === 'xychart-beta'
                    ? normalizeXyChartHeaderRest(headerRest)
                    : bestKeyword === 'quadrantChart'
                      ? normalizeQuadrantHeaderRest(headerRest)
                      : bestKeyword === 'sankey' || bestKeyword === 'sankey-beta'
                        ? normalizeSankeyHeaderRest(headerRest)
                        : headerRest;
      return {
        code: 'UNKNOWN_DIAGRAM_TYPO',
        line: headerLineNumber,
        column,
        hint: `Unknown diagram type '${displayToken}'. Did you mean '${bestKeyword}'?`,
        suggestion: normalizedRest !== undefined ? `${bestKeyword}${normalizedRest}` : undefined,
      };
    }
  }

  if (/^user[_-]?journey$/i.test(lowerToken)) {
    const normalizedRest = normalizeJourneyHeaderRest(headerRest);
    return {
      code: 'JOURNEY_HEADER_SYNTAX',
      line: headerLineNumber,
      column,
      hint: `Invalid User Journey header '${displayToken}'. Use 'journey' on its own line.`,
      suggestion: normalizedRest !== undefined ? `journey${normalizedRest}` : undefined,
    };
  }

  if (/^sankey[_-]?(?:diagram|chart|beta)$/i.test(lowerToken) && lowerToken !== 'sankey-beta') {
    const normalizedRest = normalizeSankeyHeaderRest(headerRest);
    return {
      code: 'SANKEY_HEADER_SYNTAX',
      line: headerLineNumber,
      column,
      hint: `Invalid Sankey header '${displayToken}'. Use 'sankey-beta' (or 'sankey') on its own line.`,
      suggestion: normalizedRest !== undefined ? `sankey-beta${normalizedRest}` : undefined,
    };
  }

  return {
    code: 'UNKNOWN_DIAGRAM',
    line: headerLineNumber,
    column,
    hint: `Unknown diagram type '${displayToken}'. Start with a valid Mermaid diagram keyword such as 'flowchart TD', 'sequenceDiagram', 'classDiagram', 'stateDiagram-v2', 'erDiagram', or 'gantt'.`,
  };
};

const isFlowchartDiagram = (diagramType: string | undefined, headerLine: string): boolean => {
  const dt = (diagramType ?? '').toLowerCase();
  if (dt.startsWith('flowchart') || dt === 'graph') {
    return true;
  }
  const trimmed = headerLine.trimStart();
  return (
    /^(?:flowchart|graph)\b/i.test(trimmed) ||
    /^(?:flowchart|graph)(?:td|tb|bt|rl|lr)\b/i.test(trimmed)
  );
};

const isSequenceDiagram = (diagramType: string | undefined, headerLine: string): boolean => {
  const dt = (diagramType ?? '').toLowerCase();
  if (dt.startsWith('sequence')) {
    return true;
  }
  return /^sequencediagram\b/i.test(headerLine.trimStart());
};

/**
 * Returns `true` when `diagramType` (or an optional `headerLine` fallback) identifies a
 * Mermaid Class diagram (`class`, `classDiagram`, or `classDiagram-v2`).
 */
export function isClassDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'class' || dt === 'classdiagram' || dt === 'classdiagram-v2') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    return /^classdiagram(?:-v2)?(?:td|tb|bt|rl|lr)?(?=[\s;]|$)/i.test(headerLine.trimStart());
  }
  return false;
}

const stripInlineDirectivesLinear = (line: string): string => {
  const parts: string[] = [];
  let pos = 0;
  while (pos < line.length) {
    const start = line.indexOf('%%{', pos);
    if (start === -1) {
      parts.push(line.slice(pos));
      break;
    }
    if (start > pos) {
      parts.push(line.slice(pos, start));
    }
    const end = line.indexOf('}%%', start + 3);
    if (end === -1) {
      break;
    }
    pos = end + 3;
  }
  return parts.join('');
};

/**
 * Returns `true` when `diagramType` (or an optional `headerLine` fallback) identifies a
 * Mermaid ER diagram (`er` or `erDiagram`). Guards strictly against `diagramType === 'error'`.
 */
export function isErDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'er' || dt === 'erdiagram') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^erdiagram(?=[\s;]|$)/i.test(cleaned);
  }
  return false;
}

/**
 * Returns `true` when `diagramType` (or an optional `headerLine` fallback) identifies a
 * Mermaid State diagram (`state`, `stateDiagram`, or `stateDiagram-v2`). Guards strictly
 * against `diagramType === 'error'` and unrelated prefixes such as `statement`.
 */
export function isStateDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'state' || dt === 'statediagram' || dt === 'statediagram-v2') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^statediagram(?:-v2)?(?:td|tb|bt|rl|lr)?(?=[\s;]|%%|$)/i.test(cleaned);
  }
  return false;
}

/**
 * Returns `true` when `diagramType` (or an optional `headerLine` fallback) identifies a
 * Mermaid Gantt diagram (`gantt`). Guards strictly against `diagramType === 'error'` and
 * unrelated prefixes.
 */
export function isGanttDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'gantt') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^gantt(?:$|[\s:;：-]|diagram\b|chart\b|td\b|lr\b|_v2\b)/i.test(cleaned);
  }
  return false;
}

/**
 * Returns `true` when `diagramType` (or an optional `headerLine` fallback) identifies a
 * Mermaid GitGraph diagram (`gitGraph`). Guards strictly against `diagramType === 'error'` and
 * unrelated diagram types.
 */
export function isGitGraphDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'gitgraph') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^gitgraph(?:$|[\s:;：；-]|(?:lr|tb|bt|rl|td)\b|diagram\b|chart\b)/i.test(cleaned);
  }
  return false;
}

/**
 * Returns `true` when `diagramType` (or an optional `headerLine` fallback) identifies a
 * Mermaid Mindmap diagram (`mindmap`). Guards strictly against `diagramType === 'error'` and
 * unrelated diagram types.
 */
export function isMindmapDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'mindmap') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^mindmap(?:$|[\s:;：；-]|s\b|diagram\b|chart\b|_v\d+\b|beta\b|(?:td|tb|bt|rl|lr)\b)/i.test(
      cleaned
    );
  }
  return false;
}

/**
 * Returns `true` when `diagramType` (or an optional `headerLine` fallback) identifies a
 * Mermaid Pie diagram (`pie`). Guards strictly against `diagramType === 'error'` and
 * unrelated identifiers such as `piece`.
 */
export function isPieDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'pie') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^pie(?:$|[\s:;：；-]|(?=%%)|chart\b|diagram\b|showdata\b)/i.test(cleaned);
  }
  return false;
}

/**
 * Checks whether the current diagram (by explicit `diagramType` or header line) is a
 * Mermaid Timeline diagram (`timeline`). Guards strictly against `diagramType === 'error'`
 * and unrelated identifiers such as `timelines` or `timelineX`.
 */
export function isTimelineDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'timeline') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^timeline(?:$|[\s#:;：；-]|(?=%%)|chart\b|diagram\b)/i.test(cleaned);
  }
  return false;
}

/**
 * Checks whether the current diagram (by explicit `diagramType` or header line) is a
 * Mermaid User Journey diagram (`journey`). Guards strictly against `diagramType === 'error'`
 * and unrelated identifiers such as `journeys`.
 */
export function isJourneyDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'journey') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^(?:journey(?:$|[\s#:;：；-]|(?=%%)|chart\b|diagram\b)|user[_-]?journey\b)/i.test(
      cleaned
    );
  }
  return false;
}

/**
 * Checks whether the current diagram (by explicit `diagramType` or header line) is a
 * Mermaid XY Chart diagram (`xychart` or `xychart-beta`). Guards strictly against
 * `diagramType === 'error'` and unrelated identifiers.
 */
export function isXyChartDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'xychart' || dt === 'xychart-beta') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^(?:xychart(?:-beta)?(?:$|[\s:;：；-]|(?=%%)|chart\b|diagram\b)|xy[_-]?chart(?:-beta)?\b)/i.test(
      cleaned
    );
  }
  return false;
}

/**
 * Checks whether the current diagram (by explicit `diagramType` or header line) is a
 * Mermaid Quadrant Chart diagram (`quadrantChart`). Guards strictly against
 * `diagramType === 'error'` and unrelated identifiers.
 */
export function isQuadrantDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'quadrantchart' || dt === 'quadrant-chart' || dt === 'quadrant') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^quadrant[_-]?chart(?:$|[\s:;：；-]|(?=%%)|diagram\b)/i.test(cleaned);
  }
  return false;
}

/**
 * Checks whether the current diagram (by explicit `diagramType` or header line) is a
 * Mermaid Sankey diagram (`sankey` or `sankey-beta`). Guards strictly against
 * `diagramType === 'error'` and unrelated identifiers.
 */
export function isSankeyDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'sankey' || dt === 'sankey-beta') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    const cleaned = headerLine.includes('%%{')
      ? stripInlineDirectivesLinear(headerLine).trimStart()
      : headerLine.trimStart();
    return /^sankey(?:$|[\s,:;：；-]|(?=%%)|[_-]?(?:beta|diagram|chart)\b)/i.test(cleaned);
  }
  return false;
}

const isColonDelimitedDiagram = (diagramType: string | undefined, headerLine: string): boolean => {
  if (isErDiagram(diagramType, headerLine) || isStateDiagram(diagramType, headerLine)) {
    return true;
  }
  const dt = (diagramType ?? '').toLowerCase();
  if (dt.startsWith('sequence')) {
    return true;
  }
  const trimmed = headerLine.trimStart();
  return /^sequencediagram\b/i.test(trimmed);
};

const hasFreeTextDeclarations = (diagramType: string | undefined, headerLine: string): boolean => {
  const dt = (diagramType ?? '').toLowerCase();
  if (dt.startsWith('sequence')) {
    return true;
  }
  const trimmed = headerLine.trimStart();
  return /^sequencediagram\b/i.test(trimmed);
};

const isSequenceCommentRawLine = (line: string): boolean =>
  isCommentRawLine(line) || line.trimStart().startsWith('#');

const isClassKeywordDelimiter = (ch: string | undefined): boolean =>
  ch === undefined || ch === ' ' || ch === '\t' || ch === '`' || ch === '{';

const isIdentifierCharCode = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f ||
  code === 0x2d ||
  code >= 0x80;

interface FullwidthScanOptions {
  isFlowchart: boolean;
  isSequence: boolean;
  isClass: boolean;
  stopAtAsciiColon: boolean;
  skipFreeTextDecl: boolean;
  classLineContexts?: readonly ClassDiagramLineContext[];
  isEr?: boolean;
  erLineContexts?: readonly ErDiagramLineContext[];
  isState?: boolean;
  stateStructure?: StateDiagramStructure;
  isGantt?: boolean;
  ganttStructure?: GanttDiagramStructure;
  isGitGraph?: boolean;
  gitGraphStructure?: GitGraphDiagramStructure;
  gitGraphHeaderLine?: number;
  isMindmap?: boolean;
  mindmapStructure?: MindmapDiagramStructure;
  mindmapRawLines?: readonly string[];
  isPie?: boolean;
  pieStructure?: PieDiagramStructure;
  pieRawLines?: readonly string[];
  isTimeline?: boolean;
  timelineStructure?: TimelineDiagramStructure;
  timelineRawLines?: readonly string[];
  isJourney?: boolean;
  journeyStructure?: JourneyDiagramStructure;
  journeyRawLines?: readonly string[];
  isXyChart?: boolean;
  xyChartStructure?: XyChartDiagramStructure;
  xyChartRawLines?: readonly string[];
  isQuadrant?: boolean;
  quadrantStructure?: QuadrantDiagramStructure;
  quadrantRawLines?: readonly string[];
  isSankey?: boolean;
  sankeyStructure?: SankeyDiagramStructure;
  sankeyRawLines?: readonly string[];
}

const ER_FULLWIDTH_SKIP_LINE_RE =
  /^\s*(?:acctitle\s*:|accdescr\s*[:{]|direction\s+(?:tb|bt|rl|lr)\b)/i;
const ER_STYLE_LINE_RE = /^\s*(?:style|classdef)\s+/i;
const ER_CLASS_STATEMENT_LINE_RE = /^\s*class\s+/i;
const ER_SUBGRAPH_LINE_RE = /^\s*subgraph(?:\s|$)/i;
const ER_ATTRIBUTE_KEY_RE = /^(?:pk|fk|uk)$/i;

const hasErFullwidthArrowOutsideQuotes = (
  line: string,
  inlineSpan?: InlineEntityBlockSpan
): boolean => {
  if (!line.includes('—>')) {
    return false;
  }
  let inDoubleQuote = false;
  for (let i = 0; i < line.length; i++) {
    if (inlineSpan !== undefined && i > inlineSpan.openIdx && i < inlineSpan.closeIdx) {
      continue;
    }
    const ch = line[i];
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }
    if (inDoubleQuote) {
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      if (line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd !== -1) {
          i = directiveEnd + 2;
          continue;
        }
      }
      break;
    }
    if (ch === ':') {
      if (line[i + 1] === ':' && line[i + 2] === ':') {
        i += 2;
        continue;
      }
      break;
    }
    if (ch === '：') {
      break;
    }
    if (line.startsWith('—>', i)) {
      return true;
    }
  }
  return false;
};

const lineHasErRelationshipOperator = (line: string): boolean => {
  let inAsciiQuote = false;
  let inFullwidthQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inAsciiQuote) {
      if (ch === '"') {
        inAsciiQuote = false;
      }
      continue;
    }
    if (inFullwidthQuote) {
      if (ch === '”') {
        inFullwidthQuote = false;
      }
      continue;
    }
    if (ch === '"') {
      inAsciiQuote = true;
      continue;
    }
    if (ch === '“') {
      inFullwidthQuote = true;
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      if (line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd !== -1) {
          i = directiveEnd + 2;
          continue;
        }
      }
      break;
    }
    if (ch === ':') {
      if (line[i + 1] === ':' && line[i + 2] === ':') {
        i += 2;
        continue;
      }
      break;
    }
    const next = line[i + 1];
    if (
      (ch === '|' && (next === '|' || next === '{' || next === 'o' || next === 'O')) ||
      (ch === '}' && (next === '|' || next === 'o' || next === 'O')) ||
      ((ch === 'o' || ch === 'O') && (next === '|' || next === '{')) ||
      (ch === '-' && next === '>') ||
      (ch === '<' && (next === '-' || next === '.' || next === '|')) ||
      (ch === '=' && next === '>') ||
      (ch === '—' && next === '>')
    ) {
      return true;
    }
    if ((ch === '-' || ch === '.') && (next === '-' || next === '.')) {
      const prev = i > 0 ? line[i - 1] : undefined;
      const after = line[i + 2];
      const prevIsRelationPrefix =
        isErHorizontalSpace(prev) ||
        prev === '1' ||
        prev === 'u' ||
        prev === 'U' ||
        prev === '+' ||
        prev === ')' ||
        prev === '|' ||
        prev === '}';
      const afterIsRelationSuffix =
        isErHorizontalSpace(after) ||
        after === '1' ||
        after === '0' ||
        after === '|' ||
        after === '{' ||
        after === '>' ||
        after === 'o' ||
        after === 'O';
      if (prevIsRelationPrefix || afterIsRelationSuffix) {
        return true;
      }
    }
    if (
      i > 0 &&
      isErHorizontalSpace(line[i - 1]) &&
      ((matchesLowercaseWordAt(line, i, 'to') && isErHorizontalSpace(line[i + 2])) ||
        (matchesLowercaseWordAt(line, i, 'optionally') && isErHorizontalSpace(line[i + 10])))
    ) {
      return true;
    }
  }
  return false;
};

const collectErAllowedFullwidthBrackets = (line: string): Set<number> | undefined => {
  if (lineHasErRelationshipOperator(line)) {
    return undefined;
  }
  const allowed = new Set<number>();
  let inDoubleQuote = false;
  let seenEntityChar = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (ch === '"') {
      seenEntityChar = true;
      inDoubleQuote = true;
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      if (line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd !== -1) {
          i = directiveEnd + 2;
          continue;
        }
      }
      break;
    }
    if (ch === '{') {
      break;
    }
    if (ch === ':') {
      if (line[i + 1] === ':' && line[i + 2] === ':') {
        i += 2;
        continue;
      }
      break;
    }
    if ((ch === '【' || ch === '[') && seenEntityChar) {
      let scan = i + 1;
      let closeIdx = -1;
      let inInnerQuote = false;
      while (scan < line.length) {
        const c = line[scan];
        if (inInnerQuote) {
          if (c === '"') {
            inInnerQuote = false;
          }
          scan++;
          continue;
        }
        if (c === '"') {
          inInnerQuote = true;
          scan++;
          continue;
        }
        if (c === '】' || c === ']') {
          closeIdx = scan;
          break;
        }
        if (c === '{' || (c === '%' && line[scan + 1] === '%')) {
          break;
        }
        scan++;
      }
      if (closeIdx === -1) {
        break;
      }
      const inner = line.slice(i + 1, closeIdx).trim();
      const startsQuote = inner.startsWith('"') || inner.startsWith('“');
      const endsQuote = inner.endsWith('"') || inner.endsWith('”');
      if (inner.length >= 2 && startsQuote && endsQuote) {
        if (ch === '【') {
          allowed.add(i);
        }
        if (line[closeIdx] === '】') {
          allowed.add(closeIdx);
        }
      }
      i = closeIdx;
      continue;
    }
    if (!isErHorizontalSpace(ch)) {
      seenEntityChar = true;
    }
  }
  return allowed.size > 0 ? allowed : undefined;
};

interface ErBlockCommaToken {
  kind: 'word' | 'key' | 'fullwidthComma' | 'comma' | 'comment' | 'other';
  start: number;
}

const collectErAllowedBlockCommas = (
  line: string,
  blockStart: number,
  blockEnd: number
): Set<number> | undefined => {
  const tokens: ErBlockCommaToken[] = [];
  const lastBacktick = line.lastIndexOf('`', Math.max(0, blockEnd - 1));
  const lastTilde = line.lastIndexOf('~', Math.max(0, blockEnd - 1));
  let pos = blockStart;

  while (pos < blockEnd) {
    while (pos < blockEnd && isErHorizontalSpace(line[pos])) {
      pos++;
    }
    if (pos >= blockEnd) {
      break;
    }
    const ch = line[pos];
    if (ch === '}') {
      break;
    }
    if (ch === '%' && line[pos + 1] === '%') {
      if (line[pos + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', pos + 3);
        if (directiveEnd !== -1 && directiveEnd + 3 <= blockEnd) {
          pos = directiveEnd + 3;
          continue;
        }
      }
      break;
    }
    if (ch === '"') {
      const close = line.indexOf('"', pos + 1);
      tokens.push({ kind: 'comment', start: pos });
      pos = close !== -1 && close < blockEnd ? close + 1 : blockEnd;
      continue;
    }
    if (ch === '，') {
      tokens.push({ kind: 'fullwidthComma', start: pos });
      pos++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', start: pos });
      pos++;
      continue;
    }
    if (ch === ';' || ch === '?') {
      tokens.push({ kind: 'other', start: pos });
      pos++;
      continue;
    }

    const start = pos;
    let parenDepth = 0;
    let inBacktick = false;
    let inTilde = false;
    while (pos < blockEnd) {
      const c = line[pos];
      if (inBacktick) {
        if (c === '`') {
          inBacktick = false;
        }
        pos++;
        continue;
      }
      if (inTilde) {
        if (c === '~') {
          inTilde = false;
        }
        pos++;
        continue;
      }
      if (c === '`' && lastBacktick > pos) {
        inBacktick = true;
        pos++;
        continue;
      }
      if (c === '~' && lastTilde > pos) {
        inTilde = true;
        pos++;
        continue;
      }
      if (c === '(') {
        parenDepth++;
        pos++;
        continue;
      }
      if (c === ')' && parenDepth > 0) {
        parenDepth--;
        pos++;
        continue;
      }
      if (
        parenDepth === 0 &&
        (isErHorizontalSpace(c) ||
          c === ',' ||
          c === '，' ||
          c === ';' ||
          c === '"' ||
          c === '}' ||
          (c === '?' && pos > start))
      ) {
        break;
      }
      pos++;
    }
    const text = line.slice(start, pos);
    tokens.push({
      kind: ER_ATTRIBUTE_KEY_RE.test(text) ? 'key' : 'word',
      start,
    });
  }

  const allowed = new Set<number>();
  let attrWords = 0;
  let inKeys = false;
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k];
    if (token.kind === 'word') {
      if (inKeys) {
        attrWords = 1;
        inKeys = false;
      } else {
        attrWords++;
      }
    } else if (token.kind === 'comment') {
      attrWords = 0;
      inKeys = false;
    } else if (token.kind === 'key') {
      if (attrWords >= 2) {
        inKeys = true;
      }
    } else if (
      token.kind === 'fullwidthComma' &&
      inKeys &&
      tokens[k - 1]?.kind === 'key' &&
      tokens[k + 1]?.kind === 'key'
    ) {
      allowed.add(token.start);
    }
  }

  return allowed.size > 0 ? allowed : undefined;
};

const STATE_FULLWIDTH_SKIP_LINE_RE =
  /^\s*(?:acctitle\s*:|accdescr\s*[:{]|classdef\s+|style\s+|class\s+|direction\s+(?:tb|bt|rl|lr)\b|hide\s+empty\s+description\b|scale\s+)/i;
const STATE_FULLWIDTH_QUOTED_ALIAS_RE = /^\s*(?:state|note)\s+["“][^\n"”]*["”]\s+as\s+\S/i;
const STATE_FULLWIDTH_CLICK_HREF_RE = /^\s*click\s+\S+\s+href\s+["“][^\n"”]*["”]/i;
const STATE_FULLWIDTH_CLICK_PAIR_RE = /^\s*click\s+\S+(?:\s+["“][^\n"”]*["”]){2}/i;

const isStateFullwidthHashBoundary = (line: string, idx: number): boolean => {
  if (idx === 0) {
    return true;
  }
  const prev = line.charAt(idx - 1);
  return (
    prev === ' ' || prev === '\t' || prev === '\r' || prev === '{' || prev === '}' || prev === ';'
  );
};

const isStateFullwidthClosingBraceBoundary = (line: string, idx: number): boolean => {
  if (idx === 0) {
    return true;
  }
  const prev = line.charAt(idx - 1);
  if (prev === ' ' || prev === '\t' || prev === '\r' || prev === '{' || prev === '}') {
    return true;
  }
  if (idx >= 3 && line.slice(idx - 3, idx) === '[*]') {
    return true;
  }
  if (
    idx >= 8 &&
    line.slice(idx - 8, idx).toLowerCase() === 'end note' &&
    (idx === 8 || isStateFullwidthHashBoundary(line, idx - 8))
  ) {
    return true;
  }
  return false;
};

/**
 * Scans a single raw line for full-width punctuation outside ASCII quoted strings.
 * Skips free-text declarations (`participant`, `actor`, `create`, block headers, `title`,
 * `section`), stops at the first ASCII `:` in colon-delimited and class diagrams (while
 * skipping `:::`/`::` and `style`/`classDef` lines), skips class/accDescr bodies, backtick
 * names, generic `~...~` spans, and `click ... call` arguments in class diagrams, applies
 * grammar-safe ER diagram guards (preserving valid CJK identifiers/attributes while catching
 * full-width role colons, key commas, quotes, style delimiters, and alias brackets), and skips
 * full-width punctuation inside balanced ASCII `[...]`, `(...)`, `{...}`, and `|...|` labels
 * in flowcharts so valid CJK text never masks a real syntax error.
 *
 * Emits a clean English-default multi-line hint listing one issue per line (capped at
 * `MAX_FULLWIDTH_ISSUES_PER_LINE`) together with a ready-to-copy corrected `suggestion` line.
 */
const GANTT_FULLWIDTH_SKIP_DIRECTIVE_RE =
  /^\s*(?:gantt(?:\s|$|[:;：-])|inclusiveenddates(?:\s|$)|topaxis(?:\s|$)|(?:title|section|dateformat|axisformat|tickinterval|includes|excludes|todaymarker|weekday|weekend|accdescription)[\t\r ]+)/i;
const GANTT_FULLWIDTH_NO_SPACE_COLON_DIRECTIVE_RE =
  /^\s*(?:title|section|dateformat|axisformat|tickinterval|includes|excludes|todaymarker|weekday|weekend)：/i;
const GANTT_FULLWIDTH_ACC_COLON_RE = /^(\s*(?:acctitle|accdescr)\s*)(：)/i;
const GANTT_FULLWIDTH_ACC_OPEN_RE = /^(\s*accdescr\s*)(｛)/i;
const GANTT_FULLWIDTH_ACC_VALID_RE = /^\s*(?:acctitle\s*:|accdescr\s*[:{])/i;
const GANTT_FULLWIDTH_STANDALONE_CLOSE_BRACE_RE = /^(\s*)(｝)\s*$/;
const GANTT_FULLWIDTH_CLICK_LINE_RE = /^\s*click[\t\r ]+\S+/i;
const GANTT_FULLWIDTH_META_START_RE =
  /^(?:active|done|crit|milestone|vert|complete|completed|finished|critical|in-progress|inprogress|wip|todo|after\b|until\b|\d{1,4}[./:：-]\d|\d+(?:\.\d+)?(?:ms|[dhmswy])(?:\s|$|[#,;，]))/i;

const looksLikeGanttTaskMetadata = (suffix: string, lastDateFormat: string): boolean => {
  let end = suffix.length;
  for (let i = 0; i < suffix.length; i++) {
    const ch = suffix.charAt(i);
    if (ch === '#' || ch === ';') {
      end = i;
      break;
    }
  }
  const body = suffix.slice(0, end).trim();
  if (body.length === 0) {
    return false;
  }
  const fields = body
    .split(/[,，]/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (fields.length === 0 || fields.length > 5) {
    return false;
  }
  if (fields.length >= 2) {
    // At least one trailing field looks like date, duration, `after`/`until`, or time
    for (const f of fields) {
      if (
        GANTT_FULLWIDTH_META_START_RE.test(f) ||
        (lastDateFormat.includes(':') && /^\d{1,2}[:：]\d{2}/.test(f))
      ) {
        return true;
      }
    }
    return false;
  }
  return (
    GANTT_FULLWIDTH_META_START_RE.test(fields[0]) ||
    (lastDateFormat.includes(':') && /^\d{1,2}[:：]\d{2}/.test(fields[0]))
  );
};

const isAsciiDigit = (ch: string): boolean => ch >= '0' && ch <= '9';

const scanGanttLineForFullwidth = (
  line: string,
  lineNumber: number,
  structure: GanttDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  if (isCommentRawLine(line)) {
    return undefined;
  }
  const ctx = structure.lineContexts[lineNumber - 1];
  if (ctx?.inDirective) {
    return undefined;
  }

  const issues: { column: number; token: string; ascii: string }[] = [];
  let totalIssues = 0;
  let corrected = '';
  let copiedFrom = 0;
  const buildCorrected = line.length <= MAX_SUGGESTION_LENGTH;
  const recordIssue = (idx: number, token: string, ascii: string): void => {
    totalIssues++;
    if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
      issues.push({ column: idx + 1, token, ascii });
    }
    if (buildCorrected) {
      corrected += line.slice(copiedFrom, idx) + ascii;
      copiedFrom = idx + token.length;
    }
  };
  const finalize = (): DiagnosticMistakeMatch | undefined => {
    if (issues.length === 0) {
      return undefined;
    }
    const issueLines = issues.map(
      (issue) =>
        `  line ${lineNumber}, col ${issue.column}: full-width '${issue.token}' -> use '${issue.ascii}'`
    );
    if (totalIssues > issues.length) {
      issueLines.push(`  ... and ${totalIssues - issues.length} more on line ${lineNumber}`);
    }
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: issues[0].column,
      hint: `Full-width punctuation detected outside quotes:\n${issueLines.join('\n')}`,
      suggestion: buildCorrected ? corrected + line.slice(copiedFrom) : undefined,
    };
  };

  if (ctx?.inAccDescr) {
    if (structure.unclosedAccDescrLine !== undefined) {
      const closeBrace = GANTT_FULLWIDTH_STANDALONE_CLOSE_BRACE_RE.exec(line);
      if (closeBrace) {
        recordIssue(closeBrace[1].length, '｝', '}');
        return finalize();
      }
    }
    return undefined;
  }

  const accColon = GANTT_FULLWIDTH_ACC_COLON_RE.exec(line);
  if (accColon) {
    recordIssue(accColon[1].length, '：', ':');
    return finalize();
  }
  const accOpen = GANTT_FULLWIDTH_ACC_OPEN_RE.exec(line);
  if (accOpen) {
    recordIssue(accOpen[1].length, '｛', '{');
    return finalize();
  }
  if (
    GANTT_FULLWIDTH_ACC_VALID_RE.test(line) ||
    GANTT_FULLWIDTH_SKIP_DIRECTIVE_RE.test(line) ||
    GANTT_FULLWIDTH_NO_SPACE_COLON_DIRECTIVE_RE.test(line)
  ) {
    return undefined;
  }

  // `click` lines: flag full-width `“`/`”` after `href` and `（`/`）` after `call <name>` outside ASCII quotes
  const clickHead = GANTT_FULLWIDTH_CLICK_LINE_RE.exec(line);
  if (clickHead) {
    let inQuote = false;
    let mode: 'none' | 'href' | 'call' = 'none';
    for (let i = clickHead[0].length; i < line.length; i++) {
      const ch = line.charAt(i);
      if (ch === '"') {
        inQuote = !inQuote;
        continue;
      }
      if (inQuote) {
        continue;
      }
      if (ch === '%' && line.charAt(i + 1) === '%') {
        break;
      }
      if (
        matchAsciiCaseInsensitiveAt(line, i, 'href') &&
        (line.charAt(i + 4) === ' ' || line.charAt(i + 4) === '\t')
      ) {
        mode = 'href';
        i += 3;
        continue;
      }
      if (
        matchAsciiCaseInsensitiveAt(line, i, 'call') &&
        (line.charAt(i + 4) === ' ' || line.charAt(i + 4) === '\t')
      ) {
        mode = 'call';
        i += 3;
        continue;
      }
      if (mode === 'href' && (ch === '“' || ch === '”')) {
        recordIssue(i, ch, '"');
      } else if (mode === 'call' && ch === '（') {
        recordIssue(i, ch, '(');
      } else if (mode === 'call' && ch === '）') {
        recordIssue(i, ch, ')');
      }
    }
    return finalize();
  }

  const hasTimeFormat = structure.lastDateFormat.includes(':');
  // Find first ASCII `:` outside inline `%%{...}%%`
  let asciiColonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (ch === '%' && line.charAt(i + 1) === '%' && line.charAt(i + 2) === '{') {
      const closeDir = line.indexOf('}%%', i + 3);
      if (closeDir === -1) {
        break;
      }
      i = closeDir + 2;
      continue;
    }
    if (ch === ':') {
      asciiColonIdx = i;
      break;
    }
  }

  let metaStart = -1;
  if (asciiColonIdx !== -1) {
    metaStart = asciiColonIdx + 1;
  } else if (line.includes('：')) {
    // Precompute bounds once so scanning stays strictly O(L) even on 50KB repeated `：`
    let firstNonWsIdx = -1;
    for (let i = 0; i < line.length; i++) {
      const ch = line.charAt(i);
      if (ch !== ' ' && ch !== '\t' && ch !== '\r') {
        firstNonWsIdx = i;
        break;
      }
    }
    let metaLimit = line.length;
    for (let i = 0; i < line.length; i++) {
      const ch = line.charAt(i);
      if (ch === '#' || ch === ';') {
        metaLimit = i;
        break;
      }
    }
    // Check at most the 2 rightmost non-time `：` candidates (strictly O(L) time & memory)
    let tested = 0;
    for (let i = metaLimit - 1; i > firstNonWsIdx && firstNonWsIdx !== -1 && tested < 2; i--) {
      if (line.charAt(i) !== '：') {
        continue;
      }
      if (
        hasTimeFormat &&
        i > 0 &&
        i + 1 < line.length &&
        isAsciiDigit(line.charAt(i - 1)) &&
        isAsciiDigit(line.charAt(i + 1))
      ) {
        continue;
      }
      tested++;
      const after = line.slice(i + 1, metaLimit);
      if (looksLikeGanttTaskMetadata(after, structure.lastDateFormat)) {
        recordIssue(i, '：', ':');
        metaStart = i + 1;
        break;
      }
    }
  }

  if (metaStart === -1) {
    return undefined;
  }

  // Scan task metadata region (after delimiter `:`/`：`, stopping at `#` or `;`)
  for (let i = metaStart; i < line.length; i++) {
    const ch = line.charAt(i);
    if (ch === '#' || ch === ';') {
      break;
    }
    if (ch === '，') {
      recordIssue(i, '，', ',');
    } else if (
      hasTimeFormat &&
      ch === '：' &&
      i > metaStart &&
      i + 1 < line.length &&
      isAsciiDigit(line.charAt(i - 1)) &&
      isAsciiDigit(line.charAt(i + 1))
    ) {
      recordIssue(i, '：', ':');
    }
  }

  return finalize();
};

const scanLineForFullwidth = (
  line: string,
  lineNumber: number,
  options: FullwidthScanOptions
): DiagnosticMistakeMatch | undefined => {
  if (options.isGantt && options.ganttStructure) {
    return scanGanttLineForFullwidth(line, lineNumber, options.ganttStructure);
  }
  if (options.isGitGraph && options.gitGraphStructure) {
    return scanGitGraphLineForFullwidth(
      line,
      lineNumber,
      options.gitGraphHeaderLine ?? 1,
      options.gitGraphStructure
    );
  }
  if (options.isMindmap && options.mindmapStructure) {
    return scanMindmapLineForFullwidth(
      options.mindmapRawLines ?? [],
      line,
      lineNumber,
      options.mindmapStructure.headerIdx,
      options.mindmapStructure
    );
  }
  if (options.isPie && options.pieStructure) {
    return scanPieLineForFullwidth(
      options.pieRawLines ?? [],
      line,
      lineNumber,
      options.pieStructure.headerIdx,
      options.pieStructure
    );
  }
  if (options.isTimeline && options.timelineStructure) {
    return scanTimelineLineForFullwidth(
      options.timelineRawLines ?? [],
      line,
      lineNumber,
      options.timelineStructure.headerIdx,
      options.timelineStructure
    );
  }
  if (options.isJourney && options.journeyStructure) {
    return scanJourneyLineForFullwidth(
      options.journeyRawLines ?? [],
      line,
      lineNumber,
      options.journeyStructure.headerIdx,
      options.journeyStructure
    );
  }
  if (options.isXyChart && options.xyChartStructure) {
    return scanXyChartLineForFullwidth(
      options.xyChartRawLines ?? [],
      line,
      lineNumber,
      options.xyChartStructure.headerIdx,
      options.xyChartStructure
    );
  }
  if (options.isQuadrant && options.quadrantStructure) {
    return scanQuadrantLineForFullwidth(
      options.quadrantRawLines ?? [],
      line,
      lineNumber,
      options.quadrantStructure.headerIdx,
      options.quadrantStructure
    );
  }
  if (options.isSankey && options.sankeyStructure) {
    return scanSankeyLineForFullwidth(
      options.sankeyRawLines ?? [],
      line,
      lineNumber,
      options.sankeyStructure.headerIdx,
      options.sankeyStructure
    );
  }
  if (
    options.isSequence || options.isState ? isSequenceCommentRawLine(line) : isCommentRawLine(line)
  ) {
    return undefined;
  }
  if (options.isSequence && SEQUENCE_FREE_TEXT_DECLARATION_RE.test(line)) {
    return undefined;
  }
  if (
    !options.isSequence &&
    options.skipFreeTextDecl &&
    NON_SEQUENCE_FREE_TEXT_DECLARATION_RE.test(line)
  ) {
    return undefined;
  }
  if (options.isClass) {
    const context = options.classLineContexts?.[lineNumber - 1];
    if (context?.inClassBody || context?.inAccDescr) {
      return undefined;
    }
  }

  const isEr = Boolean(options.isEr);
  const erLineContext = isEr ? options.erLineContexts?.[lineNumber - 1] : undefined;
  if (isEr && (erLineContext?.inAccDescr || ER_FULLWIDTH_SKIP_LINE_RE.test(line))) {
    return undefined;
  }

  const isState = Boolean(options.isState);
  const stateLineContext = isState
    ? options.stateStructure?.lineContexts[lineNumber - 1]
    : undefined;
  if (
    isState &&
    (stateLineContext?.inNoteBlock ||
      stateLineContext?.inAccDescr ||
      STATE_FULLWIDTH_SKIP_LINE_RE.test(line))
  ) {
    return undefined;
  }

  const stateAllowQuotes =
    isState &&
    (STATE_FULLWIDTH_QUOTED_ALIAS_RE.test(line) ||
      (!stateLineContext?.inCompositeState &&
        (STATE_FULLWIDTH_CLICK_HREF_RE.test(line) || STATE_FULLWIDTH_CLICK_PAIR_RE.test(line))));
  const stateAllowColon = isState && options.stateStructure?.unclosedNoteLine === lineNumber;
  const stateHasUnclosedComposite =
    isState && Boolean(options.stateStructure?.hasUnclosedComposite);

  const inErEntityAtStart = isEr && Boolean(erLineContext?.inEntityBlock);
  const erInlineSpan =
    isEr && !inErEntityAtStart && line.includes('{') ? findInlineEntityBlockSpan(line) : undefined;
  const isErStyleLine = isEr && !inErEntityAtStart && ER_STYLE_LINE_RE.test(line);
  const isErClassStatementLine =
    isEr && !inErEntityAtStart && ER_CLASS_STATEMENT_LINE_RE.test(line);
  const isErSubgraphLine = isEr && !inErEntityAtStart && ER_SUBGRAPH_LINE_RE.test(line);
  if (
    isEr &&
    !inErEntityAtStart &&
    !isErStyleLine &&
    !isErClassStatementLine &&
    !isErSubgraphLine &&
    !ER_NON_RELATION_LINE_RE.test(line) &&
    parseErRelationshipLine(line) === undefined &&
    hasErFullwidthArrowOutsideQuotes(line, erInlineSpan)
  ) {
    return undefined;
  }

  const erAllowedFullwidthBrackets =
    isEr &&
    !inErEntityAtStart &&
    !isErStyleLine &&
    !isErSubgraphLine &&
    (line.includes('【') || line.includes('】'))
      ? collectErAllowedFullwidthBrackets(line)
      : undefined;
  const erAllowedBlockCommas =
    isEr && (inErEntityAtStart || erInlineSpan !== undefined) && line.includes('，')
      ? collectErAllowedBlockCommas(
          line,
          inErEntityAtStart ? 0 : (erInlineSpan?.openIdx ?? 0) + 1,
          inErEntityAtStart ? line.length : (erInlineSpan?.closeIdx ?? line.length)
        )
      : undefined;

  const isClassStyleLine = options.isClass && /^\s*(?:style|classDef)(?=\s|$)/.test(line);
  const isClassClickLine = options.isClass && /^\s*click(?=\s|$)/.test(line);
  const stopAtSingleColon = isEr
    ? !isErStyleLine
    : options.stopAtAsciiColon || (options.isClass && !isClassStyleLine);

  const lastBracketClose = options.isFlowchart ? line.lastIndexOf(']') : -1;
  const lastParenClose = options.isFlowchart ? line.lastIndexOf(')') : -1;
  const lastBraceClose = options.isFlowchart ? line.lastIndexOf('}') : -1;
  const lastPipe = options.isFlowchart ? line.lastIndexOf('|') : -1;
  let lastBacktick = -1;
  if (options.isClass || (isEr && inErEntityAtStart)) {
    lastBacktick = line.lastIndexOf('`');
  } else if (isEr && erInlineSpan !== undefined && erInlineSpan.closeIdx > 0) {
    lastBacktick = line.lastIndexOf('`', erInlineSpan.closeIdx - 1);
  }
  const lastTilde = options.isClass ? line.lastIndexOf('~') : -1;
  const lastClickParenClose = isClassClickLine ? line.lastIndexOf(')') : -1;

  const allowSingleQuotes =
    !options.isFlowchart && !options.isSequence && !options.isClass && !isEr && !isState;
  let inDoubleQuote = false;
  let inSingleQuote = false;
  let inBacktick = false;
  let inTilde = false;
  let pendingClassOrAccDescr = false;
  let seenClickCall = false;
  let bracketDepth = 0;
  let parenDepth = 0;
  let braceDepth = 0;
  let inPipeLabel = false;
  // 0: outside `:::` class list, 1: after `:::` or comma, 2: inside class ID, 3: space after class ID
  let erStyleIdState = 0;

  const issues: { column: number; token: string; ascii: string }[] = [];
  let totalIssues = 0;
  const buildCorrected = line.length <= MAX_SUGGESTION_LENGTH;
  let corrected = '';
  let copiedFrom = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (!options.isClass && !isEr && !isState && ch === '\\' && (inDoubleQuote || inSingleQuote)) {
      i++;
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      erStyleIdState = 0;
      continue;
    }
    if (allowSingleQuotes && ch === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
      continue;
    }
    if (inDoubleQuote || inSingleQuote) {
      continue;
    }

    const inErEntityAtPos =
      isEr &&
      (inErEntityAtStart ||
        (erInlineSpan !== undefined && i > erInlineSpan.openIdx && i < erInlineSpan.closeIdx));

    if (isEr && inErEntityAtPos && ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }

    if (options.isClass) {
      if (ch === '`' && lastBacktick > i) {
        inBacktick = true;
        continue;
      }
      if (ch === '~' && lastTilde > i) {
        inTilde = true;
        continue;
      }
      if (isClassClickLine) {
        if (
          !seenClickCall &&
          ch === 'c' &&
          (i === 0 || !isIdentifierCharCode(line.charCodeAt(i - 1))) &&
          line.startsWith('call', i) &&
          (line[i + 4] === ' ' || line[i + 4] === '\t')
        ) {
          seenClickCall = true;
          i += 3;
          continue;
        }
        if (seenClickCall && ch === '(') {
          seenClickCall = false;
          if (lastClickParenClose > i) {
            const closeParen = line.indexOf(')', i + 1);
            if (closeParen !== -1) {
              i = closeParen;
              continue;
            }
          }
        }
      }
      if (ch === '{') {
        if (pendingClassOrAccDescr) {
          break;
        }
        pendingClassOrAccDescr = false;
        continue;
      }
      if (ch === '}') {
        pendingClassOrAccDescr = false;
        continue;
      }
      if (i === 0 || !isIdentifierCharCode(line.charCodeAt(i - 1))) {
        if (ch === 'c' && line.startsWith('class', i) && isClassKeywordDelimiter(line[i + 5])) {
          pendingClassOrAccDescr = true;
          i += 4;
          continue;
        }
        if (
          (ch === 'a' || ch === 'A') &&
          line.slice(i, i + 8).toLowerCase() === 'accdescr' &&
          (i + 8 >= line.length || !isIdentifierCharCode(line.charCodeAt(i + 8)))
        ) {
          pendingClassOrAccDescr = true;
          i += 7;
          continue;
        }
        if (ch === 'n' && line.startsWith('namespace', i) && isClassKeywordDelimiter(line[i + 9])) {
          pendingClassOrAccDescr = false;
          i += 8;
          continue;
        }
      }
    }
    if (ch === '%' && line[i + 1] === '%') {
      if ((isEr || isState) && line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd !== -1) {
          i = directiveEnd + 2;
          continue;
        }
      }
      break;
    }
    if (options.isSequence && ch === '#') {
      break;
    }
    if (isState && ch === '#' && isStateFullwidthHashBoundary(line, i)) {
      break;
    }
    if (stopAtSingleColon && ch === ':') {
      if (options.isClass && line[i + 1] === ':') {
        i += line[i + 2] === ':' ? 2 : 1;
        continue;
      }
      if (isState && line[i + 1] === ':' && line[i + 2] === ':') {
        i += 2;
        continue;
      }
      if (isEr) {
        if (inErEntityAtPos) {
          continue;
        }
        if (line[i + 1] === ':' && line[i + 2] === ':') {
          erStyleIdState = 1;
          i += 2;
          continue;
        }
      }
      break;
    }
    if (isEr && !inErEntityAtPos && !isErStyleLine && erStyleIdState > 0 && ch !== '，') {
      if (isErHorizontalSpace(ch)) {
        if (erStyleIdState === 2) {
          erStyleIdState = 3;
        }
      } else if (ch === ',') {
        erStyleIdState = erStyleIdState === 2 || erStyleIdState === 3 ? 1 : 0;
      } else if (isErUnicodeTextCharCode(line.charCodeAt(i))) {
        erStyleIdState = erStyleIdState === 1 || erStyleIdState === 2 ? 2 : 0;
      } else {
        erStyleIdState = 0;
      }
    }
    if (options.isFlowchart) {
      if (ch === '[' && lastBracketClose > i) {
        bracketDepth++;
        continue;
      }
      if (ch === ']' && bracketDepth > 0) {
        bracketDepth--;
        continue;
      }
      if (ch === '(' && lastParenClose > i) {
        parenDepth++;
        continue;
      }
      if (ch === ')' && parenDepth > 0) {
        parenDepth--;
        continue;
      }
      if (ch === '{' && lastBraceClose > i) {
        braceDepth++;
        continue;
      }
      if (ch === '}' && braceDepth > 0) {
        braceDepth--;
        continue;
      }
      if (ch === '|') {
        if (inPipeLabel) {
          inPipeLabel = false;
          continue;
        }
        if (lastPipe > i) {
          inPipeLabel = true;
          continue;
        }
      }
    }

    const insideFlowLabel = bracketDepth > 0 || parenDepth > 0 || braceDepth > 0 || inPipeLabel;
    let stopScanningAfterColon = false;
    for (const rule of FULLWIDTH_RULES) {
      if (line.startsWith(rule.token, i)) {
        if (insideFlowLabel) {
          break;
        }
        if (isEr) {
          let erAllowed = false;
          if (isErStyleLine) {
            erAllowed = rule.token === '：' || rule.token === '，' || rule.token === '；';
          } else if (inErEntityAtPos) {
            if (rule.token === '“' || rule.token === '”') {
              erAllowed = true;
            } else if (rule.token === '，') {
              erAllowed = Boolean(erAllowedBlockCommas?.has(i));
            }
          } else if (rule.token === '：' || rule.token === '“' || rule.token === '”') {
            erAllowed = true;
          } else if (rule.token === '，') {
            erAllowed = isErClassStatementLine || erStyleIdState === 2 || erStyleIdState === 3;
          } else if (rule.token === '【' || rule.token === '】') {
            erAllowed = isErSubgraphLine || Boolean(erAllowedFullwidthBrackets?.has(i));
          }
          if (!erAllowed) {
            if (rule.token.length > 1) {
              i += rule.token.length - 1;
            }
            break;
          }
          if (!inErEntityAtPos && !isErStyleLine && rule.token === '，' && erStyleIdState > 0) {
            erStyleIdState = 1;
          }
        }
        if (isState) {
          let stateAllowed = false;
          if (rule.token === '“' || rule.token === '”') {
            stateAllowed = stateAllowQuotes;
          } else if (rule.token === '：') {
            stateAllowed = stateAllowColon;
          } else if (rule.token === '｝') {
            stateAllowed =
              stateHasUnclosedComposite && isStateFullwidthClosingBraceBoundary(line, i);
          }
          if (!stateAllowed) {
            if (rule.token.length > 1) {
              i += rule.token.length - 1;
            }
            break;
          }
        }
        totalIssues++;
        if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
          issues.push({ column: i + 1, token: rule.token, ascii: rule.ascii });
        }
        if (buildCorrected) {
          corrected += line.slice(copiedFrom, i) + rule.ascii;
          copiedFrom = i + rule.token.length;
        }
        i += rule.token.length - 1;
        if (stopAtSingleColon && rule.ascii === ':' && !(isEr && inErEntityAtPos)) {
          const isClassColonRun =
            options.isClass &&
            (line[i + 1] === ':' ||
              line[i + 1] === '：' ||
              (i > 0 && (line[i - 1] === ':' || line[i - 1] === '：')));
          if (!isClassColonRun) {
            stopScanningAfterColon = true;
          }
        }
        break;
      }
    }
    if (stopScanningAfterColon) {
      break;
    }
  }

  if (issues.length === 0) {
    return undefined;
  }

  const issueLines = issues.map(
    (issue) =>
      `  line ${lineNumber}, col ${issue.column}: full-width '${issue.token}' -> use '${issue.ascii}'`
  );
  if (totalIssues > issues.length) {
    issueLines.push(`  ... and ${totalIssues - issues.length} more on line ${lineNumber}`);
  }

  const suggestion = buildCorrected ? corrected + line.slice(copiedFrom) : undefined;
  return {
    code: 'FULLWIDTH_PUNCTUATION',
    line: lineNumber,
    column: issues[0].column,
    hint: `Full-width punctuation detected outside quotes:\n${issueLines.join('\n')}`,
    suggestion,
  };
};

const detectFullwidthInNeighborhood = (
  rawLines: readonly string[],
  mappedLine: number,
  bodyStartIdx: number,
  options: FullwidthScanOptions
): DiagnosticMistakeMatch | undefined => {
  const primaryIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  const candidateIndices = [primaryIdx];
  if (primaryIdx - 1 >= bodyStartIdx) {
    candidateIndices.push(primaryIdx - 1);
  }
  for (const idx of candidateIndices) {
    const hit = scanLineForFullwidth(rawLines[idx] ?? '', idx + 1, options);
    if (hit) {
      return hit;
    }
  }
  return undefined;
};

const detectFullwidthInBody = (
  rawLines: readonly string[],
  mappedLine: number,
  bodyStartIdx: number,
  options: FullwidthScanOptions
): DiagnosticMistakeMatch | undefined => {
  const primaryIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  for (let idx = bodyStartIdx; idx < rawLines.length; idx++) {
    if (idx === primaryIdx || idx === primaryIdx - 1) {
      continue;
    }
    const hit = scanLineForFullwidth(rawLines[idx], idx + 1, options);
    if (hit) {
      return hit;
    }
  }
  return undefined;
};

const findIndexTokenOffset = (text: string, token: string): number => {
  let pos = 0;
  while (pos < text.length) {
    const idx = text.indexOf(token, pos);
    if (idx === -1) {
      return -1;
    }
    const beforeOk = idx === 0 || /[\s,]/.test(text[idx - 1]);
    const afterIdx = idx + token.length;
    const afterOk = afterIdx >= text.length || /[\s,]/.test(text[afterIdx]);
    if (beforeOk && afterOk) {
      return idx;
    }
    pos = idx + 1;
  }
  return -1;
};

const detectFlowchartDomainErrors = (
  message: string,
  rawLines: readonly string[],
  bodyStartIdx: number
): DiagnosticMistakeMatch | undefined => {
  // linkStyle applied before any edges exist
  const noEdgesMatch = /cannot apply 'linkstyle\s+([^']+)' because the diagram has no edges/i.exec(
    message
  );
  if (noEdgesMatch) {
    const targetToken = noEdgesMatch[1];
    for (let i = bodyStartIdx; i < rawLines.length; i++) {
      const m = /^(\s*linkstyle\s+)(\S+)/i.exec(rawLines[i]);
      if (m) {
        const idxPos = rawLines[i].indexOf(targetToken, m[1].length);
        return {
          code: 'FLOW_LINKSTYLE_NO_EDGES',
          line: i + 1,
          column: (idxPos !== -1 ? idxPos : m[1].length) + 1,
          hint: "Cannot apply 'linkStyle' because the diagram has no edges yet. Add an edge (e.g. 'A --> B') first.",
        };
      }
    }
    return {
      code: 'FLOW_LINKSTYLE_NO_EDGES',
      line: bodyStartIdx + 1,
      column: 1,
      hint: "Cannot apply 'linkStyle' because the diagram has no edges yet. Add an edge (e.g. 'A --> B') first.",
    };
  }

  // linkStyle edge index out of bounds
  const oobMatch = /the index (\S+) for linkstyle is out of bounds.*between 0 and (\d+)/i.exec(
    message
  );
  if (oobMatch) {
    const badIndex = oobMatch[1];
    const maxIndex = oobMatch[2];
    let fallbackLineIdx = -1;
    let fallbackCol = 1;
    for (let i = bodyStartIdx; i < rawLines.length; i++) {
      const lineText = rawLines[i];
      const m = /^(\s*linkstyle\s+)([^\n]+)/i.exec(lineText);
      if (m) {
        if (fallbackLineIdx === -1) {
          fallbackLineIdx = i;
          fallbackCol = m[1].length + 1;
        }
        const tokenOffset = findIndexTokenOffset(m[2], badIndex);
        if (tokenOffset !== -1) {
          const colOffset = m[1].length + tokenOffset;
          const fixedLine =
            lineText.length <= MAX_SUGGESTION_LENGTH
              ? `${lineText.slice(0, colOffset)}0${lineText.slice(colOffset + badIndex.length)}`
              : undefined;
          return {
            code: 'FLOW_LINKSTYLE_OOB',
            line: i + 1,
            column: colOffset + 1,
            hint: `Edge index ${badIndex} for 'linkStyle' is out of bounds (valid indices: 0 to ${maxIndex}). Did you mean 'linkStyle 0 ...'?`,
            suggestion: fixedLine,
          };
        }
      }
    }
    return {
      code: 'FLOW_LINKSTYLE_OOB',
      line: (fallbackLineIdx !== -1 ? fallbackLineIdx : bodyStartIdx) + 1,
      column: fallbackCol,
      hint: `Edge index ${badIndex} for 'linkStyle' is out of bounds (valid indices: 0 to ${maxIndex}). Did you mean 'linkStyle 0 ...'?`,
    };
  }

  // Bare `subgraph` without ID or title
  if (/'subgraph' requires an id or title/i.test(message)) {
    for (let i = bodyStartIdx; i < rawLines.length; i++) {
      const m = /^(\s*)subgraph\s*(?:;.*)?$/i.exec(rawLines[i]);
      if (m) {
        return {
          code: 'FLOW_BARE_SUBGRAPH',
          line: i + 1,
          column: m[1].length + 1,
          hint: "'subgraph' requires an ID or title. Did you mean 'subgraph MyGroup' or 'subgraph sg1 [My Group]'?",
          suggestion: 'subgraph MyGroup',
        };
      }
    }
    return {
      code: 'FLOW_BARE_SUBGRAPH',
      line: bodyStartIdx + 1,
      column: 1,
      hint: "'subgraph' requires an ID or title. Did you mean 'subgraph MyGroup' or 'subgraph sg1 [My Group]'?",
      suggestion: 'subgraph MyGroup',
    };
  }

  return undefined;
};

const findFlowSingleDashArrow = (line: string): number => {
  let inDoubleQuote = false;
  let bracketDepth = 0;
  let parenDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < line.length - 1; i++) {
    const ch = line[i];
    if (ch === '\\' && inDoubleQuote) {
      i++;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }
    if (inDoubleQuote) {
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      continue;
    }
    if (ch === ']' && bracketDepth > 0) {
      bracketDepth--;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth--;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}' && braceDepth > 0) {
      braceDepth--;
      continue;
    }
    if (
      bracketDepth === 0 &&
      parenDepth === 0 &&
      braceDepth === 0 &&
      ch === '-' &&
      line[i + 1] === '>'
    ) {
      const prev = i > 0 ? line[i - 1] : '';
      if (prev !== '-' && prev !== '.') {
        return i;
      }
    }
  }
  return -1;
};

const findUnclosedSubgraph = (
  rawLines: readonly string[],
  bodyStartIdx: number
): DiagnosticMistakeMatch | undefined => {
  const stack: { line: number; col: number }[] = [];
  for (let i = bodyStartIdx; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (isCommentRawLine(line)) {
      continue;
    }
    const openMatch = /^(\s*)subgraph\b/i.exec(line);
    if (openMatch) {
      stack.push({ line: i + 1, col: openMatch[1].length + 1 });
      continue;
    }
    if (/^\s*end\s*(?:;.*)?$/.test(line) && stack.length > 0) {
      stack.pop();
    }
  }
  const opener = stack.at(-1);
  if (!opener) {
    return undefined;
  }
  return {
    code: 'UNCLOSED_SUBGRAPH',
    line: opener.line,
    column: opener.col,
    hint: `Unclosed 'subgraph' opened on line ${opener.line}. Did you mean to add a matching 'end' line?`,
    suggestion: 'end',
  };
};

const findUnclosedQuoteOnLines = (
  rawLines: readonly string[],
  startIdx: number
): DiagnosticMistakeMatch | undefined => {
  let inQuote = false;
  let openLine = -1;
  let openCol = -1;
  for (let i = startIdx; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (!inQuote && isCommentRawLine(line)) {
      continue;
    }
    for (let j = 0; j < line.length; j++) {
      if (line[j] === '\\' && inQuote) {
        j++;
        continue;
      }
      if (line[j] === '"') {
        if (inQuote) {
          inQuote = false;
          openLine = -1;
          openCol = -1;
        } else {
          inQuote = true;
          openLine = i + 1;
          openCol = j + 1;
        }
      }
    }
  }
  if (inQuote && openLine !== -1 && openCol !== -1) {
    const offendingLine = rawLines[openLine - 1] ?? '';
    let suggestion: string | undefined;
    if (offendingLine.length <= MAX_SUGGESTION_LENGTH) {
      const prevChar = openCol >= 2 ? offendingLine[openCol - 2] : '';
      const expectedCloser =
        prevChar === '[' ? ']' : prevChar === '(' ? ')' : prevChar === '{' ? '}' : undefined;
      let insertAt = offendingLine.length;
      for (let k = openCol; k < offendingLine.length; k++) {
        const ch = offendingLine[k];
        if (expectedCloser ? ch === expectedCloser : ch === ']' || ch === ')' || ch === '}') {
          insertAt = k;
          break;
        }
      }
      suggestion = `${offendingLine.slice(0, insertAt)}"${offendingLine.slice(insertAt)}`;
    }
    return {
      code: 'FLOW_UNCLOSED_QUOTE',
      line: openLine,
      column: openCol,
      hint: `Unclosed double quote '"' starting at line ${openLine}, column ${openCol}. Did you mean to close it with '"'?`,
      suggestion,
    };
  }
  return undefined;
};

const buildBracketCloseMap = (line: string): Map<number, number> => {
  const matchClose = new Map<number, number>();
  const stack: number[] = [];
  let inDoubleQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && inDoubleQuote) {
      i++;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }
    if (inDoubleQuote) {
      continue;
    }
    if (ch === '[') {
      stack.push(i);
    } else if (ch === ']' && stack.length > 0) {
      const openIdx = stack.pop();
      if (openIdx !== undefined) {
        matchClose.set(openIdx, i);
      }
    }
  }
  return matchClose;
};

const findFlowUnquotedSpecialLabel = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  const matchClose = buildBracketCloseMap(line);
  let i = 0;
  while (i < line.length) {
    if (line[i] !== '[') {
      i++;
      continue;
    }
    const outerCloseIdx = matchClose.get(i);
    if (outerCloseIdx === undefined || outerCloseIdx <= i) {
      i++;
      continue;
    }
    const nextChar = line[i + 1];
    // Skip quoted labels `A["..."]` and compound shape openers `[(`, `[[`, `[/`, `[\`
    if (
      nextChar === undefined ||
      nextChar === '"' ||
      nextChar === '[' ||
      nextChar === '(' ||
      nextChar === '/' ||
      nextChar === '\\'
    ) {
      i = outerCloseIdx + 1;
      continue;
    }
    let idStart = i;
    while (idStart > 0 && !/[\s();[\]{}]/.test(line[idStart - 1])) {
      idStart--;
    }
    const nodeId = line.slice(idStart, i);
    if (!nodeId) {
      i = outerCloseIdx + 1;
      continue;
    }
    const inner = line.slice(i + 1, outerCloseIdx);
    const specialIdx = inner.search(/[()[\]{}]/);
    if (specialIdx !== -1) {
      const specialChar = inner[specialIdx];
      const displayId = nodeId.length > 24 ? `${nodeId.slice(0, 21)}...` : nodeId;
      const displayInner = inner.length > 40 ? `${inner.slice(0, 37)}...` : inner;
      const suggestion =
        line.length <= MAX_SUGGESTION_LENGTH && !inner.includes('"')
          ? `${line.slice(0, i + 1)}"${inner}"${line.slice(outerCloseIdx)}`
          : undefined;
      return {
        code: 'FLOW_UNQUOTED_SPECIAL_LABEL',
        line: lineNumber,
        column: i + 1 + specialIdx + 1,
        hint: `Unquoted '${specialChar}' inside '[...]' node label conflicts with shape delimiters. Did you mean '${displayId}["${displayInner}"]'?`,
        suggestion,
      };
    }
    i = outerCloseIdx + 1;
  }
  return undefined;
};

const findFlowUnclosedBracket = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  const stack: { ch: string; col: number }[] = [];
  const closerFor: Record<string, string> = { '[': ']', '(': ')', '{': '}' };
  const openerFor: Record<string, string> = { ']': '[', ')': '(', '}': '{' };
  let inDoubleQuote = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && inDoubleQuote) {
      i++;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }
    if (inDoubleQuote) {
      continue;
    }
    if (ch === '[' || ch === '(' || ch === '{') {
      stack.push({ ch, col: i + 1 });
      continue;
    }
    if (ch === ']' || ch === ')' || ch === '}') {
      const expectedOpener = openerFor[ch];
      if (stack.length > 0 && stack.at(-1)?.ch === expectedOpener) {
        stack.pop();
      }
    }
  }

  const opener = stack.at(-1);
  if (!opener) {
    return undefined;
  }
  const closer = closerFor[opener.ch];
  let suggestion: string | undefined;
  if (line.length <= MAX_SUGGESTION_LENGTH) {
    let closers = closer;
    let prevCol = opener.col;
    for (let s = stack.length - 2; s >= 0; s--) {
      if (stack[s].col !== prevCol - 1) {
        break;
      }
      closers += closerFor[stack[s].ch];
      prevCol = stack[s].col;
    }
    const tail = line.slice(opener.col);
    const arrowOffset = tail.search(/-->|---|-\.->|==>|;/);
    let insertAt = arrowOffset !== -1 ? opener.col + arrowOffset : line.length;
    while (insertAt > opener.col && (line[insertAt - 1] === ' ' || line[insertAt - 1] === '\t')) {
      insertAt--;
    }
    suggestion = `${line.slice(0, insertAt)}${closers}${line.slice(insertAt)}`;
  }
  return {
    code: 'FLOW_UNCLOSED_BRACKET',
    line: lineNumber,
    column: opener.col,
    hint: `Unclosed '${opener.ch}' shape delimiter starting at line ${lineNumber}, column ${opener.col}. Did you mean to close it with '${closer}'?`,
    suggestion,
  };
};

const findFlowReservedEndKeyword = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  if (/^\s*end\s*(?:;.*)?$/.test(line)) {
    return undefined;
  }
  let inQuote = false;
  let bracketDepth = 0;
  let parenDepth = 0;
  let braceDepth = 0;
  let masked = '';

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && inQuote) {
      masked += '  ';
      i++;
      continue;
    }
    if (ch === '"') {
      inQuote = !inQuote;
      masked += ' ';
      continue;
    }
    if (inQuote) {
      masked += ' ';
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      masked += ch;
      continue;
    }
    if (ch === ']' && bracketDepth > 0) {
      bracketDepth--;
      masked += ch;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      masked += ch;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth--;
      masked += ch;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      masked += ch;
      continue;
    }
    if (ch === '}' && braceDepth > 0) {
      braceDepth--;
      masked += ch;
      continue;
    }
    masked += bracketDepth === 0 && parenDepth === 0 && braceDepth === 0 ? ch : ' ';
  }

  const endMatch = /\bend\b/.exec(masked);
  if (!endMatch) {
    return undefined;
  }
  const suggestion =
    line.length <= MAX_SUGGESTION_LENGTH
      ? `${line.slice(0, endMatch.index)}End${line.slice(endMatch.index + 3)}`
      : undefined;
  return {
    code: 'FLOW_RESERVED_END_KEYWORD',
    line: lineNumber,
    column: endMatch.index + 1,
    hint: "'end' is a reserved keyword in flowcharts (closes 'subgraph'). Did you mean 'End' or 'endNode[\"end\"]'?",
    suggestion,
  };
};

const detectFlowchartSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  bodyStartIdx: number,
  isEofError: boolean
): DiagnosticMistakeMatch | undefined => {
  const targetIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  const candidateIndices = [targetIdx];
  if (targetIdx - 1 >= bodyStartIdx) {
    candidateIndices.push(targetIdx - 1);
  }

  const unclosedQuote = findUnclosedQuoteOnLines(rawLines, bodyStartIdx);
  if (unclosedQuote) {
    return unclosedQuote;
  }

  if (isEofError) {
    const unclosedSubgraph = findUnclosedSubgraph(rawLines, bodyStartIdx);
    if (unclosedSubgraph) {
      return unclosedSubgraph;
    }
  }

  for (const idx of candidateIndices) {
    const line = rawLines[idx] ?? '';
    if (isCommentRawLine(line)) {
      continue;
    }
    const lineNum = idx + 1;

    const singleDashIdx = findFlowSingleDashArrow(line);
    if (singleDashIdx !== -1) {
      const suggestion =
        line.length <= MAX_SUGGESTION_LENGTH
          ? `${line.slice(0, singleDashIdx)}-->${line.slice(singleDashIdx + 2)}`
          : undefined;
      return {
        code: 'FLOW_SINGLE_DASH_ARROW',
        line: lineNum,
        column: singleDashIdx + 1,
        hint: "Flowchart arrows require at least two dashes. Did you mean '-->' (solid) or '-.->' (dotted)?",
        suggestion,
      };
    }

    const specialLabel = findFlowUnquotedSpecialLabel(line, lineNum);
    if (specialLabel) {
      return specialLabel;
    }

    const unclosedBracket = findFlowUnclosedBracket(line, lineNum);
    if (unclosedBracket) {
      return unclosedBracket;
    }

    const reservedEnd = findFlowReservedEndKeyword(line, lineNum);
    if (reservedEnd) {
      return reservedEnd;
    }
  }

  return findUnclosedSubgraph(rawLines, bodyStartIdx);
};

const detectSequenceDomainErrors = (
  message: string,
  rawLines: readonly string[],
  mappedLine: number,
  column: number,
  bodyStartIdx: number,
  hasExplicitPosition: boolean
): DiagnosticMistakeMatch | undefined => {
  const deactivateMatch = /trying to inactivate an inactive participant \((.+)\)/i.exec(message);
  if (deactivateMatch) {
    const actor = deactivateMatch[1];
    const displayActor = actor.length > 40 ? `${actor.slice(0, 37)}...` : actor;
    let targetLine = mappedLine;
    let targetCol = column;
    if (!hasExplicitPosition) {
      for (let i = bodyStartIdx; i < rawLines.length; i++) {
        const m = /^(\s*)deactivate\s+(\S+)/i.exec(rawLines[i]);
        if (m && m[2] === actor) {
          targetLine = i + 1;
          targetCol = m[1].length + 1;
          break;
        }
      }
    }
    return {
      code: 'SEQ_DEACTIVATE_INACTIVE',
      line: targetLine,
      column: targetCol,
      hint: `Cannot deactivate '${displayActor}' because it is not active. Did you mean to add 'activate ${displayActor}' (or 'Alice->>+${displayActor}: ...') before line ${targetLine}?`,
    };
  }

  const lifecycleMatch =
    /the (created|destroyed) participant (.+?) does not have an associated (creating|destroying) message/i.exec(
      message
    );
  if (lifecycleMatch) {
    const kind = lifecycleMatch[1].toLowerCase();
    const actor = lifecycleMatch[2];
    const displayActor = actor.length > 40 ? `${actor.slice(0, 37)}...` : actor;
    return {
      code: 'SEQ_CREATE_DESTROY_MISMATCH',
      line: mappedLine,
      column,
      hint: `The ${kind} participant '${displayActor}' must be used in the immediately following message. Did you mean to target '${displayActor}' in the next message?`,
    };
  }

  return undefined;
};

const findUnclosedSequenceBlock = (
  rawLines: readonly string[],
  bodyStartIdx: number
): DiagnosticMistakeMatch | undefined => {
  const stack: { keyword: string; line: number; col: number }[] = [];
  for (let i = bodyStartIdx; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (isSequenceCommentRawLine(line)) {
      continue;
    }
    const openMatch = /^(\s*)(loop|alt|opt|par_over|par|critical|break|rect|box)(?=[\s#;]|$)/i.exec(
      line
    );
    if (openMatch) {
      stack.push({
        keyword: openMatch[2].toLowerCase(),
        line: i + 1,
        col: openMatch[1].length + 1,
      });
      continue;
    }
    if (/^\s*end\s*(?:(?:[#;]|%%).*)?$/i.test(line) && stack.length > 0) {
      stack.pop();
    }
  }
  const opener = stack.at(-1);
  if (!opener) {
    return undefined;
  }
  return {
    code: 'SEQ_UNCLOSED_BLOCK',
    line: opener.line,
    column: opener.col,
    hint: `Unclosed '${opener.keyword}' block opened on line ${opener.line}. Did you mean to close it with 'end'?`,
    suggestion: 'end',
  };
};

const detectSequenceSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  bodyStartIdx: number,
  isEofError: boolean
): DiagnosticMistakeMatch | undefined => {
  if (isEofError) {
    const unclosedBlock = findUnclosedSequenceBlock(rawLines, bodyStartIdx);
    if (unclosedBlock) {
      return unclosedBlock;
    }
  }

  const targetIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  const candidateIndices = [targetIdx];
  if (targetIdx - 1 >= bodyStartIdx) {
    candidateIndices.push(targetIdx - 1);
  }

  for (const idx of candidateIndices) {
    const line = rawLines[idx] ?? '';
    if (
      isSequenceCommentRawLine(line) ||
      line.includes(':') ||
      SEQUENCE_NON_MESSAGE_LINE_RE.test(line)
    ) {
      continue;
    }
    const arrowMatch =
      /^(\s*[^\s:][^\n:]*?(?:<<?--?>>?|--?>>?|--?[)x]|--?>)[+-]?\s*)([^\s,:;]+)(.*)$/.exec(line);
    if (arrowMatch) {
      const prefixWithArrow = arrowMatch[1];
      const targetActor = arrowMatch[2];
      const rest = arrowMatch[3].trim();
      const targetEndIdx = prefixWithArrow.length + targetActor.length;
      const beforeColon = line.slice(0, targetEndIdx).trimStart();
      const displayBefore =
        beforeColon.length > 40 ? `${beforeColon.slice(0, 37)}...` : beforeColon;
      const displayRest = rest.length > 40 ? `${rest.slice(0, 37)}...` : rest;
      const example = displayRest
        ? `${displayBefore}: ${displayRest}`
        : `${displayBefore}: message`;
      let fullSuggestion: string | undefined;
      if (line.length <= MAX_SUGGESTION_LENGTH) {
        fullSuggestion = rest ? `${beforeColon}: ${rest}` : `${beforeColon}: message`;
      }
      return {
        code: 'SEQ_MISSING_COLON',
        line: idx + 1,
        column: targetEndIdx + 1,
        hint: `Sequence messages require ':' before the message text. Did you mean '${example}'?`,
        suggestion: fullSuggestion,
      };
    }
  }

  return findUnclosedSequenceBlock(rawLines, bodyStartIdx);
};

interface ClassBlockStackFrame {
  entry: ClassDiagramBlockEntry;
  extraBraceDepth: number;
}

const matchAccDirectiveAt = (
  line: string,
  pos: number
): { kind: 'descr-block' | 'single-line'; nextIdx: number } | undefined => {
  if (pos > 0 && isIdentifierCharCode(line.charCodeAt(pos - 1))) {
    return undefined;
  }
  const slice8 = line.slice(pos, pos + 8).toLowerCase();
  const isAccDescr = slice8 === 'accdescr';
  const isAccTitle = slice8 === 'acctitle';
  if (!isAccDescr && !isAccTitle) {
    return undefined;
  }
  let scan = pos + 8;
  while (scan < line.length && (line[scan] === ' ' || line[scan] === '\t')) {
    scan++;
  }
  if (isAccDescr && line[scan] === '{') {
    return { kind: 'descr-block', nextIdx: scan + 1 };
  }
  if (line[scan] === ':') {
    return { kind: 'single-line', nextIdx: line.length };
  }
  return undefined;
};

const extractClassOrNamespaceName = (
  line: string,
  afterKeywordIdx: number
): { name?: string; nextIdx: number } => {
  let pos = afterKeywordIdx;
  while (pos < line.length && (line[pos] === ' ' || line[pos] === '\t')) {
    pos++;
  }
  if (pos >= line.length) {
    return { name: undefined, nextIdx: pos };
  }
  const first = line[pos];
  if (
    first === '{' ||
    first === '}' ||
    first === '[' ||
    first === ':' ||
    first === '<' ||
    (first === '%' && line[pos + 1] === '%')
  ) {
    return { name: undefined, nextIdx: pos };
  }

  // Backtick-quoted class or namespace name (e.g. `My{Class}` or `List`~T~)
  if (first === '`') {
    const closeTick = line.indexOf('`', pos + 1);
    if (closeTick === -1) {
      const raw = line.slice(pos + 1).trim();
      return { name: raw || undefined, nextIdx: line.length };
    }
    let name = line.slice(pos + 1, closeTick);
    pos = closeTick + 1;
    if (line[pos] === '~') {
      const genericStart = pos;
      let inTilde = false;
      while (pos < line.length) {
        const ch = line[pos];
        if (ch === '~') {
          inTilde = !inTilde;
          pos++;
          continue;
        }
        if (
          ch === '{' ||
          ch === '}' ||
          (ch === '%' && line[pos + 1] === '%') ||
          (!inTilde && (ch === ' ' || ch === '\t' || ch === '[' || ch === ':' || ch === '<'))
        ) {
          break;
        }
        pos++;
      }
      name += line.slice(genericStart, pos);
    }
    return { name: name || undefined, nextIdx: pos };
  }

  // Regular identifier, dotted name, or generic name (e.g. Animal, Core.Order, List~T~, Map~K, V~)
  const start = pos;
  let inTilde = false;
  while (pos < line.length) {
    const ch = line[pos];
    if (ch === '~') {
      inTilde = !inTilde;
      pos++;
      continue;
    }
    if (
      ch === '{' ||
      ch === '}' ||
      (ch === '%' && line[pos + 1] === '%') ||
      (!inTilde &&
        (ch === ' ' ||
          ch === '\t' ||
          ch === '[' ||
          ch === ']' ||
          ch === ':' ||
          ch === '<' ||
          ch === '>' ||
          ch === ';'))
    ) {
      break;
    }
    pos++;
  }
  const name = line.slice(start, pos).trim();
  return { name: name || undefined, nextIdx: pos };
};

/**
 * Performs a single-pass O(N) structural scan of a Mermaid Class diagram to track
 * `class { ... }`, `namespace { ... }`, and `accDescr { ... }` blocks, per-line
 * structural contexts, and any illegal nested `{` inside an open `class` body.
 *
 * Ignores `%%` comments, `%%{...}%%` directives, `"..."` strings, and backtick-quoted names.
 */
export function scanClassDiagramStructure(
  rawLines: readonly string[],
  startLineIndex = 0
): ClassDiagramStructure {
  const safeStart = Number.isFinite(startLineIndex)
    ? Math.max(0, Math.min(Math.floor(startLineIndex), rawLines.length))
    : 0;

  const lineContexts: ClassDiagramLineContext[] = [];
  for (let i = 0; i < safeStart; i++) {
    lineContexts.push({ inClassBody: false, inNamespaceBody: false, inAccDescr: false });
  }

  const blockStack: ClassBlockStackFrame[] = [];
  let namespaceDepth = 0;
  let nestedBraceInClass: ClassDiagramStructure['nestedBraceInClass'];
  let inAccDescr = false;
  let inDirective = false;

  for (let i = safeStart; i < rawLines.length; i++) {
    const line = rawLines[i];
    const startTop = blockStack.at(-1);
    const startInClass = !inAccDescr && startTop?.entry.kind === 'class';
    const startInNamespace = !inAccDescr && namespaceDepth > 0;
    lineContexts.push({
      inClassBody: startInClass,
      inNamespaceBody: startInNamespace,
      inAccDescr,
    });

    let pos = 0;
    let pendingHeader: ClassDiagramBlockEntry | undefined;
    let inDoubleQuote = false;
    let inBacktick = false;
    let atStatementStart = !inAccDescr && !startInClass;

    while (pos < line.length) {
      if (inDirective) {
        const directiveEnd = line.indexOf('}%%', pos);
        if (directiveEnd === -1) {
          break;
        }
        inDirective = false;
        pos = directiveEnd + 3;
        continue;
      }

      if (inAccDescr) {
        const closeBrace = line.indexOf('}', pos);
        if (closeBrace === -1) {
          break;
        }
        inAccDescr = false;
        pos = closeBrace + 1;
        atStatementStart = blockStack.at(-1)?.entry.kind !== 'class';
        continue;
      }

      const ch = line[pos];

      if (inDoubleQuote) {
        if (ch === '"') {
          inDoubleQuote = false;
        }
        pos++;
        continue;
      }

      if (inBacktick) {
        if (ch === '`') {
          inBacktick = false;
        }
        pos++;
        continue;
      }

      if (ch === '%' && line[pos + 1] === '%') {
        if (line[pos + 2] === '{') {
          const directiveEnd = line.indexOf('}%%', pos + 3);
          if (directiveEnd === -1) {
            inDirective = true;
            break;
          }
          pos = directiveEnd + 3;
          continue;
        }
        break;
      }

      if (ch === '"') {
        if (atStatementStart) {
          pendingHeader = undefined;
          atStatementStart = false;
        }
        inDoubleQuote = true;
        pos++;
        continue;
      }

      if (ch === '`') {
        if (atStatementStart) {
          pendingHeader = undefined;
          atStatementStart = false;
        }
        inBacktick = true;
        pos++;
        continue;
      }

      if (ch === ' ' || ch === '\t') {
        pos++;
        continue;
      }

      const topFrame = blockStack.at(-1);
      const inClassBody = topFrame?.entry.kind === 'class';

      if (ch === '{') {
        if (inClassBody && topFrame) {
          nestedBraceInClass ??= {
            line: i + 1,
            col: pos + 1,
            classLine: topFrame.entry.line,
            ...(topFrame.entry.name !== undefined ? { className: topFrame.entry.name } : {}),
            rawLine: line,
          };
          topFrame.extraBraceDepth++;
        } else if (pendingHeader) {
          const openedKind = pendingHeader.kind;
          blockStack.push({ entry: pendingHeader, extraBraceDepth: 0 });
          if (openedKind === 'namespace') {
            namespaceDepth++;
          }
          pendingHeader = undefined;
          atStatementStart = openedKind === 'namespace';
        } else if (topFrame) {
          topFrame.extraBraceDepth++;
          atStatementStart = false;
        } else {
          atStatementStart = false;
        }
        pos++;
        continue;
      }

      if (ch === '}') {
        pendingHeader = undefined;
        if (topFrame) {
          if (topFrame.extraBraceDepth > 0) {
            topFrame.extraBraceDepth--;
          } else {
            const popped = blockStack.pop();
            if (popped?.entry.kind === 'namespace') {
              namespaceDepth--;
            }
          }
        }
        atStatementStart = blockStack.at(-1)?.entry.kind !== 'class';
        pos++;
        continue;
      }

      if (ch === ':') {
        if (!inClassBody) {
          if (line[pos + 1] === ':' && line[pos + 2] === ':') {
            pos += 3;
            continue;
          }
          if (line[pos + 1] === ':') {
            pos += 2;
            continue;
          }
          // Single `:` outside a class body starts a free-text LABEL to EOL (e.g. `A --> B : returns {ok}`)
          pendingHeader = undefined;
          break;
        }
        pos++;
        continue;
      }

      if (atStatementStart && !inClassBody) {
        const accMatch = matchAccDirectiveAt(line, pos);
        if (accMatch) {
          pendingHeader = undefined;
          atStatementStart = false;
          if (accMatch.kind === 'descr-block') {
            inAccDescr = true;
            pos = accMatch.nextIdx;
            continue;
          }
          break;
        }

        if (line.startsWith('class', pos) && isClassKeywordDelimiter(line[pos + 5])) {
          const { name, nextIdx } = extractClassOrNamespaceName(line, pos + 5);
          pendingHeader = {
            kind: 'class',
            line: i + 1,
            col: pos + 1,
            ...(name !== undefined ? { name } : {}),
            rawLine: line,
          };
          atStatementStart = false;
          pos = nextIdx;
          continue;
        }

        if (line.startsWith('namespace', pos) && isClassKeywordDelimiter(line[pos + 9])) {
          const { name, nextIdx } = extractClassOrNamespaceName(line, pos + 9);
          pendingHeader = {
            kind: 'namespace',
            line: i + 1,
            col: pos + 1,
            ...(name !== undefined ? { name } : {}),
            rawLine: line,
          };
          atStatementStart = false;
          pos = nextIdx;
          continue;
        }

        pendingHeader = undefined;
        atStatementStart = false;
      }

      pos++;
    }
  }

  const unclosedBlocks = blockStack.map((frame) => frame.entry);
  return {
    unclosedBlocks,
    ...(nestedBraceInClass ? { nestedBraceInClass } : {}),
    lineContexts,
  };
}

interface ErEntityToken {
  name: string;
  col: number;
}

interface ErBlockStackFrame {
  entry: ErDiagramBlockEntry;
  extraBraceDepth: number;
}

interface ErInitialScanState {
  pos: number;
  inDirective: boolean;
  inAccDescr: boolean;
  lastEntityToken?: ErEntityToken;
}

interface ErOpenEntityEvent {
  kind: 'open-entity';
  openIdx: number;
  entity: ErEntityToken;
}

interface ErSubgraphEvent {
  kind: 'subgraph';
  col: number;
  name?: string;
}

interface ErEndEvent {
  kind: 'end';
}

const isErHorizontalSpace = (ch: string | undefined): boolean =>
  ch === ' ' || ch === '\t' || ch === '\r';

const isAsciiWordCharCode = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f;

const isErUnicodeTextCharCode = (code: number): boolean =>
  code >= 0x80 ||
  isAsciiWordCharCode(code) ||
  code === 0x2d || // '-'
  code === 0x2a || // '*'
  code === 0x2e; // '.'

const isErRelationLineAt = (line: string, pos: number): boolean => {
  const first = line[pos];
  const second = line[pos + 1];
  return (first === '-' || first === '.') && (second === '-' || second === '.');
};

const matchesLowercaseWordAt = (line: string, pos: number, lowerWord: string): boolean => {
  const len = lowerWord.length;
  if (pos + len > line.length) {
    return false;
  }
  for (let k = 0; k < len; k++) {
    let code = line.charCodeAt(pos + k);
    if (code >= 0x41 && code <= 0x5a) {
      code += 32;
    }
    if (code !== lowerWord.charCodeAt(k)) {
      return false;
    }
  }
  return true;
};

/**
 * Matches ER word cardinality aliases (`one or zero`, `one or more`, `one or many`,
 * `zero or one`, `zero or more`, `zero or many`, `only one`, `many`, `one`) and word
 * relation keywords (`to`, `optionally to`) case-insensitively when immediately followed
 * by `--`, `..`, `.-`, or `-.`. Returns the end index pointing at the relation line or `-1`
 * if no keyword matches. Strictly linear with zero backtracking.
 */
const matchErWordCardinalityBeforeRelation = (line: string, pos: number): number => {
  if (pos >= line.length) {
    return -1;
  }
  let firstCode = line.charCodeAt(pos);
  if (firstCode >= 0x41 && firstCode <= 0x5a) {
    firstCode += 32;
  }

  // `many`
  if (firstCode === 0x6d) {
    if (matchesLowercaseWordAt(line, pos, 'many') && isErRelationLineAt(line, pos + 4)) {
      return pos + 4;
    }
    return -1;
  }

  // `to`
  if (firstCode === 0x74) {
    if (matchesLowercaseWordAt(line, pos, 'to') && isErRelationLineAt(line, pos + 2)) {
      return pos + 2;
    }
    return -1;
  }

  // `zero or one` | `zero or more` | `zero or many`
  if (firstCode === 0x7a) {
    if (!matchesLowercaseWordAt(line, pos, 'zero')) {
      return -1;
    }
    let scan = pos + 4;
    if (!isErHorizontalSpace(line[scan])) {
      return -1;
    }
    while (scan < line.length && isErHorizontalSpace(line[scan])) {
      scan++;
    }
    if (!matchesLowercaseWordAt(line, scan, 'or')) {
      return -1;
    }
    scan += 2;
    if (!isErHorizontalSpace(line[scan])) {
      return -1;
    }
    while (scan < line.length && isErHorizontalSpace(line[scan])) {
      scan++;
    }
    if (matchesLowercaseWordAt(line, scan, 'one') && isErRelationLineAt(line, scan + 3)) {
      return scan + 3;
    }
    if (
      (matchesLowercaseWordAt(line, scan, 'more') || matchesLowercaseWordAt(line, scan, 'many')) &&
      isErRelationLineAt(line, scan + 4)
    ) {
      return scan + 4;
    }
    return -1;
  }

  // `only one` | `optionally to` | `one or zero` | `one or more` | `one or many` | `one`
  if (firstCode === 0x6f) {
    if (matchesLowercaseWordAt(line, pos, 'only')) {
      let scan = pos + 4;
      if (!isErHorizontalSpace(line[scan])) {
        return -1;
      }
      while (scan < line.length && isErHorizontalSpace(line[scan])) {
        scan++;
      }
      if (matchesLowercaseWordAt(line, scan, 'one') && isErRelationLineAt(line, scan + 3)) {
        return scan + 3;
      }
      return -1;
    }

    if (matchesLowercaseWordAt(line, pos, 'optionally')) {
      let scan = pos + 10;
      if (!isErHorizontalSpace(line[scan])) {
        return -1;
      }
      while (scan < line.length && isErHorizontalSpace(line[scan])) {
        scan++;
      }
      if (matchesLowercaseWordAt(line, scan, 'to') && isErRelationLineAt(line, scan + 2)) {
        return scan + 2;
      }
      return -1;
    }

    if (matchesLowercaseWordAt(line, pos, 'one')) {
      let scan = pos + 3;
      if (isErRelationLineAt(line, scan)) {
        return scan;
      }
      if (!isErHorizontalSpace(line[scan])) {
        return -1;
      }
      while (scan < line.length && isErHorizontalSpace(line[scan])) {
        scan++;
      }
      if (!matchesLowercaseWordAt(line, scan, 'or')) {
        return -1;
      }
      scan += 2;
      if (!isErHorizontalSpace(line[scan])) {
        return -1;
      }
      while (scan < line.length && isErHorizontalSpace(line[scan])) {
        scan++;
      }
      if (
        (matchesLowercaseWordAt(line, scan, 'zero') ||
          matchesLowercaseWordAt(line, scan, 'more') ||
          matchesLowercaseWordAt(line, scan, 'many')) &&
        isErRelationLineAt(line, scan + 4)
      ) {
        return scan + 4;
      }
    }
  }

  return -1;
};

const matchErNumberBeforeRelation = (line: string, pos: number): number => {
  if (pos >= line.length) {
    return -1;
  }
  const firstCode = line.charCodeAt(pos);
  if (firstCode < 0x30 || firstCode > 0x39) {
    return -1;
  }
  let scan = pos + 1;
  while (scan < line.length) {
    const digitCode = line.charCodeAt(scan);
    if (digitCode < 0x30 || digitCode > 0x39) {
      break;
    }
    scan++;
  }
  if (line[scan] === '.' && scan + 1 < line.length) {
    const fractionDigit = line.charCodeAt(scan + 1);
    if (fractionDigit >= 0x30 && fractionDigit <= 0x39) {
      scan += 2;
      while (scan < line.length) {
        const digitCode = line.charCodeAt(scan);
        if (digitCode < 0x30 || digitCode > 0x39) {
          break;
        }
        scan++;
      }
    }
  }
  return isErRelationLineAt(line, scan) ? scan : -1;
};

const startsErRelationTokenAt = (line: string, pos: number): boolean => {
  const ch = line[pos];
  const next = line[pos + 1];
  if ((ch === 'o' || ch === 'O') && (next === '{' || next === '|')) {
    return true;
  }
  if (isErRelationLineAt(line, pos)) {
    return true;
  }
  if ((ch === 'u' || ch === 'U') && (next === '-' || next === '.' || next === '|')) {
    return true;
  }
  if (matchErNumberBeforeRelation(line, pos) !== -1) {
    return true;
  }
  return matchErWordCardinalityBeforeRelation(line, pos) !== -1;
};

const matchErAccDirectiveAt = (
  line: string,
  pos: number
): { kind: 'descr-block' | 'single-line'; nextIdx: number } | undefined => {
  const isAccDescr = matchesLowercaseWordAt(line, pos, 'accdescr');
  const isAccTitle = !isAccDescr && matchesLowercaseWordAt(line, pos, 'acctitle');
  if (!isAccDescr && !isAccTitle) {
    return undefined;
  }
  let scan = pos + 8;
  while (scan < line.length && isErHorizontalSpace(line[scan])) {
    scan++;
  }
  if (isAccDescr && line[scan] === '{') {
    return { kind: 'descr-block', nextIdx: scan + 1 };
  }
  if (line[scan] === ':') {
    return { kind: 'single-line', nextIdx: scan + 1 };
  }
  return undefined;
};

const consumeRestOfLineForDirective = (
  line: string,
  startPos: number,
  state: ErInitialScanState
): void => {
  let scan = startPos;
  while (scan < line.length) {
    if (line[scan] === '%' && line[scan + 1] === '%') {
      if (line[scan + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', scan + 3);
        if (directiveEnd === -1) {
          state.inDirective = true;
          break;
        }
        scan = directiveEnd + 3;
        continue;
      }
      break;
    }
    scan++;
  }
  state.pos = line.length;
};

const matchesErDirectionKeywordAt = (line: string, pos: number): boolean => {
  if (!matchesLowercaseWordAt(line, pos, 'direction')) {
    return false;
  }
  let scan = pos + 9;
  if (!isErHorizontalSpace(line[scan])) {
    return false;
  }
  while (scan < line.length && isErHorizontalSpace(line[scan])) {
    scan++;
  }
  if (scan + 2 > line.length) {
    return false;
  }
  const dir = line.slice(scan, scan + 2).toLowerCase();
  if (dir !== 'tb' && dir !== 'bt' && dir !== 'rl' && dir !== 'lr') {
    return false;
  }
  return scan + 2 >= line.length || !isAsciiWordCharCode(line.charCodeAt(scan + 2));
};

const skipErIdList = (line: string, startPos: number): number => {
  let pos = startPos;
  while (pos < line.length) {
    let scan = pos;
    while (scan < line.length && isErHorizontalSpace(line[scan])) {
      scan++;
    }
    if (startsErRelationTokenAt(line, scan)) {
      return pos;
    }
    const idStart = scan;
    while (scan < line.length && isErUnicodeTextCharCode(line.charCodeAt(scan))) {
      scan++;
    }
    if (scan === idStart) {
      return pos;
    }
    pos = scan;
    let commaScan = pos;
    while (commaScan < line.length && isErHorizontalSpace(line[commaScan])) {
      commaScan++;
    }
    if (line[commaScan] === ',') {
      pos = commaScan + 1;
      continue;
    }
    return pos;
  }
  return pos;
};

const extractErSubgraphName = (line: string, afterKeywordIdx: number): string | undefined => {
  let scan = afterKeywordIdx;
  while (scan < line.length) {
    while (scan < line.length && isErHorizontalSpace(line[scan])) {
      scan++;
    }
    if (line[scan] === '%' && line[scan + 1] === '%' && line[scan + 2] === '{') {
      const directiveEnd = line.indexOf('}%%', scan + 3);
      if (directiveEnd === -1) {
        return undefined;
      }
      scan = directiveEnd + 3;
      continue;
    }
    break;
  }
  if (scan >= line.length || (line[scan] === '%' && line[scan + 1] === '%')) {
    return undefined;
  }
  if (line[scan] === '"') {
    const close = line.indexOf('"', scan + 1);
    if (close === -1) {
      const raw = line.slice(scan + 1).trim();
      return raw.length > 0 ? raw : undefined;
    }
    const raw = line.slice(scan + 1, close);
    return raw.length > 0 ? raw : undefined;
  }
  const start = scan;
  while (scan < line.length && isErUnicodeTextCharCode(line.charCodeAt(scan))) {
    scan++;
  }
  if (scan === start) {
    return undefined;
  }
  return line.slice(start, scan);
};

const advanceErInitialUntilEvent = (
  line: string,
  state: ErInitialScanState
): ErOpenEntityEvent | ErSubgraphEvent | ErEndEvent | undefined => {
  while (state.pos < line.length) {
    if (state.inDirective) {
      const directiveEnd = line.indexOf('}%%', state.pos);
      if (directiveEnd === -1) {
        state.pos = line.length;
        return undefined;
      }
      state.inDirective = false;
      state.pos = directiveEnd + 3;
      continue;
    }

    if (state.inAccDescr) {
      while (state.pos < line.length) {
        const descrChar = line[state.pos];
        if (descrChar === '%' && line[state.pos + 1] === '%' && line[state.pos + 2] === '{') {
          const directiveEnd = line.indexOf('}%%', state.pos + 3);
          if (directiveEnd === -1) {
            state.inDirective = true;
            state.pos = line.length;
            return undefined;
          }
          state.pos = directiveEnd + 3;
          continue;
        }
        if (descrChar === '}') {
          state.inAccDescr = false;
          state.pos++;
          break;
        }
        state.pos++;
      }
      continue;
    }

    const pos = state.pos;
    const ch = line[pos];

    // Inline `%%{...}%%` directives and defensive `%%` comment recovery
    if (ch === '%' && line[pos + 1] === '%') {
      if (line[pos + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', pos + 3);
        if (directiveEnd === -1) {
          state.inDirective = true;
          state.pos = line.length;
          return undefined;
        }
        state.pos = directiveEnd + 3;
        continue;
      }
      state.pos = line.length;
      return undefined;
    }

    if (isErHorizontalSpace(ch)) {
      state.pos++;
      continue;
    }

    // Double-quoted entity name or role (`"..."`, no backslash escaping in ER)
    if (ch === '"') {
      const close = line.indexOf('"', pos + 1);
      if (close === -1) {
        state.pos = line.length;
        return undefined;
      }
      state.lastEntityToken =
        close > pos + 1 ? { name: line.slice(pos + 1, close), col: pos + 1 } : undefined;
      state.pos = close + 1;
      continue;
    }

    // Crow's-foot and relation-specification tokens (matching erDiagram.jison lines 58-90)
    const next = line[pos + 1];
    if (ch === '}') {
      state.lastEntityToken = undefined;
      const isRightZero =
        (next === 'o' || next === 'O') &&
        (pos + 2 >= line.length || !isAsciiWordCharCode(line.charCodeAt(pos + 2)));
      state.pos += isRightZero || next === '|' ? 2 : 1;
      continue;
    }
    if (ch === '|') {
      state.lastEntityToken = undefined;
      const isLeftZero =
        (next === 'o' || next === 'O') &&
        (pos + 2 >= line.length || !isAsciiWordCharCode(line.charCodeAt(pos + 2)));
      state.pos += next === '{' || next === '|' || isLeftZero ? 2 : 1;
      continue;
    }
    if ((ch === '-' || ch === '.') && (next === '-' || next === '.')) {
      state.lastEntityToken = undefined;
      state.pos += 2;
      continue;
    }
    if ((ch === 'o' || ch === 'O') && (next === '{' || next === '|')) {
      state.lastEntityToken = undefined;
      state.pos += 2;
      continue;
    }
    if ((ch === 'u' || ch === 'U') && (next === '-' || next === '.' || next === '|')) {
      state.lastEntityToken = undefined;
      state.pos += 1;
      continue;
    }

    const numberEnd = matchErNumberBeforeRelation(line, pos);
    if (numberEnd !== -1) {
      state.lastEntityToken = undefined;
      state.pos = numberEnd;
      continue;
    }

    const wordCardEnd = matchErWordCardinalityBeforeRelation(line, pos);
    if (wordCardEnd !== -1) {
      state.lastEntityToken = undefined;
      state.pos = wordCardEnd;
      continue;
    }

    // Entity block opener (`BLOCK_START`)
    if (ch === '{') {
      state.pos = pos + 1;
      if (state.lastEntityToken !== undefined) {
        const entity = state.lastEntityToken;
        state.lastEntityToken = undefined;
        return { kind: 'open-entity', openIdx: pos, entity };
      }
      continue;
    }

    // Entity alias `[...]` preserves `lastEntityToken`
    if (ch === '[' && state.lastEntityToken !== undefined) {
      let scan = pos + 1;
      let closed = false;
      while (scan < line.length) {
        const aliasChar = line[scan];
        if (aliasChar === '"') {
          const closeQuote = line.indexOf('"', scan + 1);
          if (closeQuote === -1) {
            break;
          }
          scan = closeQuote + 1;
          continue;
        }
        if (aliasChar === '%' && line[scan + 1] === '%') {
          if (line[scan + 2] === '{') {
            const directiveEnd = line.indexOf('}%%', scan + 3);
            if (directiveEnd === -1) {
              state.inDirective = true;
              break;
            }
            scan = directiveEnd + 3;
            continue;
          }
          break;
        }
        if (aliasChar === ']') {
          state.pos = scan + 1;
          closed = true;
          break;
        }
        scan++;
      }
      if (closed) {
        continue;
      }
      state.pos = line.length;
      return undefined;
    }

    // `:::` class shorthand preserves `lastEntityToken`; single `:` resets it
    if (ch === ':') {
      if (next === ':' && line[pos + 2] === ':') {
        state.pos = skipErIdList(line, pos + 3);
        continue;
      }
      state.lastEntityToken = undefined;
      state.pos = pos + 1;
      continue;
    }

    // Keywords (case-insensitive at token start)
    const accMatch = matchErAccDirectiveAt(line, pos);
    if (accMatch) {
      state.lastEntityToken = undefined;
      if (accMatch.kind === 'descr-block') {
        state.inAccDescr = true;
        state.pos = accMatch.nextIdx;
        continue;
      }
      consumeRestOfLineForDirective(line, accMatch.nextIdx, state);
      return undefined;
    }

    if (matchesErDirectionKeywordAt(line, pos)) {
      state.lastEntityToken = undefined;
      consumeRestOfLineForDirective(line, pos + 9, state);
      return undefined;
    }

    if (matchesLowercaseWordAt(line, pos, 'classdef') && isErHorizontalSpace(line[pos + 8])) {
      state.lastEntityToken = undefined;
      consumeRestOfLineForDirective(line, pos + 8, state);
      return undefined;
    }

    if (
      (matchesLowercaseWordAt(line, pos, 'style') && isErHorizontalSpace(line[pos + 5])) ||
      (matchesLowercaseWordAt(line, pos, 'class') && isErHorizontalSpace(line[pos + 5]))
    ) {
      state.lastEntityToken = undefined;
      consumeRestOfLineForDirective(line, pos + 5, state);
      return undefined;
    }

    if (matchesLowercaseWordAt(line, pos, 'subgraph')) {
      const afterSubgraph = line[pos + 8];
      if (afterSubgraph === undefined || isErHorizontalSpace(afterSubgraph)) {
        const name = extractErSubgraphName(line, pos + 8);
        state.lastEntityToken = undefined;
        consumeRestOfLineForDirective(line, pos + 8, state);
        return {
          kind: 'subgraph',
          col: pos + 1,
          ...(name !== undefined ? { name } : {}),
        };
      }
    }

    if (
      matchesLowercaseWordAt(line, pos, 'end') &&
      (pos + 3 >= line.length || !isAsciiWordCharCode(line.charCodeAt(pos + 3)))
    ) {
      state.lastEntityToken = undefined;
      state.pos = pos + 3;
      return { kind: 'end' };
    }

    if (matchesLowercaseWordAt(line, pos, 'erdiagram')) {
      const afterHeader = line[pos + 9];
      if (
        afterHeader === undefined ||
        isErHorizontalSpace(afterHeader) ||
        afterHeader === ';' ||
        (afterHeader === '%' && line[pos + 10] === '%')
      ) {
        state.lastEntityToken = undefined;
        state.pos = pos + 9;
        continue;
      }
    }

    // `UNICODE_TEXT` run (erDiagram.jison line 93)
    const code = line.charCodeAt(pos);
    if (isErUnicodeTextCharCode(code)) {
      let end = pos + 1;
      while (end < line.length && isErUnicodeTextCharCode(line.charCodeAt(end))) {
        end++;
      }
      state.lastEntityToken = { name: line.slice(pos, end), col: pos + 1 };
      state.pos = end;
      continue;
    }

    state.lastEntityToken = undefined;
    state.pos = pos + 1;
  }

  return undefined;
};

/**
 * Performs a single-pass O(N) structural scan of a Mermaid ER diagram (`erDiagram`) to track
 * `ENTITY { ... }` attribute blocks, `subgraph ... end` blocks, `accDescr { ... }` blocks,
 * per-line structural contexts, and any illegal nested `{` inside an open entity block.
 *
 * Strictly distinguishes crow's-foot relationship braces (`o{`, `|{`, `}o`, `}|`) from entity
 * block delimiters while ignoring `%%` comments, `%%{...}%%` directives, `"..."` strings
 * (without backslash escaping), and backtick-quoted attribute tokens inside entity blocks.
 */
export function scanErDiagramStructure(
  rawLines: readonly string[],
  startLineIndex = 0
): ErDiagramStructure {
  const safeStart = Number.isFinite(startLineIndex)
    ? Math.max(0, Math.min(Math.floor(startLineIndex), rawLines.length))
    : 0;

  const lineContexts: ErDiagramLineContext[] = [];
  for (let i = 0; i < safeStart; i++) {
    lineContexts.push({ inEntityBlock: false, inSubgraph: false, inAccDescr: false });
  }

  const subgraphStack: ErDiagramBlockEntry[] = [];
  let activeEntityBlock: ErBlockStackFrame | undefined;
  let nestedBraceInEntity: ErDiagramStructure['nestedBraceInEntity'];
  let inAccDescr = false;
  let inDirective = false;

  for (let i = safeStart; i < rawLines.length; i++) {
    const line = rawLines[i];
    lineContexts.push({
      inEntityBlock: !inAccDescr && activeEntityBlock !== undefined,
      inSubgraph: !inAccDescr && subgraphStack.length > 0,
      inAccDescr,
    });

    if (!inDirective && isCommentRawLine(line)) {
      continue;
    }

    let inDoubleQuote = false;
    let inBacktick = false;
    const lineState: ErInitialScanState = {
      pos: 0,
      inDirective,
      inAccDescr,
      lastEntityToken: undefined,
    };

    while (lineState.pos < line.length) {
      if (activeEntityBlock !== undefined) {
        if (lineState.inDirective) {
          const directiveEnd = line.indexOf('}%%', lineState.pos);
          if (directiveEnd === -1) {
            lineState.pos = line.length;
            break;
          }
          lineState.inDirective = false;
          lineState.pos = directiveEnd + 3;
          continue;
        }

        const ch = line[lineState.pos];

        if (inDoubleQuote) {
          if (ch === '"') {
            inDoubleQuote = false;
          }
          lineState.pos++;
          continue;
        }

        if (inBacktick) {
          if (ch === '`') {
            inBacktick = false;
          }
          lineState.pos++;
          continue;
        }

        if (ch === '%' && line[lineState.pos + 1] === '%') {
          if (line[lineState.pos + 2] === '{') {
            const directiveEnd = line.indexOf('}%%', lineState.pos + 3);
            if (directiveEnd === -1) {
              lineState.inDirective = true;
              lineState.pos = line.length;
              break;
            }
            lineState.pos = directiveEnd + 3;
            continue;
          }
          lineState.pos = line.length;
          break;
        }

        if (ch === '"') {
          inDoubleQuote = true;
          lineState.pos++;
          continue;
        }

        if (ch === '`') {
          inBacktick = true;
          lineState.pos++;
          continue;
        }

        if (ch === '{') {
          nestedBraceInEntity ??= {
            line: i + 1,
            col: lineState.pos + 1,
            entityLine: activeEntityBlock.entry.line,
            ...(activeEntityBlock.entry.name !== undefined
              ? { entityName: activeEntityBlock.entry.name }
              : {}),
            rawLine: line,
          };
          activeEntityBlock.extraBraceDepth++;
          lineState.pos++;
          continue;
        }

        if (ch === '}') {
          if (activeEntityBlock.extraBraceDepth > 0) {
            activeEntityBlock.extraBraceDepth--;
          } else {
            activeEntityBlock = undefined;
            lineState.lastEntityToken = undefined;
          }
          lineState.pos++;
          continue;
        }

        lineState.pos++;
        continue;
      }

      const event = advanceErInitialUntilEvent(line, lineState);
      if (!event) {
        break;
      }
      if (event.kind === 'open-entity') {
        activeEntityBlock = {
          entry: {
            kind: 'entity',
            line: i + 1,
            col: event.entity.col,
            name: event.entity.name,
            rawLine: line,
          },
          extraBraceDepth: 0,
        };
        inDoubleQuote = false;
        inBacktick = false;
      } else if (event.kind === 'subgraph') {
        subgraphStack.push({
          kind: 'subgraph',
          line: i + 1,
          col: event.col,
          ...(event.name !== undefined ? { name: event.name } : {}),
          rawLine: line,
        });
      } else if (subgraphStack.length > 0) {
        subgraphStack.pop();
      }
    }

    inDirective = lineState.inDirective;
    inAccDescr = lineState.inAccDescr;
  }

  const unclosedBlocks: ErDiagramBlockEntry[] = activeEntityBlock
    ? [...subgraphStack, activeEntityBlock.entry]
    : [...subgraphStack];

  return {
    unclosedBlocks,
    ...(nestedBraceInEntity ? { nestedBraceInEntity } : {}),
    lineContexts,
  };
}

/**
 * Scans a single ER diagram line in `INITIAL` state (sharing the same token, crow's-foot, quote,
 * directive, and keyword rules as `scanErDiagramStructure`) to find an inline entity block span
 * with non-whitespace content between its opening `{` and matching `}` (or EOL if unclosed).
 *
 * Returns `undefined` for crow's-foot lines (`||--o{`), `accDescr {`, full-line comments, or
 * empty `{}` blocks.
 */
export function findInlineEntityBlockSpan(line: string): InlineEntityBlockSpan | undefined {
  if (isCommentRawLine(line)) {
    return undefined;
  }

  const lineState: ErInitialScanState = {
    pos: 0,
    inDirective: false,
    inAccDescr: false,
    lastEntityToken: undefined,
  };

  while (lineState.pos < line.length) {
    const event = advanceErInitialUntilEvent(line, lineState);
    if (!event) {
      return undefined;
    }
    if (event.kind !== 'open-entity') {
      continue;
    }

    const openIdx = event.openIdx;
    let extraBraceDepth = 0;
    let inDoubleQuote = false;
    let inBacktick = false;
    let hasContent = false;
    let closeIdx = line.length;

    while (lineState.pos < line.length) {
      const ch = line[lineState.pos];

      if (inDoubleQuote) {
        if (ch === '"') {
          inDoubleQuote = false;
        }
        lineState.pos++;
        continue;
      }

      if (inBacktick) {
        if (ch === '`') {
          inBacktick = false;
        }
        lineState.pos++;
        continue;
      }

      if (ch === '%' && line[lineState.pos + 1] === '%') {
        if (line[lineState.pos + 2] === '{') {
          const directiveEnd = line.indexOf('}%%', lineState.pos + 3);
          if (directiveEnd === -1) {
            lineState.pos = line.length;
            break;
          }
          lineState.pos = directiveEnd + 3;
          continue;
        }
        lineState.pos = line.length;
        break;
      }

      if (isErHorizontalSpace(ch)) {
        lineState.pos++;
        continue;
      }

      if (ch === '"') {
        hasContent = true;
        inDoubleQuote = true;
        lineState.pos++;
        continue;
      }

      if (ch === '`') {
        hasContent = true;
        inBacktick = true;
        lineState.pos++;
        continue;
      }

      if (ch === '{') {
        hasContent = true;
        extraBraceDepth++;
        lineState.pos++;
        continue;
      }

      if (ch === '}') {
        if (extraBraceDepth > 0) {
          extraBraceDepth--;
          lineState.pos++;
          continue;
        }
        closeIdx = lineState.pos;
        lineState.pos++;
        break;
      }

      hasContent = true;
      lineState.pos++;
    }

    if (hasContent) {
      return { openIdx, closeIdx };
    }
  }

  return undefined;
}

export interface ErParsedRelationshipLine {
  entityA: { start: number; end: number };
  relation: { start: number; end: number };
  entityB: { start: number; end: number };
  /** 0-based index immediately after `entityB` and any optional `:::idList` class shorthand */
  relationEndIdx: number;
  /** 0-based index where trimmed trailing text starts (or `line.length` if none) */
  restStartIdx: number;
  /** Trimmed remainder of the line after `entityB [:::idList]` */
  rest: string;
}

const ER_RESERVED_ENTITY_KEYWORDS = new Set([
  'erdiagram',
  'subgraph',
  'end',
  'classdef',
  'class',
  'style',
  'one',
  'many',
  'to',
]);

const ER_RESERVED_ROLE_WORDS = new Set([
  'erdiagram',
  'subgraph',
  'end',
  'classdef',
  'class',
  'style',
  'one',
  'many',
  'to',
  'only',
  'zero',
  'optionally',
  'direction',
]);

const COMMON_ER_TYPES = new Set([
  'int',
  'integer',
  'bigint',
  'smallint',
  'tinyint',
  'float',
  'double',
  'decimal',
  'numeric',
  'number',
  'real',
  'bool',
  'boolean',
  'bit',
  'string',
  'str',
  'text',
  'char',
  'varchar',
  'nvarchar',
  'clob',
  'blob',
  'binary',
  'varbinary',
  'bytea',
  'bytes',
  'date',
  'time',
  'datetime',
  'timestamp',
  'timestamptz',
  'interval',
  'uuid',
  'guid',
  'json',
  'jsonb',
  'xml',
  'enum',
  'money',
  'serial',
  'bigserial',
  'array',
  'map',
  'set',
  'list',
  'object',
  'any',
  'void',
  'long',
  'short',
  'byte',
  'uint',
  'int32',
  'int64',
  'float32',
  'float64',
]);

const ER_NON_RELATION_LINE_RE =
  /^\s*(?:erdiagram(?:\s|;|$)|subgraph(?:\s|$)|end(?:\s|;|$)|direction\s+(?:tb|bt|rl|lr)\b|classdef\s|class\s|style\s|acctitle\s*:|accdescr\s*[:{])/i;
const ER_ANGLE_TYPE_ARGS_RE = /^[\s\w*,.<>?[\]~-]+$/;
const ER_NUMERIC_TOKEN_RE = /^\d+(?:\.\d+)?$/;

const isErWordBoundaryAfter = (line: string, pos: number): boolean =>
  pos >= line.length || !isAsciiWordCharCode(line.charCodeAt(pos));

const isErOneLookaheadCharCode = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f ||
  code === 0x22 ||
  code === 0x27;

const skipErSpacesAndDirectives = (
  line: string,
  startPos: number,
  endLimit = line.length
): number => {
  let pos = startPos;
  while (pos < endLimit) {
    while (pos < endLimit && isErHorizontalSpace(line[pos])) {
      pos++;
    }
    if (pos + 2 < endLimit && line[pos] === '%' && line[pos + 1] === '%' && line[pos + 2] === '{') {
      const directiveEnd = line.indexOf('}%%', pos + 3);
      if (directiveEnd === -1 || directiveEnd + 3 > endLimit) {
        return endLimit;
      }
      pos = directiveEnd + 3;
      continue;
    }
    break;
  }
  return pos;
};

const matchErMultiWordPhraseAt = (line: string, pos: number, words: readonly string[]): number => {
  if (words.length === 0 || !matchesLowercaseWordAt(line, pos, words[0])) {
    return -1;
  }
  let scan = pos + words[0].length;
  for (let w = 1; w < words.length; w++) {
    if (!isErHorizontalSpace(line[scan])) {
      return -1;
    }
    while (scan < line.length && isErHorizontalSpace(line[scan])) {
      scan++;
    }
    if (!matchesLowercaseWordAt(line, scan, words[w])) {
      return -1;
    }
    scan += words[w].length;
  }
  return isErWordBoundaryAfter(line, scan) ? scan : -1;
};

const matchErCardinalityAt = (line: string, pos: number): number => {
  if (pos >= line.length) {
    return -1;
  }
  const ch = line[pos];
  const next = line[pos + 1];

  // Multi-word aliases (matching `erDiagram.jison` lines 58-73)
  if (ch === 'o' || ch === 'O') {
    const oneOrZero = matchErMultiWordPhraseAt(line, pos, ['one', 'or', 'zero']);
    if (oneOrZero !== -1) {
      return oneOrZero;
    }
    const oneOrMore = matchErMultiWordPhraseAt(line, pos, ['one', 'or', 'more']);
    if (oneOrMore !== -1) {
      return oneOrMore;
    }
    const oneOrMany = matchErMultiWordPhraseAt(line, pos, ['one', 'or', 'many']);
    if (oneOrMany !== -1) {
      return oneOrMany;
    }
    const onlyOne = matchErMultiWordPhraseAt(line, pos, ['only', 'one']);
    if (onlyOne !== -1) {
      return onlyOne;
    }
  } else if (ch === 'z' || ch === 'Z') {
    const zeroOrOne = matchErMultiWordPhraseAt(line, pos, ['zero', 'or', 'one']);
    if (zeroOrOne !== -1) {
      return zeroOrOne;
    }
    const zeroOrMore = matchErMultiWordPhraseAt(line, pos, ['zero', 'or', 'more']);
    if (zeroOrMore !== -1) {
      return zeroOrMore;
    }
    const zeroOrMany = matchErMultiWordPhraseAt(line, pos, ['zero', 'or', 'many']);
    if (zeroOrMany !== -1) {
      return zeroOrMany;
    }
  }

  // Parameterized & symbol cardinality forms
  if (ch === 'm' || ch === 'M') {
    if (
      matchesLowercaseWordAt(line, pos, 'many(0)') ||
      matchesLowercaseWordAt(line, pos, 'many(1)')
    ) {
      return pos + 7;
    }
    if (matchesLowercaseWordAt(line, pos, 'many') && isErWordBoundaryAfter(line, pos + 4)) {
      return pos + 4;
    }
    return -1;
  }

  if ((ch === '1' || ch === '0') && next === '+') {
    return pos + 2;
  }

  if (ch === '|' && (next === '|' || next === '{' || next === 'o' || next === 'O')) {
    return pos + 2;
  }
  if (ch === '}' && (next === '|' || next === 'o' || next === 'O')) {
    return pos + 2;
  }
  if ((ch === 'o' || ch === 'O') && (next === '|' || next === '{')) {
    return pos + 2;
  }
  if ((ch === 'u' || ch === 'U') && (next === '.' || next === '-' || next === '|')) {
    return pos + 1;
  }

  // Single-word `one`
  if (
    (ch === 'o' || ch === 'O') &&
    matchesLowercaseWordAt(line, pos, 'one') &&
    isErWordBoundaryAfter(line, pos + 3)
  ) {
    return pos + 3;
  }

  // Numeric `1` cardinality (`erDiagram.jison` lines 75-77)
  if (ch === '1' && isErWordBoundaryAfter(line, pos + 1) && next !== '+') {
    if (isErRelationLineAt(line, pos + 1)) {
      return pos + 1;
    }
    if (isErHorizontalSpace(next)) {
      let scan = pos + 2;
      while (scan < line.length && isErHorizontalSpace(line[scan])) {
        scan++;
      }
      if (scan < line.length && isErOneLookaheadCharCode(line.charCodeAt(scan))) {
        return pos + 1;
      }
    }
  }

  return -1;
};

const matchErRelationTypeAt = (line: string, pos: number): number => {
  if (pos >= line.length) {
    return -1;
  }
  if (isErRelationLineAt(line, pos)) {
    return pos + 2;
  }
  if (line[pos] === 'o' || line[pos] === 'O') {
    const optTo = matchErMultiWordPhraseAt(line, pos, ['optionally', 'to']);
    if (optTo !== -1) {
      return optTo;
    }
  }
  if (
    (line[pos] === 't' || line[pos] === 'T') &&
    matchesLowercaseWordAt(line, pos, 'to') &&
    isErWordBoundaryAfter(line, pos + 2)
  ) {
    return pos + 2;
  }
  return -1;
};

const consumeErEntityName = (
  line: string,
  pos: number,
  endLimit = line.length
): { start: number; end: number } | undefined => {
  if (pos >= endLimit) {
    return undefined;
  }
  if (line[pos] === '"') {
    const close = line.indexOf('"', pos + 1);
    if (close <= pos + 1 || close >= endLimit) {
      return undefined;
    }
    const inner = line.slice(pos + 1, close);
    if (inner.includes('%') || inner.includes('\\')) {
      return undefined;
    }
    return { start: pos, end: close + 1 };
  }
  const firstCode = line.charCodeAt(pos);
  if (!isErUnicodeTextCharCode(firstCode)) {
    return undefined;
  }
  let end = pos + 1;
  while (end < endLimit && isErUnicodeTextCharCode(line.charCodeAt(end))) {
    end++;
  }
  const token = line.slice(pos, end);
  const lower = token.toLowerCase();
  if (ER_RESERVED_ENTITY_KEYWORDS.has(lower)) {
    return undefined;
  }
  if (firstCode >= 0x30 && firstCode <= 0x39 && !ER_NUMERIC_TOKEN_RE.test(token)) {
    return undefined;
  }
  if (
    token.startsWith('--') ||
    token.startsWith('..') ||
    token.startsWith('.-') ||
    token.startsWith('-.')
  ) {
    return undefined;
  }
  if (lower.startsWith('u') && (token[1] === '.' || token[1] === '-')) {
    return undefined;
  }
  if (token === '1' && (end < endLimit || endLimit === line.length)) {
    if (isErRelationLineAt(line, end)) {
      return undefined;
    }
    if (isErHorizontalSpace(line[end])) {
      let scan = end + 1;
      while (scan < line.length && isErHorizontalSpace(line[scan])) {
        scan++;
      }
      if (scan < line.length && isErOneLookaheadCharCode(line.charCodeAt(scan))) {
        return undefined;
      }
    }
  }
  if (lower === 'u' && end < endLimit && line[end] === '|') {
    return undefined;
  }
  if (lower === 'o' && end < endLimit && (line[end] === '{' || line[end] === '|')) {
    return undefined;
  }
  return { start: pos, end };
};

const consumeErStyleClassList = (
  line: string,
  startPos: number,
  endLimit = line.length
): number => {
  let scan = skipErSpacesAndDirectives(line, startPos, endLimit);
  if (scan + 2 >= endLimit || !line.startsWith(':::', scan)) {
    return startPos;
  }
  scan = skipErSpacesAndDirectives(line, scan + 3, endLimit);
  while (scan < endLimit) {
    if (startsErRelationTokenAt(line, scan)) {
      return -1;
    }
    const idStart = scan;
    const firstCode = line.charCodeAt(scan);
    if (firstCode >= 0x30 && firstCode <= 0x39) {
      return -1;
    }
    while (scan < endLimit && isErUnicodeTextCharCode(line.charCodeAt(scan))) {
      scan++;
    }
    if (scan === idStart) {
      return -1;
    }
    const idToken = line.slice(idStart, scan);
    const idLower = idToken.toLowerCase();
    if (
      ER_RESERVED_ENTITY_KEYWORDS.has(idLower) ||
      idToken.startsWith('--') ||
      idToken.startsWith('..') ||
      idToken.startsWith('.-') ||
      idToken.startsWith('-.') ||
      (idLower.startsWith('u') && (idToken[1] === '.' || idToken[1] === '-')) ||
      (idLower === 'u' && scan < endLimit && line[scan] === '|') ||
      (idLower === 'o' && scan < endLimit && (line[scan] === '{' || line[scan] === '|'))
    ) {
      return -1;
    }
    const afterId = scan;
    const commaCheck = skipErSpacesAndDirectives(line, afterId, endLimit);
    if (commaCheck < endLimit && line[commaCheck] === ',') {
      scan = skipErSpacesAndDirectives(line, commaCheck + 1, endLimit);
      continue;
    }
    return afterId;
  }
  return -1;
};

/**
 * Strictly O(L) parser for a Mermaid ER relationship prefix
 * `entityA [:::idList] relationSpec entityB [:::idList]`.
 *
 * Supports all valid `erDiagram.jison` cardinality and word/numeric aliases (including
 * `||--o{`, `}o--||`, `1..1`, `1--1`, `1..1+`, `1--0+`, `u--o{`, `one--o{`, `many--o{`,
 * `1--one or more`, `many(0)`, `many(1)`, `to`, `optionally to`, quoted `"My Entity"`, and
 * `:::c1,c2`), while strictly rejecting entity aliases `[...]` in relationships.
 */
export function parseErRelationshipLine(line: string): ErParsedRelationshipLine | undefined {
  if (isCommentRawLine(line) || ER_NON_RELATION_LINE_RE.test(line)) {
    return undefined;
  }

  let pos = skipErSpacesAndDirectives(line, 0);
  if (pos >= line.length) {
    return undefined;
  }

  const entityA = consumeErEntityName(line, pos);
  if (!entityA) {
    return undefined;
  }

  pos = consumeErStyleClassList(line, entityA.end);
  if (pos === -1) {
    return undefined;
  }
  pos = skipErSpacesAndDirectives(line, pos);
  if (line[pos] === '[') {
    return undefined;
  }

  const relationStart = pos;
  const card1End = matchErCardinalityAt(line, pos);
  if (card1End === -1) {
    return undefined;
  }
  pos = skipErSpacesAndDirectives(line, card1End);
  const relationTypeEnd = matchErRelationTypeAt(line, pos);
  if (relationTypeEnd === -1) {
    return undefined;
  }
  pos = skipErSpacesAndDirectives(line, relationTypeEnd);
  const card2End = matchErCardinalityAt(line, pos);
  if (card2End === -1) {
    return undefined;
  }
  const relationEnd = card2End;
  pos = skipErSpacesAndDirectives(line, relationEnd);

  const entityB = consumeErEntityName(line, pos);
  if (!entityB) {
    return undefined;
  }
  const afterEntityB = consumeErStyleClassList(line, entityB.end);
  if (afterEntityB === -1) {
    return undefined;
  }

  const restStartIdx = skipErSpacesAndDirectives(line, afterEntityB);
  if (line[restStartIdx] === '[') {
    return undefined;
  }
  const rest = line.slice(restStartIdx).trim();

  return {
    entityA,
    relation: { start: relationStart, end: relationEnd },
    entityB,
    relationEndIdx: afterEntityB,
    restStartIdx,
    rest,
  };
}

const lineOpensErEntityBlock = (line: string): boolean => {
  if (!line.includes('{') || isCommentRawLine(line)) {
    return false;
  }
  const state: ErInitialScanState = {
    pos: 0,
    inDirective: false,
    inAccDescr: false,
    lastEntityToken: undefined,
  };
  while (state.pos < line.length) {
    const event = advanceErInitialUntilEvent(line, state);
    if (!event) {
      return false;
    }
    if (event.kind === 'open-entity') {
      return true;
    }
  }
  return false;
};

type ErAttrTokenKind = 'word' | 'key' | 'comment' | 'comma' | 'semi' | 'question';

interface ErAttrToken {
  kind: ErAttrTokenKind;
  text: string;
  start: number;
  end: number;
}

const tokenizeErAttributeBody = (body: string): ErAttrToken[] => {
  const tokens: ErAttrToken[] = [];
  const lastBacktick = body.lastIndexOf('`');
  const lastTilde = body.lastIndexOf('~');
  let pos = 0;

  while (pos < body.length) {
    while (pos < body.length && isErHorizontalSpace(body[pos])) {
      pos++;
    }
    if (pos >= body.length) {
      break;
    }
    const ch = body[pos];
    if (ch === '"') {
      const close = body.indexOf('"', pos + 1);
      const end = close !== -1 ? close + 1 : body.length;
      tokens.push({ kind: 'comment', text: body.slice(pos, end), start: pos, end });
      pos = end;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', text: ',', start: pos, end: pos + 1 });
      pos++;
      continue;
    }
    if (ch === ';') {
      tokens.push({ kind: 'semi', text: ';', start: pos, end: pos + 1 });
      pos++;
      continue;
    }
    if (ch === '?') {
      tokens.push({ kind: 'question', text: '?', start: pos, end: pos + 1 });
      pos++;
      continue;
    }

    const start = pos;
    let parenDepth = 0;
    let inBacktick = false;
    let inTilde = false;
    while (pos < body.length) {
      const c = body[pos];
      if (inBacktick) {
        if (c === '`') {
          inBacktick = false;
        }
        pos++;
        continue;
      }
      if (inTilde) {
        if (c === '~') {
          inTilde = false;
        }
        pos++;
        continue;
      }
      if (c === '`' && lastBacktick > pos) {
        inBacktick = true;
        pos++;
        continue;
      }
      if (c === '~' && lastTilde > pos) {
        inTilde = true;
        pos++;
        continue;
      }
      if (c === '(') {
        parenDepth++;
        pos++;
        continue;
      }
      if (c === ')' && parenDepth > 0) {
        parenDepth--;
        pos++;
        continue;
      }
      if (
        parenDepth === 0 &&
        (isErHorizontalSpace(c) ||
          c === ',' ||
          c === ';' ||
          c === '"' ||
          (c === '?' && pos > start))
      ) {
        break;
      }
      pos++;
    }

    const text = body.slice(start, pos);
    tokens.push({
      kind: ER_ATTRIBUTE_KEY_RE.test(text) ? 'key' : 'word',
      text,
      start,
      end: pos,
    });
  }

  return tokens;
};

const hasErAttributePrefixSyntaxError = (text: string): boolean => {
  const trimmed = text.trimStart();
  if (trimmed.length === 0) {
    return false;
  }
  const first = trimmed[0];
  if (first === '+' || first === '-' || first === '#') {
    return true;
  }
  if (first === '~') {
    let firstTokenEnd = 1;
    while (firstTokenEnd < trimmed.length && !isErHorizontalSpace(trimmed[firstTokenEnd])) {
      firstTokenEnd++;
    }
    if (!trimmed.slice(1, firstTokenEnd).includes('~')) {
      return true;
    }
  }

  const lastBacktick = text.lastIndexOf('`');
  const lastTilde = text.lastIndexOf('~');
  let inDoubleQuote = false;
  let inBacktick = false;
  let inTilde = false;
  let parenDepth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }
    if (ch === '~' && lastTilde > i) {
      inTilde = true;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth--;
      continue;
    }
    if (parenDepth > 0 && isErHorizontalSpace(ch)) {
      return true;
    }
    if (ch === ':' || ch === '<' || ch === '>' || ch === ';') {
      return true;
    }
  }

  return false;
};

interface ErAdjacentKeyPair {
  prevEnd: number;
  nextStart: number;
}

const findErAdjacentKeyPairs = (tokens: readonly ErAttrToken[]): ErAdjacentKeyPair[] => {
  const pairs: ErAdjacentKeyPair[] = [];
  let attrWords = 0;
  let inKeys = false;
  let lastKeyToken: ErAttrToken | undefined;

  for (const token of tokens) {
    if (token.kind === 'word') {
      if (inKeys) {
        attrWords = 1;
        inKeys = false;
        lastKeyToken = undefined;
      } else {
        attrWords++;
      }
    } else if (token.kind === 'question') {
      // Optional `?` after `attributeType` stays within the leading attribute prefix
    } else if (token.kind === 'comment') {
      attrWords = 0;
      inKeys = false;
      lastKeyToken = undefined;
    } else if (token.kind === 'comma' || token.kind === 'semi') {
      lastKeyToken = undefined;
    } else if (token.kind === 'key' && attrWords >= 2) {
      inKeys = true;
      if (lastKeyToken !== undefined) {
        pairs.push({ prevEnd: lastKeyToken.end, nextStart: token.start });
      }
      lastKeyToken = token;
    }
  }

  return pairs;
};

const normalizeErAdjacentKeysInBody = (
  body: string
): { fixedBody: string; pairs: ErAdjacentKeyPair[] } => {
  const tokens = tokenizeErAttributeBody(body);
  const pairs = findErAdjacentKeyPairs(tokens);
  if (pairs.length === 0) {
    return { fixedBody: body, pairs };
  }

  // Strip unquoted trailing `;` tokens while splicing `, ` between adjacent keys
  const semiIndices = new Set<number>();
  for (const token of tokens) {
    if (token.kind === 'semi') {
      semiIndices.add(token.start);
    }
  }

  const pairByPrevEnd = new Map<number, number>();
  for (const pair of pairs) {
    pairByPrevEnd.set(pair.prevEnd, pair.nextStart);
  }

  let out = '';
  let cursor = 0;
  for (let i = 0; i <= body.length; i++) {
    const nextKeyStart = pairByPrevEnd.get(i);
    if (nextKeyStart !== undefined && i >= cursor) {
      out += body.slice(cursor, i) + ', ';
      cursor = nextKeyStart;
      i = nextKeyStart - 1;
      continue;
    }
    if (i < body.length && semiIndices.has(i) && i >= cursor) {
      out += body.slice(cursor, i);
      cursor = i + 1;
    }
  }
  out += body.slice(cursor);
  return { fixedBody: out.trim(), pairs };
};

interface ErAttrBodySlice {
  bodyStart: number;
  bodyEnd: number;
  isInline: boolean;
}

const extractErAttributeBodySlice = (
  line: string,
  inEntityBlock: boolean,
  inlineSpan?: InlineEntityBlockSpan
): ErAttrBodySlice | undefined => {
  if (inEntityBlock) {
    // Stop before a closing `}` on the same line (outside `"..."` and `` `...` ``)
    let inDoubleQuote = false;
    let inBacktick = false;
    let bodyEnd = line.length;
    for (let i = 0; i < line.length; i++) {
      const ch = line.charAt(i);
      if (inDoubleQuote) {
        if (ch === '"') {
          inDoubleQuote = false;
        }
        continue;
      }
      if (inBacktick) {
        if (ch === '`') {
          inBacktick = false;
        }
        continue;
      }
      if (ch === '"') {
        inDoubleQuote = true;
        continue;
      }
      if (ch === '`') {
        inBacktick = true;
        continue;
      }
      if (ch === '}') {
        bodyEnd = i;
        break;
      }
    }
    if (line.slice(0, bodyEnd).trim().length === 0) {
      return undefined;
    }
    return { bodyStart: 0, bodyEnd, isInline: false };
  }
  if (inlineSpan !== undefined) {
    const bodyStart = inlineSpan.openIdx + 1;
    const bodyEnd = inlineSpan.closeIdx;
    if (line.slice(bodyStart, bodyEnd).trim().length === 0) {
      return undefined;
    }
    return { bodyStart, bodyEnd, isInline: true };
  }
  return undefined;
};

const buildErAttributeSuggestion = (
  line: string,
  slice: ErAttrBodySlice,
  fixedBody: string
): string | undefined => {
  const cleanBody = fixedBody.trim();
  if (!cleanBody || line.length > MAX_SUGGESTION_LENGTH) {
    return undefined;
  }
  if (!slice.isInline) {
    if (slice.bodyEnd < line.length) {
      const suffix = line.slice(slice.bodyEnd).trimEnd();
      return `${cleanBody} ${suffix}`;
    }
    return cleanBody;
  }
  const prefix = line.slice(0, slice.bodyStart).trimStart();
  const suffix = slice.bodyEnd < line.length ? line.slice(slice.bodyEnd).trimEnd() : '';
  const hadLeadingSpace = isErHorizontalSpace(line[slice.bodyStart]);
  const hadTrailingSpace =
    slice.bodyEnd > slice.bodyStart && isErHorizontalSpace(line[slice.bodyEnd - 1]);
  const leadSpace = hadLeadingSpace ? ' ' : '';
  const trailSpace = hadTrailingSpace && suffix ? ' ' : '';
  return `${prefix}${leadSpace}${cleanBody}${trailSpace}${suffix}`;
};

const findErAttrSpaceSeparatedKeys = (
  line: string,
  lineNumber: number,
  slice: ErAttrBodySlice
): DiagnosticMistakeMatch | undefined => {
  const body = line.slice(slice.bodyStart, slice.bodyEnd);
  const tokens = tokenizeErAttributeBody(body);
  const pairs = findErAdjacentKeyPairs(tokens);
  if (pairs.length === 0) {
    return undefined;
  }

  // Guard: ensure the leading `type name` prefix before the first key has no syntax errors
  const firstKeyToken = tokens.find((token) => token.kind === 'key');
  const prefixSlice = firstKeyToken ? body.slice(0, firstKeyToken.start) : body;
  if (hasErAttributePrefixSyntaxError(prefixSlice)) {
    return undefined;
  }

  const { fixedBody } = normalizeErAdjacentKeysInBody(body);
  return {
    code: 'ER_ATTR_SPACE_SEPARATED_KEYS',
    line: lineNumber,
    column: slice.bodyStart + pairs[0].nextStart + 1,
    hint: "ER attribute keys ('PK', 'FK', 'UK') must be separated by commas (e.g. 'PK, FK').",
    suggestion: buildErAttributeSuggestion(line, slice, fixedBody),
  };
};

const extractErBaseType = (token: string): string => {
  let end = token.length;
  for (let i = 0; i < token.length; i++) {
    const ch = token.charAt(i);
    if (ch === '(' || ch === '[' || ch === '?' || ch === '~' || ch === '<') {
      end = i;
      break;
    }
  }
  return token.slice(0, end).toLowerCase();
};

const findUnquotedErCharIndex = (text: string, target: string): number => {
  const lastBacktick = text.lastIndexOf('`');
  const lastTilde = text.lastIndexOf('~');
  let inDoubleQuote = false;
  let inBacktick = false;
  let inTilde = false;
  let parenDepth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }
    if (ch === '~' && lastTilde > i) {
      inTilde = true;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth--;
      continue;
    }
    if (parenDepth === 0 && ch === target) {
      return i;
    }
  }
  return -1;
};

const stripUnquotedErSemicolons = (text: string): { changed: boolean; text: string } => {
  if (!text.includes(';')) {
    return { changed: false, text };
  }
  const lastBacktick = text.lastIndexOf('`');
  const lastTilde = text.lastIndexOf('~');
  let inDoubleQuote = false;
  let inBacktick = false;
  let inTilde = false;
  let out = '';
  let cursor = 0;
  let changed = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }
    if (ch === '~' && lastTilde > i) {
      inTilde = true;
      continue;
    }
    if (ch === ';') {
      changed = true;
      out += text.slice(cursor, i);
      const next = text[i + 1];
      if (next !== undefined && !isErHorizontalSpace(next)) {
        out += ' ';
      }
      cursor = i + 1;
    }
  }
  if (!changed) {
    return { changed: false, text };
  }
  out += text.slice(cursor);
  return { changed: true, text: out.trim() };
};

const convertErAngleGenerics = (
  text: string
): { changed: boolean; text: string; firstOpenIdx: number; hasConflictingTilde: boolean } => {
  const lastCloseAngle = text.lastIndexOf('>');
  if (lastCloseAngle === -1 || !text.includes('<')) {
    return { changed: false, text, firstOpenIdx: -1, hasConflictingTilde: false };
  }

  const lastBacktick = text.lastIndexOf('`');
  const lastTilde = text.lastIndexOf('~');
  const angleStack: number[] = [];
  const spans: { openIdx: number; closeIdx: number }[] = [];
  let inDoubleQuote = false;
  let inBacktick = false;
  let inTilde = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }
    if (ch === '~' && lastTilde > i) {
      inTilde = true;
      continue;
    }

    if (ch === '<' && i < lastCloseAngle) {
      if (angleStack.length > 0) {
        angleStack.push(i);
      } else if (i > 0) {
        const prevCode = text.charCodeAt(i - 1);
        if (isAsciiWordCharCode(prevCode) || prevCode >= 0x80 || text[i - 1] === '.') {
          angleStack.push(i);
        }
      }
      continue;
    }

    if (ch === '>' && angleStack.length > 0) {
      const openIdx = angleStack.pop();
      if (openIdx !== undefined && angleStack.length === 0) {
        const typeArgs = text.slice(openIdx + 1, i);
        const afterCh = text[i + 1];
        const validBoundary =
          afterCh === undefined ||
          isErHorizontalSpace(afterCh) ||
          afterCh === '?' ||
          afterCh === '[' ||
          afterCh === ':' ||
          afterCh === ',' ||
          afterCh === ';';
        if (
          typeArgs.trim().length > 0 &&
          !typeArgs.includes('--') &&
          !typeArgs.includes('..') &&
          ER_ANGLE_TYPE_ARGS_RE.test(typeArgs) &&
          validBoundary
        ) {
          spans.push({ openIdx, closeIdx: i });
        }
      }
    }
  }

  if (spans.length === 0) {
    return { changed: false, text, firstOpenIdx: -1, hasConflictingTilde: false };
  }

  const hasConflictingTilde =
    spans.length > 1 ||
    text.slice(0, spans[0].openIdx).includes('~') ||
    text.includes('~', spans[0].closeIdx + 1);

  let out = '';
  let cursor = 0;
  for (const span of spans) {
    const inner = text.slice(span.openIdx + 1, span.closeIdx).replace(/[<>]/g, '~');
    out += `${text.slice(cursor, span.openIdx)}~${inner}~`;
    cursor = span.closeIdx + 1;
  }
  out += text.slice(cursor);
  return { changed: true, text: out, firstOpenIdx: spans[0].openIdx, hasConflictingTilde };
};

const collapseErParenDelimiterSpaces = (
  inner: string
): { collapsed: string; firstRemovedOffset: number } => {
  let collapsed = '';
  let firstRemovedOffset = -1;
  let pos = 0;

  while (pos < inner.length) {
    if (isErHorizontalSpace(inner[pos])) {
      const runStart = pos;
      while (pos < inner.length && isErHorizontalSpace(inner[pos])) {
        pos++;
      }
      const prevChar = runStart > 0 ? inner[runStart - 1] : undefined;
      const nextChar = pos < inner.length ? inner[pos] : undefined;
      const adjacentToDelimiter =
        prevChar === undefined || nextChar === undefined || prevChar === ',' || nextChar === ',';
      if (adjacentToDelimiter) {
        if (firstRemovedOffset === -1) {
          firstRemovedOffset = runStart;
        }
      } else {
        collapsed += inner.slice(runStart, pos);
      }
      continue;
    }
    collapsed += inner[pos];
    pos++;
  }

  return { collapsed, firstRemovedOffset };
};

interface ErParenSpaceSpan {
  openIdx: number;
  closeIdx: number;
  collapsed: string;
  firstSpaceIdx: number;
}

const fixErParenSpaces = (
  text: string
): { changed: boolean; text: string; firstSpaceIdx: number } => {
  const lastCloseParen = text.lastIndexOf(')');
  if (lastCloseParen === -1 || !text.includes('(')) {
    return { changed: false, text, firstSpaceIdx: -1 };
  }

  const lastBacktick = text.lastIndexOf('`');
  const lastTilde = text.lastIndexOf('~');
  const parenStack: number[] = [];
  const spans: ErParenSpaceSpan[] = [];
  let inDoubleQuote = false;
  let inBacktick = false;
  let inTilde = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }
    if (ch === '~' && lastTilde > i) {
      inTilde = true;
      continue;
    }

    if (ch === '(' && i < lastCloseParen) {
      if (parenStack.length > 0) {
        parenStack.push(i);
      } else if (i > 0) {
        const prevCode = text.charCodeAt(i - 1);
        if (isAsciiWordCharCode(prevCode) || prevCode >= 0x80) {
          parenStack.push(i);
        }
      }
      continue;
    }

    if (ch === ')' && parenStack.length > 0) {
      const openIdx = parenStack.pop();
      if (openIdx !== undefined && parenStack.length === 0) {
        const inner = text.slice(openIdx + 1, i);
        const { collapsed, firstRemovedOffset } = collapseErParenDelimiterSpaces(inner);
        if (
          firstRemovedOffset === -1 ||
          collapsed.length === 0 ||
          collapsed.includes(' ') ||
          collapsed.includes('\t')
        ) {
          continue;
        }
        // Require an attribute name token following `word(...)` (with optional `[]` / `?`)
        let after = i + 1;
        while (after < text.length && (text[after] === '[' || text[after] === ']')) {
          after++;
        }
        if (text[after] === '?') {
          after++;
        }
        if (!isErHorizontalSpace(text[after])) {
          continue;
        }
        while (after < text.length && isErHorizontalSpace(text[after])) {
          after++;
        }
        if (after >= text.length || text[after] === '"' || text[after] === '}') {
          continue;
        }
        spans.push({
          openIdx,
          closeIdx: i,
          collapsed,
          firstSpaceIdx: openIdx + 1 + firstRemovedOffset,
        });
      }
    }
  }

  if (spans.length === 0) {
    return { changed: false, text, firstSpaceIdx: -1 };
  }

  let out = '';
  let cursor = 0;
  for (const span of spans) {
    out += `${text.slice(cursor, span.openIdx + 1)}${span.collapsed}`;
    cursor = span.closeIdx;
  }
  out += text.slice(cursor);
  return { changed: true, text: out, firstSpaceIdx: spans[0].firstSpaceIdx };
};

const consumeFirstErTypeToken = (text: string): { token: string; rest: string } => {
  const trimmed = text.trimStart();
  if (trimmed.length === 0 || trimmed.startsWith('"')) {
    return { token: '', rest: trimmed };
  }
  const lastBacktick = trimmed.lastIndexOf('`');
  const lastTilde = trimmed.lastIndexOf('~');
  let pos = 0;
  let parenDepth = 0;
  let inBacktick = false;
  let inTilde = false;

  while (pos < trimmed.length) {
    const ch = trimmed[pos];
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      pos++;
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      pos++;
      continue;
    }
    if (ch === '`' && lastBacktick > pos) {
      inBacktick = true;
      pos++;
      continue;
    }
    if (ch === '~' && lastTilde > pos) {
      inTilde = true;
      pos++;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      pos++;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth--;
      pos++;
      continue;
    }
    if (parenDepth === 0 && isErHorizontalSpace(ch)) {
      break;
    }
    pos++;
  }

  let token = trimmed.slice(0, pos);
  let rest = trimmed.slice(pos).trim();
  if (
    token.length > 0 &&
    !token.endsWith('?') &&
    (rest === '?' || (rest.startsWith('?') && isErHorizontalSpace(rest[1])))
  ) {
    token = `${token}?`;
    rest = rest.slice(1).trim();
  }

  return { token, rest };
};

const lineHasErStyleSeparator = (line: string): boolean => {
  if (!line.includes(':::')) {
    return false;
  }
  const lastBacktick = line.lastIndexOf('`');
  const lastTilde = line.lastIndexOf('~');
  let inDoubleQuote = false;
  let inBacktick = false;
  let inTilde = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }
    if (ch === '~' && lastTilde > i) {
      inTilde = true;
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      if (line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd !== -1) {
          i = directiveEnd + 2;
          continue;
        }
      }
      break;
    }
    if (ch === '{') {
      break;
    }
    if (line.startsWith(':::', i)) {
      return true;
    }
  }
  return false;
};

const findErInvalidAttributeSyntax = (
  line: string,
  lineNumber: number,
  slice: ErAttrBodySlice,
  structure: ErDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  // Stranded top-level guard: when an entity block is unclosed, yield top-level lines to Priority 6
  if (
    !slice.isInline &&
    structure.unclosedBlocks.some((b) => b.kind === 'entity') &&
    (ER_NON_RELATION_LINE_RE.test(line) ||
      lineOpensErEntityBlock(line) ||
      lineHasErStyleSeparator(line) ||
      parseErRelationshipLine(line) !== undefined ||
      findErInvalidArrowMatch(line) !== undefined)
  ) {
    return undefined;
  }

  const rawBody = line.slice(slice.bodyStart, slice.bodyEnd);
  const leadingSpaces = rawBody.length - rawBody.trimStart().length;
  const trimmedBody = rawBody.trim();
  if (trimmedBody.length === 0) {
    return undefined;
  }

  let hasVisibility = false;
  let hasSemi = false;
  let hasGeneric = false;
  let hasColon = false;
  let hasParenSpace = false;
  let firstErrorOffset = -1;
  let canEmitSuggestion = true;

  const recordOffset = (offset: number): void => {
    if (offset >= 0 && (firstErrorOffset === -1 || offset < firstErrorOffset)) {
      firstErrorOffset = offset;
    }
  };

  // Scan original trimmedBody offsets for accurate caret placement
  const originalSemiIdx = findUnquotedErCharIndex(trimmedBody, ';');
  const originalColonIdx = findUnquotedErCharIndex(trimmedBody, ':');
  const originalGeneric = convertErAngleGenerics(trimmedBody);
  const originalParenSpace = fixErParenSpaces(trimmedBody);

  let working = trimmedBody;

  // (3e) Leading UML visibility prefix (`+`, `-`, `#`, or single `~`) before `>= 2` tokens
  const firstChar = working[0];
  let isLeadingVisibility = firstChar === '+' || firstChar === '-' || firstChar === '#';
  if (!isLeadingVisibility && firstChar === '~') {
    let firstTokenEnd = 1;
    while (firstTokenEnd < working.length && !isErHorizontalSpace(working[firstTokenEnd])) {
      firstTokenEnd++;
    }
    if (!working.slice(1, firstTokenEnd).includes('~')) {
      isLeadingVisibility = true;
    }
  }
  if (isLeadingVisibility) {
    const afterVisibility = working.slice(1).trimStart();
    const afterVisibilityTokens = tokenizeErAttributeBody(afterVisibility);
    const hasTwoParts =
      afterVisibilityTokens.length >= 2 ||
      (afterVisibility.length > 0 && findUnquotedErCharIndex(afterVisibility, ':') !== -1);
    if (hasTwoParts) {
      hasVisibility = true;
      recordOffset(0);
      working = afterVisibility;
    }
  }

  // (3b) Unquoted semicolons
  const semiResult = stripUnquotedErSemicolons(working);
  if (semiResult.changed) {
    hasSemi = true;
    if (originalSemiIdx !== -1) {
      recordOffset(originalSemiIdx);
    } else if (firstErrorOffset === -1) {
      recordOffset(working.length - 1);
    }
    working = semiResult.text;
  }

  // (3c) Angle-bracket generics `word<typeArgs>` -> `word~typeArgs~`
  const genericResult = convertErAngleGenerics(working);
  if (genericResult.changed) {
    hasGeneric = true;
    if (originalGeneric.firstOpenIdx !== -1) {
      recordOffset(originalGeneric.firstOpenIdx);
    } else if (firstErrorOffset === -1) {
      recordOffset(genericResult.firstOpenIdx);
    }
    if (genericResult.hasConflictingTilde) {
      canEmitSuggestion = false;
    }
    working = genericResult.text;
  }

  // (3a) Unquoted/non-backtick-quoted/non-tilde `:` (`id: int PK` -> `int id PK`)
  const colonIdx = findUnquotedErCharIndex(working, ':');
  if (colonIdx !== -1) {
    hasColon = true;
    if (originalColonIdx !== -1) {
      recordOffset(originalColonIdx);
    } else if (firstErrorOffset === -1) {
      recordOffset(colonIdx);
    }
    const leftSide = working.slice(0, colonIdx).trim();
    const rightSide = working.slice(colonIdx + 1).trim();
    const leftTokens = tokenizeErAttributeBody(leftSide);
    if (
      leftSide.length === 0 ||
      working.startsWith(':::', colonIdx) ||
      findUnquotedErCharIndex(rightSide, ':') !== -1
    ) {
      canEmitSuggestion = false;
    } else if (rightSide.length === 0) {
      if (leftTokens.length >= 2) {
        working = leftSide;
      } else {
        canEmitSuggestion = false;
      }
    } else if (leftTokens.length === 1) {
      const { token: rightType, rest: rightRest } = consumeFirstErTypeToken(rightSide);
      if (rightType.length === 0) {
        canEmitSuggestion = false;
      } else {
        const leftIsCommon = COMMON_ER_TYPES.has(extractErBaseType(leftSide));
        const rightIsCommon = COMMON_ER_TYPES.has(extractErBaseType(rightType));
        const skipSwap = leftIsCommon && !rightIsCommon;
        const suffix = rightRest.length > 0 ? ` ${rightRest}` : '';
        working = skipSwap
          ? `${leftSide} ${rightType}${suffix}`
          : `${rightType} ${leftSide}${suffix}`;
      }
    } else {
      const rightTokens = tokenizeErAttributeBody(rightSide);
      const firstRight = rightTokens[0];
      if (firstRight && (firstRight.kind === 'comment' || firstRight.kind === 'key')) {
        working = `${leftSide} ${rightSide}`;
      } else {
        canEmitSuggestion = false;
      }
    }
  }

  // (3d) Spaces adjacent to `,`/`(`/`)` inside `word(...)` followed by attribute name
  const parenResult = fixErParenSpaces(working);
  if (parenResult.changed) {
    hasParenSpace = true;
    if (originalParenSpace.firstSpaceIdx !== -1) {
      recordOffset(originalParenSpace.firstSpaceIdx);
    } else if (firstErrorOffset === -1) {
      recordOffset(parenResult.firstSpaceIdx);
    }
    working = parenResult.text;
  }

  if (!hasVisibility && !hasSemi && !hasGeneric && !hasColon && !hasParenSpace) {
    return undefined;
  }

  // Normalize any remaining adjacent space-separated `PK|FK|UK` keys in composed fixes
  if (canEmitSuggestion) {
    working = normalizeErAdjacentKeysInBody(working).fixedBody;
  }

  let hint: string;
  if (hasColon) {
    hint = "ER attributes use '<type> <name>' without ':' (e.g. 'int id PK').";
  } else if (hasGeneric) {
    hint = "ER generic attribute types use '~T~' instead of '<T>' (e.g. 'List~string~ tags').";
  } else if (hasParenSpace) {
    hint = "ER attribute types cannot contain spaces inside '(...)' (e.g. 'decimal(10,2) price').";
  } else if (hasVisibility) {
    hint =
      "ER attributes do not use UML visibility prefixes ('+', '-', '#', '~'). Write '<type> <name>' directly.";
  } else {
    hint = "ER attributes do not end with ';'. Remove the trailing semicolon.";
  }

  const colOffset = firstErrorOffset >= 0 ? firstErrorOffset : 0;
  return {
    code: 'ER_INVALID_ATTRIBUTE_SYNTAX',
    line: lineNumber,
    column: slice.bodyStart + leadingSpaces + colOffset + 1,
    hint,
    suggestion: canEmitSuggestion ? buildErAttributeSuggestion(line, slice, working) : undefined,
  };
};

interface ErInvalidArrowHit {
  start: number;
  end: number;
  found: string;
  replacement: string;
  allowPipeLabel: boolean;
  validWithoutColon?: boolean;
}

interface ErInvalidArrowMatch {
  hit: ErInvalidArrowHit;
  entityAStr: string;
  entityBStr: string;
  normalizedRole?: string;
  hasExplicitColon: boolean;
}

const makeErArrowHit = (
  start: number,
  end: number,
  found: string,
  replacement: string,
  allowPipeLabel: boolean,
  validWithoutColon = false
): ErInvalidArrowHit => ({
  start,
  end,
  found,
  replacement,
  allowPipeLabel,
  ...(validWithoutColon ? { validWithoutColon: true } : {}),
});

const ER_RATIO_REPLACEMENTS: readonly { token: string; replacement: string }[] = [
  { token: '0..1', replacement: '|o..||' },
  { token: '1..*', replacement: '||--o{' },
  { token: '0..*', replacement: '}o--o{' },
  { token: '1:n', replacement: '||--o{' },
  { token: '1:m', replacement: '||--o{' },
  { token: '1:*', replacement: '||--o{' },
  { token: '1:1', replacement: '||--||' },
  { token: 'n:m', replacement: '}o--o{' },
  { token: 'm:n', replacement: '}o--o{' },
  { token: 'n:1', replacement: '}o--||' },
  { token: 'm:1', replacement: '}o--||' },
  { token: '*:*', replacement: '}o--o{' },
  { token: '*:1', replacement: '}o--||' },
];

const matchErInvalidArrowAt = (line: string, i: number): ErInvalidArrowHit | undefined => {
  const ch = line[i];
  const prev = i > 0 ? line[i - 1] : undefined;

  // Full-width arrows (`——>`, `—>`)
  if (ch === '—') {
    if (line.startsWith('——>', i)) {
      return makeErArrowHit(i, i + 3, '——>', '||--o{', true);
    }
    if (line.startsWith('—>', i)) {
      return makeErArrowHit(i, i + 2, '—>', '||--o{', true);
    }
    return undefined;
  }

  // Left-pointing / bidirectional arrows starting with `<`
  if (ch === '<') {
    if (line.startsWith('<==>', i)) {
      return makeErArrowHit(i, i + 4, '<==>', '}o--o{', true);
    }
    if (line.startsWith('<-->', i)) {
      return makeErArrowHit(i, i + 4, '<-->', '}o--o{', true);
    }
    if (line.startsWith('<|--', i)) {
      return makeErArrowHit(i, i + 4, '<|--', '}o--||', false);
    }
    if (line.startsWith('<|..', i)) {
      return makeErArrowHit(i, i + 4, '<|..', '}o..||', false);
    }
    if (line.startsWith('<--', i)) {
      return makeErArrowHit(i, i + 3, '<--', '}o--||', true);
    }
    if (line.startsWith('<..', i)) {
      return makeErArrowHit(i, i + 3, '<..', '}o..||', false);
    }
    if (line.startsWith('<-', i)) {
      return makeErArrowHit(i, i + 2, '<-', '}o--||', true);
    }
    return undefined;
  }

  // Thick arrows / lines starting with `=`
  if (ch === '=' && prev !== '=') {
    if (line.startsWith('==>', i)) {
      return makeErArrowHit(i, i + 3, '==>', '||--o{', true);
    }
    if (line.startsWith('=>', i)) {
      return makeErArrowHit(i, i + 2, '=>', '||--o{', true);
    }
    if (isErHorizontalSpace(prev)) {
      if (line.startsWith('===', i) && isErHorizontalSpace(line[i + 3])) {
        return makeErArrowHit(i, i + 3, '===', '||--o{', true);
      }
      if (line.startsWith('==', i) && isErHorizontalSpace(line[i + 2])) {
        return makeErArrowHit(i, i + 2, '==', '||--o{', true);
      }
    }
    return undefined;
  }

  // Dash-based arrows and bare lines
  if (ch === '-' && prev !== '-') {
    if (line.startsWith('-.->', i)) {
      return makeErArrowHit(i, i + 4, '-.->', '||..o{', true);
    }
    if (line.startsWith('--|>', i)) {
      return makeErArrowHit(i, i + 4, '--|>', '||--o{', false);
    }
    if (line[i + 1] === '-') {
      let dashEnd = i + 2;
      while (dashEnd < line.length && line[dashEnd] === '-') {
        dashEnd++;
      }
      if (line[dashEnd] === '>') {
        return makeErArrowHit(i, dashEnd + 1, line.slice(i, dashEnd + 1), '||--o{', true);
      }
    }
    if (line.startsWith('->', i)) {
      return makeErArrowHit(i, i + 2, '->', '||--o{', true);
    }
    if (isErHorizontalSpace(prev)) {
      if (line.startsWith('-.-', i) && isErHorizontalSpace(line[i + 3])) {
        return makeErArrowHit(i, i + 3, '-.-', '||..o{', true);
      }
      if (line.startsWith('--*', i) && isErHorizontalSpace(line[i + 3])) {
        return makeErArrowHit(i, i + 3, '--*', '}o--||', false);
      }
      if (
        (line.startsWith('--x', i) || line.startsWith('--X', i)) &&
        isErHorizontalSpace(line[i + 3])
      ) {
        return makeErArrowHit(i, i + 3, line.slice(i, i + 3), '||--o{', true);
      }
      if (
        (line.startsWith('--o', i) || line.startsWith('--O', i)) &&
        isErHorizontalSpace(line[i + 3])
      ) {
        return makeErArrowHit(i, i + 3, line.slice(i, i + 3), '}o--||', false);
      }
      if (line.startsWith('---', i) && isErHorizontalSpace(line[i + 3])) {
        return makeErArrowHit(i, i + 3, '---', '||--o{', true);
      }
      if (line.startsWith('--', i) && isErHorizontalSpace(line[i + 2])) {
        return makeErArrowHit(i, i + 2, '--', '||--o{', true);
      }
    }
    return undefined;
  }

  // Dot-based arrows and bare lines
  if (ch === '.' && prev !== '.') {
    if (line.startsWith('..|>', i)) {
      return makeErArrowHit(i, i + 4, '..|>', '||..o{', false);
    }
    if (line.startsWith('..>', i)) {
      return makeErArrowHit(i, i + 3, '..>', '||..o{', true);
    }
    if (isErHorizontalSpace(prev)) {
      if (line.startsWith('...', i) && isErHorizontalSpace(line[i + 3])) {
        return makeErArrowHit(i, i + 3, '...', '||..o{', true);
      }
      if (line.startsWith('..', i) && isErHorizontalSpace(line[i + 2])) {
        return makeErArrowHit(i, i + 2, '..', '||..o{', true);
      }
    }
    return undefined;
  }

  // Whitespace-guarded UML `*--` and `o--`, plus whitespace-delimited invalid ratios
  if (isErHorizontalSpace(prev)) {
    if (ch === '*' && line.startsWith('*--', i) && isErHorizontalSpace(line[i + 3])) {
      return makeErArrowHit(i, i + 3, '*--', '||--o{', false, true);
    }
    if (
      (ch === 'o' || ch === 'O') &&
      (line.startsWith('o--', i) || line.startsWith('O--', i)) &&
      isErHorizontalSpace(line[i + 3])
    ) {
      return makeErArrowHit(i, i + 3, line.slice(i, i + 3), '||--o{', false, true);
    }
    if (
      ch === '0' ||
      ch === '1' ||
      ch === 'n' ||
      ch === 'N' ||
      ch === 'm' ||
      ch === 'M' ||
      ch === '*'
    ) {
      for (const ratio of ER_RATIO_REPLACEMENTS) {
        if (
          matchesLowercaseWordAt(line, i, ratio.token) &&
          isErHorizontalSpace(line[i + ratio.token.length])
        ) {
          return makeErArrowHit(
            i,
            i + ratio.token.length,
            line.slice(i, i + ratio.token.length),
            ratio.replacement,
            false
          );
        }
      }
    }
  }

  return undefined;
};

const isErSimpleUnquotedRole = (text: string): boolean => {
  if (text.length === 0) {
    return false;
  }
  const firstCode = text.charCodeAt(0);
  if (firstCode >= 0x30 && firstCode <= 0x39) {
    return false;
  }
  for (let i = 0; i < text.length; i++) {
    if (!isErUnicodeTextCharCode(text.charCodeAt(i))) {
      return false;
    }
  }
  const lower = text.toLowerCase();
  if (ER_RESERVED_ROLE_WORDS.has(lower)) {
    return false;
  }
  if (lower.startsWith('u') && (text[1] === '.' || text[1] === '-' || text[1] === '|')) {
    return false;
  }
  if (
    text.startsWith('--') ||
    text.startsWith('..') ||
    text.startsWith('.-') ||
    text.startsWith('-.')
  ) {
    return false;
  }
  return true;
};

const formatErRoleSuggestion = (rawRole: string): string | undefined => {
  const trimmed = rawRole.trim();
  if (trimmed.length === 0) {
    return '""';
  }
  if (
    trimmed.length >= 2 &&
    trimmed.startsWith('"') &&
    trimmed.endsWith('"') &&
    !trimmed.slice(1, -1).includes('"')
  ) {
    return trimmed;
  }
  if (isErSimpleUnquotedRole(trimmed)) {
    return trimmed;
  }
  if (!trimmed.includes('"')) {
    return `"${trimmed}"`;
  }
  return undefined;
};

const findErInvalidArrowMatch = (line: string): ErInvalidArrowMatch | undefined => {
  if (
    isCommentRawLine(line) ||
    ER_NON_RELATION_LINE_RE.test(line) ||
    parseErRelationshipLine(line) !== undefined ||
    lineOpensErEntityBlock(line)
  ) {
    return undefined;
  }

  let inDoubleQuote = false;
  let arrowHit: ErInvalidArrowHit | undefined;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      if (line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd !== -1) {
          i = directiveEnd + 2;
          continue;
        }
      }
      break;
    }
    if (ch === '{') {
      break;
    }
    const candidate = matchErInvalidArrowAt(line, i);
    if (candidate) {
      arrowHit = candidate;
      break;
    }
    if (ch === ':') {
      if (line[i + 1] === ':' && line[i + 2] === ':') {
        i += 2;
        continue;
      }
      break;
    }
    if (ch === '：') {
      break;
    }
  }

  if (!arrowHit) {
    return undefined;
  }

  // Validate entityA before arrow (`entityName [:::idList]`), bounded at `arrowHit.start`
  const beforeStart = skipErSpacesAndDirectives(line, 0, arrowHit.start);
  const entityA = consumeErEntityName(line, beforeStart, arrowHit.start);
  if (!entityA || entityA.end > arrowHit.start) {
    return undefined;
  }
  const afterEntityA = consumeErStyleClassList(line, entityA.end, arrowHit.start);
  if (afterEntityA === -1 || afterEntityA > arrowHit.start) {
    return undefined;
  }
  const checkToArrow = skipErSpacesAndDirectives(line, afterEntityA, arrowHit.start);
  if (checkToArrow !== arrowHit.start) {
    return undefined;
  }
  const entityAStr = line.slice(entityA.start, afterEntityA).trim();

  // Optional flowchart `|label|` immediately after flowchart arrows
  let scan = skipErSpacesAndDirectives(line, arrowHit.end);
  let pipeLabel: string | undefined;
  if (arrowHit.allowPipeLabel && line[scan] === '|') {
    const closePipe = line.indexOf('|', scan + 1);
    if (closePipe !== -1) {
      pipeLabel = line.slice(scan + 1, closePipe).trim();
      scan = skipErSpacesAndDirectives(line, closePipe + 1);
    }
  }

  // Validate entityB after arrow (`entityName [:::idList]`)
  const entityB = consumeErEntityName(line, scan);
  if (!entityB) {
    return undefined;
  }
  const afterEntityB = consumeErStyleClassList(line, entityB.end);
  if (afterEntityB === -1) {
    return undefined;
  }
  const entityBStr = line.slice(entityB.start, afterEntityB).trim();

  // Normalize role label (`: role`, `： role`, trailing empty `:`, `|label|`, or default `relates_to`)
  const restStart = skipErSpacesAndDirectives(line, afterEntityB);
  const rawRest = line.slice(restStart).trim();
  const hasExplicitColon = rawRest.startsWith(':') || rawRest.startsWith('：');
  let normalizedRole: string | undefined;
  if (hasExplicitColon) {
    const afterColon = rawRest.slice(1).trim();
    normalizedRole = afterColon.length === 0 ? '""' : formatErRoleSuggestion(afterColon);
  } else if (pipeLabel !== undefined) {
    normalizedRole = pipeLabel.length === 0 ? '""' : formatErRoleSuggestion(pipeLabel);
  } else if (rawRest.length === 0) {
    normalizedRole = 'relates_to';
  } else if (
    !rawRest.startsWith('[') &&
    !rawRest.startsWith('{') &&
    !rawRest.startsWith('}') &&
    !rawRest.startsWith('%%')
  ) {
    normalizedRole = formatErRoleSuggestion(rawRest);
  }

  return { hit: arrowHit, entityAStr, entityBStr, normalizedRole, hasExplicitColon };
};

const findErInvalidArrow = (
  line: string,
  lineNumber: number,
  isPriorLine = false
): DiagnosticMistakeMatch | undefined => {
  const match = findErInvalidArrowMatch(line);
  if (!match) {
    return undefined;
  }
  if (isPriorLine && match.hit.validWithoutColon && !match.hasExplicitColon) {
    return undefined;
  }
  const suggestion =
    match.normalizedRole !== undefined && line.length <= MAX_SUGGESTION_LENGTH
      ? `${match.entityAStr} ${match.hit.replacement} ${match.entityBStr} : ${match.normalizedRole}`
      : undefined;
  return {
    code: 'ER_INVALID_ARROW',
    line: lineNumber,
    column: match.hit.start + 1,
    hint: `ER diagrams use crow's-foot notation (such as '${match.hit.replacement}') instead of '${match.hit.found}'.`,
    suggestion,
  };
};

const findErMissingRoleLabel = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  const parsed = parseErRelationshipLine(line);
  if (!parsed) {
    return undefined;
  }

  const relationPart = line.slice(0, parsed.relationEndIdx).trim();

  // (a) Missing `: role` completely (EOL)
  if (parsed.rest.length === 0) {
    return {
      code: 'ER_MISSING_ROLE_LABEL',
      line: lineNumber,
      column: parsed.relationEndIdx + 1,
      hint: "ER relationships require ': <label>' after the target entity (use ': \"\"' for an empty label).",
      suggestion: line.length <= MAX_SUGGESTION_LENGTH ? `${relationPart} : relates_to` : undefined,
    };
  }

  // (b) Trailing `:` with empty role
  if (parsed.rest.startsWith(':')) {
    if (parsed.rest.slice(1).trim().length > 0) {
      return undefined;
    }
    return {
      code: 'ER_MISSING_ROLE_LABEL',
      line: lineNumber,
      column: parsed.restStartIdx + 1,
      hint: "ER relationships require a role label after ':' (use ': \"\"' for an empty label).",
      suggestion: line.length <= MAX_SUGGESTION_LENGTH ? `${relationPart} : ""` : undefined,
    };
  }

  // (c) Bare role text without `:` (guard against `{`, `}`, `[`, `%%`, or another `:` ahead)
  const firstRest = parsed.rest[0];
  if (
    firstRest === '[' ||
    firstRest === '{' ||
    firstRest === '}' ||
    firstRest === '|' ||
    firstRest === '-' ||
    firstRest === '.' ||
    firstRest === '=' ||
    firstRest === '<' ||
    firstRest === '>' ||
    firstRest === '：' ||
    parsed.rest.startsWith('%%') ||
    findUnquotedErCharIndex(parsed.rest, ':') !== -1
  ) {
    return undefined;
  }

  const formattedRole = formatErRoleSuggestion(parsed.rest);
  return {
    code: 'ER_MISSING_ROLE_LABEL',
    line: lineNumber,
    column: parsed.restStartIdx + 1,
    hint: "ER relationships require ':' before the role label (e.g. 'ENTITY_A ||--o{ ENTITY_B : label').",
    suggestion:
      formattedRole !== undefined && line.length <= MAX_SUGGESTION_LENGTH
        ? `${relationPart} : ${formattedRole}`
        : undefined,
  };
};

const buildErUnclosedBlockDiagnostic = (
  structure: ErDiagramStructure,
  rawLines: readonly string[],
  mappedLine: number,
  preferNestedNearMappedLine: boolean
): DiagnosticMistakeMatch | undefined => {
  const nested = structure.nestedBraceInEntity;
  const nestedNearLine =
    nested !== undefined && (nested.line === mappedLine || nested.line === mappedLine - 1);

  if (
    nested !== undefined &&
    ((preferNestedNearMappedLine && nestedNearLine) ||
      (!preferNestedNearMappedLine && structure.unclosedBlocks.length === 0))
  ) {
    const matchingOpen = structure.unclosedBlocks.find(
      (b) => b.kind === 'entity' && b.line === nested.entityLine
    );
    let col = matchingOpen?.col;
    if (col === undefined) {
      const entityRawLine = rawLines[nested.entityLine - 1] ?? '';
      if (nested.entityName) {
        const idx = entityRawLine.indexOf(nested.entityName);
        if (idx !== -1) {
          col = idx + 1;
        }
      }
      col ??= entityRawLine.length - entityRawLine.trimStart().length + 1;
    }
    const namePart = nested.entityName ? ` '${truncateDisplay(nested.entityName, 40)}'` : '';
    return {
      code: 'ER_UNCLOSED_BLOCK',
      line: nested.entityLine,
      column: col,
      hint: `Unclosed entity block${namePart} opened on line ${nested.entityLine}. Add a closing '}' before continuing.`,
      suggestion: '}',
    };
  }

  const unclosed = structure.unclosedBlocks.at(-1);
  if (!unclosed) {
    return undefined;
  }
  const namePart = unclosed.name ? ` '${truncateDisplay(unclosed.name, 40)}'` : '';
  if (unclosed.kind === 'entity') {
    return {
      code: 'ER_UNCLOSED_BLOCK',
      line: unclosed.line,
      column: unclosed.col,
      hint: `Unclosed entity block${namePart} opened on line ${unclosed.line}. Add a closing '}' before continuing.`,
      suggestion: '}',
    };
  }
  return {
    code: 'ER_UNCLOSED_BLOCK',
    line: unclosed.line,
    column: unclosed.col,
    hint: `Unclosed subgraph${namePart} opened on line ${unclosed.line}. Add a closing 'end' line before continuing.`,
    suggestion: 'end',
  };
};

const detectErSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  bodyStartIdx: number,
  isEofError: boolean,
  structure: ErDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  // Priority 1: Unclosed entity/subgraph at EOF, or nested `{` inside an unclosed entity block
  if (isEofError) {
    const unclosedAtEof = buildErUnclosedBlockDiagnostic(structure, rawLines, mappedLine, false);
    if (unclosedAtEof) {
      return unclosedAtEof;
    }
  } else if (structure.nestedBraceInEntity !== undefined) {
    const nested = structure.nestedBraceInEntity;
    if (nested.line === mappedLine || nested.line === mappedLine - 1) {
      const nestedDiagnostic = buildErUnclosedBlockDiagnostic(
        structure,
        rawLines,
        mappedLine,
        true
      );
      if (nestedDiagnostic) {
        return nestedDiagnostic;
      }
    }
  }

  const targetIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  const candidateIndices = targetIdx - 1 >= bodyStartIdx ? [targetIdx, targetIdx - 1] : [targetIdx];

  for (const idx of candidateIndices) {
    const line = rawLines[idx] ?? '';
    if (isCommentRawLine(line)) {
      continue;
    }
    const context = structure.lineContexts[idx];
    if (context?.inAccDescr) {
      continue;
    }

    const lineNumber = idx + 1;
    const inEntityBlock = Boolean(context?.inEntityBlock);
    const inlineSpan =
      !inEntityBlock && line.includes('{') ? findInlineEntityBlockSpan(line) : undefined;
    const attrSlice = extractErAttributeBodySlice(line, inEntityBlock, inlineSpan);

    // Priority 2: Space-separated attribute keys (`PK FK` missing comma)
    if (attrSlice) {
      const spaceSeparatedKeys = findErAttrSpaceSeparatedKeys(line, lineNumber, attrSlice);
      if (spaceSeparatedKeys) {
        return spaceSeparatedKeys;
      }

      // Priority 3: Invalid attribute syntax (`:`, `;`, `<T>`, space in `(...)`, UML visibility)
      const invalidAttr = findErInvalidAttributeSyntax(line, lineNumber, attrSlice, structure);
      if (invalidAttr) {
        return invalidAttr;
      }
    }

    if (!inEntityBlock && !inlineSpan) {
      // Priority 4: Flowchart/UML/ratio/full-width arrow used in ER relationship
      const invalidArrow = findErInvalidArrow(line, lineNumber, idx !== targetIdx);
      if (invalidArrow) {
        return invalidArrow;
      }

      // Priority 5: Valid ER relationship missing `: <label>` role
      const missingRole = findErMissingRoleLabel(line, lineNumber);
      if (missingRole) {
        return missingRole;
      }
    }
  }

  // Priority 6: Unclosed block structural fallback when no line-local detector matched
  return buildErUnclosedBlockDiagnostic(structure, rawLines, mappedLine, false);
};

const CLASS_HEADER_DIRECTION_RE =
  /^(\s*)(classdiagram(?:-v2)?)(?:(\s+)(?:direction\s+)?)?(td|tb|bt|rl|lr)(?=[\s;]|%%|$)/i;
const CLASS_FORGOTTEN_BRACE_NEXT_BLOCK_RE = /^\s*(?:class|namespace)(?=[\s`{]|$)/;
const CLASS_NON_RELATION_LINE_RE =
  /^\s*(?:class|namespace|note|style|classDef|click|callback|link|cssClass|direction|accTitle|accDescr)(?=[\s:`{]|$)/;
const CLASS_GENERIC_EXEMPT_LINE_RE =
  /^\s*(?:style|classDef|direction|accTitle|accDescr|click|callback|link|cssClass)(?=[\s:]|$)/;
const CLASS_NOTE_POS_RE =
  /^(\s*)(note)\s+((?:right|left)\s+of|over)\s+(`[^`]+`(?:~[^~]*~)?|[^\s",:~]+(?:~[^~]*~)?)(.*)$/i;
const CLASS_NOTE_FOR_RE =
  /^(\s*)(note)(\s+)(for)\s+(`[^`]+`(?:~[^~]*~)?|[^\s":~]+(?:~[^~]*~)?)(.*)$/i;
const CLASS_NOTE_STANDALONE_RE = /^(\s*)(note)(\s*:\s*|\s+)(.*)$/i;
const CLASS_RELATION_START_RE =
  /^(?:<\|--|--\|>|<\|\.\.|\.\.\|>|<-->|<\.\.>|-->|<--|\.\.>|<\.\.|\*--|--\*|o--|--o|\(\)--|--\(\)|--|\.\.)/;
const QUOTED_NOTE_TEXT_RE = /^\s*"[^"]*"\s*$/;
const EXACT_QUOTED_NOTE_TEXT_RE = /^"[^"]*"$/;

const truncateDisplay = (text: string, maxLen: number): string =>
  text.length > maxLen ? `${text.slice(0, maxLen - 3)}...` : text;

const stripClassTrailingComment = (line: string): string => {
  let inDoubleQuote = false;
  let inBacktick = false;
  let inTilde = false;
  const lastBacktick = line.lastIndexOf('`');
  const lastTilde = line.lastIndexOf('~');
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }
    if (ch === '~' && lastTilde > i) {
      inTilde = true;
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      if (line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd !== -1) {
          i = directiveEnd + 2;
          continue;
        }
      }
      return line.slice(0, i);
    }
  }
  return line;
};

const findClassKeywordColumn = (line: string): number => {
  let inDoubleQuote = false;
  let inBacktick = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      if (line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd === -1) {
          break;
        }
        i = directiveEnd + 2;
        continue;
      }
      break;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`') {
      inBacktick = true;
      continue;
    }
    if (
      ch === 'c' &&
      (i === 0 || !isIdentifierCharCode(line.charCodeAt(i - 1))) &&
      line.startsWith('class', i) &&
      isClassKeywordDelimiter(line[i + 5])
    ) {
      return i + 1;
    }
  }
  return 1;
};

const findClassHeaderDirection = (
  headerLine: string,
  headerLineNumber: number
): DiagnosticMistakeMatch | undefined => {
  let offset = 0;
  while (offset < headerLine.length) {
    let scan = offset;
    while (scan < headerLine.length && (headerLine[scan] === ' ' || headerLine[scan] === '\t')) {
      scan++;
    }
    if (!headerLine.startsWith('%%{', scan)) {
      break;
    }
    const end = headerLine.indexOf('}%%', scan + 3);
    if (end === -1) {
      break;
    }
    offset = end + 3;
  }

  const candidate = offset > 0 ? headerLine.slice(offset) : headerLine;
  const match = CLASS_HEADER_DIRECTION_RE.exec(candidate);
  if (!match) {
    return undefined;
  }

  const headerKeyword = match[2];
  const rawDirection = match[4].toUpperCase();
  const canonicalDirection = rawDirection === 'TD' ? 'TB' : rawDirection;
  const column = offset + match[1].length + headerKeyword.length + (match[3]?.length ?? 0) + 1;
  const hint =
    rawDirection === 'TD'
      ? `Class diagrams do not accept a direction on the header line (and use 'TB' instead of 'TD'). Put 'direction TB' on the next line after '${headerKeyword}'.`
      : `Class diagrams do not accept a direction on the header line. Put 'direction ${canonicalDirection}' on the next line after '${headerKeyword}'.`;

  return {
    code: 'CLASS_HEADER_DIRECTION',
    line: headerLineNumber,
    column,
    hint,
    suggestion: `direction ${canonicalDirection}`,
  };
};

const buildClassNestedBraceFromStructure = (
  nested: NonNullable<ClassDiagramStructure['nestedBraceInClass']>,
  structure: ClassDiagramStructure,
  rawLines: readonly string[]
): DiagnosticMistakeMatch => {
  const namePart = nested.className ? ` ${truncateDisplay(nested.className, 40)}` : '';

  if (
    nested.line !== nested.classLine &&
    CLASS_FORGOTTEN_BRACE_NEXT_BLOCK_RE.test(nested.rawLine)
  ) {
    const matchingBlock = structure.unclosedBlocks.find(
      (entry) =>
        entry.kind === 'class' && entry.line === nested.classLine && entry.name === nested.className
    );
    const classCol =
      matchingBlock?.col ?? findClassKeywordColumn(rawLines[nested.classLine - 1] ?? '');
    return {
      code: 'CLASS_UNCLOSED_BRACE',
      line: nested.classLine,
      column: classCol,
      hint: `Unclosed 'class${namePart}' block opened on line ${nested.classLine} (missing '}' before line ${nested.line}). Add a matching '}' line to close it.`,
      suggestion: '}',
    };
  }

  let suggestion: string | undefined;
  if (nested.line !== nested.classLine && nested.rawLine.length <= MAX_SUGGESTION_LENGTH) {
    const stripped = nested.rawLine.slice(0, nested.col - 1).trim();
    if (stripped.length > 0) {
      suggestion = stripped;
    }
  }
  return {
    code: 'CLASS_NESTED_BRACE_IN_CLASS',
    line: nested.line,
    column: nested.col,
    hint: `Nested '{' is not allowed inside 'class${namePart}' (opened on line ${nested.classLine}). Class members can only declare signatures, not method bodies '{ ... }'.`,
    suggestion,
  };
};

const buildClassNestedBraceDiagnostic = (
  structure: ClassDiagramStructure,
  rawLines: readonly string[],
  mappedLine: number,
  baseColumn: number
): DiagnosticMistakeMatch | undefined => {
  const line = rawLines[mappedLine - 1] ?? '';
  const nested = structure.nestedBraceInClass;
  if (nested && (nested.line <= mappedLine || !line.includes('{'))) {
    return buildClassNestedBraceFromStructure(nested, structure, rawLines);
  }
  const fromCol = line.indexOf('{', Math.max(0, baseColumn - 1));
  const braceIdx = fromCol !== -1 ? fromCol : line.indexOf('{');
  if (braceIdx !== -1) {
    return {
      code: 'CLASS_NESTED_BRACE_IN_CLASS',
      line: mappedLine,
      column: braceIdx + 1,
      hint: "Nested '{' is not allowed inside a 'class' body. Class members can only declare signatures, not method bodies '{ ... }'.",
    };
  }
  return nested ? buildClassNestedBraceFromStructure(nested, structure, rawLines) : undefined;
};

const buildClassUnclosedBraceDiagnostic = (
  structure: ClassDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const unclosed = structure.unclosedBlocks.at(-1);
  if (!unclosed) {
    return undefined;
  }
  const namePart = unclosed.name ? ` ${truncateDisplay(unclosed.name, 40)}` : '';
  const label = `${unclosed.kind}${namePart}`;
  return {
    code: 'CLASS_UNCLOSED_BRACE',
    line: unclosed.line,
    column: unclosed.col,
    hint: `Unclosed '${label}' block opened on line ${unclosed.line}. Add a matching '}' line to close it.`,
    suggestion: '}',
  };
};

const isArrowBoundary = (ch: string | undefined): boolean =>
  ch === undefined || ch === ' ' || ch === '\t' || ch === '"';

const matchSingleDashArrowAt = (
  line: string,
  i: number
): { found: string; replacement: string } | undefined => {
  const ch = line[i];
  const prev = i > 0 ? line[i - 1] : undefined;

  if (ch === '<') {
    if (line.startsWith('<|-|>', i)) {
      return { found: '<|-|>', replacement: '<|--|>' };
    }
    if (line.startsWith('<|.|>', i)) {
      return { found: '<|.|>', replacement: '<|..|>' };
    }
    if (line.startsWith('<|-', i) && line[i + 3] !== '-') {
      return { found: '<|-', replacement: '<|--' };
    }
    if (line.startsWith('<|.', i) && line[i + 3] !== '.') {
      return { found: '<|.', replacement: '<|..' };
    }
    if (line.startsWith('<->', i)) {
      return { found: '<->', replacement: '<-->' };
    }
    if (line.startsWith('<.>', i)) {
      return { found: '<.>', replacement: '<..>' };
    }
    if (line.startsWith('<-', i) && line[i + 2] !== '-') {
      return { found: '<-', replacement: '<--' };
    }
    if (line.startsWith('<.', i) && line[i + 2] !== '.') {
      return { found: '<.', replacement: '<..' };
    }
    return undefined;
  }

  if (ch === '-' && prev !== '-') {
    if (line.startsWith('-|>', i)) {
      return { found: '-|>', replacement: '--|>' };
    }
    if (line.startsWith('-()', i)) {
      return { found: '-()', replacement: '--()' };
    }
    if (line.startsWith('->', i)) {
      return { found: '->', replacement: '-->' };
    }
    if (line.startsWith('-*', i)) {
      return { found: '-*', replacement: '--*' };
    }
    if (line.startsWith('-o', i) && isArrowBoundary(prev) && isArrowBoundary(line[i + 2])) {
      return { found: '-o', replacement: '--o' };
    }
    return undefined;
  }

  if (ch === '.' && prev !== '.') {
    if (line.startsWith('.|>', i)) {
      return { found: '.|>', replacement: '..|>' };
    }
    if (line.startsWith('.()', i)) {
      return { found: '.()', replacement: '..()' };
    }
    if (line.startsWith('.>', i)) {
      return { found: '.>', replacement: '..>' };
    }
    if (line.startsWith('.*', i)) {
      return { found: '.*', replacement: '..*' };
    }
    if (line.startsWith('.o', i) && isArrowBoundary(prev) && isArrowBoundary(line[i + 2])) {
      return { found: '.o', replacement: '..o' };
    }
    return undefined;
  }

  if (ch === '*') {
    if (line.startsWith('*-', i) && line[i + 2] !== '-') {
      return { found: '*-', replacement: '*--' };
    }
    if (line.startsWith('*.', i) && line[i + 2] !== '.') {
      return { found: '*.', replacement: '*..' };
    }
    return undefined;
  }

  if (ch === '(') {
    if (line.startsWith('()-', i) && line[i + 3] !== '-') {
      return { found: '()-', replacement: '()--' };
    }
    if (line.startsWith('().', i) && line[i + 3] !== '.') {
      return { found: '().', replacement: '()..' };
    }
    return undefined;
  }

  if (ch === 'o' && isArrowBoundary(prev)) {
    if (line.startsWith('o-o', i) && isArrowBoundary(line[i + 3])) {
      return { found: 'o-o', replacement: 'o--o' };
    }
    if (line.startsWith('o.o', i) && isArrowBoundary(line[i + 3])) {
      return { found: 'o.o', replacement: 'o..o' };
    }
    if (line.startsWith('o-', i) && line[i + 2] !== '-' && isArrowBoundary(line[i + 2])) {
      return { found: 'o-', replacement: 'o--' };
    }
    if (line.startsWith('o.', i) && line[i + 2] !== '.' && isArrowBoundary(line[i + 2])) {
      return { found: 'o.', replacement: 'o..' };
    }
  }

  return undefined;
};

const findClassSingleDashArrowMatch = (
  line: string
): { index: number; found: string; replacement: string } | undefined => {
  if (CLASS_NON_RELATION_LINE_RE.test(line)) {
    return undefined;
  }

  let inDoubleQuote = false;
  let inBacktick = false;
  let inTilde = false;
  let inAnnotation = false;
  const lastBacktick = line.lastIndexOf('`');
  const lastTilde = line.lastIndexOf('~');
  const lastAnnotationEnd = line.lastIndexOf('>>');

  let firstMatch: { index: number; found: string; replacement: string } | undefined;
  let stopIdx = line.length;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (inAnnotation) {
      if (ch === '>' && line[i + 1] === '>') {
        inAnnotation = false;
        i++;
      }
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }
    if (ch === '~' && lastTilde > i) {
      inTilde = true;
      continue;
    }
    if (ch === '<' && line[i + 1] === '<' && lastAnnotationEnd > i + 1) {
      inAnnotation = true;
      i++;
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      if (line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd !== -1) {
          i = directiveEnd + 2;
          continue;
        }
      }
      stopIdx = i;
      break;
    }
    if (ch === '{') {
      stopIdx = i;
      break;
    }
    if (ch === ':') {
      if (line[i + 1] === ':') {
        i += line[i + 2] === ':' ? 2 : 1;
        continue;
      }
      stopIdx = i;
      break;
    }

    if (!firstMatch) {
      const matched = matchSingleDashArrowAt(line, i);
      if (matched) {
        firstMatch = { index: i, found: matched.found, replacement: matched.replacement };
        i += matched.found.length - 1;
      }
    }
  }

  if (!firstMatch) {
    return undefined;
  }
  const beforeArrow = line.slice(0, firstMatch.index).trim();
  const afterArrow = line.slice(firstMatch.index + firstMatch.found.length, stopIdx).trim();
  if (beforeArrow.length === 0 || afterArrow.length === 0) {
    return undefined;
  }
  return firstMatch;
};

const findClassSingleDashArrow = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  const match = findClassSingleDashArrowMatch(line);
  if (!match) {
    return undefined;
  }
  const suggestion =
    line.length <= MAX_SUGGESTION_LENGTH
      ? `${line.slice(0, match.index)}${match.replacement}${line.slice(match.index + match.found.length)}`
      : undefined;
  return {
    code: 'CLASS_SINGLE_DASH_ARROW',
    line: lineNumber,
    column: match.index + 1,
    hint: `Class diagram relationships require two dashes or dots ('--', '..'). Did you mean '${match.replacement}' instead of '${match.found}'?`,
    suggestion,
  };
};

const findClassNamespaceRelation = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  if (CLASS_NON_RELATION_LINE_RE.test(line)) {
    return undefined;
  }

  let inDoubleQuote = false;
  let inBacktick = false;
  let inTilde = false;
  let inAnnotation = false;
  const lastDoubleQuote = line.lastIndexOf('"');
  const lastBacktick = line.lastIndexOf('`');
  const lastTilde = line.lastIndexOf('~');
  const lastAnnotationEnd = line.lastIndexOf('>>');

  let arrowRange: { start: number; end: number } | undefined;
  let stopIdx = line.length;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (inAnnotation) {
      if (ch === '>' && line[i + 1] === '>') {
        inAnnotation = false;
        i++;
      }
      continue;
    }

    if (ch === '"' && lastDoubleQuote > i) {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }
    if (ch === '~' && lastTilde > i) {
      inTilde = true;
      continue;
    }
    if (ch === '<' && line[i + 1] === '<' && lastAnnotationEnd > i + 1) {
      inAnnotation = true;
      i++;
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      if (line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd !== -1) {
          i = directiveEnd + 2;
          continue;
        }
      }
      stopIdx = i;
      break;
    }
    if (ch === '{') {
      stopIdx = i;
      break;
    }
    if (ch === ':') {
      if (line[i + 1] === ':') {
        i += line[i + 2] === ':' ? 2 : 1;
        continue;
      }
      stopIdx = i;
      break;
    }

    if (!arrowRange) {
      if ((ch === '-' && line[i + 1] === '-') || (ch === '.' && line[i + 1] === '.')) {
        let arrowStart = i;
        let arrowEnd = i + 2;
        while (arrowEnd < line.length && line[arrowEnd] === ch) {
          arrowEnd++;
        }
        if (arrowStart >= 2 && line[arrowStart - 2] === '<' && line[arrowStart - 1] === '|') {
          arrowStart -= 2;
        } else if (
          arrowStart >= 2 &&
          line[arrowStart - 2] === '(' &&
          line[arrowStart - 1] === ')'
        ) {
          arrowStart -= 2;
        } else if (
          arrowStart >= 1 &&
          (line[arrowStart - 1] === '<' || line[arrowStart - 1] === '*')
        ) {
          arrowStart -= 1;
        } else if (
          arrowStart >= 1 &&
          line[arrowStart - 1] === 'o' &&
          isArrowBoundary(arrowStart >= 2 ? line[arrowStart - 2] : undefined)
        ) {
          arrowStart -= 1;
        }

        if (line.startsWith('|>', arrowEnd)) {
          arrowEnd += 2;
        } else if (line.startsWith('()', arrowEnd)) {
          arrowEnd += 2;
        } else if (line[arrowEnd] === '>' || line[arrowEnd] === '*') {
          arrowEnd += 1;
        } else if (line[arrowEnd] === 'o' && isArrowBoundary(line[arrowEnd + 1])) {
          arrowEnd += 1;
        }

        arrowRange = { start: arrowStart, end: arrowEnd };
        i = arrowEnd - 1;
      } else {
        const singleMatch = matchSingleDashArrowAt(line, i);
        if (singleMatch) {
          arrowRange = { start: i, end: i + singleMatch.found.length };
          i += singleMatch.found.length - 1;
        }
      }
    }
  }

  if (!arrowRange) {
    return undefined;
  }
  const beforeArrow = line.slice(0, arrowRange.start).trim();
  const afterArrow = line.slice(arrowRange.end, stopIdx).trim();
  if (beforeArrow.length === 0 || afterArrow.length === 0) {
    return undefined;
  }

  const displayRelation = truncateDisplay(stripClassTrailingComment(line).trim(), 50);
  return {
    code: 'CLASS_NAMESPACE_RELATION',
    line: lineNumber,
    column: arrowRange.start + 1,
    hint: `Relationships cannot be declared inside a 'namespace' block. Move '${displayRelation}' outside the closing '}' of the namespace.`,
  };
};

const isGenericTypeStartCode = (code: number): boolean =>
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f ||
  code === 0x3f ||
  code >= 0x80;

const isGenericInnerCharCode = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f ||
  code === 0x2e ||
  code === 0x2c ||
  code === 0x3f ||
  code === 0x20 ||
  code === 0x09 ||
  code === 0x3c ||
  code === 0x3e ||
  code === 0x5b ||
  code === 0x5d ||
  code === 0x26 ||
  code === 0x7c ||
  code === 0x7e ||
  code === 0x2d ||
  code >= 0x80;

const isValidGenericInner = (text: string): boolean => {
  for (let i = 0; i < text.length; i++) {
    if (!isGenericInnerCharCode(text.charCodeAt(i))) {
      return false;
    }
  }
  return true;
};

const isValidPostGenericBoundary = (line: string, afterIdx: number): boolean => {
  if (afterIdx >= line.length) {
    return true;
  }
  const ch = line[afterIdx];
  if (
    ch === ' ' ||
    ch === '\t' ||
    ch === '{' ||
    ch === '}' ||
    ch === '[' ||
    ch === ':' ||
    ch === '%' ||
    ch === ';' ||
    ch === '-' ||
    ch === '.' ||
    ch === '<' ||
    ch === '*' ||
    ch === '('
  ) {
    return true;
  }
  if (ch === 'o' || ch === 'O') {
    const next = line[afterIdx + 1];
    return next === '-' || next === '.';
  }
  return false;
};

const normalizeInnerGenericTildes = (inner: string): string | undefined => {
  if (!inner.includes('~')) {
    return inner;
  }
  let out = '';
  let inInnerTilde = false;
  let innerLen = 0;
  for (const ch of inner) {
    if (ch === '~') {
      if (!inInnerTilde) {
        inInnerTilde = true;
        innerLen = 0;
        out += '<';
      } else {
        if (innerLen === 0) {
          return undefined;
        }
        inInnerTilde = false;
        out += '>';
      }
    } else {
      if (inInnerTilde) {
        innerLen++;
      }
      out += ch;
    }
  }
  return inInnerTilde ? undefined : out;
};

const findClassGenericAngleBrackets = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  if (!line.includes('<') || !line.includes('>')) {
    return undefined;
  }
  if (CLASS_GENERIC_EXEMPT_LINE_RE.test(line)) {
    return undefined;
  }

  const angleStack: number[] = [];
  const spans: { openIdx: number; closeIdx: number }[] = [];
  let inDoubleQuote = false;
  let inBacktick = false;
  let inTilde = false;
  let inAnnotation = false;
  const lastBacktick = line.lastIndexOf('`');
  const lastTilde = line.lastIndexOf('~');
  const lastAnnotationEnd = line.lastIndexOf('>>');

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }
    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }
    if (inTilde) {
      if (ch === '~') {
        inTilde = false;
      }
      continue;
    }
    if (inAnnotation) {
      if (ch === '>' && line[i + 1] === '>') {
        inAnnotation = false;
        i++;
      }
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === '`' && lastBacktick > i) {
      inBacktick = true;
      continue;
    }
    if (ch === '~' && lastTilde > i) {
      inTilde = true;
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      if (line[i + 2] === '{') {
        const directiveEnd = line.indexOf('}%%', i + 3);
        if (directiveEnd !== -1) {
          i = directiveEnd + 2;
          continue;
        }
      }
      break;
    }
    if (ch === '{') {
      break;
    }
    if (ch === ':') {
      if (line[i + 1] === ':') {
        i += line[i + 2] === ':' ? 2 : 1;
        continue;
      }
      break;
    }

    if (ch === '<' && line[i + 1] === '<' && angleStack.length === 0 && lastAnnotationEnd > i + 1) {
      inAnnotation = true;
      i++;
      continue;
    }

    if (ch === '<') {
      const prevOk =
        i > 0 &&
        (line[i - 1] === '`' || isIdentifierCharCode(line.charCodeAt(i - 1))) &&
        !(line[i - 1] === '-' && i >= 2 && line[i - 2] === '-');
      if (prevOk) {
        let nextIdx = i + 1;
        while (nextIdx < line.length && (line[nextIdx] === ' ' || line[nextIdx] === '\t')) {
          nextIdx++;
        }
        if (nextIdx < line.length && isGenericTypeStartCode(line.charCodeAt(nextIdx))) {
          angleStack.push(i);
        }
      }
      continue;
    }

    if (ch === '>' && angleStack.length > 0) {
      const openIdx = angleStack.pop();
      if (openIdx !== undefined && angleStack.length === 0) {
        const inner = line.slice(openIdx + 1, i);
        const trimmedInner = inner.trim();
        if (
          trimmedInner.length > 0 &&
          !trimmedInner.includes('--') &&
          !trimmedInner.includes('..') &&
          !trimmedInner.endsWith('-') &&
          !trimmedInner.endsWith('.') &&
          !trimmedInner.endsWith('|') &&
          isValidGenericInner(trimmedInner) &&
          isValidPostGenericBoundary(line, i + 1)
        ) {
          spans.push({ openIdx, closeIdx: i });
        }
      }
    }
  }

  if (spans.length === 0) {
    return undefined;
  }

  const firstSpan = spans[0];
  let idStart = firstSpan.openIdx;
  if (idStart > 0 && line[idStart - 1] === '`') {
    const openTick = line.lastIndexOf('`', idStart - 2);
    if (openTick !== -1) {
      idStart = openTick;
    }
  } else {
    while (
      idStart > 0 &&
      (line[idStart - 1] === '.' || isIdentifierCharCode(line.charCodeAt(idStart - 1)))
    ) {
      idStart--;
    }
  }
  const baseId = line.slice(idStart, firstSpan.openIdx);
  const rawFirstInner = line.slice(firstSpan.openIdx + 1, firstSpan.closeIdx);
  const normalizedFirstInner = normalizeInnerGenericTildes(rawFirstInner);
  const fixedToken =
    normalizedFirstInner !== undefined ? `${baseId}~${normalizedFirstInner}~` : undefined;
  const displayFixedToken = fixedToken ? truncateDisplay(fixedToken, 40) : undefined;

  let suggestion: string | undefined;
  if (line.length <= MAX_SUGGESTION_LENGTH) {
    let out = '';
    let cursor = 0;
    let allNormalized = true;
    for (const span of spans) {
      const normalizedInner = normalizeInnerGenericTildes(
        line.slice(span.openIdx + 1, span.closeIdx)
      );
      if (normalizedInner === undefined) {
        allNormalized = false;
        break;
      }
      out += `${line.slice(cursor, span.openIdx)}~${normalizedInner}~`;
      cursor = span.closeIdx + 1;
    }
    if (allNormalized) {
      out += line.slice(cursor);
      suggestion = out;
    }
  }

  return {
    code: 'CLASS_GENERIC_ANGLE_BRACKETS',
    line: lineNumber,
    column: firstSpan.openIdx + 1,
    hint: displayFixedToken
      ? `Mermaid class diagrams use '~T~' instead of '<T>' for generic types. Did you mean '${displayFixedToken}'?`
      : "Mermaid class diagrams use '~T~' instead of '<T>' for generic types.",
    suggestion,
  };
};

const unwrapNoteText = (raw: string): string => {
  const trimmed = raw.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed.at(-1);
    if (
      (first === '"' && last === '"' && !trimmed.slice(1, -1).includes('"')) ||
      (first === "'" && last === "'")
    ) {
      return trimmed.slice(1, -1).trim();
    }
  }
  if (trimmed.startsWith('"') && !trimmed.slice(1).includes('"')) {
    return trimmed.slice(1).trim();
  }
  return trimmed;
};

const findClassUnquotedNote = (
  line: string,
  lineNumber: number,
  inNamespaceBody: boolean
): DiagnosticMistakeMatch | undefined => {
  const code = stripClassTrailingComment(line);

  // 1. Sequence-style note: `note right of Animal: Can fly`, `note over Animal: Can fly`, `note over A, B: Shared`
  const posMatch = CLASS_NOTE_POS_RE.exec(code);
  if (posMatch) {
    const keyword = posMatch[2];
    const position = posMatch[3].replace(/\s+/g, ' ').toLowerCase();
    const target = posMatch[4];
    const afterTarget = posMatch[5];
    const trimmedAfter = afterTarget.trimStart();

    // Ensure a valid delimiter separates target from what follows (empty, `,`, `:`, or whitespace).
    const startsWithComma = trimmedAfter.startsWith(',');
    const startsWithColon = trimmedAfter.startsWith(':');
    const startsWithWhitespace = afterTarget.startsWith(' ') || afterTarget.startsWith('\t');
    if (afterTarget.length > 0 && !startsWithComma && !startsWithColon && !startsWithWhitespace) {
      return undefined;
    }

    if (startsWithComma) {
      const colonIdx = trimmedAfter.indexOf(':');
      const rawText = colonIdx !== -1 ? trimmedAfter.slice(colonIdx + 1) : '';
      if (keyword !== 'note' && !inNamespaceBody) {
        return undefined;
      }
      const cleanText = unwrapNoteText(rawText);
      const noteText = cleanText.length > 0 ? cleanText : 'Note text';
      const displayText = truncateDisplay(noteText, 40);
      const posCol = code.indexOf(posMatch[3], posMatch[1].length + keyword.length) + 1;
      const suggestion =
        code.length <= MAX_SUGGESTION_LENGTH && !cleanText.includes('"')
          ? `note "${noteText}"`
          : undefined;
      return {
        code: 'CLASS_UNQUOTED_NOTE',
        line: lineNumber,
        column: posCol,
        hint: `Class diagram notes attach to one class ('note for <Class> "<text>"') or stand alone ('note "<text>"') instead of 'note ${position} ...'. Did you mean 'note "${displayText}"'?`,
        suggestion,
      };
    }

    const rawRest = startsWithColon ? trimmedAfter.slice(1) : afterTarget;
    if (
      keyword !== 'note' &&
      !inNamespaceBody &&
      (startsWithColon || !QUOTED_NOTE_TEXT_RE.test(rawRest))
    ) {
      return undefined;
    }
    const cleanText = unwrapNoteText(rawRest);
    const noteText = cleanText.length > 0 ? cleanText : 'Note text';
    const displayTarget = truncateDisplay(target, 40);
    const displayText = truncateDisplay(noteText, 40);
    const posCol = code.indexOf(posMatch[3], posMatch[1].length + keyword.length) + 1;
    const suggestion =
      code.length <= MAX_SUGGESTION_LENGTH && !cleanText.includes('"')
        ? `note for ${target} "${noteText}"`
        : undefined;
    return {
      code: 'CLASS_UNQUOTED_NOTE',
      line: lineNumber,
      column: posCol,
      hint: `Class diagram notes use 'note for <Class> "<text>"' instead of 'note ${position} ...'. Did you mean 'note for ${displayTarget} "${displayText}"'?`,
      suggestion,
    };
  }

  // 2. Targeted note: `note for <Class> ...`
  const forMatch = CLASS_NOTE_FOR_RE.exec(code);
  if (forMatch) {
    const keyword = forMatch[2];
    const spaceAfterNote = forMatch[3];
    const forKeyword = forMatch[4];
    const target = forMatch[5];
    const rest = forMatch[6];
    const isExactKeyword = keyword === 'note' && forKeyword === 'for';
    const isValidQuotedRest = QUOTED_NOTE_TEXT_RE.test(rest);

    if (isExactKeyword && spaceAfterNote === ' ' && isValidQuotedRest) {
      return undefined;
    }
    if (keyword !== 'note' && !inNamespaceBody && !isValidQuotedRest) {
      return undefined;
    }

    const prefixBeforeRest = code.length - rest.length;
    const displayTarget = truncateDisplay(target, 40);
    const trimmedRest = rest.trim();

    if (trimmedRest.length === 0) {
      return {
        code: 'CLASS_UNQUOTED_NOTE',
        line: lineNumber,
        column: prefixBeforeRest + 1,
        hint: `Class diagram notes require double-quoted text after the class name. Did you mean 'note for ${displayTarget} "Note text"'?`,
        suggestion:
          code.length <= MAX_SUGGESTION_LENGTH ? `note for ${target} "Note text"` : undefined,
      };
    }

    if (trimmedRest.startsWith(':')) {
      const colonOffset = rest.indexOf(':');
      const cleanText = unwrapNoteText(rest.slice(colonOffset + 1));
      const noteText = cleanText.length > 0 ? cleanText : 'Note text';
      const displayText = truncateDisplay(noteText, 40);
      const suggestion =
        code.length <= MAX_SUGGESTION_LENGTH && !cleanText.includes('"')
          ? `note for ${target} "${noteText}"`
          : undefined;
      return {
        code: 'CLASS_UNQUOTED_NOTE',
        line: lineNumber,
        column: prefixBeforeRest + colonOffset + 1,
        hint: `Class diagram notes do not use ':' and require double-quoted text. Did you mean 'note for ${displayTarget} "${displayText}"'?`,
        suggestion,
      };
    }

    const cleanText = unwrapNoteText(trimmedRest);
    const noteText = cleanText.length > 0 ? cleanText : 'Note text';
    const displayText = truncateDisplay(noteText, 40);
    const suggestion =
      code.length <= MAX_SUGGESTION_LENGTH && !cleanText.includes('"')
        ? `note for ${target} "${noteText}"`
        : undefined;

    let column: number;
    let hint: string;
    if (!isExactKeyword && isValidQuotedRest) {
      column =
        keyword !== 'note'
          ? forMatch[1].length + 1
          : forMatch[1].length + keyword.length + spaceAfterNote.length + 1;
      hint = `Class diagram note keywords are case-sensitive ('note for'). Did you mean 'note for ${displayTarget} "${displayText}"'?`;
    } else if (isExactKeyword && spaceAfterNote !== ' ' && isValidQuotedRest) {
      column = forMatch[1].length + keyword.length + 1;
      hint = `Class diagram 'note for' must have a single space between 'note' and 'for'. Did you mean 'note for ${displayTarget} "${displayText}"'?`;
    } else {
      const leadingRestSpaces = rest.length - rest.trimStart().length;
      column = prefixBeforeRest + leadingRestSpaces + 1;
      hint = `Class diagram note text must be wrapped in double quotes. Did you mean 'note for ${displayTarget} "${displayText}"'?`;
    }

    return {
      code: 'CLASS_UNQUOTED_NOTE',
      line: lineNumber,
      column,
      hint,
      suggestion,
    };
  }

  // 3. Standalone note: `note ...`
  const standaloneMatch = CLASS_NOTE_STANDALONE_RE.exec(code);
  if (standaloneMatch) {
    const keyword = standaloneMatch[2];
    const delimiter = standaloneMatch[3];
    const rawRest = standaloneMatch[4];
    const rest = rawRest.trim();
    const hasColon = delimiter.includes(':');
    const isExactQuoted = EXACT_QUOTED_NOTE_TEXT_RE.test(rest);

    if (keyword === 'note' && !hasColon && isExactQuoted) {
      return undefined;
    }
    if (keyword !== 'note' && !inNamespaceBody && (hasColon || !isExactQuoted)) {
      return undefined;
    }
    if (CLASS_RELATION_START_RE.test(rest)) {
      return undefined;
    }

    const cleanText = unwrapNoteText(rest);
    const noteText = cleanText.length > 0 ? cleanText : 'Note text';
    const displayText = truncateDisplay(noteText, 40);
    const suggestion =
      code.length <= MAX_SUGGESTION_LENGTH && !cleanText.includes('"')
        ? `note "${noteText}"`
        : undefined;

    let column: number;
    let hint: string;
    if (keyword !== 'note' && !hasColon && isExactQuoted) {
      column = standaloneMatch[1].length + 1;
      hint = `Class diagram note keywords are case-sensitive ('note'). Did you mean 'note "${displayText}"'?`;
    } else if (hasColon) {
      column = standaloneMatch[1].length + keyword.length + delimiter.indexOf(':') + 1;
      hint = `Class diagram notes do not use ':' and require double-quoted text. Did you mean 'note "${displayText}"'?`;
    } else {
      const leadingRestSpaces = rawRest.length - rawRest.trimStart().length;
      column =
        standaloneMatch[1].length + keyword.length + delimiter.length + leadingRestSpaces + 1;
      hint = `Class diagram note text must be wrapped in double quotes. Did you mean 'note "${displayText}"'?`;
    }

    return {
      code: 'CLASS_UNQUOTED_NOTE',
      line: lineNumber,
      column,
      hint,
      suggestion,
    };
  }

  return undefined;
};

const detectClassSyntaxMistakes = (
  error: unknown,
  message: string,
  rawLines: readonly string[],
  mappedLine: number,
  baseColumn: number,
  headerIdx: number,
  isEofError: boolean,
  hasExplicitPosition: boolean,
  structure: ClassDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const rawToken = extractJisonHash(error)?.token;
  const jisonToken = typeof rawToken === 'string' ? rawToken : undefined;
  const isEofInStruct = jisonToken === 'EOF_IN_STRUCT' || /got 'eof_in_struct'/i.test(message);
  const isOpenInStruct = jisonToken === 'OPEN_IN_STRUCT' || /got 'open_in_struct'/i.test(message);

  // Priority 1: Direction placed on the `classDiagram` header line
  const headerDirection = findClassHeaderDirection(rawLines[headerIdx] ?? '', headerIdx + 1);
  if (headerDirection) {
    return headerDirection;
  }

  // Priority 2: Nested `{` inside an open `class` body (or forgotten `}` before next block)
  if (isOpenInStruct) {
    const nestedBrace = buildClassNestedBraceDiagnostic(
      structure,
      rawLines,
      mappedLine,
      baseColumn
    );
    if (nestedBrace) {
      return nestedBrace;
    }
  }

  // Priority 3: Unclosed `class` / `namespace` block at EOF
  if (isEofError || isEofInStruct) {
    const unclosedBrace = buildClassUnclosedBraceDiagnostic(structure);
    if (unclosedBrace) {
      return unclosedBrace;
    }
  }

  // Priority 4: Line-local syntax mistake detectors on error line and its predecessor
  const bodyStartIdx = headerIdx + 1;
  if (bodyStartIdx < rawLines.length) {
    const targetIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
    const candidateIndices =
      targetIdx - 1 >= bodyStartIdx ? [targetIdx, targetIdx - 1] : [targetIdx];

    for (const idx of candidateIndices) {
      const line = rawLines[idx] ?? '';
      if (isCommentRawLine(line)) {
        continue;
      }
      const context = structure.lineContexts[idx];
      if (context?.inClassBody || context?.inAccDescr) {
        continue;
      }
      const lineNumber = idx + 1;
      const inNamespaceBody = Boolean(context?.inNamespaceBody);

      if (inNamespaceBody) {
        const namespaceRelation = findClassNamespaceRelation(line, lineNumber);
        if (namespaceRelation) {
          return namespaceRelation;
        }
      }

      const genericAngle = findClassGenericAngleBrackets(line, lineNumber);
      if (genericAngle) {
        return genericAngle;
      }

      const unquotedNote = findClassUnquotedNote(line, lineNumber, inNamespaceBody);
      if (unquotedNote) {
        return unquotedNote;
      }

      if (!inNamespaceBody) {
        const singleDash = findClassSingleDashArrow(line, lineNumber);
        if (singleDash) {
          return singleDash;
        }
      }
    }
  }

  // Priority 5: Synthetic-error structural fallbacks (only when no Jison hash token is present)
  if (jisonToken === undefined) {
    if (
      structure.nestedBraceInClass &&
      (structure.nestedBraceInClass.line === mappedLine ||
        structure.nestedBraceInClass.line === mappedLine - 1)
    ) {
      return buildClassNestedBraceFromStructure(structure.nestedBraceInClass, structure, rawLines);
    }

    const innermostUnclosed = structure.unclosedBlocks.at(-1);
    if (
      innermostUnclosed &&
      (!hasExplicitPosition ||
        mappedLine >= rawLines.length ||
        innermostUnclosed.line === mappedLine)
    ) {
      return buildClassUnclosedBraceDiagnostic(structure);
    }
  }

  return undefined;
};

const normalizeSuggestion = (
  candidate: string | undefined,
  preserveLeadingIndent = false
): string | undefined => {
  if (!candidate) {
    return undefined;
  }
  const clean = stripXmlControlChars(candidate);
  const normalized = preserveLeadingIndent ? clean.trimEnd() : clean.trim();
  if (!normalized || normalized.length > MAX_SUGGESTION_LENGTH) {
    return undefined;
  }
  return normalized;
};

const finalizeDiagnostic = (params: {
  code?: string;
  message: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  rawLines: readonly string[];
  hint?: string;
  suggestion?: string;
  preserveSuggestionIndent?: boolean;
  diagramType?: string;
}): MermaidErrorDiagnostic => {
  const safeLine = clampPositiveInt(params.line, Math.max(1, params.rawLines.length));
  const rawSourceLine = params.rawLines[safeLine - 1] ?? '';
  const sourceLine = stripXmlControlChars(rawSourceLine);
  const safeColumn = clampPositiveInt(params.column, sourceLine.length + 1);
  const visualColumn = computeVisualColumn(sourceLine, safeColumn);
  const pointer = buildPointer(visualColumn);
  const suggestion = normalizeSuggestion(params.suggestion, params.preserveSuggestionIndent);

  // Guard against inverted or mismatched diagnostic spans (e.g. detector shifted line/col)
  let safeEndLine = params.endLine;
  let safeEndColumn = params.endColumn;
  if (safeEndLine !== undefined && safeEndLine < safeLine) {
    safeEndLine = undefined;
    safeEndColumn = undefined;
  } else if (
    safeEndColumn !== undefined &&
    (safeEndLine === undefined || safeEndLine === safeLine) &&
    safeEndColumn < safeColumn
  ) {
    safeEndLine = undefined;
    safeEndColumn = undefined;
  }

  const hint = params.hint !== undefined ? stripXmlControlChars(params.hint) : undefined;

  const diagnostic: MermaidErrorDiagnostic = {
    code: params.code,
    message: params.message,
    line: safeLine,
    column: safeColumn,
    visualColumn,
    endLine: safeEndLine,
    endColumn: safeEndColumn,
    sourceLine,
    pointer,
    hint,
    suggestion,
    diagramType: params.diagramType,
    formatted: '',
  };
  diagnostic.formatted = formatErrorDiagnostic(diagnostic);
  return diagnostic;
};

const buildFrontmatterYamlDiagnostic = (
  message: string,
  rawLines: readonly string[],
  line: number,
  column: number
): MermaidErrorDiagnostic => {
  const safeLine = clampPositiveInt(line, Math.max(1, rawLines.length));
  const sourceLine = rawLines[safeLine - 1] ?? '';

  let hint: string;
  let suggestion: string | undefined;
  if (sourceLine.includes('\t') || /tab character/i.test(message)) {
    hint =
      'Invalid YAML frontmatter indentation (tabs are disallowed in YAML). Did you mean spaces (e.g. 2 spaces)?';
    if (sourceLine.includes('\t') && sourceLine.length <= MAX_SUGGESTION_LENGTH) {
      suggestion = sourceLine.replaceAll('\t', '  ');
    }
  } else if (/indentation/i.test(message)) {
    hint = `Invalid YAML frontmatter indentation on line ${safeLine}. Did you mean consistent 2-space indentation?`;
  } else {
    hint = `Invalid YAML frontmatter syntax on line ${safeLine}. Check key-value colons ('key: value') and 2-space indentation.`;
  }

  return finalizeDiagnostic({
    code: 'FRONTMATTER_INVALID_YAML',
    message,
    line: safeLine,
    column,
    rawLines,
    hint,
    suggestion,
    preserveSuggestionIndent: true,
  });
};

const extractYamlMark = (error: unknown): { line: number; column: number } | undefined => {
  if (error === null || typeof error !== 'object' || !('mark' in error)) {
    return undefined;
  }
  const mark = (error as { mark?: unknown }).mark;
  if (mark === null || typeof mark !== 'object') {
    return undefined;
  }
  const line = (mark as { line?: unknown }).line;
  const column = (mark as { column?: unknown }).column;
  if (typeof line === 'number' && Number.isFinite(line)) {
    const safeColumn =
      typeof column === 'number' && Number.isFinite(column) ? Math.max(0, Math.floor(column)) : 0;
    return {
      line: Math.max(0, Math.floor(line)),
      column: safeColumn,
    };
  }
  return undefined;
};

const STATE_DIRECTION_LINE_RE = /(?:^|\W)direction[\t\r ]+(?:tb|bt|rl|lr)(?!\w)/i;

const findLastStateStereotypeStart = (line: string): number => {
  if (!line.includes('<<') && !line.includes('[[')) {
    return -1;
  }
  let commentEnd = line.length;
  let pos = 0;
  while (pos < line.length) {
    const pct = line.indexOf('%%', pos);
    if (pct === -1) {
      break;
    }
    if (line.charAt(pct + 2) === '{') {
      const close = line.indexOf('}%%', pct + 3);
      if (close === -1) {
        commentEnd = pct;
        break;
      }
      pos = close + 3;
      continue;
    }
    commentEnd = pct;
    break;
  }
  const searchSlice = commentEnd === line.length ? line : line.slice(0, commentEnd);
  let lastStart = -1;
  const re = /(?:\[\[|<<)(?:fork|join|choice)(?:]]|>>)/gi;
  for (const match of searchSlice.matchAll(re)) {
    if (match.index !== undefined) {
      lastStart = match.index;
    }
  }
  return lastStart;
};

const isStateHorizontalSpace = (ch: string | undefined): boolean =>
  ch === ' ' || ch === '\t' || ch === '\r';

const matchAsciiCaseInsensitiveAt = (line: string, pos: number, lowerWord: string): boolean => {
  if (pos + lowerWord.length > line.length) {
    return false;
  }
  for (let offset = 0; offset < lowerWord.length; offset++) {
    let code = line.charCodeAt(pos + offset);
    if (code >= 0x41 && code <= 0x5a) {
      code += 0x20;
    }
    if (code !== lowerWord.charCodeAt(offset)) {
      return false;
    }
  }
  return true;
};

const skipStateSpaces = (line: string, start: number): number => {
  let pos = start;
  while (pos < line.length && isStateHorizontalSpace(line.charAt(pos))) {
    pos++;
  }
  return pos;
};

const skipStateSpacesAndDirectives = (
  line: string,
  start: number,
  directiveState: { inDirective: boolean }
): number => {
  let pos = start;
  while (pos < line.length) {
    const ch = line.charAt(pos);
    if (isStateHorizontalSpace(ch)) {
      pos++;
      continue;
    }
    if (ch === '%' && line.charAt(pos + 1) === '%' && line.charAt(pos + 2) === '{') {
      const end = line.indexOf('}%%', pos + 3);
      if (end === -1) {
        directiveState.inDirective = true;
        return line.length;
      }
      pos = end + 3;
      continue;
    }
    break;
  }
  return pos;
};

const consumeStateRemainderForDirective = (
  line: string,
  start: number,
  directiveState: { inDirective: boolean }
): void => {
  let pos = start;
  while (pos < line.length) {
    const open = line.indexOf('%%{', pos);
    if (open === -1) {
      return;
    }
    const close = line.indexOf('}%%', open + 3);
    if (close === -1) {
      directiveState.inDirective = true;
      return;
    }
    pos = close + 3;
  }
};

const isStateIdRunChar = (ch: string): boolean =>
  ch !== ':' && ch !== '\n' && ch !== ' ' && ch !== '\t' && ch !== '\r' && ch !== '-' && ch !== '{';

const isStateDeclWordChar = (ch: string): boolean =>
  ch !== ' ' && ch !== '\t' && ch !== '\r' && ch !== '\n' && ch !== '{';

const isStateNoteTargetChar = (ch: string): boolean =>
  ch !== ':' && ch !== '\n' && ch !== ' ' && ch !== '\t' && ch !== '\r' && ch !== '-';

const cleanStateCompositeName = (rawName: string): string | undefined => {
  const styleIdx = rawName.indexOf(':::');
  const trimmed = (styleIdx === -1 ? rawName : rawName.slice(0, styleIdx)).trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

interface StateOrigin {
  line: number;
  col: number;
  rawLine: string;
}

const parseStateAliasAfterQuote = (
  line: string,
  start: number,
  origin: StateOrigin,
  directiveState: { inDirective: boolean }
): { nextPos: number; pending?: StateDiagramBlockEntry } => {
  const afterSpaces = skipStateSpacesAndDirectives(line, start, directiveState);
  if (afterSpaces >= line.length) {
    return { nextPos: line.length };
  }
  if (
    !matchAsciiCaseInsensitiveAt(line, afterSpaces, 'as') ||
    !isStateHorizontalSpace(line.charAt(afterSpaces + 2))
  ) {
    return { nextPos: afterSpaces };
  }

  const idStart = skipStateSpacesAndDirectives(line, afterSpaces + 2, directiveState);
  if (idStart >= line.length) {
    return { nextPos: line.length };
  }

  let end = idStart;
  while (end < line.length && line.charAt(end) !== '{') {
    if (line.charAt(end) === '%' && line.charAt(end + 1) === '%') {
      if (line.charAt(end + 2) === '{') {
        const dEnd = line.indexOf('}%%', end + 3);
        if (dEnd === -1) {
          directiveState.inDirective = true;
          end = line.length;
          break;
        }
        end = dEnd + 3;
        continue;
      }
      break;
    }
    end++;
  }

  const rawAlias = line.slice(idStart, end).trim();
  const aliasName = rawAlias.includes('%%{')
    ? cleanStateCompositeName(stripInlineDirectivesLinear(rawAlias))
    : cleanStateCompositeName(rawAlias);

  if (!aliasName) {
    return { nextPos: end };
  }

  return {
    nextPos: end,
    pending: {
      kind: 'composite',
      line: origin.line,
      col: origin.col,
      name: aliasName,
      rawLine: origin.rawLine,
    },
  };
};

/**
 * Performs a single-pass O(N) structural scan of a Mermaid State diagram (`stateDiagram` or
 * `stateDiagram-v2`) to track composite `state ... { ... }` blocks, multi-line `note ... end note`
 * blocks, `accDescr { ... }` blocks, and per-line structural contexts.
 *
 * Strictly models `stateDiagram.jison`'s lexer rules: token-start-only `}` and `#`, same-line
 * `<STATE>` handling, line-wide `direction`, multi-line quoted `state "..." as id {` and floating
 * notes, inline `:`/`;` semantics, and non-empty `%%` comment stripping.
 */
export function scanStateDiagramStructure(
  rawLines: readonly string[],
  startLineIndex = 0
): StateDiagramStructure {
  const safeStart = Number.isFinite(startLineIndex)
    ? Math.max(0, Math.min(Math.floor(startLineIndex), rawLines.length))
    : 0;

  const lineContexts: StateDiagramLineContext[] = [];
  for (let i = 0; i < safeStart; i++) {
    lineContexts.push({
      inCompositeState: false,
      compositeDepth: 0,
      inNoteBlock: false,
      inAccDescr: false,
    });
  }

  const compositeStack: StateDiagramBlockEntry[] = [];
  let activeNote: StateDiagramBlockEntry | undefined;
  let inAccDescr = false;
  const directiveState = { inDirective: false };
  let inQuoteKind: 'state' | 'note' | undefined;
  let stateStringOrigin: StateOrigin | undefined;
  let pendingComposite: StateDiagramBlockEntry | undefined;

  for (let i = safeStart; i < rawLines.length; i++) {
    const line = rawLines[i];
    lineContexts.push({
      inCompositeState: !inAccDescr && compositeStack.length > 0,
      compositeDepth: !inAccDescr ? compositeStack.length : 0,
      inNoteBlock: !inAccDescr && activeNote !== undefined,
      inAccDescr,
    });

    const trimmedLine = line.trim();
    if (
      !directiveState.inDirective &&
      trimmedLine.startsWith('%%') &&
      !trimmedLine.startsWith('%%{') &&
      trimmedLine.length > 2
    ) {
      continue;
    }

    let pos = 0;
    let inStateDecl = false;
    let stateDeclHasName = false;
    let currentStateOrigin: StateOrigin | undefined;
    let sawNonWsToken = false;
    let lastStereotypeStart: number | undefined;

    if (directiveState.inDirective) {
      const directiveEnd = line.indexOf('}%%', pos);
      if (directiveEnd === -1) {
        continue;
      }
      directiveState.inDirective = false;
      pos = directiveEnd + 3;
    }

    if (inAccDescr) {
      while (pos < line.length) {
        const ch = line.charAt(pos);
        if (ch === '%' && line.charAt(pos + 1) === '%' && line.charAt(pos + 2) === '{') {
          const directiveEnd = line.indexOf('}%%', pos + 3);
          if (directiveEnd === -1) {
            directiveState.inDirective = true;
            pos = line.length;
            break;
          }
          pos = directiveEnd + 3;
          continue;
        }
        if (ch === '}') {
          inAccDescr = false;
          pos++;
          break;
        }
        pos++;
      }
      if (inAccDescr || directiveState.inDirective || pos >= line.length) {
        continue;
      }
    }

    if (activeNote !== undefined) {
      const scan = skipStateSpacesAndDirectives(line, pos, directiveState);
      if (directiveState.inDirective || scan >= line.length) {
        continue;
      }
      if (
        matchAsciiCaseInsensitiveAt(line, scan, 'end note') &&
        (scan + 8 >= line.length || !isAsciiWordCharCode(line.charCodeAt(scan + 8)))
      ) {
        activeNote = undefined;
        pos = scan + 8;
        sawNonWsToken = true;
      } else {
        consumeStateRemainderForDirective(line, scan, directiveState);
        continue;
      }
    }

    if (inQuoteKind !== undefined) {
      const closeQuote = line.indexOf('"', pos);
      if (closeQuote === -1) {
        continue;
      }
      const finishedKind = inQuoteKind;
      inQuoteKind = undefined;
      pos = closeQuote + 1;
      sawNonWsToken = true;
      if (finishedKind === 'note') {
        consumeStateRemainderForDirective(line, pos, directiveState);
        continue;
      }
      if (stateStringOrigin) {
        const parsed = parseStateAliasAfterQuote(line, pos, stateStringOrigin, directiveState);
        stateStringOrigin = undefined;
        pos = parsed.nextPos;
        inStateDecl = true;
        if (parsed.pending) {
          pendingComposite = parsed.pending;
          stateDeclHasName = true;
        } else {
          pendingComposite = undefined;
          stateDeclHasName = false;
        }
      }
    }

    if (!sawNonWsToken) {
      const firstTokenPos = skipStateSpacesAndDirectives(line, pos, directiveState);
      if (directiveState.inDirective) {
        continue;
      }
      if (firstTokenPos >= line.length) {
        pendingComposite = undefined;
        continue;
      }
      if (
        line.charAt(firstTokenPos) === '%' &&
        line.charAt(firstTokenPos + 1) === '%' &&
        line.charAt(firstTokenPos + 2) !== '{'
      ) {
        pendingComposite = undefined;
        continue;
      }
      pos = firstTokenPos;
      if (line.charAt(pos) !== '#') {
        const rest = pos === 0 ? line : line.slice(pos);
        const dirCheck = rest.includes('%%{') ? stripInlineDirectivesLinear(rest) : rest;
        if (STATE_DIRECTION_LINE_RE.test(dirCheck)) {
          pendingComposite = undefined;
          consumeStateRemainderForDirective(line, pos, directiveState);
          continue;
        }
      }
    }

    while (pos < line.length) {
      const ch = line.charAt(pos);

      if (isStateHorizontalSpace(ch)) {
        pos++;
        continue;
      }

      if (ch === '%' && line.charAt(pos + 1) === '%') {
        if (line.charAt(pos + 2) === '{') {
          const directiveEnd = line.indexOf('}%%', pos + 3);
          if (directiveEnd === -1) {
            directiveState.inDirective = true;
            break;
          }
          pos = directiveEnd + 3;
          continue;
        }
        break;
      }

      if (ch === '#') {
        if (!sawNonWsToken) {
          pendingComposite = undefined;
        }
        consumeStateRemainderForDirective(line, pos + 1, directiveState);
        break;
      }

      sawNonWsToken = true;

      if (ch === '"') {
        if (inStateDecl && currentStateOrigin) {
          const closeQuote = line.indexOf('"', pos + 1);
          if (closeQuote === -1) {
            inQuoteKind = 'state';
            stateStringOrigin = currentStateOrigin;
            pendingComposite = undefined;
            break;
          }
          const parsed = parseStateAliasAfterQuote(
            line,
            closeQuote + 1,
            currentStateOrigin,
            directiveState
          );
          pos = parsed.nextPos;
          if (parsed.pending) {
            pendingComposite = parsed.pending;
            stateDeclHasName = true;
          } else {
            pendingComposite = undefined;
          }
          continue;
        }
        pendingComposite = undefined;
        const closeQuote = line.indexOf('"', pos + 1);
        if (closeQuote === -1) {
          break;
        }
        pos = closeQuote + 1;
        continue;
      }

      if (ch === '{') {
        inStateDecl = false;
        stateDeclHasName = false;
        currentStateOrigin = undefined;
        if (pendingComposite !== undefined) {
          compositeStack.push(pendingComposite);
          pendingComposite = undefined;
        }
        pos++;
        continue;
      }

      if (inStateDecl) {
        let wordEnd = pos;
        while (wordEnd < line.length && isStateDeclWordChar(line.charAt(wordEnd))) {
          if (line.charAt(wordEnd) === '%' && line.charAt(wordEnd + 1) === '%') {
            break;
          }
          wordEnd++;
        }
        if (wordEnd === pos) {
          pos++;
          continue;
        }
        const word = line.slice(pos, wordEnd);
        if (!stateDeclHasName && currentStateOrigin) {
          const name = cleanStateCompositeName(word);
          pendingComposite = {
            kind: 'composite',
            line: currentStateOrigin.line,
            col: currentStateOrigin.col,
            ...(name !== undefined ? { name } : {}),
            rawLine: currentStateOrigin.rawLine,
          };
          stateDeclHasName = true;
        } else {
          pendingComposite = undefined;
        }
        pos = wordEnd;
        continue;
      }

      if (ch === '}') {
        pendingComposite = undefined;
        if (compositeStack.length > 0) {
          compositeStack.pop();
        }
        pos++;
        continue;
      }

      if (ch === ':') {
        if (line.charAt(pos + 1) === ':' && line.charAt(pos + 2) === ':') {
          pos += 3;
          continue;
        }
        pendingComposite = undefined;
        const semiIdx = line.indexOf(';', pos + 1);
        if (semiIdx === -1) {
          consumeStateRemainderForDirective(line, pos + 1, directiveState);
          break;
        }
        // Jump directly to `;` (not `semiIdx + 1`) so `;}` lexes as ID while `; }` pops `}`.
        pos = semiIdx;
        continue;
      }

      if (ch === '[' && line.charAt(pos + 1) === '*' && line.charAt(pos + 2) === ']') {
        pendingComposite = undefined;
        pos += 3;
        continue;
      }

      if (ch === '-') {
        pendingComposite = undefined;
        if (line.charAt(pos + 1) === '-') {
          pos += line.charAt(pos + 2) === '>' ? 3 : 2;
        } else {
          pos++;
        }
        continue;
      }

      // Keywords at token start (case-insensitive)
      if (compositeStack.length === 0 && matchAsciiCaseInsensitiveAt(line, pos, 'statediagram')) {
        const afterV2 = matchAsciiCaseInsensitiveAt(line, pos + 12, '-v2') ? pos + 15 : pos + 12;
        if (afterV2 >= line.length || isStateHorizontalSpace(line.charAt(afterV2))) {
          pendingComposite = undefined;
          pos = afterV2;
          continue;
        }
      }

      if (compositeStack.length === 0 && matchAsciiCaseInsensitiveAt(line, pos, 'accdescr')) {
        const afterAcc = skipStateSpaces(line, pos + 8);
        const delim = line.charAt(afterAcc);
        if (delim === '{') {
          pendingComposite = undefined;
          inAccDescr = true;
          pos = afterAcc + 1;
          while (pos < line.length) {
            const c = line.charAt(pos);
            if (c === '%' && line.charAt(pos + 1) === '%' && line.charAt(pos + 2) === '{') {
              const directiveEnd = line.indexOf('}%%', pos + 3);
              if (directiveEnd === -1) {
                directiveState.inDirective = true;
                pos = line.length;
                break;
              }
              pos = directiveEnd + 3;
              continue;
            }
            if (c === '}') {
              inAccDescr = false;
              pos++;
              break;
            }
            pos++;
          }
          continue;
        }
        if (delim === ':') {
          pendingComposite = undefined;
          consumeStateRemainderForDirective(line, afterAcc + 1, directiveState);
          break;
        }
      }

      if (matchAsciiCaseInsensitiveAt(line, pos, 'acctitle')) {
        const afterTitle = skipStateSpaces(line, pos + 8);
        if (line.charAt(afterTitle) === ':') {
          pendingComposite = undefined;
          consumeStateRemainderForDirective(line, afterTitle + 1, directiveState);
          break;
        }
      }

      if (
        matchAsciiCaseInsensitiveAt(line, pos, 'classdef') &&
        isStateHorizontalSpace(line.charAt(pos + 8))
      ) {
        pendingComposite = undefined;
        consumeStateRemainderForDirective(line, pos + 8, directiveState);
        break;
      }

      if (
        (matchAsciiCaseInsensitiveAt(line, pos, 'style') &&
          isStateHorizontalSpace(line.charAt(pos + 5))) ||
        (matchAsciiCaseInsensitiveAt(line, pos, 'class') &&
          isStateHorizontalSpace(line.charAt(pos + 5)))
      ) {
        pendingComposite = undefined;
        consumeStateRemainderForDirective(line, pos + 5, directiveState);
        break;
      }

      if (
        matchAsciiCaseInsensitiveAt(line, pos, 'state') &&
        isStateHorizontalSpace(line.charAt(pos + 5))
      ) {
        pendingComposite = undefined;
        const afterKw = skipStateSpacesAndDirectives(line, pos + 5, directiveState);
        if (directiveState.inDirective || afterKw >= line.length) {
          break;
        }
        lastStereotypeStart ??= findLastStateStereotypeStart(line);
        if (lastStereotypeStart >= afterKw) {
          consumeStateRemainderForDirective(line, afterKw, directiveState);
          break;
        }
        currentStateOrigin = { line: i + 1, col: pos + 1, rawLine: line };
        inStateDecl = true;
        stateDeclHasName = false;
        pos = afterKw;
        continue;
      }

      if (
        matchAsciiCaseInsensitiveAt(line, pos, 'note') &&
        isStateHorizontalSpace(line.charAt(pos + 4))
      ) {
        pendingComposite = undefined;
        const noteCol = pos + 1;
        const afterNote = skipStateSpacesAndDirectives(line, pos + 4, directiveState);
        if (directiveState.inDirective || afterNote >= line.length) {
          break;
        }
        if (line.charAt(afterNote) === '"') {
          const closeQuote = line.indexOf('"', afterNote + 1);
          if (closeQuote === -1) {
            inQuoteKind = 'note';
          } else {
            consumeStateRemainderForDirective(line, closeQuote + 1, directiveState);
          }
          break;
        }

        let afterSide = -1;
        if (
          matchAsciiCaseInsensitiveAt(line, afterNote, 'left of') &&
          isStateHorizontalSpace(line.charAt(afterNote + 7))
        ) {
          afterSide = afterNote + 7;
        } else if (
          matchAsciiCaseInsensitiveAt(line, afterNote, 'right of') &&
          isStateHorizontalSpace(line.charAt(afterNote + 8))
        ) {
          afterSide = afterNote + 8;
        }

        if (afterSide === -1) {
          consumeStateRemainderForDirective(line, afterNote, directiveState);
          break;
        }

        const targetStart = skipStateSpacesAndDirectives(line, afterSide, directiveState);
        if (directiveState.inDirective || targetStart >= line.length) {
          break;
        }

        let targetEnd = targetStart;
        if (
          line.charAt(targetStart) === '[' &&
          line.charAt(targetStart + 1) === '*' &&
          line.charAt(targetStart + 2) === ']'
        ) {
          targetEnd = targetStart + 3;
        } else {
          while (targetEnd < line.length && isStateNoteTargetChar(line.charAt(targetEnd))) {
            if (line.charAt(targetEnd) === '%' && line.charAt(targetEnd + 1) === '%') {
              break;
            }
            targetEnd++;
          }
        }

        if (targetEnd === targetStart) {
          consumeStateRemainderForDirective(line, targetStart, directiveState);
          break;
        }

        const targetName = line.slice(targetStart, targetEnd);
        const afterTarget = skipStateSpacesAndDirectives(line, targetEnd, directiveState);
        if (directiveState.inDirective) {
          break;
        }

        // Inline `<NOTE_TEXT>\s*":"[^:\n;]+` requires a non-`:`/non-`;` char right after `:`
        if (
          afterTarget < line.length &&
          line.charAt(afterTarget) === ':' &&
          afterTarget + 1 < line.length &&
          line.charAt(afterTarget + 1) !== ':' &&
          line.charAt(afterTarget + 1) !== ';'
        ) {
          const semiIdx = line.indexOf(';', afterTarget + 1);
          if (semiIdx === -1) {
            consumeStateRemainderForDirective(line, afterTarget + 1, directiveState);
            break;
          }
          pos = semiIdx;
          continue;
        }

        activeNote = {
          kind: 'note',
          line: i + 1,
          col: noteCol,
          name: targetName,
          rawLine: line,
        };
        consumeStateRemainderForDirective(line, afterTarget, directiveState);
        break;
      }

      // General `ID` run (`[^:\n\s\-\{]+`, stopping before `%%`, intentionally consuming `}` & `#`)
      pendingComposite = undefined;
      let idEnd = pos;
      while (idEnd < line.length && isStateIdRunChar(line.charAt(idEnd))) {
        if (line.charAt(idEnd) === '%' && line.charAt(idEnd + 1) === '%') {
          break;
        }
        idEnd++;
      }
      pos = idEnd > pos ? idEnd : pos + 1;
    }

    if (compositeStack.length > 0) {
      pendingComposite = undefined;
    }
  }

  const unclosedBlocks = activeNote ? [...compositeStack, activeNote] : [...compositeStack];
  const unclosedStateQuoteLine =
    inQuoteKind === 'state' && stateStringOrigin ? stateStringOrigin.line : undefined;
  return {
    unclosedBlocks,
    lineContexts,
    hasUnclosedComposite: compositeStack.length > 0,
    ...(activeNote ? { unclosedNoteLine: activeNote.line } : {}),
    ...(unclosedStateQuoteLine !== undefined ? { unclosedStateQuoteLine } : {}),
  };
}

const STATE_MULTIWORD_ERROR_RE = /state name must be a single word\.\s*found:\s*"(.+)"\s*$/i;
const STATE_GROUP_EXTRA_DESC_RE =
  /group nodes can only have label\.\s*remove the additional description for node \[([^\]]+)]/i;
const STATE_REVERSED_ALIAS_IN_FOUND_RE = /^([^\s"{}]+)\s+as\s+"([^"]+)"(\s*{)?$/i;
const STATE_RESERVED_IDS = new Set([
  'default',
  'click',
  'href',
  'note',
  'class',
  'style',
  'classdef',
  'scale',
  'state',
]);
const STATE_CLEAN_OPERAND_RE = /^(?:\[\*]|[^\s":{}-]+)(?::::[^\s":{}-]+)?$/;
const STATE_SINGLE_ID_RE = /^[^\s":[\]{}-]+(?::::[^\s":{}-]+)?$/;
const STATE_CLASSDEF_STYLE_RE = /^(\s*)(classdef|style)(\s+)(\S+)(.*)$/i;
const STATE_NOTE_INLINE_HYPHEN_RE = /^(\s*note\s+(?:left|right)\s+of\s+)([^\s:]+)(\s*:\s*.*)$/i;
const STATE_PREV_STATE_HEADER_RE = /^\s*state\s+([^\s"{}]+)\s*$/i;
const STATE_END_ONLY_RE = /^\s*end\s*$/i;
const STATE_GLUED_BRACE_RE = /\S}\s*$/;

const clampSuggestion = (candidate: string): string | undefined => {
  const trimmed = candidate.trim();
  return trimmed.length > 0 && trimmed.length <= MAX_SUGGESTION_LENGTH ? trimmed : undefined;
};

const deriveStateAliasId = (words: string): string => {
  const sanitized = words
    .replace(/\W+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  if (sanitized.length === 0) {
    return 's1';
  }
  if (STATE_RESERVED_IDS.has(sanitized.toLowerCase())) {
    return `${sanitized}State`;
  }
  return sanitized;
};

interface StatePrefixScan {
  prefixEnd: number;
  colonIdx: number;
  commentIdx: number;
}

const scanStatePrefixBeforeColonOrComment = (line: string): StatePrefixScan => {
  let inDoubleQuote = false;
  let colonIdx = -1;
  let commentIdx = -1;
  let prevWasTokenBoundary = true;

  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (inDoubleQuote) {
      if (ch === '"') {
        inDoubleQuote = false;
      }
      prevWasTokenBoundary = false;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      prevWasTokenBoundary = false;
      continue;
    }
    if (ch === '%' && line.charAt(i + 1) === '%') {
      if (line.charAt(i + 2) === '{') {
        const dEnd = line.indexOf('}%%', i + 3);
        if (dEnd === -1) {
          commentIdx = i;
          break;
        }
        i = dEnd + 2;
        prevWasTokenBoundary = true;
        continue;
      }
      commentIdx = i;
      break;
    }
    if (ch === '#' && prevWasTokenBoundary) {
      commentIdx = i;
      break;
    }
    if (ch === ':') {
      if (line.charAt(i + 1) === ':' && line.charAt(i + 2) === ':') {
        i += 2;
        prevWasTokenBoundary = false;
        continue;
      }
      colonIdx = i;
      break;
    }
    prevWasTokenBoundary = isStateHorizontalSpace(ch) || ch === '{' || ch === '}' || ch === ';';
  }

  let prefixEnd = line.length;
  if (colonIdx !== -1 && colonIdx < prefixEnd) {
    prefixEnd = colonIdx;
  }
  if (commentIdx !== -1 && commentIdx < prefixEnd) {
    prefixEnd = commentIdx;
  }
  return { prefixEnd, colonIdx, commentIdx };
};

const countStateGroupLabelSourcesOnLine = (line: string, nodeId: string): number => {
  const { commentIdx } = scanStatePrefixBeforeColonOrComment(line);
  const effective = (commentIdx === -1 ? line : line.slice(0, commentIdx)).trim();
  if (effective.length === 0) {
    return 0;
  }

  // Case 1: `state "<non-empty>" as <nodeId>` (and optional `: extra` without `{`)
  if (
    matchAsciiCaseInsensitiveAt(effective, 0, 'state') &&
    isStateHorizontalSpace(effective.charAt(5))
  ) {
    const quoteStart = skipStateSpaces(effective, 5);
    if (effective.charAt(quoteStart) === '"') {
      const quoteEnd = effective.indexOf('"', quoteStart + 1);
      if (quoteEnd > quoteStart + 1) {
        const afterQuote = skipStateSpaces(effective, quoteEnd + 1);
        if (
          matchAsciiCaseInsensitiveAt(effective, afterQuote, 'as') &&
          isStateHorizontalSpace(effective.charAt(afterQuote + 2))
        ) {
          const idStart = skipStateSpaces(effective, afterQuote + 2);
          if (effective.startsWith(nodeId, idStart)) {
            const afterId = idStart + nodeId.length;
            const nextCh = effective.charAt(afterId);
            const hasValidBoundary =
              afterId === effective.length ||
              isStateHorizontalSpace(nextCh) ||
              nextCh === '{' ||
              nextCh === ':' ||
              nextCh === ';';
            if (hasValidBoundary) {
              return 1;
            }
          }
        }
      }
    }
    return 0;
  }

  // Case 2: `<nodeId>[:::class] : <non-empty description>`
  if (!effective.startsWith(nodeId)) {
    return 0;
  }
  let pos = nodeId.length;
  if (effective.startsWith(':::', pos)) {
    pos += 3;
    while (
      pos < effective.length &&
      !isStateHorizontalSpace(effective.charAt(pos)) &&
      effective.charAt(pos) !== ':'
    ) {
      pos++;
    }
  }
  pos = skipStateSpaces(effective, pos);
  if (effective.charAt(pos) === ':' && !effective.startsWith(':::', pos)) {
    const desc = effective.slice(pos + 1).trim();
    if (desc.length > 0) {
      return 1;
    }
  }
  return 0;
};

const detectStateDomainErrors = (
  message: string,
  rawLines: readonly string[],
  bodyStartIdx: number,
  structure: StateDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const multiWordMatch = STATE_MULTIWORD_ERROR_RE.exec(message);
  if (multiWordMatch) {
    const rawFound = multiWordMatch[1].trim();
    const reversed = STATE_REVERSED_ALIAS_IN_FOUND_RE.exec(rawFound);

    let matchedLine = bodyStartIdx + 1;
    let matchedCol = 1;
    for (let i = bodyStartIdx; i < rawLines.length; i++) {
      const ctx = structure.lineContexts[i];
      if (ctx?.inAccDescr || ctx?.inNoteBlock) {
        continue;
      }
      const line = rawLines[i];
      const trimmed = line.trimStart();
      if (trimmed.startsWith('%%') || trimmed.startsWith('#')) {
        continue;
      }
      const foundIdx = line.indexOf(rawFound);
      if (foundIdx !== -1) {
        matchedLine = i + 1;
        matchedCol = foundIdx + 1;
        break;
      }
    }

    if (reversed) {
      const aliasId = reversed[1];
      const label = reversed[2];
      const braceSuffix = reversed[3] ? ' {' : '';
      return {
        code: 'STATE_ALIAS_SYNTAX',
        line: matchedLine,
        column: matchedCol,
        hint: `Put the quoted description before 'as' in state alias declarations (use 'state "<label>" as <id>').`,
        suggestion: clampSuggestion(`state "${label}" as ${aliasId}${braceSuffix}`),
      };
    }

    const wordsOnly = rawFound.endsWith('{') ? rawFound.slice(0, -1).trim() : rawFound;
    const aliasId = deriveStateAliasId(wordsOnly);
    return {
      code: 'STATE_MULTIWORD_NAME',
      line: matchedLine,
      column: matchedCol,
      hint: `Composite state names cannot contain spaces ('${wordsOnly}'). Give it a single-word ID using 'state "<label>" as <id> {'.`,
      suggestion: wordsOnly.includes('"')
        ? undefined
        : clampSuggestion(`state "${wordsOnly}" as ${aliasId} {`),
    };
  }

  const extraDescMatch = STATE_GROUP_EXTRA_DESC_RE.exec(message);
  if (extraDescMatch) {
    const nodeId = extraDescMatch[1];
    let seenSources = 0;
    let lastMatchLine: { line: number; col: number } | undefined;

    for (let i = bodyStartIdx; i < rawLines.length; i++) {
      const ctx = structure.lineContexts[i];
      if (ctx?.inAccDescr || ctx?.inNoteBlock) {
        continue;
      }
      const line = rawLines[i];
      const trimmed = line.trimStart();
      if (trimmed.length === 0 || trimmed.startsWith('%%') || trimmed.startsWith('#')) {
        continue;
      }
      const added = countStateGroupLabelSourcesOnLine(line, nodeId);
      if (added > 0) {
        const col = line.length - trimmed.length + 1;
        seenSources += added;
        lastMatchLine = { line: i + 1, col };
        if (seenSources >= 2) {
          return {
            code: 'STATE_GROUP_EXTRA_DESCRIPTION',
            line: i + 1,
            column: col,
            hint: `Composite state '${nodeId}' can only have one label/description. Remove this additional description line for '${nodeId}'.`,
          };
        }
      }
    }

    if (lastMatchLine) {
      return {
        code: 'STATE_GROUP_EXTRA_DESCRIPTION',
        line: lastMatchLine.line,
        column: lastMatchLine.col,
        hint: `Composite state '${nodeId}' can only have one label/description. Remove the extra description for '${nodeId}'.`,
      };
    }
  }

  return undefined;
};

const buildStateUnclosedCompositeDiagnostic = (
  structure: StateDiagramStructure,
  rawLines: readonly string[]
): DiagnosticMistakeMatch | undefined => {
  const innermost = structure.unclosedBlocks.at(-1);
  if (innermost?.kind !== 'composite') {
    return undefined;
  }

  let sawEndKeyword = false;
  let sawGluedBrace = false;
  for (let i = Math.max(0, innermost.line - 1); i < rawLines.length; i++) {
    const line = rawLines[i];
    if (STATE_END_ONLY_RE.test(line)) {
      sawEndKeyword = true;
      break;
    }
    if (STATE_GLUED_BRACE_RE.test(line) || STATE_DIRECTION_LINE_RE.test(line)) {
      const trimmed = line.trim();
      if (trimmed.endsWith('}') && trimmed.length > 1) {
        sawGluedBrace = true;
      }
    }
  }

  const label = innermost.name ? `composite state '${innermost.name}'` : 'composite state block';
  let hint: string;
  if (sawEndKeyword) {
    hint = `Unclosed ${label} opened on line ${innermost.line}. Mermaid state diagrams close composite blocks with '}', not 'end'.`;
  } else if (sawGluedBrace) {
    hint = `Unclosed ${label} opened on line ${innermost.line}. Ensure the closing '}' is separated by whitespace or placed on its own line.`;
  } else {
    hint = `Unclosed ${label} opened on line ${innermost.line}. Add a closing '}' before the end of the diagram.`;
  }

  return {
    code: 'STATE_UNCLOSED_COMPOSITE',
    line: innermost.line,
    column: innermost.col,
    hint,
    suggestion: '}',
  };
};

const findStateMissingKeyword = (
  rawLines: readonly string[],
  candidateIdx: number,
  bodyStartIdx: number,
  lineCtx: StateDiagramLineContext,
  rawStateToken: unknown,
  isLexicalError: boolean
): DiagnosticMistakeMatch | undefined => {
  if (rawStateToken !== 'STRUCT_START' && !(isLexicalError && lineCtx.inCompositeState)) {
    return undefined;
  }

  const line = rawLines[candidateIdx] ?? '';
  const { prefixEnd } = scanStatePrefixBeforeColonOrComment(line);
  const prefix = line.slice(0, prefixEnd);

  // Locate first `{` outside double quotes in prefix
  let inDoubleQuote = false;
  let braceIdx = -1;
  for (let i = 0; i < prefix.length; i++) {
    const ch = prefix.charAt(i);
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }
    if (!inDoubleQuote && ch === '{') {
      braceIdx = i;
      break;
    }
  }
  if (braceIdx === -1) {
    return undefined;
  }

  const beforeBrace = prefix.slice(0, braceIdx).trim();
  const lowerBefore = beforeBrace.toLowerCase();
  if (
    lowerBefore === 'state' ||
    lowerBefore.startsWith('state ') ||
    lowerBefore.startsWith('state\t') ||
    STATE_RESERVED_IDS.has(lowerBefore) ||
    (!lineCtx.inCompositeState && lowerBefore === 'accdescr')
  ) {
    return undefined;
  }

  if (beforeBrace.length === 0) {
    // Bare `{` on its own line (e.g. after blank/`#`/bare `%%` or inside nested composite state)
    let prevStateName: string | undefined;
    for (let back = candidateIdx - 1; back >= bodyStartIdx; back--) {
      const prevTrimmed = rawLines[back].trim();
      if (
        prevTrimmed.length === 0 ||
        prevTrimmed === '%%' ||
        prevTrimmed.startsWith('#') ||
        (prevTrimmed.startsWith('%%') && !prevTrimmed.startsWith('%%{'))
      ) {
        continue;
      }
      const prevMatch = STATE_PREV_STATE_HEADER_RE.exec(rawLines[back]);
      if (prevMatch) {
        prevStateName = prevMatch[1];
      }
      break;
    }

    return {
      code: 'STATE_MISSING_STATE_KEYWORD',
      line: candidateIdx + 1,
      column: braceIdx + 1,
      hint: prevStateName
        ? `Put '{' on the same line as 'state ${prevStateName}' (do not separate them with blank or comment lines, especially inside a composite state).`
        : `Composite state blocks must start with 'state <name> {' on the same line.`,
      suggestion: prevStateName ? clampSuggestion(`state ${prevStateName} {`) : undefined,
    };
  }

  if (STATE_SINGLE_ID_RE.test(beforeBrace)) {
    const firstNonWs = skipStateSpaces(line, 0);
    const afterBrace = line.slice(braceIdx + 1).trim();
    const rebuilt =
      afterBrace.length > 0 ? `state ${beforeBrace} { ${afterBrace}` : `state ${beforeBrace} {`;
    return {
      code: 'STATE_MISSING_STATE_KEYWORD',
      line: candidateIdx + 1,
      column: firstNonWs + 1,
      hint: `Composite state blocks require the 'state' keyword before '${beforeBrace} {' (use 'state ${beforeBrace} {').`,
      suggestion: clampSuggestion(rebuilt),
    };
  }

  return undefined;
};

interface StateArrowHit {
  start: number;
  end: number;
  token: string;
  reversed: boolean;
}

const matchPlantUmlStateArrowAt = (prefix: string, pos: number): number => {
  // Matches `-up->`, `-down->`, `-left->`, `-right->`, `-u->`, `-d->`, `-l->`, `-r->`, `-[#color]->`
  if (prefix.charAt(pos) !== '-') {
    return -1;
  }
  const next = prefix.charAt(pos + 1);
  if (next === '[') {
    const limit = Math.min(prefix.length, pos + 34);
    for (let scan = pos + 2; scan < limit; scan++) {
      if (prefix.charAt(scan) === ']') {
        if (prefix.charAt(scan + 1) === '-' && prefix.charAt(scan + 2) === '>') {
          return scan + 3;
        }
        return -1;
      }
    }
    return -1;
  }
  const dirs = ['right', 'down', 'left', 'up', 'r', 'd', 'l', 'u'];
  for (const dir of dirs) {
    if (
      matchAsciiCaseInsensitiveAt(prefix, pos + 1, dir) &&
      prefix.charAt(pos + 1 + dir.length) === '-' &&
      prefix.charAt(pos + 2 + dir.length) === '>'
    ) {
      return pos + 3 + dir.length;
    }
  }
  return -1;
};

const findInvalidStateArrowInPrefix = (
  prefix: string,
  inCompositeState: boolean
): StateArrowHit | undefined => {
  let inDoubleQuote = false;
  for (let i = 0; i < prefix.length; i++) {
    const ch = prefix.charAt(i);
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }
    if (inDoubleQuote) {
      continue;
    }

    // Skip valid arrows: `-->`, `==>`, `..>`, `<-->`, `-->>`
    if (ch === '<' && prefix.startsWith('<-->', i)) {
      i += 3;
      continue;
    }
    if (ch === '=' && prefix.startsWith('==>', i)) {
      i += 2;
      continue;
    }
    if (ch === '.' && prefix.startsWith('..>', i)) {
      i += 2;
      continue;
    }

    // Reversed `<--` or `<-` (not `<-->`)
    if (ch === '<' && prefix.charAt(i + 1) === '-') {
      let end = i + 2;
      while (end < prefix.length && prefix.charAt(end) === '-') {
        end++;
      }
      if (prefix.charAt(end) !== '>') {
        return { start: i, end, token: prefix.slice(i, end), reversed: true };
      }
      i = end;
      continue;
    }

    if (ch === '-') {
      const prev = i > 0 ? prefix.charAt(i - 1) : '';
      // Skip valid `-->` and `-->>`
      if (prefix.startsWith('-->>', i) && prev !== '-') {
        i += 3;
        continue;
      }
      if (prefix.startsWith('-->', i) && prev !== '-') {
        i += 2;
        continue;
      }
      // `-.->`
      if (prefix.startsWith('-.->', i)) {
        return { start: i, end: i + 4, token: '-.->', reversed: false };
      }
      // `->>`
      if (prefix.startsWith('->>', i) && prev !== '-') {
        return { start: i, end: i + 3, token: '->>', reversed: false };
      }
      // PlantUML directional/styled arrows (`-up->`, `-[#red]->`)
      const plantEnd = matchPlantUmlStateArrowAt(prefix, i);
      if (plantEnd !== -1) {
        return { start: i, end: plantEnd, token: prefix.slice(i, plantEnd), reversed: false };
      }
      // 3+ dashes followed by `>` (`--->`)
      if (prefix.charAt(i + 1) === '-' && prev !== '-') {
        let dashEnd = i + 2;
        while (dashEnd < prefix.length && prefix.charAt(dashEnd) === '-') {
          dashEnd++;
        }
        if (prefix.charAt(dashEnd) === '>') {
          return {
            start: i,
            end: dashEnd + 1,
            token: prefix.slice(i, dashEnd + 1),
            reversed: false,
          };
        }
        // Root-level whitespace-delimited `A -- B`
        if (
          !inCompositeState &&
          dashEnd === i + 2 &&
          isStateHorizontalSpace(prev) &&
          isStateHorizontalSpace(prefix.charAt(dashEnd))
        ) {
          return { start: i, end: dashEnd, token: '--', reversed: false };
        }
        i = dashEnd - 1;
        continue;
      }
      // Single-dash `->` (not `-->`, `==>`, `..>`, `->>`)
      if (
        prefix.charAt(i + 1) === '>' &&
        prev !== '-' &&
        prev !== '=' &&
        prev !== '.' &&
        prev !== '<'
      ) {
        return { start: i, end: i + 2, token: '->', reversed: false };
      }
    }
  }
  return undefined;
};

const sanitizeStateOperandHyphens = (operand: string): string => {
  if (operand === '[*]') {
    return operand;
  }
  const styleIdx = operand.indexOf(':::');
  if (styleIdx !== -1) {
    return `${operand.slice(0, styleIdx).replace(/-/g, '_')}${operand.slice(styleIdx)}`;
  }
  return operand.replace(/-/g, '_');
};

const findStateArrowOrHyphenMistake = (
  line: string,
  lineNumber: number,
  lineCtx: StateDiagramLineContext,
  rawStateToken: unknown,
  isLexicalError: boolean
): DiagnosticMistakeMatch | undefined => {
  if (lineCtx.inNoteBlock || lineCtx.inAccDescr) {
    return undefined;
  }

  const trimmed = line.trim();
  if (trimmed.length === 0 || trimmed.startsWith('%%') || trimmed.startsWith('#')) {
    return undefined;
  }

  // ClassDef / style hyphenated ID token on Lexical error ONLY (never CSS property values!)
  if (isLexicalError) {
    const styleIdMatch = STATE_CLASSDEF_STYLE_RE.exec(line);
    if (styleIdMatch?.[4].includes('-')) {
      const indent = styleIdMatch[1];
      const kw = styleIdMatch[2];
      const sp = styleIdMatch[3];
      const badId = styleIdMatch[4];
      const rest = styleIdMatch[5];
      const hyphenOffset = badId.indexOf('-');
      const fixedId = badId.replace(/-/g, '_');
      return {
        code: 'STATE_HYPHEN_IN_ID',
        line: lineNumber,
        column: indent.length + kw.length + sp.length + hyphenOffset + 1,
        hint: `State diagram '${kw}' names cannot contain hyphens ('${badId}'). Replace '-' with '_' (e.g. '${fixedId}').`,
        suggestion: clampSuggestion(`${kw}${sp}${fixedId}${rest}`.trim()),
      };
    }
  }

  // Skip diagram header line (`stateDiagram-v2`), non-transition directives & `class` assignments
  if (
    /^\s*(?:statediagram(?:-v2)?(?=$|[\s;])|acctitle\s*:|accdescr\s*[:{]|direction\s+(?:tb|bt|rl|lr)\b|hide\s+empty\s+description\b|scale\s+|class\s+|classdef\s+|style\s+)/i.test(
      line
    )
  ) {
    return undefined;
  }

  const { prefixEnd, colonIdx, commentIdx } = scanStatePrefixBeforeColonOrComment(line);
  const prefix = line.slice(0, prefixEnd);

  // Root-level standalone `--` concurrency divider
  if (!lineCtx.inCompositeState && rawStateToken === 'INVALID' && prefix.trim() === '--') {
    const dashCol = prefix.indexOf('--') + 1;
    return {
      code: 'STATE_INVALID_ARROW',
      line: lineNumber,
      column: dashCol,
      hint: `Concurrency divider '--' is only valid inside a composite 'state Name { ... }' block.`,
    };
  }

  // Chained transitions (`A --> B --> C`)
  if (rawStateToken === '-->') {
    let arrowCount = 0;
    let secondArrowIdx = -1;
    let inDoubleQuote = false;
    for (let i = 0; i < prefix.length; i++) {
      const ch = prefix.charAt(i);
      if (ch === '"') {
        inDoubleQuote = !inDoubleQuote;
        continue;
      }
      if (!inDoubleQuote && ch === '-' && prefix.startsWith('-->', i)) {
        arrowCount++;
        if (arrowCount === 2) {
          secondArrowIdx = i;
          break;
        }
        i += 2;
      }
    }
    if (secondArrowIdx !== -1) {
      return {
        code: 'STATE_INVALID_ARROW',
        line: lineNumber,
        column: secondArrowIdx + 1,
        hint: `Mermaid state diagrams do not support chained transitions on a single line. Split chained transitions into separate 'A --> B' lines.`,
      };
    }
  }

  // Skip `state ...` declarations for arrow/hyphen checks (`state my-state {` is valid!)
  const lowerTrimmed = trimmed.toLowerCase();
  const isStateDeclLine = lowerTrimmed.startsWith('state ') || lowerTrimmed.startsWith('state\t');
  const isNoteLine = lowerTrimmed.startsWith('note ') || lowerTrimmed.startsWith('note\t');

  if (!isStateDeclLine && !isNoteLine) {
    const arrowHit = findInvalidStateArrowInPrefix(prefix, lineCtx.inCompositeState);
    if (arrowHit) {
      const lhs = prefix.slice(0, arrowHit.start).trim();
      const rhs = prefix.slice(arrowHit.end).trim();
      if (lhs.length > 0 && rhs.length > 0) {
        const labelSuffix =
          colonIdx !== -1
            ? line.slice(colonIdx, commentIdx === -1 ? line.length : commentIdx).trimEnd()
            : '';
        let suggestion: string | undefined;
        if (arrowHit.reversed) {
          if (STATE_CLEAN_OPERAND_RE.test(lhs) && STATE_CLEAN_OPERAND_RE.test(rhs)) {
            const spacedLabel = labelSuffix.length > 0 ? ` ${labelSuffix.trimStart()}` : '';
            suggestion = clampSuggestion(`${rhs} --> ${lhs}${spacedLabel}`);
          }
        } else {
          const cleanLhs = sanitizeStateOperandHyphens(lhs);
          const cleanRhs = sanitizeStateOperandHyphens(rhs);
          if (STATE_CLEAN_OPERAND_RE.test(cleanLhs) && STATE_CLEAN_OPERAND_RE.test(cleanRhs)) {
            const spacedLabel = labelSuffix.length > 0 ? ` ${labelSuffix.trimStart()}` : '';
            suggestion = clampSuggestion(`${cleanLhs} --> ${cleanRhs}${spacedLabel}`);
          }
        }

        return {
          code: 'STATE_INVALID_ARROW',
          line: lineNumber,
          column: arrowHit.start + 1,
          hint: arrowHit.reversed
            ? `Mermaid state diagrams do not support reverse '${arrowHit.token}' arrows. Reverse the states and use '-->'.`
            : `State diagrams use '-->' for transitions instead of '${arrowHit.token}'.`,
          suggestion,
        };
      }
    }
  }

  // Inline `note (left|right) of my-state : text` hyphenated target (exempts multi-line notes!)
  if (isNoteLine) {
    const noteHyphen = STATE_NOTE_INLINE_HYPHEN_RE.exec(line);
    if (noteHyphen?.[2].includes('-')) {
      const beforeTarget = noteHyphen[1];
      const badTarget = noteHyphen[2];
      const afterTarget = noteHyphen[3];
      const fixedTarget = badTarget.replace(/-/g, '_');
      return {
        code: 'STATE_HYPHEN_IN_ID',
        line: lineNumber,
        column: beforeTarget.length + badTarget.indexOf('-') + 1,
        hint: `State IDs in inline notes cannot contain hyphens ('${badTarget}'). Use underscores instead (e.g. '${fixedTarget}').`,
        suggestion: clampSuggestion(`${beforeTarget.trimStart()}${fixedTarget}${afterTarget}`),
      };
    }
    return undefined;
  }

  if (isStateDeclLine) {
    return undefined;
  }

  // Hyphenated state IDs in transitions, descriptions, or standalone state lines
  let firstHyphenIdx = -1;
  let firstBadToken = '';
  let inDoubleQuote = false;
  let fixedPrefix = '';
  let copiedFrom = 0;

  let i = 0;
  while (i < prefix.length) {
    const ch = prefix.charAt(i);
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      i++;
      continue;
    }
    if (inDoubleQuote) {
      i++;
      continue;
    }
    if (isStateHorizontalSpace(ch) || ch === '{' || ch === '}' || ch === ';') {
      i++;
      continue;
    }
    // Skip valid arrows and `[*]`
    if (prefix.startsWith('<-->', i)) {
      i += 4;
      continue;
    }
    if (prefix.startsWith('-->>', i)) {
      i += 4;
      continue;
    }
    if (
      prefix.startsWith('-->', i) ||
      prefix.startsWith('==>', i) ||
      prefix.startsWith('..>', i) ||
      prefix.startsWith('[*]', i)
    ) {
      i += 3;
      continue;
    }
    if (prefix.startsWith('--', i)) {
      i += 2;
      continue;
    }

    // Consume non-space token stopping before valid arrows (`-->`, `==>`, `..>`, `<-->`)
    const tokStart = i;
    while (i < prefix.length) {
      const c = prefix.charAt(i);
      if (isStateHorizontalSpace(c) || c === '"' || c === '{' || c === '}' || c === ';') {
        break;
      }
      if (
        prefix.startsWith('-->', i) ||
        prefix.startsWith('==>', i) ||
        prefix.startsWith('..>', i) ||
        prefix.startsWith('<-->', i)
      ) {
        break;
      }
      i++;
    }
    const token = prefix.slice(tokStart, i);
    const styleIdx = token.indexOf(':::');
    const idPart = styleIdx === -1 ? token : token.slice(0, styleIdx);
    const dashOffset = idPart.indexOf('-');
    if (dashOffset > 0 && dashOffset < idPart.length - 1) {
      if (firstHyphenIdx === -1) {
        firstHyphenIdx = tokStart + dashOffset;
        firstBadToken = idPart;
      }
      const fixedTok = `${idPart.replace(/-/g, '_')}${styleIdx === -1 ? '' : token.slice(styleIdx)}`;
      fixedPrefix += prefix.slice(copiedFrom, tokStart) + fixedTok;
      copiedFrom = i;
    }
  }

  if (firstHyphenIdx !== -1) {
    fixedPrefix += prefix.slice(copiedFrom);
    const tail = line.slice(prefixEnd, commentIdx === -1 ? line.length : commentIdx).trimEnd();
    const fixedLine = `${fixedPrefix}${tail}`.trim();
    const fixedSample = firstBadToken.replace(/-/g, '_');
    return {
      code: 'STATE_HYPHEN_IN_ID',
      line: lineNumber,
      column: firstHyphenIdx + 1,
      hint: `State IDs cannot contain hyphens ('${firstBadToken}') because '-' starts a transition arrow. Replace '-' with '_' (e.g. '${fixedSample}') or declare an alias with 'state "${firstBadToken}" as ${fixedSample}'.`,
      suggestion: clampSuggestion(fixedLine),
    };
  }

  return undefined;
};

const STATE_HEADER_DIRECTION_RE = /^(statediagram(?:-v2)?)(\s+)(direction\s+(?:tb|bt|rl|lr))\b/i;
const STATE_HEADER_BAD_VERSION_RE = /^(statediagram)(-v\d+)(?=[\s;]|%%|$)/i;
const STATE_HEADER_GLUED_DIR_RE = /^(statediagram(?:-v2)?)(td|tb|bt|rl|lr)(?=[\s;]|%%|$)/i;
const STATE_HEADER_SEMI_RE = /^(statediagram(?:-v2)?)(;)/i;
const STATE_HEADER_GLUED_COMMENT_RE = /^(statediagram(?:-v2)?)(%%.+)$/i;

const STATE_NOTE_EMPTY_INLINE_RE =
  /^(\s*note\s+(left\s+of|right\s+of)\s+)(\[\*]|[^\s:-]+)(\s*)(:{1,2}|:;)\s*$/i;
const STATE_NOTE_FULLWIDTH_COLON_RE = /^\s*note\s+(?:left|right)\s+of\s+(?:\[\*]|[^\s:-]+)\s*：/i;
const STATE_NOTE_BAD_SIDE_RE =
  /^(\s*note\s+)(over|top\s+of|bottom\s+of|for|(?:left|right)\s{2,}of)(\s+)(.*)$/i;
const STATE_NOTE_GLUED_TARGET_RE = /^(\s*note\s+(left|right)\s+of)([^\s:]+)(\s*:\s*.*)?$/i;
const STATE_NOTE_MISSING_TARGET_RE = /^(\s*note\s+(?:left|right)\s+of\s*)(:.*)$/i;
const STATE_NOTE_SINGLE_QUOTE_FLOAT_RE = /^(\s*note\s+)'([^\n']+)'(\s+as\s+)(\S+)\s*$/i;
const STATE_NOTE_MISSING_AS_FLOAT_RE = /^(\s*note\s+)"([^\n"]+)"\s*$/i;
const STATE_NOTE_EXTRA_COLON_INLINE_RE =
  /^(\s*note\s+(?:left|right)\s+of\s+(?:\[\*]|[^\s:-]+)\s*:)([^\n:;]+)(:.*)$/i;
const STATE_BAD_END_NOTE_RE = /^\s*(?:end\s{2,}note|endnote|end)\s*$/i;

const STATE_ALIAS_EMPTY_QUOTE_RE = /^(\s*state\s+)""(\s+as\s+)([^\s"{}]+)(\s*{)?\s*$/i;
const STATE_ALIAS_REVERSED_RE = /^(\s*state\s+)([^\s"{}]+)(\s+as\s+)"([^\n"]+)"(\s*{)?\s*$/i;
const STATE_ALIAS_SINGLE_OR_CURLY_RE =
  /^(\s*state\s+)(['‘])([^\n'’]+)['’](\s+as\s+)([^\s"{}]+)(\s*{)?\s*$/i;
const STATE_ALIAS_MISSING_AS_KW_RE = /^(\s*state\s+)"([^\n"]+)"(\s+)([^\s"{}]+)(\s*{)?\s*$/i;
const STATE_ALIAS_MISSING_ID_RE = /^(\s*state\s+)"([^\n"]+)"(\s*{)?\s*$/i;

const STATE_RESERVED_RHS_TOKENS = new Set([
  'default',
  'click',
  'href',
  'note',
  'class',
  'style',
  'classdef',
  'scale',
]);
const STATE_INITIAL_ONLY_RESERVED_IDS = new Set(['default', 'click', 'href', 'scale']);
const STATE_RESERVED_LHS_RE =
  /^(\s*)(default|href|click|note|class|style|classdef|scale)(\s*-->.*)$/i;
const STATE_RESERVED_RHS_RE =
  /^(\s*(?:\[\*]|[^\s":{}-]+)\s*-->\s*)(default|click|href|note|class|style|classdef|scale|state)(\s*(?::.*)?)$/i;
const STATE_DEFAULT_CLASSDEF_RE = /^(\s*classdef\s+)(default)(\s+.*)$/i;

const findStateHeaderSyntax = (
  rawLines: readonly string[],
  bodyStartIdx: number,
  mappedLine: number,
  rawStateToken: unknown
): DiagnosticMistakeMatch | undefined => {
  if (mappedLine !== bodyStartIdx + 1) {
    return undefined;
  }
  const tokenAllowed =
    rawStateToken === 'ID' ||
    rawStateToken === undefined ||
    (typeof rawStateToken === 'string' && rawStateToken.startsWith('direction_'));
  if (!tokenAllowed) {
    return undefined;
  }

  const line = rawLines[bodyStartIdx] ?? '';
  const directiveState = { inDirective: false };
  const startPos = skipStateSpacesAndDirectives(line, 0, directiveState);
  if (directiveState.inDirective || startPos >= line.length) {
    return undefined;
  }
  const rest = line.slice(startPos);

  const dirMatch = STATE_HEADER_DIRECTION_RE.exec(rest);
  if (dirMatch) {
    const dirPart = dirMatch[3].trim();
    const parts = dirPart.split(/\s+/);
    const dirCode = (parts[1] ?? 'LR').toUpperCase();
    return {
      code: 'STATE_HEADER_SYNTAX',
      line: bodyStartIdx + 1,
      column: startPos + dirMatch[1].length + dirMatch[2].length + 1,
      hint: `Put '${dirPart}' on its own line after '${dirMatch[1]}' (do not place 'direction' on the header line).`,
      suggestion: `direction ${dirCode}`,
    };
  }

  const badVerMatch = STATE_HEADER_BAD_VERSION_RE.exec(rest);
  if (badVerMatch && badVerMatch[2].toLowerCase() !== '-v2') {
    return {
      code: 'STATE_HEADER_SYNTAX',
      line: bodyStartIdx + 1,
      column: startPos + badVerMatch[1].length + 1,
      hint: `Mermaid state diagrams only support 'stateDiagram' or 'stateDiagram-v2' (not '${badVerMatch[1]}${badVerMatch[2]}').`,
      suggestion: 'stateDiagram-v2',
    };
  }

  const gluedDirMatch = STATE_HEADER_GLUED_DIR_RE.exec(rest);
  if (gluedDirMatch) {
    return {
      code: 'STATE_HEADER_SYNTAX',
      line: bodyStartIdx + 1,
      column: startPos + gluedDirMatch[1].length + 1,
      hint: `Do not attach '${gluedDirMatch[2]}' directly to '${gluedDirMatch[1]}'. Use 'stateDiagram-v2' on line 1 and 'direction ${gluedDirMatch[2].toUpperCase() === 'TD' ? 'TB' : gluedDirMatch[2].toUpperCase()}' on the next line.`,
      suggestion: 'stateDiagram-v2',
    };
  }

  const semiMatch = STATE_HEADER_SEMI_RE.exec(rest);
  if (semiMatch) {
    return {
      code: 'STATE_HEADER_SYNTAX',
      line: bodyStartIdx + 1,
      column: startPos + semiMatch[1].length + 1,
      hint: `Remove the trailing ';' after '${semiMatch[1]}'.`,
      suggestion: semiMatch[1],
    };
  }

  const gluedCommentMatch = STATE_HEADER_GLUED_COMMENT_RE.exec(rest);
  if (gluedCommentMatch) {
    return {
      code: 'STATE_HEADER_SYNTAX',
      line: bodyStartIdx + 1,
      column: startPos + gluedCommentMatch[1].length + 1,
      hint: `Add a space between '${gluedCommentMatch[1]}' and '${gluedCommentMatch[2].slice(0, 2)}' comment.`,
      suggestion: clampSuggestion(`${gluedCommentMatch[1]} ${gluedCommentMatch[2]}`),
    };
  }

  return undefined;
};

const findStateNoteMistake = (
  rawLines: readonly string[],
  candidateIndices: readonly number[],
  structure: StateDiagramStructure,
  isStateEofError: boolean,
  isLexicalError: boolean,
  rawStateToken: unknown
): DiagnosticMistakeMatch | undefined => {
  // Check empty inline note on an unclosed note opener BEFORE generic unclosed note
  const innermost = structure.unclosedBlocks.at(-1);
  if (innermost?.kind === 'note') {
    const emptyInline = STATE_NOTE_EMPTY_INLINE_RE.exec(innermost.rawLine);
    if (emptyInline) {
      const side = emptyInline[2].replace(/\s+/g, ' ').toLowerCase();
      const target = emptyInline[3];
      const colonCol = emptyInline[1].length + emptyInline[3].length + emptyInline[4].length + 1;
      return {
        code: 'STATE_NOTE_SYNTAX',
        line: innermost.line,
        column: colonCol,
        hint: `Inline notes require non-empty text after ':' (use 'note ${side} ${target} : <text>' or omit ':' for a multi-line note ending with 'end note').`,
        suggestion: clampSuggestion(`note ${side} ${target} : Note text`),
      };
    }

    // Yield hyphenated inline note (`note right of my-state : text`) to Priority 3.4 STATE_HYPHEN_IN_ID
    const hyphenInline = STATE_NOTE_INLINE_HYPHEN_RE.exec(innermost.rawLine);
    if (isLexicalError && hyphenInline?.[2].includes('-')) {
      return undefined;
    }

    // Yield full-width `：` on note opener to Step 8 FULLWIDTH_PUNCTUATION even when EOF is far away
    if (STATE_NOTE_FULLWIDTH_COLON_RE.test(innermost.rawLine)) {
      return undefined;
    }

    if (isStateEofError || isLexicalError || rawStateToken === undefined) {
      let sawBadEnd = false;
      let sawSameLineEnd = false;
      let sawNextLineColon = false;
      if (/\bend\s+note\b/i.test(innermost.rawLine)) {
        sawSameLineEnd = true;
      }
      for (let i = innermost.line; i < rawLines.length; i++) {
        const bodyLine = rawLines[i];
        if (STATE_BAD_END_NOTE_RE.test(bodyLine)) {
          sawBadEnd = true;
          break;
        }
        if (i === innermost.line && /^\s*:/.test(bodyLine)) {
          sawNextLineColon = true;
        }
      }
      const targetLabel = innermost.name ? ` for '${innermost.name}'` : '';
      let hint: string;
      if (sawSameLineEnd) {
        hint = `Multi-line note${targetLabel} opened on line ${innermost.line} must put 'end note' on a new line (or use inline 'note right of <State> : <text>').`;
      } else if (sawBadEnd) {
        hint = `Unclosed note${targetLabel} opened on line ${innermost.line}. Close multi-line notes with exact 'end note' (single space, not 'end' or 'endnote').`;
      } else if (sawNextLineColon) {
        hint = `Note${targetLabel} opened on line ${innermost.line} has a leading ':' on the next line, which breaks multi-line note parsing. Put ': text' on the same line or remove ':' before 'end note'.`;
      } else {
        hint = `Unclosed multi-line note${targetLabel} opened on line ${innermost.line}. Add 'end note' on its own line to close it.`;
      }
      return {
        code: 'STATE_UNCLOSED_NOTE',
        line: innermost.line,
        column: innermost.col,
        hint,
        suggestion: 'end note',
      };
    }
  }

  for (const idx of candidateIndices) {
    const lineCtx = structure.lineContexts[idx];
    if (lineCtx?.inNoteBlock || lineCtx?.inAccDescr) {
      continue;
    }
    const line = rawLines[idx] ?? '';
    const lineNumber = idx + 1;
    const trimmed = line.trimStart();
    if (
      !matchAsciiCaseInsensitiveAt(trimmed, 0, 'note') ||
      !isStateHorizontalSpace(trimmed.charAt(4))
    ) {
      continue;
    }

    // Empty inline note `note right of S :` / `::` / `:;`
    const emptyInline = STATE_NOTE_EMPTY_INLINE_RE.exec(line);
    if (emptyInline) {
      const side = emptyInline[2].replace(/\s+/g, ' ').toLowerCase();
      const target = emptyInline[3];
      const colonCol = emptyInline[1].length + emptyInline[3].length + emptyInline[4].length + 1;
      return {
        code: 'STATE_NOTE_SYNTAX',
        line: lineNumber,
        column: colonCol,
        hint: `Inline notes require non-empty text after ':' (use 'note ${side} ${target} : <text>').`,
        suggestion: clampSuggestion(`note ${side} ${target} : Note text`),
      };
    }

    // Extra colon inside single-line inline note (`note right of S : k: v`)
    const extraColon = STATE_NOTE_EXTRA_COLON_INLINE_RE.exec(line);
    if (extraColon && (rawStateToken === 'DESCR' || rawStateToken === undefined)) {
      return {
        code: 'STATE_NOTE_SYNTAX',
        line: lineNumber,
        column: extraColon[1].length + extraColon[2].length + 1,
        hint: `Single-line state notes cannot contain an extra ':' in the note text. Use a multi-line 'note right of <State> ... end note' block instead.`,
      };
    }

    // Floating note missing `as <id>` or using single quotes
    const singleQuoteFloat = STATE_NOTE_SINGLE_QUOTE_FLOAT_RE.exec(line);
    if (singleQuoteFloat) {
      const floatText = singleQuoteFloat[2];
      const floatId = singleQuoteFloat[4];
      return {
        code: 'STATE_NOTE_SYNTAX',
        line: lineNumber,
        column: singleQuoteFloat[1].length + 1,
        hint: `Floating state notes require double quotes around the text (use 'note "${floatText}" as ${floatId}').`,
        suggestion: floatText.includes('"')
          ? undefined
          : clampSuggestion(`note "${floatText}" as ${floatId}`),
      };
    }

    const missingAsFloat = STATE_NOTE_MISSING_AS_FLOAT_RE.exec(line);
    if (missingAsFloat) {
      return {
        code: 'STATE_NOTE_SYNTAX',
        line: lineNumber,
        column: missingAsFloat[1].length + missingAsFloat[2].length + 3,
        hint: `Floating state notes require 'as <id>' after the quoted text (use 'note "${missingAsFloat[2]}" as N1').`,
        suggestion: clampSuggestion(`note "${missingAsFloat[2]}" as N1`),
      };
    }

    // Wrong placement (`note over`, `note top of`, `note bottom of`, `note for`, double-space `right  of`)
    const badSide = STATE_NOTE_BAD_SIDE_RE.exec(line);
    if (badSide) {
      const badKeyword = badSide[2];
      const remainder = badSide[4].trim();
      let suggestion: string | undefined;
      if (badKeyword.toLowerCase() === 'for') {
        const forMatch = /^(\[\*]|[^\s",:-]+)\s+"([^\n"]+)"$/.exec(remainder);
        const noteBody = forMatch?.[2].trim() ?? '';
        if (
          forMatch &&
          noteBody.length > 0 &&
          !forMatch[2].includes(':') &&
          !forMatch[2].includes(';')
        ) {
          suggestion = clampSuggestion(`note right of ${forMatch[1]} : ${noteBody}`);
        }
      } else {
        const targetColon = /^(\[\*]|[^\s",:-]+)\s*:\s*([^\n:;]+)$/.exec(remainder);
        const noteBody = targetColon?.[2].trim() ?? '';
        if (targetColon && noteBody.length > 0) {
          const normalizedSide = badKeyword.toLowerCase().startsWith('left')
            ? 'left of'
            : 'right of';
          suggestion = clampSuggestion(`note ${normalizedSide} ${targetColon[1]} : ${noteBody}`);
        }
      }
      return {
        code: 'STATE_NOTE_SYNTAX',
        line: lineNumber,
        column: badSide[1].length + 1,
        hint: `State diagram notes only support 'note left of <State>' or 'note right of <State>' (single space), not 'note ${badKeyword}'.`,
        suggestion,
      };
    }

    // Missing space after `left of` / `right of` (`note right ofS : hi`)
    const gluedTarget = STATE_NOTE_GLUED_TARGET_RE.exec(line);
    if (gluedTarget) {
      const side = `${gluedTarget[2].toLowerCase()} of`;
      const target = gluedTarget[3];
      const tail = gluedTarget[4] ?? '';
      return {
        code: 'STATE_NOTE_SYNTAX',
        line: lineNumber,
        column: gluedTarget[1].length + 1,
        hint: `Add a space between 'note ${side}' and state '${target}'.`,
        suggestion: target.includes('-')
          ? undefined
          : clampSuggestion(`note ${side} ${target}${tail}`),
      };
    }

    // Missing target (`note right of : text`)
    const missingTarget = STATE_NOTE_MISSING_TARGET_RE.exec(line);
    if (missingTarget) {
      return {
        code: 'STATE_NOTE_SYNTAX',
        line: lineNumber,
        column: missingTarget[1].length + 1,
        hint: `Specify a target state ID between 'note right of' and ':' (e.g. 'note right of StateA : text').`,
      };
    }
  }

  return undefined;
};

const findStateAliasMistake = (
  line: string,
  lineNumber: number,
  lineCtx: StateDiagramLineContext,
  rawStateToken: unknown,
  unclosedStateQuoteLine: number | undefined
): DiagnosticMistakeMatch | undefined => {
  if (lineCtx.inNoteBlock || lineCtx.inAccDescr) {
    return undefined;
  }

  // Top-level quoted transition `"A" --> "B"` (`token === 'STRING'`)
  if (rawStateToken === 'STRING' && !lineCtx.inCompositeState && line.includes('-->')) {
    const firstQuote = line.indexOf('"');
    if (firstQuote !== -1) {
      return {
        code: 'STATE_ALIAS_SYNTAX',
        line: lineNumber,
        column: firstQuote + 1,
        hint: `State transitions cannot use quoted strings directly. Declare aliases first with 'state "Label" as id' and connect unquoted IDs with '-->'.`,
      };
    }
  }

  const trimmed = line.trimStart();
  if (
    !matchAsciiCaseInsensitiveAt(trimmed, 0, 'state') ||
    !isStateHorizontalSpace(trimmed.charAt(5))
  ) {
    return undefined;
  }
  if (findLastStateStereotypeStart(line) !== -1) {
    return undefined;
  }

  const { commentIdx } = scanStatePrefixBeforeColonOrComment(line);
  const effective = commentIdx === -1 ? line : line.slice(0, commentIdx);

  // Unclosed double quote (`state "Long Name as s1`) — confirmed via full-file scanner to avoid FP on multi-line quotes
  if (unclosedStateQuoteLine === lineNumber) {
    const firstQuoteIdx = effective.indexOf('"');
    if (firstQuoteIdx !== -1) {
      return {
        code: 'STATE_ALIAS_SYNTAX',
        line: lineNumber,
        column: firstQuoteIdx + 1,
        hint: `Unclosed '"' in state alias declaration. Close the quoted label before 'as <id>' (e.g. 'state "Long Name" as s1').`,
      };
    }
  }

  // Empty quoted label (`state "" as s1`)
  const emptyQuote = STATE_ALIAS_EMPTY_QUOTE_RE.exec(effective);
  if (emptyQuote) {
    const id = emptyQuote[3];
    const brace = emptyQuote[4] ? ' {' : '';
    return {
      code: 'STATE_ALIAS_SYNTAX',
      line: lineNumber,
      column: emptyQuote[1].length + 1,
      hint: `State alias description cannot be empty ('""'). Provide a non-empty label inside double quotes.`,
      suggestion: clampSuggestion(`state "${id}" as ${id}${brace}`),
    };
  }

  // Reversed alias (`state s1 as "Long"` or CJK `state 状态1 as "长名称" {`)
  const reversed = STATE_ALIAS_REVERSED_RE.exec(effective);
  if (reversed) {
    const id = reversed[2];
    const label = reversed[4];
    const brace = reversed[5] ? ' {' : '';
    return {
      code: 'STATE_ALIAS_SYNTAX',
      line: lineNumber,
      column: reversed[1].length + reversed[2].length + 2,
      hint: `Put the quoted description before 'as' in state alias declarations (use 'state "${label}" as ${id}${brace}').`,
      suggestion: clampSuggestion(`state "${label}" as ${id}${brace}`),
    };
  }

  // Single or curly quotes (`state 'Long Name' as s1`)
  const singleQuote = STATE_ALIAS_SINGLE_OR_CURLY_RE.exec(effective);
  if (singleQuote) {
    const label = singleQuote[3];
    const id = singleQuote[5];
    const brace = singleQuote[6] ? ' {' : '';
    return {
      code: 'STATE_ALIAS_SYNTAX',
      line: lineNumber,
      column: singleQuote[1].length + 1,
      hint: `State alias descriptions must use double quotes ("...") instead of '${singleQuote[2]}'.`,
      suggestion: label.includes('"')
        ? undefined
        : clampSuggestion(`state "${label}" as ${id}${brace}`),
    };
  }

  // Missing `as` keyword (`state "Long Name" s1 [{]`) or dangling `state "Long Name" as [{]`
  const missingAsKw = STATE_ALIAS_MISSING_AS_KW_RE.exec(effective);
  if (missingAsKw) {
    const label = missingAsKw[2];
    const id = missingAsKw[4];
    const brace = missingAsKw[5] ? ' {' : '';
    if (id.toLowerCase() === 'as') {
      const aliasId = deriveStateAliasId(label);
      return {
        code: 'STATE_ALIAS_SYNTAX',
        line: lineNumber,
        column: missingAsKw[1].length + missingAsKw[2].length + 2 + missingAsKw[3].length + 1,
        hint: `Missing state ID after 'as' (use 'state "${label}" as ${aliasId}${brace}').`,
        suggestion: clampSuggestion(`state "${label}" as ${aliasId}${brace}`),
      };
    }
    const safeSuggestion =
      STATE_RESERVED_IDS.has(id.toLowerCase()) || id.includes('-')
        ? undefined
        : clampSuggestion(`state "${label}" as ${id}${brace}`);
    return {
      code: 'STATE_ALIAS_SYNTAX',
      line: lineNumber,
      column: missingAsKw[1].length + missingAsKw[2].length + 2 + missingAsKw[3].length + 1,
      hint: `Missing 'as' keyword between quoted description and state ID '${id}' (use 'state "${label}" as ${id}${brace}').`,
      suggestion: safeSuggestion,
    };
  }

  // Missing `as <id>` (`state "Long Name"` or `state "Long Name" {`)
  const missingId = STATE_ALIAS_MISSING_ID_RE.exec(effective);
  if (missingId) {
    const label = missingId[2];
    const aliasId = deriveStateAliasId(label);
    const brace = missingId[3] ? ' {' : '';
    return {
      code: 'STATE_ALIAS_SYNTAX',
      line: lineNumber,
      column: missingId[1].length + missingId[2].length + 2,
      hint: `Quoted state declarations require 'as <id>' (use 'state "${label}" as ${aliasId}${brace}').`,
      suggestion: clampSuggestion(`state "${label}" as ${aliasId}${brace}`),
    };
  }

  return undefined;
};

const findStateReservedKeywordMistake = (
  line: string,
  lineNumber: number,
  lineCtx: StateDiagramLineContext,
  rawStateToken: unknown,
  isLexicalError: boolean
): DiagnosticMistakeMatch | undefined => {
  if (lineCtx.inNoteBlock || lineCtx.inAccDescr) {
    return undefined;
  }

  if (rawStateToken === 'DEFAULT_CLASSDEF_ID') {
    const cdMatch = STATE_DEFAULT_CLASSDEF_RE.exec(line);
    if (cdMatch) {
      return {
        code: 'STATE_RESERVED_KEYWORD',
        line: lineNumber,
        column: cdMatch[1].length + 1,
        hint: `'default' is a reserved class name in 'classDef'. Rename the class (e.g. 'defaultStyle').`,
        suggestion: clampSuggestion(`${cdMatch[1].trimStart()}defaultStyle${cdMatch[3]}`),
      };
    }
  }

  const { commentIdx } = scanStatePrefixBeforeColonOrComment(line);
  const effective = (commentIdx === -1 ? line : line.slice(0, commentIdx)).trimEnd();

  // RHS reserved keyword (`[*] --> default|click|href|note|class|style|classDef|scale|state`)
  const lowerToken = typeof rawStateToken === 'string' ? rawStateToken.toLowerCase() : '';
  const isRhsReservedToken =
    STATE_RESERVED_RHS_TOKENS.has(lowerToken) ||
    rawStateToken === 1 ||
    rawStateToken === 'COMPOSIT_STATE';
  if (isRhsReservedToken) {
    const rhsMatch = STATE_RESERVED_RHS_RE.exec(effective);
    if (rhsMatch) {
      const kw = rhsMatch[2];
      const kwLower = kw.toLowerCase();
      if (lineCtx.inCompositeState && STATE_INITIAL_ONLY_RESERVED_IDS.has(kwLower)) {
        return undefined;
      }
      const matchesToken =
        kwLower === 'state'
          ? rawStateToken === 1 || rawStateToken === 'COMPOSIT_STATE'
          : lowerToken === kwLower;
      if (matchesToken) {
        const safeName = `${kw}State`;
        return {
          code: 'STATE_RESERVED_KEYWORD',
          line: lineNumber,
          column: rhsMatch[1].length + 1,
          hint: `'${kw}' is a reserved keyword in Mermaid state diagrams and cannot be used as a state ID. Rename it (e.g. '${safeName}') or use 'state "${kw}" as ${safeName}'.`,
          suggestion: clampSuggestion(`${rhsMatch[1].trimStart()}${safeName}${rhsMatch[3]}`),
        };
      }
    }
  }

  // LHS reserved keyword (`default|href|click|note|class|style|classDef|scale --> A`; exempts valid `state --> A` & INITIAL-only keywords inside `<struct>`!)
  if (
    lowerToken === 'default' ||
    lowerToken === 'href' ||
    rawStateToken === '-->' ||
    isLexicalError
  ) {
    const lhsMatch = STATE_RESERVED_LHS_RE.exec(effective);
    if (lhsMatch) {
      const kw = lhsMatch[2];
      if (lineCtx.inCompositeState && STATE_INITIAL_ONLY_RESERVED_IDS.has(kw.toLowerCase())) {
        return undefined;
      }
      const safeName = `${kw}State`;
      return {
        code: 'STATE_RESERVED_KEYWORD',
        line: lineNumber,
        column: lhsMatch[1].length + 1,
        hint: `'${kw}' is a reserved keyword in Mermaid state diagrams and cannot be used as a state ID. Rename it (e.g. '${safeName}') or use 'state "${kw}" as ${safeName}'.`,
        suggestion: clampSuggestion(`${safeName}${lhsMatch[3]}`),
      };
    }
  }

  return undefined;
};

const detectStateSyntaxMistakes = (
  message: string,
  rawLines: readonly string[],
  mappedLine: number,
  bodyStartIdx: number,
  isStateEofError: boolean,
  hasExplicitPosition: boolean,
  rawStateToken: unknown,
  structure: StateDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const isLexicalError = /lexical error/i.test(message);

  // Priority 1: Header syntax (`stateDiagram-v2 direction LR`, `stateDiagram-v2LR`, `stateDiagram-v3`, `;`, `%%`)
  const headerMistake = findStateHeaderSyntax(rawLines, bodyStartIdx, mappedLine, rawStateToken);
  if (headerMistake) {
    return headerMistake;
  }

  // Priority 2: EOF unclosed composite state (`got '1'`, token === 1) or unclosed `state "..."` quote
  if (isStateEofError) {
    if (structure.unclosedStateQuoteLine !== undefined) {
      const qLine = rawLines[structure.unclosedStateQuoteLine - 1] ?? '';
      const qCol = qLine.indexOf('"') + 1;
      if (qCol > 0) {
        return {
          code: 'STATE_ALIAS_SYNTAX',
          line: structure.unclosedStateQuoteLine,
          column: qCol,
          hint: `Unclosed '"' in state alias declaration. Close the quoted label before 'as <id>' (e.g. 'state "Long Name" as s1').`,
        };
      }
    }
    const unclosed = buildStateUnclosedCompositeDiagnostic(structure, rawLines);
    if (unclosed) {
      return unclosed;
    }
  }

  const targetIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  const candidateIndices = targetIdx > bodyStartIdx + 1 ? [targetIdx, targetIdx - 1] : [targetIdx];

  // Priority 3.1: Note syntax & unclosed multi-line notes
  const noteMistake = findStateNoteMistake(
    rawLines,
    candidateIndices,
    structure,
    isStateEofError,
    isLexicalError,
    rawStateToken
  );
  if (noteMistake) {
    return noteMistake;
  }

  for (const idx of candidateIndices) {
    const lineCtx = structure.lineContexts[idx] ?? {
      inCompositeState: false,
      compositeDepth: 0,
      inNoteBlock: false,
      inAccDescr: false,
    };
    const line = rawLines[idx] ?? '';
    const lineNumber = idx + 1;

    // Priority 3.2: State alias syntax (`state "Long"`, reversed `state s1 as "Long"`, single quotes, `"A" --> "B"`)
    const aliasMistake = findStateAliasMistake(
      line,
      lineNumber,
      lineCtx,
      rawStateToken,
      structure.unclosedStateQuoteLine
    );
    if (aliasMistake) {
      return aliasMistake;
    }

    // Priority 3.3: Missing `state` keyword before `{` or detached `{`
    const missingKw = findStateMissingKeyword(
      rawLines,
      idx,
      bodyStartIdx,
      lineCtx,
      rawStateToken,
      isLexicalError
    );
    if (missingKw) {
      return missingKw;
    }

    // Priority 3.4: Invalid arrows & hyphenated IDs
    const arrowOrHyphen = findStateArrowOrHyphenMistake(
      line,
      lineNumber,
      lineCtx,
      rawStateToken,
      isLexicalError
    );
    if (arrowOrHyphen) {
      return arrowOrHyphen;
    }

    // Priority 3.5: Reserved keywords used as state IDs or `classDef default`
    const reservedMistake = findStateReservedKeywordMistake(
      line,
      lineNumber,
      lineCtx,
      rawStateToken,
      isLexicalError
    );
    if (reservedMistake) {
      return reservedMistake;
    }
  }

  // Priority 4: Synthetic fallback (errors without Jison hash at EOF / no explicit position)
  if (rawStateToken === undefined && (isStateEofError || !hasExplicitPosition)) {
    return buildStateUnclosedCompositeDiagnostic(structure, rawLines);
  }

  return undefined;
};

const GANTT_EXACT_TASK_TAGS = new Set(['active', 'done', 'crit', 'milestone', 'vert']);
const GANTT_DATEFORMAT_LINE_RE = /^\s*dateformat[\t\r ]+([^\n#;]+)/i;
const GANTT_EXCLUDES_LINE_RE = /^\s*excludes[\t\r ]+([^\n#;]+)/i;
const GANTT_NON_TASK_KEYWORD_RE =
  /^\s*(?:gantt(?:\s|$)|inclusiveenddates(?:\s|$)|topaxis(?:\s|$)|(?:axisformat|tickinterval|includes|todaymarker|weekday|weekend|title|section|accdescription)[\t\r ]+|acctitle\s*:|accdescr\s*:)/i;
const GANTT_ACCDESCR_OPEN_RE = /^\s*accdescr\s*{/i;
const GANTT_CLICK_START_RE = /^\s*click[\t\r ]+\S+/i;

const scanGanttClickRemainder = (
  text: string,
  startPos: number,
  lineNumber: number
): { kind: 'href' | 'call' | 'args'; line: number } | undefined => {
  let pos = startPos;
  while (pos < text.length) {
    while (pos < text.length && (text.charAt(pos) === ' ' || text.charAt(pos) === '\t')) {
      pos++;
    }
    if (pos >= text.length) {
      break;
    }
    if (text.charAt(pos) === '%' && text.charAt(pos + 1) === '%') {
      break;
    }
    if (
      matchAsciiCaseInsensitiveAt(text, pos, 'href') &&
      (text.charAt(pos + 4) === ' ' || text.charAt(pos + 4) === '\t')
    ) {
      let q = pos + 4;
      while (q < text.length && (text.charAt(q) === ' ' || text.charAt(q) === '\t')) {
        q++;
      }
      if (text.charAt(q) === '"') {
        const closeQuote = text.indexOf('"', q + 1);
        if (closeQuote === -1) {
          return { kind: 'href', line: lineNumber };
        }
        pos = closeQuote + 1;
        continue;
      }
      pos = q;
      continue;
    }
    if (
      matchAsciiCaseInsensitiveAt(text, pos, 'call') &&
      (text.charAt(pos + 4) === ' ' || text.charAt(pos + 4) === '\t')
    ) {
      const openParen = text.indexOf('(', pos + 5);
      if (openParen === -1) {
        return { kind: 'call', line: lineNumber };
      }
      const closeParen = text.indexOf(')', openParen + 1);
      if (closeParen === -1) {
        return { kind: 'args', line: lineNumber };
      }
      pos = closeParen + 1;
      continue;
    }
    // Skip unrecognized token linearly to preserve strict O(N) progress
    while (pos < text.length && text.charAt(pos) !== ' ' && text.charAt(pos) !== '\t') {
      pos++;
    }
  }
  return undefined;
};

/**
 * Performs a single-pass O(N) structural scan of a Mermaid Gantt diagram (`gantt`) to track
 * diagram-wide `dateFormat`, `excludes` lines, task declarations & explicit IDs, `accDescr { ... }`
 * blocks, `%%{ ... }%%` directives, and unclosed `click` lexer states.
 */
export function scanGanttDiagramStructure(
  rawLines: readonly string[],
  startLineIndex = 0
): GanttDiagramStructure {
  const safeStart = Number.isFinite(startLineIndex)
    ? Math.max(0, Math.min(Math.floor(startLineIndex), rawLines.length))
    : 0;

  const lineContexts: GanttLineContext[] = [];
  for (let i = 0; i < safeStart; i++) {
    lineContexts.push({ inAccDescr: false, inDirective: false });
  }

  let inDirective = false;
  let inAccDescr = false;
  let accDescrOpenLine: number | undefined;
  let clickState: { kind: 'href' | 'call' | 'args'; line: number } | undefined;
  let lastDateFormat = '';
  const excludesLines: number[] = [];
  const tasks: GanttTaskEntry[] = [];
  const explicitTaskIds = new Map<string, number>();
  let lastTask: GanttTaskEntry | undefined;
  let autoTaskCnt = 0;

  for (let i = safeStart; i < rawLines.length; i++) {
    const line = rawLines[i];
    const lineNumber = i + 1;

    lineContexts.push({
      inAccDescr,
      inDirective,
      ...(lastTask ? { prevTask: lastTask } : {}),
    });

    let sliceStart = 0;

    if (inDirective) {
      const closeDir = line.indexOf('}%%');
      if (closeDir === -1) {
        continue;
      }
      inDirective = false;
      sliceStart = closeDir + 3;
    }

    if (inAccDescr) {
      const closeAcc = line.indexOf('}', sliceStart);
      if (closeAcc === -1) {
        continue;
      }
      inAccDescr = false;
      accDescrOpenLine = undefined;
      sliceStart = closeAcc + 1;
    }

    if (clickState) {
      if (clickState.kind === 'href') {
        const closeQuote = line.indexOf('"', sliceStart);
        if (closeQuote === -1) {
          continue;
        }
        const remainder = line.slice(closeQuote + 1);
        clickState = scanGanttClickRemainder(remainder, 0, clickState.line);
        continue;
      }
      if (clickState.kind === 'call') {
        const openParen = line.indexOf('(', sliceStart);
        if (openParen === -1) {
          continue;
        }
        const closeParen = line.indexOf(')', openParen + 1);
        if (closeParen === -1) {
          clickState = { kind: 'args', line: clickState.line };
          continue;
        }
        const remainder = line.slice(closeParen + 1);
        clickState = scanGanttClickRemainder(remainder, 0, clickState.line);
        continue;
      }
      // clickState.kind === 'args'
      const closeParen = line.indexOf(')', sliceStart);
      if (closeParen === -1) {
        continue;
      }
      const remainder = line.slice(closeParen + 1);
      clickState = scanGanttClickRemainder(remainder, 0, clickState.line);
      continue;
    }

    const segment = sliceStart === 0 ? line : line.slice(sliceStart);

    // Handle inline/multi-line `%%{...}%%` directives linearly
    let effective = segment;
    if (segment.includes('%%{')) {
      let cleaned = '';
      let scanPos = 0;
      while (scanPos < segment.length) {
        const openDir = segment.indexOf('%%{', scanPos);
        if (openDir === -1) {
          cleaned += segment.slice(scanPos);
          break;
        }
        cleaned += segment.slice(scanPos, openDir);
        const closeDir = segment.indexOf('}%%', openDir + 3);
        if (closeDir === -1) {
          inDirective = true;
          break;
        }
        scanPos = closeDir + 3;
      }
      effective = cleaned;
    }

    const trimmed = effective.trim();
    if (trimmed.length === 0 || trimmed.startsWith('%%')) {
      continue;
    }

    const accOpen = GANTT_ACCDESCR_OPEN_RE.exec(effective);
    if (accOpen) {
      const closeAcc = effective.indexOf('}', accOpen[0].length);
      if (closeAcc === -1) {
        inAccDescr = true;
        accDescrOpenLine = lineNumber;
      }
      continue;
    }

    const dfMatch = GANTT_DATEFORMAT_LINE_RE.exec(effective);
    if (dfMatch) {
      lastDateFormat = dfMatch[1].trim();
      continue;
    }

    if (GANTT_EXCLUDES_LINE_RE.test(effective)) {
      excludesLines.push(lineNumber);
      continue;
    }

    if (GANTT_NON_TASK_KEYWORD_RE.test(effective)) {
      continue;
    }

    const clickStart = GANTT_CLICK_START_RE.exec(effective);
    if (clickStart) {
      clickState = scanGanttClickRemainder(effective, clickStart[0].length, lineNumber);
      continue;
    }

    // Parse valid task metadata lines (`<non-empty taskTxt> : <metadata>`)
    const colonIdx = effective.indexOf(':');
    if (colonIdx <= 0) {
      continue;
    }
    const taskName = effective.slice(0, colonIdx).trim();
    if (taskName.length === 0) {
      continue;
    }
    let rawColonIdx = colonIdx;
    if (sliceStart !== 0 || segment.includes('%%{')) {
      rawColonIdx = -1;
      for (let k = sliceStart; k < line.length; k++) {
        if (line.charAt(k) === '%' && line.charAt(k + 1) === '%' && line.charAt(k + 2) === '{') {
          const closeDir = line.indexOf('}%%', k + 3);
          if (closeDir === -1) {
            break;
          }
          k = closeDir + 2;
          continue;
        }
        if (line.charAt(k) === ':') {
          rawColonIdx = k;
          break;
        }
      }
    }
    let metaEnd = effective.length;
    for (let k = colonIdx + 1; k < effective.length; k++) {
      const ch = effective.charAt(k);
      if (ch === '#' || ch === ';') {
        metaEnd = k;
        break;
      }
    }
    const rawMeta = effective.slice(colonIdx + 1, metaEnd);
    if (rawMeta.trim().length === 0) {
      continue;
    }

    const parts = rawMeta.split(',');
    let fieldStart = 0;
    while (fieldStart < parts.length && GANTT_EXACT_TASK_TAGS.has(parts[fieldStart].trim())) {
      fieldStart++;
    }
    const fields: string[] = [];
    for (let k = fieldStart; k < parts.length; k++) {
      fields.push(parts[k].trim());
    }
    if (fields.length === 0 || fields.length > 3 || (fields.length === 1 && fields[0] === '')) {
      continue;
    }

    const hasExplicitId = fields.length === 3 && fields[0].length > 0;
    const id = hasExplicitId ? fields[0] : `task${++autoTaskCnt}`;
    const entry: GanttTaskEntry = {
      line: lineNumber,
      colonIdx: rawColonIdx >= 0 ? rawColonIdx : colonIdx,
      id,
      hasExplicitId,
    };
    tasks.push(entry);
    if (hasExplicitId) {
      explicitTaskIds.set(id, lineNumber);
    }
    lastTask = entry;
  }

  return {
    lineContexts,
    lastDateFormat,
    excludesLines,
    tasks,
    explicitTaskIds,
    ...(inAccDescr && accDescrOpenLine !== undefined
      ? { unclosedAccDescrLine: accDescrOpenLine }
      : {}),
    ...(clickState?.kind === 'href' ? { unclosedClickHrefLine: clickState.line } : {}),
    ...(clickState?.kind === 'call' ? { unclosedClickCallLine: clickState.line } : {}),
    ...(clickState?.kind === 'args' ? { unclosedClickArgsLine: clickState.line } : {}),
  };
}

const GANTT_TAG_SYNONYMS: Readonly<Record<string, string | undefined>> = {
  complete: 'done',
  completed: 'done',
  finished: 'done',
  critical: 'crit',
  'in-progress': 'active',
  inprogress: 'active',
  wip: 'active',
  ongoing: 'active',
  todo: undefined,
  pending: undefined,
};

const GANTT_DIRECTIVE_TYPOS: Readonly<Record<string, string>> = {
  exclude: 'excludes',
  include: 'includes',
  date_format: 'dateFormat',
  'date-format': 'dateFormat',
  ['date' + 'for' + 'mt']: 'dateFormat',
  axis_format: 'axisFormat',
  'axis-format': 'axisFormat',
  tick_interval: 'tickInterval',
  'tick-interval': 'tickInterval',
  today_marker: 'todayMarker',
  'today-marker': 'todayMarker',
  ['sec' + 'ton']: 'section',
  ['acc' + 'description']: 'accDescr:',
};

const GANTT_WEEKDAY_ABBREVS = new Map<string, string>([
  ['mon', 'monday'],
  ['tue', 'tuesday'],
  ['tues', 'tuesday'],
  ['wed', 'wednesday'],
  ['thu', 'thursday'],
  ['thur', 'thursday'],
  ['thurs', 'thursday'],
  ['fri', 'friday'],
  ['sat', 'saturday'],
  ['sun', 'sunday'],
]);

const GANTT_DURATION_RE = /^\d+(?:\.\d+)?(?:ms|[Mdhmswy])$/;
const GANTT_AFTER_VALID_RE = /^after(?:[\t\r ]+[\w-]+)+$/;
const GANTT_UNTIL_VALID_RE = /^until(?:[\t\r ]+[\w-]+)+$/;
const GANTT_STANDALONE_DIRECTIVE_COLON_RE =
  /^(\s*)(title|section|dateformat|axisformat|tickinterval|excludes|includes|todaymarker|weekday|weekend)(\s*)([:：])(.*)$/i;
const GANTT_HEADER_BAD_RE =
  /^(\s*gantt)(?:(diagram|chart|td|lr|_v2|-chart)|(\s*[:;：-])|(\s+[^\s%]+))/i;
const GANTT_WEEKDAY_LINE_RE = /^(\s*weekday[\t\r ]+)(\S+)\s*$/i;
const GANTT_WEEKEND_LINE_RE = /^(\s*weekend[\t\r ]+)(\S+)\s*$/i;
const GANTT_BARE_DIRECTIVE_RE =
  /^(\s*)(dateformat|axisformat|tickinterval|excludes|includes|todaymarker|section|title|acctitle\s*:|accdescr\s*:)\s*$/i;
const GANTT_TYPO_DIRECTIVE_RE = /^(\s*)([_a-z-]+)([\t\r ]+)(.+)$/i;

const isValidCalendarDateParts = (year: number, month: number, day: number): boolean => {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
};

const isValidGanttDateForFormat = (token: string, dateFormat: string): boolean => {
  const s = token.trim();
  const fmt = dateFormat.trim() || 'YYYY-MM-DD';
  if (fmt === 'x' || fmt === 'X') {
    return /^\d+$/.test(s);
  }
  if (fmt === 'YYYY-MM-DD') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return Boolean(m && isValidCalendarDateParts(Number(m[1]), Number(m[2]), Number(m[3])));
  }
  if (fmt === 'YYYY/MM/DD') {
    const m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(s);
    return Boolean(m && isValidCalendarDateParts(Number(m[1]), Number(m[2]), Number(m[3])));
  }
  if (fmt === 'DD-MM-YYYY' || fmt === 'DD/MM/YYYY') {
    const sep = fmt.charAt(2);
    const m =
      sep === '-' ? /^(\d{2})-(\d{2})-(\d{4})$/.exec(s) : /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
    return Boolean(m && isValidCalendarDateParts(Number(m[3]), Number(m[2]), Number(m[1])));
  }
  if (fmt === 'MM-DD-YYYY' || fmt === 'MM/DD/YYYY') {
    const sep = fmt.charAt(2);
    const m =
      sep === '-' ? /^(\d{2})-(\d{2})-(\d{4})$/.exec(s) : /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
    return Boolean(m && isValidCalendarDateParts(Number(m[3]), Number(m[1]), Number(m[2])));
  }
  if (fmt === 'YYYYMMDD') {
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
    return Boolean(m && isValidCalendarDateParts(Number(m[1]), Number(m[2]), Number(m[3])));
  }
  if (fmt === 'HH:mm') {
    const m = /^(\d{2}):(\d{2})$/.exec(s);
    return Boolean(m && Number(m[1]) <= 23 && Number(m[2]) <= 59);
  }
  if (fmt === 'YYYY-MM-DD HH:mm' || fmt === 'YYYY-MM-DD HH:mm:ss') {
    const m =
      fmt === 'YYYY-MM-DD HH:mm'
        ? /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(s)
        : /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(s);
    return Boolean(
      m &&
        isValidCalendarDateParts(Number(m[1]), Number(m[2]), Number(m[3])) &&
        Number(m[4]) <= 23 &&
        Number(m[5]) <= 59 &&
        (m[6] === undefined || Number(m[6]) <= 59)
    );
  }
  return false;
};

const isValidGanttStartToken = (token: string, dateFormat: string): boolean =>
  GANTT_AFTER_VALID_RE.test(token.trim()) || isValidGanttDateForFormat(token, dateFormat);

const isValidGanttEndToken = (token: string, dateFormat: string): boolean => {
  const s = token.trim();
  return (
    GANTT_DURATION_RE.test(s) ||
    GANTT_UNTIL_VALID_RE.test(s) ||
    isValidGanttDateForFormat(s, dateFormat)
  );
};

const passesGanttTaskRoundTripGate = (
  metaAfterColon: string,
  hasPrevTask: boolean,
  lastDateFormat: string
): boolean => {
  if (
    metaAfterColon.includes('#') ||
    metaAfterColon.includes(';') ||
    metaAfterColon.includes('，')
  ) {
    return false;
  }
  const parts = metaAfterColon.split(',').map((p) => p.trim());
  let idx = 0;
  while (idx < parts.length && GANTT_EXACT_TASK_TAGS.has(parts[idx])) {
    idx++;
  }
  const fields = parts.slice(idx);
  if (fields.length === 0 || fields.length > 3 || (fields.length === 1 && fields[0] === '')) {
    return false;
  }
  if (fields.length === 1) {
    return hasPrevTask && isValidGanttEndToken(fields[0], lastDateFormat);
  }
  if (fields.length === 2) {
    return (
      isValidGanttStartToken(fields[0], lastDateFormat) &&
      isValidGanttEndToken(fields[1], lastDateFormat)
    );
  }
  return (
    fields[0].length > 0 &&
    !fields[0].includes(':') &&
    isValidGanttStartToken(fields[1], lastDateFormat) &&
    isValidGanttEndToken(fields[2], lastDateFormat)
  );
};

const buildGatedGanttTaskSuggestion = (
  prefixBeforeColon: string,
  metaAfterColon: string,
  hasPrevTask: boolean,
  lastDateFormat: string
): string | undefined => {
  const trimmedPrefix = prefixBeforeColon.trimStart();
  if (trimmedPrefix.trim().length === 0 || trimmedPrefix.includes(':')) {
    return undefined;
  }
  if (!passesGanttTaskRoundTripGate(metaAfterColon, hasPrevTask, lastDateFormat)) {
    return undefined;
  }
  return clampSuggestion(`${trimmedPrefix}:${metaAfterColon}`);
};

const tryRewriteGanttDateToIso = (badStr: string, lastDateFormat: string): string | undefined => {
  const fmt = lastDateFormat.trim() || 'YYYY-MM-DD';
  if (fmt !== 'YYYY-MM-DD') {
    return undefined;
  }
  const s = badStr.trim();
  // Unambiguous DD-MM-YYYY or DD/MM/YYYY (`DD > 12` and `1 <= MM <= 12`)
  const dmy = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (d > 12 && m >= 1 && m <= 12 && isValidCalendarDateParts(y, m, d)) {
      return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    }
    return undefined;
  }
  // CJK `YYYY年M月D日`
  const cjk = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(s);
  if (cjk) {
    const y = Number(cjk[1]);
    const m = Number(cjk[2]);
    const d = Number(cjk[3]);
    if (isValidCalendarDateParts(y, m, d)) {
      return `${cjk[1]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return undefined;
};

const findGanttMetaColonIndex = (line: string): number => {
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (ch === '%' && line.charAt(i + 1) === '%' && line.charAt(i + 2) === '{') {
      const closeDir = line.indexOf('}%%', i + 3);
      if (closeDir === -1) {
        return -1;
      }
      i = closeDir + 2;
      continue;
    }
    if (ch === ':') {
      return i;
    }
  }
  return -1;
};

const splitGanttMetaWithOffsets = (
  line: string,
  colonIdx: number
): { raw: string; trimmed: string; startCol: number }[] => {
  let end = line.length;
  for (let i = colonIdx + 1; i < line.length; i++) {
    const ch = line.charAt(i);
    if (ch === '#' || ch === ';') {
      end = i;
      break;
    }
  }
  const items: { raw: string; trimmed: string; startCol: number }[] = [];
  let segStart = colonIdx + 1;
  for (let i = colonIdx + 1; i <= end; i++) {
    if (i === end || line.charAt(i) === ',') {
      const raw = line.slice(segStart, i);
      const lead = raw.length - raw.trimStart().length;
      items.push({
        raw,
        trimmed: raw.trim(),
        startCol: segStart + lead + 1,
      });
      segStart = i + 1;
    }
  }
  return items;
};

const hasGanttFullwidthAfterColon = (
  line: string,
  colonIdx: number,
  lastDateFormat: string
): boolean => {
  const hasTime = lastDateFormat.includes(':');
  for (let i = colonIdx + 1; i < line.length; i++) {
    const ch = line.charAt(i);
    if (ch === '#' || ch === ';') {
      break;
    }
    if (ch === '，') {
      return true;
    }
    if (
      hasTime &&
      ch === '：' &&
      i > colonIdx + 1 &&
      i + 1 < line.length &&
      isAsciiDigit(line.charAt(i - 1)) &&
      isAsciiDigit(line.charAt(i + 1))
    ) {
      return true;
    }
  }
  return false;
};

const buildGanttDirectiveColonDiagnostic = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  const m = GANTT_STANDALONE_DIRECTIVE_COLON_RE.exec(line);
  if (!m) {
    return undefined;
  }
  const kw = m[2];
  const delim = m[4];
  const rest = m[5].trim();
  const colonCol = m[1].length + m[2].length + m[3].length + 1;
  return {
    code: 'GANTT_DIRECTIVE_SYNTAX',
    line: lineNumber,
    column: colonCol,
    hint: `Gantt '${kw}' uses a space (not '${delim}') before its value (e.g. '${kw} ${rest || '<value>'}').`,
    suggestion: rest.length > 0 ? clampSuggestion(`${kw} ${rest}`) : undefined,
  };
};

const diagnoseGanttInvalidTagOnLine = (
  line: string,
  lineNumber: number,
  colonIdx: number,
  hasPrevTask: boolean,
  lastDateFormat: string
): DiagnosticMistakeMatch | undefined => {
  const items = splitGanttMetaWithOffsets(line, colonIdx);
  if (items.length === 0) {
    return undefined;
  }
  const prefix = line.slice(0, colonIdx);
  let tagCount = 0;
  while (tagCount < items.length && GANTT_EXACT_TASK_TAGS.has(items[tagCount].trimmed)) {
    tagCount++;
  }
  const leadSpace = items[0].raw.length - items[0].raw.trimStart().length;
  const metaLead = items[0].raw.slice(0, leadSpace);

  // Check first non-tag item for uppercase tag or known synonym (`complete`, `critical`, `in-progress`, `wip`, `todo`)
  if (tagCount < items.length) {
    const firstNonTag = items[tagCount];
    const lower = firstNonTag.trimmed.toLowerCase();
    if (GANTT_EXACT_TASK_TAGS.has(lower) && firstNonTag.trimmed !== lower) {
      const rebuilt = items.map((it, idx) => (idx === tagCount ? lower : it.trimmed)).join(', ');
      return {
        code: 'GANTT_INVALID_TASK_TAG',
        line: lineNumber,
        column: firstNonTag.startCol,
        hint: `Gantt task tags are case-sensitive and must be lowercase ('${lower}', not '${firstNonTag.trimmed}'). Valid tags: active, done, crit, milestone, vert.`,
        suggestion: buildGatedGanttTaskSuggestion(
          prefix,
          `${metaLead}${rebuilt}`,
          hasPrevTask,
          lastDateFormat
        ),
      };
    }
    if (Object.prototype.hasOwnProperty.call(GANTT_TAG_SYNONYMS, lower)) {
      const mappedTag = GANTT_TAG_SYNONYMS[lower];
      const suggestion =
        mappedTag !== undefined
          ? buildGatedGanttTaskSuggestion(
              prefix,
              `${metaLead}${items
                .map((it, idx) => (idx === tagCount ? mappedTag : it.trimmed))
                .join(', ')}`,
              hasPrevTask,
              lastDateFormat
            )
          : undefined;
      const replacementNote =
        mappedTag !== undefined
          ? ` Use '${mappedTag}' instead.`
          : ' Omit it or use a supported tag.';
      return {
        code: 'GANTT_INVALID_TASK_TAG',
        line: lineNumber,
        column: firstNonTag.startCol,
        hint: `'${firstNonTag.trimmed}' is not a valid Gantt task tag.${replacementNote} Valid tags: active, done, crit, milestone, vert.`,
        suggestion,
      };
    }
  }

  // Check out-of-order exact lowercase tag appearing AFTER an ID (`d1, done, 2026-01-01, 3d` or `d1, done, 3d`)
  for (let i = tagCount + 1; i < items.length; i++) {
    const tok = items[i].trimmed;
    if (GANTT_EXACT_TASK_TAGS.has(tok)) {
      const reordered = [
        ...items.slice(0, tagCount).map((it) => it.trimmed),
        tok,
        ...items.slice(tagCount, i).map((it) => it.trimmed),
        ...items.slice(i + 1).map((it) => it.trimmed),
      ].join(', ');
      return {
        code: 'GANTT_INVALID_TASK_TAG',
        line: lineNumber,
        column: items[i].startCol,
        hint: `Task tag '${tok}' must appear before the task ID, start date, and duration (valid tags: active, done, crit, milestone, vert).`,
        suggestion: buildGatedGanttTaskSuggestion(
          prefix,
          `${metaLead}${reordered}`,
          hasPrevTask,
          lastDateFormat
        ),
      };
    }
  }

  return undefined;
};

const detectGanttDomainErrors = (
  message: string,
  rawLines: readonly string[],
  baseLine: number,
  headerIdx: number,
  hasExplicitPosition: boolean,
  structure: GanttDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  // 1. `excludes` / duration iteration cap in `fixTaskDates`
  if (/failed to find a valid date that was not excluded by `excludes`/i.test(message)) {
    const errLine = hasExplicitPosition
      ? baseLine
      : (structure.excludesLines.at(-1) ?? headerIdx + 1);
    const rawLine = rawLines[errLine - 1] ?? '';
    const firstCol = Math.max(1, rawLine.length - rawLine.trimStart().length + 1);
    return {
      code: 'GANTT_EXCLUDES_ALL_DATES',
      line: errLine,
      column: firstCol,
      hint: `Could not find a non-excluded calendar date within the 100,000-day limit. Check that 'excludes' does not exclude every day of the week (or shorten extreme task durations).`,
    };
  }

  const lineIdx = Math.max(headerIdx, Math.min(baseLine - 1, rawLines.length - 1));
  const line = rawLines[lineIdx] ?? '';
  const lineNumber = lineIdx + 1;
  const lineCtx = structure.lineContexts[lineIdx];
  const hasPrevTask = Boolean(lineCtx?.prevTask);
  const lastDateFormat = structure.lastDateFormat;
  const effectiveFmt = lastDateFormat.trim() || 'YYYY-MM-DD';

  // 2. `Invalid date:<badStr>` from `ganttDb.js:getStartDate`
  const invalidDateMatch = /^Invalid date:(.*)$/.exec(message);
  if (invalidDateMatch) {
    const badStr = invalidDateMatch[1];
    const colonIdx = findGanttMetaColonIndex(line);
    if (colonIdx !== -1) {
      // Yield to Step 6 FULLWIDTH_PUNCTUATION when `，` (or HH:mm `：`) appears after `:`
      if (hasGanttFullwidthAfterColon(line, colonIdx, lastDateFormat)) {
        return undefined;
      }

      // Standalone `<directive>:` mistaken for a task
      const dirColon = buildGanttDirectiveColonDiagnostic(line, lineNumber);
      if (dirColon) {
        return dirColon;
      }

      // Uppercase tag / synonym / out-of-order tag causing bad start date
      const tagDiag = diagnoseGanttInvalidTagOnLine(
        line,
        lineNumber,
        colonIdx,
        hasPrevTask,
        lastDateFormat
      );
      if (tagDiag) {
        return tagDiag;
      }

      const items = splitGanttMetaWithOffsets(line, colonIdx);
      let tagCount = 0;
      while (tagCount < items.length && GANTT_EXACT_TASK_TAGS.has(items[tagCount].trimmed)) {
        tagCount++;
      }
      const tagsList = items.slice(0, tagCount).map((it) => it.trimmed);
      const fields = items.slice(tagCount);
      const prefix = line.slice(0, colonIdx);
      const metaLead = items[0]
        ? items[0].raw.slice(0, items[0].raw.length - items[0].raw.trimStart().length)
        : '';
      const badItem = fields.find((f) => f.trimmed === badStr) ?? fields[0];
      const badCol = badItem ? badItem.startCol : colonIdx + 2;

      // (2f) Stray ASCII `:` inside task title (`Step 1: Setup :2026-01-01, 3d`)
      if (!lastDateFormat.includes(':') && line.includes(':', colonIdx + 1)) {
        const secondColon = line.indexOf(':', colonIdx + 1);
        const titleWithoutColon = `${line.slice(0, colonIdx)} -${line.slice(colonIdx + 1, secondColon)}`;
        const trailingMeta = line.slice(secondColon + 1);
        return {
          code: 'GANTT_INVALID_DATE',
          line: lineNumber,
          column: colonIdx + 1,
          hint: `Gantt treats the first ':' as the task metadata separator, so ':' in the task title split the line early. Remove ':' from the title or escape it as '#58;'.`,
          suggestion: buildGatedGanttTaskSuggestion(
            titleWithoutColon,
            trailingMeta,
            hasPrevTask,
            lastDateFormat
          ),
        };
      }

      // (2e) Trailing comma (`2026-01-01, 3d,` -> 3 fields with empty 3rd field -> `Invalid date:3d`)
      if (fields.length === 3 && fields[2].trimmed === '') {
        const dropLast = [...tagsList, fields[0].trimmed, fields[1].trimmed].join(', ');
        return {
          code: 'GANTT_INVALID_DATE',
          line: lineNumber,
          column: Math.max(1, fields[2].startCol - 1),
          hint: `Remove the trailing comma at the end of the task metadata (it shifts '${fields[1].trimmed}' into the start-date slot).`,
          suggestion: buildGatedGanttTaskSuggestion(
            prefix,
            `${metaLead}${dropLast}`,
            hasPrevTask,
            lastDateFormat
          ),
        };
      }

      // (2b) Milestone with ID missing duration (`milestone, m1, 2026-01-10` -> `Invalid date:m1`)
      if (
        tagsList.includes('milestone') &&
        fields.length === 2 &&
        badStr === fields[0].trimmed &&
        isValidGanttDateForFormat(fields[1].trimmed, lastDateFormat)
      ) {
        const withZero = [...tagsList, fields[0].trimmed, fields[1].trimmed, '0d'].join(', ');
        return {
          code: 'GANTT_INVALID_DATE',
          line: lineNumber,
          column: badCol,
          hint: `Milestones with an explicit ID ('${badStr}') also require a duration (e.g. '0d') after the date '${fields[1].trimmed}'.`,
          suggestion: buildGatedGanttTaskSuggestion(
            prefix,
            `${metaLead}${withZero}`,
            hasPrevTask,
            lastDateFormat
          ),
        };
      }

      // (2d) `after` slips: uppercase `After`, missing space before ID, bare `after`, `t2, after t1`, non-ASCII `after 任务1`
      if (/^after[\t\r ]+/i.test(badStr) && !badStr.startsWith('after ')) {
        const lowerAfter = `after ${badStr.slice(5).trim()}`;
        const rebuilt = items.map((it) => (it === badItem ? lowerAfter : it.trimmed)).join(', ');
        return {
          code: 'GANTT_INVALID_DATE',
          line: lineNumber,
          column: badCol,
          hint: `Gantt 'after' dependency keyword is case-sensitive and must be lowercase ('after <id>', not '${badStr}').`,
          suggestion: buildGatedGanttTaskSuggestion(
            prefix,
            `${metaLead}${rebuilt}`,
            hasPrevTask,
            lastDateFormat
          ),
        };
      }
      if (/^after$/i.test(badStr)) {
        return {
          code: 'GANTT_INVALID_DATE',
          line: lineNumber,
          column: badCol,
          hint: `'after' requires one or more space-separated task IDs (e.g. 'after a1, 3d').`,
        };
      }
      if (/^after\S+$/i.test(badStr)) {
        const candidateId = badStr.slice(5);
        if (structure.explicitTaskIds.has(candidateId)) {
          const fixed = `after ${candidateId}`;
          const rebuilt = items.map((it) => (it === badItem ? fixed : it.trimmed)).join(', ');
          return {
            code: 'GANTT_INVALID_DATE',
            line: lineNumber,
            column: badCol,
            hint: `Add a space between 'after' and task ID '${candidateId}' (use '${fixed}').`,
            suggestion: buildGatedGanttTaskSuggestion(
              prefix,
              `${metaLead}${rebuilt}`,
              hasPrevTask,
              lastDateFormat
            ),
          };
        }
      }
      if (
        fields.length === 2 &&
        badStr === fields[0].trimmed &&
        /^after\s+\S+/i.test(fields[1].trimmed)
      ) {
        const fixedAfter = fields[1].trimmed.replace(/^after\s+/i, 'after ');
        const withDur = [...tagsList, fields[0].trimmed, fixedAfter, '1d'].join(', ');
        return {
          code: 'GANTT_INVALID_DATE',
          line: lineNumber,
          column: badCol,
          hint: `Task '${badStr}' with '${fields[1].trimmed}' is missing a duration or end date (e.g. '${badStr}, ${fixedAfter}, 1d').`,
          suggestion: buildGatedGanttTaskSuggestion(
            prefix,
            `${metaLead}${withDur}`,
            hasPrevTask,
            lastDateFormat
          ),
        };
      }
      if (/^after\s+/i.test(badStr) && !GANTT_AFTER_VALID_RE.test(badStr)) {
        return {
          code: 'GANTT_INVALID_DATE',
          line: lineNumber,
          column: badCol,
          hint: `Gantt 'after' task IDs only support ASCII letters, digits, '_' and '-' (invalid reference '${badStr}').`,
        };
      }

      // (2c) Explicit ID without start date (`t2, 3d` -> `Invalid date:t2`)
      if (
        fields.length === 2 &&
        badStr === fields[0].trimmed &&
        GANTT_DURATION_RE.test(fields[1].trimmed)
      ) {
        const prevExplicitId = lineCtx?.prevTask?.hasExplicitId ? lineCtx.prevTask.id : undefined;
        const suggestion = prevExplicitId
          ? buildGatedGanttTaskSuggestion(
              prefix,
              `${metaLead}${[...tagsList, fields[0].trimmed, `after ${prevExplicitId}`, fields[1].trimmed].join(', ')}`,
              hasPrevTask,
              lastDateFormat
            )
          : undefined;
        return {
          code: 'GANTT_INVALID_DATE',
          line: lineNumber,
          column: badCol,
          hint: `Task '${badStr}' cannot specify an ID without a start date before '${fields[1].trimmed}'. Add a start date (e.g. '${effectiveFmt}') or 'after <prevId>'.`,
          suggestion,
        };
      }

      // (2a) Date format mismatch / bad calendar date
      const rewrittenIso = tryRewriteGanttDateToIso(badStr, lastDateFormat);
      const suggestion =
        rewrittenIso !== undefined
          ? buildGatedGanttTaskSuggestion(
              prefix,
              `${metaLead}${items
                .map((it) => (it === badItem ? rewrittenIso : it.trimmed))
                .join(', ')}`,
              hasPrevTask,
              lastDateFormat
            )
          : undefined;
      return {
        code: 'GANTT_INVALID_DATE',
        line: lineNumber,
        column: badCol,
        hint: `Invalid start date '${badStr}' for dateFormat '${effectiveFmt}'. Use a date matching '${effectiveFmt}' or 'after <taskId>'.`,
        suggestion,
      };
    }

    return {
      code: 'GANTT_INVALID_DATE',
      line: lineNumber,
      column: 1,
      hint: `Invalid start date '${badStr}' for dateFormat '${effectiveFmt}'.`,
    };
  }

  // 3. `Invalid Gantt task ...` errors from `ganttDb.js` (`parseData` / `compileTasks`)
  if (/^Invalid Gantt task\b/.test(message)) {
    const colonIdx = findGanttMetaColonIndex(line);
    if (colonIdx !== -1) {
      // Yield to Step 6 FULLWIDTH_PUNCTUATION when `，` (or HH:mm `：`) appears after `:`
      if (hasGanttFullwidthAfterColon(line, colonIdx, lastDateFormat)) {
        return undefined;
      }

      // Standalone `<directive>:` (e.g. `section: Phase 1` as 1st task)
      const dirColon = buildGanttDirectiveColonDiagnostic(line, lineNumber);
      if (dirColon) {
        return dirColon;
      }

      const items = splitGanttMetaWithOffsets(line, colonIdx);
      const prefix = line.slice(0, colonIdx);
      const metaLead = items[0]
        ? items[0].raw.slice(0, items[0].raw.length - items[0].raw.trimStart().length)
        : '';

      // (3a) Missing start date and duration after tags (tag-only or blank after `:`)
      if (message.includes('missing start date and duration')) {
        const validTags = items.map((it) => it.trimmed).filter((t) => GANTT_EXACT_TASK_TAGS.has(t));
        const tagPrefix = validTags.length > 0 ? `${validTags.join(', ')}, ` : '';
        let suggestedMeta: string | undefined;
        if (hasPrevTask) {
          suggestedMeta = `${metaLead}${tagPrefix}1d`;
        } else if (effectiveFmt === 'YYYY-MM-DD') {
          suggestedMeta = `${metaLead}${tagPrefix}2026-01-01, 3d`;
        }
        return {
          code: 'GANTT_TASK_METADATA_SYNTAX',
          line: lineNumber,
          column: colonIdx + 1,
          hint: `Gantt tasks require a start date and duration after tags (e.g. 'Task :${tagPrefix}2026-01-01, 3d').`,
          suggestion:
            suggestedMeta !== undefined
              ? buildGatedGanttTaskSuggestion(prefix, suggestedMeta, hasPrevTask, lastDateFormat)
              : undefined,
        };
      }

      // (3b) First task omits start date (`Init :3d`)
      if (message.includes('first task cannot omit a start date')) {
        let tagCount = 0;
        while (tagCount < items.length && GANTT_EXACT_TASK_TAGS.has(items[tagCount].trimmed)) {
          tagCount++;
        }
        const onlyField = items[tagCount];
        const tagDiag = diagnoseGanttInvalidTagOnLine(
          line,
          lineNumber,
          colonIdx,
          hasPrevTask,
          lastDateFormat
        );
        if (tagDiag) {
          return tagDiag;
        }
        const validTags = items.slice(0, tagCount).map((it) => it.trimmed);
        let suggestion: string | undefined;
        if (
          effectiveFmt === 'YYYY-MM-DD' &&
          onlyField &&
          isValidGanttEndToken(onlyField.trimmed, lastDateFormat)
        ) {
          const rebuilt = [...validTags, '2026-01-01', onlyField.trimmed].join(', ');
          suggestion = buildGatedGanttTaskSuggestion(
            prefix,
            `${metaLead}${rebuilt}`,
            hasPrevTask,
            lastDateFormat
          );
        }
        return {
          code: 'GANTT_TASK_METADATA_SYNTAX',
          line: lineNumber,
          column: onlyField ? onlyField.startCol : colonIdx + 2,
          hint: `The first Gantt task cannot omit a start date. Add a start date matching '${effectiveFmt}' before '${onlyField?.trimmed ?? '3d'}'.`,
          suggestion,
        };
      }

      // (3c) >3 comma-separated fields after tags
      if (message.includes('expected 1 to 3 comma-separated fields')) {
        // Stray `:` in task title (`Phase 1: Auth :done, a1, 2026-01-01, 3d`)
        if (!lastDateFormat.includes(':') && line.includes(':', colonIdx + 1)) {
          const secondColon = line.indexOf(':', colonIdx + 1);
          const titleFixed = `${line.slice(0, colonIdx)} -${line.slice(colonIdx + 1, secondColon)}`;
          const trailingMeta = line.slice(secondColon + 1);
          return {
            code: 'GANTT_TASK_METADATA_SYNTAX',
            line: lineNumber,
            column: colonIdx + 1,
            hint: `Gantt treats the first ':' as the task metadata separator, so ':' in the task title split the line early. Remove ':' from the title or escape it as '#58;'.`,
            suggestion: buildGatedGanttTaskSuggestion(
              titleFixed,
              trailingMeta,
              hasPrevTask,
              lastDateFormat
            ),
          };
        }

        // Trailing comma (`a1, 2026-01-01, 3d,`)
        if (items.length >= 4 && items.at(-1)?.trimmed === '') {
          const withoutTrailing = items
            .slice(0, -1)
            .map((it) => it.trimmed)
            .join(', ');
          return {
            code: 'GANTT_TASK_METADATA_SYNTAX',
            line: lineNumber,
            column: Math.max(1, (items.at(-1)?.startCol ?? line.length) - 1),
            hint: `Remove the trailing comma at the end of the task metadata.`,
            suggestion: buildGatedGanttTaskSuggestion(
              prefix,
              `${metaLead}${withoutTrailing}`,
              hasPrevTask,
              lastDateFormat
            ),
          };
        }

        // Comma-separated `after a1, b1` (`c, after a1, b1, 3d` -> `c, after a1 b1, 3d`)
        for (let i = 0; i < items.length - 1; i++) {
          if (
            GANTT_AFTER_VALID_RE.test(items[i].trimmed) &&
            /^[\w-]+$/.test(items[i + 1].trimmed) &&
            !GANTT_DURATION_RE.test(items[i + 1].trimmed) &&
            !isValidGanttDateForFormat(items[i + 1].trimmed, lastDateFormat)
          ) {
            const merged = [
              ...items.slice(0, i).map((it) => it.trimmed),
              `${items[i].trimmed} ${items[i + 1].trimmed}`,
              ...items.slice(i + 2).map((it) => it.trimmed),
            ].join(', ');
            return {
              code: 'GANTT_TASK_METADATA_SYNTAX',
              line: lineNumber,
              column: items[i + 1].startCol,
              hint: `Separate multiple 'after' task IDs with spaces instead of commas (use '${items[i].trimmed} ${items[i + 1].trimmed}').`,
              suggestion: buildGatedGanttTaskSuggestion(
                prefix,
                `${metaLead}${merged}`,
                hasPrevTask,
                lastDateFormat
              ),
            };
          }
        }

        // Invalid tag / uppercase tag / synonym / out-of-order tag (e.g. Flagship Case 3 `complete`)
        const tagDiag = diagnoseGanttInvalidTagOnLine(
          line,
          lineNumber,
          colonIdx,
          hasPrevTask,
          lastDateFormat
        );
        if (tagDiag) {
          return tagDiag;
        }

        return {
          code: 'GANTT_TASK_METADATA_SYNTAX',
          line: lineNumber,
          column: items[3]?.startCol ?? colonIdx + 2,
          hint: `Gantt tasks accept optional tags (active, done, crit, milestone, vert) followed by at most 3 comma-separated fields: [id], <startDate>, <duration|endDate>.`,
        };
      }
    }
  }

  return undefined;
};

const findGanttHeaderSyntax = (
  rawLines: readonly string[],
  headerIdx: number,
  mappedLine: number
): DiagnosticMistakeMatch | undefined => {
  if (mappedLine !== headerIdx + 1) {
    return undefined;
  }
  const line = rawLines[headerIdx] ?? '';
  const cleaned = line.includes('%%{') ? stripInlineDirectivesLinear(line) : line;
  const trimmed = cleaned.trim();
  if (/^gantt(?:\s+%%.*)?$/i.test(trimmed)) {
    return undefined;
  }
  const m = GANTT_HEADER_BAD_RE.exec(line);
  if (!m) {
    return undefined;
  }
  // Valid same-line `gantt title ...` or `gantt dateFormat ...` should not be flagged
  if (m[4]) {
    const rest = m[4].trimStart();
    if (
      /^(?:title|section|dateformat|axisformat|tickinterval|excludes|includes|todaymarker|weekday|weekend|inclusiveenddates|topaxis|acctitle|accdescr|click)\b/i.test(
        rest
      )
    ) {
      return undefined;
    }
  }
  const badCol = m[1].length + 1;
  return {
    code: 'GANTT_HEADER_SYNTAX',
    line: headerIdx + 1,
    column: badCol,
    hint: `Start a Gantt chart with 'gantt' on its own line (remove extra text or punctuation from the header).`,
    suggestion: 'gantt',
  };
};

const findGanttClickMistake = (
  line: string,
  lineNumber: number,
  rawToken: unknown,
  expected: readonly string[] | undefined
): DiagnosticMistakeMatch | undefined => {
  const trimmed = line.trim();
  // Bare `click` with no task ID
  if (/^click$/i.test(trimmed) && (rawToken === 1 || expected?.includes("'href'"))) {
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: lineNumber,
      column: line.length - line.trimStart().length + 1,
      hint: `'click' requires a task ID followed by 'href "<url>"' or 'call <fn>()' (e.g. 'click a1 href "https://example.com"').`,
    };
  }

  const clickMatch = /^(\s*click[\t\r ]+)([^\s,]+(?:,[\t\r ]*[^\s,]+)*)(.*)$/i.exec(line);
  if (!clickMatch) {
    // Orphan `href "..."` or `call fn()` without leading `click <id>`
    if (
      (rawToken === 'href' && /^\s*href[\t\r ]+"/i.test(line)) ||
      (rawToken === 'callbackname' && /^\s*call[\t\r ]+\S/i.test(line))
    ) {
      return {
        code: 'GANTT_CLICK_SYNTAX',
        line: lineNumber,
        column: line.length - line.trimStart().length + 1,
        hint: `Gantt 'href' and 'call' must follow 'click <taskId>' (e.g. 'click a1 ${trimmed}').`,
      };
    }
    return undefined;
  }
  const rawIds = clickMatch[2];
  const rest = clickMatch[3];
  const restTrimmed = rest.trim();

  // Comma + space between multiple task IDs (`click a1, a2 href "..."` -> `click a1,a2 href "..."`)
  if (/,\s+/.test(rawIds)) {
    const tightIds = rawIds.replace(/,\s+/g, ',');
    const commaPos = line.indexOf(',', clickMatch[1].length);
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: lineNumber,
      column: commaPos + 1,
      hint: `Do not put spaces after commas between Gantt 'click' task IDs (use 'click ${tightIds} ...').`,
      suggestion: restTrimmed.length > 0 ? clampSuggestion(`click ${tightIds}${rest}`) : undefined,
    };
  }

  // Closed duplicate `href` or duplicate `call` on the same `click` line (strictly O(L), zero backtracking)
  if (rawToken === 'href') {
    const firstHrefStart = /href[\t\r ]+"/i.exec(rest);
    if (firstHrefStart?.index !== undefined) {
      const openQuoteIdx = firstHrefStart.index + firstHrefStart[0].length - 1;
      const closeQuoteIdx = rest.indexOf('"', openQuoteIdx + 1);
      if (closeQuoteIdx !== -1) {
        const afterFirst = closeQuoteIdx + 1;
        const secondHref = /href[\t\r ]+"/i.exec(rest.slice(afterFirst));
        if (secondHref?.index !== undefined) {
          return {
            code: 'GANTT_CLICK_SYNTAX',
            line: lineNumber,
            column: clickMatch[1].length + rawIds.length + afterFirst + secondHref.index + 1,
            hint: `A Gantt 'click' statement can specify at most one 'href "<url>"' clause.`,
          };
        }
      }
    }
  }
  if (rawToken === 'callbackname') {
    const firstCallStart = /call[\t\r ]+/i.exec(rest);
    if (firstCallStart?.index !== undefined) {
      const afterCallKw = firstCallStart.index + firstCallStart[0].length;
      const openParenIdx = rest.indexOf('(', afterCallKw);
      const closeParenIdx = openParenIdx > afterCallKw ? rest.indexOf(')', openParenIdx + 1) : -1;
      if (closeParenIdx !== -1) {
        const afterFirst = closeParenIdx + 1;
        const secondCall = /call[\t\r ]+/i.exec(rest.slice(afterFirst));
        if (secondCall?.index !== undefined) {
          return {
            code: 'GANTT_CLICK_SYNTAX',
            line: lineNumber,
            column: clickMatch[1].length + rawIds.length + afterFirst + secondCall.index + 1,
            hint: `A Gantt 'click' statement can specify at most one 'call <fn>()' clause.`,
          };
        }
      }
    }
  }

  // Bare `click a1`
  if (restTrimmed.length === 0) {
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: lineNumber,
      column: clickMatch[1].length + rawIds.length + 1,
      hint: `'click ${rawIds}' must specify 'href "<url>"' or 'call <callback>()' (e.g. 'click ${rawIds} href "https://example.com"').`,
    };
  }

  // Bare `click a1 call`
  if (/^call$/i.test(restTrimmed)) {
    const callIdx = line.toLowerCase().indexOf('call', clickMatch[1].length + rawIds.length);
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: lineNumber,
      column: callIdx + 1,
      hint: `'call' requires a callback name with parentheses (e.g. 'click ${rawIds} call myCallback()').`,
    };
  }

  // Unquoted `href https://...` or single-quoted `href 'https://...'`
  const badHref = /^([\t\r ]*href[\t\r ]+)(?:'([^\n']+)'|([^\s"']+))(\s*)$/i.exec(rest);
  if (badHref) {
    const url = badHref[2] ?? badHref[3];
    const urlCol = clickMatch[1].length + rawIds.length + badHref[1].length + 1;
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: lineNumber,
      column: urlCol,
      hint: `Gantt 'click ... href' requires double quotes around the URL (use 'click ${rawIds} href "${url}"').`,
      suggestion: url.includes('"') ? undefined : clampSuggestion(`click ${rawIds} href "${url}"`),
    };
  }

  // Flowchart-style trailing `_blank` / `_self` / `"Tooltip"` after `href "..."`
  const trailingHrefOpt = /^([\t\r ]*href[\t\r ]+"[^\n"]+")([\t\r ]+)(.+)$/i.exec(rest);
  if (trailingHrefOpt && !/^call\b/i.test(trailingHrefOpt[3].trim())) {
    const extraCol =
      clickMatch[1].length +
      rawIds.length +
      trailingHrefOpt[1].length +
      trailingHrefOpt[2].length +
      1;
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: lineNumber,
      column: extraCol,
      hint: `Gantt 'click ... href' does not accept trailing target or tooltip arguments like '${trailingHrefOpt[3].trim()}'.`,
      suggestion: clampSuggestion(`click ${rawIds} ${trailingHrefOpt[1].trim()}`),
    };
  }

  // Missing `href` keyword (`click a1 "https://..."`)
  const missingHrefKw = /^[\t\r ]*"([^\n"]+)"\s*$/.exec(rest);
  if (missingHrefKw) {
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: lineNumber,
      column: clickMatch[1].length + rawIds.length + 2,
      hint: `Gantt links require the 'href' keyword before the quoted URL (use 'click ${rawIds} href "${missingHrefKw[1]}"').`,
      suggestion: clampSuggestion(`click ${rawIds} href "${missingHrefKw[1]}"`),
    };
  }

  // Flowchart-style bare callback (`click a1 myCallback`) without `call ...()`
  const bareCallback = /^[\t\r ]*([$_a-z][\w$]*)\s*$/i.exec(rest);
  if (bareCallback && !/^(?:href|call)$/i.test(bareCallback[1])) {
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: lineNumber,
      column: clickMatch[1].length + rawIds.length + 2,
      hint: `Gantt callbacks require 'call <name>()' (use 'click ${rawIds} call ${bareCallback[1]}()').`,
      suggestion: clampSuggestion(`click ${rawIds} call ${bareCallback[1]}()`),
    };
  }

  return undefined;
};

const GANTT_MISSING_COLON_DATE_RE =
  /^(?:\d{4}(?:[/-]\d{2}){2}|(?:\d{2}[/-]){2}\d{4}|\d{8}|\d{1,2}:\d{2})$/;
const GANTT_ID_TOKEN_RE = /^[\w-]+$/;

const findTrailingSpaceToken = (
  text: string,
  endIdx: number
): { start: number; end: number; token: string } | undefined => {
  let e = endIdx;
  while (
    e > 0 &&
    (text.charAt(e - 1) === ' ' || text.charAt(e - 1) === '\t' || text.charAt(e - 1) === '\r')
  ) {
    e--;
  }
  if (e === 0) {
    return undefined;
  }
  let s = e;
  while (
    s > 0 &&
    text.charAt(s - 1) !== ' ' &&
    text.charAt(s - 1) !== '\t' &&
    text.charAt(s - 1) !== '\r'
  ) {
    s--;
  }
  return { start: s, end: e, token: text.slice(s, e) };
};

const hasNonWhitespaceBefore = (text: string, idx: number): boolean => {
  for (let i = 0; i < idx; i++) {
    const ch = text.charAt(i);
    if (ch !== ' ' && ch !== '\t' && ch !== '\r') {
      return true;
    }
  }
  return false;
};

/**
 * Strictly O(L) right-to-left scanner that finds where Gantt task metadata begins on a line
 * missing its `:` separator (e.g. `Design API 2026-04-01, 5d` returns the index of `2026-04-01`).
 */
const findGanttMissingColonSplit = (line: string): number | undefined => {
  let end = line.length;
  while (
    end > 0 &&
    (line.charAt(end - 1) === ' ' || line.charAt(end - 1) === '\t' || line.charAt(end - 1) === '\r')
  ) {
    end--;
  }
  if (end === 0) {
    return undefined;
  }

  // Collect at most the 6 rightmost commas in a single reverse scan (strictly O(L))
  const commasDesc: number[] = [];
  for (let i = end - 1; i >= 0; i--) {
    const ch = line.charAt(i);
    if (ch === '#' || ch === ';') {
      return undefined;
    }
    if (ch === ',') {
      commasDesc.push(i);
      if (commasDesc.length === 6) {
        break;
      }
    }
  }

  if (commasDesc.length === 0) {
    const lastTok = findTrailingSpaceToken(line, end);
    if (
      lastTok &&
      GANTT_DURATION_RE.test(lastTok.token) &&
      hasNonWhitespaceBefore(line, lastTok.start)
    ) {
      return lastTok.start;
    }
    return undefined;
  }

  // Rightmost segment (after last comma) must be non-empty
  const lastComma = commasDesc[0];
  const endField = line.slice(lastComma + 1, end).trim();
  if (endField.length === 0) {
    return undefined;
  }

  // Helper: check if the tail of `line[segStart..segEnd]` is a start date or `after <ids>`
  const matchStartTailInSegment = (segStart: number, segEnd: number): number | undefined => {
    const tail = findTrailingSpaceToken(line, segEnd);
    if (!tail || tail.start < segStart) {
      return undefined;
    }
    if (GANTT_MISSING_COLON_DATE_RE.test(tail.token)) {
      return tail.start;
    }
    // Check `after <id1> [<id2> ...]` walking strictly left across space-separated ID tokens
    let cursor = tail.start;
    let idCount = 0;
    let tok: { start: number; end: number; token: string } | undefined = tail;
    while (tok && tok.start >= segStart) {
      if (tok.token === 'after') {
        return idCount > 0 ? tok.start : undefined;
      }
      if (!GANTT_ID_TOKEN_RE.test(tok.token)) {
        return undefined;
      }
      idCount++;
      cursor = tok.start;
      tok = findTrailingSpaceToken(line, cursor);
    }
    return undefined;
  };

  // Segment immediately before last comma (`prevSegStart..lastComma`)
  const prevSegStart = commasDesc.length >= 2 ? commasDesc[1] + 1 : 0;
  const startInPrev = matchStartTailInSegment(prevSegStart, lastComma);
  if (startInPrev !== undefined) {
    // Check if there is title text before `startInPrev` inside this same segment
    const sliceBeforeStart = line.slice(prevSegStart, startInPrev).trim();
    if (sliceBeforeStart.length > 0) {
      return hasNonWhitespaceBefore(line, startInPrev) ? startInPrev : undefined;
    }
    // Otherwise `prevSeg` is PURELY the start token; walk at most 4 earlier comma segments for optional ID + tags
    let candidateStart = startInPrev;
    let consumedId = false;
    for (let k = 1; k < commasDesc.length; k++) {
      const segEnd = commasDesc[k];
      const segStart = k + 1 < commasDesc.length ? commasDesc[k + 1] + 1 : 0;
      const tail = findTrailingSpaceToken(line, segEnd);
      if (!tail || tail.start < segStart) {
        break;
      }
      const isTag = GANTT_EXACT_TASK_TAGS.has(tail.token);
      const isId = !consumedId && !isTag && GANTT_ID_TOKEN_RE.test(tail.token);
      if (!isTag && !isId) {
        break;
      }
      if (isId) {
        consumedId = true;
      }
      candidateStart = tail.start;
      const beforeTail = line.slice(segStart, tail.start).trim();
      if (beforeTail.length > 0) {
        return hasNonWhitespaceBefore(line, candidateStart) ? candidateStart : undefined;
      }
    }
    return hasNonWhitespaceBefore(line, candidateStart) ? candidateStart : undefined;
  }

  // No start date before last comma: support `<title> <tag>, <duration>` (e.g. `Task done, 5d`)
  if (GANTT_DURATION_RE.test(endField)) {
    let candidateStart: number | undefined;
    for (let k = 0; k < commasDesc.length; k++) {
      const segEnd = commasDesc[k];
      const segStart = k + 1 < commasDesc.length ? commasDesc[k + 1] + 1 : 0;
      const tail = findTrailingSpaceToken(line, segEnd);
      if (!tail || tail.start < segStart || !GANTT_EXACT_TASK_TAGS.has(tail.token)) {
        break;
      }
      candidateStart = tail.start;
      const beforeTail = line.slice(segStart, tail.start).trim();
      if (beforeTail.length > 0) {
        return hasNonWhitespaceBefore(line, candidateStart) ? candidateStart : undefined;
      }
    }
    if (candidateStart !== undefined && hasNonWhitespaceBefore(line, candidateStart)) {
      return candidateStart;
    }
  }

  return undefined;
};

const findGanttDirectiveMistake = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  // Standalone directive with `:` or `：` (`section: Phase 1`, `dateFormat： YYYY-MM-DD`)
  const dirColon = buildGanttDirectiveColonDiagnostic(line, lineNumber);
  if (dirColon) {
    return dirColon;
  }

  // Any remaining line with an ASCII `:` is a task line (e.g. `Weekend deploy :a1, ...`), NOT a directive
  if (findGanttMetaColonIndex(line) !== -1) {
    return undefined;
  }

  // Common directive keyword typos (`exclude`, `include`, `date_format`, `accDescription`)
  const typo = GANTT_TYPO_DIRECTIVE_RE.exec(line);
  if (typo && findGanttMissingColonSplit(line) === undefined) {
    const badKw = typo[2];
    const fixedKw = Object.prototype.hasOwnProperty.call(GANTT_DIRECTIVE_TYPOS, badKw.toLowerCase())
      ? GANTT_DIRECTIVE_TYPOS[badKw.toLowerCase()]
      : undefined;
    const rest = typo[4].trim();
    if (fixedKw) {
      return {
        code: 'GANTT_DIRECTIVE_SYNTAX',
        line: lineNumber,
        column: typo[1].length + 1,
        hint: `Unknown Gantt directive '${badKw}'. Did you mean '${fixedKw}'?`,
        suggestion: clampSuggestion(`${fixedKw} ${rest}`),
      };
    }
  }

  // `weekend <bad>` (only `friday` or `saturday` supported by `gantt.jison:87-88`)
  const weekendMatch = GANTT_WEEKEND_LINE_RE.exec(line);
  if (weekendMatch) {
    const val = weekendMatch[2];
    const lower = val.toLowerCase();
    if (lower !== 'friday' && lower !== 'saturday') {
      let suggestion: string | undefined;
      if (lower === 'fri') {
        suggestion = 'weekend friday';
      } else if (lower === 'sat' || lower === 'sunday' || lower === 'sun') {
        suggestion = 'weekend saturday';
      }
      return {
        code: 'GANTT_DIRECTIVE_SYNTAX',
        line: lineNumber,
        column: weekendMatch[1].length + 1,
        hint: `Gantt 'weekend' sets the starting day of a 2-day weekend and only accepts 'friday' (Fri–Sat) or 'saturday' (Sat–Sun), not '${val}'.`,
        suggestion,
      };
    }
  }

  // `weekday <bad>` (requires full English day name)
  const weekdayMatch = GANTT_WEEKDAY_LINE_RE.exec(line);
  if (weekdayMatch) {
    const val = weekdayMatch[2];
    const lower = val.toLowerCase();
    const fullDay = GANTT_WEEKDAY_ABBREVS.get(lower);
    if (
      lower !== 'monday' &&
      lower !== 'tuesday' &&
      lower !== 'wednesday' &&
      lower !== 'thursday' &&
      lower !== 'friday' &&
      lower !== 'saturday' &&
      lower !== 'sunday'
    ) {
      return {
        code: 'GANTT_DIRECTIVE_SYNTAX',
        line: lineNumber,
        column: weekdayMatch[1].length + 1,
        hint: `Gantt 'weekday' requires a full English weekday name ('monday' through 'sunday'), not '${val}'.`,
        suggestion: fullDay ? `weekday ${fullDay}` : undefined,
      };
    }
  }

  // Bare directive missing required value at EOF
  const bareDir = GANTT_BARE_DIRECTIVE_RE.exec(line);
  if (bareDir) {
    return {
      code: 'GANTT_DIRECTIVE_SYNTAX',
      line: lineNumber,
      column: bareDir[1].length + 1,
      hint: `Gantt '${bareDir[2].trim()}' requires a value after it.`,
    };
  }

  return undefined;
};

const findGanttMissingColonMistake = (
  line: string,
  lineNumber: number,
  rawToken: unknown,
  hasPrevTask: boolean,
  lastDateFormat: string
): DiagnosticMistakeMatch | undefined => {
  const effectiveFmt = lastDateFormat.trim() || 'YYYY-MM-DD';
  const trimmed = line.trim();
  if (trimmed.length === 0 || trimmed.startsWith('%%')) {
    return undefined;
  }

  // Empty metadata after `:` (`Design API :`)
  if (rawToken === ':') {
    const colonIdx = findGanttMetaColonIndex(line);
    if (colonIdx > 0) {
      const prefix = line.slice(0, colonIdx);
      const afterColon = line.slice(colonIdx + 1).trim();
      // Trailing `;` or `#` immediately after `:` (`Design API :;`) -> suppress Try
      if (afterColon.startsWith(';') || afterColon.startsWith('#')) {
        return {
          code: 'GANTT_MISSING_COLON',
          line: lineNumber,
          column: colonIdx + 2,
          hint: `Gantt task metadata cannot start with '${afterColon.charAt(0)}' (';' and '#' terminate task metadata). Provide a start date and duration after ':'.`,
        };
      }
      let suggestedMeta: string | undefined;
      if (hasPrevTask) {
        suggestedMeta = '1d';
      } else if (effectiveFmt === 'YYYY-MM-DD') {
        suggestedMeta = '2026-01-01, 3d';
      }
      return {
        code: 'GANTT_MISSING_COLON',
        line: lineNumber,
        column: colonIdx + 1,
        hint: `Gantt task metadata after ':' cannot be empty. Provide a start date and duration (e.g. '${prefix.trim()} :2026-01-01, 3d').`,
        suggestion:
          suggestedMeta !== undefined
            ? buildGatedGanttTaskSuggestion(prefix, suggestedMeta, hasPrevTask, lastDateFormat)
            : undefined,
      };
    }
  }

  // Leading colon (`:a1, 2026-04-01, 5d`)
  if (rawToken === 'taskData' && trimmed.startsWith(':')) {
    const col = line.indexOf(':') + 1;
    return {
      code: 'GANTT_MISSING_COLON',
      line: lineNumber,
      column: col,
      hint: `Gantt tasks require a task name before ':' (e.g. 'Task name ${trimmed}').`,
      suggestion: buildGatedGanttTaskSuggestion(
        'Task name ',
        trimmed.slice(1),
        hasPrevTask,
        lastDateFormat
      ),
    };
  }

  // Bare ISO date (`2026-04-01`)
  if (rawToken === 'date' && /^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return {
      code: 'GANTT_MISSING_COLON',
      line: lineNumber,
      column: line.length - line.trimStart().length + 1,
      hint: `Dates in a Gantt chart must belong to a task line ('Task name :${trimmed}, 3d').`,
      suggestion: buildGatedGanttTaskSuggestion(
        'Task name ',
        `${trimmed}, 3d`,
        hasPrevTask,
        lastDateFormat
      ),
    };
  }

  // Trailing `;` or `#` after valid task metadata or directive (`Design API :a1, 2026-04-01, 5d;`, `dateFormat YYYY-MM-DD;`)
  if (
    !/^\s*(?:title|section|acctitle\s*:|accdescr\s*:)/i.test(line) &&
    (line.includes(';') || line.includes('#'))
  ) {
    const colonIdx = findGanttMetaColonIndex(line);
    const searchFrom = colonIdx !== -1 ? colonIdx + 1 : 0;
    const isTodayMarker = /^\s*todaymarker[\t\r ]+/i.test(line);
    let stopIdx = -1;
    for (let i = searchFrom; i < line.length; i++) {
      const ch = line.charAt(i);
      if (ch === ';' || (!isTodayMarker && ch === '#')) {
        stopIdx = i;
        break;
      }
    }
    if (stopIdx !== -1) {
      const badChar = line.charAt(stopIdx);
      const beforeStop = line.slice(0, stopIdx).trimEnd();
      let suggestion: string | undefined;
      if (colonIdx !== -1) {
        const metaBefore = beforeStop.slice(colonIdx + 1);
        if (metaBefore.trim().length > 0) {
          suggestion = buildGatedGanttTaskSuggestion(
            line.slice(0, colonIdx),
            metaBefore,
            hasPrevTask,
            lastDateFormat
          );
        }
      } else if (
        /^\s*(?:dateformat|axisformat|tickinterval|excludes|includes|todaymarker)[\t\r ]+\S/i.test(
          beforeStop
        )
      ) {
        suggestion = clampSuggestion(beforeStop.trim());
      }
      return {
        code: 'GANTT_MISSING_COLON',
        line: lineNumber,
        column: stopIdx + 1,
        hint: `Gantt statements do not allow '${badChar}' here (use '%%' on its own line for comments, and omit trailing ';').`,
        suggestion,
      };
    }
  }

  // Skip valid non-task directives / click / accDescr lines so prior-line checks never blame them
  if (
    /^\s*(?:gantt(?:\s|$)|inclusiveenddates(?:\s|$)|topaxis(?:\s|$)|(?:dateformat|axisformat|tickinterval|includes|excludes|todaymarker|title|section)[\t\r ]+|acctitle\s*:|accdescr\s*[:{]|weekday[\t\r ]+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s*$|weekend[\t\r ]+(?:friday|saturday)\s*$)/i.test(
      line
    ) ||
    GANTT_CLICK_START_RE.test(line)
  ) {
    return undefined;
  }

  // Missing `:` separator on task line (`Design API 2026-04-01, 5d`) — strictly O(L) linear scan
  if (findGanttMetaColonIndex(line) === -1 && !line.includes('：')) {
    const metaStart = findGanttMissingColonSplit(line);
    if (metaStart !== undefined) {
      const taskTitle = line.slice(0, metaStart);
      const metaText = line.slice(metaStart).trimEnd();
      if (taskTitle.trim().length > 0 && metaText.length > 0) {
        return {
          code: 'GANTT_MISSING_COLON',
          line: lineNumber,
          column: metaStart + 1,
          hint: `Gantt tasks require ':' between the task name and its metadata (e.g. '${taskTitle.trim()} :${metaText}').`,
          suggestion: buildGatedGanttTaskSuggestion(
            taskTitle,
            metaText,
            hasPrevTask,
            lastDateFormat
          ),
        };
      }
    }
    return {
      code: 'GANTT_MISSING_COLON',
      line: lineNumber,
      column: line.length + 1,
      hint: `Gantt tasks require ':' followed by a start date and duration (e.g. '${trimmed} :2026-01-01, 3d').`,
    };
  }

  return undefined;
};

const detectGanttSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  headerIdx: number,
  isGanttEofError: boolean,
  rawGanttToken: unknown,
  ganttExpected: readonly string[] | undefined,
  structure: GanttDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  // Priority 1: Header syntax (`ganttDiagram`, `ganttChart`, `gantt;`, `gantt:`, `gantt：`, `gantt 甘特图`)
  const headerMistake = findGanttHeaderSyntax(rawLines, headerIdx, mappedLine);
  if (headerMistake) {
    return headerMistake;
  }

  // Priority 2: Unclosed `accDescr {` at EOF — yield to Step 8 if standalone full-width `｝` exists
  if (isGanttEofError && structure.unclosedAccDescrLine !== undefined) {
    for (let i = structure.unclosedAccDescrLine; i < rawLines.length; i++) {
      if (GANTT_FULLWIDTH_STANDALONE_CLOSE_BRACE_RE.test(rawLines[i])) {
        return undefined;
      }
    }
    const openLine = rawLines[structure.unclosedAccDescrLine - 1] ?? '';
    const braceCol = openLine.indexOf('{') + 1;
    return {
      code: 'GANTT_DIRECTIVE_SYNTAX',
      line: structure.unclosedAccDescrLine,
      column: braceCol > 0 ? braceCol : 1,
      hint: `Unclosed 'accDescr {' opened on line ${structure.unclosedAccDescrLine}. Add a closing '}' on its own line.`,
      suggestion: '}',
    };
  }

  // Priority 3: Unclosed multi-line `click` lexer states (gated strictly on scanner confirmation)
  if (structure.unclosedClickHrefLine !== undefined) {
    const clickLine = structure.unclosedClickHrefLine;
    const rawLine = rawLines[clickLine - 1] ?? '';
    const quoteCol = rawLine.indexOf('"') + 1;
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: clickLine,
      column: quoteCol > 0 ? quoteCol : 1,
      hint: `Unclosed '"' in Gantt 'click ... href' URL on line ${clickLine}. Close the URL with '"'.`,
    };
  }
  if (structure.unclosedClickCallLine !== undefined) {
    const clickLine = structure.unclosedClickCallLine;
    const rawLine = rawLines[clickLine - 1] ?? '';
    const callIdx = rawLine.toLowerCase().indexOf('call');
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: clickLine,
      column: callIdx !== -1 ? callIdx + 1 : 1,
      hint: `Gantt 'click ... call' requires parentheses after the callback name (e.g. 'click a1 call myCallback()').`,
    };
  }
  if (structure.unclosedClickArgsLine !== undefined) {
    const clickLine = structure.unclosedClickArgsLine;
    const rawLine = rawLines[clickLine - 1] ?? '';
    const openIdx = rawLine.indexOf('(');
    return {
      code: 'GANTT_CLICK_SYNTAX',
      line: clickLine,
      column: openIdx !== -1 ? openIdx + 1 : 1,
      hint: `Unclosed '(' in Gantt 'click ... call' arguments on line ${clickLine}. Close the argument list with ')'.`,
    };
  }

  const targetIdx = Math.max(headerIdx + 1, Math.min(mappedLine - 1, rawLines.length - 1));
  const candidateIndices = targetIdx > headerIdx + 1 ? [targetIdx, targetIdx - 1] : [targetIdx];

  for (const idx of candidateIndices) {
    const ctx = structure.lineContexts[idx];
    if (ctx?.inAccDescr || ctx?.inDirective) {
      continue;
    }
    const line = rawLines[idx] ?? '';
    const lineNumber = idx + 1;

    // Priority 4.1: Click syntax (MUST run before missing-colon!)
    const clickMistake = findGanttClickMistake(line, lineNumber, rawGanttToken, ganttExpected);
    if (clickMistake) {
      return clickMistake;
    }

    // Priority 4.2: Directive syntax (`section:`, `dateFormat：`, typos, `weekend sunday`, `weekday mon`, bare directive)
    const dirMistake = findGanttDirectiveMistake(line, lineNumber);
    if (dirMistake) {
      return dirMistake;
    }

    // Priority 4.3: Missing colon / empty metadata / leading `:` / bare date / trailing `;` or `#`
    const missingColon = findGanttMissingColonMistake(
      line,
      lineNumber,
      rawGanttToken,
      Boolean(ctx?.prevTask),
      structure.lastDateFormat
    );
    if (missingColon) {
      return missingColon;
    }
  }

  return undefined;
};

const GITGRAPH_EXACT_RESERVED_KEYWORDS = new Set([
  'commit',
  'branch',
  'merge',
  'checkout',
  'switch',
  'cherry-pick',
  'gitGraph',
  'LR',
  'TB',
  'BT',
  'NORMAL',
  'REVERSE',
  'HIGHLIGHT',
]);

const GITGRAPH_REF_BASE_RE = /^\w(?:[\w./-]*[\w-])?$/;
const GITGRAPH_VALID_DIGIT_REF_RE = /^[1-9]\.[\w./-]*[\w-]$/;

/**
 * Empirically exact validator matching `@mermaid-js/parser`'s Chevrotain lexer precedence
 * (`REFERENCE`, `INT`, `TITLE`, and exact-case keywords). Returns `true` iff `name` parses
 * cleanly as an unquoted branch/checkout/merge reference in `gitGraph`.
 */
export function isValidUnquotedGitGraphRef(name: string): boolean {
  if (!GITGRAPH_REF_BASE_RE.test(name)) {
    return false;
  }
  if (GITGRAPH_EXACT_RESERVED_KEYWORDS.has(name)) {
    return false;
  }
  if (name.startsWith('title')) {
    return false;
  }
  const first = name.charAt(0);
  if (first >= '0' && first <= '9') {
    return GITGRAPH_VALID_DIGIT_REF_RE.test(name);
  }
  return true;
}

/**
 * Formats a `gitGraph` branch name for safe emission in `Try:` suggestions: emits unquoted
 * when `isValidUnquotedGitGraphRef(name)` is true, otherwise wraps in double quotes with escapes.
 */
export function formatGitGraphBranchRef(name: string): string {
  if (isValidUnquotedGitGraphRef(name)) {
    return name;
  }
  return `"${name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

const unescapeGitGraphString = (rawQuoted: string): string => {
  const quote = rawQuoted.charAt(0);
  const inner = rawQuoted.slice(1, -1);
  if (!inner.includes('\\')) {
    return inner;
  }
  let out = '';
  for (let i = 0; i < inner.length; i++) {
    const ch = inner.charAt(i);
    if (ch === '\\' && i + 1 < inner.length) {
      const next = inner.charAt(i + 1);
      if (next === quote || next === '\\') {
        out += next;
        i++;
        continue;
      }
    }
    out += ch;
  }
  return out;
};

/**
 * Single-pass O(L) tokenizer for a raw `gitGraph` statement line. Skips inline `%%{...}%%`
 * directives, stops at unquoted `%%` comments, and preserves exact 0-based token spans.
 */
export function tokenizeGitGraphLine(
  line: string,
  startOffset = 0
): { tokens: GitGraphToken[]; commentIdx: number; unclosedQuoteIdx: number } {
  const tokens: GitGraphToken[] = [];
  let commentIdx = -1;
  let unclosedQuoteIdx = -1;
  let i = Math.max(0, startOffset);

  while (i < line.length) {
    const ch = line.charAt(i);
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '%' && line.charAt(i + 1) === '%') {
      if (line.charAt(i + 2) === '{') {
        const closeDir = line.indexOf('}%%', i + 3);
        if (closeDir === -1) {
          break;
        }
        i = closeDir + 3;
        continue;
      }
      commentIdx = i;
      break;
    }
    if (ch === '"' || ch === "'") {
      const start = i;
      const quote = ch;
      i++;
      let closed = false;
      while (i < line.length) {
        const c = line.charAt(i);
        if (c === '\\' && i + 1 < line.length) {
          i += 2;
          continue;
        }
        if (c === quote) {
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        unclosedQuoteIdx = start;
        tokens.push({
          raw: line.slice(start),
          value: line.slice(start + 1),
          quoted: true,
          start,
          end: line.length,
        });
        break;
      }
      const raw = line.slice(start, i);
      tokens.push({
        raw,
        value: unescapeGitGraphString(raw),
        quoted: true,
        start,
        end: i,
      });
      continue;
    }
    const start = i;
    while (i < line.length) {
      const c = line.charAt(i);
      if (c === ' ' || c === '\t' || c === '\r' || c === '"' || c === "'") {
        break;
      }
      if (c === '%' && line.charAt(i + 1) === '%') {
        break;
      }
      if (c === ':') {
        i++;
        break;
      }
      i++;
    }
    const raw = line.slice(start, i);
    tokens.push({ raw, value: raw, quoted: false, start, end: i });
  }

  return { tokens, commentIdx, unclosedQuoteIdx };
}

const GITGRAPH_MAIN_BRANCH_QUOTED_RE = /["']?mainBranchName["']?\s*:\s*["']([^\n\r"']+)["']/;
const GITGRAPH_MAIN_BRANCH_YAML_RE = /^\s*["']?mainBranchName["']?\s*:\s*([^\n\r"#'{}]+)/;
const GITGRAPH_HEADER_INLINE_RE = /^\s*gitGraph(?:(?:\s+(?:LR|TB|BT))?\s*:|\s+|$)/;
const GITGRAPH_INT_RE = /^(?:0|[1-9]\d*)$/;

const extractGitGraphMainBranchName = (
  line: string,
  allowUnquotedYaml: boolean
): string | undefined => {
  const quoted = GITGRAPH_MAIN_BRANCH_QUOTED_RE.exec(line);
  if (quoted) {
    const val = quoted[1].trim();
    return val.length > 0 ? val : undefined;
  }
  if (!allowUnquotedYaml) {
    return undefined;
  }
  const unquoted = GITGRAPH_MAIN_BRANCH_YAML_RE.exec(line);
  if (unquoted) {
    const val = unquoted[1].trim();
    return val.length > 0 ? val : undefined;
  }
  return undefined;
};

const parseGitGraphTokensToEvent = (
  tokens: readonly GitGraphToken[],
  lineNumber: number
): GitGraphParsedEvent | undefined => {
  if (tokens.length === 0 || tokens[0].quoted) {
    return undefined;
  }
  const cmd = tokens[0].raw;

  if (cmd === 'commit') {
    let id: string | undefined;
    let hasExplicitId = false;
    let idx = 1;
    while (idx < tokens.length) {
      const tok = tokens[idx];
      if (!tok.quoted && tok.raw === 'id:') {
        const next = tokens[idx + 1];
        if (!next?.quoted) {
          return undefined;
        }
        id = next.value;
        hasExplicitId = true;
        idx += 2;
        continue;
      }
      if (!tok.quoted && (tok.raw === 'msg:' || tok.raw === 'tag:')) {
        const next = tokens[idx + 1];
        if (!next?.quoted) {
          return undefined;
        }
        idx += 2;
        continue;
      }
      if (!tok.quoted && tok.raw === 'type:') {
        const next = tokens[idx + 1];
        if (
          !next ||
          next.quoted ||
          (next.raw !== 'NORMAL' && next.raw !== 'REVERSE' && next.raw !== 'HIGHLIGHT')
        ) {
          return undefined;
        }
        idx += 2;
        continue;
      }
      if (tok.quoted) {
        idx++;
        continue;
      }
      return undefined;
    }
    return { kind: 'commit', line: lineNumber, ...(id !== undefined ? { id } : {}), hasExplicitId };
  }

  if (cmd === 'branch') {
    const nameTok = tokens[1];
    if (!nameTok || (!nameTok.quoted && !isValidUnquotedGitGraphRef(nameTok.raw))) {
      return undefined;
    }
    let order: number | undefined;
    if (tokens.length === 4 && !tokens[2].quoted && tokens[2].raw === 'order:') {
      const ordTok = tokens[3];
      if (ordTok.quoted || !GITGRAPH_INT_RE.test(ordTok.raw)) {
        return undefined;
      }
      order = Number.parseInt(ordTok.raw, 10);
    } else if (tokens.length !== 2) {
      return undefined;
    }
    return {
      kind: 'branch',
      line: lineNumber,
      name: nameTok.value,
      ...(order !== undefined ? { order } : {}),
    };
  }

  if (cmd === 'checkout' || cmd === 'switch') {
    const branchTok = tokens[1];
    if (
      tokens.length !== 2 ||
      !branchTok ||
      (!branchTok.quoted && !isValidUnquotedGitGraphRef(branchTok.raw))
    ) {
      return undefined;
    }
    return { kind: 'checkout', line: lineNumber, branch: branchTok.value };
  }

  if (cmd === 'merge') {
    const branchTok = tokens[1];
    if (!branchTok || (!branchTok.quoted && !isValidUnquotedGitGraphRef(branchTok.raw))) {
      return undefined;
    }
    let id: string | undefined;
    let idx = 2;
    while (idx < tokens.length) {
      const tok = tokens[idx];
      if (!tok.quoted && tok.raw === 'id:') {
        const next = tokens[idx + 1];
        if (!next?.quoted) {
          return undefined;
        }
        id = next.value;
        idx += 2;
        continue;
      }
      if (!tok.quoted && tok.raw === 'tag:') {
        const next = tokens[idx + 1];
        if (!next?.quoted) {
          return undefined;
        }
        idx += 2;
        continue;
      }
      if (!tok.quoted && tok.raw === 'type:') {
        const next = tokens[idx + 1];
        if (
          !next ||
          next.quoted ||
          (next.raw !== 'NORMAL' && next.raw !== 'REVERSE' && next.raw !== 'HIGHLIGHT')
        ) {
          return undefined;
        }
        idx += 2;
        continue;
      }
      return undefined;
    }
    return { kind: 'merge', line: lineNumber, branch: branchTok.value, ...(id ? { id } : {}) };
  }

  if (cmd === 'cherry-pick') {
    let id: string | undefined;
    let parent: string | undefined;
    let idx = 1;
    while (idx < tokens.length) {
      const tok = tokens[idx];
      if (!tok.quoted && tok.raw === 'id:') {
        const next = tokens[idx + 1];
        if (!next?.quoted) {
          return undefined;
        }
        id = next.value;
        idx += 2;
        continue;
      }
      if (!tok.quoted && tok.raw === 'parent:') {
        const next = tokens[idx + 1];
        if (!next?.quoted) {
          return undefined;
        }
        parent = next.value;
        idx += 2;
        continue;
      }
      if (!tok.quoted && tok.raw === 'tag:') {
        const next = tokens[idx + 1];
        if (!next?.quoted) {
          return undefined;
        }
        idx += 2;
        continue;
      }
      return undefined;
    }
    return {
      kind: 'cherry-pick',
      line: lineNumber,
      ...(id !== undefined ? { id } : {}),
      ...(parent !== undefined ? { parent } : {}),
    };
  }

  return undefined;
};

/**
 * Single-pass O(N) structural scanner for Mermaid `gitGraph` diagrams. Extracts configured
 * `mainBranchName` (frontmatter or `%%{init}%%`), tracks O(1)/line `accDescr { ... }` and
 * `%%{ ... }%%` directive contexts, records all declared branch lines, and emits a compact
 * event stream for exact O(N) semantic simulation.
 */
export function scanGitGraphStructure(
  rawLines: readonly string[],
  startLineIndex = 0
): GitGraphDiagramStructure {
  const safeStart = Number.isFinite(startLineIndex)
    ? Math.max(0, Math.min(Math.floor(startLineIndex), rawLines.length))
    : 0;

  let mainBranchName = 'main';
  const lineContexts: GitGraphLineContext[] = [];
  for (let i = 0; i < safeStart; i++) {
    lineContexts.push({ inAccDescr: false, inDirective: false });
    const fmMain = extractGitGraphMainBranchName(rawLines[i], true);
    if (fmMain) {
      mainBranchName = fmMain;
    }
  }

  let inDirective = false;
  let inAccDescr = false;
  let accDescrOpenLine: number | undefined;
  let seenHeader = false;
  const events: GitGraphParsedEvent[] = [];
  const allDeclaredBranches = new Map<string, number>();

  for (let i = safeStart; i < rawLines.length; i++) {
    const line = rawLines[i];
    const lineNumber = i + 1;

    lineContexts.push({ inAccDescr, inDirective });

    let sliceStart = 0;
    if (inDirective) {
      const initMain = extractGitGraphMainBranchName(line, false);
      if (initMain) {
        mainBranchName = initMain;
      }
      const closeDir = line.indexOf('}%%');
      if (closeDir === -1) {
        continue;
      }
      inDirective = false;
      sliceStart = closeDir + 3;
    }

    if (inAccDescr) {
      const closeAcc = line.indexOf('}', sliceStart);
      if (closeAcc === -1) {
        continue;
      }
      inAccDescr = false;
      accDescrOpenLine = undefined;
      sliceStart = closeAcc + 1;
    }

    const segment = sliceStart === 0 ? line : line.slice(sliceStart);
    const segmentTrimStart = segment.trimStart();
    if (segmentTrimStart.startsWith('%%') && !segmentTrimStart.startsWith('%%{')) {
      continue;
    }

    let effective = segment;
    if (segment.includes('%%{')) {
      let cleaned = '';
      let scanPos = 0;
      while (scanPos < segment.length) {
        const openDir = segment.indexOf('%%{', scanPos);
        if (openDir === -1) {
          cleaned += segment.slice(scanPos);
          break;
        }
        const prefix = segment.slice(scanPos, openDir);
        const commentBeforeDir = tokenizeGitGraphLine(prefix).commentIdx;
        if (commentBeforeDir !== -1) {
          cleaned += segment.slice(scanPos);
          break;
        }
        cleaned += prefix;
        const closeDir = segment.indexOf('}%%', openDir + 3);
        const dirText =
          closeDir === -1 ? segment.slice(openDir) : segment.slice(openDir, closeDir + 3);
        const initMain = extractGitGraphMainBranchName(dirText, false);
        if (initMain) {
          mainBranchName = initMain;
        }
        if (closeDir === -1) {
          inDirective = true;
          break;
        }
        scanPos = closeDir + 3;
      }
      effective = cleaned;
    }

    const trimmed = effective.trim();
    if (trimmed.length === 0 || trimmed.startsWith('%%')) {
      continue;
    }

    // Check first non-empty diagram header line (including inline `gitGraph:commit ...` or `gitGraph LR:commit ...`)
    let stmtSlice = effective;
    if (!seenHeader) {
      seenHeader = true;
      const hdrMatch = GITGRAPH_HEADER_INLINE_RE.exec(effective);
      if (!hdrMatch) {
        continue;
      }
      stmtSlice = effective.slice(hdrMatch[0].length);
      const stmtTrimmed = stmtSlice.trim();
      if (stmtTrimmed.length === 0 || stmtTrimmed.startsWith('%%')) {
        continue;
      }
    }

    // Handle `accDescr { ... }` (single-line or multi-line matching `common.langium:14`)
    const accOpen = /^\s*accDescr\s*{/.exec(stmtSlice);
    if (accOpen) {
      if (!stmtSlice.includes('}', accOpen[0].length)) {
        inAccDescr = true;
        accDescrOpenLine = lineNumber;
      }
      continue;
    }

    if (/^\s*(?:title(?:\s|$)|accTitle\s*:|accDescr\s*:)/.test(stmtSlice)) {
      continue;
    }

    const { tokens, unclosedQuoteIdx } = tokenizeGitGraphLine(stmtSlice);
    if (unclosedQuoteIdx !== -1 || tokens.length === 0) {
      continue;
    }
    const event = parseGitGraphTokensToEvent(tokens, lineNumber);
    if (event) {
      events.push(event);
      if (event.kind === 'branch' && !allDeclaredBranches.has(event.name)) {
        allDeclaredBranches.set(event.name, lineNumber);
      }
    }
  }

  return {
    lineContexts,
    mainBranchName,
    events,
    allDeclaredBranches,
    ...(inAccDescr && accDescrOpenLine !== undefined
      ? { unclosedAccDescrLine: accDescrOpenLine }
      : {}),
  };
}

const applyGitGraphEventToSimState = (
  sim: GitGraphSimState,
  event: GitGraphParsedEvent
): boolean => {
  if (event.kind === 'commit') {
    const id = event.id && event.id.length > 0 ? event.id : `${sim.seq}-auto`;
    const parents = sim.headId !== null ? [sim.headId] : [];
    sim.seq++;
    const commit: GitGraphSimCommit = {
      id,
      branch: sim.currBranch,
      parents,
      isMerge: false,
    };
    sim.commits.set(id, commit);
    sim.branches.set(sim.currBranch, id);
    sim.headId = id;
    return true;
  }

  if (event.kind === 'branch') {
    if (sim.branches.has(event.name)) {
      return false;
    }
    sim.branches.set(event.name, sim.headId);
    sim.currBranch = event.name;
    return true;
  }

  if (event.kind === 'checkout') {
    if (!sim.branches.has(event.branch)) {
      return false;
    }
    sim.currBranch = event.branch;
    sim.headId = sim.branches.get(event.branch) ?? null;
    return true;
  }

  if (event.kind === 'merge') {
    const currHeadId = sim.branches.get(sim.currBranch) ?? null;
    const otherHeadId = sim.branches.get(event.branch) ?? null;
    const currCommit = currHeadId ? sim.commits.get(currHeadId) : undefined;
    const otherCommit = otherHeadId ? sim.commits.get(otherHeadId) : undefined;

    if (currCommit && otherCommit && currCommit.branch === event.branch) {
      return false;
    }
    if (sim.currBranch === event.branch) {
      return false;
    }
    if (!currCommit) {
      return false;
    }
    if (!sim.branches.has(event.branch)) {
      return false;
    }
    if (!otherCommit) {
      return false;
    }
    if (currCommit === otherCommit) {
      return false;
    }
    if (event.id && sim.commits.has(event.id)) {
      return false;
    }
    const id = event.id && event.id.length > 0 ? event.id : `${sim.seq}-auto`;
    sim.seq++;
    const mergeCommit: GitGraphSimCommit = {
      id,
      branch: sim.currBranch,
      parents: [currCommit.id, otherCommit.id],
      isMerge: true,
    };
    sim.commits.set(id, mergeCommit);
    sim.branches.set(sim.currBranch, id);
    sim.headId = id;
    return true;
  }

  // cherry-pick
  if (!event.id || !sim.commits.has(event.id)) {
    return false;
  }
  const sourceCommit = sim.commits.get(event.id)!;
  if (event.parent && !sourceCommit.parents.includes(event.parent)) {
    return false;
  }
  if (sourceCommit.isMerge && !event.parent) {
    return false;
  }
  if (sourceCommit.branch === sim.currBranch) {
    return false;
  }
  const currHeadId = sim.branches.get(sim.currBranch) ?? null;
  if (!currHeadId || !sim.commits.has(currHeadId)) {
    return false;
  }
  const id = `${sim.seq}-auto`;
  sim.seq++;
  const cpCommit: GitGraphSimCommit = {
    id,
    branch: sim.currBranch,
    parents: [currHeadId, sourceCommit.id],
    isMerge: false,
  };
  sim.commits.set(id, cpCommit);
  sim.branches.set(sim.currBranch, id);
  sim.headId = id;
  return true;
};

const createInitialGitGraphSimState = (mainBranchName: string): GitGraphSimState => ({
  currBranch: mainBranchName,
  headId: null,
  branches: new Map([[mainBranchName, null]]),
  commits: new Map(),
  seq: 0,
});

/**
 * Replays parsed `gitGraph` events strictly before `targetLine` in O(N) to reconstruct the exact
 * branch heads, active branch, and commit table at `targetLine`.
 */
export function simulateGitGraphStateBefore(
  structure: GitGraphDiagramStructure,
  targetLine: number
): GitGraphSimState {
  const sim = createInitialGitGraphSimState(structure.mainBranchName);
  for (const event of structure.events) {
    if (event.line >= targetLine) {
      break;
    }
    if (!applyGitGraphEventToSimState(sim, event)) {
      break;
    }
  }
  return sim;
}

/**
 * Replays the full `gitGraph` event stream with `targetLine` replaced by `replacementEvent`
 * (or removed if `null`) and returns `true` iff every event — at `targetLine` and all subsequent
 * lines — succeeds without triggering any of `gitGraphAst.ts`'s 16 semantic throws.
 */
export function simulatePatchedGitGraph(
  structure: GitGraphDiagramStructure,
  targetLine: number,
  replacementEvent: GitGraphParsedEvent | null
): boolean {
  const sim = createInitialGitGraphSimState(structure.mainBranchName);
  let inserted = false;
  for (const event of structure.events) {
    if (event.line === targetLine) {
      if (!inserted && replacementEvent !== null) {
        inserted = true;
        if (!applyGitGraphEventToSimState(sim, replacementEvent)) {
          return false;
        }
      }
      continue;
    }
    if (!inserted && event.line > targetLine && replacementEvent !== null) {
      inserted = true;
      if (!applyGitGraphEventToSimState(sim, replacementEvent)) {
        return false;
      }
    }
    if (!applyGitGraphEventToSimState(sim, event)) {
      return false;
    }
  }
  if (!inserted && replacementEvent !== null) {
    return applyGitGraphEventToSimState(sim, replacementEvent);
  }
  return true;
}

const GITGRAPH_MAX_FUZZY_LEN = 64;
const GITGRAPH_MAX_FUZZY_CANDIDATES = 200;
const GITGRAPH_COMMANDS = ['commit', 'branch', 'checkout', 'switch', 'merge', 'cherry-pick'];
const GITGRAPH_COMMAND_SET = new Set(GITGRAPH_COMMANDS);
const GITGRAPH_ATTR_KEYS = new Set(['id', 'msg', 'tag', 'type', 'order', 'parent']);
const GITGRAPH_UNSUPPORTED_GIT_CLI = new Set([
  'tag',
  'revert',
  'reset',
  'rebase',
  'stash',
  'push',
  'pull',
  'fetch',
  'clone',
  'init',
  'add',
  'status',
  'diff',
  'log',
]);

const GITGRAPH_STANDALONE_VALID_HEADER_RE =
  /^\s*gitGraph(?:\s*:|\s+(?:LR|TB|BT)\s*:)?\s*(?:%%.*)?$/;
const GITGRAPH_INLINE_BODY_START_RE =
  /^\s*(?:commit|branch|checkout|switch|merge|cherry-pick|title|accTitle|accDescr)(?=\s|$|["':{‘’“”：｛])/;
const GITGRAPH_VALID_COLON_HEADER_RE = /^\s*gitGraph(?:\s+(LR|TB|BT))?\s*:/;
const GITGRAPH_MISPLACED_DIR_AFTER_COLON_RE =
  /^\s*(?:lr|tb|bt|td|rl)(?:\s*[:：])?(?:\s*[;；])?\s*$/i;
const GITGRAPH_VALID_SKIP_META_RE = /^\s*(?:title(?:\s|$)|accTitle\s*:|accDescr\s*[:{])/;
const GITGRAPH_FW_CMD_START_RE =
  /^\s*(?:commit|branch|checkout|switch|merge|cherry-pick)(?=\s|$|["'‘’“”])/;
const GITGRAPH_FW_HEADER_COLON_RE = /^(\s*gitGraph(?:\s+(?:LR|TB|BT))?\s*)(：)/;
const GITGRAPH_FW_ACC_COLON_RE = /^(\s*(?:accTitle|accDescr)\s*)(：)/;
const GITGRAPH_FW_ACC_OPEN_RE = /^(\s*accDescr\s*)(｛)/;
const GITGRAPH_FW_TITLE_COLON_RE = /^\s*title：/;
const GITGRAPH_FW_STANDALONE_CLOSE_RE = /^(\s*)(｝)\s*$/;

const quoteGitGraphStringValue = (value: string): string | undefined => {
  if (!value.includes('"') && !value.includes('\\')) {
    return `"${value}"`;
  }
  if (!value.includes("'") && !value.includes('\\')) {
    return `'${value}'`;
  }
  return undefined;
};

const matchValidGitGraphInlineHeader = (
  line: string
): { headerLength: number; rest: string } | undefined => {
  const colonHdr = GITGRAPH_VALID_COLON_HEADER_RE.exec(line);
  if (colonHdr) {
    const rest = line.slice(colonHdr[0].length);
    const trimmedRest = rest.trim();
    if (trimmedRest.length === 0 || trimmedRest.startsWith('%%') || /^[;；]+$/.test(trimmedRest)) {
      return undefined;
    }
    // `gitGraph: LR:` / `gitGraph: TB:` is a misplaced colon-before-direction header error, not an inline statement
    if (!colonHdr[1] && GITGRAPH_MISPLACED_DIR_AFTER_COLON_RE.test(trimmedRest)) {
      return undefined;
    }
    // Preserve trailing whitespace after `:` in headerPrefix so reconstructed Try has clean spacing
    let headerLen = colonHdr[0].length;
    while (
      headerLen < line.length &&
      (line.charAt(headerLen) === ' ' || line.charAt(headerLen) === '\t')
    ) {
      headerLen++;
    }
    return { headerLength: headerLen, rest: line.slice(headerLen) };
  }

  const hdrMatch = GITGRAPH_HEADER_INLINE_RE.exec(line);
  if (hdrMatch) {
    const rest = line.slice(hdrMatch[0].length);
    if (rest.trim().length > 0 && GITGRAPH_INLINE_BODY_START_RE.test(rest)) {
      return { headerLength: hdrMatch[0].length, rest };
    }
  }
  return undefined;
};

const stripLeadingGitGraphDirectives = (line: string): { slice: string; offset: number } => {
  let pos = 0;
  while (pos < line.length) {
    while (pos < line.length && (line.charAt(pos) === ' ' || line.charAt(pos) === '\t')) {
      pos++;
    }
    if (line.startsWith('%%{', pos)) {
      const closeDir = line.indexOf('}%%', pos + 3);
      if (closeDir === -1) {
        break;
      }
      pos = closeDir + 3;
      continue;
    }
    break;
  }
  return { slice: line.slice(pos), offset: pos };
};

const extractGitGraphStatementSlice = (
  line: string,
  lineNumber: number,
  headerLine: number
): { text: string; offset: number; headerPrefix: string } => {
  if (lineNumber === headerLine) {
    const { slice: afterDir, offset: dirOffset } = stripLeadingGitGraphDirectives(line);
    const matched = matchValidGitGraphInlineHeader(afterDir);
    if (matched) {
      return {
        text: matched.rest,
        offset: dirOffset + matched.headerLength,
        headerPrefix: afterDir.slice(0, matched.headerLength).trimStart(),
      };
    }
  }
  return { text: line, offset: 0, headerPrefix: '' };
};

const passesGitGraphStatementGate = (
  candidateLine: string,
  structure: GitGraphDiagramStructure,
  lineNumber: number,
  headerLine: number
): boolean => {
  const trimmed = candidateLine.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SUGGESTION_LENGTH) {
    return false;
  }

  let stmtSlice = trimmed;
  if (lineNumber === headerLine) {
    if (GITGRAPH_STANDALONE_VALID_HEADER_RE.test(trimmed)) {
      return true;
    }
    const hdrMatch = GITGRAPH_HEADER_INLINE_RE.exec(trimmed);
    if (!hdrMatch) {
      return false;
    }
    const rest = trimmed.slice(hdrMatch[0].length);
    if (!GITGRAPH_INLINE_BODY_START_RE.test(rest)) {
      return false;
    }
    stmtSlice = rest.trim();
    if (stmtSlice.length === 0 || stmtSlice.startsWith('%%')) {
      return true;
    }
  }

  if (/^(?:title(?:\s|$)|accTitle\s*:|accDescr\s*:)/.test(stmtSlice)) {
    return true;
  }
  if (/^accDescr\s*{/.test(stmtSlice)) {
    return /^accDescr\s*{[^}]*}\s*(?:%%.*)?$/.test(stmtSlice);
  }

  const { tokens, unclosedQuoteIdx } = tokenizeGitGraphLine(stmtSlice);
  if (unclosedQuoteIdx !== -1 || tokens.length === 0) {
    return false;
  }
  const event = parseGitGraphTokensToEvent(tokens, lineNumber);
  if (!event) {
    return false;
  }
  return simulatePatchedGitGraph(structure, lineNumber, event);
};

const formatGitGraphSuggestion = (
  candidateLine: string,
  structure: GitGraphDiagramStructure,
  lineNumber: number,
  headerLine: number
): string | undefined => {
  const trimmed = candidateLine.trim();
  return passesGitGraphStatementGate(trimmed, structure, lineNumber, headerLine)
    ? trimmed
    : undefined;
};

const findClosestGitGraphName = (
  target: string,
  candidates: Iterable<string>
): string | undefined => {
  if (target.length === 0 || target.length > GITGRAPH_MAX_FUZZY_LEN) {
    return undefined;
  }
  const targetLower = target.toLowerCase();
  const validCandidates: string[] = [];
  let checked = 0;

  for (const candidate of candidates) {
    if (checked >= GITGRAPH_MAX_FUZZY_CANDIDATES) {
      break;
    }
    checked++;
    if (
      candidate.length === 0 ||
      candidate.length > GITGRAPH_MAX_FUZZY_LEN ||
      candidate === target
    ) {
      continue;
    }
    if (candidate.toLowerCase() === targetLower) {
      return candidate;
    }
    validCandidates.push(candidate);
  }

  if (target.length < 3) {
    return undefined;
  }

  let best: string | undefined;
  let bestDist = 3;
  let bestCount = 0;
  for (const candidate of validCandidates) {
    const minLen = Math.min(target.length, candidate.length);
    const maxDist = minLen <= 4 ? 1 : 2;
    if (Math.abs(target.length - candidate.length) > maxDist) {
      continue;
    }
    const dist = levenshteinDistance(targetLower, candidate.toLowerCase());
    if (dist <= maxDist) {
      if (dist < bestDist) {
        bestDist = dist;
        best = candidate;
        bestCount = 1;
      } else if (dist === bestDist) {
        bestCount++;
      }
    }
  }
  return bestCount === 1 ? best : undefined;
};

const collectExplicitCommitIdsBefore = (
  structure: GitGraphDiagramStructure,
  targetLine: number
): Set<string> => {
  const ids = new Set<string>();
  for (const event of structure.events) {
    if (event.line >= targetLine) {
      break;
    }
    if (event.kind === 'commit' && event.hasExplicitId && event.id) {
      ids.add(event.id);
    } else if (event.kind === 'merge' && event.id) {
      ids.add(event.id);
    }
  }
  return ids;
};

const isGitGraphAttrKeyBeforeFullwidthColon = (
  line: string,
  colonIdx: number,
  stmtStart: number
): boolean => {
  for (const key of GITGRAPH_ATTR_KEYS) {
    const start = colonIdx - key.length;
    if (start < stmtStart) {
      continue;
    }
    if (!line.startsWith(key, start)) {
      continue;
    }
    if (start === stmtStart) {
      return true;
    }
    const before = line.charAt(start - 1);
    if (
      before === ' ' ||
      before === '\t' ||
      before === '"' ||
      before === "'" ||
      before === '”' ||
      before === '’'
    ) {
      return true;
    }
  }
  return false;
};

const scanGitGraphLineForFullwidth = (
  line: string,
  lineNumber: number,
  headerLine: number,
  structure: GitGraphDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  if (isCommentRawLine(line)) {
    return undefined;
  }
  const ctx = structure.lineContexts[lineNumber - 1];
  if (ctx?.inDirective) {
    return undefined;
  }

  // Inside an open `accDescr { ... }` block: only flag standalone `｝` if block is unclosed
  if (ctx?.inAccDescr) {
    if (structure.unclosedAccDescrLine !== undefined) {
      const closeMatch = GITGRAPH_FW_STANDALONE_CLOSE_RE.exec(line);
      if (closeMatch) {
        const col = closeMatch[1].length + 1;
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: col,
          hint: `Full-width punctuation detected outside quotes:\n  line ${lineNumber}, col ${col}: full-width '｝' -> use '}'`,
          suggestion: '}',
        };
      }
    }
    return undefined;
  }

  const issues: { column: number; token: string; ascii: string }[] = [];
  let totalIssues = 0;
  let corrected = '';
  let copiedFrom = 0;
  const buildCorrected = line.length <= MAX_SUGGESTION_LENGTH;
  const recordIssue = (idx: number, token: string, ascii: string): void => {
    totalIssues++;
    if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
      issues.push({ column: idx + 1, token, ascii });
    }
    if (buildCorrected) {
      corrected += line.slice(copiedFrom, idx) + ascii;
      copiedFrom = idx + token.length;
    }
  };
  const finalize = (gated: boolean): DiagnosticMistakeMatch | undefined => {
    if (issues.length === 0) {
      return undefined;
    }
    const issueLines = issues.map(
      (issue) =>
        `  line ${lineNumber}, col ${issue.column}: full-width '${issue.token}' -> use '${issue.ascii}'`
    );
    if (totalIssues > issues.length) {
      issueLines.push(`  ... and ${totalIssues - issues.length} more on line ${lineNumber}`);
    }
    let suggestion: string | undefined;
    if (buildCorrected) {
      const rawCandidate = (corrected + line.slice(copiedFrom)).trim();
      suggestion = gated
        ? formatGitGraphSuggestion(rawCandidate, structure, lineNumber, headerLine)
        : rawCandidate;
    }
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: issues[0].column,
      hint: `Full-width punctuation detected outside quotes:\n${issueLines.join('\n')}`,
      suggestion,
    };
  };

  // Skip leading inline `%%{...}%%` directives when determining statement start
  let scanStart = 0;
  while (scanStart < line.length) {
    while (
      scanStart < line.length &&
      (line.charAt(scanStart) === ' ' || line.charAt(scanStart) === '\t')
    ) {
      scanStart++;
    }
    if (line.startsWith('%%{', scanStart)) {
      const closeDir = line.indexOf('}%%', scanStart + 3);
      if (closeDir === -1) {
        return undefined;
      }
      scanStart = closeDir + 3;
      continue;
    }
    break;
  }

  let stmtStart = scanStart;
  if (lineNumber === headerLine) {
    const restLine = line.slice(scanStart);
    const fwHeaderMatch = GITGRAPH_FW_HEADER_COLON_RE.exec(restLine);
    if (fwHeaderMatch) {
      const colonIdx = scanStart + fwHeaderMatch[1].length;
      recordIssue(colonIdx, '：', ':');
      stmtStart = colonIdx + 1;
      const afterColon = line.slice(stmtStart).trim();
      if (afterColon.length === 0 || afterColon.startsWith('%%')) {
        return finalize(true);
      }
    } else {
      const matched = matchValidGitGraphInlineHeader(restLine);
      if (!matched) {
        return undefined;
      }
      stmtStart = scanStart + matched.headerLength;
    }
  }

  const stmtSlice = line.slice(stmtStart);
  if (GITGRAPH_VALID_SKIP_META_RE.test(stmtSlice)) {
    return issues.length > 0 ? finalize(true) : undefined;
  }
  if (GITGRAPH_FW_TITLE_COLON_RE.test(stmtSlice)) {
    return issues.length > 0 ? finalize(true) : undefined;
  }

  // `accTitle：` / `accDescr：` -> replace delimiter `：` -> `:` and preserve CJK text after it
  const accColonMatch = GITGRAPH_FW_ACC_COLON_RE.exec(stmtSlice);
  if (accColonMatch) {
    recordIssue(stmtStart + accColonMatch[1].length, '：', ':');
    return finalize(true);
  }

  // `accDescr ｛ ... ｝` -> replace `｛` -> `{` (and same-line closing `｝` -> `}` before trailing `%%` if present)
  const accOpenMatch = GITGRAPH_FW_ACC_OPEN_RE.exec(stmtSlice);
  if (accOpenMatch) {
    const openIdx = stmtStart + accOpenMatch[1].length;
    recordIssue(openIdx, '｛', '{');
    const commentPos = line.indexOf('%%', openIdx + 1);
    const searchLimit = commentPos === -1 ? line.length : commentPos;
    const closeAsciiIdx = line.indexOf('}', openIdx + 1);
    if (closeAsciiIdx === -1 || closeAsciiIdx >= searchLimit) {
      const closeFwIdx = line.lastIndexOf('｝', searchLimit - 1);
      if (closeFwIdx > openIdx) {
        recordIssue(closeFwIdx, '｝', '}');
      }
    }
    return finalize(true);
  }

  if (!GITGRAPH_FW_CMD_START_RE.test(stmtSlice)) {
    return issues.length > 0 ? finalize(true) : undefined;
  }

  const lastFwDoubleClose = line.lastIndexOf('”');
  const lastFwSingleClose = line.lastIndexOf('’');
  const lastAsciiDouble = line.lastIndexOf('"');
  const lastAsciiSingle = line.lastIndexOf("'");
  let inAsciiDouble = false;
  let inAsciiSingle = false;
  let inFwDouble = false;
  let inFwSingle = false;

  for (let i = stmtStart; i < line.length; i++) {
    const ch = line.charAt(i);
    if (inAsciiDouble) {
      if (ch === '\\' && i + 1 < line.length) {
        i++;
        continue;
      }
      if (ch === '"') {
        inAsciiDouble = false;
      }
      continue;
    }
    if (inAsciiSingle) {
      if (ch === '\\' && i + 1 < line.length) {
        i++;
        continue;
      }
      if (ch === "'") {
        inAsciiSingle = false;
      }
      continue;
    }
    if (inFwDouble) {
      if (ch === '”') {
        recordIssue(i, '”', '"');
        inFwDouble = false;
      } else if (ch === '"') {
        inFwDouble = false;
      }
      continue;
    }
    if (inFwSingle) {
      if (ch === '’') {
        recordIssue(i, '’', "'");
        inFwSingle = false;
      } else if (ch === "'") {
        inFwSingle = false;
      }
      continue;
    }

    if (ch === '%' && line.charAt(i + 1) === '%') {
      if (line.charAt(i + 2) === '{') {
        const closeDir = line.indexOf('}%%', i + 3);
        if (closeDir !== -1) {
          i = closeDir + 2;
          continue;
        }
      }
      break;
    }

    if (ch === '"') {
      inAsciiDouble = true;
      continue;
    }
    if (ch === "'") {
      inAsciiSingle = true;
      continue;
    }
    if (ch === '“') {
      recordIssue(i, '“', '"');
      if (lastFwDoubleClose > i || lastAsciiDouble > i) {
        inFwDouble = true;
      }
      continue;
    }
    if (ch === '”') {
      recordIssue(i, '”', '"');
      continue;
    }
    if (ch === '‘') {
      recordIssue(i, '‘', "'");
      if (lastFwSingleClose > i || lastAsciiSingle > i) {
        inFwSingle = true;
      }
      continue;
    }
    if (ch === '’') {
      recordIssue(i, '’', "'");
      continue;
    }
    if (ch === '：' && isGitGraphAttrKeyBeforeFullwidthColon(line, i, stmtStart)) {
      recordIssue(i, '：', ':');
    }
  }

  return finalize(true);
};

const detectGitGraphDomainErrors = (
  message: string,
  rawLines: readonly string[],
  mappedLine: number,
  headerIdx: number,
  structure: GitGraphDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const headerLine = headerIdx + 1;
  const lineIdx = Math.max(headerIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  const lineNumber = lineIdx + 1;
  const rawLine = rawLines[lineIdx] ?? '';
  const {
    text: stmtSlice,
    offset,
    headerPrefix,
  } = extractGitGraphStatementSlice(rawLine, lineNumber, headerLine);
  const { tokens, commentIdx } = tokenizeGitGraphLine(stmtSlice);
  const trailingComment = commentIdx !== -1 ? ` ${stmtSlice.slice(commentIdx)}` : '';
  const cmdTok = tokens[0];
  const argTok = tokens[1];
  const cmdCol = cmdTok ? offset + cmdTok.start + 1 : 1;
  const argCol = argTok ? offset + argTok.start + 1 : cmdCol;

  const findAttrValTok = (attrKey: string): GitGraphToken | undefined => {
    for (let i = 1; i < tokens.length - 1; i++) {
      if (!tokens[i].quoted && tokens[i].raw === attrKey) {
        return tokens[i + 1];
      }
    }
    return undefined;
  };

  // 1. Checkout / switch unknown branch (gitGraphAst.ts:372)
  if (message.includes('Trying to checkout branch which is not yet created')) {
    const cmd =
      cmdTok && !cmdTok.quoted && (cmdTok.raw === 'checkout' || cmdTok.raw === 'switch')
        ? cmdTok.raw
        : 'checkout';
    const targetName = argTok?.value ?? '';
    const sim = simulateGitGraphStateBefore(structure, lineNumber);
    const laterDeclLine = targetName ? structure.allDeclaredBranches.get(targetName) : undefined;
    if (laterDeclLine !== undefined && laterDeclLine > lineNumber) {
      return {
        code: 'GIT_BRANCH_STATE_ERROR',
        line: lineNumber,
        column: argCol,
        hint: `Branch '${targetName}' has not been created yet at line ${lineNumber} (it is declared later on line ${laterDeclLine}). Declare 'branch ${formatGitGraphBranchRef(targetName)}' before running '${cmd}'.`,
      };
    }
    const closest = targetName
      ? findClosestGitGraphName(targetName, sim.branches.keys())
      : undefined;
    if (closest) {
      const candidate = `${headerPrefix}${cmd} ${formatGitGraphBranchRef(closest)}${trailingComment}`;
      return {
        code: 'GIT_BRANCH_STATE_ERROR',
        line: lineNumber,
        column: argCol,
        hint: `Branch '${targetName}' has not been created yet. Did you mean '${closest}'?`,
        suggestion: formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine),
      };
    }
    return {
      code: 'GIT_BRANCH_STATE_ERROR',
      line: lineNumber,
      column: argCol,
      hint: targetName
        ? `Branch '${targetName}' has not been created yet. Declare it first with 'branch ${formatGitGraphBranchRef(targetName)}' before running '${cmd}'.`
        : "Cannot switch to a branch that has not been created yet. Declare it first with 'branch <name>'.",
    };
  }

  // 2. Duplicate branch (gitGraphAst.ts:141)
  if (message.includes('Trying to create an existing branch')) {
    const targetName = argTok?.value ?? '';
    const prevLine = targetName ? structure.allDeclaredBranches.get(targetName) : undefined;
    const where =
      prevLine !== undefined && prevLine < lineNumber
        ? `was already declared on line ${prevLine}`
        : 'already exists (default main branch)';
    const hasOrder = tokens.some((t) => !t.quoted && t.raw === 'order:');
    const suggestion =
      targetName && !hasOrder
        ? formatGitGraphSuggestion(
            `${headerPrefix}checkout ${formatGitGraphBranchRef(targetName)}${trailingComment}`,
            structure,
            lineNumber,
            headerLine
          )
        : undefined;
    return {
      code: 'GIT_BRANCH_STATE_ERROR',
      line: lineNumber,
      column: argCol,
      hint: targetName
        ? `Branch '${targetName}' ${where}. Use a unique branch name or switch to it with 'checkout ${formatGitGraphBranchRef(targetName)}'.`
        : "Branch already exists. Use a unique branch name or switch to it with 'checkout <name>'.",
      suggestion,
    };
  }

  // 3. Merge unknown branch (gitGraphAst.ts:194)
  if (message.includes('Branch to be merged') && message.includes('does not exist')) {
    const targetName = argTok?.value ?? '';
    const sim = simulateGitGraphStateBefore(structure, lineNumber);
    const laterDeclLine = targetName ? structure.allDeclaredBranches.get(targetName) : undefined;
    if (laterDeclLine !== undefined && laterDeclLine > lineNumber) {
      return {
        code: 'GIT_BRANCH_STATE_ERROR',
        line: lineNumber,
        column: argCol,
        hint: `Cannot merge branch '${targetName}' at line ${lineNumber} because it is not created until line ${laterDeclLine}. Declare 'branch ${formatGitGraphBranchRef(targetName)}' and add a commit before merging it.`,
      };
    }
    const otherBranches = [...sim.branches.keys()].filter((b) => b !== sim.currBranch);
    const closest = targetName ? findClosestGitGraphName(targetName, otherBranches) : undefined;
    if (closest && argTok) {
      const restAfterBranch = stmtSlice.slice(argTok.end);
      const candidate = `${headerPrefix}merge ${formatGitGraphBranchRef(closest)}${restAfterBranch}`;
      return {
        code: 'GIT_BRANCH_STATE_ERROR',
        line: lineNumber,
        column: argCol,
        hint: `Cannot merge branch '${targetName}' because it does not exist. Did you mean '${closest}'?`,
        suggestion: formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine),
      };
    }
    return {
      code: 'GIT_BRANCH_STATE_ERROR',
      line: lineNumber,
      column: argCol,
      hint: targetName
        ? `Cannot merge branch '${targetName}' because it does not exist. Declare it with 'branch ${formatGitGraphBranchRef(targetName)}' and add a commit first.`
        : "Cannot merge a branch that does not exist. Declare the branch with 'branch <name>' and add a commit first.",
    };
  }

  // 4. Merge self (gitGraphAst.ts:171, 174)
  if (
    /Cannot merge branch '.*' into itself\./.test(message) ||
    message.includes('Cannot merge a branch to itself')
  ) {
    const targetName = argTok?.value ?? '';
    const sim = simulateGitGraphStateBefore(structure, lineNumber);
    const isInheritedParent = targetName.length > 0 && sim.currBranch !== targetName;
    return {
      code: 'GIT_BRANCH_STATE_ERROR',
      line: lineNumber,
      column: argCol,
      hint: isInheritedParent
        ? `Branch '${sim.currBranch}' has no new commits diverging from '${targetName}' yet. Add a 'commit' on '${sim.currBranch}' before merging '${targetName}'.`
        : `Cannot merge branch '${targetName || sim.currBranch}' into itself. Switch to another branch with 'checkout <other>' before merging.`,
    };
  }

  // 5. Merge current branch has no commits (gitGraphAst.ts:183)
  if (
    message.includes('Incorrect usage of "merge"') &&
    /Current branch \(.*?\)\s*has no commits/.test(message)
  ) {
    const sim = simulateGitGraphStateBefore(structure, lineNumber);
    return {
      code: 'GIT_BRANCH_STATE_ERROR',
      line: lineNumber,
      column: cmdCol,
      hint: `Current branch '${sim.currBranch}' has no commits yet. Add at least one 'commit' before running 'merge'.`,
    };
  }

  // 6. Merge target branch has no commits (gitGraphAst.ts:205)
  if (message.includes('Branch to be merged') && message.includes('has no commits')) {
    const targetName = argTok?.value ?? '';
    return {
      code: 'GIT_BRANCH_STATE_ERROR',
      line: lineNumber,
      column: argCol,
      hint: targetName
        ? `Branch '${targetName}' has no commits yet. Switch to '${targetName}' and add a 'commit' before merging it.`
        : "The target branch has no commits yet. Add at least one 'commit' on it before merging.",
    };
  }

  // 7. Merge both branches have same head (gitGraphAst.ts:216)
  if (message.includes('Both branches have same head')) {
    const targetName = argTok?.value ?? '';
    const sim = simulateGitGraphStateBefore(structure, lineNumber);
    return {
      code: 'GIT_BRANCH_STATE_ERROR',
      line: lineNumber,
      column: argCol,
      hint: targetName
        ? `Branch '${targetName}' and current branch '${sim.currBranch}' point to the same commit. Add a new 'commit' on '${targetName}' or '${sim.currBranch}' before merging.`
        : "Both branches point to the same commit. Add a new 'commit' on one of the branches before merging.",
    };
  }

  // 8. Merge duplicate custom id (gitGraphAst.ts:225)
  if (
    message.includes('Incorrect usage of "merge"') &&
    message.includes('already exists, use different custom id')
  ) {
    const idValTok = findAttrValTok('id:');
    const idCol = idValTok ? offset + idValTok.start + 1 : cmdCol;
    const idVal = idValTok?.value ?? '';
    return {
      code: 'GIT_BRANCH_STATE_ERROR',
      line: lineNumber,
      column: idCol,
      hint: idVal
        ? `A commit with id '${idVal}' already exists. Choose a unique 'id: "..."' for this merge commit.`
        : "A commit with this custom 'id:' already exists. Choose a unique 'id: \"...\"' for this merge commit.",
    };
  }

  // 9. Cherry-pick bare or unknown source commit id (gitGraphAst.ts:276, 289)
  if (message.includes('Source commit id should exist and provided')) {
    const idValTok = findAttrValTok('id:');
    if (!idValTok) {
      return {
        code: 'GIT_CHERRYPICK_ERROR',
        line: lineNumber,
        column: cmdCol,
        hint: "'cherry-pick' requires an existing commit ID via 'id: \"<commitId>\"'.",
      };
    }
    const idCol = offset + idValTok.start + 1;
    const targetId = idValTok.value;
    const sim = simulateGitGraphStateBefore(structure, lineNumber);
    const explicitIds = collectExplicitCommitIdsBefore(structure, lineNumber);
    const otherBranchIds: string[] = [];
    for (const id of explicitIds) {
      const commit = sim.commits.get(id);
      if (commit && commit.branch !== sim.currBranch) {
        otherBranchIds.push(id);
      }
    }
    const closest = findClosestGitGraphName(targetId, otherBranchIds);
    if (closest) {
      const quotedClosest = quoteGitGraphStringValue(closest);
      const suggestion = quotedClosest
        ? formatGitGraphSuggestion(
            `${headerPrefix}${stmtSlice.slice(0, idValTok.start)}${quotedClosest}${stmtSlice.slice(idValTok.end)}`,
            structure,
            lineNumber,
            headerLine
          )
        : undefined;
      return {
        code: 'GIT_CHERRYPICK_ERROR',
        line: lineNumber,
        column: idCol,
        hint: `Commit id '${targetId}' does not exist. Did you mean '${closest}'?`,
        suggestion,
      };
    }
    return {
      code: 'GIT_CHERRYPICK_ERROR',
      line: lineNumber,
      column: idCol,
      hint: `Commit id '${targetId}' was not found before line ${lineNumber}. Declare a commit with 'commit id: "${targetId}"' on another branch first.`,
    };
  }

  // 10. Cherry-pick merge commit missing `parent:` (gitGraphAst.ts:302)
  if (message.includes('an immediate parent commit must be specified')) {
    const idValTok = findAttrValTok('id:');
    const idCol = idValTok ? offset + idValTok.start + 1 : cmdCol;
    const sourceId = idValTok?.value ?? '';
    const sim = simulateGitGraphStateBefore(structure, lineNumber);
    const explicitIds = collectExplicitCommitIdsBefore(structure, lineNumber);
    const sourceCommit = sourceId ? sim.commits.get(sourceId) : undefined;
    const explicitParents = sourceCommit
      ? sourceCommit.parents.filter((p) => explicitIds.has(p))
      : [];
    let suggestion: string | undefined;
    if (explicitParents.length > 0) {
      const quotedParent = quoteGitGraphStringValue(explicitParents[0]);
      if (quotedParent) {
        const codePart = (commentIdx === -1 ? stmtSlice : stmtSlice.slice(0, commentIdx)).trimEnd();
        const candidate = `${headerPrefix}${codePart} parent: ${quotedParent}${trailingComment}`;
        suggestion = formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine);
      }
    }
    const parentList =
      explicitParents.length > 0
        ? ` (valid parents: ${explicitParents.map((p) => `'${p}'`).join(', ')})`
        : '';
    return {
      code: 'GIT_CHERRYPICK_ERROR',
      line: lineNumber,
      column: idCol,
      hint: `Cherry-picking merge commit '${sourceId}' requires specifying an immediate parent via 'parent: "<parentId>"'${parentList}.`,
      suggestion,
    };
  }

  // 11. Cherry-pick invalid `parent:` (gitGraphAst.ts:295)
  if (message.includes('not an immediate parent of the cherry-picked commit')) {
    const idValTok = findAttrValTok('id:');
    const parentValTok = findAttrValTok('parent:');
    const parentCol = parentValTok ? offset + parentValTok.start + 1 : cmdCol;
    const sourceId = idValTok?.value ?? '';
    const badParent = parentValTok?.value ?? '';
    const sim = simulateGitGraphStateBefore(structure, lineNumber);
    const explicitIds = collectExplicitCommitIdsBefore(structure, lineNumber);
    const sourceCommit = sourceId ? sim.commits.get(sourceId) : undefined;
    const explicitParents = sourceCommit
      ? sourceCommit.parents.filter((p) => explicitIds.has(p))
      : [];
    let chosenParent: string | undefined;
    if (explicitParents.length === 1) {
      chosenParent = explicitParents[0];
    } else if (explicitParents.length > 1 && badParent) {
      chosenParent = findClosestGitGraphName(badParent, explicitParents);
    }
    let suggestion: string | undefined;
    if (chosenParent && parentValTok) {
      const quotedParent = quoteGitGraphStringValue(chosenParent);
      if (quotedParent) {
        const candidate = `${headerPrefix}${stmtSlice.slice(0, parentValTok.start)}${quotedParent}${stmtSlice.slice(parentValTok.end)}`;
        suggestion = formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine);
      }
    }
    const parentList =
      explicitParents.length > 0
        ? ` Valid immediate parents: ${explicitParents.map((p) => `'${p}'`).join(', ')}.`
        : '';
    return {
      code: 'GIT_CHERRYPICK_ERROR',
      line: lineNumber,
      column: parentCol,
      hint: `Specified parent '${badParent}' is not an immediate parent of commit '${sourceId}'.${parentList}`,
      suggestion,
    };
  }

  // 12. Cherry-pick source commit already on current branch (gitGraphAst.ts:311)
  if (message.includes('Source commit is already on current branch')) {
    const idValTok = findAttrValTok('id:');
    const idCol = idValTok ? offset + idValTok.start + 1 : cmdCol;
    const sourceId = idValTok?.value ?? '';
    const sim = simulateGitGraphStateBefore(structure, lineNumber);
    return {
      code: 'GIT_CHERRYPICK_ERROR',
      line: lineNumber,
      column: idCol,
      hint: sourceId
        ? `Commit '${sourceId}' is already on the current branch '${sim.currBranch}'. Switch to a different branch with 'checkout <branch>' before cherry-picking it.`
        : `The source commit is already on the current branch '${sim.currBranch}'. Switch to another branch first.`,
    };
  }

  // 13. Cherry-pick current branch has no commits (gitGraphAst.ts:323, 336)
  if (
    message.includes('Incorrect usage of "cherry-pick"') &&
    /Current branch \(.*?\)\s*has no commits/.test(message)
  ) {
    const sim = simulateGitGraphStateBefore(structure, lineNumber);
    return {
      code: 'GIT_CHERRYPICK_ERROR',
      line: lineNumber,
      column: cmdCol,
      hint: `Current branch '${sim.currBranch}' has no commits yet. Add a 'commit' on '${sim.currBranch}' before running 'cherry-pick'.`,
    };
  }

  return undefined;
};

const findGitGraphHeaderMistake = (
  rawLines: readonly string[],
  headerIdx: number
): DiagnosticMistakeMatch | undefined => {
  const rawLine = rawLines[headerIdx] ?? '';
  const lineNumber = headerIdx + 1;
  const { slice: afterDir, offset } = stripLeadingGitGraphDirectives(rawLine);
  const { commentIdx } = tokenizeGitGraphLine(afterDir);
  const codePart = (commentIdx === -1 ? afterDir : afterDir.slice(0, commentIdx)).trimEnd();
  const commentPart = commentIdx === -1 ? '' : ` ${afterDir.slice(commentIdx)}`;

  // Valid headers (including inline statements/titles/directions with colon) -> no header error!
  if (GITGRAPH_STANDALONE_VALID_HEADER_RE.test(codePart)) {
    return undefined;
  }
  if (matchValidGitGraphInlineHeader(codePart)) {
    return undefined;
  }

  // 1. Missing trailing colon on valid uppercase direction: `gitGraph LR` / `TB` / `BT`
  const missingColon = /^(\s*gitGraph\s+)(LR|TB|BT)$/.exec(codePart);
  if (missingColon) {
    const dir = missingColon[2];
    return {
      code: 'GIT_HEADER_SYNTAX',
      line: lineNumber,
      column: offset + missingColon[1].length + 1,
      hint: `Direction '${dir}' in 'gitGraph' requires a trailing colon ':'. Did you mean 'gitGraph ${dir}:'?`,
      suggestion: `gitGraph ${dir}:${commentPart}`,
    };
  }

  // 2. Colon before direction: `gitGraph: LR:` / `gitGraph: LR` / `gitGraph: LR:;`
  const codeNoTrailingSemi =
    codePart.endsWith(';') || codePart.endsWith('；') ? codePart.slice(0, -1).trimEnd() : codePart;
  const colonBeforeDir = /^(\s*gitgraph\s*)([:：]\s*)(lr|tb|bt|td|rl)(?:\s*[:：])?$/i.exec(
    codeNoTrailingSemi
  );
  if (colonBeforeDir) {
    const rawDir = colonBeforeDir[3].toUpperCase();
    const col = offset + colonBeforeDir[1].length + 1;
    if (rawDir === 'RL') {
      return {
        code: 'GIT_HEADER_SYNTAX',
        line: lineNumber,
        column: col,
        hint: "'gitGraph' does not support right-to-left ('RL') direction, and the colon goes after the direction (e.g. 'gitGraph LR:', 'gitGraph TB:', or 'gitGraph BT:').",
      };
    }
    const dir = rawDir === 'TD' ? 'TB' : rawDir;
    return {
      code: 'GIT_HEADER_SYNTAX',
      line: lineNumber,
      column: col,
      hint: `Place the colon after the direction in 'gitGraph' headers. Did you mean 'gitGraph ${dir}:'?`,
      suggestion: `gitGraph ${dir}:${commentPart}`,
    };
  }

  // 3. Unsupported direction `RL` or `TD` (`gitGraph RL:`, `gitGraph TD:`)
  const badDir = /^(\s*gitgraph\s+)(rl|td)(?:\s*[:：])?$/i.exec(codePart);
  if (badDir) {
    const rawDir = badDir[2].toUpperCase();
    const col = offset + badDir[1].length + 1;
    if (rawDir === 'RL') {
      return {
        code: 'GIT_HEADER_SYNTAX',
        line: lineNumber,
        column: col,
        hint: "'gitGraph' does not support right-to-left ('RL') direction. Supported directions are 'LR:', 'TB:', and 'BT:'.",
      };
    }
    return {
      code: 'GIT_HEADER_SYNTAX',
      line: lineNumber,
      column: col,
      hint: "'gitGraph' uses 'TB:' (top-to-bottom) instead of 'TD'. Did you mean 'gitGraph TB:'?",
      suggestion: `gitGraph TB:${commentPart}`,
    };
  }

  // 4. Lowercase / mixed-case direction (`gitGraph lr:`, `gitGraph lr`, `gitGraph lr：`)
  const lowerDir = /^(\s*gitgraph\s+)(lr|tb|bt)(?:\s*[:：])?$/i.exec(codePart);
  if (lowerDir) {
    const dir = lowerDir[2].toUpperCase();
    return {
      code: 'GIT_HEADER_SYNTAX',
      line: lineNumber,
      column: offset + lowerDir[1].length + 1,
      hint: `Direction in 'gitGraph' must be uppercase and followed by ':' (LR:, TB:, or BT:). Did you mean 'gitGraph ${dir}:'?`,
      suggestion: `gitGraph ${dir}:${commentPart}`,
    };
  }

  // 5. Missing space between `gitGraph` and direction (`gitGraphLR:`, `gitGraphLR`, `gitGraphTD:`)
  const gluedDir = /^(\s*gitgraph)(lr|tb|bt|td|rl)(?:\s*[:：])?$/i.exec(codePart);
  if (gluedDir) {
    const rawDir = gluedDir[2].toUpperCase();
    const col = offset + gluedDir[1].length + 1;
    if (rawDir === 'RL') {
      return {
        code: 'GIT_HEADER_SYNTAX',
        line: lineNumber,
        column: col,
        hint: "Add a space after 'gitGraph' and use a supported direction ('LR:', 'TB:', or 'BT:'; 'RL' is not supported).",
      };
    }
    const dir = rawDir === 'TD' ? 'TB' : rawDir;
    return {
      code: 'GIT_HEADER_SYNTAX',
      line: lineNumber,
      column: col,
      hint: `Missing space between 'gitGraph' and direction '${gluedDir[2]}'. Did you mean 'gitGraph ${dir}:'?`,
      suggestion: `gitGraph ${dir}:${commentPart}`,
    };
  }

  // 6. Trailing semicolon(s) (`gitGraph;`, `gitGraph；`, `gitGraph LR;`, `gitGraph LR: ;;`) — strictly O(L)
  let semiStart = codePart.length;
  while (
    semiStart > 0 &&
    (codePart.charAt(semiStart - 1) === ';' || codePart.charAt(semiStart - 1) === '；')
  ) {
    semiStart--;
  }
  if (semiStart < codePart.length) {
    const beforeSemi = codePart.slice(0, semiStart).trimEnd();
    const semiHeaderMatch = /^\s*gitgraph(?:\s+(lr|tb|bt|td|rl))?(?:\s*[:：])?$/i.exec(beforeSemi);
    if (semiHeaderMatch) {
      const col = offset + semiStart + 1;
      const rawDir = semiHeaderMatch[1]?.toUpperCase();
      if (rawDir === 'RL') {
        return {
          code: 'GIT_HEADER_SYNTAX',
          line: lineNumber,
          column: col,
          hint: "'gitGraph' headers do not take a trailing semicolon, and 'RL' direction is unsupported (use 'LR:', 'TB:', or 'BT:').",
        };
      }
      const dir = rawDir === 'TD' ? 'TB' : rawDir;
      const fixed = dir ? `gitGraph ${dir}:${commentPart}` : `gitGraph${commentPart}`;
      const trailingSemi = codePart.slice(semiStart);
      return {
        code: 'GIT_HEADER_SYNTAX',
        line: lineNumber,
        column: col,
        hint: `'gitGraph' headers do not take a trailing '${trailingSemi}'. Remove it.`,
        suggestion: fixed,
      };
    }
  }

  // 7. Wrong header suffix (`gitGraphDiagram`, `gitGraphChart`, `gitGraph-v2`)
  const suffixMatch =
    /^(\s*)(gitgraph(?:diagram|chart|-v2))(?:\s+(lr|tb|bt|td|rl))?(?:\s*[:：])?$/i.exec(codePart);
  if (suffixMatch) {
    const col = offset + suffixMatch[1].length + 1;
    const rawDir = suffixMatch[3]?.toUpperCase();
    const dir = rawDir === 'TD' ? 'TB' : rawDir;
    const suggestion =
      rawDir === 'RL'
        ? undefined
        : dir
          ? `gitGraph ${dir}:${commentPart}`
          : `gitGraph${commentPart}`;
    return {
      code: 'GIT_HEADER_SYNTAX',
      line: lineNumber,
      column: col,
      hint: `Use 'gitGraph' (not '${suffixMatch[2]}') as the diagram header.`,
      suggestion,
    };
  }

  // 8. Any other invalid token on the `gitGraph` header line — strictly O(L) linear scan (zero backtracking)
  let scanPos = 0;
  while (
    scanPos < codePart.length &&
    (codePart.charAt(scanPos) === ' ' || codePart.charAt(scanPos) === '\t')
  ) {
    scanPos++;
  }
  if (codePart.startsWith('gitGraph', scanPos)) {
    scanPos += 8;
    while (
      scanPos < codePart.length &&
      (codePart.charAt(scanPos) === ' ' || codePart.charAt(scanPos) === '\t')
    ) {
      scanPos++;
    }
    if (
      scanPos < codePart.length &&
      (codePart.charAt(scanPos) === ':' || codePart.charAt(scanPos) === '：')
    ) {
      scanPos++;
      while (
        scanPos < codePart.length &&
        (codePart.charAt(scanPos) === ' ' || codePart.charAt(scanPos) === '\t')
      ) {
        scanPos++;
      }
    }
    if (scanPos < codePart.length) {
      let tokEnd = scanPos;
      while (
        tokEnd < codePart.length &&
        codePart.charAt(tokEnd) !== ' ' &&
        codePart.charAt(tokEnd) !== '\t'
      ) {
        tokEnd++;
      }
      const badToken = codePart.slice(scanPos, tokEnd);
      return {
        code: 'GIT_HEADER_SYNTAX',
        line: lineNumber,
        column: offset + scanPos + 1,
        hint: `Invalid 'gitGraph' header token '${badToken}'. Use 'gitGraph', 'gitGraph LR:', 'gitGraph TB:', or 'gitGraph BT:'.`,
      };
    }
  }

  return undefined;
};

interface ParsedGitGraphAttrKey {
  canonical: string;
  rawKey: string;
  changed: boolean;
  unsupported: boolean;
  inlineValue?: string;
  consumedTokens: number;
  errorColOffset: number;
}

const GITGRAPH_SYNONYM_KEYS = new Map<string, string>([
  ['message', 'msg'],
  ['tags', 'tag'],
  ['label', 'id'],
  ['name', 'id'],
]);

const GITGRAPH_ALLOWED_ATTRS_BY_CMD = new Map<string, ReadonlySet<string>>([
  ['commit', new Set(['id', 'msg', 'tag', 'type'])],
  ['merge', new Set(['id', 'tag', 'type'])],
  ['cherry-pick', new Set(['id', 'tag', 'parent'])],
  ['branch', new Set(['order'])],
]);

const stripTrailingGitGraphSep = (
  raw: string
): { cleaned: string; stripped: boolean; sepOffset: number } => {
  let end = raw.length;
  while (end > 0) {
    const c = raw.charAt(end - 1);
    if (c === ',' || c === '，' || c === ';' || c === '；') {
      end--;
    } else {
      break;
    }
  }
  return {
    cleaned: end === raw.length ? raw : raw.slice(0, end),
    stripped: end !== raw.length,
    sepOffset: end,
  };
};

const isStandaloneGitGraphSep = (tok: GitGraphToken): boolean =>
  !tok.quoted && /^[,;，；]+$/.test(tok.raw);

const matchGitGraphAttrKey = (
  tokens: readonly GitGraphToken[],
  idx: number,
  cmd: string,
  hasSeenIdAttr: boolean
): ParsedGitGraphAttrKey | undefined => {
  const tok = tokens[idx];
  if (!tok || tok.quoted) {
    return undefined;
  }
  const raw = tok.raw;
  const allowed = GITGRAPH_ALLOWED_ATTRS_BY_CMD.get(cmd);
  if (!allowed) {
    return undefined;
  }

  const resolveKey = (
    rawWord: string,
    sepChanged: boolean,
    inlineVal: string | undefined,
    consumedTokens: number,
    errorColOffset: number
  ): ParsedGitGraphAttrKey | undefined => {
    const lower = rawWord.toLowerCase();
    if (GITGRAPH_ATTR_KEYS.has(lower)) {
      const caseChanged = rawWord !== lower;
      const unsupported = !allowed.has(lower);
      return {
        canonical: lower,
        rawKey: rawWord,
        changed: sepChanged || caseChanged,
        unsupported,
        inlineValue: inlineVal,
        consumedTokens,
        errorColOffset,
      };
    }
    const mapped = GITGRAPH_SYNONYM_KEYS.get(lower);
    if (mapped) {
      if ((lower === 'label' || lower === 'name') && (cmd !== 'commit' || hasSeenIdAttr)) {
        return {
          canonical: mapped,
          rawKey: rawWord,
          changed: true,
          unsupported: true,
          inlineValue: inlineVal,
          consumedTokens,
          errorColOffset,
        };
      }
      const unsupported = !allowed.has(mapped);
      return {
        canonical: mapped,
        rawKey: rawWord,
        changed: true,
        unsupported,
        inlineValue: inlineVal,
        consumedTokens,
        errorColOffset,
      };
    }
    return undefined;
  };

  // Form 1: ends with `:` (`id:`, `ID:`, `tags:`)
  if (raw.endsWith(':') && raw.length > 1) {
    return resolveKey(raw.slice(0, -1), false, undefined, 1, tok.start);
  }

  // Form 2: contains `=` (`id="c1"` -> `id=`, or `id=c1`)
  const eqIdx = raw.indexOf('=');
  if (eqIdx > 0) {
    const inlineVal = eqIdx + 1 < raw.length ? raw.slice(eqIdx + 1) : undefined;
    return resolveKey(raw.slice(0, eqIdx), true, inlineVal, 1, tok.start + eqIdx);
  }

  // Form 3: contains full-width `：` (`id：c1` or `id：`)
  const fwColonIdx = raw.indexOf('：');
  if (fwColonIdx > 0) {
    const inlineVal = fwColonIdx + 1 < raw.length ? raw.slice(fwColonIdx + 1) : undefined;
    return resolveKey(raw.slice(0, fwColonIdx), true, inlineVal, 1, tok.start + fwColonIdx);
  }

  // Form 4: spaced separator (`id : "c1"`, `id = "c1"`, `id ： "c1"`)
  const nextTok = tokens[idx + 1];
  if (nextTok && !nextTok.quoted) {
    if (nextTok.raw === ':' || nextTok.raw === '=' || nextTok.raw === '：') {
      return resolveKey(raw, true, undefined, 2, nextTok.start);
    }
    if (nextTok.raw.startsWith('=') || nextTok.raw.startsWith('：')) {
      const inlineVal = nextTok.raw.slice(1);
      return resolveKey(raw, true, inlineVal.length > 0 ? inlineVal : undefined, 2, nextTok.start);
    }
  }

  return undefined;
};

const findGitGraphCommitOrAttrMistake = (
  stmtSlice: string,
  offset: number,
  headerPrefix: string,
  lineNumber: number,
  headerLine: number,
  structure: GitGraphDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const { tokens, commentIdx, unclosedQuoteIdx } = tokenizeGitGraphLine(stmtSlice);
  if (unclosedQuoteIdx !== -1) {
    const quoteChar = stmtSlice.charAt(unclosedQuoteIdx);
    return {
      code: 'GIT_COMMIT_SYNTAX',
      line: lineNumber,
      column: offset + unclosedQuoteIdx + 1,
      hint: `Unclosed string literal starting with ${quoteChar}. Add a matching closing ${quoteChar} on line ${lineNumber}.`,
    };
  }
  if (tokens.length === 0 || tokens[0].quoted) {
    return undefined;
  }

  const cmd = tokens[0].raw;
  if (!GITGRAPH_COMMAND_SET.has(cmd)) {
    return undefined;
  }
  const trailingComment = commentIdx !== -1 ? ` ${stmtSlice.slice(commentIdx)}` : '';

  // For `checkout` and `switch`, handle trailing `;`/`；` cleanly (leaving invalid branch names to P3)
  if (cmd === 'checkout' || cmd === 'switch') {
    if (tokens.length === 2 && !tokens[1].quoted) {
      const stripped = stripTrailingGitGraphSep(tokens[1].raw);
      if (stripped.stripped && stripped.cleaned.length > 0) {
        const ref = isValidUnquotedGitGraphRef(stripped.cleaned)
          ? stripped.cleaned
          : formatGitGraphBranchRef(stripped.cleaned);
        const candidate = `${headerPrefix}${cmd} ${ref}${trailingComment}`;
        return {
          code: 'GIT_COMMIT_SYNTAX',
          line: lineNumber,
          column: offset + tokens[1].start + stripped.sepOffset + 1,
          hint: `'gitGraph' statements do not use trailing semicolons or commas. Remove '${tokens[1].raw.slice(stripped.sepOffset)}'.`,
          suggestion: formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine),
        };
      }
    }
    if (tokens.length === 3 && isStandaloneGitGraphSep(tokens[2])) {
      const ref = tokens[1].quoted
        ? tokens[1].raw
        : isValidUnquotedGitGraphRef(tokens[1].raw)
          ? tokens[1].raw
          : undefined;
      if (ref) {
        const candidate = `${headerPrefix}${cmd} ${ref}${trailingComment}`;
        return {
          code: 'GIT_COMMIT_SYNTAX',
          line: lineNumber,
          column: offset + tokens[2].start + 1,
          hint: `'gitGraph' statements do not use trailing semicolons or commas. Remove '${tokens[2].raw}'.`,
          suggestion: formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine),
        };
      }
    }
    if (tokens.length >= 3 && !tokens[2].quoted && GITGRAPH_COMMAND_SET.has(tokens[2].raw)) {
      return {
        code: 'GIT_COMMIT_SYNTAX',
        line: lineNumber,
        column: offset + tokens[2].start + 1,
        hint: "Put each 'gitGraph' statement on its own line.",
      };
    }
    return undefined;
  }

  let attrStartIdx = 1;
  const outParts: string[] = [cmd];
  let changed = false;
  let firstErrorCol: number | undefined;
  let primaryReason: string | undefined;
  let suppressSuggestion = false;
  let hasSeenIdAttr = false;
  const setReason = (col: number, reason: string, suppress = false): void => {
    if (firstErrorCol === undefined) {
      firstErrorCol = col;
      primaryReason = reason;
    }
    if (suppress) {
      suppressSuggestion = true;
    }
  };

  if (cmd === 'branch' || cmd === 'merge') {
    const nameTok = tokens[1];
    if (!nameTok) {
      return undefined;
    }
    if (nameTok.quoted) {
      outParts.push(nameTok.raw);
      attrStartIdx = 2;
    } else {
      const stripped = stripTrailingGitGraphSep(nameTok.raw);
      if (
        stripped.stripped &&
        stripped.cleaned.length > 0 &&
        isValidUnquotedGitGraphRef(stripped.cleaned)
      ) {
        outParts.push(stripped.cleaned);
        changed = true;
        setReason(
          offset + nameTok.start + stripped.sepOffset + 1,
          `'gitGraph' statements do not use commas or semicolons between tokens. Remove '${nameTok.raw.slice(stripped.sepOffset)}'.`
        );
        attrStartIdx = 2;
      } else if (isValidUnquotedGitGraphRef(nameTok.raw)) {
        outParts.push(nameTok.raw);
        attrStartIdx = 2;
      } else {
        // Invalid unquoted branch name -> yield to Priority 3 (`GIT_BRANCH_NAME_SYNTAX`)
        return undefined;
      }
    }
    // If tokens[2] exists and is NOT a separator, NOT another command, and NOT a recognizable attr key,
    // yield to Priority 3 (`GIT_BRANCH_NAME_SYNTAX` for multi-word unquoted branch names like `branch my feature`)!
    if (
      tokens.length > attrStartIdx &&
      !isStandaloneGitGraphSep(tokens[attrStartIdx]) &&
      !(!tokens[attrStartIdx].quoted && GITGRAPH_COMMAND_SET.has(tokens[attrStartIdx].raw)) &&
      !matchGitGraphAttrKey(tokens, attrStartIdx, cmd, false)
    ) {
      return undefined;
    }
  } else if (cmd === 'cherry-pick') {
    // Check `cherry-pick "feat-1"` or `cherry-pick feat-1` (missing `id:`)
    const firstArg = tokens[1];
    if (
      firstArg &&
      !isStandaloneGitGraphSep(firstArg) &&
      !matchGitGraphAttrKey(tokens, 1, cmd, false) &&
      !(!firstArg.quoted && GITGRAPH_COMMAND_SET.has(firstArg.raw))
    ) {
      if (firstArg.quoted) {
        outParts.push('id:', firstArg.raw);
        hasSeenIdAttr = true;
        changed = true;
        setReason(
          offset + firstArg.start + 1,
          `'cherry-pick' requires the 'id:' attribute before the commit ID (e.g. 'cherry-pick id: ${firstArg.raw}').`
        );
        attrStartIdx = 2;
      } else {
        const stripped = stripTrailingGitGraphSep(firstArg.raw);
        const quoted = quoteGitGraphStringValue(stripped.cleaned);
        if (stripped.cleaned.length > 0 && quoted) {
          outParts.push('id:', quoted);
          hasSeenIdAttr = true;
          changed = true;
          setReason(
            offset + firstArg.start + 1,
            `'cherry-pick' requires 'id:' with a quoted commit ID (e.g. 'cherry-pick id: ${quoted}').`
          );
          attrStartIdx = 2;
        } else {
          return {
            code: 'GIT_COMMIT_SYNTAX',
            line: lineNumber,
            column: offset + firstArg.start + 1,
            hint: "'cherry-pick' requires 'id: \"<commitId>\"'.",
          };
        }
      }
    }
  }

  let idx = attrStartIdx;
  while (idx < tokens.length) {
    const tok = tokens[idx];
    if (isStandaloneGitGraphSep(tok)) {
      changed = true;
      setReason(
        offset + tok.start + 1,
        `'gitGraph' attributes are space-separated without '${tok.raw}'. Remove '${tok.raw}'.`
      );
      idx++;
      continue;
    }

    // Multi-statement line check (e.g. `commit id: "c1" branch dev`, `branch dev commit`)
    if (!tok.quoted && GITGRAPH_COMMAND_SET.has(tok.raw)) {
      const isBareCommitSingleWord = cmd === 'commit' && idx === 1 && tokens.length === 2;
      if (!isBareCommitSingleWord) {
        return {
          code: 'GIT_COMMIT_SYNTAX',
          line: lineNumber,
          column: offset + tok.start + 1,
          hint: "Put each 'gitGraph' statement on its own line.",
        };
      }
    }

    // Valid shorthand `commit "msg"` / `commit 'msg'`
    if (cmd === 'commit' && tok.quoted) {
      outParts.push(tok.raw);
      idx++;
      continue;
    }

    const attr = matchGitGraphAttrKey(tokens, idx, cmd, hasSeenIdAttr);
    if (attr) {
      if (attr.unsupported) {
        const allowedList = [...(GITGRAPH_ALLOWED_ATTRS_BY_CMD.get(cmd) ?? [])]
          .map((k) => `'${k}:'`)
          .join(', ');
        return {
          code: 'GIT_COMMIT_SYNTAX',
          line: lineNumber,
          column: offset + tok.start + 1,
          hint: `'${cmd}' does not support attribute '${attr.rawKey}:'. Supported attributes for '${cmd}' are: ${allowedList}.`,
        };
      }

      if (attr.changed) {
        changed = true;
        setReason(
          offset + attr.errorColOffset + 1,
          attr.rawKey !== attr.canonical
            ? `Use lowercase attribute '${attr.canonical}:' instead of '${attr.rawKey}:'.`
            : `Attach ':' directly to '${attr.canonical}:' with no space before ':' and no '=' (e.g. '${attr.canonical}: ...').`
        );
      }

      if (attr.canonical === 'id') {
        hasSeenIdAttr = true;
      }

      const keyStartCol = offset + tok.start + 1;
      idx += attr.consumedTokens;

      // Read attribute value (either inline from `id=c1` / `id：c1` or next token(s))
      if (attr.canonical === 'type') {
        let rawTypeVal: string | undefined;
        let valStartCol = keyStartCol;
        let wasQuoted = false;
        if (attr.inlineValue !== undefined) {
          const stripped = stripTrailingGitGraphSep(attr.inlineValue);
          rawTypeVal = stripped.cleaned;
          if (stripped.stripped) {
            changed = true;
          }
          valStartCol = offset + attr.errorColOffset + 2;
        } else {
          const valTok = tokens[idx];
          if (
            !valTok ||
            isStandaloneGitGraphSep(valTok) ||
            matchGitGraphAttrKey(tokens, idx, cmd, hasSeenIdAttr)
          ) {
            return {
              code: 'GIT_COMMIT_SYNTAX',
              line: lineNumber,
              column: keyStartCol,
              hint: "Attribute 'type:' requires one of: NORMAL, REVERSE, or HIGHLIGHT.",
            };
          }
          wasQuoted = valTok.quoted;
          valStartCol = offset + valTok.start + 1;
          if (valTok.quoted) {
            rawTypeVal = valTok.value;
          } else {
            const stripped = stripTrailingGitGraphSep(valTok.raw);
            rawTypeVal = stripped.cleaned;
            if (stripped.stripped) {
              changed = true;
              setReason(
                offset + valTok.start + stripped.sepOffset + 1,
                `'gitGraph' attributes do not use trailing '${valTok.raw.slice(stripped.sepOffset)}'.`
              );
            }
          }
          idx++;
        }

        const upperType = rawTypeVal.toUpperCase();
        if (upperType !== 'NORMAL' && upperType !== 'REVERSE' && upperType !== 'HIGHLIGHT') {
          return {
            code: 'GIT_COMMIT_SYNTAX',
            line: lineNumber,
            column: valStartCol,
            hint: `Invalid commit type '${rawTypeVal}'. Use unquoted 'NORMAL', 'REVERSE', or 'HIGHLIGHT'.`,
          };
        }
        if (wasQuoted || rawTypeVal !== upperType) {
          changed = true;
          setReason(
            valStartCol,
            `Commit 'type:' must be an unquoted uppercase keyword: NORMAL, REVERSE, or HIGHLIGHT (use 'type: ${upperType}').`
          );
        }
        outParts.push('type:', upperType);
        continue;
      }

      if (attr.canonical === 'order') {
        let rawOrdVal: string | undefined;
        let valStartCol = keyStartCol;
        let wasQuoted = false;
        if (attr.inlineValue !== undefined) {
          const stripped = stripTrailingGitGraphSep(attr.inlineValue);
          rawOrdVal = stripped.cleaned;
          if (stripped.stripped) {
            changed = true;
          }
          valStartCol = offset + attr.errorColOffset + 2;
        } else {
          const valTok = tokens[idx];
          if (
            !valTok ||
            isStandaloneGitGraphSep(valTok) ||
            matchGitGraphAttrKey(tokens, idx, cmd, hasSeenIdAttr)
          ) {
            return {
              code: 'GIT_COMMIT_SYNTAX',
              line: lineNumber,
              column: keyStartCol,
              hint: "Attribute 'order:' requires a non-negative integer (e.g. 'order: 1').",
            };
          }
          wasQuoted = valTok.quoted;
          valStartCol = offset + valTok.start + 1;
          if (valTok.quoted) {
            rawOrdVal = valTok.value;
          } else {
            const stripped = stripTrailingGitGraphSep(valTok.raw);
            rawOrdVal = stripped.cleaned;
            if (stripped.stripped) {
              changed = true;
              setReason(
                offset + valTok.start + stripped.sepOffset + 1,
                `'gitGraph' statements do not use trailing '${valTok.raw.slice(stripped.sepOffset)}'.`
              );
            }
          }
          idx++;
        }

        if (/^\d+$/.test(rawOrdVal)) {
          const normalizedInt = rawOrdVal.replace(/^0+(?=\d)/, '');
          if (wasQuoted || rawOrdVal !== normalizedInt) {
            changed = true;
            setReason(
              valStartCol,
              `'order:' requires an unquoted non-negative integer without leading zeros (use 'order: ${normalizedInt}').`
            );
          }
          outParts.push('order:', normalizedInt);
          continue;
        }
        return {
          code: 'GIT_COMMIT_SYNTAX',
          line: lineNumber,
          column: valStartCol,
          hint: `Invalid 'order:' value '${rawOrdVal}'. Use a non-negative integer (e.g. 'order: 1').`,
        };
      }

      // String attributes: `id:`, `msg:`, `tag:`, `parent:`
      if (attr.inlineValue !== undefined) {
        const stripped = stripTrailingGitGraphSep(attr.inlineValue);
        const quoted = quoteGitGraphStringValue(stripped.cleaned);
        if (stripped.cleaned.length === 0 || !quoted) {
          setReason(
            offset + attr.errorColOffset + 2,
            `Wrap the value of '${attr.canonical}:' in quotes (e.g. '${attr.canonical}: "..."').`,
            true
          );
        } else {
          changed = true;
          outParts.push(`${attr.canonical}:`, quoted);
        }
        continue;
      }

      const valTok = tokens[idx];
      if (
        !valTok ||
        isStandaloneGitGraphSep(valTok) ||
        matchGitGraphAttrKey(tokens, idx, cmd, hasSeenIdAttr)
      ) {
        return {
          code: 'GIT_COMMIT_SYNTAX',
          line: lineNumber,
          column: keyStartCol,
          hint: `Attribute '${attr.canonical}:' is missing a quoted value (e.g. '${attr.canonical}: "..."').`,
        };
      }
      if (valTok.quoted) {
        outParts.push(`${attr.canonical}:`, valTok.raw);
        idx++;
        continue;
      }

      // Unquoted value(s) for string attribute (`commit id: c1 tag: v1`, `commit msg: initial setup`)
      const valStartCol = offset + valTok.start + 1;
      const wordParts: string[] = [];
      while (idx < tokens.length) {
        const cur = tokens[idx];
        if (cur.quoted || isStandaloneGitGraphSep(cur)) {
          break;
        }
        if (
          wordParts.length > 0 &&
          (matchGitGraphAttrKey(tokens, idx, cmd, hasSeenIdAttr) ||
            GITGRAPH_COMMAND_SET.has(cur.raw))
        ) {
          break;
        }
        const stripped = stripTrailingGitGraphSep(cur.raw);
        if (stripped.cleaned.length > 0) {
          wordParts.push(stripped.cleaned);
        }
        idx++;
        if (stripped.stripped) {
          break;
        }
      }
      const joined = wordParts.join(' ');
      const quoted = quoteGitGraphStringValue(joined);
      changed = true;
      if (quoted) {
        setReason(
          valStartCol,
          `Attribute '${attr.canonical}:' requires a quoted string (use '${attr.canonical}: ${quoted}').`
        );
        outParts.push(`${attr.canonical}:`, quoted);
      } else {
        setReason(
          valStartCol,
          `Attribute '${attr.canonical}:' requires a quoted string (e.g. '${attr.canonical}: "..."').`,
          true
        );
      }
      continue;
    }

    // Bare unquoted text directly after `commit` (`commit init`, `commit initial setup`)
    if (cmd === 'commit' && idx === 1) {
      const startCol = offset + tok.start + 1;
      const words: string[] = [];
      while (idx < tokens.length) {
        const cur = tokens[idx];
        if (cur.quoted || isStandaloneGitGraphSep(cur)) {
          break;
        }
        if (
          words.length > 0 &&
          (matchGitGraphAttrKey(tokens, idx, cmd, hasSeenIdAttr) ||
            GITGRAPH_COMMAND_SET.has(cur.raw))
        ) {
          break;
        }
        const stripped = stripTrailingGitGraphSep(cur.raw);
        if (stripped.cleaned.length > 0) {
          words.push(stripped.cleaned);
        }
        idx++;
        if (stripped.stripped) {
          break;
        }
      }
      const label = words.join(' ');
      const quoted = quoteGitGraphStringValue(label);
      changed = true;
      if (quoted) {
        hasSeenIdAttr = true;
        outParts.push('id:', quoted);
        setReason(
          startCol,
          `Commit labels must use quoted attributes (use 'commit id: ${quoted}' for a visible label, or 'commit msg: ${quoted}' for metadata).`
        );
      } else {
        setReason(
          startCol,
          'Commit labels must use quoted attributes (e.g. \'commit id: "..."\').',
          true
        );
      }
      continue;
    }

    // Unexpected stray token on `commit` / `merge` / `cherry-pick` / `branch`
    return {
      code: 'GIT_COMMIT_SYNTAX',
      line: lineNumber,
      column: offset + tok.start + 1,
      hint: `Unexpected token '${tok.raw}' in '${cmd}' statement.`,
    };
  }

  if (!changed || firstErrorCol === undefined) {
    return undefined;
  }

  const candidate = `${headerPrefix}${outParts.join(' ')}${trailingComment}`;
  return {
    code: 'GIT_COMMIT_SYNTAX',
    line: lineNumber,
    column: firstErrorCol,
    hint: primaryReason ?? `Invalid '${cmd}' attribute syntax.`,
    suggestion: suppressSuggestion
      ? undefined
      : formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine),
  };
};

const findGitGraphBranchNameMistake = (
  stmtSlice: string,
  offset: number,
  headerPrefix: string,
  lineNumber: number,
  headerLine: number,
  structure: GitGraphDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const { tokens, commentIdx, unclosedQuoteIdx } = tokenizeGitGraphLine(stmtSlice);
  if (unclosedQuoteIdx !== -1 || tokens.length === 0 || tokens[0].quoted) {
    return undefined;
  }
  const cmd = tokens[0].raw;
  if (cmd !== 'branch' && cmd !== 'checkout' && cmd !== 'switch' && cmd !== 'merge') {
    return undefined;
  }
  const trailingComment = commentIdx !== -1 ? ` ${stmtSlice.slice(commentIdx)}` : '';

  // 1. Bare command missing branch name (`branch`, `checkout`, `switch`, `merge`)
  if (tokens.length === 1) {
    return {
      code: 'GIT_BRANCH_NAME_SYNTAX',
      line: lineNumber,
      column: offset + tokens[0].end + 1,
      hint: `'${cmd}' requires a branch name (e.g. '${cmd} develop').`,
    };
  }

  const arg1 = tokens[1];

  // 2. Git CLI flags `checkout -b <name>` / `switch -c|-C <name>`
  if (
    !arg1.quoted &&
    ((cmd === 'checkout' && (arg1.raw === '-b' || arg1.raw === '-B')) ||
      (cmd === 'switch' && (arg1.raw === '-c' || arg1.raw === '-C')))
  ) {
    const flagCol = offset + arg1.start + 1;
    if (tokens.length === 2) {
      return {
        code: 'GIT_BRANCH_NAME_SYNTAX',
        line: lineNumber,
        column: flagCol,
        hint: `Mermaid 'gitGraph' does not support '${cmd} ${arg1.raw}'. Use 'branch <name>' to create and switch to a new branch.`,
      };
    }
    const nameTokens = tokens.slice(2);
    const branchName =
      nameTokens.length === 1
        ? nameTokens[0].value
        : stmtSlice.slice(nameTokens[0].start, nameTokens[nameTokens.length - 1].end).trim();
    const formattedRef = formatGitGraphBranchRef(branchName);
    const candidate = `${headerPrefix}branch ${formattedRef}${trailingComment}`;
    return {
      code: 'GIT_BRANCH_NAME_SYNTAX',
      line: lineNumber,
      column: flagCol,
      hint: `Mermaid 'gitGraph' does not support '${cmd} ${arg1.raw}'. Use 'branch ${formattedRef}' to create and switch to a new branch.`,
      suggestion: formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine),
    };
  }

  if (arg1.quoted) {
    return undefined;
  }

  // Determine where branch name tokens stop (before valid attributes on `branch` / `merge`)
  let nameEndIdx = tokens.length;
  if (cmd === 'branch' || cmd === 'merge') {
    for (let i = 2; i < tokens.length; i++) {
      if (matchGitGraphAttrKey(tokens, i, cmd, false) || isStandaloneGitGraphSep(tokens[i])) {
        nameEndIdx = i;
        break;
      }
    }
  }
  const nameTokenCount = nameEndIdx - 1;
  const firstValid = isValidUnquotedGitGraphRef(arg1.raw);
  if (firstValid && nameTokenCount === 1) {
    return undefined;
  }

  const lastNameTok = tokens[nameEndIdx - 1];
  const rawNameSlice = stmtSlice.slice(arg1.start, lastNameTok.end);
  const restAfterName = stmtSlice.slice(lastNameTok.end);
  const quotedName = quoteGitGraphStringValue(rawNameSlice);
  const candidate = quotedName ? `${headerPrefix}${cmd} ${quotedName}${restAfterName}` : undefined;
  const suggestion = candidate
    ? formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine)
    : undefined;

  let hint: string;
  if (nameTokenCount > 1 && rawNameSlice.includes(' ')) {
    hint = `Branch names containing spaces must be quoted (use '${cmd} "${rawNameSlice}"').`;
  } else if (
    GITGRAPH_EXACT_RESERVED_KEYWORDS.has(rawNameSlice) ||
    rawNameSlice.startsWith('title')
  ) {
    hint = `'${rawNameSlice}' is a reserved keyword in 'gitGraph' and must be quoted (use '${cmd} "${rawNameSlice}"').`;
  } else if (/^\d/.test(rawNameSlice)) {
    hint = `Numeric branch name '${rawNameSlice}' must be quoted in 'gitGraph' (use '${cmd} "${rawNameSlice}"').`;
  } else {
    hint = `Branch name '${rawNameSlice}' contains characters that must be quoted in 'gitGraph' (use '${cmd} "${rawNameSlice}"').`;
  }

  return {
    code: 'GIT_BRANCH_NAME_SYNTAX',
    line: lineNumber,
    column: offset + arg1.start + 1,
    hint,
    suggestion,
  };
};

const findGitGraphUnknownCommandMistake = (
  rawLines: readonly string[],
  stmtSlice: string,
  offset: number,
  headerPrefix: string,
  lineNumber: number,
  headerLine: number,
  structure: GitGraphDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  // 1. Unclosed `accDescr {` (strictly gated on `mappedLine === unclosedAccDescrLine`)
  if (structure.unclosedAccDescrLine === lineNumber) {
    for (let i = lineNumber; i < rawLines.length; i++) {
      if (GITGRAPH_FW_STANDALONE_CLOSE_RE.test(rawLines[i])) {
        // Yield cleanly to Step 8 so full-width `｝` gets reported directly
        return undefined;
      }
    }
    const braceIdx = stmtSlice.indexOf('{');
    return {
      code: 'GIT_UNKNOWN_COMMAND',
      line: lineNumber,
      column: offset + (braceIdx !== -1 ? braceIdx : 0) + 1,
      hint: `Unclosed 'accDescr {' block opened on line ${lineNumber}. Add a closing '}' line.`,
      suggestion: '}',
    };
  }

  // 2. Glued `title:` / `title：` (space before colon like `title : Foo` is valid in Langium!)
  const titleColon = /^(\s*title)([:：])(.*)$/.exec(stmtSlice);
  if (titleColon) {
    const rest = titleColon[3].trim();
    const candidate = rest.length > 0 ? `${headerPrefix}title ${rest}` : undefined;
    return {
      code: 'GIT_UNKNOWN_COMMAND',
      line: lineNumber,
      column: offset + titleColon[1].length + 1,
      hint: `'title' in 'gitGraph' does not take a colon. Use 'title ${rest || 'My Title'}' instead.`,
      suggestion:
        candidate && candidate.length <= MAX_SUGGESTION_LENGTH ? candidate.trim() : undefined,
    };
  }

  const { tokens } = tokenizeGitGraphLine(stmtSlice);
  if (tokens.length === 0 || tokens[0].quoted) {
    return undefined;
  }
  const firstTok = tokens[0];
  const rawFirst = firstTok.raw;
  const lowerFirst = rawFirst.toLowerCase();
  const col = offset + firstTok.start + 1;

  // 3. Leading `git ` prefix (`git commit ...`, `git branch ...`, etc.)
  if (lowerFirst === 'git' && tokens.length >= 2 && !tokens[1].quoted) {
    const secondLower = tokens[1].raw.toLowerCase();
    const restRaw = stmtSlice.slice(tokens[1].start);
    const canonicalSecond =
      secondLower === 'cherrypick' || secondLower === 'cherry_pick'
        ? 'cherry-pick'
        : GITGRAPH_COMMAND_SET.has(secondLower)
          ? secondLower
          : undefined;
    if (canonicalSecond) {
      const normalizedRest = `${canonicalSecond}${stmtSlice.slice(tokens[1].end)}`;
      const candidate = `${headerPrefix}${normalizedRest}`;
      return {
        code: 'GIT_UNKNOWN_COMMAND',
        line: lineNumber,
        column: col,
        hint: `Omit the leading 'git' prefix in 'gitGraph' diagrams. Use '${canonicalSecond} ...' directly.`,
        suggestion: formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine),
      };
    }
    if (GITGRAPH_UNSUPPORTED_GIT_CLI.has(secondLower)) {
      return {
        code: 'GIT_UNKNOWN_COMMAND',
        line: lineNumber,
        column: col,
        hint: `Omit 'git', and note that Mermaid 'gitGraph' does not support '${tokens[1].raw}'. Supported commands are: commit, branch, checkout, switch, merge, and cherry-pick.`,
      };
    }
    return {
      code: 'GIT_UNKNOWN_COMMAND',
      line: lineNumber,
      column: col,
      hint: `Omit the leading 'git' prefix in 'gitGraph' diagrams (found 'git ${restRaw.split(/\s/, 1)[0]}').`,
    };
  }

  // 4. Unsupported Git CLI commands (`tag`, `revert`, `reset`, `rebase`, `stash`, `push`, `pull`, `fetch`, ...)
  if (GITGRAPH_UNSUPPORTED_GIT_CLI.has(lowerFirst)) {
    let hint: string;
    if (lowerFirst === 'tag') {
      hint =
        "Mermaid 'gitGraph' does not have a standalone 'tag' command. Attach tags directly to a commit or merge with 'commit tag: \"v1.0\"'.";
    } else if (lowerFirst === 'revert') {
      hint =
        "Mermaid 'gitGraph' does not have a 'revert' command. Use 'commit type: REVERSE' to render a reversed/reverted commit.";
    } else {
      hint = `Mermaid 'gitGraph' does not support the Git CLI command '${rawFirst}'. Supported commands are: commit, branch, checkout, switch, merge, and cherry-pick.`;
    }
    return {
      code: 'GIT_UNKNOWN_COMMAND',
      line: lineNumber,
      column: col,
      hint,
    };
  }

  // 5. Wrong-case / misspelled `gitGraph` keywords (`COMMIT`, `cherrypick`, `cherry_pick`, `brach`, ...)
  if (!GITGRAPH_COMMAND_SET.has(rawFirst)) {
    let canonical: string | undefined;
    let isCaseMismatch = false;
    if (GITGRAPH_COMMAND_SET.has(lowerFirst)) {
      canonical = lowerFirst;
      isCaseMismatch = true;
    } else if (lowerFirst === 'cherrypick' || lowerFirst === 'cherry_pick') {
      canonical = 'cherry-pick';
    } else {
      canonical = findClosestGitGraphName(rawFirst, GITGRAPH_COMMANDS);
    }
    if (canonical) {
      const candidate = `${headerPrefix}${canonical}${stmtSlice.slice(firstTok.end)}`;
      return {
        code: 'GIT_UNKNOWN_COMMAND',
        line: lineNumber,
        column: col,
        hint: isCaseMismatch
          ? `'gitGraph' commands are case-sensitive. Did you mean '${canonical}'?`
          : `Unknown 'gitGraph' command '${rawFirst}'. Did you mean '${canonical}'?`,
        suggestion: formatGitGraphSuggestion(candidate, structure, lineNumber, headerLine),
      };
    }
  }

  return undefined;
};

const detectGitGraphSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  headerIdx: number,
  structure: GitGraphDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const headerLine = headerIdx + 1;
  const primaryIdx = Math.max(headerIdx, Math.min(mappedLine - 1, rawLines.length - 1));

  // Priority 1: Header syntax on header line
  if (primaryIdx === headerIdx) {
    const headerHit = findGitGraphHeaderMistake(rawLines, headerIdx);
    if (headerHit) {
      return headerHit;
    }
  }

  const candidateIndices = [primaryIdx];
  if (primaryIdx - 1 >= headerIdx) {
    candidateIndices.push(primaryIdx - 1);
  }

  for (const idx of candidateIndices) {
    const lineNumber = idx + 1;
    const rawLine = rawLines[idx] ?? '';
    const ctx = structure.lineContexts[idx];
    if (ctx?.inDirective || ctx?.inAccDescr || isCommentRawLine(rawLine)) {
      continue;
    }
    const {
      text: stmtSlice,
      offset,
      headerPrefix,
    } = extractGitGraphStatementSlice(rawLine, lineNumber, headerLine);
    if (stmtSlice.trim().length === 0 || stmtSlice.trim().startsWith('%%')) {
      continue;
    }
    // Skip checking plain valid header line with no inline statement
    if (
      idx === headerIdx &&
      headerPrefix === '' &&
      GITGRAPH_STANDALONE_VALID_HEADER_RE.test(rawLine)
    ) {
      continue;
    }

    // Priority 2: `GIT_COMMIT_SYNTAX` (`commit`, `merge`, `cherry-pick`, `branch ... order:`, trailing `;`/`,`)
    const commitHit = findGitGraphCommitOrAttrMistake(
      stmtSlice,
      offset,
      headerPrefix,
      lineNumber,
      headerLine,
      structure
    );
    if (commitHit) {
      return commitHit;
    }

    // Priority 3: `GIT_BRANCH_NAME_SYNTAX` (`checkout -b`, invalid/numeric/reserved/multiword unquoted names, bare cmd)
    const branchHit = findGitGraphBranchNameMistake(
      stmtSlice,
      offset,
      headerPrefix,
      lineNumber,
      headerLine,
      structure
    );
    if (branchHit) {
      return branchHit;
    }

    // Priority 4: `GIT_UNKNOWN_COMMAND` (unclosed `accDescr {`, `title:`, `git ...`, wrong-case/typo, unsupported CLI)
    const unknownHit = findGitGraphUnknownCommandMistake(
      rawLines,
      stmtSlice,
      offset,
      headerPrefix,
      lineNumber,
      headerLine,
      structure
    );
    if (unknownHit) {
      return unknownHit;
    }

    // Fallback for unrecognized inline token after a valid colon header (`gitGraph: foo`, `gitGraph LR: LR:`)
    if (
      idx === primaryIdx &&
      idx === headerIdx &&
      headerPrefix !== '' &&
      !GITGRAPH_INLINE_BODY_START_RE.test(stmtSlice)
    ) {
      let tokStart = 0;
      while (
        tokStart < stmtSlice.length &&
        (stmtSlice.charAt(tokStart) === ' ' || stmtSlice.charAt(tokStart) === '\t')
      ) {
        tokStart++;
      }
      let tokEnd = tokStart;
      while (
        tokEnd < stmtSlice.length &&
        stmtSlice.charAt(tokEnd) !== ' ' &&
        stmtSlice.charAt(tokEnd) !== '\t'
      ) {
        tokEnd++;
      }
      if (tokEnd > tokStart) {
        const badToken = stmtSlice.slice(tokStart, tokEnd);
        return {
          code: 'GIT_HEADER_SYNTAX',
          line: lineNumber,
          column: offset + tokStart + 1,
          hint: `Invalid token '${badToken}' after '${headerPrefix.trim()}'. Place a valid 'gitGraph' statement (commit, branch, checkout, switch, merge, cherry-pick) or start statements on the next line.`,
        };
      }
    }
  }

  return undefined;
};

type MindmapLexerState = 'INITIAL' | 'NODE' | 'NSTR' | 'NSTR2' | 'ICON' | 'CLASS';

type MindmapTokenKind =
  | 'MINDMAP'
  | 'SPACELINE'
  | 'NL'
  | 'SPACELIST'
  | 'NODE_ID'
  | 'NODE_DSTART'
  | 'NODE_DESCR'
  | 'NODE_DEND'
  | 'ICON'
  | 'CLASS'
  | 'EOF'
  | 'END_UNEXPECTED'
  | 'LEX_ERROR';

interface MindmapToken {
  kind: MindmapTokenKind;
  text: string;
  startPos: number;
  endPos: number;
  line: number;
  col: number;
  endLine: number;
  /** Opening column of `:::` or `::icon(` for `CLASS`/`ICON` tokens */
  decoratorCol?: number;
}

interface MindmapStreamSegment {
  start: number;
  end: number;
  rawLine: number;
  colOffset: number;
}

const MINDMAP_WS_RE = /\s/;
const MINDMAP_OPEN_DELIMS = ['-)', '(-', '))', ')', '((', '{{', '(', '['] as const;
const MINDMAP_CLOSE_DELIMS = ['))', ')', ']', '}}', '(-', '-)', '((', '('] as const;

const isMindmapNodeIdStopChar = (ch: string): boolean =>
  ch === '(' || ch === '[' || ch === '\n' || ch === ')' || ch === '{' || ch === '}';

const isMindmapNodeDescrStopChar = (ch: string): boolean =>
  ch === ')' || ch === ']' || ch === '(' || ch === '}';

const isMindmapWordCharCode = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f;

const truncateHintExcerpt = (text: string, maxLen = 48): string =>
  text.length <= maxLen ? text : `${text.slice(0, maxLen)}...`;

const computeLeadingDirectiveColOffset = (rawLine: string, processed: string): number => {
  const firstDir = rawLine.indexOf('%%{');
  if (firstDir === -1 || rawLine.slice(0, firstDir).trim().length > 0) {
    return 0;
  }
  let scanIdx = 0;
  while (scanIdx < rawLine.length) {
    while (
      scanIdx < rawLine.length &&
      (rawLine.charAt(scanIdx) === ' ' || rawLine.charAt(scanIdx) === '\t')
    ) {
      scanIdx++;
    }
    if (rawLine.startsWith('%%{', scanIdx)) {
      const endDir = rawLine.indexOf('}%%', scanIdx + 3);
      if (endDir === -1) {
        break;
      }
      scanIdx = endDir + 3;
      continue;
    }
    break;
  }
  const procFirstNonWs = processed.length - processed.trimStart().length;
  return Math.max(0, scanIdx - procFirstNonWs);
};

const splitLeadingInlineDirectives = (rawLine: string): { prefix: string; rest: string } => {
  const { ws: indent, rest: initialRest } = extractLeadingWhitespace(rawLine);
  if (!initialRest.startsWith('%%{')) {
    return { prefix: indent, rest: initialRest };
  }
  let pos = indent.length;
  while (pos < rawLine.length) {
    while (pos < rawLine.length && (rawLine.charAt(pos) === ' ' || rawLine.charAt(pos) === '\t')) {
      pos++;
    }
    if (rawLine.startsWith('%%{', pos)) {
      const closeDir = rawLine.indexOf('}%%', pos + 3);
      if (closeDir === -1) {
        break;
      }
      pos = closeDir + 3;
      continue;
    }
    break;
  }
  return { prefix: rawLine.slice(0, pos), rest: rawLine.slice(pos) };
};

const scanMindmapCore = (
  rawLines: readonly string[],
  headerIdx: number,
  overrideLineIdx?: number,
  overrideLineText?: string
): MindmapDiagramStructure => {
  const lineContexts: MindmapLineContext[] = Array.from({ length: rawLines.length }, () => ({
    inDirective: false,
    isComment: false,
    startedInsideOpenConstruct: false,
    startState: 'INITIAL',
  }));
  const nodes: MindmapNodeEntry[] = [];
  const openConstructs: MindmapOpenConstruct[] = [];
  const failedConstructByOpenLine = new Map<number, MindmapOpenConstruct>();
  const emptyClassLines: number[] = [];
  const inlineDecorationLines = new Map<number, { kind: 'icon' | 'class'; col: number }>();
  const bareBraceLines = new Map<number, { col: number; inNode: boolean }>();
  const keywordAsNodeLines = new Map<number, number>();
  const validStatementLines = new Set<number>();

  interface PendingLine {
    text: string;
    rawLine: number;
    colOffset: number;
    hasNewline: boolean;
  }

  const surviving: PendingLine[] = [];
  const pendingBlank: PendingLine[] = [];
  let inDirective = false;
  const safeStart = Math.max(0, Math.min(headerIdx, rawLines.length));

  for (let i = safeStart; i < rawLines.length; i++) {
    const rawLine =
      overrideLineIdx === i && overrideLineText !== undefined ? overrideLineText : rawLines[i];
    const hasNewline = i < rawLines.length - 1;
    let processed = rawLine;
    let lineColOffset = 0;

    if (inDirective) {
      lineContexts[i].inDirective = true;
      const closeDir = rawLine.indexOf('}%%');
      if (closeDir !== -1) {
        inDirective = false;
        const afterClose = rawLine.slice(closeDir + 3);
        processed = afterClose.includes('%%{')
          ? stripInlineDirectivesLinear(afterClose)
          : afterClose;
        lineColOffset = closeDir + 3;
      } else {
        processed = '';
      }
    } else if (rawLine.includes('%%{')) {
      const openDir = rawLine.indexOf('%%{');
      const closeDir = rawLine.indexOf('}%%', openDir + 3);
      if (closeDir === -1) {
        inDirective = true;
        lineContexts[i].inDirective = true;
        processed = rawLine.slice(0, openDir);
      } else {
        processed = stripInlineDirectivesLinear(rawLine);
        if (processed.trim().length === 0) {
          lineContexts[i].inDirective = true;
        } else {
          lineColOffset = computeLeadingDirectiveColOffset(rawLine, processed);
        }
      }
    }

    if (processed.includes('<') && processed.includes('="')) {
      processed = normalizeHtmlTagQuotes(processed);
    }

    const trimmedStart = processed.trimStart();
    if (
      trimmedStart.startsWith('%%') &&
      !trimmedStart.startsWith('%%{') &&
      trimmedStart.length > 2
    ) {
      lineContexts[i].isComment = true;
      // Mirrors `cleanupComments`: preceding whitespace-only lines are discarded with the comment.
      pendingBlank.length = 0;
      continue;
    }

    if (trimmedStart.length === 0) {
      pendingBlank.push({
        text: processed,
        rawLine: i + 1,
        colOffset: lineColOffset,
        hasNewline,
      });
    } else {
      for (const blank of pendingBlank) {
        surviving.push(blank);
      }
      pendingBlank.length = 0;
      surviving.push({
        text: processed,
        rawLine: i + 1,
        colOffset: lineColOffset,
        hasNewline,
      });
    }
  }
  for (const blank of pendingBlank) {
    surviving.push(blank);
  }

  // Mirror `cleanupComments`'s trailing `.trimStart()`
  let firstNonBlank = 0;
  while (firstNonBlank < surviving.length && surviving[firstNonBlank].text.trim().length === 0) {
    firstNonBlank++;
  }
  const activeLines = surviving.slice(firstNonBlank);
  if (activeLines.length > 0) {
    const first = activeLines[0];
    const leadTrimmed = first.text.trimStart();
    const leadRemoved = first.text.length - leadTrimmed.length;
    if (leadRemoved > 0) {
      activeLines[0] = {
        ...first,
        text: leadTrimmed,
        colOffset: first.colOffset + leadRemoved,
      };
    }
  }

  const streamParts: string[] = [];
  const segments: MindmapStreamSegment[] = [];
  let streamLen = 0;
  for (const item of activeLines) {
    const start = streamLen;
    const end = start + item.text.length;
    segments.push({
      start,
      end,
      rawLine: item.rawLine,
      colOffset: item.colOffset,
    });
    streamParts.push(item.text);
    streamLen = end;
    if (item.hasNewline) {
      streamParts.push('\n');
      streamLen += 1;
    }
  }
  // Mirror `Diagram.ts`: `encodeEntities(source) + '\n'`
  streamParts.push('\n');
  const stream = streamParts.join('');
  const len = stream.length;

  let segCursor = 0;
  const locatePos = (charPos: number): { line: number; col: number } => {
    if (segments.length === 0) {
      return { line: Math.min(headerIdx + 1, Math.max(1, rawLines.length)), col: 1 };
    }
    while (segCursor + 1 < segments.length && charPos >= segments[segCursor + 1].start) {
      segCursor++;
    }
    const seg = segments[segCursor];
    return {
      line: seg.rawLine,
      col: Math.max(1, seg.colOffset + Math.max(0, charPos - seg.start) + 1),
    };
  };

  let ctxSegCursor = 0;
  const markOpenStateSegments = (
    spanStart: number,
    spanEnd: number,
    state: 'NODE' | 'NSTR' | 'NSTR2' | 'ICON'
  ): void => {
    while (ctxSegCursor < segments.length && segments[ctxSegCursor].start <= spanStart) {
      ctxSegCursor++;
    }
    while (ctxSegCursor < segments.length && segments[ctxSegCursor].start <= spanEnd) {
      const rawLineIdx = segments[ctxSegCursor].rawLine - 1;
      if (rawLineIdx >= 0 && rawLineIdx < lineContexts.length) {
        lineContexts[rawLineIdx].startedInsideOpenConstruct = true;
        lineContexts[rawLineIdx].startState = state;
      }
      ctxSegCursor++;
    }
  };

  const stateStack: MindmapLexerState[] = ['INITIAL'];
  let pos = 0;
  let activeNodeConstruct: MindmapOpenConstruct | undefined;
  let activeQuoteConstruct: MindmapOpenConstruct | undefined;
  let activeIconConstruct: MindmapOpenConstruct | undefined;
  let lastCrossLineConstruct: MindmapOpenConstruct | undefined;
  let pendingDecoratorCol: number | undefined;

  const registerFailedConstruct = (construct: MindmapOpenConstruct): void => {
    openConstructs.push(construct);
    if (!failedConstructByOpenLine.has(construct.openLine)) {
      failedConstructByOpenLine.set(construct.openLine, construct);
    }
  };

  const nextToken = (): MindmapToken => {
    while (true) {
      const state = stateStack[stateStack.length - 1] ?? 'INITIAL';
      if (pos >= len) {
        const endLoc = locatePos(Math.max(0, len - 1));
        if (state === 'INITIAL') {
          return {
            kind: 'EOF',
            text: '',
            startPos: len,
            endPos: len,
            line: endLoc.line,
            col: endLoc.col,
            endLine: endLoc.line,
          };
        }
        return {
          kind: 'END_UNEXPECTED',
          text: '',
          startPos: len,
          endPos: len,
          line: endLoc.line,
          col: endLoc.col,
          endLine: endLoc.line,
        };
      }

      if (state === 'INITIAL') {
        const startPos = pos;
        const startLoc = locatePos(startPos);

        // Scan contiguous whitespace run to check Rules 1 (`\s*%%.*`), 6 (`[\s]+[\n]`), 7 (`[\n]+`), 18 (`[\s]+`)
        let wsEnd = pos;
        let lastNlIdx = -1;
        while (wsEnd < len && MINDMAP_WS_RE.test(stream.charAt(wsEnd))) {
          if (stream.charCodeAt(wsEnd) === 0x0a) {
            lastNlIdx = wsEnd;
          }
          wsEnd++;
        }

        // Rule 1: `\s*%%.*` -> SPACELINE
        if (
          wsEnd + 1 < len &&
          stream.charCodeAt(wsEnd) === 0x25 &&
          stream.charCodeAt(wsEnd + 1) === 0x25
        ) {
          let commentEnd = wsEnd + 2;
          while (commentEnd < len && stream.charCodeAt(commentEnd) !== 0x0a) {
            commentEnd++;
          }
          pos = commentEnd;
          const endLoc = locatePos(Math.max(startPos, pos - 1));
          return {
            kind: 'SPACELINE',
            text: stream.slice(startPos, pos),
            startPos,
            endPos: pos,
            line: startLoc.line,
            col: startLoc.col,
            endLine: endLoc.line,
          };
        }

        if (wsEnd > pos) {
          // Rule 6: `[\s]+[\n]` -> SPACELINE (only when a `\n` occurs strictly after `pos`)
          if (lastNlIdx > pos) {
            pos = lastNlIdx + 1;
            const endLoc = locatePos(lastNlIdx);
            return {
              kind: 'SPACELINE',
              text: stream.slice(startPos, pos),
              startPos,
              endPos: pos,
              line: startLoc.line,
              col: startLoc.col,
              endLine: endLoc.line,
            };
          }
          // Rule 7: `[\n]+` -> NL
          if (stream.charCodeAt(pos) === 0x0a) {
            pos = startPos + 1;
            return {
              kind: 'NL',
              text: '\n',
              startPos,
              endPos: pos,
              line: startLoc.line,
              col: startLoc.col,
              endLine: startLoc.line,
            };
          }
          // Rule 18: `[\s]+` -> SPACELIST
          pos = wsEnd;
          const endLoc = locatePos(pos - 1);
          return {
            kind: 'SPACELIST',
            text: stream.slice(startPos, pos),
            startPos,
            endPos: pos,
            line: startLoc.line,
            col: startLoc.col,
            endLine: endLoc.line,
          };
        }

        // Rule 2: `"mindmap"` (case-insensitive, Jison appends `\b` to word literals)
        if (
          pos + 7 <= len &&
          stream.slice(pos, pos + 7).toLowerCase() === 'mindmap' &&
          (pos + 7 === len || !isMindmapWordCharCode(stream.charCodeAt(pos + 7)))
        ) {
          pos += 7;
          if (startLoc.line > headerIdx + 1 && !keywordAsNodeLines.has(startLoc.line)) {
            keywordAsNodeLines.set(startLoc.line, startLoc.col);
          }
          return {
            kind: 'MINDMAP',
            text: stream.slice(startPos, pos),
            startPos,
            endPos: pos,
            line: startLoc.line,
            col: startLoc.col,
            endLine: startLoc.line,
          };
        }

        // Rule 3: `":::"` -> push CLASS
        if (stream.startsWith(':::', pos)) {
          pendingDecoratorCol = startLoc.col;
          stateStack.push('CLASS');
          pos += 3;
          continue;
        }

        // Rule 5: `"::icon("` (case-insensitive) -> push ICON
        if (pos + 7 <= len && stream.slice(pos, pos + 7).toLowerCase() === '::icon(') {
          pendingDecoratorCol = startLoc.col;
          activeIconConstruct = {
            kind: 'icon',
            openLine: startLoc.line,
            openCol: startLoc.col,
            openDelim: '::icon(',
            unclosedAtEof: false,
          };
          stateStack.push('ICON');
          pos += 7;
          continue;
        }

        // Rules 10-17: shape openers in exact first-match order
        let matchedOpen: string | undefined;
        for (const delim of MINDMAP_OPEN_DELIMS) {
          if (stream.startsWith(delim, pos)) {
            matchedOpen = delim;
            break;
          }
        }
        if (matchedOpen !== undefined) {
          pos += matchedOpen.length;
          activeNodeConstruct = {
            kind: 'node',
            openLine: startLoc.line,
            openCol: startLoc.col,
            openDelim: matchedOpen,
            unclosedAtEof: false,
          };
          stateStack.push('NODE');
          return {
            kind: 'NODE_DSTART',
            text: matchedOpen,
            startPos,
            endPos: pos,
            line: startLoc.line,
            col: startLoc.col,
            endLine: startLoc.line,
          };
        }

        // Rule 19: `[^\(\[\n\)\{\}]+` -> NODE_ID
        let idEnd = pos;
        while (idEnd < len && !isMindmapNodeIdStopChar(stream.charAt(idEnd))) {
          idEnd++;
        }
        if (idEnd > pos) {
          pos = idEnd;
          return {
            kind: 'NODE_ID',
            text: stream.slice(startPos, pos),
            startPos,
            endPos: pos,
            line: startLoc.line,
            col: startLoc.col,
            endLine: startLoc.line,
          };
        }

        // Bare `{` or `}` in INITIAL -> lexical error
        const ch = stream.charAt(pos);
        if ((ch === '{' || ch === '}') && !bareBraceLines.has(startLoc.line)) {
          bareBraceLines.set(startLoc.line, { col: startLoc.col, inNode: false });
        }
        pos += 1;
        return {
          kind: 'LEX_ERROR',
          text: ch,
          startPos,
          endPos: pos,
          line: startLoc.line,
          col: startLoc.col,
          endLine: startLoc.line,
        };
      }

      if (state === 'CLASS') {
        const startPos = pos;
        const startLoc = locatePos(startPos);
        const decCol = pendingDecoratorCol ?? startLoc.col;
        pendingDecoratorCol = undefined;
        if (stream.charCodeAt(pos) === 0x0a) {
          emptyClassLines.push(startLoc.line);
          stateStack.pop();
          pos += 1;
          continue;
        }
        let end = pos;
        while (end < len && stream.charCodeAt(end) !== 0x0a) {
          end++;
        }
        stateStack.pop();
        pos = end;
        return {
          kind: 'CLASS',
          text: stream.slice(startPos, pos),
          startPos,
          endPos: pos,
          line: startLoc.line,
          col: startLoc.col,
          endLine: startLoc.line,
          decoratorCol: decCol,
        };
      }

      if (state === 'ICON') {
        const startPos = pos;
        const startLoc = locatePos(startPos);
        if (stream.charCodeAt(pos) === 0x29) {
          // `)` pops ICON without emitting token
          stateStack.pop();
          pos += 1;
          if (activeIconConstruct) {
            if (startLoc.line !== activeIconConstruct.openLine) {
              activeIconConstruct.closedOnLine = startLoc.line;
              lastCrossLineConstruct = activeIconConstruct;
            }
            activeIconConstruct = undefined;
          }
          pendingDecoratorCol = undefined;
          continue;
        }
        let end = pos;
        while (end < len && stream.charCodeAt(end) !== 0x29) {
          end++;
        }
        markOpenStateSegments(startPos, end, 'ICON');
        pos = end;
        const endLoc = locatePos(Math.max(startPos, pos - 1));
        const decCol = pendingDecoratorCol ?? startLoc.col;
        return {
          kind: 'ICON',
          text: stream.slice(startPos, pos),
          startPos,
          endPos: pos,
          line: startLoc.line,
          col: startLoc.col,
          endLine: endLoc.line,
          decoratorCol: decCol,
        };
      }

      if (state === 'NODE') {
        const startPos = pos;
        const startLoc = locatePos(startPos);

        // Rule 21: `["][`]` -> push NSTR2
        if (
          stream.charCodeAt(pos) === 0x22 &&
          pos + 1 < len &&
          stream.charCodeAt(pos + 1) === 0x60
        ) {
          activeQuoteConstruct = {
            kind: 'markdown_quote',
            openLine: startLoc.line,
            openCol: startLoc.col,
            openDelim: '"`',
            shapeDelim: activeNodeConstruct?.openDelim,
            shapeCol: activeNodeConstruct?.openCol,
            unclosedAtEof: false,
          };
          stateStack.push('NSTR2');
          pos += 2;
          continue;
        }

        // Rule 24: `["]` -> push NSTR
        if (stream.charCodeAt(pos) === 0x22) {
          activeQuoteConstruct = {
            kind: 'quote',
            openLine: startLoc.line,
            openCol: startLoc.col,
            openDelim: '"',
            shapeDelim: activeNodeConstruct?.openDelim,
            shapeCol: activeNodeConstruct?.openCol,
            unclosedAtEof: false,
          };
          stateStack.push('NSTR');
          pos += 1;
          continue;
        }

        // Rules 27-34: `NODE_DEND` in exact first-match order
        let matchedClose: string | undefined;
        for (const delim of MINDMAP_CLOSE_DELIMS) {
          if (stream.startsWith(delim, pos)) {
            matchedClose = delim;
            break;
          }
        }
        if (matchedClose !== undefined) {
          stateStack.pop();
          pos += matchedClose.length;
          if (activeNodeConstruct) {
            if (startLoc.line !== activeNodeConstruct.openLine) {
              activeNodeConstruct.closedOnLine = startLoc.line;
              lastCrossLineConstruct = activeNodeConstruct;
            }
            activeNodeConstruct = undefined;
          }
          return {
            kind: 'NODE_DEND',
            text: matchedClose,
            startPos,
            endPos: pos,
            line: startLoc.line,
            col: startLoc.col,
            endLine: startLoc.line,
          };
        }

        // Rule 35: `[^\)\]\(\}]+` -> NODE_DESCR
        let descrEnd = pos;
        while (descrEnd < len && !isMindmapNodeDescrStopChar(stream.charAt(descrEnd))) {
          descrEnd++;
        }
        if (descrEnd > pos) {
          markOpenStateSegments(startPos, descrEnd, 'NODE');
          pos = descrEnd;
          const endLoc = locatePos(pos - 1);
          return {
            kind: 'NODE_DESCR',
            text: stream.slice(startPos, pos),
            startPos,
            endPos: pos,
            line: startLoc.line,
            col: startLoc.col,
            endLine: endLoc.line,
          };
        }

        // Rule 36: `.+(?!\(\()` -> single `}` inside `<NODE>` falls through to EOL as `NODE_DESCR`
        if (stream.charAt(pos) === '}' && !bareBraceLines.has(startLoc.line)) {
          bareBraceLines.set(startLoc.line, { col: startLoc.col, inNode: true });
        }
        let lineEnd = pos;
        while (lineEnd < len && stream.charCodeAt(lineEnd) !== 0x0a) {
          lineEnd++;
        }
        pos = Math.max(pos + 1, lineEnd);
        const endLoc = locatePos(pos - 1);
        return {
          kind: 'NODE_DESCR',
          text: stream.slice(startPos, pos),
          startPos,
          endPos: pos,
          line: startLoc.line,
          col: startLoc.col,
          endLine: endLoc.line,
        };
      }

      if (state === 'NSTR') {
        const startPos = pos;
        const startLoc = locatePos(startPos);
        if (stream.charCodeAt(pos) === 0x22) {
          stateStack.pop();
          pos += 1;
          activeQuoteConstruct = undefined;
          continue;
        }
        let end = pos;
        while (end < len && stream.charCodeAt(end) !== 0x22) {
          end++;
        }
        markOpenStateSegments(startPos, end, 'NSTR');
        pos = end;
        const endLoc = locatePos(Math.max(startPos, pos - 1));
        return {
          kind: 'NODE_DESCR',
          text: stream.slice(startPos, pos),
          startPos,
          endPos: pos,
          line: startLoc.line,
          col: startLoc.col,
          endLine: endLoc.line,
        };
      }

      // state === 'NSTR2'
      const startPos = pos;
      const startLoc = locatePos(startPos);
      if (stream.charCodeAt(pos) === 0x60 && pos + 1 < len && stream.charCodeAt(pos + 1) === 0x22) {
        stateStack.pop();
        pos += 2;
        activeQuoteConstruct = undefined;
        continue;
      }
      if (stream.charCodeAt(pos) === 0x60 || stream.charCodeAt(pos) === 0x22) {
        // Lone backtick or double quote inside NSTR2 -> lexical error
        const ch = stream.charAt(pos);
        pos += 1;
        return {
          kind: 'LEX_ERROR',
          text: ch,
          startPos,
          endPos: pos,
          line: startLoc.line,
          col: startLoc.col,
          endLine: startLoc.line,
        };
      }
      let end = pos;
      while (end < len && stream.charCodeAt(end) !== 0x60 && stream.charCodeAt(end) !== 0x22) {
        end++;
      }
      markOpenStateSegments(startPos, end, 'NSTR2');
      pos = end;
      const endLoc = locatePos(Math.max(startPos, pos - 1));
      return {
        kind: 'NODE_DESCR',
        text: stream.slice(startPos, pos),
        startPos,
        endPos: pos,
        line: startLoc.line,
        col: startLoc.col,
        endLine: endLoc.line,
      };
    }
  };

  // Token lookahead buffer (1-token peek)
  let peeked: MindmapToken | undefined;
  const peek = (): MindmapToken => {
    peeked ??= nextToken();
    return peeked;
  };
  const consume = (): MindmapToken => {
    const tok = peek();
    peeked = undefined;
    return tok;
  };

  let valid = true;
  let hitUnexpectedEof = false;
  let rootNode: MindmapNodeEntry | undefined;
  let headerTrailingRoot = false;
  let headerTrailingWhitespaceCol: number | undefined;
  let headerBlankLineAfter: number | undefined;
  let headerBadKeyword: string | undefined;
  let isEmptyMindmap = false;
  let firstMultipleRoot: MindmapNodeEntry | undefined;
  let firstDecorationBeforeRoot: { kind: 'icon' | 'class'; line: number; col: number } | undefined;

  const recordAddNode = (
    indent: number,
    id: string,
    line: number,
    col: number,
    openDelim?: string
  ): void => {
    const onHeaderLine = line === headerIdx + 1;
    const entry: MindmapNodeEntry = {
      line,
      col,
      indent,
      onHeaderLine,
      id,
      openDelim,
    };
    nodes.push(entry);
    if (!rootNode) {
      rootNode = entry;
      headerTrailingRoot = onHeaderLine;
    } else if (indent <= rootNode.indent) {
      firstMultipleRoot ??= entry;
      valid = false;
    }
  };

  const recordDecorateNode = (kind: 'icon' | 'class', line: number, col: number): void => {
    if (!rootNode) {
      firstDecorationBeforeRoot ??= { kind, line, col };
      valid = false;
    }
  };

  const noteErrorOnLine = (errLine: number): void => {
    valid = false;
    if (
      lastCrossLineConstruct &&
      lastCrossLineConstruct.closedOnLine === errLine &&
      !lastCrossLineConstruct.causedErrorOnCloseLine
    ) {
      lastCrossLineConstruct.causedErrorOnCloseLine = true;
      registerFailedConstruct(lastCrossLineConstruct);
    }
  };

  // Exact grammar match of `mindmap.jison`:
  // start: spaceLines? MINDMAP NL? (statement stop)+
  // spaceLines: SPACELINE (SPACELINE | NL)*
  if (peek().kind === 'SPACELINE') {
    consume();
    while (peek().kind === 'SPACELINE' || peek().kind === 'NL') {
      consume();
    }
  }

  if (peek().kind !== 'MINDMAP') {
    const badFirst = peek();
    if (badFirst.kind === 'NODE_ID' && /^mindmap[\w-]+/i.test(badFirst.text.trim())) {
      headerBadKeyword = badFirst.text.trim();
    }
    valid = false;
  } else {
    const headerTok = consume();
    if (peek().kind === 'NL') {
      consume();
    }

    let statementCount = 0;
    while (valid) {
      const tok = peek();
      if (tok.kind === 'EOF') {
        if (statementCount === 0) {
          isEmptyMindmap = true;
          valid = false;
        }
        break;
      }
      if (tok.kind === 'LEX_ERROR' || tok.kind === 'END_UNEXPECTED') {
        if (tok.kind === 'END_UNEXPECTED') {
          hitUnexpectedEof = true;
        }
        noteErrorOnLine(tok.line);
        break;
      }

      // Parse `statement`
      let stmtLine = tok.line;
      let isHeaderSpaceLineStmt = false;
      let headerSpaceLineTok: MindmapToken | undefined;
      let closedShapeLine: number | undefined;

      if (tok.kind === 'SPACELINE') {
        headerSpaceLineTok = consume();
        if (statementCount === 0 && headerSpaceLineTok.line === headerTok.line) {
          isHeaderSpaceLineStmt = true;
        }
        statementCount++;
      } else if (tok.kind === 'SPACELIST') {
        const spaceTok = consume();
        const indent = spaceTok.text.length;
        const afterSpace = peek();
        if (afterSpace.kind === 'NODE_ID') {
          const idTok = consume();
          stmtLine = idTok.line;
          if (peek().kind === 'NODE_DSTART') {
            const openTok = consume();
            if (peek().kind !== 'NODE_DESCR') {
              if (peek().kind === 'END_UNEXPECTED') {
                hitUnexpectedEof = true;
              }
              noteErrorOnLine(peek().line);
              break;
            }
            consume();
            if (peek().kind !== 'NODE_DEND') {
              if (peek().kind === 'END_UNEXPECTED') {
                hitUnexpectedEof = true;
              }
              noteErrorOnLine(peek().line);
              break;
            }
            const closeTok = consume();
            closedShapeLine = closeTok.line;
            recordAddNode(indent, idTok.text, idTok.line, idTok.col, openTok.text);
          } else {
            recordAddNode(indent, idTok.text, idTok.line, idTok.col);
          }
          statementCount++;
        } else if (afterSpace.kind === 'NODE_DSTART') {
          const openTok = consume();
          stmtLine = openTok.line;
          if (peek().kind !== 'NODE_DESCR') {
            if (peek().kind === 'END_UNEXPECTED') {
              hitUnexpectedEof = true;
            }
            noteErrorOnLine(peek().line);
            break;
          }
          const descrTok = consume();
          if (peek().kind !== 'NODE_DEND') {
            if (peek().kind === 'END_UNEXPECTED') {
              hitUnexpectedEof = true;
            }
            noteErrorOnLine(peek().line);
            break;
          }
          const closeTok = consume();
          closedShapeLine = closeTok.line;
          recordAddNode(indent, descrTok.text, openTok.line, openTok.col, openTok.text);
          statementCount++;
        } else if (afterSpace.kind === 'ICON') {
          const iconTok = consume();
          stmtLine = iconTok.line;
          recordDecorateNode('icon', iconTok.line, iconTok.decoratorCol ?? iconTok.col);
          statementCount++;
        } else if (afterSpace.kind === 'CLASS') {
          const classTok = consume();
          stmtLine = classTok.line;
          recordDecorateNode('class', classTok.line, classTok.decoratorCol ?? classTok.col);
          statementCount++;
        } else {
          // Bare `SPACELIST` statement (must immediately be followed by `stop`)
          statementCount++;
        }
      } else if (tok.kind === 'NODE_ID') {
        const idTok = consume();
        stmtLine = idTok.line;
        if (peek().kind === 'NODE_DSTART') {
          const openTok = consume();
          if (peek().kind !== 'NODE_DESCR') {
            if (peek().kind === 'END_UNEXPECTED') {
              hitUnexpectedEof = true;
            }
            noteErrorOnLine(peek().line);
            break;
          }
          consume();
          if (peek().kind !== 'NODE_DEND') {
            if (peek().kind === 'END_UNEXPECTED') {
              hitUnexpectedEof = true;
            }
            noteErrorOnLine(peek().line);
            break;
          }
          const closeTok = consume();
          closedShapeLine = closeTok.line;
          recordAddNode(0, idTok.text, idTok.line, idTok.col, openTok.text);
        } else {
          recordAddNode(0, idTok.text, idTok.line, idTok.col);
        }
        statementCount++;
      } else if (tok.kind === 'NODE_DSTART') {
        const openTok = consume();
        stmtLine = openTok.line;
        if (peek().kind !== 'NODE_DESCR') {
          if (peek().kind === 'END_UNEXPECTED') {
            hitUnexpectedEof = true;
          }
          noteErrorOnLine(peek().line);
          break;
        }
        const descrTok = consume();
        if (peek().kind !== 'NODE_DEND') {
          if (peek().kind === 'END_UNEXPECTED') {
            hitUnexpectedEof = true;
          }
          noteErrorOnLine(peek().line);
          break;
        }
        const closeTok = consume();
        closedShapeLine = closeTok.line;
        recordAddNode(0, descrTok.text, openTok.line, openTok.col, openTok.text);
        statementCount++;
      } else if (tok.kind === 'ICON') {
        const iconTok = consume();
        stmtLine = iconTok.line;
        recordDecorateNode('icon', iconTok.line, iconTok.decoratorCol ?? iconTok.col);
        statementCount++;
      } else if (tok.kind === 'CLASS') {
        const classTok = consume();
        stmtLine = classTok.line;
        recordDecorateNode('class', classTok.line, classTok.decoratorCol ?? classTok.col);
        statementCount++;
      } else {
        noteErrorOnLine(tok.line);
        break;
      }

      if (!valid) {
        break;
      }

      // Parse `stop`: (NL | EOF | SPACELINE) (NL | EOF)*
      const stopTok = peek();
      if (stopTok.kind === 'NL' || stopTok.kind === 'EOF' || stopTok.kind === 'SPACELINE') {
        validStatementLines.add(stmtLine);
        if (closedShapeLine !== undefined) {
          validStatementLines.add(closedShapeLine);
        }
        consume();
        if (stopTok.kind === 'EOF') {
          break;
        }
        while (peek().kind === 'NL' || peek().kind === 'EOF') {
          const extra = consume();
          if (extra.kind === 'EOF') {
            break;
          }
        }
        if (peek().kind === 'EOF') {
          break;
        }
      } else {
        if (stopTok.kind === 'END_UNEXPECTED') {
          hitUnexpectedEof = true;
        }
        // Check Rule 6 header trailing-space / blank-line-after-header failure
        if (isHeaderSpaceLineStmt && headerSpaceLineTok) {
          const firstChar = headerSpaceLineTok.text.charAt(0);
          if (firstChar !== '\n' && firstChar !== '%') {
            headerTrailingWhitespaceCol = headerSpaceLineTok.col;
          } else {
            for (let r = headerIdx + 1; r < rawLines.length; r++) {
              const candidateLine =
                overrideLineIdx === r && overrideLineText !== undefined
                  ? overrideLineText
                  : rawLines[r];
              if (candidateLine.trim().length === 0) {
                headerBlankLineAfter = r + 1;
                break;
              }
            }
          }
        }

        // Detect inline decoration directly after a closed shape (`id[A]:::hot` / `id[A] ::icon(...)`)
        if (closedShapeLine !== undefined && stopTok.line === closedShapeLine) {
          if (stopTok.kind === 'CLASS' || stopTok.kind === 'ICON') {
            inlineDecorationLines.set(closedShapeLine, {
              kind: stopTok.kind === 'ICON' ? 'icon' : 'class',
              col: stopTok.decoratorCol ?? stopTok.col,
            });
          } else if (stopTok.kind === 'SPACELIST') {
            consume();
            const afterInlineSpace = peek();
            if (
              afterInlineSpace.line === closedShapeLine &&
              (afterInlineSpace.kind === 'CLASS' || afterInlineSpace.kind === 'ICON')
            ) {
              inlineDecorationLines.set(closedShapeLine, {
                kind: afterInlineSpace.kind === 'ICON' ? 'icon' : 'class',
                col: afterInlineSpace.decoratorCol ?? afterInlineSpace.col,
              });
            }
          }
        }

        noteErrorOnLine(stopTok.line || stmtLine);
        break;
      }
    }
  }

  // Record any unclosed constructs ONLY when parsing actually reached unexpected EOF
  if (hitUnexpectedEof) {
    if (activeIconConstruct) {
      activeIconConstruct.unclosedAtEof = true;
      registerFailedConstruct(activeIconConstruct);
    }
    if (activeQuoteConstruct) {
      activeQuoteConstruct.unclosedAtEof = true;
      registerFailedConstruct(activeQuoteConstruct);
    }
    if (activeNodeConstruct) {
      activeNodeConstruct.unclosedAtEof = true;
      registerFailedConstruct(activeNodeConstruct);
    }
  }

  return {
    headerIdx,
    lineContexts,
    nodes,
    rootNode,
    headerTrailingRoot,
    headerTrailingWhitespaceCol,
    headerBlankLineAfter,
    headerBadKeyword,
    isEmptyMindmap,
    firstMultipleRoot,
    firstDecorationBeforeRoot,
    openConstructs,
    failedConstructByOpenLine,
    emptyClassLines,
    inlineDecorationLines,
    bareBraceLines,
    keywordAsNodeLines,
    validStatementLines,
    valid,
  };
};

/**
 * Single-pass O(N) Mindmap structure scanner mirroring `mindmap.jison` (pure first-match
 * lexer + grammar + `MindmapDB` root/decoration semantics), `normalizeHtmlTagQuotes`,
 * `cleanupComments`, and `Diagram.fromText`'s trailing newline.
 */
export function scanMindmapStructure(
  rawLines: readonly string[],
  headerIdx: number
): MindmapDiagramStructure {
  return scanMindmapCore(rawLines, headerIdx);
}

/**
 * O(N) round-trip gate for single-line Mindmap `Try:` suggestions. Replaces
 * `rawLines[lineNumber - 1]` with `candidateLine` and returns `true` iff the entire
 * Mindmap lexes and parses cleanly with zero syntax or domain errors.
 */
export function simulatePatchedMindmap(
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidateLine: string
): boolean {
  if (lineNumber < 1 || lineNumber > rawLines.length) {
    return false;
  }
  return scanMindmapCore(rawLines, headerIdx, lineNumber - 1, candidateLine).valid;
}

const MINDMAP_CLOSER_BY_OPENER = new Map<string, string>([
  ['[', ']'],
  ['(', ')'],
  ['((', '))'],
  ['{{', '}}'],
  [')', '('],
  ['))', '(('],
  ['(-', '-)'],
  ['-)', '(-'],
  ['::icon(', ')'],
  ['"', '"'],
  ['"`', '`"'],
]);

const MINDMAP_FAKE_DIRECTIVE_RE = /^([\t ]*)(title(?=\s|$)|accTitle\s*:|accDescr\s*[:{])/;
const MINDMAP_STYLE_STMT_RE = /^([\t ]*)(style|classDef|class|linkStyle)[\t ]+\S+[\t ]+\S/;
const MINDMAP_NUMBERED_LIST_RE = /^([\t ]*)([\dA-Za-z]+\)|-\))([\t ]+\S.*)$/;
const MINDMAP_INLINE_ICON_TRAILING_RE = /^([\t ]*::icon\([^\n)]+\))([\t ]+)(\S.*)$/i;
const MINDMAP_DIAMOND_NODE_RE = /^([\t ]*)([^\s()[\]{}]+){([^\n{}]+)}([\t ]*(?:%%.*)?)$/;
const MINDMAP_EMPTY_SHAPE_RE =
  /^([\t ]*)([^\s()[\]{}]*)(\(\(|{{|\(|\[|\)\)|\)|-\)|\(-)(?:""|"`"`|)(\)\)|}}|\)|]|\(\(|\(|-\)|\(-)([\t ]*(?:%%.*)?)$/;
const MINDMAP_TRAILING_SPACE_AFTER_QUOTE_RE =
  /^([\t ]*)([^\s()[\]{}]*)(\(\(|{{|\(|\[)"([^\n"]+)"([\t ]+)(\)\)|}}|\)|])([\t ]*(?:%%.*)?)$/;
const MINDMAP_FLOWCHART_EDGE_RE = /-->|---|-\.->|==>|->/;

const formatMindmapSuggestion = (
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidateLine: string | undefined
): string | undefined => {
  if (!candidateLine) {
    return undefined;
  }
  const clean = candidateLine.trimEnd();
  if (clean.trim().length === 0 || clean.length > MAX_SUGGESTION_LENGTH) {
    return undefined;
  }
  return simulatePatchedMindmap(rawLines, headerIdx, lineNumber, clean) ? clean : undefined;
};

const countCharOccurrences = (text: string, ch: string): number => {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charAt(i) === ch) {
      count++;
    }
  }
  return count;
};

const splitMindmapTrailingCommentAfter = (
  line: string,
  fromIdx: number
): { code: string; comment: string } => {
  let pos = Math.max(0, fromIdx);
  while (pos < line.length) {
    const idx = line.indexOf('%%', pos);
    if (idx === -1) {
      break;
    }
    if (line.charAt(idx + 2) === '{') {
      const end = line.indexOf('}%%', idx + 3);
      if (end === -1) {
        break;
      }
      pos = end + 3;
      continue;
    }
    if (idx === 0 || line.charAt(idx - 1) === ' ' || line.charAt(idx - 1) === '\t') {
      let cut = idx;
      while (cut > fromIdx && (line.charAt(cut - 1) === ' ' || line.charAt(cut - 1) === '\t')) {
        cut--;
      }
      return { code: line.slice(0, cut), comment: line.slice(cut) };
    }
    pos = idx + 2;
  }
  return { code: line, comment: '' };
};

const extractLeadingWhitespace = (line: string): { ws: string; rest: string } => {
  let i = 0;
  while (i < line.length && MINDMAP_WS_RE.test(line.charAt(i)) && line.charAt(i) !== '\n') {
    i++;
  }
  return { ws: line.slice(0, i), rest: line.slice(i) };
};

const findLastUnmatchedFullwidthOpener = (
  text: string,
  fwOpen: string,
  fwClose: string
): number => {
  let depth = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text.charAt(i);
    if (ch === fwClose) {
      depth++;
    } else if (ch === fwOpen) {
      if (depth === 0) {
        return i;
      }
      depth--;
    }
  }
  return -1;
};

const hasAnyMindmapFullwidthDelimiter = (line: string): boolean => {
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (
      ch === '（' ||
      ch === '）' ||
      ch === '【' ||
      ch === '】' ||
      ch === '［' ||
      ch === '］' ||
      ch === '｛' ||
      ch === '｝' ||
      ch === '“' ||
      ch === '”'
    ) {
      return true;
    }
  }
  return false;
};

const scanMindmapLineForFullwidth = (
  rawLines: readonly string[],
  line: string,
  lineNumber: number,
  headerIdx: number,
  structure: MindmapDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  if (lineNumber <= headerIdx + 1 || !hasAnyMindmapFullwidthDelimiter(line)) {
    return undefined;
  }
  const ctx = structure.lineContexts[lineNumber - 1];
  if (ctx?.inDirective || ctx?.isComment || ctx?.startedInsideOpenConstruct) {
    return undefined;
  }

  const failedOpen = structure.failedConstructByOpenLine.get(lineNumber);
  const bareBrace = structure.bareBraceLines.get(lineNumber);

  // Rule 8: markdown quote `"` + `` ` `` immediately after shape opener closed with full-width `` `” `` / `` `“ ``
  const mdOpenIdx = line.indexOf('"`');
  const beforeMd = mdOpenIdx > 0 ? line.charAt(mdOpenIdx - 1) : '';
  const mdFollowsShapeOpener =
    beforeMd === '[' || beforeMd === '(' || beforeMd === '{' || beforeMd === ')';
  if (
    !structure.validStatementLines.has(lineNumber) &&
    mdFollowsShapeOpener &&
    (line.includes('`”') || line.includes('`“'))
  ) {
    const closeQuoteIdx = Math.max(
      line.indexOf('`”', mdOpenIdx + 2),
      line.indexOf('`“', mdOpenIdx + 2)
    );
    if (closeQuoteIdx !== -1) {
      const badQuote = line.charAt(closeQuoteIdx + 1);
      const col = closeQuoteIdx + 2;
      let fixed = line.slice(0, closeQuoteIdx + 1) + '"' + line.slice(closeQuoteIdx + 2);
      // Also normalize an immediately adjacent full-width shape closer if present
      const afterQuote = fixed.slice(closeQuoteIdx + 2).trimEnd();
      if (afterQuote === '】' || afterQuote === '］') {
        const idx = fixed.indexOf(afterQuote, closeQuoteIdx + 2);
        fixed = fixed.slice(0, idx) + ']' + fixed.slice(idx + 1);
      } else if (afterQuote === '）') {
        const idx = fixed.indexOf('）', closeQuoteIdx + 2);
        fixed = fixed.slice(0, idx) + ')' + fixed.slice(idx + 1);
      }
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: col,
        hint: `Full-width closing quote '${badQuote}' inside markdown string. Use ASCII '"' to close '"\`...\`"'.`,
        suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, fixed),
      };
    }
  }

  // Rules 1-7 & 9: half-width opener failed to close cleanly due to an unmatched full-width closer
  if (failedOpen) {
    const openIdx = failedOpen.openCol - 1;
    const afterOpenStart = openIdx + failedOpen.openDelim.length;

    // Rule 7: quoted `<NSTR>` label closed with unmatched full-width `”` / `“`
    if (failedOpen.kind === 'quote') {
      const { code, comment } = splitMindmapTrailingCommentAfter(line, afterOpenStart);
      const trimmedCode = code.trimEnd();
      const shapeCloser = failedOpen.shapeDelim
        ? (MINDMAP_CLOSER_BY_OPENER.get(failedOpen.shapeDelim) ?? '')
        : '';
      // Peel optional trailing ASCII or full-width shape closer after the full-width quote
      let quoteEndIdx = trimmedCode.length;
      let replacementShapeCloser = '';
      if (shapeCloser.length > 0 && trimmedCode.endsWith(shapeCloser)) {
        quoteEndIdx = trimmedCode.length - shapeCloser.length;
        replacementShapeCloser = shapeCloser;
      } else if (
        failedOpen.shapeDelim === '[' &&
        (trimmedCode.endsWith('】') || trimmedCode.endsWith('］'))
      ) {
        quoteEndIdx = trimmedCode.length - 1;
        replacementShapeCloser = ']';
      } else if (failedOpen.shapeDelim === '(' && trimmedCode.endsWith('）')) {
        quoteEndIdx = trimmedCode.length - 1;
        replacementShapeCloser = ')';
      } else if (failedOpen.shapeDelim === '((' && trimmedCode.endsWith('））')) {
        quoteEndIdx = trimmedCode.length - 2;
        replacementShapeCloser = '))';
      } else if (failedOpen.shapeDelim === '{{' && trimmedCode.endsWith('｝｝')) {
        quoteEndIdx = trimmedCode.length - 2;
        replacementShapeCloser = '}}';
      }
      if (quoteEndIdx > afterOpenStart) {
        const lastCh = trimmedCode.charAt(quoteEndIdx - 1);
        const insideQuote = trimmedCode.slice(afterOpenStart, quoteEndIdx);
        const isUnmatchedClose =
          (lastCh === '”' &&
            countCharOccurrences(insideQuote, '“') < countCharOccurrences(insideQuote, '”')) ||
          (lastCh === '“' && countCharOccurrences(insideQuote, '”') === 0);
        if (isUnmatchedClose) {
          const fixed =
            trimmedCode.slice(0, quoteEndIdx - 1) +
            '"' +
            (replacementShapeCloser || shapeCloser) +
            comment;
          return {
            code: 'FULLWIDTH_PUNCTUATION',
            line: lineNumber,
            column: quoteEndIdx,
            hint: `Full-width closing quote '${lastCh}' cannot close an ASCII '"' label. Use ASCII '"' instead.`,
            suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, fixed),
          };
        }
      }
    }

    // Rule 9: `::icon(` closed with unmatched full-width `）`
    if (failedOpen.kind === 'icon') {
      const { code, comment } = splitMindmapTrailingCommentAfter(line, afterOpenStart);
      const trimmedCode = code.trimEnd();
      const insideIcon = trimmedCode.slice(afterOpenStart);
      if (
        trimmedCode.endsWith('）') &&
        countCharOccurrences(insideIcon, '（') < countCharOccurrences(insideIcon, '）')
      ) {
        const fixed = trimmedCode.slice(0, -1) + ')' + comment;
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: trimmedCode.length,
          hint: "Full-width '）' cannot close '::icon('. Use ASCII ')' instead.",
          suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, fixed),
        };
      }
    }

    // Rules 1-6: half-width shape opener closed with unmatched full-width closer
    if (failedOpen.kind === 'node') {
      const { code, comment } = splitMindmapTrailingCommentAfter(line, afterOpenStart);
      const trimmedCode = code.trimEnd();
      const inside = trimmedCode.slice(afterOpenStart);
      const openDelim = failedOpen.openDelim;

      const buildCloserMatch = (
        badToken: string,
        asciiCloser: string,
        replaceLen: number,
        badCol: number
      ): DiagnosticMistakeMatch => {
        const fixed = trimmedCode.slice(0, trimmedCode.length - replaceLen) + asciiCloser + comment;
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: badCol,
          hint: `Full-width '${badToken}' cannot close mindmap shape '${openDelim}...${asciiCloser}'. Use ASCII '${asciiCloser}' instead.`,
          suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, fixed),
        };
      };

      if (openDelim === '(' && trimmedCode.endsWith('）')) {
        if (countCharOccurrences(inside, '（') < countCharOccurrences(inside, '）')) {
          return buildCloserMatch('）', ')', 1, trimmedCode.length);
        }
      } else if (openDelim === '((') {
        const openCount = countCharOccurrences(inside, '（');
        const closeCount = countCharOccurrences(inside, '）');
        if (trimmedCode.endsWith('））') && closeCount - openCount >= 2) {
          return buildCloserMatch('））', '))', 2, trimmedCode.length - 1);
        }
        if (trimmedCode.endsWith('）') && closeCount > openCount) {
          return buildCloserMatch('）', '))', 1, trimmedCode.length);
        }
      } else if (openDelim === '[') {
        if (
          trimmedCode.endsWith('】') &&
          countCharOccurrences(inside, '【') < countCharOccurrences(inside, '】')
        ) {
          return buildCloserMatch('】', ']', 1, trimmedCode.length);
        }
        if (
          trimmedCode.endsWith('］') &&
          countCharOccurrences(inside, '［') < countCharOccurrences(inside, '］')
        ) {
          return buildCloserMatch('］', ']', 1, trimmedCode.length);
        }
      } else if (openDelim === '{{') {
        const openCount = countCharOccurrences(inside, '｛');
        const closeCount = countCharOccurrences(inside, '｝');
        if (trimmedCode.endsWith('｝｝') && closeCount - openCount >= 2) {
          return buildCloserMatch('｝｝', '}}', 2, trimmedCode.length - 1);
        }
        if (trimmedCode.endsWith('｝') && closeCount > openCount) {
          return buildCloserMatch('｝', '}}', 1, trimmedCode.length);
        }
      } else if (openDelim === ')' && trimmedCode.endsWith('（')) {
        if (countCharOccurrences(inside, '）') < countCharOccurrences(inside, '（')) {
          return buildCloserMatch('（', '(', 1, trimmedCode.length);
        }
      } else if (openDelim === '))') {
        const closeCount = countCharOccurrences(inside, '）');
        const openCount = countCharOccurrences(inside, '（');
        if (trimmedCode.endsWith('（（') && openCount - closeCount >= 2) {
          return buildCloserMatch('（（', '((', 2, trimmedCode.length - 1);
        }
        if (trimmedCode.endsWith('（') && openCount > closeCount) {
          return buildCloserMatch('（', '((', 1, trimmedCode.length);
        }
      }
    }
  }

  // Mixed half/full-width double closers (`((...)）`, `{{...}｝`, `))...(（`):
  // The leading half-width char closes `<NODE>` or triggers an extra `NODE_DESCR` before EOF,
  // leaving `failedOpen` undefined. Evaluate them directly on non-valid lines.
  if (!structure.validStatementLines.has(lineNumber)) {
    const { code, comment } = splitMindmapTrailingCommentAfter(line, 0);
    const trimmedCode = code.trimEnd();
    const mixedDoubleSpecs: readonly {
      openDelim: string;
      asciiCloser: string;
      mixedSuffix: string;
      badChar: string;
      matchOpenChar: string;
      matchCloseChar: string;
    }[] = [
      {
        openDelim: '((',
        asciiCloser: '))',
        mixedSuffix: ')）',
        badChar: '）',
        matchOpenChar: '（',
        matchCloseChar: '）',
      },
      {
        openDelim: '{{',
        asciiCloser: '}}',
        mixedSuffix: '}｝',
        badChar: '｝',
        matchOpenChar: '｛',
        matchCloseChar: '｝',
      },
      {
        openDelim: '))',
        asciiCloser: '((',
        mixedSuffix: '(（',
        badChar: '（',
        matchOpenChar: '）',
        matchCloseChar: '（',
      },
    ];
    for (const spec of mixedDoubleSpecs) {
      if (!trimmedCode.endsWith(spec.mixedSuffix)) {
        continue;
      }
      const openIdx = trimmedCode.indexOf(spec.openDelim);
      if (openIdx === -1 || openIdx + spec.openDelim.length >= trimmedCode.length - 2) {
        continue;
      }
      const prefix = trimmedCode.slice(0, openIdx).trimStart();
      if (/[\s"()[\]{}]/.test(prefix)) {
        continue;
      }
      const inside = trimmedCode.slice(openIdx + spec.openDelim.length);
      if (inside.startsWith('"')) {
        continue;
      }
      if (
        countCharOccurrences(inside, spec.matchCloseChar) >
        countCharOccurrences(inside, spec.matchOpenChar)
      ) {
        const fixed = trimmedCode.slice(0, -2) + spec.asciiCloser + comment;
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: trimmedCode.length,
          hint: `Full-width '${spec.badChar}' cannot close mindmap shape '${spec.openDelim}...${spec.asciiCloser}'. Use ASCII '${spec.asciiCloser}' instead.`,
          suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, fixed),
        };
      }
    }
  }

  // Rules 10-13: full-width opener paired with half-width ASCII closer (gated on failedOpen or bareBrace)
  if (failedOpen || bareBrace) {
    const { code, comment } = splitMindmapTrailingCommentAfter(line, 0);
    const trimmedCode = code.trimEnd();

    // Rule 11: `（（...))`
    if (trimmedCode.endsWith('))') && trimmedCode.includes('（（')) {
      const beforeClose = trimmedCode.slice(0, -2);
      const openIdx = beforeClose.lastIndexOf('（（');
      if (
        openIdx !== -1 &&
        countCharOccurrences(beforeClose.slice(openIdx + 2), '（') <=
          countCharOccurrences(beforeClose.slice(openIdx + 2), '）')
      ) {
        const fixed =
          trimmedCode.slice(0, openIdx) + '((' + trimmedCode.slice(openIdx + 2) + comment;
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: openIdx + 1,
          hint: "Full-width '（（' cannot open mindmap circle shape '((...))'. Use ASCII '((' instead.",
          suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, fixed),
        };
      }
    }

    // Rule 10: `::icon（...)` or `id（...)`
    if (trimmedCode.endsWith(')') && !trimmedCode.endsWith('))') && trimmedCode.includes('（')) {
      const beforeClose = trimmedCode.slice(0, -1);
      const openIdx = findLastUnmatchedFullwidthOpener(beforeClose, '（', '）');
      if (openIdx !== -1) {
        const fixed =
          trimmedCode.slice(0, openIdx) + '(' + trimmedCode.slice(openIdx + 1) + comment;
        const isIcon = trimmedCode.slice(0, openIdx).toLowerCase().endsWith('::icon');
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: openIdx + 1,
          hint: isIcon
            ? "Full-width '（' cannot open '::icon(...)'. Use ASCII '(' instead."
            : "Full-width '（' cannot open mindmap shape '(...)'. Use ASCII '(' instead.",
          suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, fixed),
        };
      }
    }

    // Rule 12: `｛｛...}}`
    if (trimmedCode.endsWith('}}') && trimmedCode.includes('｛｛')) {
      const beforeClose = trimmedCode.slice(0, -2);
      const openIdx = beforeClose.lastIndexOf('｛｛');
      if (
        openIdx !== -1 &&
        countCharOccurrences(beforeClose.slice(openIdx + 2), '｛') <=
          countCharOccurrences(beforeClose.slice(openIdx + 2), '｝')
      ) {
        const fixed =
          trimmedCode.slice(0, openIdx) + '{{' + trimmedCode.slice(openIdx + 2) + comment;
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: openIdx + 1,
          hint: "Full-width '｛｛' cannot open mindmap hexagon shape '{{...}}'. Use ASCII '{{' instead.",
          suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, fixed),
        };
      }
    }

    // Rule 13: `｛...}`
    if (
      bareBrace &&
      trimmedCode.endsWith('}') &&
      !trimmedCode.endsWith('}}') &&
      trimmedCode.includes('｛')
    ) {
      const beforeClose = trimmedCode.slice(0, -1);
      const openIdx = findLastUnmatchedFullwidthOpener(beforeClose, '｛', '｝');
      if (openIdx !== -1) {
        const inner = beforeClose.slice(openIdx + 1);
        const candidate =
          inner.length > 0 && !inner.includes('}')
            ? trimmedCode.slice(0, openIdx) + '{{' + inner + '}}' + comment
            : undefined;
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: openIdx + 1,
          hint: "Full-width '｛' with ASCII '}' is invalid in mindmap. Use '{{...}}' for a hexagon shape.",
          suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, candidate),
        };
      }
    }
  }

  return undefined;
};

const detectMindmapDomainErrors = (
  message: string,
  rawLines: readonly string[],
  baseLine: number,
  baseColumn: number,
  headerIdx: number,
  structure: MindmapDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  // 1. `MINDMAP_DECORATION_BEFORE_ROOT`
  const isDecorationBeforeRoot =
    /cannot attach '(?:::icon\(\.\.\.\)|:::\.\.\.)' before any node is defined in mindmap/i.test(
      message
    ) || /cannot set properties of undefined \(setting '(?:icon|class)'\)/i.test(message);
  if (isDecorationBeforeRoot) {
    const dec = structure.firstDecorationBeforeRoot;
    const isIcon = message.includes('::icon') || message.includes("'icon'") || dec?.kind === 'icon';
    return {
      code: 'MINDMAP_DECORATION_BEFORE_ROOT',
      line: dec?.line ?? baseLine,
      column: dec?.col ?? baseColumn,
      hint: isIcon
        ? "Cannot attach '::icon(...)' before any node is defined. Define the root node first, then put '::icon(...)' on the line below it."
        : "Cannot attach ':::className' before any node is defined. Define the root node first, then put ':::className' on the line below it.",
    };
  }

  // 2. `MINDMAP_MULTIPLE_ROOTS`
  if (!/there can be only one root\. no parent could be found for/i.test(message)) {
    return undefined;
  }

  const headerLine = headerIdx + 1;

  // Sub-case 1: trailing suffix on `mindmap` header became the root (e.g. `mindmap LR\nroot`)
  if (structure.headerTrailingRoot && structure.rootNode?.onHeaderLine) {
    const headerRaw = rawLines[headerIdx] ?? '';
    const leadMatch = /^([\t ]*)/.exec(headerRaw);
    const leadIndent = leadMatch?.[1] ?? '';
    const kwIdx = headerRaw.toLowerCase().indexOf('mindmap', leadIndent.length);
    const afterKwIdx = kwIdx !== -1 ? kwIdx + 7 : leadIndent.length;
    let suffixIdx = afterKwIdx;
    while (
      suffixIdx < headerRaw.length &&
      (headerRaw.charAt(suffixIdx) === ' ' || headerRaw.charAt(suffixIdx) === '\t')
    ) {
      suffixIdx++;
    }
    const rawSuffix = headerRaw.slice(suffixIdx).trim();
    const isGluedKeyword = suffixIdx === afterKwIdx && /^[\w-]/i.test(rawSuffix);
    const candidate = `${leadIndent}mindmap`;
    return {
      code: 'MINDMAP_MULTIPLE_ROOTS',
      line: headerLine,
      column: suffixIdx + 1,
      hint: isGluedKeyword
        ? `Invalid mindmap header '${truncateHintExcerpt(headerRaw.trim())}'. Put only 'mindmap' on the header line.`
        : `'mindmap' does not take '${truncateHintExcerpt(rawSuffix)}' on the header line (it was parsed as the root node). Put only 'mindmap' on line ${headerLine} and start the root node on the next line.`,
      suggestion: formatMindmapSuggestion(rawLines, headerIdx, headerLine, candidate),
    };
  }

  const offLine =
    baseLine > headerLine ? baseLine : (structure.firstMultipleRoot?.line ?? baseLine);
  const offCol =
    baseLine > headerLine ? baseColumn : (structure.firstMultipleRoot?.col ?? baseColumn);
  const offRaw = rawLines[offLine - 1] ?? '';
  const rootNode = structure.rootNode;
  const rootRaw = rootNode ? (rawLines[rootNode.line - 1] ?? '') : '';

  // Sub-case 2: `title` / `accTitle:` / `accDescr:` used inside mindmap (either as root or offending line)
  const rootFakeDir = rootNode ? MINDMAP_FAKE_DIRECTIVE_RE.exec(rootRaw) : null;
  if (rootNode && rootFakeDir) {
    const kw = rootFakeDir[2].trim();
    return {
      code: 'MINDMAP_MULTIPLE_ROOTS',
      line: rootNode.line,
      column: rootFakeDir[1].length + 1,
      hint: `Mermaid 'mindmap' does not support '${kw}' statements (it was parsed as the root node). Use YAML frontmatter ('---\\ntitle: ...\\n---') above 'mindmap' instead.`,
    };
  }
  const offFakeDir = MINDMAP_FAKE_DIRECTIVE_RE.exec(offRaw);
  if (offFakeDir) {
    const kw = offFakeDir[2].trim();
    return {
      code: 'MINDMAP_MULTIPLE_ROOTS',
      line: offLine,
      column: offFakeDir[1].length + 1,
      hint: `Mermaid 'mindmap' does not support '${kw}' statements. Use YAML frontmatter ('---\\ntitle: ...\\n---') above 'mindmap' instead.`,
    };
  }

  // Sub-case 3: `style` / `classDef` / `class` / `linkStyle` at root level
  const offStyleStmt = MINDMAP_STYLE_STMT_RE.exec(offRaw);
  if (offStyleStmt) {
    return {
      code: 'MINDMAP_MULTIPLE_ROOTS',
      line: offLine,
      column: offStyleStmt[1].length + 1,
      hint: `Mermaid 'mindmap' does not support '${offStyleStmt[2]}' statements. Attach CSS classes to a node using ':::className' on the line directly below the node.`,
    };
  }
  const rootStyleStmt = rootNode ? MINDMAP_STYLE_STMT_RE.exec(rootRaw) : null;
  if (rootNode && rootStyleStmt) {
    return {
      code: 'MINDMAP_MULTIPLE_ROOTS',
      line: rootNode.line,
      column: rootStyleStmt[1].length + 1,
      hint: `Mermaid 'mindmap' does not support '${rootStyleStmt[2]}' statements. Attach CSS classes to a node using ':::className' on the line directly below the node.`,
    };
  }

  const rootIndent = rootNode?.indent ?? 0;
  const rootLine = rootNode?.line ?? headerLine + 1;
  const { ws: offWs, rest: offTrimmed } = extractLeadingWhitespace(offRaw);
  const { ws: rootWs } = extractLeadingWhitespace(rootRaw);

  // Sub-case 4: U+3000 full-width space or U+00A0 non-breaking space indentation
  const badUnicodeWsIdx = (() => {
    for (let i = 0; i < offWs.length; i++) {
      const code = offWs.charCodeAt(i);
      if (code === 0x3000 || code === 0x00a0) {
        return i;
      }
    }
    return -1;
  })();
  if (badUnicodeWsIdx !== -1) {
    let expanded = 0;
    for (let i = 0; i < offWs.length; i++) {
      const code = offWs.charCodeAt(i);
      expanded += code === 0x3000 ? 2 : code === 0x09 ? 4 : 1;
    }
    const targetSpaces = Math.max(rootIndent + 2, expanded);
    const candidate = `${' '.repeat(targetSpaces)}${offTrimmed}`;
    return {
      code: 'MINDMAP_MULTIPLE_ROOTS',
      line: offLine,
      column: offCol,
      hint: `Full-width or non-breaking space used for indentation on line ${offLine}. Replace with at least ${targetSpaces} regular ASCII spaces so this node indents under the root on line ${rootLine}.`,
      suggestion: formatMindmapSuggestion(rawLines, headerIdx, offLine, candidate),
    };
  }

  // Sub-case 5: mixed tabs and spaces
  if (offWs.includes('\t') || rootWs.includes('\t')) {
    let expanded = 0;
    for (let i = 0; i < offWs.length; i++) {
      expanded += offWs.charAt(i) === '\t' ? 4 : 1;
    }
    const targetSpaces = Math.max(rootIndent + 2, expanded);
    const candidate = rootWs.includes('\t')
      ? `${rootWs}\t${offTrimmed}`
      : `${' '.repeat(targetSpaces)}${offTrimmed}`;
    return {
      code: 'MINDMAP_MULTIPLE_ROOTS',
      line: offLine,
      column: offCol,
      hint: `Mixed tabs and spaces on line ${offLine} caused this node to be treated as a second root (each tab counts as 1 character, not 4 spaces). Use consistent indentation deeper than root on line ${rootLine}.`,
      suggestion: formatMindmapSuggestion(rawLines, headerIdx, offLine, candidate),
    };
  }

  // Sub-case 6: standard duplicate root / accidental dedent
  const targetSpaces = rootIndent + 2;
  const candidate = `${' '.repeat(targetSpaces)}${offTrimmed}`;
  return {
    code: 'MINDMAP_MULTIPLE_ROOTS',
    line: offLine,
    column: offCol,
    hint: `A mindmap can only have one root node (defined on line ${rootLine}). Indent this line deeper than the root node (at least ${targetSpaces} spaces) to attach it as a child branch.`,
    suggestion: formatMindmapSuggestion(rawLines, headerIdx, offLine, candidate),
  };
};

const findMindmapCompoundShapeMistake = (
  rawLines: readonly string[],
  rawLine: string,
  lineNumber: number,
  headerIdx: number
): DiagnosticMistakeMatch | undefined => {
  const { prefix: indent, rest } = splitLeadingInlineDirectives(rawLine);
  const { code: body, comment } = splitMindmapTrailingCommentAfter(rest, 0);
  const trimmed = body.trimEnd();

  const patterns: {
    open: string;
    close: string;
    fixedOpen: string;
    fixedClose: string;
    label: string;
  }[] = [
    { open: '(((', close: ')))', fixedOpen: '((', fixedClose: '))', label: 'double circle' },
    { open: '([', close: '])', fixedOpen: '(', fixedClose: ')', label: 'stadium' },
    { open: '[[', close: ']]', fixedOpen: '[', fixedClose: ']', label: 'subroutine' },
    { open: '[(', close: ')]', fixedOpen: '[', fixedClose: ']', label: 'cylinder' },
  ];

  for (const pat of patterns) {
    const openIdx = trimmed.indexOf(pat.open);
    if (openIdx === -1 || !trimmed.endsWith(pat.close)) {
      continue;
    }
    const prefix = trimmed.slice(0, openIdx);
    // Avoid matching inside a quoted string or after an earlier unclosed quote
    if (prefix.includes('"') || prefix.includes('(') || prefix.includes('[')) {
      continue;
    }
    const inner = trimmed.slice(openIdx + pat.open.length, trimmed.length - pat.close.length);
    if (inner.length === 0 || inner.startsWith('"')) {
      continue;
    }
    const candidate = `${indent}${prefix}${pat.fixedOpen}${inner}${pat.fixedClose}${comment}`;
    return {
      code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
      line: lineNumber,
      column: indent.length + openIdx + 1,
      hint: `Mindmap does not support flowchart ${pat.label} shape '${pat.open}...${pat.close}'. Use '${pat.fixedOpen}...${pat.fixedClose}' instead.`,
      suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  return undefined;
};

const findMindmapUnquotedLabelMistake = (
  rawLines: readonly string[],
  rawLine: string,
  lineNumber: number,
  headerIdx: number,
  structure: MindmapDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const { prefix: indent, rest } = splitLeadingInlineDirectives(rawLine);
  if (rest.length === 0) {
    return undefined;
  }

  // 1. Trailing space after closing quote inside shape (`a["hi" ]`)
  const trailQuoteMatch = MINDMAP_TRAILING_SPACE_AFTER_QUOTE_RE.exec(rawLine);
  if (trailQuoteMatch) {
    const closeQuotePos =
      trailQuoteMatch[1].length +
      trailQuoteMatch[2].length +
      trailQuoteMatch[3].length +
      1 +
      trailQuoteMatch[4].length +
      1;
    const candidate = `${trailQuoteMatch[1]}${trailQuoteMatch[2]}${trailQuoteMatch[3]}"${trailQuoteMatch[4]}"${trailQuoteMatch[6]}${trailQuoteMatch[7]}`;
    return {
      code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
      line: lineNumber,
      column: closeQuotePos + 1,
      hint: `Remove extra spaces between the closing '"' and '${trailQuoteMatch[6]}'.`,
      suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  // 2. Markdown string `` "`...`" `` with lone backtick or double quote
  const mdIdx = rawLine.indexOf('"`');
  if (mdIdx !== -1) {
    const closeMdIdx = rawLine.lastIndexOf('`"');
    const searchEnd = closeMdIdx > mdIdx + 1 ? closeMdIdx : rawLine.length;
    for (let i = mdIdx + 2; i < searchEnd; i++) {
      const ch = rawLine.charAt(i);
      if (ch === '`' || ch === '"') {
        return {
          code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
          line: lineNumber,
          column: i + 1,
          hint: `Markdown string '"\`...\`"' in mindmap cannot contain an unescaped '${ch}'. Remove or replace the inner '${ch}'.`,
        };
      }
    }
  }

  // 3. Escaped `\"` inside quoted mindmap label (`a["say \"hi\""]`), ignoring valid labels
  //    whose text ends with `\` right before the closing quote and shape closer (`a["C:\"] extra`).
  const quoteStart = rest.indexOf('"');
  if (quoteStart > 0) {
    const beforeQuote = rest.charAt(quoteStart - 1);
    if (beforeQuote === '[' || beforeQuote === '(' || beforeQuote === '{' || beforeQuote === ')') {
      const twoBefore = quoteStart >= 2 ? rest.slice(quoteStart - 2, quoteStart) : '';
      const openShapeDelim =
        twoBefore === '((' || twoBefore === '{{' || twoBefore === '))' ? twoBefore : beforeQuote;
      const expectedCloser = MINDMAP_CLOSER_BY_OPENER.get(openShapeDelim);
      const escIdx = rest.indexOf('\\"', quoteStart + 1);
      const closesShapeCleanly =
        escIdx !== -1 &&
        expectedCloser !== undefined &&
        rest.startsWith(expectedCloser, escIdx + 2);
      if (escIdx !== -1 && !closesShapeCleanly) {
        return {
          code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
          line: lineNumber,
          column: indent.length + escIdx + 1,
          hint: `Mindmap quoted labels do not support '\\"' escaping. Use '&quot;' or single quotes ('...') instead.`,
        };
      }
    }
  }

  // 4. Flowchart arrows after a shaped node (`A[Start] --> B[End]`)
  const arrowMatch = MINDMAP_FLOWCHART_EDGE_RE.exec(rest);
  if (arrowMatch && arrowMatch.index > 0) {
    const beforeArrow = rest.slice(0, arrowMatch.index).trimEnd();
    if (
      (beforeArrow.includes('[') && beforeArrow.endsWith(']')) ||
      (beforeArrow.includes('(') && beforeArrow.endsWith(')')) ||
      (beforeArrow.includes('{{') && beforeArrow.endsWith('}}'))
    ) {
      return {
        code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
        line: lineNumber,
        column: indent.length + arrowMatch.index + 1,
        hint: `Mindmap defines hierarchy with indentation, not flowchart arrows ('${arrowMatch[0]}'). Place child nodes indented on subsequent lines.`,
      };
    }
  }

  // 5. Shaped node containing unquoted inner delimiters (`id(Outer (Inner))`, `id[Outer [Inner]]`, `id[A -) B]`, `id[Config {prod}]`, `id[foo}}bar]`)
  const { code: body, comment } = splitMindmapTrailingCommentAfter(rest, 0);
  const trimmed = body.trimEnd();
  const outerPairs: readonly [string, string][] = [
    ['((', '))'],
    ['{{', '}}'],
    ['[', ']'],
    ['(', ')'],
  ];
  for (const [openDelim, closeDelim] of outerPairs) {
    if (!trimmed.endsWith(closeDelim)) {
      continue;
    }
    const openIdx = trimmed.indexOf(openDelim);
    if (openIdx === -1 || openIdx + openDelim.length >= trimmed.length - closeDelim.length) {
      continue;
    }
    const idPrefix = trimmed.slice(0, openIdx);
    // Only treat as a single shaped node when `idPrefix` has no unquoted shape openers or spaces
    if (/[\s()[\]{}]/.test(idPrefix)) {
      continue;
    }
    const inner = trimmed.slice(openIdx + openDelim.length, trimmed.length - closeDelim.length);
    if (inner.startsWith('"')) {
      continue;
    }
    let badInnerIdx = -1;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner.charAt(i);
      if (ch === ')' || ch === ']' || ch === '(' || ch === '}') {
        badInnerIdx = i;
        break;
      }
    }
    if (badInnerIdx !== -1) {
      const badChar = inner.charAt(badInnerIdx);
      const col = indent.length + openIdx + openDelim.length + badInnerIdx + 1;
      const candidate = !inner.includes('"')
        ? `${indent}${idPrefix}${openDelim}"${inner}"${closeDelim}${comment}`
        : undefined;
      return {
        code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
        line: lineNumber,
        column: col,
        hint: inner.includes('"')
          ? `Unquoted '${badChar}' inside a mindmap shape breaks the parser. Wrap the label in double quotes and replace inner '"' with '&quot;' or single quotes.`
          : `Unquoted '${badChar}' inside a mindmap shape breaks the parser. Wrap the label in double quotes (e.g. '${truncateHintExcerpt(idPrefix, 24)}${openDelim}"${truncateHintExcerpt(inner, 40)}"${closeDelim}').`,
        suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
  }

  // 6. Plain text node with unquoted inline `()`/`[]` (e.g. `API (REST) Gateway`)
  if (
    structure.validStatementLines.has(lineNumber) ||
    MINDMAP_EMPTY_SHAPE_RE.test(rawLine) ||
    rest.startsWith(':::') ||
    /^::icon\(/i.test(rest)
  ) {
    return undefined;
  }
  let firstDelimIdx = -1;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed.charAt(i);
    if (ch === '(' || ch === ')' || ch === '[') {
      firstDelimIdx = i;
      break;
    }
  }
  if (firstDelimIdx !== -1) {
    const fullTrimmed = rest.trim();
    const badChar = trimmed.charAt(firstDelimIdx);
    const candidate = !fullTrimmed.includes('"') ? `${indent}["${fullTrimmed}"]` : undefined;
    return {
      code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
      line: lineNumber,
      column: indent.length + firstDelimIdx + 1,
      hint:
        badChar === '(' || badChar === ')'
          ? `Unquoted parentheses in '${fullTrimmed.slice(0, 48)}' are parsed as mindmap shape delimiters. Wrap the label in double quotes inside a shape (e.g. '["${fullTrimmed.slice(0, 40)}"]').`
          : `Unquoted '${badChar}' in a mindmap node is parsed as a shape delimiter. Wrap the label in double quotes inside a shape.`,
      suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  return undefined;
};

const detectMindmapSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  headerIdx: number,
  jisonHash: JisonHashLike | undefined,
  structure: MindmapDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const headerLine = headerIdx + 1;
  const primaryLine = Math.max(headerLine, Math.min(mappedLine, rawLines.length));

  // P0: `MINDMAP_HEADER_SYNTAX`
  if (structure.headerBadKeyword !== undefined) {
    const headerRaw = rawLines[headerIdx] ?? '';
    const leadIndent = /^([\t ]*)/.exec(headerRaw)?.[1] ?? '';
    const kwCol = headerRaw.indexOf(structure.headerBadKeyword) + 1;
    const candidate = `${leadIndent}mindmap`;
    return {
      code: 'MINDMAP_HEADER_SYNTAX',
      line: headerLine,
      column: Math.max(1, kwCol),
      hint: `Invalid mindmap header '${truncateHintExcerpt(structure.headerBadKeyword)}'. Use 'mindmap' alone on the header line.`,
      suggestion: formatMindmapSuggestion(rawLines, headerIdx, headerLine, candidate),
    };
  }
  if (structure.headerTrailingWhitespaceCol !== undefined) {
    const headerRaw = rawLines[headerIdx] ?? '';
    const leadIndent = /^([\t ]*)/.exec(headerRaw)?.[1] ?? '';
    const candidate = `${leadIndent}mindmap`;
    return {
      code: 'MINDMAP_HEADER_SYNTAX',
      line: headerLine,
      column: structure.headerTrailingWhitespaceCol,
      hint: `Trailing whitespace after 'mindmap' breaks the mindmap parser. Remove extra spaces at the end of line ${headerLine}.`,
      suggestion: formatMindmapSuggestion(rawLines, headerIdx, headerLine, candidate),
    };
  }
  if (structure.headerBlankLineAfter !== undefined) {
    return {
      code: 'MINDMAP_HEADER_SYNTAX',
      line: structure.headerBlankLineAfter,
      column: 1,
      hint: "Do not leave a blank line immediately after 'mindmap'. Start the root node on the very next line.",
    };
  }
  if (structure.isEmptyMindmap) {
    const headerRaw = rawLines[headerIdx] ?? '';
    return {
      code: 'MINDMAP_HEADER_SYNTAX',
      line: headerLine,
      column: headerRaw.length + 1,
      hint: "Empty 'mindmap' diagram. Add a root node on the next line (for example, '  root((My Topic))').",
    };
  }

  // P1: `MINDMAP_UNCLOSED_SHAPE` (plus distant CJK check & numbered-list handoff to P3)
  const firstOpen = structure.openConstructs[0];
  if (firstOpen) {
    const openRaw = rawLines[firstOpen.openLine - 1] ?? '';
    // Distant full-width closer (>1 line away from `mappedLine`, missed by Step 6 neighborhood)
    const distantFullwidth = scanMindmapLineForFullwidth(
      rawLines,
      openRaw,
      firstOpen.openLine,
      headerIdx,
      structure
    );
    if (distantFullwidth) {
      return distantFullwidth;
    }

    // Yield numbered/lettered list (`1) First`, `a) Option`, `-) Bullet`) directly to P3
    if (
      firstOpen.kind === 'node' &&
      (firstOpen.openDelim === ')' || firstOpen.openDelim === '-)') &&
      MINDMAP_NUMBERED_LIST_RE.test(openRaw)
    ) {
      const { ws: indent, rest: trimmed } = extractLeadingWhitespace(openRaw);
      const cleanTrimmed = trimmed.trimEnd();
      const candidate = !cleanTrimmed.includes('"') ? `${indent}["${cleanTrimmed}"]` : undefined;
      return {
        code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
        line: firstOpen.openLine,
        column: firstOpen.openCol,
        hint: `Unquoted '${firstOpen.openDelim}' in '${cleanTrimmed.slice(0, 48)}' is parsed as a mindmap shape delimiter. Wrap the label in double quotes inside a shape (e.g. '["${cleanTrimmed.slice(0, 32)}"]').`,
        suggestion: formatMindmapSuggestion(rawLines, headerIdx, firstOpen.openLine, candidate),
      };
    }

    // Build exact `MINDMAP_UNCLOSED_SHAPE` suggestion
    if (firstOpen.kind === 'quote' || firstOpen.kind === 'markdown_quote') {
      const quoteClose = firstOpen.kind === 'markdown_quote' ? '`"' : '"';
      const shapeClose = firstOpen.shapeDelim
        ? (MINDMAP_CLOSER_BY_OPENER.get(firstOpen.shapeDelim) ?? '')
        : '';
      const { code, comment } = splitMindmapTrailingCommentAfter(openRaw, firstOpen.openCol);
      const trimmedEnd = code.trimEnd();
      const candidate =
        shapeClose.length > 0 && trimmedEnd.endsWith(shapeClose)
          ? trimmedEnd.slice(0, trimmedEnd.length - shapeClose.length) +
            quoteClose +
            shapeClose +
            comment
          : trimmedEnd + quoteClose + shapeClose + comment;
      return {
        code: 'MINDMAP_UNCLOSED_SHAPE',
        line: firstOpen.openLine,
        column: firstOpen.openCol,
        hint: `Unclosed ${firstOpen.kind === 'markdown_quote' ? 'markdown string' : 'quoted label'} opened on line ${firstOpen.openLine}. Close it with '${quoteClose}${shapeClose}'.`,
        suggestion: formatMindmapSuggestion(rawLines, headerIdx, firstOpen.openLine, candidate),
      };
    }

    if (firstOpen.kind === 'icon') {
      const candidate = `${openRaw.trimEnd()})`;
      return {
        code: 'MINDMAP_UNCLOSED_SHAPE',
        line: firstOpen.openLine,
        column: firstOpen.openCol,
        hint: `Unclosed '::icon(...)' opened on line ${firstOpen.openLine}. Add a closing ')'.`,
        suggestion: formatMindmapSuggestion(rawLines, headerIdx, firstOpen.openLine, candidate),
      };
    }

    const closer = MINDMAP_CLOSER_BY_OPENER.get(firstOpen.openDelim) ?? ']';
    const { code, comment } = splitMindmapTrailingCommentAfter(openRaw, firstOpen.openCol);
    const candidate = `${code.trimEnd()}${closer}${comment}`;
    return {
      code: 'MINDMAP_UNCLOSED_SHAPE',
      line: firstOpen.openLine,
      column: firstOpen.openCol,
      hint: `Unclosed mindmap shape '${firstOpen.openDelim}...${closer}' opened on line ${firstOpen.openLine}. Add a closing '${closer}'.`,
      suggestion: formatMindmapSuggestion(rawLines, headerIdx, firstOpen.openLine, candidate),
    };
  }

  const candidateLines = [primaryLine];
  if (primaryLine - 1 > headerLine) {
    candidateLines.push(primaryLine - 1);
  }

  const expected = Array.isArray(jisonHash?.expected) ? jisonHash.expected : [];
  const isEmptyShapeParserHint =
    jisonHash?.token === 'NODE_DEND' && expected.includes("'NODE_DESCR'");

  // Evaluate P1b -> P2 -> P3 -> P4 -> P5 per candidate line so `primaryLine` always takes
  // precedence over `primaryLine - 1`, and never hijack valid preceding statements.
  for (const lineNum of candidateLines) {
    if (lineNum !== primaryLine && structure.validStatementLines.has(lineNum)) {
      continue;
    }
    const rawLine = rawLines[lineNum - 1] ?? '';
    const ctx = structure.lineContexts[lineNum - 1];

    // P1 sub-case: single `}` closing `{{` hexagon (`a{{label}` with no inner `{`)
    const braceInfo = structure.bareBraceLines.get(lineNum);
    if (braceInfo?.inNode) {
      const { code, comment } = splitMindmapTrailingCommentAfter(rawLine, 0);
      const trimmedEnd = code.trimEnd();
      const hexOpen = trimmedEnd.indexOf('{{');
      if (
        hexOpen !== -1 &&
        trimmedEnd.endsWith('}') &&
        !trimmedEnd.endsWith('}}') &&
        !trimmedEnd.slice(hexOpen + 2, -1).includes('{')
      ) {
        const candidate = `${trimmedEnd}}${comment}`;
        return {
          code: 'MINDMAP_UNCLOSED_SHAPE',
          line: lineNum,
          column: braceInfo.col,
          hint: "Hexagon shape '{{...}}' requires two closing braces '}}', found only a single '}'.",
          suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }

    // P2: `MINDMAP_INLINE_DECORATION` (inline `:::`/`::icon(`, empty `:::`, trailing after `::icon(...)`)
    const inlineDec = structure.inlineDecorationLines.get(lineNum);
    if (inlineDec) {
      const syntax = inlineDec.kind === 'icon' ? '::icon(...)' : ':::className';
      return {
        code: 'MINDMAP_INLINE_DECORATION',
        line: lineNum,
        column: inlineDec.col,
        hint: `In mindmap diagrams, '${syntax}' must be on its own line directly below the node rather than inline after the shape.`,
      };
    }
    if (structure.emptyClassLines.includes(lineNum)) {
      const col = rawLine.indexOf(':::') + 1;
      return {
        code: 'MINDMAP_INLINE_DECORATION',
        line: lineNum,
        column: Math.max(1, col),
        hint: "Empty ':::' class decorator. Add CSS class names after ':::' (e.g. ':::highlight') or remove this line.",
      };
    }
    const iconTrailing = MINDMAP_INLINE_ICON_TRAILING_RE.exec(rawLine);
    if (iconTrailing && !iconTrailing[3].startsWith('%%')) {
      return {
        code: 'MINDMAP_INLINE_DECORATION',
        line: lineNum,
        column: iconTrailing[1].length + iconTrailing[2].length + 1,
        hint: "Unexpected text after '::icon(...)'. Place '::icon(...)' on its own line with no trailing text.",
      };
    }

    // P3: `MINDMAP_UNQUOTED_SPECIAL_CHARS`
    if (
      !ctx?.inDirective &&
      !ctx?.isComment &&
      !ctx?.startedInsideOpenConstruct &&
      !structure.keywordAsNodeLines.has(lineNum)
    ) {
      // P3a: bare `{`/`}` outside shapes (`d{Decision}`, `a{{Config {prod}}}`, `Config {prod}`)
      if (braceInfo && !braceInfo.inNode) {
        const { prefix: indent, rest } = splitLeadingInlineDirectives(rawLine);
        const { code: body, comment } = splitMindmapTrailingCommentAfter(rest, 0);
        const trimmed = body.trimEnd();

        // `a{{Config {prod}}}` (ends with `}}}` after `{{`)
        const hexOpenIdx = trimmed.indexOf('{{');
        if (hexOpenIdx !== -1 && trimmed.endsWith('}}}')) {
          const prefix = trimmed.slice(0, hexOpenIdx);
          const inner = trimmed.slice(hexOpenIdx + 2, -2);
          const candidate = !inner.includes('"')
            ? `${indent}${prefix}{{"${inner}"}}${comment}`
            : undefined;
          return {
            code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
            line: lineNum,
            column: braceInfo.col,
            hint: inner.includes('"')
              ? `Unquoted braces inside a hexagon shape break the parser. Wrap the label in double quotes and replace inner '"' with '&quot;' or single quotes.`
              : `Unquoted braces inside a hexagon shape break the parser. Wrap the label in double quotes (e.g. '${truncateHintExcerpt(prefix, 24)}{{"${truncateHintExcerpt(inner, 40)}"}}').`,
            suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }

        // Flowchart diamond `d{Decision}`
        const diamondMatch = MINDMAP_DIAMOND_NODE_RE.exec(rawLine);
        if (diamondMatch) {
          const candidate = `${diamondMatch[1]}${diamondMatch[2]}{{${diamondMatch[3]}}}${diamondMatch[4]}`;
          return {
            code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
            line: lineNum,
            column: diamondMatch[1].length + diamondMatch[2].length + 1,
            hint: "Mindmap does not support flowchart diamond '{...}' syntax. Use '{{...}}' for a hexagon shape or wrap literal braces in quotes inside a shape.",
            suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }

        // Plain text with bare `{` / `}` (e.g. `Config {prod}`)
        const plainTrim = rest.trim();
        const candidate = !plainTrim.includes('"') ? `${indent}["${plainTrim}"]` : undefined;
        return {
          code: 'MINDMAP_UNQUOTED_SPECIAL_CHARS',
          line: lineNum,
          column: braceInfo.col,
          hint: `Unquoted '${rawLine.charAt(braceInfo.col - 1) || '{'}' is not allowed in plain mindmap nodes. Wrap the label in double quotes inside a shape (e.g. '["${plainTrim.slice(0, 40)}"]').`,
          suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }

      // P3b: flowchart compound shapes (`step([Start])`, `step[[Sub]]`, `step[(DB)]`, `step(((Double)))`)
      const compoundHit = findMindmapCompoundShapeMistake(rawLines, rawLine, lineNum, headerIdx);
      if (compoundHit) {
        return compoundHit;
      }

      // P3c: unquoted special chars / `}` in shape / arrows / markdown quote / inline parens
      const labelHit = findMindmapUnquotedLabelMistake(
        rawLines,
        rawLine,
        lineNum,
        headerIdx,
        structure
      );
      if (labelHit) {
        return labelHit;
      }
    }

    // P4: `MINDMAP_EMPTY_SHAPE` (runs after P3 compound shapes!)
    const emptyMatch = MINDMAP_EMPTY_SHAPE_RE.exec(rawLine);
    if (emptyMatch && MINDMAP_CLOSER_BY_OPENER.get(emptyMatch[3]) === emptyMatch[4]) {
      const indent = emptyMatch[1];
      const id = emptyMatch[2];
      const openDelim = emptyMatch[3];
      const closeDelim = emptyMatch[4];
      const comment = emptyMatch[5];
      const candidate = id.length > 0 ? `${indent}${id}${comment}` : undefined;
      return {
        code: 'MINDMAP_EMPTY_SHAPE',
        line: lineNum,
        column: indent.length + id.length + 1,
        hint: id
          ? `Mindmap shape '${openDelim}${closeDelim}' cannot be empty. Add text inside the shape or remove the empty brackets to use '${id}' as a plain node.`
          : `Mindmap shape '${openDelim}${closeDelim}' cannot be empty. Add label text inside the shape.`,
        suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }
    if (isEmptyShapeParserHint && lineNum === primaryLine) {
      const openIdx = rawLine.search(/\(\(|{{|\(|\[/);
      if (openIdx !== -1) {
        return {
          code: 'MINDMAP_EMPTY_SHAPE',
          line: lineNum,
          column: openIdx + 1,
          hint: 'Mindmap node shapes cannot be empty. Add label text inside the shape delimiters.',
        };
      }
    }

    // P5: `MINDMAP_RESERVED_KEYWORD` (`Mindmap Tools`, `mindmap((Core))`, `mindmap (Core)`)
    if (lineNum > headerLine) {
      const kwCol = structure.keywordAsNodeLines.get(lineNum);
      const kwMatch = /^([\t ]*)(mindmap)(.*)$/i.exec(rawLine);
      if (kwCol !== undefined || (jisonHash?.token === 'MINDMAP' && kwMatch)) {
        const indent = kwMatch?.[1] ?? extractLeadingWhitespace(rawLine).ws;
        const col = kwCol ?? indent.length + 1;
        const afterKw = rawLine.slice(col - 1 + 7);
        const afterTrimStart = afterKw.trimStart();
        let startsWithShape = false;
        for (const delim of MINDMAP_OPEN_DELIMS) {
          if (afterTrimStart.startsWith(delim)) {
            startsWithShape = true;
            break;
          }
        }
        const trimmedLine = rawLine.trim();
        let candidate: string | undefined;
        if (startsWithShape) {
          candidate = `${indent}${afterTrimStart}`;
        } else if (!trimmedLine.includes('"')) {
          candidate = `${indent}["${trimmedLine}"]`;
        }
        return {
          code: 'MINDMAP_RESERVED_KEYWORD',
          line: lineNum,
          column: col,
          hint: startsWithShape
            ? "'mindmap' is a reserved keyword and cannot be used as a node ID (case-insensitive). Omit the 'mindmap' ID or rename it."
            : "'mindmap' is a reserved diagram keyword and cannot start an unquoted node (case-insensitive). Wrap the label in double quotes inside a shape (e.g. '[\"Mindmap Tools\"]').",
          suggestion: formatMindmapSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }
  }

  return undefined;
};

const PIE_NUMBER_RE = /^(?:-?\d+\.\d+(?!\.)|-?(?:0|[1-9]\d*)(?!\.))/;
const PIE_TITLE_RE = /^title(?:[\t ][^\n\r]*|)$/;
const PIE_ACC_TITLE_RE = /^accTitle[\t ]*:[^\n\r]*$/;
const PIE_ACC_DESCR_SINGLE_RE = /^accDescr[\t ]*:[^\n\r]*$/;
const PIE_ACC_DESCR_BLOCK_START_RE = /^accDescr[\t ]*{/;
const PIE_ACC_DESCR_BARE_RE = /^accDescr[\t ]*$/;

const isPieHorizontalWs = (ch: string): boolean => ch === ' ' || ch === '\t';

const scanPieCore = (
  rawLines: readonly string[],
  headerIdx: number,
  overrideLineIdx?: number,
  overrideLineText?: string
): PieDiagramStructure => {
  const lineContexts: PieLineContext[] = Array.from({ length: rawLines.length }, () => ({
    inDirective: false,
    inAccDescr: false,
    inMultilineString: false,
    isComment: false,
  }));
  const sections: PieSectionEntry[] = [];
  const validStatementLines = new Set<number>();

  let valid = true;
  let seenHeader = false;
  let hasShowDataOnHeader = false;
  let firstNegativeSection: PieSectionEntry | undefined;
  let unclosedAccDescrLine: number | undefined;
  let unclosedString: { line: number; col: number; quote: '"' | "'" } | undefined;

  let inDirective = false;
  let inAccDescr = false;
  let pendingAccDescrBrace = false;
  let accDescrOpenLine = 0;
  let openString:
    | {
        quote: '"' | "'";
        openLine: number;
        openCol: number;
        parts: string[];
      }
    | undefined;

  const safeStart = Math.max(0, Math.min(headerIdx, rawLines.length));

  const parsePieBodySlice = (
    slice: string,
    lineNumber: number,
    baseColOffset: number,
    sectionStartLine: number,
    preClosedLabel?: string
  ): boolean => {
    let pos = 0;
    while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
      pos++;
    }
    if (pos >= slice.length) {
      return true;
    }

    // Inline `%%` comment
    if (slice.charAt(pos) === '%' && slice.charAt(pos + 1) === '%') {
      return true;
    }

    if (preClosedLabel === undefined) {
      const rest = slice.slice(pos);

      // `title ...`, `accTitle: ...`, `accDescr: ...`
      if (
        PIE_TITLE_RE.test(rest) ||
        PIE_ACC_TITLE_RE.test(rest) ||
        PIE_ACC_DESCR_SINGLE_RE.test(rest)
      ) {
        validStatementLines.add(lineNumber);
        return true;
      }

      // `accDescr { ... }` (single-line or multi-line)
      const accBlock = PIE_ACC_DESCR_BLOCK_START_RE.exec(rest);
      if (accBlock) {
        const afterBrace = rest.slice(accBlock[0].length);
        const closeBrace = afterBrace.indexOf('}');
        if (closeBrace !== -1) {
          const tail = afterBrace.slice(closeBrace + 1).trim();
          if (tail.length === 0 || tail.startsWith('%%')) {
            validStatementLines.add(lineNumber);
            return true;
          }
          return false;
        }
        inAccDescr = true;
        accDescrOpenLine = lineNumber;
        return true;
      }

      // `accDescr` followed by `{` on a subsequent line (`common.langium`: `/accDescr\s*{[^}]*}/`)
      if (PIE_ACC_DESCR_BARE_RE.test(rest)) {
        pendingAccDescrBrace = true;
        accDescrOpenLine = lineNumber;
        return true;
      }
    }

    // PieSection: `label=STRING ":" value=NUMBER_PIE EOL`
    let label = preClosedLabel;
    if (label === undefined) {
      const ch = slice.charAt(pos);
      if (ch !== '"' && ch !== "'") {
        return false;
      }
      const quote = ch;
      let i = pos + 1;
      let closed = false;
      while (i < slice.length) {
        const cur = slice.charAt(i);
        if (cur === '\\') {
          if (i + 1 >= slice.length) {
            // Lone trailing `\` before EOL fails Langium `STRING` (`\\.` has no `/s` flag)
            return false;
          }
          i += 2;
          continue;
        }
        if (cur === quote) {
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        openString = {
          quote,
          openLine: lineNumber,
          openCol: baseColOffset + pos + 1,
          parts: [slice.slice(pos + 1)],
        };
        return true;
      }
      label = slice.slice(pos + 1, i);
      pos = i + 1;
    }

    while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
      pos++;
    }
    if (slice.charAt(pos) !== ':') {
      return false;
    }
    pos++;
    while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
      pos++;
    }
    const numSlice = slice.slice(pos);
    const numMatch = PIE_NUMBER_RE.exec(numSlice);
    if (!numMatch) {
      return false;
    }
    const numStr = numMatch[0];
    const valueCol = baseColOffset + pos + 1;
    pos += numStr.length;
    while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
      pos++;
    }
    if (pos < slice.length && !(slice.charAt(pos) === '%' && slice.charAt(pos + 1) === '%')) {
      return false;
    }

    const numericVal = Number(numStr);
    const entry: PieSectionEntry = {
      line: sectionStartLine,
      valueLine: lineNumber,
      valueCol,
      label,
      value: numericVal,
    };
    sections.push(entry);
    if (numericVal < 0) {
      firstNegativeSection ??= entry;
      return false;
    }
    validStatementLines.add(lineNumber);
    if (sectionStartLine !== lineNumber) {
      validStatementLines.add(sectionStartLine);
    }
    return true;
  };

  for (let i = safeStart; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    const rawLineInput =
      overrideLineIdx === i && overrideLineText !== undefined ? overrideLineText : rawLines[i];
    let rEnd = rawLineInput.length;
    while (rEnd > 0 && rawLineInput.charCodeAt(rEnd - 1) === 0x0d) {
      rEnd--;
    }
    const rawLine = rEnd === rawLineInput.length ? rawLineInput : rawLineInput.slice(0, rEnd);
    let processed = rawLine;
    let colOffset = 0;

    if (inDirective) {
      lineContexts[i].inDirective = true;
      const closeDir = rawLine.indexOf('}%%');
      if (closeDir !== -1) {
        inDirective = false;
        const afterClose = rawLine.slice(closeDir + 3);
        processed = afterClose.includes('%%{')
          ? stripInlineDirectivesLinear(afterClose)
          : afterClose;
        colOffset = closeDir + 3;
      } else {
        continue;
      }
    } else if (!openString && !inAccDescr && rawLine.includes('%%{')) {
      const openDir = rawLine.indexOf('%%{');
      const closeDir = rawLine.indexOf('}%%', openDir + 3);
      if (closeDir === -1) {
        inDirective = true;
        lineContexts[i].inDirective = true;
        processed = rawLine.slice(0, openDir);
      } else {
        processed = stripInlineDirectivesLinear(rawLine);
        if (processed.trim().length === 0) {
          lineContexts[i].inDirective = true;
          continue;
        }
        colOffset = computeLeadingDirectiveColOffset(rawLine, processed);
      }
    }

    if (processed.includes('<') && processed.includes('="')) {
      processed = normalizeHtmlTagQuotes(processed);
    }

    // Mirror `cleanupComments`: full-line `%%` comments (length > 2) are stripped before Langium
    const trimmedStart = processed.trimStart();
    if (
      trimmedStart.startsWith('%%') &&
      !trimmedStart.startsWith('%%{') &&
      trimmedStart.length > 2
    ) {
      lineContexts[i].isComment = true;
      continue;
    }

    if (pendingAccDescrBrace) {
      if (trimmedStart.length === 0) {
        lineContexts[i].inAccDescr = true;
        continue;
      }
      pendingAccDescrBrace = false;
      if (trimmedStart.startsWith('{')) {
        lineContexts[i].inAccDescr = true;
        const afterBrace = trimmedStart.slice(1);
        const closeBrace = afterBrace.indexOf('}');
        if (closeBrace !== -1) {
          const tail = afterBrace.slice(closeBrace + 1).trim();
          if (tail.length === 0 || tail.startsWith('%%')) {
            validStatementLines.add(accDescrOpenLine);
            validStatementLines.add(lineNumber);
          } else {
            valid = false;
          }
        } else {
          inAccDescr = true;
        }
        continue;
      }
      valid = false;
    }

    if (inAccDescr) {
      lineContexts[i].inAccDescr = true;
      const closeBrace = processed.indexOf('}');
      if (closeBrace !== -1) {
        inAccDescr = false;
        const tail = processed.slice(closeBrace + 1).trim();
        if (tail.length === 0 || tail.startsWith('%%')) {
          validStatementLines.add(accDescrOpenLine);
          validStatementLines.add(lineNumber);
        } else {
          valid = false;
        }
      }
      continue;
    }

    if (openString) {
      lineContexts[i].inMultilineString = true;
      let closeIdx = -1;
      let badTrailingEscape = false;
      for (let j = 0; j < processed.length; j++) {
        const cur = processed.charAt(j);
        if (cur === '\\') {
          if (j + 1 >= processed.length) {
            badTrailingEscape = true;
            break;
          }
          j++;
          continue;
        }
        if (cur === openString.quote) {
          closeIdx = j;
          break;
        }
      }
      if (badTrailingEscape) {
        openString = undefined;
        valid = false;
        continue;
      }
      if (closeIdx === -1) {
        openString.parts.push(processed);
        continue;
      }
      openString.parts.push(processed.slice(0, closeIdx));
      const fullLabel = openString.parts.join('\n');
      const startLine = openString.openLine;
      openString = undefined;
      const afterQuote = processed.slice(closeIdx + 1);
      if (
        !parsePieBodySlice(afterQuote, lineNumber, colOffset + closeIdx + 1, startLine, fullLabel)
      ) {
        valid = false;
      }
      continue;
    }

    if (trimmedStart.length === 0) {
      continue;
    }

    if (!seenHeader) {
      seenHeader = true;
      // Header line: `pie` [optional `showData`] [optional inline statement]
      let pos = 0;
      while (pos < processed.length && isPieHorizontalWs(processed.charAt(pos))) {
        pos++;
      }
      const afterLead = processed.slice(pos);
      if (!/^pie(?:(?=%%)|(?!\S))/.test(afterLead)) {
        valid = false;
        continue;
      }
      pos += 3;
      while (pos < processed.length && isPieHorizontalWs(processed.charAt(pos))) {
        pos++;
      }
      if (/^showData(?:(?=%%)|(?!\S))/.test(processed.slice(pos))) {
        hasShowDataOnHeader = true;
        pos += 8;
        while (pos < processed.length && isPieHorizontalWs(processed.charAt(pos))) {
          pos++;
        }
      }
      if (pos >= processed.length || processed.startsWith('%%', pos)) {
        validStatementLines.add(lineNumber);
        continue;
      }
      if (!parsePieBodySlice(processed.slice(pos), lineNumber, colOffset + pos, lineNumber)) {
        valid = false;
      }
      continue;
    }

    if (!parsePieBodySlice(processed, lineNumber, colOffset, lineNumber)) {
      valid = false;
    }
  }

  if (!seenHeader) {
    valid = false;
  }
  if (pendingAccDescrBrace) {
    valid = false;
  }
  if (inAccDescr) {
    unclosedAccDescrLine = accDescrOpenLine;
    valid = false;
  }
  if (openString) {
    unclosedString = {
      line: openString.openLine,
      col: openString.openCol,
      quote: openString.quote,
    };
    valid = false;
  }

  return {
    headerIdx,
    lineContexts,
    hasShowDataOnHeader,
    sections,
    firstNegativeSection,
    unclosedAccDescrLine,
    unclosedString,
    validStatementLines,
    valid,
  };
};

/**
 * Single-pass O(N) Pie structure scanner mirroring `pie.langium`, `common.langium`,
 * `pieDb.ts` (`value < 0`), `normalizeHtmlTagQuotes`, and `cleanupComments`.
 */
export function scanPieStructure(
  rawLines: readonly string[],
  headerIdx: number
): PieDiagramStructure {
  return scanPieCore(rawLines, headerIdx);
}

/**
 * O(N) round-trip gate for single-line Pie `Try:` suggestions. Replaces
 * `rawLines[lineNumber - 1]` with `candidateLine` and returns `true` iff the entire
 * Pie diagram lexes, parses, and passes `pieDb` non-negative slice checks cleanly.
 */
export function simulatePatchedPie(
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidateLine: string
): boolean {
  if (lineNumber < 1 || lineNumber > rawLines.length) {
    return false;
  }
  return scanPieCore(rawLines, headerIdx, lineNumber - 1, candidateLine).valid;
}

const PIE_FULLWIDTH_DIGIT_OFFSET = 0xff10 - 0x30;

const formatPieSuggestion = (
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidate: string | undefined
): string | undefined => {
  if (!candidate || candidate.length > MAX_SUGGESTION_LENGTH) {
    return undefined;
  }
  return simulatePatchedPie(rawLines, headerIdx, lineNumber, candidate)
    ? candidate.trim()
    : undefined;
};

const splitPieCodeAndComment = (text: string): { code: string; comment: string } => {
  let quote: '"' | "'" | undefined;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (quote) {
      if (ch === '\\' && i + 1 < text.length) {
        i++;
        continue;
      }
      if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '%' && text.charAt(i + 1) === '%') {
      if (text.charAt(i + 2) === '{') {
        const closeDir = text.indexOf('}%%', i + 3);
        if (closeDir !== -1) {
          i = closeDir + 2;
          continue;
        }
      }
      let commentStart = i;
      while (commentStart > 0 && isPieHorizontalWs(text.charAt(commentStart - 1))) {
        commentStart--;
      }
      return { code: text.slice(0, commentStart), comment: text.slice(commentStart) };
    }
  }
  return { code: text, comment: '' };
};

const quotePieLabel = (label: string): string | undefined => {
  if (label.length === 0 || label.endsWith('\\')) {
    return undefined;
  }
  if (!label.includes('"')) {
    return `"${label}"`;
  }
  if (!label.includes("'")) {
    return `'${label}'`;
  }
  return undefined;
};

interface NormalizedPieValueResult {
  cleaned?: string;
  reason: string;
}

const PIE_THOUSANDS_COMMA_RE = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const PIE_SCIENTIFIC_RE = /^\d+(?:\.\d+)?[Ee][+-]?\d+$/;
const PIE_CURRENCY_PREFIX_RE = /^(?:[$£¥€]|(?:usd|eur|gbp|cny|rmb)[\t ]+)/i;
const PIE_CURRENCY_SUFFIXES = ['usd', 'eur', 'gbp', 'cny', 'rmb', 'pts', 'pt', 'px'] as const;

const stripPieTrailingCurrencyOrUnit = (value: string): string | undefined => {
  const lower = value.toLowerCase();
  for (const suffix of PIE_CURRENCY_SUFFIXES) {
    if (lower.endsWith(suffix) && value.length > suffix.length) {
      const before = value.slice(0, value.length - suffix.length);
      const prevChar = before.charAt(before.length - 1);
      // Require digit or whitespace immediately before unit/currency suffix (never split arbitrary words)
      if (isPieHorizontalWs(prevChar) || (prevChar >= '0' && prevChar <= '9')) {
        return before.trimEnd();
      }
    }
  }
  return undefined;
};

const normalizePieNumericValue = (rawVal: string): NormalizedPieValueResult => {
  const trimmed = rawVal.trim();
  if (trimmed.length === 0) {
    return { reason: 'missing' };
  }

  let work = trimmed;
  let reason = 'non-numeric';

  // Unwrap quoted number (`"45"` or `'45'`)
  if (
    work.length >= 2 &&
    ((work.startsWith('"') && work.endsWith('"')) || (work.startsWith("'") && work.endsWith("'")))
  ) {
    work = work.slice(1, -1).trim();
    reason = 'quoted';
  }

  // Strip trailing `;` or `,`
  if (work.endsWith(';') || work.endsWith(',')) {
    const stripped = work.slice(0, -1).trimEnd();
    if (stripped.length > 0) {
      work = stripped;
      if (reason === 'non-numeric') {
        reason = 'trailing-punctuation';
      }
    }
  }

  // Strip trailing `%`
  if (work.endsWith('%')) {
    work = work.slice(0, -1).trimEnd();
    reason = 'percent';
  }

  // Strip leading currency symbol/code (`$100`, `€50`, `¥200`, `£75`, `USD 100`)
  const prefixMatch = PIE_CURRENCY_PREFIX_RE.exec(work);
  if (prefixMatch) {
    work = work.slice(prefixMatch[0].length).trimStart();
    if (reason === 'non-numeric') {
      reason = 'currency';
    }
  }

  // Strip trailing currency/unit code (`100 USD`, `40px`, `40pts`)
  const strippedUnit = stripPieTrailingCurrencyOrUnit(work);
  if (strippedUnit !== undefined) {
    work = strippedUnit;
    if (reason === 'non-numeric') {
      reason = 'unit';
    }
  }

  // Strip leading `+`
  if (work.startsWith('+')) {
    work = work.slice(1).trimStart();
    if (reason === 'non-numeric') {
      reason = 'leading-plus';
    }
  }

  // Strip thousands separators (`1,200` / `1,200,500.50`)
  if (PIE_THOUSANDS_COMMA_RE.test(work)) {
    work = work.replaceAll(',', '');
    if (reason === 'non-numeric') {
      reason = 'thousands-comma';
    }
  }

  // Leading decimal dot (`.5` -> `0.5`)
  if (/^\.\d+$/.test(work)) {
    work = `0${work}`;
    if (reason === 'non-numeric') {
      reason = 'leading-dot';
    }
  }

  // Trailing decimal dot (`5.` -> `5`)
  if (/^\d+\.$/.test(work)) {
    work = work.slice(0, -1);
    if (reason === 'non-numeric') {
      reason = 'trailing-dot';
    }
  }

  // Leading zero integer (`05` -> `5`, `00` -> `0`)
  if (/^0\d+$/.test(work)) {
    let idx = 0;
    while (idx < work.length - 1 && work.charAt(idx) === '0') {
      idx++;
    }
    work = work.slice(idx);
    if (reason === 'non-numeric') {
      reason = 'leading-zero';
    }
  }

  // Scientific notation (`1e3` -> `1000`)
  if (PIE_SCIENTIFIC_RE.test(work)) {
    const parsed = Number(work);
    const plain = Number.isFinite(parsed) && parsed >= 0 ? String(parsed) : '';
    if (plain.length > 0 && !/[Ee]/.test(plain) && PIE_NUMBER_RE.test(plain)) {
      work = plain;
      if (reason === 'non-numeric') {
        reason = 'scientific';
      }
    }
  }

  if (PIE_NUMBER_RE.test(work)) {
    const fullMatch = PIE_NUMBER_RE.exec(work);
    if (fullMatch && fullMatch[0] === work && Number(work) >= 0) {
      return { cleaned: work, reason };
    }
  }

  return { reason };
};

const detectPieDomainErrors = (
  message: string,
  rawLines: readonly string[],
  baseLine: number,
  baseColumn: number,
  headerIdx: number,
  structure: PieDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  if (!/negative values are not allowed in pie charts/i.test(message)) {
    return undefined;
  }

  let line = baseLine;
  let col = baseColumn;
  const baseRaw = rawLines[baseLine - 1] ?? '';
  if (baseRaw.charAt(baseColumn - 1) !== '-' && structure.firstNegativeSection) {
    const fallbackRaw = rawLines[structure.firstNegativeSection.valueLine - 1] ?? '';
    if (fallbackRaw.charAt(structure.firstNegativeSection.valueCol - 1) === '-') {
      line = structure.firstNegativeSection.valueLine;
      col = structure.firstNegativeSection.valueCol;
    }
  }

  const targetRaw = rawLines[line - 1] ?? '';
  let candidate: string | undefined;
  if (targetRaw.charAt(col - 1) === '-') {
    candidate = targetRaw.slice(0, col - 1) + targetRaw.slice(col);
  }

  return {
    code: 'PIE_NEGATIVE_VALUE',
    line,
    column: col,
    hint: "Pie chart slice values must be non-negative (>= 0). Remove the leading '-' or replace with a non-negative number.",
    suggestion: formatPieSuggestion(rawLines, headerIdx, line, candidate),
  };
};

const normalizePieFullwidthValue = (
  rawValue: string,
  valueStartOffset: number
): {
  fixed: string;
  firstBadCol?: number;
  issues: { col: number; token: string; ascii: string }[];
} => {
  const issues: { col: number; token: string; ascii: string }[] = [];
  let out = '';
  let lastCopied = 0;

  for (let i = 0; i < rawValue.length; i++) {
    const ch = rawValue.charAt(i);
    const code = rawValue.charCodeAt(i);
    if (code >= 0xff10 && code <= 0xff19) {
      const ascii = String.fromCharCode(code - PIE_FULLWIDTH_DIGIT_OFFSET);
      issues.push({ col: valueStartOffset + i + 1, token: ch, ascii });
      out += rawValue.slice(lastCopied, i) + ascii;
      lastCopied = i + 1;
    } else if (ch === '．') {
      issues.push({ col: valueStartOffset + i + 1, token: ch, ascii: '.' });
      out += rawValue.slice(lastCopied, i) + '.';
      lastCopied = i + 1;
    } else if (ch === '－') {
      issues.push({ col: valueStartOffset + i + 1, token: ch, ascii: '-' });
      out += rawValue.slice(lastCopied, i) + '-';
      lastCopied = i + 1;
    } else if (ch === '。') {
      const prevCode = i > 0 ? rawValue.charCodeAt(i - 1) : 0;
      const nextCode = i + 1 < rawValue.length ? rawValue.charCodeAt(i + 1) : 0;
      const prevIsDigit =
        (prevCode >= 0x30 && prevCode <= 0x39) || (prevCode >= 0xff10 && prevCode <= 0xff19);
      const nextIsDigit =
        (nextCode >= 0x30 && nextCode <= 0x39) || (nextCode >= 0xff10 && nextCode <= 0xff19);
      if (prevIsDigit && nextIsDigit) {
        issues.push({ col: valueStartOffset + i + 1, token: ch, ascii: '.' });
        out += rawValue.slice(lastCopied, i) + '.';
        lastCopied = i + 1;
      } else if (rawValue.slice(i + 1).trim().length === 0) {
        issues.push({ col: valueStartOffset + i + 1, token: ch, ascii: '(remove)' });
        out += rawValue.slice(lastCopied, i);
        lastCopied = i + 1;
      }
    } else if (ch === '；' || ch === '，' || ch === '％') {
      issues.push({ col: valueStartOffset + i + 1, token: ch, ascii: '(remove)' });
      out += rawValue.slice(lastCopied, i);
      lastCopied = i + 1;
    }
  }

  const fixed = lastCopied === 0 ? rawValue : out + rawValue.slice(lastCopied);
  return {
    fixed: fixed.trimEnd(),
    firstBadCol: issues[0]?.col,
    issues,
  };
};

const scanPieSliceForFullwidth = (
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  linePrefix: string,
  sliceCode: string,
  comment: string
): DiagnosticMistakeMatch | undefined => {
  const trimmedCode = sliceCode.trimEnd();
  if (trimmedCode.length === 0) {
    return undefined;
  }

  const baseOffset = linePrefix.length;
  const issues: { col: number; token: string; ascii: string }[] = [];
  const firstCh = trimmedCode.charAt(0);

  let labelFixed = '';
  let afterLabelIdx = -1;

  if (firstCh === '"' || firstCh === "'") {
    // ASCII opening quote: scan for matching ASCII closer, OR mixed full-width closing quote before `:`/`：`
    let i = 1;
    let closedAscii = false;
    while (i < trimmedCode.length) {
      const c = trimmedCode.charAt(i);
      if (c === '\\' && i + 1 < trimmedCode.length) {
        i += 2;
        continue;
      }
      if (c === firstCh) {
        closedAscii = true;
        break;
      }
      i++;
    }
    if (closedAscii) {
      labelFixed = trimmedCode.slice(0, i + 1);
      afterLabelIdx = i + 1;
    } else {
      // Check for mixed full-width closing quote (`"苹果” : 40` or `'苹果’ : 40`)
      const closeFullQuote = firstCh === '"' ? '”' : '’';
      const altFullQuote = firstCh === '"' ? '“' : '‘';
      let badCloseIdx = trimmedCode.lastIndexOf(closeFullQuote);
      if (badCloseIdx <= 0) {
        badCloseIdx = trimmedCode.lastIndexOf(altFullQuote);
      }
      if (badCloseIdx > 0) {
        const tailAfterQuote = trimmedCode.slice(badCloseIdx + 1).trimStart();
        if (tailAfterQuote.startsWith(':') || tailAfterQuote.startsWith('：')) {
          issues.push({
            col: baseOffset + badCloseIdx + 1,
            token: trimmedCode.charAt(badCloseIdx),
            ascii: firstCh,
          });
          labelFixed = trimmedCode.slice(0, badCloseIdx) + firstCh;
          afterLabelIdx = badCloseIdx + 1;
        }
      }
    }
  } else if (firstCh === '“' || firstCh === '”' || firstCh === '‘' || firstCh === '’') {
    const asciiQuote = firstCh === '‘' || firstCh === '’' ? "'" : '"';
    const closeCandidates =
      asciiQuote === '"' ? (['”', '“', '"'] as const) : (['’', '‘', "'"] as const);
    let closeIdx = -1;
    for (let i = 1; i < trimmedCode.length; i++) {
      const c = trimmedCode.charAt(i);
      if (c === closeCandidates[0] || c === closeCandidates[1] || c === closeCandidates[2]) {
        const after = trimmedCode.slice(i + 1).trimStart();
        if (after.startsWith(':') || after.startsWith('：')) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx !== -1) {
      issues.push({ col: baseOffset + 1, token: firstCh, ascii: asciiQuote });
      const closeCh = trimmedCode.charAt(closeIdx);
      if (closeCh !== asciiQuote) {
        issues.push({ col: baseOffset + closeIdx + 1, token: closeCh, ascii: asciiQuote });
      }
      labelFixed = `${asciiQuote}${trimmedCode.slice(1, closeIdx)}${asciiQuote}`;
      afterLabelIdx = closeIdx + 1;
    }
  }

  if (afterLabelIdx === -1) {
    // Unquoted label with full-width `：` separator (`苹果 ： 40`)
    const fullColonIdx = trimmedCode.indexOf('：');
    if (fullColonIdx <= 0) {
      return undefined;
    }
    const rawLabel = trimmedCode.slice(0, fullColonIdx).trimEnd();
    if (
      rawLabel.length === 0 ||
      rawLabel.includes(':') ||
      /^(?:title|acctitle|accdescr)(?:[\t :]|$)/i.test(rawLabel)
    ) {
      return undefined;
    }
    const afterColonRaw = trimmedCode.slice(fullColonIdx + 1);
    const valNorm = normalizePieFullwidthValue(afterColonRaw, baseOffset + fullColonIdx + 1);
    const valueTrimmed = valNorm.fixed.trim();
    const cleanedNum = normalizePieNumericValue(valueTrimmed).cleaned;
    if (!cleanedNum) {
      return undefined;
    }
    const quoted = quotePieLabel(rawLabel);
    issues.push({ col: baseOffset + fullColonIdx + 1, token: '：', ascii: ':' });
    for (const vIssue of valNorm.issues) {
      if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
        issues.push(vIssue);
      }
    }
    const candidate = quoted ? `${linePrefix}${quoted} : ${cleanedNum}${comment}` : undefined;
    const issueLines = issues.map(
      (item) =>
        `  line ${lineNumber}, col ${item.col}: full-width '${item.token}' -> use '${item.ascii}'`
    );
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: issues[0].col,
      hint: `Full-width punctuation detected in pie slice:\n${issueLines.join('\n')}`,
      suggestion: formatPieSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  // Scan separator and value after the closed label
  let sepIdx = afterLabelIdx;
  while (sepIdx < trimmedCode.length && isPieHorizontalWs(trimmedCode.charAt(sepIdx))) {
    sepIdx++;
  }
  const sepWs = trimmedCode.slice(afterLabelIdx, sepIdx);
  const sepCh = trimmedCode.charAt(sepIdx);
  if (sepCh !== ':' && sepCh !== '：') {
    return undefined;
  }
  if (sepCh === '：') {
    issues.push({ col: baseOffset + sepIdx + 1, token: '：', ascii: ':' });
  }

  const afterSepRaw = trimmedCode.slice(sepIdx + 1);
  const valNorm = normalizePieFullwidthValue(afterSepRaw, baseOffset + sepIdx + 1);
  for (const vIssue of valNorm.issues) {
    if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
      issues.push(vIssue);
    }
  }

  if (issues.length === 0) {
    return undefined;
  }

  const candidate = `${linePrefix}${labelFixed}${sepWs}:${valNorm.fixed}${comment}`;
  const issueLines = issues.map(
    (item) =>
      `  line ${lineNumber}, col ${item.col}: full-width '${item.token}' -> use '${item.ascii}'`
  );
  return {
    code: 'FULLWIDTH_PUNCTUATION',
    line: lineNumber,
    column: issues[0].col,
    hint: `Full-width punctuation detected in pie slice:\n${issueLines.join('\n')}`,
    suggestion: formatPieSuggestion(rawLines, headerIdx, lineNumber, candidate),
  };
};

const scanPieLineForFullwidth = (
  rawLines: readonly string[],
  line: string,
  lineNumber: number,
  headerIdx: number,
  structure: PieDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  if (lineNumber < headerIdx + 1 || structure.validStatementLines.has(lineNumber)) {
    return undefined;
  }
  const ctx = structure.lineContexts[lineNumber - 1];
  if (ctx?.inDirective || ctx?.isComment || ctx?.inAccDescr || ctx?.inMultilineString) {
    return undefined;
  }

  const { prefix, rest } = splitLeadingInlineDirectives(line);
  if (rest.length === 0) {
    return undefined;
  }
  const { code, comment } = splitPieCodeAndComment(rest);
  const trimmedCode = code.trimEnd();
  if (trimmedCode.length === 0) {
    return undefined;
  }

  // Header line (`pie ...`): NEVER flag full-width punctuation inside a valid `title ...`
  if (lineNumber === headerIdx + 1) {
    if (!/^pie(?:(?=%%)|(?!\S)|[，：；])/i.test(trimmedCode)) {
      return undefined;
    }
    let pos = 3;
    while (pos < trimmedCode.length && isPieHorizontalWs(trimmedCode.charAt(pos))) {
      pos++;
    }
    const chAfterPie = trimmedCode.charAt(pos);
    if (chAfterPie === '：' || chAfterPie === '；' || chAfterPie === '，') {
      const afterBad = trimmedCode.slice(pos + 1).trim();
      const candidate =
        afterBad.length === 0
          ? `${prefix}pie${comment}`
          : /^showdata$/i.test(afterBad)
            ? `${prefix}pie showData${comment}`
            : undefined;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: prefix.length + pos + 1,
        hint: `Full-width '${chAfterPie}' is not allowed after 'pie'. Remove '${chAfterPie}' from the header line.`,
        suggestion: formatPieSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }

    if (/^showdata(?:(?=%%)|(?!\S)|[，：；])/i.test(trimmedCode.slice(pos))) {
      pos += 8;
      while (pos < trimmedCode.length && isPieHorizontalWs(trimmedCode.charAt(pos))) {
        pos++;
      }
      const chAfterShow = trimmedCode.charAt(pos);
      if (chAfterShow === '：' || chAfterShow === '；' || chAfterShow === '，') {
        const afterBad = trimmedCode.slice(pos + 1).trim();
        const candidate = afterBad.length === 0 ? `${prefix}pie showData${comment}` : undefined;
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: prefix.length + pos + 1,
          hint: `Full-width '${chAfterShow}' is not allowed after 'showData'. Remove '${chAfterShow}' from the header line.`,
          suggestion: formatPieSuggestion(rawLines, headerIdx, lineNumber, candidate),
        };
      }
    }

    const headerTail = trimmedCode.slice(pos);
    if (headerTail.length === 0) {
      return undefined;
    }
    // Free-text `title ...` on header line: preserve all Chinese/full-width punctuation!
    if (/^title(?:[\t ]|$)/i.test(headerTail)) {
      return undefined;
    }
    // Glued full-width `title：...` on header line
    if (/^title：/i.test(headerTail)) {
      const body = headerTail.slice(6).trimStart();
      const headPrefix = `${prefix}${trimmedCode.slice(0, pos)}`;
      const candidate = `${headPrefix}title ${body}${comment}`;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: prefix.length + pos + 6,
        hint: "Full-width '：' after 'title' breaks the pie parser. Use a space instead ('title ...').",
        suggestion: formatPieSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
    // Inline slice on header line (`pie “苹果” ： 40`)
    return scanPieSliceForFullwidth(
      rawLines,
      headerIdx,
      lineNumber,
      `${prefix}${trimmedCode.slice(0, pos)}`,
      headerTail,
      comment
    );
  }

  // Body free-text directives: NEVER flag full-width punctuation inside valid `title` / `accTitle:` / `accDescr:` / `accDescr {`
  if (
    /^title(?:[\t ]|$)/i.test(trimmedCode) ||
    /^acctitle[\t ]*:/i.test(trimmedCode) ||
    /^accdescr[\t ]*[:{]/i.test(trimmedCode)
  ) {
    return undefined;
  }

  // Glued full-width `title：...`
  if (/^title：/i.test(trimmedCode)) {
    const body = trimmedCode.slice(6).trimStart();
    const candidate = `${prefix}title ${body}${comment}`;
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: prefix.length + 6,
      hint: "Full-width '：' after 'title' breaks the pie parser. Use a space instead ('title ...').",
      suggestion: formatPieSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  // Full-width `accTitle：...` or `accDescr：...`
  const fullDirectiveColon = /^(acctitle|accdescr)([\t ]*)：/i.exec(trimmedCode);
  if (fullDirectiveColon) {
    const canonicalKw =
      fullDirectiveColon[1].toLowerCase() === 'acctitle' ? 'accTitle' : 'accDescr';
    const colonCol =
      prefix.length + fullDirectiveColon[1].length + fullDirectiveColon[2].length + 1;
    const afterColon = trimmedCode.slice(fullDirectiveColon[0].length);
    const spacedAfter =
      afterColon.length > 0 && !isPieHorizontalWs(afterColon.charAt(0))
        ? ` ${afterColon}`
        : afterColon;
    const candidate = `${prefix}${canonicalKw}:${spacedAfter}${comment}`;
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: colonCol,
      hint: `Full-width '：' in '${canonicalKw}' directive. Use ASCII ':' instead.`,
      suggestion: formatPieSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  // Full-width `accDescr ｛...｝`
  const fullAccBrace = /^(accdescr[\t ]*)｛/i.exec(trimmedCode);
  if (fullAccBrace) {
    const braceCol = prefix.length + fullAccBrace[1].length + 1;
    let bodyAfter = trimmedCode.slice(fullAccBrace[0].length);
    if (bodyAfter.endsWith('｝')) {
      bodyAfter = `${bodyAfter.slice(0, -1)}}`;
    }
    const candidate = `${prefix}accDescr {${bodyAfter}${comment}`;
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: braceCol,
      hint: "Full-width '｛' in 'accDescr' block. Use ASCII '{' and '}' instead.",
      suggestion: formatPieSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  return scanPieSliceForFullwidth(rawLines, headerIdx, lineNumber, prefix, trimmedCode, comment);
};

const detectPieHeaderSyntaxMistake = (
  rawLines: readonly string[],
  headerIdx: number,
  structure: PieDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const headerLineNumber = headerIdx + 1;
  if (structure.validStatementLines.has(headerLineNumber)) {
    return undefined;
  }
  const rawHeader = rawLines[headerIdx] ?? '';
  const { prefix, rest } = splitLeadingInlineDirectives(rawHeader);
  const { code, comment } = splitPieCodeAndComment(rest);
  const trimmed = code.trimEnd();
  if (trimmed.length === 0) {
    return undefined;
  }

  // Invalid glued header keyword (`pieChart`, `pie-chart`, `pieDiagram`)
  const gluedMatch = /^(pie(?:chart|diagram|-chart|-diagram|-v\d+))\b(.*)$/i.exec(trimmed);
  if (gluedMatch) {
    const afterGlued = gluedMatch[2].trim();
    const candidate = afterGlued.length === 0 ? `${prefix}pie${comment}` : undefined;
    return {
      code: 'PIE_HEADER_SYNTAX',
      line: headerLineNumber,
      column: prefix.length + 1,
      hint: `Invalid pie header '${truncateHintExcerpt(gluedMatch[1])}'. Use 'pie' (optionally followed by 'showData' or 'title ...').`,
      suggestion: formatPieSuggestion(rawLines, headerIdx, headerLineNumber, candidate),
    };
  }

  if (!/^pie(?:[\s:;-]|$)/i.test(trimmed)) {
    return undefined;
  }

  const afterPie = trimmed.slice(3);
  const afterPieTrim = afterPie.trimStart();
  const afterPieCol = prefix.length + 3 + (afterPie.length - afterPieTrim.length) + 1;

  // Stray punctuation or flowchart direction/extra word (`pie:`, `pie ;`, `pie chart`, `pie TD`)
  if (/^(?:[:;]|(?:chart|diagram|td|tb|lr|rl|bt)(?:[\t :;]|$))/i.test(afterPieTrim)) {
    const pureStraySuffix = /^(?:[:;][\t ]*)?(?:chart|diagram|td|tb|lr|rl|bt)?[\t :;]*$/i.test(
      afterPieTrim
    );
    const candidate = pureStraySuffix ? `${prefix}pie${comment}` : undefined;
    return {
      code: 'PIE_HEADER_SYNTAX',
      line: headerLineNumber,
      column: afterPieCol,
      hint: `Unexpected '${truncateHintExcerpt(afterPieTrim, 24)}' on the 'pie' header line. Start with 'pie' (or 'pie showData').`,
      suggestion: formatPieSuggestion(rawLines, headerIdx, headerLineNumber, candidate),
    };
  }

  // Misspelled/mis-cased `showData` (`show_data` / `show-data` / `show data`) + optional `title ...`
  const badShowData = /^(show[\t _-]?data)(?:[\t ]+(title)(?:(:)|(?=[\t ]|$))[\t ]*(.*))?$/i.exec(
    afterPieTrim
  );
  if (badShowData) {
    const rawShow = badShowData[1];
    const rawTitleKw = badShowData[2];
    const titleColon = badShowData[3] ?? '';
    const titleBody = (badShowData[4] ?? '').trimStart();
    if (rawShow !== 'showData') {
      const titlePart = rawTitleKw ? (titleBody.length > 0 ? ` title ${titleBody}` : ' title') : '';
      const candidate = `${prefix}pie showData${titlePart}${comment}`;
      return {
        code: 'PIE_HEADER_SYNTAX',
        line: headerLineNumber,
        column: afterPieCol,
        hint: `Invalid option '${rawShow}' on the 'pie' header. Use exact camelCase 'showData' ('pie showData').`,
        suggestion: formatPieSuggestion(rawLines, headerIdx, headerLineNumber, candidate),
      };
    }
    if (rawTitleKw && (rawTitleKw !== 'title' || titleColon === ':')) {
      const titleCol =
        prefix.length + 3 + (afterPie.length - afterPieTrim.length) + rawShow.length + 2;
      const titlePart = titleBody.length > 0 ? ` title ${titleBody}` : ' title';
      const candidate = `${prefix}pie showData${titlePart}${comment}`;
      return {
        code: 'PIE_HEADER_SYNTAX',
        line: headerLineNumber,
        column: titleCol,
        hint:
          titleColon === ':'
            ? "Pie 'title' takes a space, not a colon. Write 'pie showData title ...' instead of 'title:'."
            : `'title' in pie charts is case-sensitive lowercase ('title', not '${rawTitleKw}').`,
        suggestion: formatPieSuggestion(rawLines, headerIdx, headerLineNumber, candidate),
      };
    }
  }

  // `pie title: Sales` or `pie Title Sales`
  const headerTitleMatch = /^(title)(?:(:)|(?=[\t ]|$))[\t ]*(.*)$/i.exec(afterPieTrim);
  if (headerTitleMatch) {
    const rawTitleKw = headerTitleMatch[1];
    const titleColon = headerTitleMatch[2];
    const titleBody = (headerTitleMatch[3] ?? '').trimStart();
    if (titleColon === ':' || rawTitleKw !== 'title') {
      const titlePart = titleBody.length > 0 ? ` title ${titleBody}` : ' title';
      const candidate = `${prefix}pie${titlePart}${comment}`;
      return {
        code: 'PIE_HEADER_SYNTAX',
        line: headerLineNumber,
        column: titleColon === ':' ? afterPieCol + rawTitleKw.length : afterPieCol,
        hint:
          titleColon === ':'
            ? "Pie 'title' takes a space, not a colon. Write 'pie title ...' instead of 'pie title:'."
            : `'title' in pie charts is case-sensitive lowercase ('title', not '${rawTitleKw}').`,
        suggestion: formatPieSuggestion(rawLines, headerIdx, headerLineNumber, candidate),
      };
    }
  }

  return undefined;
};

const detectPieSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  headerIdx: number,
  structure: PieDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const headerLine = headerIdx + 1;
  const primaryLine = Math.max(headerLine, Math.min(mappedLine, rawLines.length));

  // P0a: Unclosed quoted slice label (`"Apples : 45` or inline `pie "Apples : 45`)
  if (structure.unclosedString) {
    const { line, col, quote } = structure.unclosedString;
    const openRaw = rawLines[line - 1] ?? '';
    const { prefix, rest } = splitLeadingInlineDirectives(openRaw);
    const { code, comment } = splitPieCodeAndComment(rest);
    const trimmed = code.trimEnd();
    let candidate: string | undefined;
    const quoteIdxInTrimmed = Math.max(0, col - 1 - prefix.length);
    if (trimmed.charAt(quoteIdxInTrimmed) === quote) {
      const beforeQuote = trimmed.slice(0, quoteIdxInTrimmed);
      const colonIdx = trimmed.indexOf(':', quoteIdxInTrimmed + 1);
      if (colonIdx > quoteIdxInTrimmed + 1) {
        const rawLabelPart = trimmed.slice(quoteIdxInTrimmed + 1, colonIdx).trimEnd();
        const rawValPart = trimmed.slice(colonIdx + 1).trim();
        const normVal = normalizePieNumericValue(rawValPart);
        if (rawLabelPart.length > 0 && normVal.cleaned) {
          candidate = `${prefix}${beforeQuote}${quote}${rawLabelPart}${quote} : ${normVal.cleaned}${comment}`;
        }
      }
    }
    return {
      code: 'PIE_UNCLOSED_STRING',
      line,
      column: col,
      hint: `Unclosed quoted slice label (${quote}...${quote}) opened on line ${line}. Close the label with '${quote}' before ': <value>'.`,
      suggestion: formatPieSuggestion(rawLines, headerIdx, line, candidate),
    };
  }

  // P0b: Unclosed `accDescr {` block
  if (structure.unclosedAccDescrLine !== undefined) {
    const openRaw = rawLines[structure.unclosedAccDescrLine - 1] ?? '';
    const openCol = Math.max(1, openRaw.indexOf('{') + 1);
    return {
      code: 'PIE_HEADER_SYNTAX',
      line: structure.unclosedAccDescrLine,
      column: openCol,
      hint: `Unclosed 'accDescr {' block opened on line ${structure.unclosedAccDescrLine}. Add a closing '}' on its own line.`,
    };
  }

  // P1a: Header-line syntax mistakes (`pie:`, `pieChart`, `pie TD`, wrong-case `showData`, `pie title: ...`)
  const headerHit = detectPieHeaderSyntaxMistake(rawLines, headerIdx, structure);
  if (headerHit) {
    return headerHit;
  }

  const candidateLines = [primaryLine];
  if (primaryLine - 1 >= headerLine) {
    candidateLines.push(primaryLine - 1);
  }

  for (const lineNum of candidateLines) {
    if (structure.validStatementLines.has(lineNum)) {
      continue;
    }
    const ctx = structure.lineContexts[lineNum - 1];
    if (ctx?.inDirective || ctx?.isComment || ctx?.inAccDescr || ctx?.inMultilineString) {
      continue;
    }

    const rawLine = rawLines[lineNum - 1] ?? '';
    const { prefix, rest } = splitLeadingInlineDirectives(rawLine);
    const { code, comment } = splitPieCodeAndComment(rest);
    let trimmed = code.trimEnd();
    let slicePrefix = prefix;

    // On header line with inline slice (e.g. `pie Apples : 45` or `pie "A" : 45%`), peel `pie` [+ `showData`]
    if (lineNum === headerLine) {
      if (!/^pie[\t ]+/i.test(trimmed)) {
        continue;
      }
      let pos = 3;
      while (pos < trimmed.length && isPieHorizontalWs(trimmed.charAt(pos))) {
        pos++;
      }
      if (/^showData[\t ]+/.test(trimmed.slice(pos))) {
        pos += 8;
        while (pos < trimmed.length && isPieHorizontalWs(trimmed.charAt(pos))) {
          pos++;
        }
      }
      slicePrefix = `${prefix}${trimmed.slice(0, pos)}`;
      trimmed = trimmed.slice(pos);
    }

    if (trimmed.length === 0) {
      continue;
    }

    const baseOffset = slicePrefix.length;

    // P1b: Body directive mistakes (`showData` on its own line, `title:`, `Title`, `accTitle` missing `:`, `accDescr` missing `:`)
    if (lineNum > headerLine) {
      if (/^show[\t _-]?data$/i.test(trimmed)) {
        return {
          code: 'PIE_HEADER_SYNTAX',
          line: lineNum,
          column: baseOffset + 1,
          hint: "'showData' must appear on the 'pie' header line ('pie showData'), not on a separate line.",
        };
      }

      const bodyTitleMatch = /^(title)(?:(:)|(?=[\t ]|$))[\t ]*(.*)$/i.exec(trimmed);
      if (bodyTitleMatch) {
        const rawKw = bodyTitleMatch[1];
        const hasColon = bodyTitleMatch[2] === ':';
        const body = (bodyTitleMatch[3] ?? '').trimStart();
        if (hasColon || rawKw !== 'title') {
          const candidate =
            body.length > 0
              ? `${slicePrefix}title ${body}${comment}`
              : `${slicePrefix}title${comment}`;
          return {
            code: 'PIE_HEADER_SYNTAX',
            line: lineNum,
            column: hasColon ? baseOffset + rawKw.length + 1 : baseOffset + 1,
            hint: hasColon
              ? "Pie 'title' takes a space, not a colon. Write 'title ...' instead of 'title:'."
              : `'title' in pie charts is case-sensitive lowercase ('title', not '${rawKw}').`,
            suggestion: formatPieSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
      }

      const accDirMatch = /^(acctitle|accdescr)(?:([\t ]*)(:)([\t ]*.*)|[\t ]+([^\t {].*))$/i.exec(
        trimmed
      );
      if (accDirMatch) {
        const rawKw = accDirMatch[1];
        const canonicalKw = rawKw.toLowerCase() === 'acctitle' ? 'accTitle' : 'accDescr';
        if (accDirMatch[3] === ':' && rawKw !== canonicalKw) {
          const candidate = `${slicePrefix}${canonicalKw}${accDirMatch[2]}:${accDirMatch[4]}${comment}`;
          return {
            code: 'PIE_HEADER_SYNTAX',
            line: lineNum,
            column: baseOffset + 1,
            hint: `'${canonicalKw}' is case-sensitive. Use exact camelCase '${canonicalKw}: ...'.`,
            suggestion: formatPieSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
        if (accDirMatch[5] !== undefined) {
          const candidate = `${slicePrefix}${canonicalKw}: ${accDirMatch[5]}${comment}`;
          return {
            code: 'PIE_HEADER_SYNTAX',
            line: lineNum,
            column: baseOffset + rawKw.length + 1,
            hint: `'${canonicalKw}' requires a colon (':') before its text. Write '${canonicalKw}: ...'.`,
            suggestion: formatPieSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
      }
    }

    // Check whether line starts with an ASCII quoted slice label (`"..."` or `'...'`)
    const firstCh = trimmed.charAt(0);
    if (firstCh === '"' || firstCh === "'") {
      let closeIdx = -1;
      let trailingBackslash = false;
      for (let i = 1; i < trimmed.length; i++) {
        const c = trimmed.charAt(i);
        if (c === '\\') {
          if (i + 1 >= trimmed.length) {
            trailingBackslash = true;
            break;
          }
          i++;
          continue;
        }
        if (c === firstCh) {
          closeIdx = i;
          break;
        }
      }
      if (trailingBackslash) {
        return {
          code: 'PIE_UNCLOSED_STRING',
          line: lineNum,
          column: baseOffset + trimmed.length,
          hint: "A pie slice label cannot end a line with a trailing backslash ('\\'). Escape it as '\\\\' or remove the trailing backslash.",
        };
      }
      if (closeIdx === -1) {
        // Multi-slice unclosed quote (`"Apples : 45\n  "Oranges" : 55`): next slice's `"` closed
        // `openString` in `scanPieCore`, so diagnose here when line has `: <valid-number>`
        const unclosedColonIdx = trimmed.indexOf(':', 1);
        if (unclosedColonIdx > 1) {
          const rawLabelPart = trimmed.slice(1, unclosedColonIdx).trimEnd();
          const rawValPart = trimmed.slice(unclosedColonIdx + 1).trim();
          const normVal = normalizePieNumericValue(rawValPart);
          if (rawLabelPart.length > 0 && normVal.cleaned) {
            const candidate = `${slicePrefix}${firstCh}${rawLabelPart}${firstCh} : ${normVal.cleaned}${comment}`;
            return {
              code: 'PIE_UNCLOSED_STRING',
              line: lineNum,
              column: baseOffset + 1,
              hint: `Unclosed quoted slice label (${firstCh}...${firstCh}) opened on line ${lineNum}. Close the label with '${firstCh}' before ': <value>'.`,
              suggestion: formatPieSuggestion(rawLines, headerIdx, lineNum, candidate),
            };
          }
        }
      }
      if (closeIdx !== -1) {
        const labelToken = trimmed.slice(0, closeIdx + 1);
        const labelInner = trimmed.slice(1, closeIdx);
        let pos = closeIdx + 1;
        while (pos < trimmed.length && isPieHorizontalWs(trimmed.charAt(pos))) {
          pos++;
        }

        // P2: `PIE_INVALID_VALUE` (`"Label" : <bad-value>`)
        if (trimmed.charAt(pos) === ':') {
          let valPos = pos + 1;
          while (valPos < trimmed.length && isPieHorizontalWs(trimmed.charAt(valPos))) {
            valPos++;
          }
          const rawVal = trimmed.slice(valPos);
          const norm = normalizePieNumericValue(rawVal);
          const candidate = norm.cleaned
            ? `${slicePrefix}${labelToken} : ${norm.cleaned}${comment}`
            : undefined;
          let hint: string;
          if (norm.reason === 'missing') {
            hint = `Missing numeric value after ':' for slice '${truncateHintExcerpt(labelInner, 32)}'. Provide a non-negative number (e.g. '${truncateHintExcerpt(labelToken, 24)} : 40').`;
          } else if (norm.reason === 'percent') {
            hint =
              "Pie chart slice values must be plain numbers without '%'. Mermaid calculates percentages automatically.";
          } else if (norm.reason === 'thousands-comma') {
            hint =
              "Pie chart slice values cannot contain thousands commas (','). Use a plain number (e.g. '1200' instead of '1,200').";
          } else if (norm.reason === 'currency' || norm.reason === 'unit') {
            hint =
              "Pie chart slice values must be plain numbers without currency symbols or units (e.g. '100' instead of '$100').";
          } else if (norm.reason === 'leading-zero') {
            hint = `Leading zeros are not allowed in pie integer values ('${truncateHintExcerpt(rawVal, 24)}'). Use '${norm.cleaned ?? '0'}' instead.`;
          } else if (norm.reason === 'leading-dot' || norm.reason === 'trailing-dot') {
            hint = `Decimal values in pie charts require digits on both sides of '.' (use '${norm.cleaned ?? '0.5'}' instead of '${truncateHintExcerpt(rawVal, 24)}').`;
          } else if (norm.reason === 'quoted') {
            hint = `Pie chart slice values must be unquoted numbers (use '${norm.cleaned ?? '40'}' instead of '${truncateHintExcerpt(rawVal, 24)}').`;
          } else if (norm.reason === 'leading-plus') {
            hint = `Leading '+' is not allowed in pie slice values. Use '${norm.cleaned ?? '40'}' instead.`;
          } else if (norm.reason === 'scientific') {
            hint = `Scientific notation ('${truncateHintExcerpt(rawVal, 24)}') is not supported in pie slice values. Use plain decimal '${norm.cleaned ?? '1000'}'.`;
          } else if (norm.reason === 'trailing-punctuation') {
            hint = `Remove trailing punctuation after the pie slice value (use '${norm.cleaned ?? '40'}').`;
          } else {
            hint = `Invalid pie slice value '${truncateHintExcerpt(rawVal, 32)}'. Slice values must be plain non-negative numbers (e.g. '42' or '42.5').`;
          }
          return {
            code: 'PIE_INVALID_VALUE',
            line: lineNum,
            column: baseOffset + (rawVal.length > 0 ? valPos + 1 : pos + 1),
            hint,
            suggestion: formatPieSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }

        // P3: `PIE_MISSING_COLON` (`"Label" 45`, `"Label" = 45`, `"Label" -> 45`, `"Label"`)
        const restAfterLabel = trimmed.slice(pos);
        if (restAfterLabel.length === 0) {
          return {
            code: 'PIE_MISSING_COLON',
            line: lineNum,
            column: baseOffset + closeIdx + 2,
            hint: `Missing ': <value>' after slice label '${truncateHintExcerpt(labelInner, 32)}'. Pie slices use the format '"Label" : 40'.`,
          };
        }
        const wrongSepMatch = /^(?:=>|->|[,;=-])[\t ]*(.+)$/.exec(restAfterLabel);
        if (wrongSepMatch) {
          const norm = normalizePieNumericValue(wrongSepMatch[1]);
          const sepToken = /^=>|^->|^[,;=-]/.exec(restAfterLabel)?.[0] ?? '=';
          const candidate = norm.cleaned
            ? `${slicePrefix}${labelToken} : ${norm.cleaned}${comment}`
            : undefined;
          return {
            code: 'PIE_MISSING_COLON',
            line: lineNum,
            column: baseOffset + pos + 1,
            hint: `Pie slices use ':' to separate label and value, not '${sepToken}'. Write '${truncateHintExcerpt(labelToken, 24)} : ${norm.cleaned ?? '40'}'.`,
            suggestion: formatPieSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
        const directValNorm = normalizePieNumericValue(restAfterLabel);
        if (directValNorm.cleaned) {
          const candidate = `${slicePrefix}${labelToken} : ${directValNorm.cleaned}${comment}`;
          return {
            code: 'PIE_MISSING_COLON',
            line: lineNum,
            column: baseOffset + pos + 1,
            hint: `Missing ':' between slice label and value. Pie slices use the format '"Label" : <value>'.`,
            suggestion: formatPieSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
      }
    }

    // P4: `PIE_UNQUOTED_LABEL` (`Apples : 45`, `North America : 32.5%`, `Apples = 45`)
    const unquotedColonIdx = trimmed.indexOf(':');
    if (unquotedColonIdx > 0) {
      const rawLabel = trimmed.slice(0, unquotedColonIdx).trimEnd();
      const rawVal = trimmed.slice(unquotedColonIdx + 1).trim();
      if (
        rawLabel.length > 0 &&
        !/^(?:title|acctitle|accdescr|showdata)$/i.test(rawLabel) &&
        !rawLabel.startsWith('"') &&
        !rawLabel.startsWith("'")
      ) {
        const norm = normalizePieNumericValue(rawVal);
        const quoted = quotePieLabel(rawLabel);
        const candidate =
          quoted && norm.cleaned
            ? `${slicePrefix}${quoted} : ${norm.cleaned}${comment}`
            : undefined;
        return {
          code: 'PIE_UNQUOTED_LABEL',
          line: lineNum,
          column: baseOffset + 1,
          hint: `Pie chart slice labels must be wrapped in quotes. Wrap '${truncateHintExcerpt(rawLabel, 36)}' in double quotes (e.g. '"${truncateHintExcerpt(rawLabel, 28)}" : ${norm.cleaned ?? '40'}').`,
          suggestion: formatPieSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }

    // Unquoted label with wrong separator (`Apples = 45`, `Apples -> 45`, `Apples, 45`, `Apples - 45`)
    // Strictly O(L) single-pass scan (zero regex backtracking).
    let wrongSepIdx = -1;
    let wrongSepLen = 0;
    for (let i = 1; i < trimmed.length; i++) {
      const c = trimmed.charAt(i);
      if ((c === '=' || c === '-') && trimmed.charAt(i + 1) === '>') {
        wrongSepIdx = i;
        wrongSepLen = 2;
        break;
      }
      if (c === '=' || c === ',' || c === ';') {
        wrongSepIdx = i;
        wrongSepLen = 1;
        break;
      }
      if (
        c === '-' &&
        isPieHorizontalWs(trimmed.charAt(i - 1)) &&
        i + 1 < trimmed.length &&
        isPieHorizontalWs(trimmed.charAt(i + 1))
      ) {
        wrongSepIdx = i;
        wrongSepLen = 1;
        break;
      }
    }
    if (wrongSepIdx > 0) {
      const rawLabel = trimmed.slice(0, wrongSepIdx).trim();
      const rawVal = trimmed.slice(wrongSepIdx + wrongSepLen).trim();
      const norm = normalizePieNumericValue(rawVal);
      if (
        rawLabel.length > 0 &&
        norm.cleaned &&
        !/^(?:title|acctitle|accdescr|showdata)$/i.test(rawLabel)
      ) {
        const quoted = quotePieLabel(rawLabel);
        const candidate = quoted
          ? `${slicePrefix}${quoted} : ${norm.cleaned}${comment}`
          : undefined;
        return {
          code: 'PIE_UNQUOTED_LABEL',
          line: lineNum,
          column: baseOffset + 1,
          hint: `Pie chart slices require a quoted label followed by ': <value>'. Write '"${truncateHintExcerpt(rawLabel, 28)}" : ${norm.cleaned}'.`,
          suggestion: formatPieSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }
  }

  return undefined;
};

const TIMELINE_TITLE_RE = /^title[\t ][^\n\r]+/i;
const TIMELINE_ACC_TITLE_RE = /^acctitle[\t ]*:[^\n\r]*/i;
const TIMELINE_ACC_DESCR_SINGLE_RE = /^accdescr[\t ]*:[^\n\r]*/i;
const TIMELINE_ACC_DESCR_BLOCK_START_RE = /^accdescr[\t ]*{/i;
const TIMELINE_BARE_CROSS_LINE_RE = /^(title|section|acctitle|accdescr)[\t ]*$/i;
const TIMELINE_SECTION_RE = /^section[\t ][^\n\r:]+/i;

const scanTimelineCore = (
  rawLines: readonly string[],
  headerIdx: number,
  overrideLineIdx?: number,
  overrideLineText?: string
): TimelineDiagramStructure => {
  const lineContexts: TimelineLineContext[] = Array.from({ length: rawLines.length }, () => ({
    inDirective: false,
    inAccDescr: false,
    isComment: false,
  }));
  const validStatementLines = new Set<number>();

  let valid = true;
  let seenHeader = false;
  let direction: 'LR' | 'TD' = 'LR';
  let hasPeriod = false;
  let periodCount = 0;
  let firstOrphanEvent: { line: number; col: number } | undefined;
  let firstInvalidColon: { line: number; col: number } | undefined;
  let unclosedAccDescrLine: number | undefined;

  let inDirective = false;
  let inAccDescr = false;
  let accDescrOpenLine = 0;
  let pendingCrossLine:
    | { kind: 'title' | 'section' | 'accTitle' | 'accDescr'; line: number }
    | undefined;
  let pendingEventColon: { line: number; col: number } | undefined;

  const safeStart = Math.max(0, Math.min(headerIdx, rawLines.length));

  const parseTimelineSlice = (
    slice: string,
    lineNumber: number,
    baseColOffset: number,
    lineIndex: number
  ): boolean => {
    let pos = 0;
    while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
      pos++;
    }
    if (pos >= slice.length) {
      return true;
    }
    if (
      (slice.startsWith('%%', pos) && !slice.startsWith('%%{', pos)) ||
      slice.charAt(pos) === '#'
    ) {
      lineContexts[lineIndex].isComment = true;
      return true;
    }

    let lineOk = true;
    while (pos < slice.length) {
      while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
        pos++;
      }
      if (pos >= slice.length) {
        break;
      }
      if (
        (slice.startsWith('%%', pos) && !slice.startsWith('%%{', pos)) ||
        slice.charAt(pos) === '#'
      ) {
        break;
      }

      const rem = slice.slice(pos);

      if (
        TIMELINE_TITLE_RE.test(rem) ||
        TIMELINE_ACC_TITLE_RE.test(rem) ||
        TIMELINE_ACC_DESCR_SINGLE_RE.test(rem)
      ) {
        break;
      }

      const accBlock = TIMELINE_ACC_DESCR_BLOCK_START_RE.exec(rem);
      if (accBlock) {
        const afterOpen = rem.slice(accBlock[0].length);
        const closeBrace = afterOpen.indexOf('}');
        if (closeBrace !== -1) {
          pos += accBlock[0].length + closeBrace + 1;
          continue;
        }
        inAccDescr = true;
        accDescrOpenLine = lineNumber;
        return true;
      }

      const bareCrossLine = TIMELINE_BARE_CROSS_LINE_RE.exec(rem);
      if (bareCrossLine) {
        const kw = bareCrossLine[1].toLowerCase();
        const kind =
          kw === 'title'
            ? 'title'
            : kw === 'section'
              ? 'section'
              : kw === 'acctitle'
                ? 'accTitle'
                : 'accDescr';
        pendingCrossLine = { kind, line: lineNumber };
        return true;
      }

      const sectionMatch = TIMELINE_SECTION_RE.exec(rem);
      if (sectionMatch) {
        pos += sectionMatch[0].length;
        continue;
      }

      if (slice.charAt(pos) === ':') {
        // `event` token: `":" \s (?:[^:\n] | ":"(?!\s))+`
        if (pos + 1 < slice.length && isPieHorizontalWs(slice.charAt(pos + 1))) {
          let j = pos + 2;
          while (j < slice.length) {
            if (
              slice.charAt(j) === ':' &&
              (j + 1 >= slice.length || isPieHorizontalWs(slice.charAt(j + 1)))
            ) {
              break;
            }
            j++;
          }
          if (j > pos + 2) {
            if (!hasPeriod) {
              firstOrphanEvent ??= { line: lineNumber, col: baseColOffset + pos + 1 };
              lineOk = false;
            }
            pos = j;
            continue;
          }
        }
        // Bare `:` at EOL may match `":"\s` across `\n` in Jison if the next surviving line has event text
        if (pos + 1 === slice.length) {
          pendingEventColon = { line: lineNumber, col: baseColOffset + pos + 1 };
          return true;
        }
        firstInvalidColon ??= { line: lineNumber, col: baseColOffset + pos + 1 };
        lineOk = false;
        break;
      }

      // `period` token: `[^#:\n]+` (in `timeline.jison:35`, `period` stops only on `#` or `:`)
      let j = pos;
      while (j < slice.length) {
        const c = slice.charAt(j);
        if (c === '#' || c === ':') {
          break;
        }
        j++;
      }
      if (j === pos) {
        lineOk = false;
        break;
      }
      hasPeriod = true;
      periodCount++;
      pos = j;
    }

    if (lineOk && !inAccDescr) {
      validStatementLines.add(lineNumber);
    }
    return lineOk;
  };

  for (let i = safeStart; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    const rawLineInput =
      overrideLineIdx === i && overrideLineText !== undefined ? overrideLineText : rawLines[i];
    let rEnd = rawLineInput.length;
    while (rEnd > 0 && rawLineInput.charCodeAt(rEnd - 1) === 0x0d) {
      rEnd--;
    }
    const rawLine = rEnd === rawLineInput.length ? rawLineInput : rawLineInput.slice(0, rEnd);
    let processed = rawLine;
    let colOffset = 0;

    if (inDirective) {
      lineContexts[i].inDirective = true;
      const closeDir = rawLine.indexOf('}%%');
      if (closeDir !== -1) {
        inDirective = false;
        const afterClose = rawLine.slice(closeDir + 3);
        processed = afterClose.includes('%%{')
          ? stripInlineDirectivesLinear(afterClose)
          : afterClose;
        colOffset = closeDir + 3;
      } else {
        continue;
      }
    } else if (!inAccDescr && rawLine.includes('%%{')) {
      const openDir = rawLine.indexOf('%%{');
      const closeDir = rawLine.indexOf('}%%', openDir + 3);
      if (closeDir === -1) {
        inDirective = true;
        lineContexts[i].inDirective = true;
        processed = rawLine.slice(0, openDir);
      } else {
        processed = stripInlineDirectivesLinear(rawLine);
        if (processed.trim().length === 0) {
          lineContexts[i].inDirective = true;
          continue;
        }
        colOffset = computeLeadingDirectiveColOffset(rawLine, processed);
      }
    }

    if (processed.includes('<') && processed.includes('="')) {
      processed = normalizeHtmlTagQuotes(processed);
    }

    const trimmedStart = processed.trimStart();

    if (inAccDescr) {
      lineContexts[i].inAccDescr = true;
      const closeBrace = processed.indexOf('}');
      if (closeBrace !== -1) {
        inAccDescr = false;
        validStatementLines.add(accDescrOpenLine);
        const tail = processed.slice(closeBrace + 1);
        if (tail.trim().length === 0) {
          validStatementLines.add(lineNumber);
        } else if (!parseTimelineSlice(tail, lineNumber, colOffset + closeBrace + 1, i)) {
          valid = false;
        }
      }
      continue;
    }

    // `cleanupComments` strips full-line `%%...` comments (len > 2) before Jison sees `\n`
    if (
      trimmedStart.startsWith('%%') &&
      !trimmedStart.startsWith('%%{') &&
      trimmedStart.length > 2
    ) {
      lineContexts[i].isComment = true;
      continue;
    }

    if (pendingEventColon) {
      const origin = pendingEventColon;
      pendingEventColon = undefined;
      if (
        processed.length > 0 &&
        !(
          processed.startsWith(':') &&
          (processed.length === 1 || isPieHorizontalWs(processed.charAt(1)))
        )
      ) {
        // Matches `":"\s(?:[^:\n]|":"(?!\s))+` across the newline into `processed`
        let j = 0;
        while (j < processed.length) {
          if (
            processed.charAt(j) === ':' &&
            (j + 1 >= processed.length || isPieHorizontalWs(processed.charAt(j + 1)))
          ) {
            break;
          }
          j++;
        }
        if (!hasPeriod) {
          firstOrphanEvent ??= origin;
          valid = false;
        } else {
          validStatementLines.add(origin.line);
        }
        if (j < processed.length) {
          if (!parseTimelineSlice(processed.slice(j), lineNumber, colOffset + j, i)) {
            valid = false;
          }
        } else if (hasPeriod) {
          validStatementLines.add(lineNumber);
        }
        continue;
      }
      firstInvalidColon ??= origin;
      valid = false;
    }

    if (pendingCrossLine) {
      const pending = pendingCrossLine;
      if (pending.kind === 'title') {
        pendingCrossLine = undefined;
        if (processed.length > 0) {
          // `"title"\s[^\n]+` consumes the entire next line as diagram title without adding a period
          validStatementLines.add(pending.line);
          validStatementLines.add(lineNumber);
          continue;
        }
        hasPeriod = true;
        periodCount++;
        validStatementLines.add(pending.line);
      } else if (pending.kind === 'section') {
        pendingCrossLine = undefined;
        if (processed.length > 0 && !processed.startsWith(':')) {
          // `"section"\s[^:\n]+` consumes up to `:` or EOL without adding a period
          const colonIdx = processed.indexOf(':');
          validStatementLines.add(pending.line);
          if (colonIdx === -1) {
            validStatementLines.add(lineNumber);
          } else if (
            !parseTimelineSlice(processed.slice(colonIdx), lineNumber, colOffset + colonIdx, i)
          ) {
            valid = false;
          }
          continue;
        }
        hasPeriod = true;
        periodCount++;
        validStatementLines.add(pending.line);
      } else {
        // `accTitle\s*":"` / `accDescr\s*":"` / `accDescr\s*"{"` skip blank/comment lines
        if (trimmedStart.length === 0) {
          if (pending.kind === 'accDescr') {
            lineContexts[i].inAccDescr = true;
          }
          continue;
        }
        pendingCrossLine = undefined;
        if (trimmedStart.startsWith(':')) {
          validStatementLines.add(pending.line);
          validStatementLines.add(lineNumber);
          continue;
        }
        if (pending.kind === 'accDescr' && trimmedStart.startsWith('{')) {
          lineContexts[i].inAccDescr = true;
          accDescrOpenLine = pending.line;
          const openIdx = processed.indexOf('{');
          const afterOpen = processed.slice(openIdx + 1);
          const closeBrace = afterOpen.indexOf('}');
          if (closeBrace !== -1) {
            validStatementLines.add(pending.line);
            const tail = afterOpen.slice(closeBrace + 1);
            if (tail.trim().length === 0) {
              validStatementLines.add(lineNumber);
            } else if (
              !parseTimelineSlice(tail, lineNumber, colOffset + openIdx + 1 + closeBrace + 1, i)
            ) {
              valid = false;
            }
          } else {
            inAccDescr = true;
          }
          continue;
        }
        // Bare `accTitle` / `accDescr` not followed by `:` / `{` lexed as a valid `period`
        hasPeriod = true;
        periodCount++;
        validStatementLines.add(pending.line);
      }
    }

    // Bare `%%` or `#` full-line comments
    if (
      (trimmedStart.startsWith('%%') && !trimmedStart.startsWith('%%{')) ||
      trimmedStart.startsWith('#')
    ) {
      lineContexts[i].isComment = true;
      continue;
    }

    if (trimmedStart.length === 0) {
      continue;
    }

    if (!seenHeader) {
      seenHeader = true;
      let pos = 0;
      while (pos < processed.length && isPieHorizontalWs(processed.charAt(pos))) {
        pos++;
      }
      const afterLead = processed.slice(pos);
      if (!/^timeline(?!\w)/i.test(afterLead)) {
        valid = false;
        continue;
      }
      pos += 8;
      const dirMatch = /^[\t ]+(lr|td)(?!\w)/i.exec(processed.slice(pos));
      if (dirMatch) {
        direction = dirMatch[1].toUpperCase() === 'TD' ? 'TD' : 'LR';
        pos += dirMatch[0].length;
      }
      while (pos < processed.length && isPieHorizontalWs(processed.charAt(pos))) {
        pos++;
      }
      if (
        pos >= processed.length ||
        (processed.startsWith('%%', pos) && !processed.startsWith('%%{', pos)) ||
        processed.charAt(pos) === '#'
      ) {
        validStatementLines.add(lineNumber);
        continue;
      }
      if (!parseTimelineSlice(processed.slice(pos), lineNumber, colOffset + pos, i)) {
        valid = false;
      }
      continue;
    }

    if (!parseTimelineSlice(processed, lineNumber, colOffset, i)) {
      valid = false;
    }
  }

  if (!seenHeader) {
    valid = false;
  }
  if (pendingEventColon) {
    firstInvalidColon ??= pendingEventColon;
    valid = false;
  }
  if (pendingCrossLine) {
    hasPeriod = true;
    periodCount++;
    validStatementLines.add(pendingCrossLine.line);
  }
  if (inAccDescr) {
    unclosedAccDescrLine = accDescrOpenLine;
    valid = false;
  }

  return {
    headerIdx,
    lineContexts,
    direction,
    periodCount,
    firstOrphanEvent,
    firstInvalidColon,
    unclosedAccDescrLine,
    validStatementLines,
    valid,
  };
};

/**
 * Single-pass O(N) Timeline structure scanner mirroring `timeline.jison`,
 * `timelineDb.js` (`addEvent` requiring a prior period), `normalizeHtmlTagQuotes`,
 * and `cleanupComments`.
 */
export function scanTimelineStructure(
  rawLines: readonly string[],
  headerIdx: number
): TimelineDiagramStructure {
  return scanTimelineCore(rawLines, headerIdx);
}

/**
 * O(N) round-trip gate for single-line Timeline `Try:` suggestions. Replaces
 * `rawLines[lineNumber - 1]` with `candidateLine` and returns `true` iff the entire
 * Timeline diagram lexes, parses, and passes `timelineDb` checks cleanly.
 */
export function simulatePatchedTimeline(
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidateLine: string
): boolean {
  if (lineNumber < 1 || lineNumber > rawLines.length) {
    return false;
  }
  return scanTimelineCore(rawLines, headerIdx, lineNumber - 1, candidateLine).valid;
}

const formatTimelineSuggestion = (
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidate: string | undefined
): string | undefined => {
  if (!candidate || candidate.length > MAX_SUGGESTION_LENGTH) {
    return undefined;
  }
  return simulatePatchedTimeline(rawLines, headerIdx, lineNumber, candidate)
    ? candidate.trim()
    : undefined;
};

const scanTimelineLineForFullwidth = (
  rawLines: readonly string[],
  line: string,
  lineNumber: number,
  headerIdx: number,
  structure: TimelineDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  if (lineNumber < headerIdx + 1) {
    return undefined;
  }

  // If an `accDescr {` block is unclosed, detect a full-width closing brace `｝` cleanly
  // (standalone `  ｝`, end-of-line `    核心里程碑｝`, or single-line `accDescr { 核心里程碑 ｝`)
  if (
    structure.unclosedAccDescrLine !== undefined &&
    lineNumber >= structure.unclosedAccDescrLine
  ) {
    const trimmedEnd = line.trimEnd();
    let badCloseIdx = -1;
    const firstFullClose = line.indexOf('｝');
    if (firstFullClose !== -1 && line.slice(0, firstFullClose).trim().length === 0) {
      badCloseIdx = firstFullClose;
    } else if (
      trimmedEnd.endsWith('｝') &&
      countCharOccurrences(trimmedEnd, '｝') > countCharOccurrences(trimmedEnd, '｛')
    ) {
      badCloseIdx = trimmedEnd.length - 1;
    }
    if (badCloseIdx !== -1) {
      const candidate = `${line.slice(0, badCloseIdx)}}${line.slice(badCloseIdx + 1)}`;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: badCloseIdx + 1,
        hint: "Full-width '｝' cannot close an 'accDescr {' block. Use ASCII '}' instead.",
        suggestion: formatTimelineSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
    return undefined;
  }

  if (structure.validStatementLines.has(lineNumber)) {
    return undefined;
  }
  const ctx = structure.lineContexts[lineNumber - 1];
  if (ctx?.inDirective || ctx?.isComment || ctx?.inAccDescr) {
    return undefined;
  }

  // Only flag full-width punctuation on a failing header line (never inside free-text title/section/period/event)
  if (lineNumber === headerIdx + 1) {
    const { prefix, rest } = splitLeadingInlineDirectives(line);
    const trimmed = rest.trimEnd();
    const headerFullMark = /^(timeline)(?:([\t ]+(?:lr|td)))?([\t ]*)([，：；])(.*)$/i.exec(
      trimmed
    );
    if (headerFullMark) {
      const dirPart = headerFullMark[2] ? ` ${headerFullMark[2].trim().toUpperCase()}` : '';
      const badChar = headerFullMark[4];
      const badCol =
        prefix.length +
        headerFullMark[1].length +
        (headerFullMark[2]?.length ?? 0) +
        headerFullMark[3].length +
        1;
      const tail = headerFullMark[5].trim();
      const candidate =
        tail.length === 0 || (tail.startsWith('%%') && !tail.startsWith('%%{'))
          ? `${prefix}timeline${dirPart}${tail.length > 0 ? ` ${tail}` : ''}`
          : undefined;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: badCol,
        hint: `Full-width '${badChar}' is not allowed on the 'timeline' header line. Remove '${badChar}'.`,
        suggestion: formatTimelineSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
  }

  return undefined;
};

const detectTimelineDomainErrors = (
  message: string,
  rawLines: readonly string[],
  baseLine: number,
  baseColumn: number,
  headerIdx: number,
  structure: TimelineDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  if (!/cannot add a timeline event before any time period is defined/i.test(message)) {
    return undefined;
  }

  const headerLineNumber = headerIdx + 1;
  let line = baseLine;
  let col = baseColumn;
  if (line < headerLineNumber && structure.firstOrphanEvent) {
    line = structure.firstOrphanEvent.line;
    col = structure.firstOrphanEvent.col;
  }

  const rawLine = rawLines[line - 1] ?? '';
  const { prefix, rest } = splitLeadingInlineDirectives(rawLine);
  const trimmed = rest.trimEnd();

  // Sub-case 1: Header stray colon (`timeline:\n  2024 : Launch`, `timeline: LR`, or `timeline : My Event`)
  if (line === headerLineNumber) {
    const headerColonDir = /^(timeline)(?:([\t ]+(?:lr|td)))?([\t ]*):(?:[\t ]*(lr|td))?$/i.exec(
      trimmed
    );
    if (headerColonDir) {
      const dirRaw = headerColonDir[2]?.trim() ?? headerColonDir[4]?.trim();
      const dirPart = dirRaw ? ` ${dirRaw.toUpperCase()}` : '';
      const colonCol =
        prefix.length +
        headerColonDir[1].length +
        (headerColonDir[2]?.length ?? 0) +
        headerColonDir[3].length +
        1;
      const candidate = `${prefix}timeline${dirPart}`;
      return {
        code: 'TIMELINE_HEADER_SYNTAX',
        line,
        column: colonCol,
        hint: "Do not put a colon (':') after 'timeline'. Write 'timeline' (or 'timeline LR' / 'timeline TD').",
        suggestion: formatTimelineSuggestion(rawLines, headerIdx, line, candidate),
      };
    }
    const colonIdx = trimmed.indexOf(':');
    return {
      code: 'TIMELINE_EVENT_BEFORE_PERIOD',
      line,
      column: colonIdx !== -1 ? prefix.length + colonIdx + 1 : col,
      hint: "Cannot start a timeline event (': ...') before defining a time period. Add a time period first (e.g. '2024 : Event').",
    };
  }

  // Sub-case 2: `section Q1 : Phase 1` (colon inside section header parsed as event before any period)
  const sectionInlineColon = /^(section[\t ][^\n\r:]+):([\t ].*)$/i.exec(trimmed);
  if (sectionInlineColon) {
    const beforeColon = sectionInlineColon[1].trimEnd();
    const afterColon = sectionInlineColon[2].trimStart();
    const colonCol = prefix.length + sectionInlineColon[1].length + 1;
    const candidate = `${prefix}${beforeColon} - ${afterColon}`;
    return {
      code: 'TIMELINE_EVENT_BEFORE_PERIOD',
      line,
      column: colonCol,
      hint: "'section' headers cannot contain ': ' (it starts an event before any time period). Use a separator such as '-' instead of ':'.",
      suggestion: formatTimelineSuggestion(rawLines, headerIdx, line, candidate),
    };
  }

  // Sub-case 3: Bare `section` on previous line consumed this line's period as section title
  if (line > headerLineNumber + 1) {
    let prevIdx = line - 2;
    while (prevIdx > headerIdx) {
      const prevTrim = (rawLines[prevIdx] ?? '').trim();
      if (
        prevTrim.length === 0 ||
        (prevTrim.startsWith('%%') && !prevTrim.startsWith('%%{') && prevTrim.length > 2)
      ) {
        prevIdx--;
        continue;
      }
      if (/^section$/i.test(prevTrim)) {
        return {
          code: 'TIMELINE_EVENT_BEFORE_PERIOD',
          line,
          column: col,
          hint: `The bare 'section' keyword on line ${prevIdx + 1} consumed the time period on line ${line} as the section title, leaving ': ...' with no time period. Put the section name on line ${prevIdx + 1}.`,
        };
      }
      break;
    }
  }

  // Sub-case 4: Standard orphan `: Event` before any time period
  return {
    code: 'TIMELINE_EVENT_BEFORE_PERIOD',
    line,
    column: col,
    hint: "Timeline events (': ...') must follow a time period (for example, '2024 : Event'). Define a time period before this event.",
  };
};

const detectTimelineSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  headerIdx: number,
  structure: TimelineDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const headerLine = headerIdx + 1;
  const primaryLine = Math.max(headerLine, Math.min(mappedLine, rawLines.length));

  // P0: Unclosed `accDescr {` block (first check for a full-width `｝` closer on or after open line)
  if (structure.unclosedAccDescrLine !== undefined) {
    for (let idx = structure.unclosedAccDescrLine - 1; idx < rawLines.length; idx++) {
      const hit = scanTimelineLineForFullwidth(
        rawLines,
        rawLines[idx],
        idx + 1,
        headerIdx,
        structure
      );
      if (hit) {
        return hit;
      }
    }
    const openRaw = rawLines[structure.unclosedAccDescrLine - 1] ?? '';
    const openCol = Math.max(1, openRaw.indexOf('{') + 1);
    return {
      code: 'TIMELINE_HEADER_SYNTAX',
      line: structure.unclosedAccDescrLine,
      column: openCol,
      hint: `Unclosed 'accDescr {' block opened on line ${structure.unclosedAccDescrLine}. Add a closing '}' on its own line.`,
    };
  }

  // P1: Header-line syntax mistakes (`timelineChart`, `timeline:`, `timeline: LR`)
  if (!structure.validStatementLines.has(headerLine)) {
    const rawHeader = rawLines[headerIdx] ?? '';
    const { prefix, rest } = splitLeadingInlineDirectives(rawHeader);
    const trimmed = rest.trimEnd();

    const gluedMatch = /^(timeline(?:chart|diagram|-chart|-diagram|-v\d+))\b(.*)$/i.exec(trimmed);
    if (gluedMatch) {
      const tail = gluedMatch[2].trim();
      const candidate = tail.length === 0 ? `${prefix}timeline` : undefined;
      return {
        code: 'TIMELINE_HEADER_SYNTAX',
        line: headerLine,
        column: prefix.length + 1,
        hint: `Invalid timeline header '${truncateHintExcerpt(gluedMatch[1])}'. Use 'timeline' (optionally followed by 'LR' or 'TD').`,
        suggestion: formatTimelineSuggestion(rawLines, headerIdx, headerLine, candidate),
      };
    }

    const headerColonMatch = /^(timeline)(?:([\t ]+(?:lr|td)))?([\t ]*):(.*)$/i.exec(trimmed);
    if (headerColonMatch) {
      const dirPart = headerColonMatch[2] ? ` ${headerColonMatch[2].trim().toUpperCase()}` : '';
      const colonCol =
        prefix.length +
        headerColonMatch[1].length +
        (headerColonMatch[2]?.length ?? 0) +
        headerColonMatch[3].length +
        1;
      const tail = headerColonMatch[4].trim();
      const tailDir = /^(lr|td)$/i.exec(tail);
      let candidate: string | undefined;
      if (tail.length === 0) {
        candidate = `${prefix}timeline${dirPart}`;
      } else if (!dirPart && tailDir) {
        candidate = `${prefix}timeline ${tailDir[1].toUpperCase()}`;
      }
      return {
        code: 'TIMELINE_HEADER_SYNTAX',
        line: headerLine,
        column: colonCol,
        hint: "Do not put a colon (':') after 'timeline'. Write 'timeline' (or 'timeline LR' / 'timeline TD').",
        suggestion: formatTimelineSuggestion(rawLines, headerIdx, headerLine, candidate),
      };
    }
  }

  const candidateLines = [primaryLine];
  if (primaryLine - 1 >= headerLine) {
    candidateLines.push(primaryLine - 1);
  }
  if (structure.firstInvalidColon && !candidateLines.includes(structure.firstInvalidColon.line)) {
    candidateLines.push(structure.firstInvalidColon.line);
  }

  // P2: Invalid colon / directive mistakes (`title:History`, `section Q1:Phase`, `10:30 : Launch`, `2024 :Launch`, `2024 :`)
  for (const lineNum of candidateLines) {
    if (structure.validStatementLines.has(lineNum)) {
      continue;
    }
    const ctx = structure.lineContexts[lineNum - 1];
    if (ctx?.inDirective || ctx?.isComment || ctx?.inAccDescr) {
      continue;
    }

    const rawLine = rawLines[lineNum - 1] ?? '';
    const { prefix, rest } = splitLeadingInlineDirectives(rawLine);
    const trimmed = rest.trimEnd();
    if (trimmed.length === 0) {
      continue;
    }

    // P2a: Glued `title:History` or `section:Phase 1`
    const gluedDir = /^(title|section):([^\t ].*)$/i.exec(trimmed);
    if (gluedDir) {
      const kw = gluedDir[1].toLowerCase();
      const body = gluedDir[2];
      const candidate = `${prefix}${kw} ${body}`;
      return {
        code: 'TIMELINE_HEADER_SYNTAX',
        line: lineNum,
        column: prefix.length + gluedDir[1].length + 1,
        hint: `Timeline '${kw}' takes a space, not a colon. Write '${kw} ${truncateHintExcerpt(body, 32)}' instead of '${kw}:...'.`,
        suggestion: formatTimelineSuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }

    // P2b: `section Q1:Phase 1` (colon without space inside section header)
    const sectionTightColon = /^(section[\t ][^\n\r:]+):([^\t ].*)$/i.exec(trimmed);
    if (sectionTightColon) {
      const before = sectionTightColon[1].trimEnd();
      const after = sectionTightColon[2];
      const candidate = `${prefix}${before} - ${after}`;
      return {
        code: 'TIMELINE_COLON_SPACING',
        line: lineNum,
        column: prefix.length + sectionTightColon[1].length + 1,
        hint: "'section' headers cannot contain ':' without a following space. Replace ':' with '-' or a space.",
        suggestion: formatTimelineSuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }

    // P2c: Locate the first syntax-breaking `:` on the line in O(L) time
    let badColonIdx = -1;
    let isTrailingColon = false;
    let isEmptyEventColon = false;
    let inValidEvent = false;
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed.charAt(i);
      if (!inValidEvent && ch === '#') {
        break;
      }
      if (ch === ':') {
        if (i + 1 >= trimmed.length) {
          badColonIdx = i;
          isTrailingColon = true;
          break;
        }
        const nextCh = trimmed.charAt(i + 1);
        if (isPieHorizontalWs(nextCh)) {
          // Valid `: ` event opener only if followed by a non-empty event (not another `: ` / trailing `:`)
          if (i + 2 < trimmed.length) {
            const afterWs = trimmed.charAt(i + 2);
            const emptyBeforeNextColon =
              afterWs === ':' &&
              (i + 3 >= trimmed.length || isPieHorizontalWs(trimmed.charAt(i + 3)));
            if (emptyBeforeNextColon) {
              badColonIdx = i;
              isEmptyEventColon = true;
              break;
            }
            inValidEvent = true;
            i++;
            continue;
          }
          badColonIdx = i;
          isTrailingColon = true;
          break;
        }
        // Inside an already-started event, `:` not followed by space (e.g. `10:30` or `http://`) is valid
        if (inValidEvent) {
          continue;
        }
        badColonIdx = i;
        break;
      }
    }

    if (badColonIdx !== -1) {
      const colonCol = prefix.length + badColonIdx + 1;

      if (isEmptyEventColon) {
        const afterFirst = trimmed.slice(badColonIdx + 2);
        const dropRedundant =
          afterFirst.length > 2 && isPieHorizontalWs(afterFirst.charAt(1))
            ? `${prefix}${trimmed.slice(0, badColonIdx)}${afterFirst}`
            : `${prefix}${trimmed.slice(0, badColonIdx).trimEnd()}`;
        const candidate = dropRedundant.trim().length > 0 ? dropRedundant : undefined;
        return {
          code: 'TIMELINE_COLON_SPACING',
          line: lineNum,
          column: colonCol,
          hint: "Empty event between consecutive ':' separators. Provide an event description after ': ' or remove the extra ':'.",
          suggestion: formatTimelineSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }

      if (isTrailingColon) {
        const withoutTrailing = trimmed.slice(0, badColonIdx).trimEnd();
        const candidate = withoutTrailing.length > 0 ? `${prefix}${withoutTrailing}` : undefined;
        return {
          code: 'TIMELINE_COLON_SPACING',
          line: lineNum,
          column: colonCol,
          hint: "Missing event description after trailing ':'. Add event text after ': ' or remove the trailing ':'.",
          suggestion: formatTimelineSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }

      // Check for clock timestamp (`HH:MM` or `HH:MM:SS`) inside a time period (`10:30 : Launch`, `09:00`, `10:30-11:00 : Standup`)
      const prevCode = badColonIdx > 0 ? trimmed.charCodeAt(badColonIdx - 1) : 0;
      const nextCode = trimmed.charCodeAt(badColonIdx + 1);
      if (prevCode >= 0x30 && prevCode <= 0x39 && nextCode >= 0x30 && nextCode <= 0x39) {
        let tsStart = badColonIdx - 1;
        while (
          tsStart > 0 &&
          trimmed.charCodeAt(tsStart - 1) >= 0x30 &&
          trimmed.charCodeAt(tsStart - 1) <= 0x39
        ) {
          tsStart--;
        }
        const leftDigits = badColonIdx - tsStart;
        const beforeTsOk = tsStart === 0 || isPieHorizontalWs(trimmed.charAt(tsStart - 1));
        const tsSlice = trimmed.slice(tsStart);
        const clockMatch = /^(\d{1,2}(?::\d{2}){1,2})(?:$|[\t :–-]|(?:am|pm)\b)/i.exec(tsSlice);
        if (beforeTsOk && leftDigits >= 1 && leftDigits <= 2 && clockMatch) {
          const tsRaw = clockMatch[1];
          const tsDot = tsRaw.replaceAll(':', '.');
          return {
            code: 'TIMELINE_COLON_SPACING',
            line: lineNum,
            column: colonCol,
            hint: `Colons (':') separate a time period from its events in timeline diagrams and cannot appear inside a period label ('${tsRaw}'). Use '${tsDot}' or HTML entity '#58;' instead.`,
          };
        }
      }

      // Missing space after `:` (`2024 :Launch`, `2024:Launch`, `:Launch`)
      const candidate = `${prefix}${trimmed.slice(0, badColonIdx + 1)} ${trimmed.slice(badColonIdx + 1)}`;
      return {
        code: 'TIMELINE_COLON_SPACING',
        line: lineNum,
        column: colonCol,
        hint: "Timeline events require a space immediately after ':' (write ': Event', not ':Event').",
        suggestion: formatTimelineSuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }
  }

  return undefined;
};

const JOURNEY_TITLE_RE = /^title[\t ][^\n\r#;]+/i;
const JOURNEY_ACC_TITLE_RE = /^acctitle[\t ]*:[^\n\r]*/i;
const JOURNEY_ACC_DESCR_SINGLE_RE = /^accdescr[\t ]*:[^\n\r]*/i;
const JOURNEY_ACC_DESCR_BLOCK_START_RE = /^accdescr[\t ]*{/i;
// `"title"\s` and `"section"\s` match only ONE `\s` char, so trailing horizontal space prevents crossing `\n`
const JOURNEY_BARE_SINGLE_WS_CROSS_RE = /^(title|section)$/i;
// `accTitle\s*` and `accDescr\s*` allow `\s*` across trailing horizontal spaces and blank lines
const JOURNEY_BARE_MULTI_WS_CROSS_RE = /^(acctitle|accdescr)[\t ]*$/i;
const JOURNEY_SECTION_RE = /^section[\t ][^\n\r#:;]+/i;
const JOURNEY_KEYWORD_BOUNDARY_RE = /^journey(?!\w)/i;

const scanJourneyCore = (
  rawLines: readonly string[],
  headerIdx: number,
  overrideLineIdx?: number,
  overrideLineText?: string
): JourneyDiagramStructure => {
  const lineContexts: JourneyLineContext[] = Array.from({ length: rawLines.length }, () => ({
    inDirective: false,
    inAccDescr: false,
    isComment: false,
  }));
  const validStatementLines = new Set<number>();

  let valid = true;
  let seenHeader = false;
  let taskCount = 0;
  let firstInvalidSemicolon: { line: number; col: number } | undefined;
  let firstMissingTaskData: { line: number; col: number } | undefined;
  let firstUnexpectedTaskData: { line: number; col: number } | undefined;
  let unclosedAccDescrLine: number | undefined;

  let inDirective = false;
  let inAccDescr = false;
  let accDescrOpenLine = 0;
  let pendingCrossLine:
    | { kind: 'title' | 'section' | 'accTitle' | 'accDescr'; line: number; col: number }
    | undefined;
  let pendingAccValueOrigin: { line: number; colonLine?: number } | undefined;

  const safeStart = Math.max(0, Math.min(headerIdx, rawLines.length));

  const parseJourneySlice = (
    slice: string,
    lineNumber: number,
    baseColOffset: number,
    lineIndex: number
  ): boolean => {
    let pos = 0;
    while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
      pos++;
    }
    if (pos >= slice.length) {
      return true;
    }
    if (
      (slice.startsWith('%%', pos) && !slice.startsWith('%%{', pos)) ||
      (slice.charAt(pos) !== '}' && slice.startsWith('%%', pos + 1)) ||
      slice.charAt(pos) === '#'
    ) {
      lineContexts[lineIndex].isComment = true;
      return true;
    }

    let lineOk = true;
    while (pos < slice.length) {
      while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
        pos++;
      }
      if (pos >= slice.length) {
        break;
      }
      if (
        (slice.startsWith('%%', pos) && !slice.startsWith('%%{', pos)) ||
        (slice.charAt(pos) !== '}' && slice.startsWith('%%', pos + 1)) ||
        slice.charAt(pos) === '#'
      ) {
        break;
      }

      const rem = slice.slice(pos);

      if (rem.startsWith(';')) {
        firstInvalidSemicolon ??= { line: lineNumber, col: baseColOffset + pos + 1 };
        lineOk = false;
        break;
      }

      // Word-bounded `journey` inside body lexes as `'journey'` token (illegal in `statement`)
      if (JOURNEY_KEYWORD_BOUNDARY_RE.test(rem)) {
        lineOk = false;
        break;
      }

      if (JOURNEY_ACC_TITLE_RE.test(rem) || JOURNEY_ACC_DESCR_SINGLE_RE.test(rem)) {
        const colonIdx = rem.indexOf(':');
        if (rem.slice(colonIdx + 1).trim().length === 0) {
          // Trailing `\s*` on `accTitle\s*":"\s*` / `accDescr\s*":"\s*` crosses `\n` into `%x`
          pendingAccValueOrigin = { line: lineNumber };
          return true;
        }
        break;
      }

      const accBlock = JOURNEY_ACC_DESCR_BLOCK_START_RE.exec(rem);
      if (accBlock) {
        const afterOpen = rem.slice(accBlock[0].length);
        const closeBrace = afterOpen.indexOf('}');
        if (closeBrace !== -1) {
          pos += accBlock[0].length + closeBrace + 1;
          continue;
        }
        inAccDescr = true;
        accDescrOpenLine = lineNumber;
        return true;
      }

      const bareCrossLine =
        JOURNEY_BARE_SINGLE_WS_CROSS_RE.exec(rem) ?? JOURNEY_BARE_MULTI_WS_CROSS_RE.exec(rem);
      if (bareCrossLine) {
        const kw = bareCrossLine[1].toLowerCase();
        const kind =
          kw === 'title'
            ? 'title'
            : kw === 'section'
              ? 'section'
              : kw === 'acctitle'
                ? 'accTitle'
                : 'accDescr';
        pendingCrossLine = { kind, line: lineNumber, col: baseColOffset + pos + 1 };
        return true;
      }

      const titleMatch = JOURNEY_TITLE_RE.exec(rem);
      if (titleMatch) {
        pos += titleMatch[0].length;
        continue;
      }

      const sectionMatch = JOURNEY_SECTION_RE.exec(rem);
      if (sectionMatch) {
        pos += sectionMatch[0].length;
        continue;
      }

      if (slice.charAt(pos) === ':') {
        firstUnexpectedTaskData ??= { line: lineNumber, col: baseColOffset + pos + 1 };
        lineOk = false;
        break;
      }

      // `taskName` (`[^#:\n;]+`) MUST be followed by `taskData` (`":"[^#\n;]+`)
      let nameEnd = pos;
      while (nameEnd < slice.length) {
        const c = slice.charAt(nameEnd);
        if (c === '#' || c === ':' || c === ';') {
          break;
        }
        nameEnd++;
      }
      if (nameEnd === pos) {
        lineOk = false;
        break;
      }
      if (nameEnd >= slice.length || slice.charAt(nameEnd) === '#') {
        firstMissingTaskData ??= { line: lineNumber, col: baseColOffset + pos + 1 };
        lineOk = false;
        break;
      }
      if (slice.charAt(nameEnd) === ';') {
        firstInvalidSemicolon ??= { line: lineNumber, col: baseColOffset + nameEnd + 1 };
        lineOk = false;
        break;
      }
      // `slice.charAt(nameEnd) === ':'`: require >= 1 char matching `[^#\n;]` for `taskData`
      let dataEnd = nameEnd + 1;
      while (dataEnd < slice.length) {
        const c = slice.charAt(dataEnd);
        if (c === '#' || c === ';') {
          break;
        }
        dataEnd++;
      }
      if (dataEnd === nameEnd + 1) {
        firstMissingTaskData ??= { line: lineNumber, col: baseColOffset + nameEnd + 1 };
        lineOk = false;
        break;
      }
      taskCount++;
      pos = dataEnd;
    }

    if (lineOk && !inAccDescr) {
      validStatementLines.add(lineNumber);
    }
    return lineOk;
  };

  for (let i = safeStart; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    const rawLineInput =
      overrideLineIdx === i && overrideLineText !== undefined ? overrideLineText : rawLines[i];
    let rEnd = rawLineInput.length;
    while (rEnd > 0 && rawLineInput.charCodeAt(rEnd - 1) === 0x0d) {
      rEnd--;
    }
    const rawLine = rEnd === rawLineInput.length ? rawLineInput : rawLineInput.slice(0, rEnd);
    let processed = rawLine;
    let colOffset = 0;

    if (inDirective) {
      lineContexts[i].inDirective = true;
      const closeDir = rawLine.indexOf('}%%');
      if (closeDir !== -1) {
        inDirective = false;
        const afterClose = rawLine.slice(closeDir + 3);
        processed = afterClose.includes('%%{')
          ? stripInlineDirectivesLinear(afterClose)
          : afterClose;
        colOffset = closeDir + 3;
      } else {
        continue;
      }
    } else if (!inAccDescr && rawLine.includes('%%{')) {
      const openDir = rawLine.indexOf('%%{');
      const closeDir = rawLine.indexOf('}%%', openDir + 3);
      if (closeDir === -1) {
        inDirective = true;
        lineContexts[i].inDirective = true;
        processed = rawLine.slice(0, openDir);
      } else {
        processed = stripInlineDirectivesLinear(rawLine);
        if (processed.trim().length === 0) {
          lineContexts[i].inDirective = true;
          continue;
        }
        colOffset = computeLeadingDirectiveColOffset(rawLine, processed);
      }
    }

    if (processed.includes('<') && processed.includes('="')) {
      processed = normalizeHtmlTagQuotes(processed);
    }

    const trimmedStart = processed.trimStart();

    if (inAccDescr) {
      lineContexts[i].inAccDescr = true;
      const closeBrace = processed.indexOf('}');
      if (closeBrace !== -1) {
        inAccDescr = false;
        validStatementLines.add(accDescrOpenLine);
        const tail = processed.slice(closeBrace + 1);
        if (tail.trim().length === 0) {
          validStatementLines.add(lineNumber);
        } else if (!parseJourneySlice(tail, lineNumber, colOffset + closeBrace + 1, i)) {
          valid = false;
        }
      }
      continue;
    }

    // `cleanupComments` strips full-line `%%...` comments (len > 2) before Jison sees `\n`
    if (
      trimmedStart.startsWith('%%') &&
      !trimmedStart.startsWith('%%{') &&
      trimmedStart.length > 2
    ) {
      lineContexts[i].isComment = true;
      continue;
    }

    if (pendingAccValueOrigin) {
      if (trimmedStart.length === 0) {
        continue;
      }
      // Exclusive `%x acc_title` / `%x acc_descr` consumes the next non-blank line verbatim
      validStatementLines.add(pendingAccValueOrigin.line);
      if (pendingAccValueOrigin.colonLine !== undefined) {
        validStatementLines.add(pendingAccValueOrigin.colonLine);
      }
      validStatementLines.add(lineNumber);
      pendingAccValueOrigin = undefined;
      continue;
    }

    if (pendingCrossLine) {
      const pending = pendingCrossLine;
      if (pending.kind === 'title') {
        pendingCrossLine = undefined;
        let stopIdx = 0;
        while (
          stopIdx < processed.length &&
          processed.charAt(stopIdx) !== '#' &&
          processed.charAt(stopIdx) !== ';'
        ) {
          stopIdx++;
        }
        if (stopIdx > 0) {
          validStatementLines.add(pending.line);
          if (stopIdx >= processed.length || processed.charAt(stopIdx) === '#') {
            validStatementLines.add(lineNumber);
          } else if (
            !parseJourneySlice(processed.slice(stopIdx), lineNumber, colOffset + stopIdx, i)
          ) {
            valid = false;
          }
          continue;
        }
        firstMissingTaskData ??= { line: pending.line, col: pending.col };
        valid = false;
      } else if (pending.kind === 'section') {
        pendingCrossLine = undefined;
        let stopIdx = 0;
        while (
          stopIdx < processed.length &&
          processed.charAt(stopIdx) !== '#' &&
          processed.charAt(stopIdx) !== ':' &&
          processed.charAt(stopIdx) !== ';'
        ) {
          stopIdx++;
        }
        if (stopIdx > 0) {
          validStatementLines.add(pending.line);
          if (stopIdx >= processed.length || processed.charAt(stopIdx) === '#') {
            validStatementLines.add(lineNumber);
          } else if (
            !parseJourneySlice(processed.slice(stopIdx), lineNumber, colOffset + stopIdx, i)
          ) {
            valid = false;
          }
          continue;
        }
        firstMissingTaskData ??= { line: pending.line, col: pending.col };
        valid = false;
      } else {
        if (trimmedStart.length === 0) {
          if (pending.kind === 'accDescr') {
            lineContexts[i].inAccDescr = true;
          }
          continue;
        }
        pendingCrossLine = undefined;
        if (trimmedStart.startsWith(':')) {
          if (trimmedStart.slice(1).trim().length === 0) {
            pendingAccValueOrigin = { line: pending.line, colonLine: lineNumber };
            continue;
          }
          validStatementLines.add(pending.line);
          validStatementLines.add(lineNumber);
          continue;
        }
        if (pending.kind === 'accDescr' && trimmedStart.startsWith('{')) {
          lineContexts[i].inAccDescr = true;
          accDescrOpenLine = pending.line;
          const openIdx = processed.indexOf('{');
          const afterOpen = processed.slice(openIdx + 1);
          const closeBrace = afterOpen.indexOf('}');
          if (closeBrace !== -1) {
            validStatementLines.add(pending.line);
            const tail = afterOpen.slice(closeBrace + 1);
            if (tail.trim().length === 0) {
              validStatementLines.add(lineNumber);
            } else if (
              !parseJourneySlice(tail, lineNumber, colOffset + openIdx + 1 + closeBrace + 1, i)
            ) {
              valid = false;
            }
          } else {
            inAccDescr = true;
          }
          continue;
        }
        // Bare `accTitle` / `accDescr` not followed by `:` / `{` became `taskName` without `taskData`
        firstMissingTaskData ??= { line: pending.line, col: pending.col };
        valid = false;
      }
    }

    // Bare `%%` or `#` full-line comments
    if (
      (trimmedStart.startsWith('%%') && !trimmedStart.startsWith('%%{')) ||
      trimmedStart.startsWith('#')
    ) {
      lineContexts[i].isComment = true;
      continue;
    }

    if (trimmedStart.length === 0) {
      continue;
    }

    if (!seenHeader) {
      seenHeader = true;
      let pos = 0;
      while (pos < processed.length && isPieHorizontalWs(processed.charAt(pos))) {
        pos++;
      }
      const afterLead = processed.slice(pos);
      if (!/^journey(?!\w)/i.test(afterLead)) {
        valid = false;
        continue;
      }
      pos += 7;
      while (pos < processed.length && isPieHorizontalWs(processed.charAt(pos))) {
        pos++;
      }
      if (
        pos >= processed.length ||
        (processed.startsWith('%%', pos) && !processed.startsWith('%%{', pos)) ||
        processed.charAt(pos) === '#'
      ) {
        validStatementLines.add(lineNumber);
        continue;
      }
      if (!parseJourneySlice(processed.slice(pos), lineNumber, colOffset + pos, i)) {
        valid = false;
      }
      continue;
    }

    if (!parseJourneySlice(processed, lineNumber, colOffset, i)) {
      valid = false;
    }
  }

  if (!seenHeader) {
    valid = false;
  }
  if (pendingCrossLine) {
    firstMissingTaskData ??= { line: pendingCrossLine.line, col: pendingCrossLine.col };
    valid = false;
  }
  if (pendingAccValueOrigin) {
    valid = false;
  }
  if (inAccDescr) {
    unclosedAccDescrLine = accDescrOpenLine;
    valid = false;
  }

  return {
    headerIdx,
    lineContexts,
    taskCount,
    firstInvalidSemicolon,
    firstMissingTaskData,
    firstUnexpectedTaskData,
    unclosedAccDescrLine,
    validStatementLines,
    valid,
  };
};

/**
 * Single-pass O(N) User Journey structure scanner mirroring `journey.jison`,
 * `normalizeHtmlTagQuotes`, and `cleanupComments`.
 */
export function scanJourneyStructure(
  rawLines: readonly string[],
  headerIdx: number
): JourneyDiagramStructure {
  return scanJourneyCore(rawLines, headerIdx);
}

/**
 * O(N) round-trip gate for single-line User Journey `Try:` suggestions. Replaces
 * `rawLines[lineNumber - 1]` with `candidateLine` and returns `true` iff the entire
 * User Journey diagram lexes and parses cleanly.
 */
export function simulatePatchedJourney(
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidateLine: string
): boolean {
  if (lineNumber < 1 || lineNumber > rawLines.length) {
    return false;
  }
  return scanJourneyCore(rawLines, headerIdx, lineNumber - 1, candidateLine).valid;
}

const formatJourneySuggestion = (
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidate: string | undefined
): string | undefined => {
  if (!candidate || candidate.length > MAX_SUGGESTION_LENGTH) {
    return undefined;
  }
  return simulatePatchedJourney(rawLines, headerIdx, lineNumber, candidate)
    ? candidate.trim()
    : undefined;
};

const JOURNEY_NUMERIC_SCORE_RE = /^[\t ]*-?\d+(?:\.\d+)?[\t ]*$/;

const isJourneyCjkWrapperOpen = (ch: string): string | undefined => {
  switch (ch) {
    case '（':
      return '）';
    case '「':
      return '」';
    case '『':
      return '』';
    case '【':
      return '】';
    case '《':
      return '》';
    case '“':
      return '”';
    case '(':
      return ')';
    case '"':
      return '"';
    default:
      return undefined;
  }
};

const scanJourneyLineForFullwidth = (
  rawLines: readonly string[],
  line: string,
  lineNumber: number,
  headerIdx: number,
  structure: JourneyDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  if (lineNumber < headerIdx + 1) {
    return undefined;
  }

  // Case A: Unclosed `accDescr {` — detect full-width `｝` closer (standalone, single-line, or EOL)
  if (
    structure.unclosedAccDescrLine !== undefined &&
    lineNumber >= structure.unclosedAccDescrLine
  ) {
    const trimmedEnd = line.trimEnd();
    let badCloseIdx = -1;
    const firstFullClose = line.indexOf('｝');
    if (firstFullClose !== -1 && line.slice(0, firstFullClose).trim().length === 0) {
      badCloseIdx = firstFullClose;
    } else if (
      trimmedEnd.endsWith('｝') &&
      countCharOccurrences(trimmedEnd, '｝') > countCharOccurrences(trimmedEnd, '｛')
    ) {
      badCloseIdx = trimmedEnd.length - 1;
    }
    if (badCloseIdx !== -1) {
      const candidate = `${line.slice(0, badCloseIdx)}}${line.slice(badCloseIdx + 1)}`;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: badCloseIdx + 1,
        hint: "Full-width '｝' cannot close an 'accDescr {' block. Use ASCII '}' instead.",
        suggestion: formatJourneySuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
    return undefined;
  }

  // Protect every valid line (including Chinese titles, sections, and valid tasks with CJK parens)
  if (structure.validStatementLines.has(lineNumber)) {
    return undefined;
  }
  const ctx = structure.lineContexts[lineNumber - 1];
  if (ctx?.inDirective || ctx?.isComment || ctx?.inAccDescr) {
    return undefined;
  }

  const { prefix, rest } = splitLeadingInlineDirectives(line);
  const trimmed = rest.trimEnd();
  if (trimmed.length === 0) {
    return undefined;
  }

  // Case B: Failing `journey` header line with full-width punctuation (`journey：`, `journey；`, `journey，`)
  if (lineNumber === headerIdx + 1) {
    const headerFullMark = /^(journey)([\t ]*)([，：；])(.*)$/i.exec(trimmed);
    if (headerFullMark) {
      const badChar = headerFullMark[3];
      const badCol = prefix.length + headerFullMark[1].length + headerFullMark[2].length + 1;
      const tail = headerFullMark[4].trim();
      const candidate =
        tail.length === 0 ||
        (tail.startsWith('%%') && !tail.startsWith('%%{')) ||
        tail.startsWith('#')
          ? `${prefix}journey${tail.length > 0 ? ` ${tail}` : ''}`
          : undefined;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: badCol,
        hint: `Full-width '${badChar}' is not allowed on the 'journey' header line. Remove '${badChar}'.`,
        suggestion: formatJourneySuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
  }

  // Extract statement body (slicing past `journey ` if an inline task sits on the header line)
  let bodyStart = 0;
  if (lineNumber === headerIdx + 1 && JOURNEY_KEYWORD_BOUNDARY_RE.test(trimmed)) {
    bodyStart = 7;
    while (bodyStart < trimmed.length && isPieHorizontalWs(trimmed.charAt(bodyStart))) {
      bodyStart++;
    }
  }
  const body = trimmed.slice(bodyStart);
  const bodyColBase = prefix.length + bodyStart;
  if (body.length === 0) {
    return undefined;
  }

  // Case C: `accTitle：` / `accDescr：` / `accDescr｛`
  const accColon = /^(acctitle|accdescr)([\t ]*)(：)(.*)$/i.exec(body);
  if (accColon) {
    const col = bodyColBase + accColon[1].length + accColon[2].length + 1;
    const candidate = `${line.slice(0, bodyColBase)}${accColon[1]}${accColon[2]}:${accColon[4]}`;
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: col,
      hint: `Full-width '：' is not allowed after '${accColon[1]}'. Use ASCII ':' instead.`,
      suggestion: formatJourneySuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }
  const accOpen = /^(accdescr)([\t ]*)(｛)(.*)$/i.exec(body);
  if (accOpen) {
    const col = bodyColBase + accOpen[1].length + accOpen[2].length + 1;
    let tail = accOpen[4];
    const trimmedTail = tail.trimEnd();
    if (
      trimmedTail.endsWith('｝') &&
      countCharOccurrences(trimmedTail, '｝') > countCharOccurrences(trimmedTail, '｛')
    ) {
      tail = `${trimmedTail.slice(0, -1)}}`;
    }
    const candidate = `${line.slice(0, bodyColBase)}${accOpen[1]}${accOpen[2]}{${tail}`;
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: col,
      hint: "Full-width '｛' cannot open an 'accDescr' block. Use ASCII '{' instead.",
      suggestion: formatJourneySuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  // Case C2: `title：我的旅程` or `section：第一阶段` (valid `title 我的旅程：2026` is already skipped via `validStatementLines`)
  const titleSectionFullColon = /^(title|section)([\t ]*)(：)(.*)$/i.exec(body);
  if (titleSectionFullColon) {
    const kw = titleSectionFullColon[1].toLowerCase();
    const col = bodyColBase + titleSectionFullColon[1].length + titleSectionFullColon[2].length + 1;
    const tail = titleSectionFullColon[4].trimStart();
    const candidate =
      tail.trim().length > 0 ? `${line.slice(0, bodyColBase)}${kw} ${tail}` : undefined;
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: col,
      hint: `User Journey '${kw}' takes a space, not full-width '：'. Replace '：' with a space.`,
      suggestion: formatJourneySuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  // Never rewrite `title` or `section` lines as tasks
  if (/^(?:title|section)(?:$|[\t :])/i.test(body)) {
    return undefined;
  }

  // Case D: Failing task line with full-width `：` separators (and NO ASCII `:` before `#`/`;`)
  let limit = body.length;
  for (let i = 0; i < body.length; i++) {
    const ch = body.charAt(i);
    if (ch === '#' || ch === ';') {
      limit = i;
      break;
    }
    if (ch === ':') {
      // Line already has an ASCII `:` separator; failure is not caused by full-width `：`
      return undefined;
    }
  }

  // Collect structural `：` outside balanced CJK/ASCII wrapper pairs (`（...）`, `「...」`, etc.)
  // Cache each closer's lastIndexOf at most once (<= 8 distinct wrappers) so scanning stays strictly O(L)
  const colonIndices: number[] = [];
  const lastCloserCache = new Map<string, number>();
  let activeClose: string | undefined;
  for (let i = 0; i < limit; i++) {
    const ch = body.charAt(i);
    if (activeClose !== undefined) {
      if (ch === activeClose) {
        activeClose = undefined;
      }
      continue;
    }
    const closer = isJourneyCjkWrapperOpen(ch);
    if (closer !== undefined) {
      let lastClose = lastCloserCache.get(closer);
      if (lastClose === undefined) {
        lastClose = body.lastIndexOf(closer, limit - 1);
        lastCloserCache.set(closer, lastClose);
      }
      if (lastClose > i) {
        activeClose = closer;
        continue;
      }
    }
    if (ch === '：') {
      colonIndices.push(i);
    }
  }

  if (colonIndices.length === 0) {
    return undefined;
  }

  const firstColon = colonIndices[0];
  const taskNamePart = body.slice(0, firstColon).trim();
  if (taskNamePart.length === 0) {
    return undefined;
  }
  const scoreEnd = colonIndices.length >= 2 ? colonIndices[1] : limit;
  const scorePart = body.slice(firstColon + 1, scoreEnd);
  if (scorePart.trim().length === 0) {
    return undefined;
  }
  // Require either a numeric score (`任务：5`) or 2+ structural `：` (`任务：评分：角色`) to avoid prose FPs
  if (colonIndices.length === 1 && !JOURNEY_NUMERIC_SCORE_RE.test(scorePart)) {
    return undefined;
  }

  // Only the first two `：` are structural delimiters (`Task: Score: Actors`; `journeyDb` drops a 3rd `:`)
  const structuralColons = colonIndices.slice(0, 2);
  // Also normalize full-width `，` inside the actors list (after the 2nd `：`)
  const actorsStart = structuralColons.length >= 2 ? structuralColons[1] + 1 : limit;
  const issues: { column: number; token: string; ascii: string }[] = [];
  let totalIssues = 0;
  const replacements: { idx: number; replacement: string }[] = [];

  for (const idx of structuralColons) {
    totalIssues++;
    if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
      issues.push({ column: bodyColBase + idx + 1, token: '：', ascii: ':' });
    }
    const nextCh = idx + 1 < limit ? body.charAt(idx + 1) : '';
    const needSpace = nextCh.length > 0 && !isPieHorizontalWs(nextCh);
    replacements.push({ idx, replacement: needSpace ? ': ' : ':' });
  }

  for (let i = actorsStart; i < limit; i++) {
    if (body.charAt(i) === '，') {
      totalIssues++;
      if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
        issues.push({ column: bodyColBase + i + 1, token: '，', ascii: ',' });
      }
      const nextCh = i + 1 < limit ? body.charAt(i + 1) : '';
      const needSpace = nextCh.length > 0 && !isPieHorizontalWs(nextCh);
      replacements.push({ idx: i, replacement: needSpace ? ', ' : ',' });
    }
  }

  issues.sort((a, b) => a.column - b.column);

  let candidate: string | undefined;
  if (line.length <= MAX_SUGGESTION_LENGTH) {
    replacements.sort((a, b) => a.idx - b.idx);
    let rebuiltBody = '';
    let copiedFrom = 0;
    for (const r of replacements) {
      rebuiltBody += body.slice(copiedFrom, r.idx) + r.replacement;
      copiedFrom = r.idx + 1;
    }
    rebuiltBody += body.slice(copiedFrom);
    candidate = `${line.slice(0, bodyColBase)}${rebuiltBody}`;
  }

  const issueLines = issues.map(
    (issue) =>
      `  line ${lineNumber}, col ${issue.column}: full-width '${issue.token}' -> use '${issue.ascii}'`
  );
  if (totalIssues > issues.length) {
    issueLines.push(`  ... and ${totalIssues - issues.length} more on line ${lineNumber}`);
  }

  return {
    code: 'FULLWIDTH_PUNCTUATION',
    line: lineNumber,
    column: issues[0].column,
    hint: `Full-width punctuation detected in journey task:\n${issueLines.join('\n')}`,
    suggestion: formatJourneySuggestion(rawLines, headerIdx, lineNumber, candidate),
  };
};

const findTrailingJourneyWrongSepScore = (
  effective: string
): { sepIdx: number; sepChar: string; taskName: string; scoreStr: string } | undefined => {
  // Strictly O(L) backward scan for `<TaskName> - <score>`, `<TaskName> = <score>`, or `<TaskName>, <score>`
  let end = effective.length;
  while (end > 0 && isPieHorizontalWs(effective.charAt(end - 1))) {
    end--;
  }
  if (end === 0) {
    return undefined;
  }

  let numStart = end;
  let seenDigit = false;
  let seenDot = false;
  while (numStart > 0) {
    const ch = effective.charAt(numStart - 1);
    if (ch >= '0' && ch <= '9') {
      seenDigit = true;
      numStart--;
      continue;
    }
    if (ch === '.' && !seenDot && seenDigit) {
      seenDot = true;
      numStart--;
      continue;
    }
    break;
  }
  if (!seenDigit || numStart === 0) {
    return undefined;
  }
  // Optional leading minus for negative score (`Make tea = -1`)
  if (effective.charAt(numStart - 1) === '-') {
    const beforeMinus = numStart >= 2 ? effective.charAt(numStart - 2) : '';
    if (
      beforeMinus === '' ||
      isPieHorizontalWs(beforeMinus) ||
      beforeMinus === '=' ||
      beforeMinus === ','
    ) {
      numStart--;
    }
  }
  const scoreStr = effective.slice(numStart, end);
  if (!JOURNEY_NUMERIC_SCORE_RE.test(scoreStr)) {
    return undefined;
  }

  let sepEnd = numStart;
  while (sepEnd > 0 && isPieHorizontalWs(effective.charAt(sepEnd - 1))) {
    sepEnd--;
  }
  if (sepEnd === 0) {
    return undefined;
  }

  const sepIdx = sepEnd - 1;
  const sepChar = effective.charAt(sepIdx);
  if (sepChar !== '-' && sepChar !== '=' && sepChar !== ',') {
    return undefined;
  }
  // For `-`, require whitespace on BOTH sides so hyphenated words like `Step-2` are never misclassified
  if (
    sepChar === '-' &&
    (sepIdx === 0 || !isPieHorizontalWs(effective.charAt(sepIdx - 1)) || sepEnd === numStart)
  ) {
    return undefined;
  }

  const taskName = effective.slice(0, sepIdx).trim();
  if (taskName.length === 0) {
    return undefined;
  }
  return { sepIdx, sepChar, taskName, scoreStr };
};

const detectJourneySyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  headerIdx: number,
  structure: JourneyDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const headerLine = headerIdx + 1;
  const primaryLine = Math.max(headerLine, Math.min(mappedLine, rawLines.length));

  // P0: Unclosed `accDescr {` block (check for distant full-width `｝` closer first)
  if (structure.unclosedAccDescrLine !== undefined) {
    for (let idx = structure.unclosedAccDescrLine - 1; idx < rawLines.length; idx++) {
      const hit = scanJourneyLineForFullwidth(
        rawLines,
        rawLines[idx],
        idx + 1,
        headerIdx,
        structure
      );
      if (hit) {
        return hit;
      }
    }
    const openRaw = rawLines[structure.unclosedAccDescrLine - 1] ?? '';
    const openCol = Math.max(1, openRaw.indexOf('{') + 1);
    return {
      code: 'JOURNEY_HEADER_SYNTAX',
      line: structure.unclosedAccDescrLine,
      column: openCol,
      hint: `Unclosed 'accDescr {' block opened on line ${structure.unclosedAccDescrLine}. Add a closing '}' on its own line.`,
    };
  }

  // P1: Header-line syntax mistakes (`journeyChart`, `userJourney`, `journey:`, `journey TD`, `journey journey`)
  if (!structure.validStatementLines.has(headerLine)) {
    const rawHeader = rawLines[headerIdx] ?? '';
    const { prefix, rest } = splitLeadingInlineDirectives(rawHeader);
    const trimmed = rest.trimEnd();

    const gluedMatch =
      /^(journey(?:chart|diagram|-chart|-diagram|-v\d+)|user[_-]?journey)\b(.*)$/i.exec(trimmed);
    if (gluedMatch) {
      const tail = gluedMatch[2].trim();
      const tailIsComment =
        (tail.startsWith('%%') && !tail.startsWith('%%{')) || tail.startsWith('#');
      const candidate =
        tail.length === 0 || tailIsComment
          ? `${prefix}journey${tail.length > 0 ? ` ${tail}` : ''}`
          : undefined;
      return {
        code: 'JOURNEY_HEADER_SYNTAX',
        line: headerLine,
        column: prefix.length + 1,
        hint: `Invalid User Journey header '${truncateHintExcerpt(gluedMatch[1])}'. Use 'journey' on its own line.`,
        suggestion: formatJourneySuggestion(rawLines, headerIdx, headerLine, candidate),
      };
    }

    const headerMarkMatch = /^(journey)([\t ]*)([:;])(.*)$/i.exec(trimmed);
    if (headerMarkMatch) {
      const badMark = headerMarkMatch[3];
      const markCol = prefix.length + headerMarkMatch[1].length + headerMarkMatch[2].length + 1;
      const tail = headerMarkMatch[4].trim();
      const tailIsComment =
        (tail.startsWith('%%') && !tail.startsWith('%%{')) || tail.startsWith('#');
      const tailIsDir = /^(?:lr|rl|td|tb|bt)$/i.test(tail);
      const candidate =
        tail.length === 0 || tailIsDir
          ? `${prefix}journey`
          : tailIsComment
            ? `${prefix}journey ${tail}`
            : undefined;
      return {
        code: 'JOURNEY_HEADER_SYNTAX',
        line: headerLine,
        column: markCol,
        hint: `Do not put '${badMark}' after 'journey'. Write 'journey' on its own line.`,
        suggestion: formatJourneySuggestion(rawLines, headerIdx, headerLine, candidate),
      };
    }

    const headerDirMatch = /^(journey)([\t ]+)(lr|rl|td|tb|bt)(?:$|([\t ]+(?:%%(?!{)|#).*))$/i.exec(
      trimmed
    );
    if (headerDirMatch) {
      const dirCol = prefix.length + headerDirMatch[1].length + headerDirMatch[2].length + 1;
      const commentTail = headerDirMatch[4] ? ` ${headerDirMatch[4].trim()}` : '';
      const candidate = `${prefix}journey${commentTail}`;
      return {
        code: 'JOURNEY_HEADER_SYNTAX',
        line: headerLine,
        column: dirCol,
        hint: `User Journey diagrams do not accept a layout direction ('${headerDirMatch[3]}'). Write 'journey' on its own line.`,
        suggestion: formatJourneySuggestion(rawLines, headerIdx, headerLine, candidate),
      };
    }

    const dupHeaderMatch = /^(journey)([\t ]+)(journey)(?=$|[\s#:;]|%%)(.*)$/i.exec(trimmed);
    if (dupHeaderMatch) {
      const dupCol = prefix.length + dupHeaderMatch[1].length + dupHeaderMatch[2].length + 1;
      const tail = dupHeaderMatch[4].trim();
      const tailIsComment =
        (tail.startsWith('%%') && !tail.startsWith('%%{')) || tail.startsWith('#');
      const candidate =
        tail.length === 0 || tailIsComment
          ? `${prefix}journey${tail.length > 0 ? ` ${tail}` : ''}`
          : undefined;
      return {
        code: 'JOURNEY_HEADER_SYNTAX',
        line: headerLine,
        column: dupCol,
        hint: "Duplicate 'journey' keyword on the header line. Write 'journey' once.",
        suggestion: formatJourneySuggestion(rawLines, headerIdx, headerLine, candidate),
      };
    }
  }

  const candidateLines: number[] = [primaryLine];
  if (primaryLine - 1 >= headerLine) {
    candidateLines.push(primaryLine - 1);
  }
  for (const hit of [
    structure.firstInvalidSemicolon,
    structure.firstUnexpectedTaskData,
    structure.firstMissingTaskData,
  ]) {
    if (hit && !candidateLines.includes(hit.line)) {
      candidateLines.push(hit.line);
    }
  }

  for (const lineNum of candidateLines) {
    if (lineNum < headerLine || structure.validStatementLines.has(lineNum)) {
      continue;
    }
    const ctx = structure.lineContexts[lineNum - 1];
    if (ctx?.inDirective || ctx?.isComment || ctx?.inAccDescr) {
      continue;
    }

    const rawLine = rawLines[lineNum - 1] ?? '';
    const { prefix, rest } = splitLeadingInlineDirectives(rawLine);
    const trimmed = rest.trimEnd();
    if (trimmed.length === 0) {
      continue;
    }

    let bodyStart = 0;
    if (lineNum === headerLine && JOURNEY_KEYWORD_BOUNDARY_RE.test(trimmed)) {
      bodyStart = 7;
      while (bodyStart < trimmed.length && isPieHorizontalWs(trimmed.charAt(bodyStart))) {
        bodyStart++;
      }
    }
    const body = trimmed.slice(bodyStart);
    const bodyColBase = prefix.length + bodyStart;
    if (body.length === 0) {
      continue;
    }

    // Locate `#` comment boundary and first `;` / `:` before `#` in a single O(L) pass
    let hashIdx = -1;
    let firstSemiIdx = -1;
    let firstColonIdx = -1;
    let semiCount = 0;
    let colonCount = 0;
    for (let i = 0; i < body.length; i++) {
      const ch = body.charAt(i);
      if (ch === '#') {
        hashIdx = i;
        break;
      }
      if (ch === ';') {
        if (firstSemiIdx === -1) {
          firstSemiIdx = i;
        }
        semiCount++;
      } else if (ch === ':') {
        if (firstColonIdx === -1) {
          firstColonIdx = i;
        }
        colonCount++;
      }
    }
    const effectiveEnd = hashIdx === -1 ? body.length : hashIdx;
    const effective = body.slice(0, effectiveEnd);
    const hashTail = hashIdx === -1 ? '' : ` ${body.slice(hashIdx)}`;

    // P2: `JOURNEY_SEMICOLON_NOT_ALLOWED` — `;` is forbidden everywhere outside `#` comments / `accDescr`
    if (firstSemiIdx !== -1) {
      const semiCol = bodyColBase + firstSemiIdx + 1;
      const afterFirstSemi = effective.slice(firstSemiIdx + 1).trim();

      // P2a: Trailing `;` or `;;` (`Make tea: 5: Me;`, `title My day;`, `section Phase 1;`)
      if (afterFirstSemi.replaceAll(';', '').trim().length === 0) {
        const beforeSemi = effective.slice(0, firstSemiIdx).trimEnd();
        const candidate =
          beforeSemi.length > 0
            ? `${rawLine.slice(0, bodyColBase)}${beforeSemi}${hashTail}`
            : undefined;
        return {
          code: 'JOURNEY_SEMICOLON_NOT_ALLOWED',
          line: lineNum,
          column: semiCol,
          hint: "Semicolons (';') are not allowed in User Journey diagrams. Remove the trailing ';'.",
          suggestion: formatJourneySuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }

      // P2b: `;` used as task field separator instead of `:` (`Make tea; 5: Me`, `Make tea: 5; Me`)
      const isTitleOrSection = /^(?:title|section)[\t ]/i.test(effective);
      if (!isTitleOrSection && firstSemiIdx > 0 && semiCount + colonCount <= 2) {
        const replaced = effective.replaceAll(';', ':').trimEnd();
        const c1 = replaced.indexOf(':');
        const c2 = c1 !== -1 ? replaced.indexOf(':', c1 + 1) : -1;
        const scoreSlice =
          c1 !== -1 ? replaced.slice(c1 + 1, c2 === -1 ? replaced.length : c2) : '';
        if (JOURNEY_NUMERIC_SCORE_RE.test(scoreSlice)) {
          const candidate = `${rawLine.slice(0, bodyColBase)}${replaced}${hashTail}`;
          return {
            code: 'JOURNEY_SEMICOLON_NOT_ALLOWED',
            line: lineNum,
            column: semiCol,
            hint: "Semicolons (';') are not allowed in User Journey diagrams. Use ':' to separate task name, score, and actors.",
            suggestion: formatJourneySuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
      }

      // P2c: Multi-statement or mid-text semicolon (`title My; day`, `Make tea: 5: Me; Drink: 4: Me`, `;bad`)
      return {
        code: 'JOURNEY_SEMICOLON_NOT_ALLOWED',
        line: lineNum,
        column: semiCol,
        hint:
          semiCount + colonCount > 2 && !isTitleOrSection
            ? "Semicolons (';') are not allowed in User Journey diagrams. Put each task on its own line."
            : "Semicolons (';') are not allowed in User Journey diagrams. Remove ';' or replace it with ',' or '-'.",
      };
    }

    // P3: `JOURNEY_SECTION_COLON` — colon inside `section` header OR bare `section` cross-line trap
    const sectionColonMatch = /^(section[\t ][^\n\r#:;]+):(.*)$/i.exec(effective);
    if (sectionColonMatch) {
      const colonCol = bodyColBase + sectionColonMatch[1].length + 1;
      const before = sectionColonMatch[1].trimEnd();
      const after = sectionColonMatch[2].trim();
      const rebuilt = after.length > 0 ? `${before} - ${after}` : before;
      const candidate = `${rawLine.slice(0, bodyColBase)}${rebuilt}${hashTail}`;
      return {
        code: 'JOURNEY_SECTION_COLON',
        line: lineNum,
        column: colonCol,
        hint: "'section' headers cannot contain ':' in User Journey diagrams (it starts task data). Replace ':' with '-' or remove it.",
        suggestion: formatJourneySuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }

    if (firstColonIdx !== -1 && lineNum > headerLine + 1) {
      let prevIdx = lineNum - 2;
      while (prevIdx > headerIdx) {
        const prevRaw = rawLines[prevIdx] ?? '';
        let prevEnd = prevRaw.length;
        while (prevEnd > 0 && prevRaw.charCodeAt(prevEnd - 1) === 0x0d) {
          prevEnd--;
        }
        const prevTrimStart = prevRaw.slice(0, prevEnd).trimStart();
        if (
          prevTrimStart.startsWith('%%') &&
          !prevTrimStart.startsWith('%%{') &&
          prevTrimStart.length > 2
        ) {
          prevIdx--;
          continue;
        }
        // Only bare `section` without trailing horizontal whitespace crosses `\n` via `"section"\s`
        if (/^section$/i.test(prevTrimStart)) {
          return {
            code: 'JOURNEY_SECTION_COLON',
            line: lineNum,
            column: bodyColBase + firstColonIdx + 1,
            hint: `The bare 'section' keyword on line ${prevIdx + 1} consumed the task name on line ${lineNum} as the section title, leaving ': ...' unexpected. Put the section name on line ${prevIdx + 1}.`,
          };
        }
        break;
      }
    }

    // P4: `JOURNEY_HEADER_SYNTAX` — bare `title`/`section`, reserved `journey` in body, or incomplete `accTitle`/`accDescr`
    const bareDirMatch = /^(title|section)[\t ]*$/i.exec(effective);
    if (bareDirMatch) {
      const kw = bareDirMatch[1].toLowerCase();
      return {
        code: 'JOURNEY_HEADER_SYNTAX',
        line: lineNum,
        column: bodyColBase + 1,
        hint: `User Journey '${kw}' requires a label on the same line (for example, '${kw} ${kw === 'title' ? 'My working day' : 'Go to work'}').`,
      };
    }

    if (lineNum > headerLine && JOURNEY_KEYWORD_BOUNDARY_RE.test(effective)) {
      return {
        code: 'JOURNEY_HEADER_SYNTAX',
        line: lineNum,
        column: bodyColBase + 1,
        hint: `A User Journey statement cannot start with the reserved keyword 'journey' ('${truncateHintExcerpt(effective, 32)}'). Rename or prefix the task (e.g. 'Start journey: 5: Me').`,
      };
    }

    const incompleteAccMatch = /^(acctitle|accdescr)(?:[\t ]*:)?[\t ]*$/i.exec(effective);
    if (incompleteAccMatch) {
      const kw = incompleteAccMatch[1].toLowerCase() === 'acctitle' ? 'accTitle' : 'accDescr';
      return {
        code: 'JOURNEY_HEADER_SYNTAX',
        line: lineNum,
        column: bodyColBase + 1,
        hint: `'${kw}' requires a value after ':' (for example, '${kw}: My description').`,
      };
    }

    // P5: `JOURNEY_MISSING_SCORE` — orphan `: 5: Me`, trailing `Make tea:`, split `Make tea\n : 5: Me`, wrong sep, or missing `: <score>`
    if (effective.startsWith(':')) {
      return {
        code: 'JOURNEY_MISSING_SCORE',
        line: lineNum,
        column: bodyColBase + 1,
        hint: `Task data ('${truncateHintExcerpt(effective, 32)}') is missing a task name before ':'. Write '<Task name>: <score 1-5>: <actors>'.`,
      };
    }

    if (firstColonIdx !== -1 && effective.slice(firstColonIdx + 1).trim().length === 0) {
      const taskPart = effective.slice(0, firstColonIdx).trim();
      return {
        code: 'JOURNEY_MISSING_SCORE',
        line: lineNum,
        column: bodyColBase + firstColonIdx + 1,
        hint: `Journey task '${truncateHintExcerpt(taskPart, 32)}' is missing a score after ':'. Write '${truncateHintExcerpt(taskPart, 24)}: 5: Actor' (score 1-5).`,
      };
    }

    if (firstColonIdx === -1) {
      // P5a: Split across two lines (`Make tea\n  : 5: Me`)
      if (lineNum < rawLines.length) {
        let nextIdx = lineNum;
        while (nextIdx < rawLines.length) {
          const nt = (rawLines[nextIdx] ?? '').trim();
          if (nt.length === 0 || (nt.startsWith('%%') && !nt.startsWith('%%{') && nt.length > 2)) {
            nextIdx++;
            continue;
          }
          if (nt.startsWith(':') && nt.length > 1) {
            return {
              code: 'JOURNEY_MISSING_SCORE',
              line: lineNum,
              column: bodyColBase + 1,
              hint: `Keep the task name and '${truncateHintExcerpt(nt, 24)}' on the same line (line ${nextIdx + 1} starts with ':').`,
            };
          }
          break;
        }
      }

      // P5b: Wrong separator (`Make tea - 5`, `Make tea = 5`, `Make tea, 5`)
      const wrongSep = findTrailingJourneyWrongSepScore(effective);
      if (wrongSep) {
        const candidate = `${rawLine.slice(0, bodyColBase)}${wrongSep.taskName}: ${wrongSep.scoreStr}${hashTail}`;
        return {
          code: 'JOURNEY_MISSING_SCORE',
          line: lineNum,
          column: bodyColBase + wrongSep.sepIdx + 1,
          hint: `Use ':' (not '${wrongSep.sepChar}') to separate a journey task name from its score (format: '<Task name>: <score 1-5>: <actors>').`,
          suggestion: formatJourneySuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }

      // P5c: Inline `%%` comment on task line without `: <score>` (`Make tea %% comment`)
      const pctIdx = effective.indexOf('%%');
      if (pctIdx > 0 && !effective.startsWith('%%{', pctIdx)) {
        const taskPart = effective.slice(0, pctIdx).trim();
        return {
          code: 'JOURNEY_MISSING_SCORE',
          line: lineNum,
          column: bodyColBase + 1,
          hint: `Journey task '${truncateHintExcerpt(taskPart, 32)}' is missing ': <score>' before '%%'. Write '<Task name>: <score 1-5>: <actors>' (use '#' for inline comments or put '%%' on its own line).`,
        };
      }

      // P5d: Plain task name missing `: <score>` (`Make tea`)
      const taskPart = effective.trim();
      if (taskPart.length > 0) {
        return {
          code: 'JOURNEY_MISSING_SCORE',
          line: lineNum,
          column: bodyColBase + 1,
          hint: `Journey task '${truncateHintExcerpt(taskPart, 32)}' is missing ': <score>' (format: '<Task name>: <score 1-5>: <actors>').`,
        };
      }
    }
  }

  return undefined;
};

const isXyAlphaChar = (code: number): boolean =>
  (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);

const isXyDigitChar = (code: number): boolean => code >= 0x30 && code <= 0x39;

const isXyWordChar = (code: number): boolean =>
  isXyAlphaChar(code) || isXyDigitChar(code) || code === 0x5f;

const isXyAlphaNumSymbol = (ch: string): boolean =>
  ch === '&' ||
  ch === '+' ||
  ch === '=' ||
  ch === '*' ||
  ch === '.' ||
  ch === '#' ||
  ch === '-' ||
  ch === '_';

const isXyCommentAt = (slice: string, pos: number): boolean =>
  (slice.startsWith('%%', pos) && !slice.startsWith('%%{', pos)) ||
  (slice.charAt(pos) !== '}' && slice.startsWith('%%', pos + 1));

const matchXyWordAt = (slice: string, pos: number, word: string): boolean =>
  matchAsciiCaseInsensitiveAt(slice, pos, word) &&
  (pos + word.length >= slice.length || !isXyWordChar(slice.charCodeAt(pos + word.length)));

const matchXyNumberEnd = (slice: string, pos: number): number => {
  let i = pos;
  if (i < slice.length && (slice.charAt(i) === '+' || slice.charAt(i) === '-')) {
    i++;
  }
  const intStart = i;
  while (i < slice.length && isXyDigitChar(slice.charCodeAt(i))) {
    i++;
  }
  if (i > intStart) {
    if (i + 1 < slice.length && slice.charAt(i) === '.' && isXyDigitChar(slice.charCodeAt(i + 1))) {
      i += 2;
      while (i < slice.length && isXyDigitChar(slice.charCodeAt(i))) {
        i++;
      }
    }
    return i;
  }
  if (i + 1 < slice.length && slice.charAt(i) === '.' && isXyDigitChar(slice.charCodeAt(i + 1))) {
    i += 2;
    while (i < slice.length && isXyDigitChar(slice.charCodeAt(i))) {
      i++;
    }
    return i;
  }
  return -1;
};

const matchXyAccAt = (
  slice: string,
  pos: number
):
  | { kind: 'accTitle' | 'accDescr'; mode: 'colon' | 'brace' | 'bare'; delimIdx: number }
  | undefined => {
  let kind: 'accTitle' | 'accDescr' | undefined;
  if (matchXyWordAt(slice, pos, 'acctitle')) {
    kind = 'accTitle';
  } else if (matchXyWordAt(slice, pos, 'accdescr')) {
    kind = 'accDescr';
  } else {
    return undefined;
  }
  let scan = pos + 8;
  while (scan < slice.length && isPieHorizontalWs(slice.charAt(scan))) {
    scan++;
  }
  if (scan >= slice.length) {
    return { kind, mode: 'bare', delimIdx: scan };
  }
  const ch = slice.charAt(scan);
  if (ch === ':') {
    return { kind, mode: 'colon', delimIdx: scan };
  }
  if (kind === 'accDescr' && ch === '{') {
    return { kind, mode: 'brace', delimIdx: scan };
  }
  return undefined;
};

const isXyReservedKwAt = (slice: string, pos: number): boolean =>
  matchXyWordAt(slice, pos, 'xychart-beta') ||
  matchXyWordAt(slice, pos, 'xychart') ||
  matchXyWordAt(slice, pos, 'x-axis') ||
  matchXyWordAt(slice, pos, 'y-axis') ||
  // `xychart.jison:34` compiles `(?:"vertical"|"horizontal")` WITHOUT `\b`
  matchAsciiCaseInsensitiveAt(slice, pos, 'vertical') ||
  matchAsciiCaseInsensitiveAt(slice, pos, 'horizontal') ||
  matchXyWordAt(slice, pos, 'title') ||
  matchXyWordAt(slice, pos, 'line') ||
  matchXyWordAt(slice, pos, 'bar');

/**
 * In `xychart.jison:54-56`, `""` enters and exits `<string>` without emitting a `STR` token,
 * acting as a zero-token no-op between tokens.
 */
const skipXySpacesAndEmptyQuotes = (slice: string, startPos: number): number => {
  let pos = startPos;
  while (pos < slice.length) {
    if (isPieHorizontalWs(slice.charAt(pos))) {
      pos++;
      continue;
    }
    if (slice.charAt(pos) === '"' && slice.charAt(pos + 1) === '"') {
      pos += 2;
      continue;
    }
    break;
  }
  return pos;
};

const scanXyChartCore = (
  rawLines: readonly string[],
  headerIdx: number,
  overrideLineIdx?: number,
  overrideLineText?: string
): XyChartDiagramStructure => {
  const lineContexts: XyChartLineContext[] = Array.from({ length: rawLines.length }, () => ({
    inDirective: false,
    inAccDescr: false,
    inQuote: false,
    isComment: false,
  }));
  const validStatementLines = new Set<number>();

  let valid = true;
  let seenHeader = false;
  let seenBodyStatement = false;
  let orientation: 'vertical' | 'horizontal' | undefined;
  let plotCount = 0;
  let unclosedQuoteLine: number | undefined;
  let unclosedAccDescrLine: number | undefined;
  let firstError: { line: number; col: number } | undefined;

  let inDirective = false;
  let inAccDescr = false;
  let accDescrOpenLine = 0;
  let inQuote = false;
  let quoteOpenLine = 0;
  const quoteState: { afterMode: 'none' | 'x-axis' | 'y-axis' | 'plot' | 'band' | 'plot-data' } = {
    afterMode: 'none',
  };
  let pendingAccColon: { kind: 'accTitle' | 'accDescr'; line: number } | undefined;
  let pendingAccValueOrigin: { line: number; colonLine?: number } | undefined;

  const safeStart = Math.max(0, Math.min(headerIdx, rawLines.length));

  // Consumes `text` (`"..."` | `alphaNum`) starting at `pos` on a single line.
  // Empty `""` emits zero tokens in compiled `xychart.jison`, and all non-empty `"` enter `<string>`.
  const consumeXyText = (
    slice: string,
    startPos: number,
    inAxisData: boolean
  ): { nextPos: number; openedMultilineQuote: boolean } | undefined => {
    const pos = skipXySpacesAndEmptyQuotes(slice, startPos);
    if (pos >= slice.length || isXyCommentAt(slice, pos)) {
      return undefined;
    }

    // Double-quoted string `"..."` (all `"` enter `<string>` in compiled `xychart.jison`, may span lines)
    if (slice.charAt(pos) === '"') {
      const closeIdx = slice.indexOf('"', pos + 1);
      if (closeIdx === -1) {
        return { nextPos: slice.length, openedMultilineQuote: true };
      }
      return { nextPos: closeIdx + 1, openedMultilineQuote: false };
    }

    // Unquoted `alphaNum` (`alphaNumToken+`, skipping horizontal spaces, stopping at keywords / `NUMBER_WITH_DECIMAL` in axis_data)
    let cur = pos;
    let consumedAny = false;
    while (cur < slice.length) {
      let scan = cur;
      while (scan < slice.length && isPieHorizontalWs(slice.charAt(scan))) {
        scan++;
      }
      if (scan >= slice.length || isXyCommentAt(slice, scan)) {
        break;
      }
      const accHit = matchXyAccAt(slice, scan);
      if (isXyReservedKwAt(slice, scan) || (accHit && accHit.mode !== 'bare')) {
        break;
      }
      if (inAxisData && matchXyNumberEnd(slice, scan) !== -1) {
        break;
      }
      const code = slice.charCodeAt(scan);
      if (isXyAlphaChar(code)) {
        let end = scan + 1;
        while (end < slice.length && isXyAlphaChar(slice.charCodeAt(end))) {
          end++;
        }
        cur = end;
        consumedAny = true;
        continue;
      }
      if (isXyDigitChar(code)) {
        let end = scan + 1;
        while (end < slice.length && isXyDigitChar(slice.charCodeAt(end))) {
          end++;
        }
        cur = end;
        consumedAny = true;
        continue;
      }
      if (isXyAlphaNumSymbol(slice.charAt(scan))) {
        cur = scan + 1;
        consumedAny = true;
        continue;
      }
      break;
    }

    if (!consumedAny) {
      return undefined;
    }
    return { nextPos: cur, openedMultilineQuote: false };
  };

  const consumeXyRange = (slice: string, startPos: number): number | undefined => {
    let pos = skipXySpacesAndEmptyQuotes(slice, startPos);
    const n1End = matchXyNumberEnd(slice, pos);
    if (n1End === -1) {
      return undefined;
    }
    pos = skipXySpacesAndEmptyQuotes(slice, n1End);
    if (!slice.startsWith('-->', pos)) {
      return undefined;
    }
    pos = skipXySpacesAndEmptyQuotes(slice, pos + 3);
    const n2End = matchXyNumberEnd(slice, pos);
    if (n2End === -1) {
      return undefined;
    }
    return n2End;
  };

  const consumeXyBandData = (
    slice: string,
    startPos: number,
    resumeAfterItem = false
  ): { nextPos: number; openedMultilineQuote: boolean } | undefined => {
    let pos = skipXySpacesAndEmptyQuotes(slice, startPos);
    let itemCount = 0;
    if (!resumeAfterItem) {
      if (slice.charAt(pos) !== '[') {
        return undefined;
      }
      pos++;
    } else {
      itemCount = 1;
      if (slice.charAt(pos) === ',') {
        pos++;
      } else if (slice.charAt(pos) === ']') {
        return { nextPos: pos + 1, openedMultilineQuote: false };
      } else {
        return undefined;
      }
    }
    while (pos < slice.length) {
      pos = skipXySpacesAndEmptyQuotes(slice, pos);
      const item = consumeXyText(slice, pos, false);
      if (!item) {
        return undefined;
      }
      itemCount++;
      if (item.openedMultilineQuote) {
        return { nextPos: slice.length, openedMultilineQuote: true };
      }
      pos = skipXySpacesAndEmptyQuotes(slice, item.nextPos);
      if (slice.charAt(pos) === ',') {
        pos++;
        continue;
      }
      if (slice.charAt(pos) === ']') {
        return itemCount > 0 ? { nextPos: pos + 1, openedMultilineQuote: false } : undefined;
      }
      return undefined;
    }
    return undefined;
  };

  const consumeXyPlotData = (
    slice: string,
    startPos: number,
    resumeAfterLabel = false
  ): { nextPos: number; openedMultilineQuote: boolean } | undefined => {
    let pos = skipXySpacesAndEmptyQuotes(slice, startPos);
    let itemCount = 0;
    if (!resumeAfterLabel) {
      if (slice.charAt(pos) !== '[') {
        return undefined;
      }
      pos++;
    } else {
      itemCount = 1;
      if (slice.charAt(pos) === ',') {
        pos++;
      } else if (slice.charAt(pos) === ']') {
        return { nextPos: pos + 1, openedMultilineQuote: false };
      } else {
        return undefined;
      }
    }
    while (pos < slice.length) {
      pos = skipXySpacesAndEmptyQuotes(slice, pos);
      const numEnd = matchXyNumberEnd(slice, pos);
      if (numEnd === -1) {
        return undefined;
      }
      itemCount++;
      pos = skipXySpacesAndEmptyQuotes(slice, numEnd);
      // Optional quoted label after data point (`10 "ten"` — may span lines via `<string>`)
      if (slice.charAt(pos) === '"') {
        const closeStr = slice.indexOf('"', pos + 1);
        if (closeStr === -1) {
          return { nextPos: slice.length, openedMultilineQuote: true };
        }
        pos = skipXySpacesAndEmptyQuotes(slice, closeStr + 1);
      }
      if (slice.charAt(pos) === ',') {
        pos++;
        continue;
      }
      if (slice.charAt(pos) === ']') {
        return itemCount > 0 ? { nextPos: pos + 1, openedMultilineQuote: false } : undefined;
      }
      return undefined;
    }
    return undefined;
  };

  const parseXyChartSlice = (
    slice: string,
    lineNumber: number,
    baseColOffset: number,
    lineIndex: number
  ): boolean => {
    let pos = 0;
    while (
      pos < slice.length &&
      (isPieHorizontalWs(slice.charAt(pos)) || slice.charAt(pos) === ';')
    ) {
      pos++;
    }
    if (pos >= slice.length) {
      return true;
    }
    if (isXyCommentAt(slice, pos)) {
      lineContexts[lineIndex].isComment = true;
      return true;
    }

    let lineOk = true;
    while (pos < slice.length) {
      while (
        pos < slice.length &&
        (isPieHorizontalWs(slice.charAt(pos)) || slice.charAt(pos) === ';')
      ) {
        pos++;
      }
      if (pos >= slice.length || isXyCommentAt(slice, pos)) {
        break;
      }

      // Header `xychart-beta` / `xychart` (allowed at top before any body statement)
      const headerLen = matchXyWordAt(slice, pos, 'xychart-beta')
        ? 12
        : matchXyWordAt(slice, pos, 'xychart')
          ? 7
          : 0;
      if (headerLen > 0) {
        if (seenBodyStatement) {
          firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
          lineOk = false;
          break;
        }
        seenHeader = true;
        pos += headerLen;
        pos = skipXySpacesAndEmptyQuotes(slice, pos);
        if (matchAsciiCaseInsensitiveAt(slice, pos, 'horizontal')) {
          orientation = 'horizontal';
          pos += 10;
        } else if (matchAsciiCaseInsensitiveAt(slice, pos, 'vertical')) {
          orientation = 'vertical';
          pos += 8;
        }
        continue;
      }

      if (!seenHeader) {
        firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
        lineOk = false;
        break;
      }

      // `accTitle` / `accDescr` (`:`, `{`, or bare cross-line)
      const accHit = matchXyAccAt(slice, pos);
      if (accHit) {
        seenBodyStatement = true;
        if (accHit.mode === 'colon') {
          let afterPos = accHit.delimIdx + 1;
          while (afterPos < slice.length && isPieHorizontalWs(slice.charAt(afterPos))) {
            afterPos++;
          }
          if (afterPos >= slice.length) {
            pendingAccValueOrigin = { line: lineNumber };
            return true;
          }
          break;
        }
        if (accHit.mode === 'brace') {
          const closeBrace = slice.indexOf('}', accHit.delimIdx + 1);
          if (closeBrace !== -1) {
            pos = closeBrace + 1;
            continue;
          }
          inAccDescr = true;
          accDescrOpenLine = lineNumber;
          return true;
        }
        pendingAccColon = { kind: accHit.kind, line: lineNumber };
        return true;
      }

      // `title <text>`
      if (matchXyWordAt(slice, pos, 'title')) {
        seenBodyStatement = true;
        const textRes = consumeXyText(slice, pos + 5, false);
        if (!textRes) {
          firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
          lineOk = false;
          break;
        }
        if (textRes.openedMultilineQuote) {
          inQuote = true;
          quoteOpenLine = lineNumber;
          quoteState.afterMode = 'none';
          return true;
        }
        pos = textRes.nextPos;
        continue;
      }

      // `x-axis [text] ([band] | num --> num)` (at least one required)
      if (matchXyWordAt(slice, pos, 'x-axis')) {
        seenBodyStatement = true;
        let cur = pos + 6;
        let consumedAxisPart = false;
        const textRes = consumeXyText(slice, cur, true);
        if (textRes) {
          if (textRes.openedMultilineQuote) {
            inQuote = true;
            quoteOpenLine = lineNumber;
            quoteState.afterMode = 'x-axis';
            return true;
          }
          cur = textRes.nextPos;
          consumedAxisPart = true;
        }
        const bandRes = consumeXyBandData(slice, cur);
        if (bandRes) {
          if (bandRes.openedMultilineQuote) {
            inQuote = true;
            quoteOpenLine = lineNumber;
            quoteState.afterMode = 'band';
            return true;
          }
          cur = bandRes.nextPos;
          consumedAxisPart = true;
        } else {
          const rangeEnd = consumeXyRange(slice, cur);
          if (rangeEnd !== undefined) {
            cur = rangeEnd;
            consumedAxisPart = true;
          }
        }
        if (!consumedAxisPart) {
          firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
          lineOk = false;
          break;
        }
        pos = cur;
        continue;
      }

      // `y-axis [text] [num --> num]` (at least one required; no `[band]`)
      if (matchXyWordAt(slice, pos, 'y-axis')) {
        seenBodyStatement = true;
        let cur = pos + 6;
        let consumedAxisPart = false;
        const textRes = consumeXyText(slice, cur, true);
        if (textRes) {
          if (textRes.openedMultilineQuote) {
            inQuote = true;
            quoteOpenLine = lineNumber;
            quoteState.afterMode = 'y-axis';
            return true;
          }
          cur = textRes.nextPos;
          consumedAxisPart = true;
        }
        const rangeEnd = consumeXyRange(slice, cur);
        if (rangeEnd !== undefined) {
          cur = rangeEnd;
          consumedAxisPart = true;
        }
        if (!consumedAxisPart) {
          firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
          lineOk = false;
          break;
        }
        pos = cur;
        continue;
      }

      // `bar [text] [numbers...]` | `line [text] [numbers...]`
      const plotKwLen = matchXyWordAt(slice, pos, 'bar')
        ? 3
        : matchXyWordAt(slice, pos, 'line')
          ? 4
          : 0;
      if (plotKwLen > 0) {
        seenBodyStatement = true;
        let cur = pos + plotKwLen;
        const textRes = consumeXyText(slice, cur, false);
        if (textRes) {
          if (textRes.openedMultilineQuote) {
            inQuote = true;
            quoteOpenLine = lineNumber;
            quoteState.afterMode = 'plot';
            return true;
          }
          cur = textRes.nextPos;
        }
        const plotRes = consumeXyPlotData(slice, cur);
        if (!plotRes) {
          firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
          lineOk = false;
          break;
        }
        if (plotRes.openedMultilineQuote) {
          inQuote = true;
          quoteOpenLine = lineNumber;
          quoteState.afterMode = 'plot-data';
          return true;
        }
        plotCount++;
        pos = plotRes.nextPos;
        continue;
      }

      firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
      lineOk = false;
      break;
    }

    if (lineOk && !inAccDescr && !inQuote) {
      validStatementLines.add(lineNumber);
    }
    return lineOk;
  };

  for (let i = safeStart; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    const rawLineInput =
      overrideLineIdx === i && overrideLineText !== undefined ? overrideLineText : rawLines[i];
    let rEnd = rawLineInput.length;
    while (rEnd > 0 && rawLineInput.charCodeAt(rEnd - 1) === 0x0d) {
      rEnd--;
    }
    const rawLine = rEnd === rawLineInput.length ? rawLineInput : rawLineInput.slice(0, rEnd);
    let processed = rawLine;
    let colOffset = 0;

    if (inDirective) {
      lineContexts[i].inDirective = true;
      const closeDir = rawLine.indexOf('}%%');
      if (closeDir !== -1) {
        inDirective = false;
        const afterClose = rawLine.slice(closeDir + 3);
        processed = afterClose.includes('%%{')
          ? stripInlineDirectivesLinear(afterClose)
          : afterClose;
        colOffset = closeDir + 3;
      } else {
        continue;
      }
    } else if (!inAccDescr && !inQuote && rawLine.includes('%%{')) {
      const openDir = rawLine.indexOf('%%{');
      const closeDir = rawLine.indexOf('}%%', openDir + 3);
      if (closeDir === -1) {
        inDirective = true;
        lineContexts[i].inDirective = true;
        processed = rawLine.slice(0, openDir);
      } else {
        processed = stripInlineDirectivesLinear(rawLine);
        if (processed.trim().length === 0) {
          lineContexts[i].inDirective = true;
          continue;
        }
        colOffset = computeLeadingDirectiveColOffset(rawLine, processed);
      }
    }

    if (!inQuote && processed.includes('<') && processed.includes('="')) {
      processed = normalizeHtmlTagQuotes(processed);
    }

    const trimmedStart = processed.trimStart();

    if (inQuote) {
      lineContexts[i].inQuote = true;
      const closeQuote = processed.indexOf('"');
      if (closeQuote !== -1) {
        inQuote = false;
        const quoteMode = quoteState.afterMode;
        quoteState.afterMode = 'none';
        let tailPos = closeQuote + 1;
        let continuationOk = true;
        let reopenedQuote = false;
        if (quoteMode === 'plot' || quoteMode === 'plot-data') {
          const plotRes = consumeXyPlotData(processed, tailPos, quoteMode === 'plot-data');
          if (!plotRes) {
            firstError ??= { line: lineNumber, col: colOffset + tailPos + 1 };
            continuationOk = false;
            valid = false;
          } else if (plotRes.openedMultilineQuote) {
            inQuote = true;
            quoteState.afterMode = 'plot-data';
            reopenedQuote = true;
          } else {
            plotCount++;
            tailPos = plotRes.nextPos;
          }
        } else if (quoteMode === 'band') {
          const bandRes = consumeXyBandData(processed, tailPos, true);
          if (!bandRes) {
            firstError ??= { line: lineNumber, col: colOffset + tailPos + 1 };
            continuationOk = false;
            valid = false;
          } else if (bandRes.openedMultilineQuote) {
            inQuote = true;
            quoteState.afterMode = 'band';
            reopenedQuote = true;
          } else {
            tailPos = bandRes.nextPos;
          }
        } else if (quoteMode === 'x-axis') {
          const bandRes = consumeXyBandData(processed, tailPos);
          if (bandRes) {
            if (bandRes.openedMultilineQuote) {
              inQuote = true;
              quoteState.afterMode = 'band';
              reopenedQuote = true;
            } else {
              tailPos = bandRes.nextPos;
            }
          } else {
            const rangeEnd = consumeXyRange(processed, tailPos);
            if (rangeEnd !== undefined) {
              tailPos = rangeEnd;
            }
          }
        } else if (quoteMode === 'y-axis') {
          const rangeEnd = consumeXyRange(processed, tailPos);
          if (rangeEnd !== undefined) {
            tailPos = rangeEnd;
          }
        }
        if (continuationOk && !reopenedQuote) {
          validStatementLines.add(quoteOpenLine);
          const tail = processed.slice(tailPos);
          if (tail.trim().length === 0) {
            validStatementLines.add(lineNumber);
          } else if (!parseXyChartSlice(tail, lineNumber, colOffset + tailPos, i)) {
            valid = false;
          }
        }
      }
      continue;
    }

    if (inAccDescr) {
      lineContexts[i].inAccDescr = true;
      const closeBrace = processed.indexOf('}');
      if (closeBrace !== -1) {
        inAccDescr = false;
        validStatementLines.add(accDescrOpenLine);
        const tail = processed.slice(closeBrace + 1);
        if (tail.trim().length === 0) {
          validStatementLines.add(lineNumber);
        } else if (!parseXyChartSlice(tail, lineNumber, colOffset + closeBrace + 1, i)) {
          valid = false;
        }
      }
      continue;
    }

    // `cleanupComments` strips full-line `%%...` comments (len > 2) before Jison sees `\n`
    if (
      trimmedStart.startsWith('%%') &&
      !trimmedStart.startsWith('%%{') &&
      trimmedStart.length > 2
    ) {
      lineContexts[i].isComment = true;
      continue;
    }

    if (pendingAccValueOrigin) {
      if (trimmedStart.length === 0) {
        continue;
      }
      validStatementLines.add(pendingAccValueOrigin.line);
      if (pendingAccValueOrigin.colonLine !== undefined) {
        validStatementLines.add(pendingAccValueOrigin.colonLine);
      }
      validStatementLines.add(lineNumber);
      pendingAccValueOrigin = undefined;
      continue;
    }

    if (pendingAccColon) {
      if (trimmedStart.length === 0) {
        continue;
      }
      const pending = pendingAccColon;
      pendingAccColon = undefined;
      if (trimmedStart.startsWith(':')) {
        if (trimmedStart.slice(1).trim().length === 0) {
          pendingAccValueOrigin = { line: pending.line, colonLine: lineNumber };
          continue;
        }
        validStatementLines.add(pending.line);
        validStatementLines.add(lineNumber);
        continue;
      }
      if (pending.kind === 'accDescr' && trimmedStart.startsWith('{')) {
        lineContexts[i].inAccDescr = true;
        accDescrOpenLine = pending.line;
        const openIdx = processed.indexOf('{');
        const afterOpen = processed.slice(openIdx + 1);
        const closeBrace = afterOpen.indexOf('}');
        if (closeBrace !== -1) {
          validStatementLines.add(pending.line);
          const tail = afterOpen.slice(closeBrace + 1);
          if (tail.trim().length === 0) {
            validStatementLines.add(lineNumber);
          } else if (
            !parseXyChartSlice(tail, lineNumber, colOffset + openIdx + 1 + closeBrace + 1, i)
          ) {
            valid = false;
          }
        } else {
          inAccDescr = true;
        }
        continue;
      }
      firstError ??= { line: pending.line, col: 1 };
      valid = false;
    }

    if (trimmedStart.startsWith('%%') && !trimmedStart.startsWith('%%{')) {
      lineContexts[i].isComment = true;
      continue;
    }

    if (trimmedStart.length === 0) {
      continue;
    }

    if (!parseXyChartSlice(processed, lineNumber, colOffset, i)) {
      valid = false;
    }
  }

  if (!seenHeader) {
    valid = false;
  }
  if (pendingAccColon) {
    firstError ??= { line: pendingAccColon.line, col: 1 };
    valid = false;
  }
  if (inQuote) {
    unclosedQuoteLine = quoteOpenLine;
    valid = false;
  }
  if (inAccDescr) {
    // Live `xychart.jison` accepts unclosed `accDescr {` as `acc_descr_multiline_value` at EOF;
    // record `unclosedAccDescrLine` for diagnostics while preserving exact parser parity.
    unclosedAccDescrLine = accDescrOpenLine;
  }

  return {
    headerIdx,
    lineContexts,
    orientation,
    plotCount,
    unclosedQuoteLine,
    unclosedAccDescrLine,
    firstError,
    validStatementLines,
    valid,
  };
};

/**
 * Single-pass O(N) XY Chart structure scanner mirroring `xychart.jison`,
 * `normalizeHtmlTagQuotes`, and `cleanupComments`.
 */
export function scanXyChartStructure(
  rawLines: readonly string[],
  headerIdx: number
): XyChartDiagramStructure {
  return scanXyChartCore(rawLines, headerIdx);
}

/**
 * O(N) round-trip gate for single-line XY Chart `Try:` suggestions. Replaces
 * `rawLines[lineNumber - 1]` with `candidateLine` and returns `true` iff the entire
 * XY Chart diagram lexes and parses cleanly.
 */
export function simulatePatchedXyChart(
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidateLine: string
): boolean {
  if (lineNumber < 1 || lineNumber > rawLines.length) {
    return false;
  }
  return scanXyChartCore(rawLines, headerIdx, lineNumber - 1, candidateLine).valid;
}

const formatXyChartSuggestion = (
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidate: string | undefined,
  requirePlot = false
): string | undefined => {
  if (!candidate || candidate.length > MAX_SUGGESTION_LENGTH) {
    return undefined;
  }
  const sim = scanXyChartCore(rawLines, headerIdx, lineNumber - 1, candidate);
  if (!sim.valid || (requirePlot && sim.plotCount === 0)) {
    return undefined;
  }
  return candidate.trim();
};

const stripXyTrailingComment = (
  body: string
): { effective: string; commentTail: string; commentIdx: number } => {
  let inAsciiQuote = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body.charAt(i);
    if (ch === '"') {
      inAsciiQuote = !inAsciiQuote;
      continue;
    }
    if (!inAsciiQuote && body.startsWith('%%', i) && !body.startsWith('%%{', i)) {
      const effective = body.slice(0, i).trimEnd();
      return { effective, commentTail: ` ${body.slice(i).trim()}`, commentIdx: i };
    }
  }
  return { effective: body.trimEnd(), commentTail: '', commentIdx: -1 };
};

const scanXyChartLineForFullwidth = (
  rawLines: readonly string[],
  line: string,
  lineNumber: number,
  headerIdx: number,
  structure: XyChartDiagramStructure,
  requirePlot = false
): DiagnosticMistakeMatch | undefined => {
  if (lineNumber < headerIdx + 1) {
    return undefined;
  }

  // Case A: Unclosed `accDescr {` — detect full-width `｝` closer (standalone, single-line, or EOL)
  if (
    structure.unclosedAccDescrLine !== undefined &&
    lineNumber >= structure.unclosedAccDescrLine
  ) {
    const trimmedEnd = line.trimEnd();
    let badCloseIdx = -1;
    const firstFullClose = line.indexOf('｝');
    if (firstFullClose !== -1 && line.slice(0, firstFullClose).trim().length === 0) {
      badCloseIdx = firstFullClose;
    } else if (
      trimmedEnd.endsWith('｝') &&
      countCharOccurrences(trimmedEnd, '｝') > countCharOccurrences(trimmedEnd, '｛')
    ) {
      badCloseIdx = trimmedEnd.length - 1;
    }
    if (badCloseIdx !== -1) {
      const candidate = `${line.slice(0, badCloseIdx)}}${line.slice(badCloseIdx + 1)}`;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: badCloseIdx + 1,
        hint: "Full-width '｝' cannot close an 'accDescr {' block. Use ASCII '}' instead.",
        suggestion: formatXyChartSuggestion(
          rawLines,
          headerIdx,
          lineNumber,
          candidate,
          requirePlot
        ),
      };
    }
    return undefined;
  }

  // Protect every valid line (including CJK titles/categories/labels inside ASCII `"..."`)
  if (structure.validStatementLines.has(lineNumber)) {
    return undefined;
  }
  const ctx = structure.lineContexts[lineNumber - 1];
  if (ctx?.inDirective || ctx?.isComment || ctx?.inAccDescr || ctx?.inQuote) {
    return undefined;
  }

  const { prefix, rest } = splitLeadingInlineDirectives(line);
  const trimmed = rest.trimEnd();
  if (trimmed.length === 0) {
    return undefined;
  }

  // Case B: Failing `xychart` / `xychart-beta` header line with full-width punctuation
  if (lineNumber === headerIdx + 1) {
    const headerFullMark =
      /^(xychart(?:-beta)?)(?:([\t ]+(?:vertical|horizontal)))?([\t ]*)([，：；])(.*)$/i.exec(
        trimmed
      );
    if (headerFullMark) {
      const orientPart = headerFullMark[2] ? ` ${headerFullMark[2].trim().toLowerCase()}` : '';
      const badChar = headerFullMark[4];
      const badCol =
        prefix.length +
        headerFullMark[1].length +
        (headerFullMark[2]?.length ?? 0) +
        headerFullMark[3].length +
        1;
      const tail = headerFullMark[5].trim();
      const tailIsComment = tail.startsWith('%%') && !tail.startsWith('%%{');
      const candidate =
        tail.length === 0 || tailIsComment
          ? `${prefix}${headerFullMark[1].toLowerCase()}${orientPart}${tail.length > 0 ? ` ${tail}` : ''}`
          : undefined;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: badCol,
        hint: `Full-width '${badChar}' is not allowed on the '${headerFullMark[1]}' header line. Remove '${badChar}'.`,
        suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
  }

  // Case C: `accTitle：` / `accDescr：` / `accDescr｛`
  const accColon = /^(acctitle|accdescr)([\t ]*)(：)(.*)$/i.exec(trimmed);
  if (accColon) {
    const col = prefix.length + accColon[1].length + accColon[2].length + 1;
    const candidate = `${prefix}${accColon[1]}${accColon[2]}:${accColon[4]}`;
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: col,
      hint: `Full-width '：' is not allowed after '${accColon[1]}'. Use ASCII ':' instead.`,
      suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }
  const accOpen = /^(accdescr)([\t ]*)(｛)(.*)$/i.exec(trimmed);
  if (accOpen) {
    const col = prefix.length + accOpen[1].length + accOpen[2].length + 1;
    let tail = accOpen[4];
    const trimmedTail = tail.trimEnd();
    if (
      trimmedTail.endsWith('｝') &&
      countCharOccurrences(trimmedTail, '｝') > countCharOccurrences(trimmedTail, '｛')
    ) {
      tail = `${trimmedTail.slice(0, -1)}}`;
    }
    const candidate = `${prefix}${accOpen[1]}${accOpen[2]}{${tail}`;
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: col,
      hint: "Full-width '｛' cannot open an 'accDescr' block. Use ASCII '{' instead.",
      suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  // Case D: Unified strictly-O(L) outside-ASCII-quotes scan for structural full-width tokens:
  // `“`/`”` -> `"`, `【`/`［` -> `[`, `】`/`］` -> `]`, `，` -> `,`, `；` -> `;`, `——>`/`—>` -> `-->`,
  // and keyword-adjacent `：` (`bar：[1, 2]`, `title："Sales"`).
  // Never flags `（`/`）` so unquoted `title 销售趋势（2026年）` routes cleanly to `XYCHART_UNQUOTED_TEXT`.
  const issues: { column: number; token: string; ascii: string }[] = [];
  let totalIssues = 0;
  const replacements: { idx: number; len: number; replacement: string }[] = [];
  const recordHit = (idx: number, token: string, ascii: string, replacement = ascii): void => {
    totalIssues++;
    if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
      issues.push({ column: prefix.length + idx + 1, token, ascii });
    }
    replacements.push({ idx, len: token.length, replacement });
  };

  let inAsciiQuote = false;
  let inFullwidthQuote = false;
  let inBracket = false;
  let scanStart = 0;
  const lastAsciiQuote = trimmed.lastIndexOf('"');

  // Check leading keyword followed immediately by full-width `：` (`title：`, `x-axis：`, `y-axis：`, `bar：`, `line：`)
  const kwFullColon = /^(title|x-axis|y-axis|bar|line)([\t ]*)(：)/i.exec(trimmed);
  if (kwFullColon) {
    const colonIdx = kwFullColon[1].length + kwFullColon[2].length;
    const nextCh = trimmed.charAt(colonIdx + 1);
    const rep =
      kwFullColon[2].length > 0 || nextCh.length === 0 || isPieHorizontalWs(nextCh) ? '' : ' ';
    recordHit(colonIdx, '：', ' ', rep);
    scanStart = colonIdx + 1;
  }

  for (let i = scanStart; i < trimmed.length; i++) {
    const ch = trimmed.charAt(i);
    if (inAsciiQuote) {
      if (ch === '"') {
        inAsciiQuote = false;
      } else if (ch === '”' && i > lastAsciiQuote) {
        // Mixed ASCII opening `"` closed by full-width `”` (no later ASCII `"` on this line)
        recordHit(i, '”', '"');
        inAsciiQuote = false;
      }
      continue;
    }
    if (inFullwidthQuote) {
      if (ch === '”') {
        recordHit(i, '”', '"');
        inFullwidthQuote = false;
      }
      continue;
    }
    if (trimmed.startsWith('%%', i) && !trimmed.startsWith('%%{', i)) {
      break;
    }
    if (ch === '"') {
      inAsciiQuote = true;
      continue;
    }
    if (ch === '“') {
      recordHit(i, '“', '"');
      inFullwidthQuote = true;
      continue;
    }
    if (ch === '”') {
      recordHit(i, '”', '"');
      continue;
    }
    if (ch === '[') {
      inBracket = true;
      continue;
    }
    if (ch === ']') {
      inBracket = false;
      continue;
    }
    if (ch === '【' || ch === '［') {
      inBracket = true;
      recordHit(i, ch, '[');
      continue;
    }
    if (ch === '】' || ch === '］') {
      inBracket = false;
      const gluedComment = trimmed.startsWith('%%', i + 1) && !trimmed.startsWith('%%{', i + 1);
      recordHit(i, ch, ']', gluedComment ? '] ' : ']');
      continue;
    }
    if (ch === '，' && inBracket) {
      const nextCh = trimmed.charAt(i + 1);
      const rep = nextCh.length > 0 && !isPieHorizontalWs(nextCh) ? ', ' : ',';
      recordHit(i, '，', ',', rep);
      continue;
    }
    if (ch === '；' && !inBracket) {
      // Only flag `；` at statement-separator positions (never inside unquoted CJK title/axis prose)
      let prevIdx = i - 1;
      while (prevIdx >= scanStart && isPieHorizontalWs(trimmed.charAt(prevIdx))) {
        prevIdx--;
      }
      const prevCh = prevIdx >= scanStart ? trimmed.charAt(prevIdx) : '';
      const prevCode = prevCh.length > 0 ? prevCh.charCodeAt(0) : 0;
      if (
        prevCh === ']' ||
        prevCh === '】' ||
        prevCh === '］' ||
        prevCh === '"' ||
        prevCh === '”' ||
        isXyDigitChar(prevCode)
      ) {
        recordHit(i, '；', ';');
      }
      continue;
    }
    if (ch === '—') {
      if (trimmed.startsWith('——>', i)) {
        recordHit(i, '——>', '-->');
        i += 2;
        continue;
      }
      if (trimmed.startsWith('—>', i)) {
        recordHit(i, '—>', '-->');
        i += 1;
        continue;
      }
    }
  }

  if (issues.length === 0) {
    return undefined;
  }

  let candidate: string | undefined;
  if (line.length <= MAX_SUGGESTION_LENGTH) {
    let rebuilt = '';
    let copiedFrom = 0;
    for (const r of replacements) {
      rebuilt += trimmed.slice(copiedFrom, r.idx) + r.replacement;
      copiedFrom = r.idx + r.len;
    }
    rebuilt += trimmed.slice(copiedFrom);
    candidate = `${prefix}${rebuilt}`;
  }

  const issueLines = issues.map(
    (issue) =>
      `  line ${lineNumber}, col ${issue.column}: full-width '${issue.token}' -> use '${issue.ascii}'`
  );
  if (totalIssues > issues.length) {
    issueLines.push(`  ... and ${totalIssues - issues.length} more on line ${lineNumber}`);
  }

  return {
    code: 'FULLWIDTH_PUNCTUATION',
    line: lineNumber,
    column: issues[0].column,
    hint: `Full-width punctuation detected outside quotes:\n${issueLines.join('\n')}`,
    suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNumber, candidate),
  };
};

const detectXyChartDomainErrors = (
  message: string,
  rawLines: readonly string[],
  headerIdx: number,
  structure: XyChartDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  if (!/no plot to render/i.test(message)) {
    return undefined;
  }

  if (structure.unclosedAccDescrLine !== undefined) {
    for (let idx = structure.unclosedAccDescrLine - 1; idx < rawLines.length; idx++) {
      const hit = scanXyChartLineForFullwidth(
        rawLines,
        rawLines[idx],
        idx + 1,
        headerIdx,
        structure,
        true
      );
      if (hit) {
        return hit;
      }
    }
    const openRaw = rawLines[structure.unclosedAccDescrLine - 1] ?? '';
    const openCol = Math.max(1, openRaw.indexOf('{') + 1);
    return {
      code: 'XYCHART_HEADER_SYNTAX',
      line: structure.unclosedAccDescrLine,
      column: openCol,
      hint: `Unclosed 'accDescr {' block opened on line ${structure.unclosedAccDescrLine} swallowed the rest of the chart (no 'bar' or 'line' plot was parsed). Add a closing '}' on its own line.`,
    };
  }

  return {
    code: 'XYCHART_NO_PLOT',
    line: headerIdx + 1,
    column: 1,
    hint: "XY Chart requires at least one 'bar [...]' or 'line [...]' plot series (for example, 'bar [10, 20, 30]').",
  };
};

const findXyOuterBracketSpan = (
  effective: string,
  startPos: number
): { openIdx: number; closeIdx: number } => {
  let inQuote = false;
  let openIdx = -1;
  for (let i = startPos; i < effective.length; i++) {
    const ch = effective.charAt(i);
    if (ch === '"') {
      inQuote = !inQuote;
      continue;
    }
    if (inQuote) {
      continue;
    }
    if (openIdx === -1 && ch === '[') {
      openIdx = i;
    } else if (openIdx !== -1 && ch === ']') {
      return { openIdx, closeIdx: i };
    }
  }
  return { openIdx, closeIdx: -1 };
};

const findXyBadRangeArrow = (
  effective: string,
  startPos: number
):
  | { arrowStart: number; arrowEnd: number; badToken: string; n1Start: number; n2End: number }
  | undefined => {
  let inQuote = false;
  let atBoundary = true;
  for (let i = startPos; i < effective.length; i++) {
    const ch = effective.charAt(i);
    if (ch === '"') {
      inQuote = !inQuote;
      atBoundary = !inQuote;
      continue;
    }
    if (inQuote) {
      continue;
    }
    if (ch === '[') {
      return undefined;
    }
    if (isPieHorizontalWs(ch)) {
      atBoundary = true;
      continue;
    }
    if (!atBoundary) {
      continue;
    }
    const n1End = matchXyNumberEnd(effective, i);
    if (n1End === -1) {
      atBoundary = false;
      continue;
    }
    let arrowStart = n1End;
    while (arrowStart < effective.length && isPieHorizontalWs(effective.charAt(arrowStart))) {
      arrowStart++;
    }
    if (arrowStart >= effective.length) {
      return undefined;
    }
    let arrowEnd = -1;
    if (effective.startsWith('-->', arrowStart)) {
      i = arrowStart + 2;
      atBoundary = true;
      continue;
    }
    if (effective.startsWith('---', arrowStart)) {
      let d = arrowStart + 3;
      while (d < effective.length && effective.charAt(d) === '-') {
        d++;
      }
      if (effective.charAt(d) === '>') {
        arrowEnd = d + 1;
      }
    } else if (
      effective.startsWith('->', arrowStart) ||
      effective.startsWith('=>', arrowStart) ||
      effective.startsWith('~>', arrowStart)
    ) {
      arrowEnd = arrowStart + 2;
    } else if (effective.startsWith('...', arrowStart)) {
      arrowEnd = arrowStart + 3;
    } else if (effective.startsWith('..', arrowStart)) {
      arrowEnd = arrowStart + 2;
    } else if (
      effective.charAt(arrowStart) === '-' &&
      arrowStart > n1End &&
      isPieHorizontalWs(effective.charAt(arrowStart + 1))
    ) {
      arrowEnd = arrowStart + 1;
    } else if (
      matchXyWordAt(effective, arrowStart, 'to') &&
      arrowStart > n1End &&
      isPieHorizontalWs(effective.charAt(arrowStart + 2))
    ) {
      arrowEnd = arrowStart + 2;
    }

    if (arrowEnd !== -1) {
      let n2Start = arrowEnd;
      while (n2Start < effective.length && isPieHorizontalWs(effective.charAt(n2Start))) {
        n2Start++;
      }
      const n2End = matchXyNumberEnd(effective, n2Start);
      if (n2End !== -1) {
        return {
          arrowStart,
          arrowEnd,
          badToken: effective.slice(arrowStart, arrowEnd),
          n1Start: i,
          n2End,
        };
      }
    }
    i = n1End - 1;
    atBoundary = false;
  }
  return undefined;
};

const isXyValidUnquotedText = (segment: string, inAxisData: boolean): boolean => {
  let pos = 0;
  let consumedAny = false;
  while (pos < segment.length) {
    while (pos < segment.length && isPieHorizontalWs(segment.charAt(pos))) {
      pos++;
    }
    if (pos >= segment.length) {
      break;
    }
    const accHit = matchXyAccAt(segment, pos);
    if (isXyReservedKwAt(segment, pos) || (accHit && accHit.mode !== 'bare')) {
      return false;
    }
    if (inAxisData && matchXyNumberEnd(segment, pos) !== -1) {
      return false;
    }
    const code = segment.charCodeAt(pos);
    if (isXyAlphaChar(code)) {
      pos++;
      while (pos < segment.length && isXyAlphaChar(segment.charCodeAt(pos))) {
        pos++;
      }
      consumedAny = true;
      continue;
    }
    if (isXyDigitChar(code)) {
      pos++;
      while (pos < segment.length && isXyDigitChar(segment.charCodeAt(pos))) {
        pos++;
      }
      consumedAny = true;
      continue;
    }
    if (isXyAlphaNumSymbol(segment.charAt(pos))) {
      pos++;
      consumedAny = true;
      continue;
    }
    return false;
  }
  return consumedAny;
};

const splitXyCommaItems = (
  inner: string,
  baseOffset: number
): { raw: string; trimmed: string; startIdx: number }[] => {
  const items: { raw: string; trimmed: string; startIdx: number }[] = [];
  let inQuote = false;
  let segStart = 0;
  for (let i = 0; i <= inner.length; i++) {
    const ch = i < inner.length ? inner.charAt(i) : ',';
    if (ch === '"' && i < inner.length) {
      inQuote = !inQuote;
      continue;
    }
    if (!inQuote && ch === ',') {
      const raw = inner.slice(segStart, i);
      const trimmed = raw.trim();
      const leadWs = raw.length - raw.trimStart().length;
      items.push({ raw, trimmed, startIdx: baseOffset + segStart + leadWs });
      segStart = i + 1;
    }
  }
  return items;
};

const detectXyChartSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  headerIdx: number,
  structure: XyChartDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const headerLine = headerIdx + 1;
  const primaryLine = Math.max(headerLine, Math.min(mappedLine, rawLines.length));

  // P0: Unclosed double-quoted string (`title "Sales\n  bar [1, 2]`)
  if (structure.unclosedQuoteLine !== undefined) {
    const qLine = structure.unclosedQuoteLine;
    const rawQLine = rawLines[qLine - 1] ?? '';
    const { prefix, rest } = splitLeadingInlineDirectives(rawQLine);
    let openCol = 1;
    let inQ = false;
    for (let i = 0; i < rest.length; i++) {
      if (rest.charAt(i) === '"') {
        if (!inQ) {
          openCol = prefix.length + i + 1;
        }
        inQ = !inQ;
      }
    }
    const candidate = `${prefix}${rest.trimEnd()}"`;
    return {
      code: 'XYCHART_UNCLOSED_STRING',
      line: qLine,
      column: openCol,
      hint: `Unclosed double-quoted string opened on line ${qLine}. Add a closing '"' on this line.`,
      suggestion: formatXyChartSuggestion(rawLines, headerIdx, qLine, candidate),
    };
  }

  // P1: Header-line syntax mistakes (`xychartChart`, `xychart-beta-extra`, `xychart-beta:`, `xychart-beta TD`, `landscape`)
  if (!structure.validStatementLines.has(headerLine)) {
    const rawHeader = rawLines[headerIdx] ?? '';
    const { prefix, rest } = splitLeadingInlineDirectives(rawHeader);
    const { effective, commentTail } = stripXyTrailingComment(rest);

    const gluedMatch =
      /^(xychart(?:-beta)?(?:chart|diagram|-extra|-v\d+|-chart|-diagram)|xy[_-]chart(?:-beta)?)\b(.*)$/i.exec(
        effective
      );
    if (gluedMatch) {
      const tail = gluedMatch[2].trim();
      const candidate = tail.length === 0 ? `${prefix}xychart-beta${commentTail}` : undefined;
      return {
        code: 'XYCHART_HEADER_SYNTAX',
        line: headerLine,
        column: prefix.length + 1,
        hint: `Invalid XY Chart header '${truncateHintExcerpt(gluedMatch[1])}'. Use 'xychart-beta' (optionally followed by 'vertical' or 'horizontal').`,
        suggestion: formatXyChartSuggestion(rawLines, headerIdx, headerLine, candidate),
      };
    }

    const headerColonMatch =
      /^(xychart(?:-beta)?)(?:([\t ]+(?:vertical|horizontal)))?([\t ]*):(.*)$/i.exec(effective);
    if (headerColonMatch) {
      const baseKw = headerColonMatch[1].toLowerCase();
      const orientBefore = headerColonMatch[2]?.trim().toLowerCase();
      const colonCol =
        prefix.length +
        headerColonMatch[1].length +
        (headerColonMatch[2]?.length ?? 0) +
        headerColonMatch[3].length +
        1;
      const tail = headerColonMatch[4].trim();
      const tailOrient = /^(vertical|horizontal)$/i.exec(tail);
      let candidate: string | undefined;
      if (tail.length === 0) {
        candidate = `${prefix}${baseKw}${orientBefore ? ` ${orientBefore}` : ''}${commentTail}`;
      } else if (!orientBefore && tailOrient) {
        candidate = `${prefix}${baseKw} ${tailOrient[1].toLowerCase()}${commentTail}`;
      }
      return {
        code: 'XYCHART_HEADER_SYNTAX',
        line: headerLine,
        column: colonCol,
        hint: `Do not put ':' after '${baseKw}'. Write '${baseKw}' (optionally followed by 'vertical' or 'horizontal').`,
        suggestion: formatXyChartSuggestion(rawLines, headerIdx, headerLine, candidate),
      };
    }

    const headerBadOrient = /^(xychart(?:-beta)?)([\t ]+)([^\s;]+)(.*)$/i.exec(effective);
    if (
      headerBadOrient &&
      !/^(?:vertical|horizontal|title|x-axis|y-axis|bar|line|acctitle|accdescr)$/i.test(
        headerBadOrient[3]
      )
    ) {
      const baseKw = headerBadOrient[1].toLowerCase();
      const badToken = headerBadOrient[3];
      const badCol = prefix.length + headerBadOrient[1].length + headerBadOrient[2].length + 1;
      const tail = headerBadOrient[4].trim();
      let candidate: string | undefined;
      if (tail.length === 0) {
        if (/^landscape$/i.test(badToken)) {
          candidate = `${prefix}${baseKw} horizontal${commentTail}`;
        } else if (/^portrait$/i.test(badToken)) {
          candidate = `${prefix}${baseKw} vertical${commentTail}`;
        } else if (/^(?:lr|rl|td|tb|bt)$/i.test(badToken)) {
          candidate = `${prefix}${baseKw}${commentTail}`;
        }
      }
      return {
        code: 'XYCHART_HEADER_SYNTAX',
        line: headerLine,
        column: badCol,
        hint: `Unsupported XY Chart orientation '${truncateHintExcerpt(badToken, 24)}'. Use 'vertical' or 'horizontal' (or omit orientation).`,
        suggestion: formatXyChartSuggestion(rawLines, headerIdx, headerLine, candidate),
      };
    }
  }

  const candidateLines: number[] = [primaryLine];
  if (primaryLine - 1 >= headerLine) {
    candidateLines.push(primaryLine - 1);
  }
  if (structure.firstError && !candidateLines.includes(structure.firstError.line)) {
    candidateLines.push(structure.firstError.line);
  }

  for (const lineNum of candidateLines) {
    if (lineNum < headerLine || structure.validStatementLines.has(lineNum)) {
      continue;
    }
    const ctx = structure.lineContexts[lineNum - 1];
    if (ctx?.inDirective || ctx?.isComment || ctx?.inAccDescr || ctx?.inQuote) {
      continue;
    }

    const rawLine = rawLines[lineNum - 1] ?? '';
    const { prefix, rest } = splitLeadingInlineDirectives(rawLine);
    const { effective, commentTail } = stripXyTrailingComment(rest);
    if (effective.length === 0) {
      continue;
    }

    // P2: `#` comment instead of `%%`
    if (effective.startsWith('#')) {
      const candidate = `${prefix}%% ${effective.slice(1).trimStart()}`;
      return {
        code: 'XYCHART_COMMENT_SYNTAX',
        line: lineNum,
        column: prefix.length + 1,
        hint: "XY Chart comments start with '%%', not '#'. Replace '#' with '%%'.",
        suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }

    // P3: Stray `:` after keyword (`title:`, `x-axis:`, `y-axis:`, `bar:`, `line:`)
    const strayColon = /^(title|x-axis|y-axis|bar|line)([\t ]*):(.*)$/i.exec(effective);
    if (strayColon) {
      const kw = strayColon[1].toLowerCase();
      const colonCol = prefix.length + strayColon[1].length + strayColon[2].length + 1;
      const after = strayColon[3].trimStart();
      const candidate = after.length > 0 ? `${prefix}${kw} ${after}${commentTail}` : undefined;
      return {
        code: 'XYCHART_STRAY_COLON',
        line: lineNum,
        column: colonCol,
        hint: `Do not put ':' after '${kw}' in XY Chart diagrams. Separate '${kw}' from its value with a space.`,
        suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }

    // P4: Categorical `[...]` on `y-axis` (`y-axis [Low, High]` or `y-axis "Level" [Low, High]`)
    if (matchXyWordAt(effective, 0, 'y-axis')) {
      const { openIdx } = findXyOuterBracketSpan(effective, 6);
      if (openIdx !== -1) {
        return {
          code: 'XYCHART_Y_AXIS_BAND',
          line: lineNum,
          column: prefix.length + openIdx + 1,
          hint: "'y-axis' only accepts a numeric range (e.g. 'y-axis 0 --> 100'), not a category list '[...]'. Put categories on 'x-axis' (use 'xychart-beta horizontal' to display categories vertically).",
        };
      }
    }

    // P5: Wrong range arrow or incomplete numeric range on `x-axis` / `y-axis`
    const isXAxis = matchXyWordAt(effective, 0, 'x-axis');
    const isYAxis = matchXyWordAt(effective, 0, 'y-axis');
    if (isXAxis || isYAxis) {
      const badArrow = findXyBadRangeArrow(effective, 6);
      if (badArrow) {
        const beforeArrow = effective.slice(0, badArrow.arrowStart).trimEnd();
        const afterArrow = effective.slice(badArrow.arrowEnd).trimStart();
        const candidate = `${prefix}${beforeArrow} --> ${afterArrow}${commentTail}`;
        return {
          code: 'XYCHART_RANGE_ARROW',
          line: lineNum,
          column: prefix.length + badArrow.arrowStart + 1,
          hint: `XY Chart axis ranges must use '-->' (not '${badArrow.badToken}'), for example '0 --> 100'.`,
          suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }

      // Incomplete numeric range (`y-axis 0`, `x-axis 0`, `y-axis 0 -->`, `y-axis "Rev" 0`)
      const { openIdx } = findXyOuterBracketSpan(effective, 6);
      if (openIdx === -1) {
        let afterTitle = 6;
        while (afterTitle < effective.length && isPieHorizontalWs(effective.charAt(afterTitle))) {
          afterTitle++;
        }
        if (effective.charAt(afterTitle) === '"') {
          const closeQ = effective.indexOf('"', afterTitle + 1);
          if (closeQ !== -1) {
            afterTitle = closeQ + 1;
            while (
              afterTitle < effective.length &&
              isPieHorizontalWs(effective.charAt(afterTitle))
            ) {
              afterTitle++;
            }
          }
        }
        const n1End = matchXyNumberEnd(effective, afterTitle);
        if (n1End !== -1) {
          const afterN1 = effective.slice(n1End).trim();
          if (afterN1.length === 0 || afterN1 === '-->') {
            return {
              code: 'XYCHART_RANGE_ARROW',
              line: lineNum,
              column: prefix.length + afterTitle + 1,
              hint: `Axis range '${truncateHintExcerpt(effective.slice(afterTitle), 24)}' is incomplete. Specify both min and max separated by '-->' (for example, '0 --> 100').`,
            };
          }
        }
      }
    }

    // P6: Array syntax errors inside `x-axis [...]`, `bar [...]`, `line [...]`
    const isBar = matchXyWordAt(effective, 0, 'bar');
    const isLine = matchXyWordAt(effective, 0, 'line');
    if (isXAxis || isBar || isLine) {
      const kw = isXAxis ? 'x-axis' : isBar ? 'bar' : 'line';
      const kwLen = kw.length;
      const { openIdx, closeIdx } = findXyOuterBracketSpan(effective, kwLen);
      if (openIdx !== -1) {
        // P6a: Unclosed `[` or multi-line `[...]`
        if (closeIdx === -1) {
          let hasLaterClose = false;
          const scanEnd = Math.min(rawLines.length, lineNum + 20);
          for (let k = lineNum; k < scanEnd; k++) {
            const nxt = (rawLines[k] ?? '').trim();
            if (nxt.length === 0 || (nxt.startsWith('%%') && !nxt.startsWith('%%{'))) {
              continue;
            }
            if (
              /^(?:x-axis|y-axis|bar|line|title|acctitle|accdescr|xychart(?:-beta)?)\b/i.test(nxt)
            ) {
              break;
            }
            const closePos = nxt.indexOf(']');
            const openPos = nxt.indexOf('[');
            if (closePos !== -1 && (openPos === -1 || closePos < openPos)) {
              hasLaterClose = true;
              break;
            }
          }
          if (hasLaterClose) {
            return {
              code: 'XYCHART_ARRAY_SYNTAX',
              line: lineNum,
              column: prefix.length + openIdx + 1,
              hint: `XY Chart '${kw} [...]' lists must be written on a single line (newlines inside '[...]' are not supported).`,
            };
          }
          const candidate = `${prefix}${effective}]${commentTail}`;
          return {
            code: 'XYCHART_ARRAY_SYNTAX',
            line: lineNum,
            column: prefix.length + openIdx + 1,
            hint: `Unclosed '[' in '${kw}' data list. Add a closing ']' on the same line.`,
            suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }

        const inner = effective.slice(openIdx + 1, closeIdx);
        const beforeBracket = effective.slice(kwLen, openIdx).trim();
        const afterBracket = effective.slice(closeIdx + 1).trim();

        // P6b: Empty array `bar []` / `x-axis []`
        if (inner.trim().length === 0) {
          return {
            code: 'XYCHART_ARRAY_SYNTAX',
            line: lineNum,
            column: prefix.length + openIdx + 1,
            hint: `XY Chart '${kw} []' list cannot be empty. Provide at least one ${isXAxis ? 'category' : 'numeric value'}.`,
          };
        }

        // P6c: Trailing comma (`bar [10, 20,]`, `x-axis [jan, feb,]`)
        const trimmedInner = inner.trimEnd();
        if (trimmedInner.endsWith(',')) {
          const commaIdx = openIdx + 1 + trimmedInner.length - 1;
          const withoutComma = trimmedInner.slice(0, -1).trimEnd();
          const candidate =
            withoutComma.length > 0
              ? `${prefix}${effective.slice(0, openIdx + 1)}${withoutComma}${effective.slice(closeIdx)}${commentTail}`
              : undefined;
          return {
            code: 'XYCHART_ARRAY_SYNTAX',
            line: lineNum,
            column: prefix.length + commaIdx + 1,
            hint: `Remove the trailing comma (',') before ']' in '${kw} [...]'.`,
            suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }

        if (isBar || isLine) {
          const items = splitXyCommaItems(inner, openIdx + 1);

          // P6d: Missing comma between adjacent numbers (`bar [10 20 30]`)
          if (items.length === 1 && !inner.includes('"')) {
            const values: string[] = [];
            let scan = 0;
            let allNumbers = true;
            while (scan < inner.length) {
              while (scan < inner.length && isPieHorizontalWs(inner.charAt(scan))) {
                scan++;
              }
              if (scan >= inner.length) {
                break;
              }
              const nEnd = matchXyNumberEnd(inner, scan);
              if (nEnd === -1) {
                allNumbers = false;
                break;
              }
              values.push(inner.slice(scan, nEnd));
              scan = nEnd;
            }
            if (allNumbers && values.length >= 2) {
              const candidate = `${prefix}${effective.slice(0, openIdx + 1)}${values.join(', ')}${effective.slice(closeIdx)}${commentTail}`;
              return {
                code: 'XYCHART_ARRAY_SYNTAX',
                line: lineNum,
                column: prefix.length + openIdx + 1,
                hint: `Separate numeric values in '${kw} [...]' with commas (',').`,
                suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
              };
            }
          }

          // P6e: Empty item between commas OR non-numeric item inside `bar [...]` / `line [...]`
          let badNumericItem: { trimmed: string; startIdx: number } | undefined;
          let canAutoCleanAll = true;
          const cleanedValues: string[] = [];
          for (const item of items) {
            const t = item.trimmed;
            if (t.length === 0) {
              return {
                code: 'XYCHART_ARRAY_SYNTAX',
                line: lineNum,
                column: prefix.length + item.startIdx + 1,
                hint: `Empty item between commas in '${kw} [...]'. Remove the extra comma or provide a numeric value.`,
              };
            }
            const nEnd = matchXyNumberEnd(t, 0);
            if (nEnd !== -1) {
              const rem = t.slice(nEnd).trim();
              if (
                rem.length === 0 ||
                (rem.startsWith('"') &&
                  rem.endsWith('"') &&
                  rem.length >= 2 &&
                  !rem.slice(1, -1).includes('"'))
              ) {
                cleanedValues.push(t);
                continue;
              }
            }
            badNumericItem ??= { trimmed: t, startIdx: item.startIdx };
            // Try stripping quotes (`"20"`), `%` (`20%`), or currency (`$20`, `€20`, `£20`, `¥20`)
            const stripped =
              t.startsWith('"') && t.endsWith('"') && t.length > 2
                ? t.slice(1, -1).trim()
                : t.endsWith('%')
                  ? t.slice(0, -1).trim()
                  : /^[$£¥€]/.test(t)
                    ? t.slice(1).trim()
                    : '';
            const strippedEnd = stripped.length > 0 ? matchXyNumberEnd(stripped, 0) : -1;
            if (strippedEnd !== -1 && strippedEnd === stripped.length) {
              cleanedValues.push(stripped);
            } else {
              canAutoCleanAll = false;
            }
          }
          if (badNumericItem) {
            const candidate =
              canAutoCleanAll && cleanedValues.length > 0
                ? `${prefix}${effective.slice(0, openIdx + 1)}${cleanedValues.join(', ')}${effective.slice(closeIdx)}${commentTail}`
                : undefined;
            return {
              code: 'XYCHART_ARRAY_SYNTAX',
              line: lineNum,
              column: prefix.length + badNumericItem.startIdx + 1,
              hint: `XY Chart '${kw} [...]' values must be plain numbers (found '${truncateHintExcerpt(badNumericItem.trimmed, 24)}').`,
              suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
            };
          }
        } else if (isXAxis) {
          // P6f: Unquoted CJK / special chars / reserved keywords / empty `""` inside `x-axis [...]`
          const items = splitXyCommaItems(inner, openIdx + 1);
          let firstBadItem:
            | { trimmed: string; startIdx: number; isEmptyQuote: boolean }
            | undefined;
          let canAutoQuoteAll = true;
          const fixedItems: string[] = [];
          for (const item of items) {
            const t = item.trimmed;
            if (t.length === 0) {
              return {
                code: 'XYCHART_ARRAY_SYNTAX',
                line: lineNum,
                column: prefix.length + item.startIdx + 1,
                hint: "Empty item between commas in 'x-axis [...]'. Remove the extra comma or provide a category label.",
              };
            }
            if (t === '""') {
              firstBadItem ??= { trimmed: t, startIdx: item.startIdx, isEmptyQuote: true };
              canAutoQuoteAll = false;
              continue;
            }
            if (
              t.startsWith('"') &&
              t.endsWith('"') &&
              t.length > 2 &&
              !t.slice(1, -1).includes('"')
            ) {
              fixedItems.push(t);
              continue;
            }
            if (isXyValidUnquotedText(t, false)) {
              fixedItems.push(t);
              continue;
            }
            firstBadItem ??= { trimmed: t, startIdx: item.startIdx, isEmptyQuote: false };
            if (!t.includes('"')) {
              fixedItems.push(`"${t}"`);
            } else {
              canAutoQuoteAll = false;
            }
          }
          if (firstBadItem) {
            if (firstBadItem.isEmptyQuote) {
              return {
                code: 'XYCHART_UNQUOTED_TEXT',
                line: lineNum,
                column: prefix.length + firstBadItem.startIdx + 1,
                hint: `Category labels in 'x-axis [...]' cannot be empty '""'. Provide a non-empty label.`,
              };
            }
            // If the optional axis title before `[` also needs quoting (e.g. `x-axis 月份 [一月, 二月]`), quote it too
            let fixedPrefix = effective.slice(0, openIdx + 1);
            if (
              beforeBracket.length > 0 &&
              !(
                beforeBracket.startsWith('"') &&
                beforeBracket.endsWith('"') &&
                beforeBracket.length > 2
              ) &&
              !isXyValidUnquotedText(beforeBracket, true) &&
              !beforeBracket.includes('"')
            ) {
              fixedPrefix = `${kw} "${beforeBracket}" [`;
            }
            const candidate =
              canAutoQuoteAll && fixedItems.length > 0
                ? `${prefix}${fixedPrefix}${fixedItems.join(', ')}${effective.slice(closeIdx)}${commentTail}`
                : undefined;
            return {
              code: 'XYCHART_UNQUOTED_TEXT',
              line: lineNum,
              column: prefix.length + firstBadItem.startIdx + 1,
              hint: `Wrap category label '${truncateHintExcerpt(firstBadItem.trimmed, 24)}' in double quotes (XY Chart requires quotes around non-ASCII text, special characters, or reserved keywords).`,
              suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
            };
          }
        }

        // P6g: Unquoted axis/plot title before a valid `[...]` (`x-axis 2024 [jan, feb]`, `x-axis 月份 ["a", "b"]`, `bar 销售额 [1, 2]`)
        if (
          beforeBracket.length > 0 &&
          !(
            beforeBracket.startsWith('"') &&
            beforeBracket.endsWith('"') &&
            beforeBracket.length > 2
          ) &&
          !isXyValidUnquotedText(beforeBracket, isXAxis) &&
          !beforeBracket.includes('"')
        ) {
          const titleStart = effective.indexOf(beforeBracket, kwLen);
          const candidate = `${prefix}${kw} "${beforeBracket}" ${effective.slice(openIdx)}${commentTail}`;
          return {
            code: 'XYCHART_UNQUOTED_TEXT',
            line: lineNum,
            column: prefix.length + (titleStart !== -1 ? titleStart : kwLen) + 1,
            hint: `Wrap ${kw} label '${truncateHintExcerpt(beforeBracket, 28)}' in double quotes (use '${kw} "${truncateHintExcerpt(beforeBracket, 20)}" [...]').`,
            suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }

        // P6h: Stray trailing tokens after `[...]` (`bar [10, 20] extra`), skipping valid next statements / `;`
        if (
          afterBracket.length > 0 &&
          !afterBracket.startsWith(';') &&
          !matchXyWordAt(afterBracket, 0, 'bar') &&
          !matchXyWordAt(afterBracket, 0, 'line') &&
          !matchXyWordAt(afterBracket, 0, 'x-axis') &&
          !matchXyWordAt(afterBracket, 0, 'y-axis') &&
          !matchXyWordAt(afterBracket, 0, 'title')
        ) {
          const extraIdx = effective.indexOf(afterBracket, closeIdx + 1);
          return {
            code: 'XYCHART_ARRAY_SYNTAX',
            line: lineNum,
            column: prefix.length + (extraIdx !== -1 ? extraIdx : closeIdx + 1) + 1,
            hint: `Unexpected text '${truncateHintExcerpt(afterBracket, 24)}' after '${kw} [...]'. Put the next statement on a new line.`,
          };
        }
      }
    }

    // P7: `XYCHART_UNQUOTED_TEXT` for `title`, `x-axis`, `y-axis` (unquoted CJK, special chars like `(`/`$`, reserved keywords, or empty `""`)
    const isTitle = matchXyWordAt(effective, 0, 'title');
    if (isTitle) {
      const arg = effective.slice(5).trim();
      if (arg.length === 0) {
        return {
          code: 'XYCHART_HEADER_SYNTAX',
          line: lineNum,
          column: prefix.length + 1,
          hint: "XY Chart 'title' requires a title value on the same line (for example, 'title \"Sales Revenue\"').",
        };
      }
      const argIdx = effective.indexOf(arg, 5);
      if (arg === '""') {
        return {
          code: 'XYCHART_UNQUOTED_TEXT',
          line: lineNum,
          column: prefix.length + argIdx + 1,
          hint: "XY Chart 'title' cannot be empty '\"\"'. Provide a non-empty title.",
        };
      }
      if (!arg.includes('"')) {
        const candidate = `${prefix}title "${arg}"${commentTail}`;
        return {
          code: 'XYCHART_UNQUOTED_TEXT',
          line: lineNum,
          column: prefix.length + argIdx + 1,
          hint: `Wrap XY Chart title '${truncateHintExcerpt(arg, 32)}' in double quotes (XY Chart requires quotes around non-ASCII text, punctuation, or reserved keywords).`,
          suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }

    if (isXAxis || isYAxis) {
      const kw = isXAxis ? 'x-axis' : 'y-axis';
      const arg = effective.slice(6).trim();
      if (arg.length === 0) {
        return {
          code: 'XYCHART_HEADER_SYNTAX',
          line: lineNum,
          column: prefix.length + 1,
          hint: isXAxis
            ? "XY Chart 'x-axis' requires a title, category list ('[a, b]'), or numeric range ('0 --> 10')."
            : "XY Chart 'y-axis' requires a title or numeric range (for example, 'y-axis \"Revenue\" 0 --> 100').",
        };
      }
      const argIdx = effective.indexOf(arg, 6);
      if (arg === '""') {
        return {
          code: 'XYCHART_UNQUOTED_TEXT',
          line: lineNum,
          column: prefix.length + argIdx + 1,
          hint: `XY Chart '${kw}' label cannot be empty '""'. Provide a non-empty label or numeric range.`,
        };
      }
      // Check if an unquoted axis title precedes a valid `min --> max` range (`y-axis Revenue (in $) 0 --> 100`)
      const arrowIdx = effective.indexOf('-->', 6);
      if (arrowIdx !== -1) {
        // Walk backwards past horizontal ws & left number of `min --> max`
        let numEnd = arrowIdx;
        while (numEnd > 6 && isPieHorizontalWs(effective.charAt(numEnd - 1))) {
          numEnd--;
        }
        let numStart = numEnd;
        while (
          numStart > 6 &&
          (isXyDigitChar(effective.charCodeAt(numStart - 1)) ||
            effective.charAt(numStart - 1) === '.')
        ) {
          numStart--;
        }
        if (
          numStart > 6 &&
          (effective.charAt(numStart - 1) === '-' || effective.charAt(numStart - 1) === '+')
        ) {
          numStart--;
        }
        const beforeRange = effective.slice(6, numStart).trim();
        if (
          beforeRange.length > 0 &&
          !beforeRange.includes('"') &&
          !isXyValidUnquotedText(beforeRange, true)
        ) {
          const titleStart = effective.indexOf(beforeRange, 6);
          const candidate = `${prefix}${kw} "${beforeRange}" ${effective.slice(numStart).trim()}${commentTail}`;
          return {
            code: 'XYCHART_UNQUOTED_TEXT',
            line: lineNum,
            column: prefix.length + (titleStart !== -1 ? titleStart : 6) + 1,
            hint: `Wrap ${kw} title '${truncateHintExcerpt(beforeRange, 32)}' in double quotes (XY Chart requires quotes around non-ASCII text, punctuation, or reserved keywords).`,
            suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
      } else if (!arg.includes('"') && !isXyValidUnquotedText(arg, true)) {
        const candidate = `${prefix}${kw} "${arg}"${commentTail}`;
        return {
          code: 'XYCHART_UNQUOTED_TEXT',
          line: lineNum,
          column: prefix.length + argIdx + 1,
          hint: `Wrap ${kw} title '${truncateHintExcerpt(arg, 32)}' in double quotes (XY Chart requires quotes around non-ASCII text, punctuation, or reserved keywords).`,
          suggestion: formatXyChartSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }

    // P8: Duplicate `xychart-beta` in body OR bare `bar` / `line` missing `[...]`
    if (
      lineNum > headerLine &&
      (matchXyWordAt(effective, 0, 'xychart-beta') || matchXyWordAt(effective, 0, 'xychart'))
    ) {
      return {
        code: 'XYCHART_HEADER_SYNTAX',
        line: lineNum,
        column: prefix.length + 1,
        hint: "Unexpected 'xychart-beta' header after chart statements. Declare 'xychart-beta' once at the top of the diagram.",
      };
    }

    if (isBar || isLine) {
      const kw = isBar ? 'bar' : 'line';
      return {
        code: 'XYCHART_ARRAY_SYNTAX',
        line: lineNum,
        column: prefix.length + 1,
        hint: `XY Chart '${kw}' requires a numeric data array in brackets (for example, '${kw} [10, 20, 30]').`,
      };
    }
  }

  return undefined;
};

const QUADRANT_HEX_COLOR_RE = /^#?(?:[\dA-Fa-f]{6}|[\dA-Fa-f]{3})$/;
const QUADRANT_INT_RE = /^\d+$/;
const QUADRANT_PX_RE = /^\d+px$/;

const isQuadrantAlphaNumStart = (ch: string, code: number): boolean => {
  if (code >= 0x80 || isXyAlphaChar(code) || isXyDigitChar(code)) {
    return true;
  }
  switch (ch) {
    case '!':
    case '#':
    case '$':
    case '%':
    case '&':
    case "'":
    case '*':
    case '+':
    case ',':
    case '.':
    case '=':
    case '?':
    case '\\':
    case '_':
    case '/':
    case '`':
      return true;
    default:
      return false;
  }
};

const isQuadrantIdChar = (ch: string, code: number): boolean =>
  code >= 0x80 ||
  isXyAlphaChar(code) ||
  isXyDigitChar(code) ||
  ch === '-' ||
  ch === ',' ||
  ch === ':' ||
  ch === '&' ||
  ch === '#' ||
  ch === '*';

const isQuadrantStyleChar = (ch: string, code: number): boolean =>
  isXyAlphaChar(code) ||
  isXyDigitChar(code) ||
  ch === ':' ||
  ch === '#' ||
  ch === '-' ||
  ch === ' ' ||
  ch === '\t';

const matchQuadrantPointCoordEnd = (slice: string, pos: number): number => {
  if (pos >= slice.length) {
    return -1;
  }
  const ch = slice.charAt(pos);
  if (ch === '1') {
    return pos + 1;
  }
  if (ch === '0') {
    // Mirrors `quadrant.jison:52,55` `(1)|(0(.\d+)?)` (`0`, `0.5`, etc.)
    if (
      pos + 2 < slice.length &&
      slice.charAt(pos + 1) !== '\n' &&
      isXyDigitChar(slice.charCodeAt(pos + 2))
    ) {
      let end = pos + 3;
      while (end < slice.length && isXyDigitChar(slice.charCodeAt(end))) {
        end++;
      }
      return end;
    }
    return pos + 1;
  }
  return -1;
};

const isQuadrantAxisDelimAt = (slice: string, pos: number): number => {
  let scan = pos;
  while (scan < slice.length && slice.charAt(scan) === ' ') {
    scan++;
  }
  if (!slice.startsWith('--', scan)) {
    return -1;
  }
  let dashes = scan + 2;
  while (dashes < slice.length && slice.charAt(dashes) === '-') {
    dashes++;
  }
  if (slice.charAt(dashes) !== '>') {
    return -1;
  }
  let end = dashes + 1;
  while (end < slice.length && slice.charAt(end) === ' ') {
    end++;
  }
  return end;
};

const isQuadrantPointStartAt = (slice: string, pos: number): number => {
  let scan = pos;
  while (scan < slice.length && isPieHorizontalWs(slice.charAt(scan))) {
    scan++;
  }
  if (slice.charAt(scan) !== ':') {
    return -1;
  }
  scan++;
  while (scan < slice.length && isPieHorizontalWs(slice.charAt(scan))) {
    scan++;
  }
  if (slice.charAt(scan) !== '[') {
    return -1;
  }
  scan++;
  while (scan < slice.length && isPieHorizontalWs(slice.charAt(scan))) {
    scan++;
  }
  return scan;
};

const skipQuadrantSpacesOnly = (slice: string, startPos: number): number => {
  let pos = startPos;
  while (pos < slice.length && slice.charAt(pos) === ' ') {
    pos++;
  }
  return pos;
};

const skipQuadrantEmptyQuotesOnly = (slice: string, startPos: number): number => {
  let pos = startPos;
  while (pos < slice.length) {
    if (slice.charAt(pos) === '"' && slice.charAt(pos + 1) === '"') {
      pos += 2;
      continue;
    }
    if (slice.startsWith('"``"', pos)) {
      pos += 4;
      continue;
    }
    break;
  }
  return pos;
};

const skipQuadrantWsAndEmptyQuotes = (slice: string, startPos: number): number => {
  let pos = startPos;
  while (pos < slice.length) {
    if (isPieHorizontalWs(slice.charAt(pos))) {
      pos++;
      continue;
    }
    if (slice.charAt(pos) === '"' && slice.charAt(pos + 1) === '"') {
      pos += 2;
      continue;
    }
    if (slice.startsWith('"``"', pos)) {
      pos += 4;
      continue;
    }
    break;
  }
  return pos;
};

const isQuadrantReservedKwAt = (slice: string, pos: number): boolean => {
  if (
    matchXyWordAt(slice, pos, 'title') ||
    matchXyWordAt(slice, pos, 'classdef') ||
    matchAsciiCaseInsensitiveAt(slice, pos, 'quadrantchart') ||
    matchAsciiCaseInsensitiveAt(slice, pos, 'x-axis') ||
    matchAsciiCaseInsensitiveAt(slice, pos, 'y-axis') ||
    (matchAsciiCaseInsensitiveAt(slice, pos, 'quadrant-') &&
      slice.charAt(pos + 9) >= '1' &&
      slice.charAt(pos + 9) <= '4')
  ) {
    return true;
  }
  const accHit = matchXyAccAt(slice, pos);
  return accHit !== undefined && accHit.mode !== 'bare';
};

const hasNonWsInRange = (str: string, start: number, end: number): boolean => {
  for (let idx = start; idx < end; idx++) {
    if (!isPieHorizontalWs(str.charAt(idx))) {
      return true;
    }
  }
  return false;
};

const checkQuadrantAccDescrAfterClose = (
  str: string,
  closeIdx: number
): { ok: true; resumePos: number } | { ok: false; errorPos: number } => {
  const nextPos = closeIdx + 1;
  if (nextPos >= str.length) {
    return { ok: true, resumePos: str.length };
  }
  if (str.charAt(nextPos) === ';') {
    return { ok: true, resumePos: nextPos + 1 };
  }
  // Rule 16: `%%(?!{)[^\n]*`
  if (isXyCommentAt(str, nextPos)) {
    return { ok: true, resumePos: str.length };
  }
  // Rule 17: `[^}]%%[^\n]*` (e.g. `accDescr { hi } %% ok`)
  if (nextPos + 2 < str.length && str.charAt(nextPos) !== '}' && isXyCommentAt(str, nextPos + 1)) {
    return { ok: true, resumePos: str.length };
  }
  return { ok: false, errorPos: nextPos };
};

const validateQuadrantStylesSlice = (slice: string, startPos: number): number | undefined => {
  let pos = startPos;
  let styleCount = 0;
  while (pos < slice.length) {
    while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
      pos++;
    }
    if (pos >= slice.length || slice.charAt(pos) === ';' || isXyCommentAt(slice, pos)) {
      return styleCount > 0 ? pos : undefined;
    }
    const segStart = pos;
    while (pos < slice.length) {
      const ch = slice.charAt(pos);
      if (ch === ',' || ch === ';' || isXyCommentAt(slice, pos)) {
        break;
      }
      const code = slice.charCodeAt(pos);
      if (isXyAlphaChar(code)) {
        if (isQuadrantReservedKwAt(slice, pos)) {
          return undefined;
        }
        while (pos < slice.length && isXyAlphaChar(slice.charCodeAt(pos))) {
          pos++;
        }
        continue;
      }
      if (!isQuadrantStyleChar(ch, code)) {
        return undefined;
      }
      pos++;
    }
    const entry = slice.slice(segStart, pos).trim();
    if (entry.length === 0) {
      return undefined;
    }
    const colonIdx = entry.indexOf(':');
    if (colonIdx === -1) {
      return undefined;
    }
    // Mirrors `quadrantDb.ts:69`: `const [key, value] = style.trim().split(/\s*:\s*/)`
    const secondColonIdx = entry.indexOf(':', colonIdx + 1);
    const key = entry.slice(0, colonIdx).trim();
    const val = (
      secondColonIdx === -1 ? entry.slice(colonIdx + 1) : entry.slice(colonIdx + 1, secondColonIdx)
    ).trim();
    if (key === 'radius') {
      if (!QUADRANT_INT_RE.test(val)) {
        return undefined;
      }
    } else if (key === 'color' || key === 'stroke-color') {
      if (!QUADRANT_HEX_COLOR_RE.test(val)) {
        return undefined;
      }
    } else if (key === 'stroke-width') {
      if (!QUADRANT_PX_RE.test(val)) {
        return undefined;
      }
    } else {
      return undefined;
    }
    styleCount++;
    if (slice.charAt(pos) === ',') {
      pos++;
      // Trailing comma without another style entry fails `stylesOpt: stylesOpt COMMA style`
      let peek = pos;
      while (peek < slice.length && isPieHorizontalWs(slice.charAt(peek))) {
        peek++;
      }
      if (peek >= slice.length || slice.charAt(peek) === ';' || isXyCommentAt(slice, peek)) {
        return undefined;
      }
      continue;
    }
    return pos;
  }
  return styleCount > 0 ? pos : undefined;
};

type QuadrantPointCoordStage = 'x' | 'comma' | 'y' | 'close';
type QuadrantPointTailResult =
  | { status: 'done'; nextPos: number }
  | { status: 'multiline'; stage: QuadrantPointCoordStage };

const scanQuadrantCore = (
  rawLines: readonly string[],
  headerIdx: number,
  overrideLineIdx?: number,
  overrideLineText?: string
): QuadrantDiagramStructure => {
  const lineContexts: QuadrantLineContext[] = Array.from({ length: rawLines.length }, () => ({
    inDirective: false,
    inAccDescr: false,
    inQuote: false,
    isComment: false,
  }));
  const validStatementLines = new Set<number>();

  let valid = true;
  let seenHeader = false;
  let pointCount = 0;
  let unclosedQuoteLine: number | undefined;
  let unclosedAccDescrLine: number | undefined;
  let firstError: { line: number; col: number } | undefined;

  let inDirective = false;
  let inAccDescr = false;
  let accDescrOpenLine = 0;
  let accDescrHasContent = false;
  let inQuote = false;
  let quoteOpenLine = 0;
  const quoteState: {
    kind: 'str' | 'md';
    afterMode: 'none' | 'axis-left' | 'point';
  } = { kind: 'str', afterMode: 'none' };
  const pointCoordState: {
    stage: QuadrantPointCoordStage | 'none';
    openLine: number;
  } = { stage: 'none', openLine: 0 };
  let pendingAccColon: { kind: 'accTitle' | 'accDescr'; line: number } | undefined;
  let pendingAccValueOrigin: { line: number; colonLine?: number } | undefined;

  const safeStart = Math.max(0, Math.min(headerIdx, rawLines.length));

  // Consumes `textNoTagsToken*` (`alphaNumToken | SPACE | MINUS`, plus zero-token `""` / `"``"`).
  const consumeQuadrantTextTail = (
    slice: string,
    startPos: number,
    stopAtAxisDelim: boolean,
    stopAtPointSyntax: boolean
  ): number => {
    let cur = startPos;
    while (cur < slice.length) {
      if (slice.charAt(cur) === ';' || isXyCommentAt(slice, cur)) {
        break;
      }
      if (slice.charAt(cur) === '"' && slice.charAt(cur + 1) === '"') {
        cur += 2;
        continue;
      }
      if (slice.startsWith('"``"', cur)) {
        cur += 4;
        continue;
      }
      // Consume whitespace runs in one step so delim/point-start checks stay strictly O(L)
      if (isPieHorizontalWs(slice.charAt(cur))) {
        let wsEnd = cur + 1;
        while (wsEnd < slice.length && isPieHorizontalWs(slice.charAt(wsEnd))) {
          wsEnd++;
        }
        if (wsEnd >= slice.length || slice.charAt(wsEnd) === ';' || isXyCommentAt(slice, wsEnd)) {
          cur = wsEnd;
          break;
        }
        if (stopAtAxisDelim && isQuadrantAxisDelimAt(slice, wsEnd) !== -1) {
          cur = wsEnd;
          break;
        }
        if (
          stopAtPointSyntax &&
          (slice.startsWith(':::', wsEnd) || isQuadrantPointStartAt(slice, wsEnd) !== -1)
        ) {
          cur = wsEnd;
          break;
        }
        cur = wsEnd;
        continue;
      }
      if (stopAtAxisDelim && isQuadrantAxisDelimAt(slice, cur) !== -1) {
        break;
      }
      if (
        stopAtPointSyntax &&
        (slice.startsWith(':::', cur) || isQuadrantPointStartAt(slice, cur) !== -1)
      ) {
        break;
      }
      const ch = slice.charAt(cur);
      // Non-empty `STR` / `MD_STR` is NOT in `textNoTagsToken` (`"A" "B"` fails live)
      if (ch === '"') {
        break;
      }
      const code = slice.charCodeAt(cur);
      if (isXyAlphaChar(code)) {
        if (isQuadrantReservedKwAt(slice, cur)) {
          break;
        }
        while (cur < slice.length && isXyAlphaChar(slice.charCodeAt(cur))) {
          cur++;
        }
        continue;
      }
      if (isQuadrantAlphaNumStart(ch, code) || ch === '-') {
        cur++;
        continue;
      }
      break;
    }
    return cur;
  };

  const consumeQuadrantText = (
    slice: string,
    startPos: number,
    stopAtAxisDelim: boolean,
    stopAtPointSyntax: boolean,
    allowLeadingSpaces: boolean
  ): { nextPos: number; openedMultilineQuote: false | 'str' | 'md' } | undefined => {
    const pos = allowLeadingSpaces
      ? skipQuadrantWsAndEmptyQuotes(slice, startPos)
      : skipQuadrantEmptyQuotesOnly(slice, skipQuadrantSpacesOnly(slice, startPos));
    if (pos >= slice.length || slice.charAt(pos) === ';' || isXyCommentAt(slice, pos)) {
      return undefined;
    }

    // Markdown string `` "`...`" `` (`<md_string>[^`"]+`, may span lines; bare `"` or `` ` `` fails)
    if (slice.charAt(pos) === '"' && slice.charAt(pos + 1) === '`') {
      let scan = pos + 2;
      while (scan < slice.length && slice.charAt(scan) !== '"' && slice.charAt(scan) !== '`') {
        scan++;
      }
      if (scan >= slice.length) {
        return { nextPos: slice.length, openedMultilineQuote: 'md' };
      }
      if (slice.charAt(scan) === '`' && slice.charAt(scan + 1) === '"') {
        const tailEnd = consumeQuadrantTextTail(
          slice,
          scan + 2,
          stopAtAxisDelim,
          stopAtPointSyntax
        );
        return { nextPos: tailEnd, openedMultilineQuote: false };
      }
      return undefined;
    }

    // Double-quoted string `"..."` (may span lines via `[^"]*`)
    if (slice.charAt(pos) === '"') {
      const closeIdx = slice.indexOf('"', pos + 1);
      if (closeIdx === -1) {
        return { nextPos: slice.length, openedMultilineQuote: 'str' };
      }
      const tailEnd = consumeQuadrantTextTail(
        slice,
        closeIdx + 1,
        stopAtAxisDelim,
        stopAtPointSyntax
      );
      return { nextPos: tailEnd, openedMultilineQuote: false };
    }

    // First token must be `alphaNumToken` (not `-`, not `:`, not `(`, not reserved keyword)
    const firstCh = slice.charAt(pos);
    const firstCode = slice.charCodeAt(pos);
    if (!isQuadrantAlphaNumStart(firstCh, firstCode)) {
      return undefined;
    }
    if (isXyAlphaChar(firstCode) && isQuadrantReservedKwAt(slice, pos)) {
      return undefined;
    }

    const tailEnd = consumeQuadrantTextTail(slice, pos, stopAtAxisDelim, stopAtPointSyntax);
    return tailEnd > pos ? { nextPos: tailEnd, openedMultilineQuote: false } : undefined;
  };

  const consumeQuadrantPointCoords = (
    slice: string,
    startPos: number,
    initialStage: QuadrantPointCoordStage
  ): QuadrantPointTailResult | undefined => {
    let pos = startPos;
    let stage: QuadrantPointCoordStage = initialStage;

    if (stage === 'x') {
      while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
        pos++;
      }
      if (pos >= slice.length) {
        return { status: 'multiline', stage: 'x' };
      }
      const xEnd = matchQuadrantPointCoordEnd(slice, pos);
      if (xEnd === -1) {
        return undefined;
      }
      pos = xEnd;
      stage = 'comma';
    }

    if (stage === 'comma') {
      while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
        pos++;
      }
      if (pos >= slice.length) {
        return { status: 'multiline', stage: 'comma' };
      }
      if (slice.charAt(pos) !== ',') {
        return undefined;
      }
      pos++;
      stage = 'y';
    }

    if (stage === 'y') {
      while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
        pos++;
      }
      if (pos >= slice.length) {
        return { status: 'multiline', stage: 'y' };
      }
      const yEnd = matchQuadrantPointCoordEnd(slice, pos);
      if (yEnd === -1) {
        return undefined;
      }
      pos = yEnd;
      stage = 'close';
    }

    while (pos < slice.length && isPieHorizontalWs(slice.charAt(pos))) {
      pos++;
    }
    if (pos >= slice.length) {
      return { status: 'multiline', stage: 'close' };
    }
    if (slice.charAt(pos) !== ']') {
      return undefined;
    }
    // `<point_start>\s*\]" "*` consumes ASCII `' '` ONLY (trailing `\t` enters `stylesOpt` and fails)
    pos = skipQuadrantSpacesOnly(slice, pos + 1);
    if (pos >= slice.length || slice.charAt(pos) === ';' || isXyCommentAt(slice, pos)) {
      return { status: 'done', nextPos: pos };
    }
    const stylesEnd = validateQuadrantStylesSlice(slice, pos);
    return stylesEnd === undefined ? undefined : { status: 'done', nextPos: stylesEnd };
  };

  const consumeQuadrantPointTail = (
    slice: string,
    startPos: number
  ): QuadrantPointTailResult | undefined => {
    let pos = startPos;
    // Optional `:::<class_name>` where `<class_name>` is `^\w+` (`[A-Za-z0-9_]+`)
    if (slice.startsWith(':::', pos)) {
      pos += 3;
      const clsStart = pos;
      while (pos < slice.length && isXyWordChar(slice.charCodeAt(pos))) {
        pos++;
      }
      if (pos === clsStart) {
        return undefined;
      }
    }
    const coordStart = isQuadrantPointStartAt(slice, pos);
    if (coordStart === -1) {
      return undefined;
    }
    return consumeQuadrantPointCoords(slice, coordStart, 'x');
  };

  const parseQuadrantSlice = (
    slice: string,
    lineNumber: number,
    baseColOffset: number,
    lineIndex: number
  ): boolean => {
    let pos = 0;
    while (
      pos < slice.length &&
      (isPieHorizontalWs(slice.charAt(pos)) || slice.charAt(pos) === ';')
    ) {
      pos++;
    }
    if (pos >= slice.length) {
      return true;
    }
    if (isXyCommentAt(slice, pos)) {
      lineContexts[lineIndex].isComment = true;
      return true;
    }

    let lineOk = true;
    while (pos < slice.length) {
      while (
        pos < slice.length &&
        (isPieHorizontalWs(slice.charAt(pos)) || slice.charAt(pos) === ';')
      ) {
        pos++;
      }
      if (pos >= slice.length || isXyCommentAt(slice, pos)) {
        break;
      }

      if (!seenHeader) {
        // `quadrantDetector.ts:10` is case-sensitive (`/^\s*quadrantChart/`)
        if (!slice.startsWith('quadrantChart', pos)) {
          firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
          lineOk = false;
          break;
        }
        seenHeader = true;
        pos += 13;
        continue;
      }

      // Second `quadrantChart` inside document is invalid (`QUADRANT` is case-insensitive & has no `\b`)
      if (matchAsciiCaseInsensitiveAt(slice, pos, 'quadrantchart')) {
        firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
        lineOk = false;
        break;
      }

      // `title` consumes everything to EOL verbatim via `<title>`
      if (matchXyWordAt(slice, pos, 'title')) {
        break;
      }

      // `accTitle` / `accDescr`
      const accHit = matchXyAccAt(slice, pos);
      if (accHit) {
        if (accHit.mode === 'colon') {
          let afterPos = accHit.delimIdx + 1;
          while (afterPos < slice.length && isPieHorizontalWs(slice.charAt(afterPos))) {
            afterPos++;
          }
          if (afterPos >= slice.length) {
            pendingAccValueOrigin = { line: lineNumber };
            return true;
          }
          break;
        }
        if (accHit.mode === 'brace') {
          const closeBrace = slice.indexOf('}', accHit.delimIdx + 1);
          if (closeBrace !== -1) {
            if (!hasNonWsInRange(slice, accHit.delimIdx + 1, closeBrace)) {
              // Empty/whitespace-only `accDescr { }` emits 0 tokens in compiled Jison
              pos = closeBrace + 1;
              continue;
            }
            const afterCheck = checkQuadrantAccDescrAfterClose(slice, closeBrace);
            if (!afterCheck.ok) {
              firstError ??= { line: lineNumber, col: baseColOffset + afterCheck.errorPos + 1 };
              lineOk = false;
              break;
            }
            pos = afterCheck.resumePos;
            continue;
          }
          inAccDescr = true;
          accDescrOpenLine = lineNumber;
          accDescrHasContent = hasNonWsInRange(slice, accHit.delimIdx + 1, slice.length);
          return true;
        }
        pendingAccColon = { kind: accHit.kind, line: lineNumber };
        return true;
      }

      // `classDef <idString> <stylesOpt>` — grammar requires a single `SPACE` before `idString`
      if (matchXyWordAt(slice, pos, 'classdef')) {
        if (!isPieHorizontalWs(slice.charAt(pos + 8))) {
          firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
          lineOk = false;
          break;
        }
        let cur = pos + 9;
        const idStart = cur;
        while (cur < slice.length) {
          if (
            slice.charAt(cur) === ';' ||
            isXyCommentAt(slice, cur) ||
            slice.startsWith(':::', cur) ||
            isQuadrantPointStartAt(slice, cur) !== -1 ||
            isQuadrantAxisDelimAt(slice, cur) !== -1
          ) {
            break;
          }
          const ch = slice.charAt(cur);
          const code = slice.charCodeAt(cur);
          if (isXyAlphaChar(code)) {
            if (isQuadrantReservedKwAt(slice, cur)) {
              break;
            }
            while (cur < slice.length && isXyAlphaChar(slice.charCodeAt(cur))) {
              cur++;
            }
            continue;
          }
          if (isQuadrantIdChar(ch, code)) {
            cur++;
            continue;
          }
          break;
        }
        if (cur === idStart || !isPieHorizontalWs(slice.charAt(cur))) {
          firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
          lineOk = false;
          break;
        }
        const stylesEnd = validateQuadrantStylesSlice(slice, cur + 1);
        if (stylesEnd === undefined) {
          firstError ??= { line: lineNumber, col: baseColOffset + cur + 1 };
          lineOk = false;
          break;
        }
        pos = stylesEnd;
        continue;
      }

      // `x-axis` / `y-axis` (`" "*"x-axis"" "*` eats ASCII `' '` ONLY, never `\t`)
      if (
        matchAsciiCaseInsensitiveAt(slice, pos, 'x-axis') ||
        matchAsciiCaseInsensitiveAt(slice, pos, 'y-axis')
      ) {
        const leftRes = consumeQuadrantText(slice, pos + 6, true, false, false);
        if (!leftRes) {
          firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
          lineOk = false;
          break;
        }
        if (leftRes.openedMultilineQuote) {
          inQuote = true;
          quoteOpenLine = lineNumber;
          quoteState.kind = leftRes.openedMultilineQuote;
          quoteState.afterMode = 'axis-left';
          return true;
        }
        let cur = leftRes.nextPos;
        const delimEnd = isQuadrantAxisDelimAt(slice, cur);
        if (delimEnd !== -1) {
          cur = skipQuadrantEmptyQuotesOnly(slice, delimEnd);
          if (cur < slice.length && slice.charAt(cur) !== ';' && !isXyCommentAt(slice, cur)) {
            const rightRes = consumeQuadrantText(slice, cur, false, false, false);
            if (!rightRes) {
              firstError ??= { line: lineNumber, col: baseColOffset + cur + 1 };
              lineOk = false;
              break;
            }
            if (rightRes.openedMultilineQuote) {
              inQuote = true;
              quoteOpenLine = lineNumber;
              quoteState.kind = rightRes.openedMultilineQuote;
              quoteState.afterMode = 'none';
              return true;
            }
            cur = rightRes.nextPos;
          }
        }
        if (cur < slice.length && slice.charAt(cur) !== ';' && !isXyCommentAt(slice, cur)) {
          firstError ??= { line: lineNumber, col: baseColOffset + cur + 1 };
          lineOk = false;
          break;
        }
        pos = cur;
        continue;
      }

      // `quadrant-1` .. `quadrant-4` (`" "*"quadrant-N"" "*` eats ASCII `' '` ONLY, never `\t`)
      if (
        matchAsciiCaseInsensitiveAt(slice, pos, 'quadrant-') &&
        slice.charAt(pos + 9) >= '1' &&
        slice.charAt(pos + 9) <= '4'
      ) {
        const qRes = consumeQuadrantText(slice, pos + 10, false, false, false);
        if (!qRes) {
          firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
          lineOk = false;
          break;
        }
        if (qRes.openedMultilineQuote) {
          inQuote = true;
          quoteOpenLine = lineNumber;
          quoteState.kind = qRes.openedMultilineQuote;
          quoteState.afterMode = 'none';
          return true;
        }
        const cur = qRes.nextPos;
        if (cur < slice.length && slice.charAt(cur) !== ';' && !isXyCommentAt(slice, cur)) {
          firstError ??= { line: lineNumber, col: baseColOffset + cur + 1 };
          lineOk = false;
          break;
        }
        pos = cur;
        continue;
      }

      // Point: `<text> [:::<className>] : [x, y] [stylesOpt]`
      const ptText = consumeQuadrantText(slice, pos, false, true, true);
      if (!ptText) {
        firstError ??= { line: lineNumber, col: baseColOffset + pos + 1 };
        lineOk = false;
        break;
      }
      if (ptText.openedMultilineQuote) {
        inQuote = true;
        quoteOpenLine = lineNumber;
        quoteState.kind = ptText.openedMultilineQuote;
        quoteState.afterMode = 'point';
        return true;
      }
      const ptRes = consumeQuadrantPointTail(slice, ptText.nextPos);
      if (!ptRes) {
        firstError ??= { line: lineNumber, col: baseColOffset + ptText.nextPos + 1 };
        lineOk = false;
        break;
      }
      if (ptRes.status === 'multiline') {
        pointCoordState.stage = ptRes.stage;
        pointCoordState.openLine = lineNumber;
        return true;
      }
      pointCount++;
      pos = ptRes.nextPos;
    }

    if (lineOk && !inAccDescr && !inQuote && pointCoordState.stage === 'none') {
      validStatementLines.add(lineNumber);
    }
    return lineOk;
  };

  for (let i = safeStart; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    const rawLineInput =
      overrideLineIdx === i && overrideLineText !== undefined ? overrideLineText : rawLines[i];
    let rEnd = rawLineInput.length;
    while (rEnd > 0 && rawLineInput.charCodeAt(rEnd - 1) === 0x0d) {
      rEnd--;
    }
    const rawLine = rEnd === rawLineInput.length ? rawLineInput : rawLineInput.slice(0, rEnd);
    let processed = rawLine;
    let colOffset = 0;

    if (inDirective) {
      lineContexts[i].inDirective = true;
      const closeDir = rawLine.indexOf('}%%');
      if (closeDir !== -1) {
        inDirective = false;
        const afterClose = rawLine.slice(closeDir + 3);
        processed = afterClose.includes('%%{')
          ? stripInlineDirectivesLinear(afterClose)
          : afterClose;
        colOffset = closeDir + 3;
      } else {
        continue;
      }
    } else if (!inAccDescr && !inQuote && rawLine.includes('%%{')) {
      const openDir = rawLine.indexOf('%%{');
      const closeDir = rawLine.indexOf('}%%', openDir + 3);
      if (closeDir === -1) {
        inDirective = true;
        lineContexts[i].inDirective = true;
        processed = rawLine.slice(0, openDir);
      } else {
        processed = stripInlineDirectivesLinear(rawLine);
        if (processed.trim().length === 0) {
          lineContexts[i].inDirective = true;
          continue;
        }
        colOffset = computeLeadingDirectiveColOffset(rawLine, processed);
      }
    }

    if (!inQuote && processed.includes('<') && processed.includes('="')) {
      processed = normalizeHtmlTagQuotes(processed);
    }

    const trimmedStart = processed.trimStart();

    if (pointCoordState.stage !== 'none') {
      const coordRes = consumeQuadrantPointCoords(processed, 0, pointCoordState.stage);
      if (!coordRes) {
        firstError ??= { line: lineNumber, col: colOffset + 1 };
        pointCoordState.stage = 'none';
        valid = false;
        continue;
      }
      if (coordRes.status === 'multiline') {
        pointCoordState.stage = coordRes.stage;
        continue;
      }
      pointCount++;
      validStatementLines.add(pointCoordState.openLine);
      pointCoordState.stage = 'none';
      const tailPos = coordRes.nextPos;
      if (tailPos >= processed.length || isXyCommentAt(processed, tailPos)) {
        validStatementLines.add(lineNumber);
      } else if (processed.charAt(tailPos) === ';') {
        if (
          !parseQuadrantSlice(processed.slice(tailPos + 1), lineNumber, colOffset + tailPos + 1, i)
        ) {
          valid = false;
        }
      } else {
        firstError ??= { line: lineNumber, col: colOffset + tailPos + 1 };
        valid = false;
      }
      continue;
    }

    if (inQuote) {
      lineContexts[i].inQuote = true;
      let afterClose = -1;
      if (quoteState.kind === 'str') {
        const closeQuote = processed.indexOf('"');
        if (closeQuote !== -1) {
          afterClose = closeQuote + 1;
        }
      } else {
        let scan = 0;
        while (
          scan < processed.length &&
          processed.charAt(scan) !== '"' &&
          processed.charAt(scan) !== '`'
        ) {
          scan++;
        }
        if (scan < processed.length) {
          if (processed.charAt(scan) === '`' && processed.charAt(scan + 1) === '"') {
            afterClose = scan + 2;
          } else {
            inQuote = false;
            quoteState.afterMode = 'none';
            firstError ??= { line: lineNumber, col: colOffset + scan + 1 };
            valid = false;
            continue;
          }
        }
      }
      if (afterClose !== -1) {
        inQuote = false;
        const quoteMode = quoteState.afterMode;
        quoteState.afterMode = 'none';
        let tailPos = consumeQuadrantTextTail(
          processed,
          afterClose,
          quoteMode === 'axis-left',
          quoteMode === 'point'
        );
        let continuationOk = true;
        let reopenedQuote = false;
        let openedMultilinePoint = false;
        if (quoteMode === 'point') {
          const ptRes = consumeQuadrantPointTail(processed, tailPos);
          if (!ptRes) {
            firstError ??= { line: lineNumber, col: colOffset + tailPos + 1 };
            continuationOk = false;
            valid = false;
          } else if (ptRes.status === 'multiline') {
            pointCoordState.stage = ptRes.stage;
            pointCoordState.openLine = quoteOpenLine;
            openedMultilinePoint = true;
          } else {
            pointCount++;
            tailPos = ptRes.nextPos;
          }
        } else if (quoteMode === 'axis-left') {
          const delimEnd = isQuadrantAxisDelimAt(processed, tailPos);
          if (delimEnd !== -1) {
            tailPos = skipQuadrantEmptyQuotesOnly(processed, delimEnd);
            if (
              tailPos < processed.length &&
              processed.charAt(tailPos) !== ';' &&
              !isXyCommentAt(processed, tailPos)
            ) {
              const rightRes = consumeQuadrantText(processed, tailPos, false, false, false);
              if (!rightRes) {
                firstError ??= { line: lineNumber, col: colOffset + tailPos + 1 };
                continuationOk = false;
                valid = false;
              } else if (rightRes.openedMultilineQuote) {
                inQuote = true;
                quoteState.kind = rightRes.openedMultilineQuote;
                quoteState.afterMode = 'none';
                reopenedQuote = true;
              } else {
                tailPos = rightRes.nextPos;
              }
            }
          }
        }
        if (continuationOk && !reopenedQuote && !openedMultilinePoint) {
          if (tailPos >= processed.length || isXyCommentAt(processed, tailPos)) {
            validStatementLines.add(quoteOpenLine);
            validStatementLines.add(lineNumber);
          } else if (processed.charAt(tailPos) === ';') {
            validStatementLines.add(quoteOpenLine);
            if (
              !parseQuadrantSlice(
                processed.slice(tailPos + 1),
                lineNumber,
                colOffset + tailPos + 1,
                i
              )
            ) {
              valid = false;
            }
          } else {
            firstError ??= { line: lineNumber, col: colOffset + tailPos + 1 };
            valid = false;
          }
        }
      }
      continue;
    }

    if (inAccDescr) {
      lineContexts[i].inAccDescr = true;
      const closeBrace = processed.indexOf('}');
      if (closeBrace !== -1) {
        inAccDescr = false;
        const hadContent = accDescrHasContent || hasNonWsInRange(processed, 0, closeBrace);
        accDescrHasContent = false;
        if (!hadContent) {
          validStatementLines.add(accDescrOpenLine);
          const tail = processed.slice(closeBrace + 1);
          if (tail.trim().length === 0) {
            validStatementLines.add(lineNumber);
          } else if (!parseQuadrantSlice(tail, lineNumber, colOffset + closeBrace + 1, i)) {
            valid = false;
          }
        } else {
          const afterCheck = checkQuadrantAccDescrAfterClose(processed, closeBrace);
          if (!afterCheck.ok) {
            firstError ??= { line: lineNumber, col: colOffset + afterCheck.errorPos + 1 };
            valid = false;
          } else {
            validStatementLines.add(accDescrOpenLine);
            if (afterCheck.resumePos >= processed.length) {
              validStatementLines.add(lineNumber);
            } else if (
              !parseQuadrantSlice(
                processed.slice(afterCheck.resumePos),
                lineNumber,
                colOffset + afterCheck.resumePos,
                i
              )
            ) {
              valid = false;
            }
          }
        }
      } else if (!accDescrHasContent && hasNonWsInRange(processed, 0, processed.length)) {
        accDescrHasContent = true;
      }
      continue;
    }

    if (
      trimmedStart.startsWith('%%') &&
      !trimmedStart.startsWith('%%{') &&
      trimmedStart.length > 2
    ) {
      lineContexts[i].isComment = true;
      continue;
    }

    if (pendingAccValueOrigin) {
      if (trimmedStart.length === 0) {
        continue;
      }
      validStatementLines.add(pendingAccValueOrigin.line);
      if (pendingAccValueOrigin.colonLine !== undefined) {
        validStatementLines.add(pendingAccValueOrigin.colonLine);
      }
      validStatementLines.add(lineNumber);
      pendingAccValueOrigin = undefined;
      continue;
    }

    if (pendingAccColon) {
      if (trimmedStart.length === 0) {
        continue;
      }
      const pending = pendingAccColon;
      pendingAccColon = undefined;
      if (trimmedStart.startsWith(':')) {
        if (trimmedStart.slice(1).trim().length === 0) {
          pendingAccValueOrigin = { line: pending.line, colonLine: lineNumber };
          continue;
        }
        validStatementLines.add(pending.line);
        validStatementLines.add(lineNumber);
        continue;
      }
      if (pending.kind === 'accDescr' && trimmedStart.startsWith('{')) {
        lineContexts[i].inAccDescr = true;
        accDescrOpenLine = pending.line;
        const openIdx = processed.indexOf('{');
        const closeBrace = processed.indexOf('}', openIdx + 1);
        if (closeBrace !== -1) {
          const hadContent = hasNonWsInRange(processed, openIdx + 1, closeBrace);
          if (!hadContent) {
            validStatementLines.add(pending.line);
            const tail = processed.slice(closeBrace + 1);
            if (tail.trim().length === 0) {
              validStatementLines.add(lineNumber);
            } else if (!parseQuadrantSlice(tail, lineNumber, colOffset + closeBrace + 1, i)) {
              valid = false;
            }
          } else {
            const afterCheck = checkQuadrantAccDescrAfterClose(processed, closeBrace);
            if (!afterCheck.ok) {
              firstError ??= { line: lineNumber, col: colOffset + afterCheck.errorPos + 1 };
              valid = false;
            } else {
              validStatementLines.add(pending.line);
              if (afterCheck.resumePos >= processed.length) {
                validStatementLines.add(lineNumber);
              } else if (
                !parseQuadrantSlice(
                  processed.slice(afterCheck.resumePos),
                  lineNumber,
                  colOffset + afterCheck.resumePos,
                  i
                )
              ) {
                valid = false;
              }
            }
          }
        } else {
          inAccDescr = true;
          accDescrHasContent = hasNonWsInRange(processed, openIdx + 1, processed.length);
        }
        continue;
      }
      firstError ??= { line: pending.line, col: 1 };
      valid = false;
    }

    if (trimmedStart.startsWith('%%') && !trimmedStart.startsWith('%%{')) {
      lineContexts[i].isComment = true;
      continue;
    }

    if (trimmedStart.length === 0) {
      continue;
    }

    if (!parseQuadrantSlice(processed, lineNumber, colOffset, i)) {
      valid = false;
    }
  }

  if (!seenHeader) {
    valid = false;
  }
  if (pendingAccColon || pendingAccValueOrigin || pointCoordState.stage !== 'none') {
    valid = false;
  }
  if (inQuote) {
    unclosedQuoteLine = quoteOpenLine;
    valid = false;
  }
  if (inAccDescr) {
    unclosedAccDescrLine = accDescrOpenLine;
    valid = false;
  }

  return {
    headerIdx,
    lineContexts,
    pointCount,
    unclosedQuoteLine,
    unclosedAccDescrLine,
    firstError,
    validStatementLines,
    valid,
  };
};

/**
 * Single-pass O(N) Quadrant Chart structure scanner mirroring `quadrant.jison`,
 * `quadrantDb.parseStyles`, `normalizeHtmlTagQuotes`, and `cleanupComments`.
 */
export function scanQuadrantStructure(
  rawLines: readonly string[],
  headerIdx: number
): QuadrantDiagramStructure {
  return scanQuadrantCore(rawLines, headerIdx);
}

/**
 * O(N) round-trip gate for single-line Quadrant Chart `Try:` suggestions. Replaces
 * `rawLines[lineNumber - 1]` with `candidateLine` and returns `true` iff the entire
 * Quadrant Chart lexes, parses, and passes `quadrantDb.parseStyles` cleanly.
 */
export function simulatePatchedQuadrant(
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidateLine: string
): boolean {
  if (lineNumber < 1 || lineNumber > rawLines.length) {
    return false;
  }
  return scanQuadrantCore(rawLines, headerIdx, lineNumber - 1, candidateLine).valid;
}

const formatQuadrantSuggestion = (
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidate: string | undefined
): string | undefined => {
  if (!candidate || candidate.length > MAX_SUGGESTION_LENGTH) {
    return undefined;
  }
  const trimmed = candidate.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  return simulatePatchedQuadrant(rawLines, headerIdx, lineNumber, candidate) ? trimmed : undefined;
};

const QUADRANT_NAMED_COLORS = new Map<string, string>([
  ['red', '#ff0000'],
  ['blue', '#0000ff'],
  ['green', '#008000'],
  ['black', '#000000'],
  ['white', '#ffffff'],
  ['orange', '#ffa500'],
  ['purple', '#800080'],
  ['yellow', '#ffff00'],
  ['gray', '#808080'],
  ['grey', '#808080'],
  ['pink', '#ffc0cb'],
  ['cyan', '#00ffff'],
  ['navy', '#000080'],
  ['teal', '#008080'],
  ['silver', '#c0c0c0'],
  ['gold', '#ffd700'],
]);

const QUADRANT_STYLE_PROPERTY_ALIASES = new Map<string, string>([
  ['color', 'color'],
  ['radius', 'radius'],
  ['stroke-color', 'stroke-color'],
  ['stroke-width', 'stroke-width'],
  ['fill', 'color'],
  ['background', 'color'],
  ['background-color', 'color'],
  ['bg', 'color'],
  ['stroke', 'stroke-color'],
  ['border', 'stroke-color'],
  ['border-color', 'stroke-color'],
  ['border-width', 'stroke-width'],
  ['linewidth', 'stroke-width'],
  ['line-width', 'stroke-width'],
  ['size', 'radius'],
  ['r', 'radius'],
  ['point-radius', 'radius'],
]);

const splitQuadrantFirstSemicolonOutsideQuotes = (
  text: string
): { stmtPart: string; semiRest: string } => {
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === '"') {
      inQuote = !inQuote;
      continue;
    }
    if (!inQuote && ch === ';') {
      return { stmtPart: text.slice(0, i), semiRest: text.slice(i) };
    }
  }
  return { stmtPart: text, semiRest: '' };
};

const splitQuadrantInlineComment = (line: string): { codePart: string; commentPart: string } => {
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (inQuote) {
      if (ch === '"') {
        inQuote = false;
      }
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      continue;
    }
    if (line.startsWith('%%{', i)) {
      const closeDir = line.indexOf('}%%', i + 3);
      if (closeDir !== -1) {
        i = closeDir + 2;
        continue;
      }
      break;
    }
    if (line.startsWith('%%', i)) {
      return { codePart: line.slice(0, i), commentPart: line.slice(i) };
    }
  }
  return { codePart: line, commentPart: '' };
};

const scanQuadrantLineForFullwidth = (
  rawLines: readonly string[],
  line: string,
  lineNumber: number,
  headerIdx: number,
  structure: QuadrantDiagramStructure,
  allowInsideAccDescr = false
): DiagnosticMistakeMatch | undefined => {
  if (!allowInsideAccDescr && structure.validStatementLines.has(lineNumber)) {
    return undefined;
  }
  const ctx = structure.lineContexts[lineNumber - 1];
  if (ctx?.isComment || ctx?.inDirective || ctx?.inQuote) {
    return undefined;
  }

  const { prefix, rest: trimmed } = splitLeadingInlineDirectives(line);
  if (trimmed.length === 0) {
    return undefined;
  }

  // Case A: Unclosed `accDescr {` where full-width `｝` was meant to close the block
  if (ctx?.inAccDescr || structure.unclosedAccDescrLine === lineNumber) {
    if (structure.unclosedAccDescrLine === undefined) {
      return undefined;
    }
    const trimmedRight = trimmed.trimEnd();
    if (trimmedRight === '｝') {
      const col = prefix.length + 1;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: col,
        hint: "Full-width '｝' cannot close an 'accDescr {' block. Use ASCII '}' instead.",
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, `${prefix}}`),
      };
    }
    const singleLineAcc = /^(accdescr[\t ]*{)(.*)(｝)([\t ]*)$/i.exec(trimmed);
    if (singleLineAcc) {
      const body = singleLineAcc[2];
      if (
        !body.includes('}') &&
        countCharOccurrences(body, '｛') === countCharOccurrences(body, '｝')
      ) {
        const col = prefix.length + singleLineAcc[1].length + body.length + 1;
        const candidate = `${prefix}${singleLineAcc[1]}${body}}${singleLineAcc[4]}`;
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: col,
          hint: "Full-width '｝' cannot close an 'accDescr {' block. Use ASCII '}' instead.",
          suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, candidate),
        };
      }
    }
    if (
      ctx?.inAccDescr &&
      trimmedRight.endsWith('｝') &&
      countCharOccurrences(trimmedRight, '｝') > countCharOccurrences(trimmedRight, '｛')
    ) {
      const col = prefix.length + trimmedRight.length;
      const candidate = `${prefix}${trimmedRight.slice(0, -1)}}`;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: col,
        hint: "Full-width '｝' cannot close an 'accDescr {' block. Use ASCII '}' instead.",
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
    return undefined;
  }

  // Case B: Failing `quadrantChart` header line with full-width punctuation
  if (lineNumber === headerIdx + 1) {
    const headerFullMark = /^(quadrantChart)([\t ]*)([，：；])(.*)$/.exec(trimmed);
    if (headerFullMark) {
      const badChar = headerFullMark[3];
      const badCol = prefix.length + headerFullMark[1].length + headerFullMark[2].length + 1;
      const tail = headerFullMark[4].trim();
      const tailIsComment = tail.startsWith('%%') && !tail.startsWith('%%{');
      const candidate =
        tail.length === 0 || tailIsComment
          ? `${prefix}quadrantChart${tail.length > 0 ? ` ${tail}` : ''}`
          : undefined;
      return {
        code: 'FULLWIDTH_PUNCTUATION',
        line: lineNumber,
        column: badCol,
        hint: `Full-width '${badChar}' is not allowed on the 'quadrantChart' header line. Remove '${badChar}'.`,
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
  }

  // Case C: `accTitle：` / `accDescr：` / `accDescr｛`
  const accColon = /^(acctitle|accdescr)([\t ]*)(：)(.*)$/i.exec(trimmed);
  if (accColon) {
    const col = prefix.length + accColon[1].length + accColon[2].length + 1;
    const candidate = `${prefix}${accColon[1]}${accColon[2]}:${accColon[4]}`;
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: col,
      hint: `Full-width '：' is not allowed after '${accColon[1]}'. Use ASCII ':' instead.`,
      suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }
  const accOpen = /^(accdescr)([\t ]*)(｛)(.*)$/i.exec(trimmed);
  if (accOpen) {
    const col = prefix.length + accOpen[1].length + accOpen[2].length + 1;
    let tail = accOpen[4];
    const trimmedTail = tail.trimEnd();
    if (
      trimmedTail.endsWith('｝') &&
      countCharOccurrences(trimmedTail, '｝') > countCharOccurrences(trimmedTail, '｛')
    ) {
      tail = `${trimmedTail.slice(0, -1)}}`;
    }
    const candidate = `${prefix}${accOpen[1]}${accOpen[2]}{${tail}`;
    return {
      code: 'FULLWIDTH_PUNCTUATION',
      line: lineNumber,
      column: col,
      hint: "Full-width '｛' cannot open an 'accDescr' block. Use ASCII '{' instead.",
      suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, candidate),
    };
  }

  // `title` consumes everything to EOL verbatim; never flag Chinese punctuation inside titles.
  if (matchXyWordAt(trimmed, 0, 'title')) {
    return undefined;
  }

  // Case D: Unified strictly-O(L) outside-ASCII-quotes scan for structural full-width tokens.
  // Never flags Chinese `（`/`）` or prose `，` — Mermaid `quadrantChart` natively allows
  // `UNICODE_TEXT` in titles, axis labels, quadrant labels, and point names!
  const issues: { column: number; token: string; ascii: string }[] = [];
  let totalIssues = 0;
  let hasNonCurlyQuoteHit = false;
  let hasCurlyQuoteHit = false;
  const replacements: { idx: number; len: number; replacement: string; isCurlyQuote: boolean }[] =
    [];
  const recordHit = (idx: number, token: string, ascii: string, replacement = ascii): void => {
    totalIssues++;
    const isCurlyQuote = token === '“' || token === '”';
    if (isCurlyQuote) {
      hasCurlyQuoteHit = true;
    } else {
      hasNonCurlyQuoteHit = true;
    }
    if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
      issues.push({ column: prefix.length + idx + 1, token, ascii });
    }
    replacements.push({ idx, len: token.length, replacement, isCurlyQuote });
  };

  let inAsciiQuote = false;
  let inFullwidthQuote = false;
  let inBracket = false;
  let afterCoordsOrClassDef = false;
  let scanStart = 0;
  const lastAsciiQuote = trimmed.lastIndexOf('"');

  // Check leading `classDef：` (`quadrant-1：`/`x-axis：`/`y-axis：` lex validly as `UNICODE_TEXT` in live Jison!)
  const kwFullColon = /^(classdef)([\t ]*)(：)/i.exec(trimmed);
  if (kwFullColon) {
    const colonIdx = kwFullColon[1].length + kwFullColon[2].length;
    const nextCh = trimmed.charAt(colonIdx + 1);
    const rep =
      kwFullColon[2].length > 0 || nextCh.length === 0 || isPieHorizontalWs(nextCh) ? '' : ' ';
    recordHit(colonIdx, '：', ' ', rep);
    scanStart = colonIdx + 1;
    afterCoordsOrClassDef = true;
  } else {
    const classDefLead = /^classdef[\t ]+\S+[\t ]+/i.exec(trimmed);
    if (classDefLead) {
      afterCoordsOrClassDef = true;
      scanStart = classDefLead[0].length;
    }
  }

  for (let i = scanStart; i < trimmed.length; i++) {
    const ch = trimmed.charAt(i);
    if (inAsciiQuote) {
      if (ch === '"') {
        inAsciiQuote = false;
      } else if (ch === '”' && i > lastAsciiQuote) {
        recordHit(i, '”', '"');
        inAsciiQuote = false;
      }
      continue;
    }
    if (inFullwidthQuote) {
      if (ch === '”') {
        recordHit(i, '”', '"');
        inFullwidthQuote = false;
      }
      continue;
    }
    if (trimmed.startsWith('%%{', i)) {
      const closeDir = trimmed.indexOf('}%%', i + 3);
      if (closeDir !== -1) {
        i = closeDir + 2;
        continue;
      }
      break;
    }
    if (trimmed.startsWith('%%', i)) {
      break;
    }
    if (ch === '"') {
      inAsciiQuote = true;
      continue;
    }
    if (ch === '“') {
      recordHit(i, '“', '"');
      inFullwidthQuote = true;
      continue;
    }
    if (ch === '”') {
      recordHit(i, '”', '"');
      continue;
    }
    if (ch === ';') {
      afterCoordsOrClassDef = false;
      continue;
    }
    if (ch === '[') {
      inBracket = true;
      continue;
    }
    if (ch === ']') {
      inBracket = false;
      afterCoordsOrClassDef = true;
      continue;
    }
    if (ch === '【' || ch === '［') {
      inBracket = true;
      recordHit(i, ch, '[');
      continue;
    }
    if (ch === '】' || ch === '］') {
      inBracket = false;
      afterCoordsOrClassDef = true;
      const gluedComment = trimmed.startsWith('%%', i + 1) && !trimmed.startsWith('%%{', i + 1);
      recordHit(i, ch, ']', gluedComment ? '] ' : ']');
      continue;
    }
    if (ch === '：' && !inBracket) {
      if (trimmed.startsWith('：：：', i)) {
        // Full-width class selector `：：：cls1`
        let scan = i + 3;
        while (scan < trimmed.length && isXyWordChar(trimmed.charCodeAt(scan))) {
          scan++;
        }
        if (scan > i + 3) {
          recordHit(i, '：：：', ':::');
          i += 2;
          continue;
        }
      }
      if (afterCoordsOrClassDef) {
        const nextCh = trimmed.charAt(i + 1);
        const rep = nextCh.length > 0 && !isPieHorizontalWs(nextCh) ? ': ' : ':';
        recordHit(i, '：', ':', rep);
        continue;
      }
      // Point delimiter `：` immediately before `[`/`【`/`［` (with optional horizontal whitespace)
      let look = i + 1;
      while (look < trimmed.length && isPieHorizontalWs(trimmed.charAt(look))) {
        look++;
      }
      const nextTok = trimmed.charAt(look);
      if (nextTok === '[' || nextTok === '【' || nextTok === '［') {
        const rep = look === i + 1 ? ': ' : ':';
        recordHit(i, '：', ':', rep);
        continue;
      }
    }
    if (ch === '，' && (inBracket || afterCoordsOrClassDef)) {
      const nextCh = trimmed.charAt(i + 1);
      const rep = nextCh.length > 0 && !isPieHorizontalWs(nextCh) ? ', ' : ',';
      recordHit(i, '，', ',', rep);
      continue;
    }
    if (ch === '；' && !inBracket) {
      let prevIdx = i - 1;
      while (prevIdx >= scanStart && isPieHorizontalWs(trimmed.charAt(prevIdx))) {
        prevIdx--;
      }
      const prevCh = prevIdx >= scanStart ? trimmed.charAt(prevIdx) : '';
      if (
        afterCoordsOrClassDef ||
        prevCh === ']' ||
        prevCh === '】' ||
        prevCh === '］' ||
        prevCh === '"' ||
        prevCh === '”'
      ) {
        recordHit(i, '；', ';');
        afterCoordsOrClassDef = false;
      }
      continue;
    }
    if (ch === '—' && !inBracket && !afterCoordsOrClassDef) {
      if (trimmed.startsWith('——>', i)) {
        recordHit(i, '——>', '-->');
        i += 2;
        continue;
      }
      if (trimmed.startsWith('—>', i)) {
        recordHit(i, '—>', '-->');
        i += 1;
        continue;
      }
    }
  }

  if (issues.length === 0) {
    return undefined;
  }

  const buildRebuiltCandidate = (includeCurlyQuotes: boolean): string | undefined => {
    if (line.length > MAX_SUGGESTION_LENGTH) {
      return undefined;
    }
    let rebuilt = '';
    let copiedFrom = 0;
    for (const r of replacements) {
      if (!includeCurlyQuotes && r.isCurlyQuote) {
        continue;
      }
      rebuilt += trimmed.slice(copiedFrom, r.idx) + r.replacement;
      copiedFrom = r.idx + r.len;
    }
    rebuilt += trimmed.slice(copiedFrom);
    return `${prefix}${rebuilt}`;
  };

  let suggestion = formatQuadrantSuggestion(
    rawLines,
    headerIdx,
    lineNumber,
    buildRebuiltCandidate(true)
  );
  // Valid CJK curly quotes `“`/`”` are native `UNICODE_TEXT` in `quadrantChart`:
  // 1) If curly quotes are the only full-width hits and replacing them does not fix the diagram,
  //    yield to Step 7 (e.g. `项目“核心”: [1.0, 0.5]` -> `QUADRANT_INVALID_COORD`).
  // 2) If non-curly structural full-width tokens are also present and keeping curly quotes as
  //    `UNICODE_TEXT` fixes the diagram (e.g. `项目“核心”：【0.8，0.9】`), prefer the valid patch.
  if (!hasNonCurlyQuoteHit && suggestion === undefined) {
    return undefined;
  }
  let effectiveIssues = issues;
  let effectiveTotal = totalIssues;
  if (hasNonCurlyQuoteHit && hasCurlyQuoteHit && suggestion === undefined) {
    const noCurlySuggestion = formatQuadrantSuggestion(
      rawLines,
      headerIdx,
      lineNumber,
      buildRebuiltCandidate(false)
    );
    if (noCurlySuggestion !== undefined) {
      suggestion = noCurlySuggestion;
      effectiveIssues = issues.filter((issue) => issue.token !== '“' && issue.token !== '”');
      effectiveTotal = replacements.filter((r) => !r.isCurlyQuote).length;
    }
  }

  const issueLines = effectiveIssues.map(
    (issue) =>
      `  line ${lineNumber}, col ${issue.column}: full-width '${issue.token}' -> use '${issue.ascii}'`
  );
  if (effectiveTotal > effectiveIssues.length) {
    issueLines.push(
      `  ... and ${effectiveTotal - effectiveIssues.length} more on line ${lineNumber}`
    );
  }

  return {
    code: 'FULLWIDTH_PUNCTUATION',
    line: lineNumber,
    column: effectiveIssues[0]?.column ?? issues[0].column,
    hint: `Full-width punctuation detected outside quotes:\n${issueLines.join('\n')}`,
    suggestion,
  };
};

interface QuadrantStyleSegmentSpan {
  key: string;
  val: string;
  keyStart: number;
  keyEnd: number;
  valStart: number;
  valEnd: number;
}

const findQuadrantStyleSegment = (
  line: string,
  searchStart: number,
  targetKey: string,
  targetVal?: string
): QuadrantStyleSegmentSpan | undefined => {
  const { codePart } = splitQuadrantInlineComment(line);
  let pos = Math.max(0, Math.min(searchStart, codePart.length));
  while (pos < codePart.length) {
    if (codePart.charAt(pos) === ';') {
      break;
    }
    let segEnd = pos;
    while (
      segEnd < codePart.length &&
      codePart.charAt(segEnd) !== ',' &&
      codePart.charAt(segEnd) !== ';'
    ) {
      segEnd++;
    }
    let trimStart = pos;
    while (trimStart < segEnd && isPieHorizontalWs(codePart.charAt(trimStart))) {
      trimStart++;
    }
    let trimEnd = segEnd;
    while (trimEnd > trimStart && isPieHorizontalWs(codePart.charAt(trimEnd - 1))) {
      trimEnd--;
    }
    const colonIdx = codePart.indexOf(':', trimStart);
    if (colonIdx !== -1 && colonIdx < trimEnd) {
      let keyEnd = colonIdx;
      while (keyEnd > trimStart && isPieHorizontalWs(codePart.charAt(keyEnd - 1))) {
        keyEnd--;
      }
      const key = codePart.slice(trimStart, keyEnd);
      let valStart = colonIdx + 1;
      while (valStart < trimEnd && isPieHorizontalWs(codePart.charAt(valStart))) {
        valStart++;
      }
      const secondColon = codePart.indexOf(':', valStart);
      let valEnd = secondColon !== -1 && secondColon < trimEnd ? secondColon : trimEnd;
      while (valEnd > valStart && isPieHorizontalWs(codePart.charAt(valEnd - 1))) {
        valEnd--;
      }
      const val = codePart.slice(valStart, valEnd);
      if (key === targetKey && (targetVal === undefined || val === targetVal)) {
        return { key, val, keyStart: trimStart, keyEnd, valStart, valEnd };
      }
    } else {
      const key = codePart.slice(trimStart, trimEnd);
      if (key === targetKey && targetVal === undefined) {
        return {
          key,
          val: '',
          keyStart: trimStart,
          keyEnd: trimEnd,
          valStart: trimEnd,
          valEnd: trimEnd,
        };
      }
    }
    pos = segEnd + 1;
  }
  return undefined;
};

const detectQuadrantDomainErrors = (
  message: string,
  rawLines: readonly string[],
  baseLine: number,
  baseColumn: number,
  headerIdx: number,
  _structure: QuadrantDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  const lineNumber = Math.max(headerIdx + 1, Math.min(baseLine, rawLines.length));
  const rawLine = rawLines[lineNumber - 1] ?? '';
  const searchStart = Math.max(0, baseColumn - 1);

  // 1. `InvalidStyleError`: `value for <style> <val> is invalid, please use a valid <type>`
  const invalidStyleMatch =
    /^value for (radius|color|stroke-color|stroke-width) (.*?) is invalid, please use a valid (number|hex code|number of pixels \(eg\. 10px\))$/i.exec(
      message.trim()
    );
  if (invalidStyleMatch) {
    const styleKey = invalidStyleMatch[1].toLowerCase();
    const badVal = invalidStyleMatch[2];
    const span =
      findQuadrantStyleSegment(rawLine, searchStart, styleKey, badVal) ??
      findQuadrantStyleSegment(rawLine, 0, styleKey, badVal);
    const col = span ? span.valStart + 1 : baseColumn;

    if (styleKey === 'stroke-width') {
      if (/^\d+$/.test(badVal)) {
        const candidate = span
          ? `${rawLine.slice(0, span.valStart)}${badVal}px${rawLine.slice(span.valEnd)}`
          : undefined;
        return {
          code: 'QUADRANT_INVALID_STYLE',
          line: lineNumber,
          column: col,
          hint: `Quadrant Chart 'stroke-width' requires a pixel unit suffix (for example, 'stroke-width: ${truncateHintExcerpt(badVal, 32)}px').`,
          suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, candidate),
        };
      }
      return {
        code: 'QUADRANT_INVALID_STYLE',
        line: lineNumber,
        column: col,
        hint: `Invalid 'stroke-width' value '${truncateHintExcerpt(badVal, 32)}'. Use an integer pixel size such as '2px' or '10px'.`,
      };
    }

    if (styleKey === 'radius') {
      const pxMatch = /^(\d+)px$/i.exec(badVal);
      if (pxMatch) {
        const candidate = span
          ? `${rawLine.slice(0, span.valStart)}${pxMatch[1]}${rawLine.slice(span.valEnd)}`
          : undefined;
        return {
          code: 'QUADRANT_INVALID_STYLE',
          line: lineNumber,
          column: col,
          hint: `Quadrant Chart 'radius' must be a plain integer without units (use '${truncateHintExcerpt(pxMatch[1], 32)}' instead of '${truncateHintExcerpt(badVal, 32)}').`,
          suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, candidate),
        };
      }
      return {
        code: 'QUADRANT_INVALID_STYLE',
        line: lineNumber,
        column: col,
        hint: `Invalid 'radius' value '${truncateHintExcerpt(badVal, 32)}'. Use a plain non-negative integer (for example, 'radius: 10').`,
      };
    }

    // `color` or `stroke-color`
    const mappedHex = QUADRANT_NAMED_COLORS.get(badVal.toLowerCase());
    if (mappedHex) {
      const candidate = span
        ? `${rawLine.slice(0, span.valStart)}${mappedHex}${rawLine.slice(span.valEnd)}`
        : undefined;
      return {
        code: 'QUADRANT_INVALID_STYLE',
        line: lineNumber,
        column: col,
        hint: `Quadrant Chart '${styleKey}' requires a 3- or 6-digit hex color code (named color '${truncateHintExcerpt(badVal, 32)}' is not supported; use '${mappedHex}').`,
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
    return {
      code: 'QUADRANT_INVALID_STYLE',
      line: lineNumber,
      column: col,
      hint: `Invalid '${styleKey}' value '${truncateHintExcerpt(badVal, 32)}'. Use a 3- or 6-digit hex color code (for example, '#ff0000' or '#f00').`,
    };
  }

  // 2. Unsupported style key: `style named <key> is not supported.`
  const unsupportedMatch = /^style named (.*?) is not supported\.$/i.exec(message.trim());
  if (unsupportedMatch) {
    const badKey = unsupportedMatch[1];
    if (badKey.trim().length === 0) {
      const trimmedLine = rawLine.trimEnd();
      const candidate = trimmedLine.length < rawLine.length ? trimmedLine : undefined;
      return {
        code: 'QUADRANT_INVALID_STYLE',
        line: lineNumber,
        column: Math.max(1, trimmedLine.length + 1),
        hint: "Unexpected trailing tab or empty style entry after point coordinates. Remove trailing whitespace or provide a valid style ('radius', 'color', 'stroke-color', 'stroke-width').",
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
    const span =
      findQuadrantStyleSegment(rawLine, searchStart, badKey) ??
      findQuadrantStyleSegment(rawLine, 0, badKey);
    const col = span ? span.keyStart + 1 : baseColumn;
    const mappedKey = QUADRANT_STYLE_PROPERTY_ALIASES.get(badKey.toLowerCase());
    if (mappedKey) {
      const candidate = span
        ? `${rawLine.slice(0, span.keyStart)}${mappedKey}${rawLine.slice(span.keyEnd)}`
        : undefined;
      return {
        code: 'QUADRANT_INVALID_STYLE',
        line: lineNumber,
        column: col,
        hint: `Quadrant Chart style property '${truncateHintExcerpt(badKey, 32)}' is not supported. Use '${mappedKey}' instead (supported properties: radius, color, stroke-color, stroke-width).`,
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNumber, candidate),
      };
    }
    return {
      code: 'QUADRANT_INVALID_STYLE',
      line: lineNumber,
      column: col,
      hint: `Quadrant Chart style property '${truncateHintExcerpt(badKey, 32)}' is not supported. Supported properties are: radius, color, stroke-color, stroke-width.`,
    };
  }

  return undefined;
};

const formatNormalizedQuadrantPercent = (val: number): string => {
  if (val <= 0) {
    return '0';
  }
  if (val >= 100) {
    return '1';
  }
  return String(Number((val / 100).toFixed(4)));
};

const hasQuadrantUnquotedSpecialOrReserved = (segment: string): boolean => {
  const trimmed = segment.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith('"`') && trimmed.endsWith('`"') && trimmed.length >= 4)
  ) {
    return false;
  }
  // Leading `-` is invalid as the first token of `text`
  if (trimmed.startsWith('-')) {
    return true;
  }
  let pos = 0;
  while (pos < trimmed.length) {
    const ch = trimmed.charAt(pos);
    const code = trimmed.charCodeAt(pos);
    if (isPieHorizontalWs(ch) || ch === '-') {
      pos++;
      continue;
    }
    if (isXyAlphaChar(code)) {
      if (isQuadrantReservedKwAt(trimmed, pos)) {
        return true;
      }
      while (pos < trimmed.length && isXyAlphaChar(trimmed.charCodeAt(pos))) {
        pos++;
      }
      continue;
    }
    if (!isQuadrantAlphaNumStart(ch, code)) {
      return true;
    }
    pos++;
  }
  return false;
};

const detectQuadrantSyntaxMistakes = (
  rawLines: readonly string[],
  baseLine: number,
  headerIdx: number,
  structure: QuadrantDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  // P0a: Unclosed `accDescr {` (check for distant full-width `｝` first)
  if (structure.unclosedAccDescrLine !== undefined) {
    for (let idx = structure.unclosedAccDescrLine - 1; idx < rawLines.length; idx++) {
      const hit = scanQuadrantLineForFullwidth(
        rawLines,
        rawLines[idx],
        idx + 1,
        headerIdx,
        structure,
        true
      );
      if (hit) {
        return hit;
      }
    }
    const openLine = rawLines[structure.unclosedAccDescrLine - 1] ?? '';
    const braceIdx = openLine.indexOf('{');
    return {
      code: 'QUADRANT_UNCLOSED_ACCDESCR',
      line: structure.unclosedAccDescrLine,
      column: braceIdx !== -1 ? braceIdx + 1 : 1,
      hint: "Unclosed 'accDescr {' block. Add a matching closing '}' on its own line.",
    };
  }

  // P0b: Unclosed double-quoted or markdown string
  if (structure.unclosedQuoteLine !== undefined) {
    const qLineNum = structure.unclosedQuoteLine;
    const qLine = rawLines[qLineNum - 1] ?? '';
    const { codePart, commentPart } = splitQuadrantInlineComment(qLine);
    const openIdx = codePart.indexOf('"');
    const isMd = openIdx !== -1 && codePart.charAt(openIdx + 1) === '`';
    const closeTok = isMd ? '`"' : '"';
    const trimmedCode = codePart.trimEnd();
    const candidate = `${trimmedCode}${closeTok}${commentPart.length > 0 ? ` ${commentPart}` : ''}`;
    return {
      code: 'QUADRANT_UNCLOSED_STRING',
      line: qLineNum,
      column: openIdx !== -1 ? openIdx + 1 : 1,
      hint: isMd
        ? "Unclosed markdown string starting with '\"`'. Add a matching closing '`\"'."
        : "Unclosed quoted string in quadrantChart. Add a matching closing '\"'.",
      suggestion: formatQuadrantSuggestion(rawLines, headerIdx, qLineNum, candidate),
    };
  }

  // P1: Header line mistakes on `headerIdx`
  const headerLineRaw = rawLines[headerIdx] ?? '';
  if (!structure.validStatementLines.has(headerIdx + 1)) {
    const { prefix: headerPrefix, rest: headerTrim } = splitLeadingInlineDirectives(headerLineRaw);
    const { codePart: hCode, commentPart: hComment } = splitQuadrantInlineComment(headerTrim);
    const hTrimmed = hCode.trimEnd();
    const commentSuffix = hComment.length > 0 ? ` ${hComment}` : '';
    const headerDirMatch = /^quadrantchart([\t ]+)(td|tb|bt|lr|rl)\b(.*)$/i.exec(hTrimmed);
    if (headerDirMatch) {
      const col = headerPrefix.length + 'quadrantChart'.length + headerDirMatch[1].length + 1;
      const candidate =
        headerDirMatch[3].trim().length === 0
          ? `${headerPrefix}quadrantChart${commentSuffix}`
          : undefined;
      return {
        code: 'QUADRANT_HEADER_SYNTAX',
        line: headerIdx + 1,
        column: col,
        hint: `Quadrant Chart does not take a direction keyword like '${headerDirMatch[2]}' on the 'quadrantChart' header line. Write 'quadrantChart' on its own line.`,
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, headerIdx + 1, candidate),
      };
    }
    const headerColonMatch = /^quadrantChart([\t ]*):(.*)$/.exec(hTrimmed);
    if (headerColonMatch) {
      const col = headerPrefix.length + 'quadrantChart'.length + headerColonMatch[1].length + 1;
      const candidate =
        headerColonMatch[2].trim().length === 0
          ? `${headerPrefix}quadrantChart${commentSuffix}`
          : undefined;
      return {
        code: 'QUADRANT_HEADER_SYNTAX',
        line: headerIdx + 1,
        column: col,
        hint: "Remove ':' from the 'quadrantChart' header line.",
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, headerIdx + 1, candidate),
      };
    }
    const headerSuffixMatch = /^quadrantChart([\w-]+)(.*)$/.exec(hTrimmed);
    if (headerSuffixMatch) {
      const col = headerPrefix.length + 'quadrantChart'.length + 1;
      const candidate =
        headerSuffixMatch[2].trim().length === 0
          ? `${headerPrefix}quadrantChart${commentSuffix}`
          : undefined;
      return {
        code: 'QUADRANT_HEADER_SYNTAX',
        line: headerIdx + 1,
        column: col,
        hint: `Invalid quadrantChart header '${truncateHintExcerpt(hTrimmed, 32)}'. Write 'quadrantChart' on its own line.`,
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, headerIdx + 1, candidate),
      };
    }
  }

  // Build ordered unique candidate line numbers (1-based) prioritizing parser baseLine & scanner firstError
  const candidateLines: number[] = [];
  const pushCandidate = (ln: number | undefined): void => {
    if (
      ln !== undefined &&
      ln >= headerIdx + 1 &&
      ln <= rawLines.length &&
      !candidateLines.includes(ln)
    ) {
      candidateLines.push(ln);
    }
  };
  pushCandidate(baseLine);
  pushCandidate(structure.firstError?.line);
  pushCandidate(baseLine - 1);
  pushCandidate(baseLine + 1);

  for (const lineNum of candidateLines) {
    if (structure.validStatementLines.has(lineNum)) {
      continue;
    }
    const ctx = structure.lineContexts[lineNum - 1];
    if (ctx?.isComment || ctx?.inDirective || ctx?.inAccDescr || ctx?.inQuote) {
      continue;
    }
    const rawLine = rawLines[lineNum - 1] ?? '';
    const { prefix, rest: trimmed } = splitLeadingInlineDirectives(rawLine);
    if (trimmed.length === 0) {
      continue;
    }
    const { codePart, commentPart } = splitQuadrantInlineComment(trimmed);
    const codeTrimmed = codePart.trimEnd();
    const commentSuffix = commentPart.length > 0 ? ` ${commentPart}` : '';

    // P1b: Duplicate `quadrantChart` inside the body
    if (lineNum > headerIdx + 1 && matchAsciiCaseInsensitiveAt(codeTrimmed, 0, 'quadrantchart')) {
      return {
        code: 'QUADRANT_HEADER_SYNTAX',
        line: lineNum,
        column: prefix.length + 1,
        hint: "Duplicate 'quadrantChart' header inside the diagram body. Declare 'quadrantChart' only once at the top.",
      };
    }

    // P7 (early safe check): `//` or `#` comment line
    if (codeTrimmed.startsWith('//') || codeTrimmed.startsWith('#')) {
      const tok = codeTrimmed.startsWith('//') ? '//' : '#';
      const rest = codeTrimmed.slice(tok.length);
      const candidate = `${prefix}%%${rest}${commentPart}`;
      return {
        code: 'QUADRANT_COMMENT_SYNTAX',
        line: lineNum,
        column: prefix.length + 1,
        hint: `Quadrant Chart comments must start with '%%' (not '${tok}').`,
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }

    // P5a: Stray colon after `quadrant-1..4` / `x-axis` / `y-axis`
    const strayColonMatch = /^(quadrant-[1-4]|x-axis|y-axis)([\t ]*):(.*)$/i.exec(codeTrimmed);
    if (strayColonMatch) {
      const kw = strayColonMatch[1];
      const colonCol = prefix.length + kw.length + strayColonMatch[2].length + 1;
      const afterColon = strayColonMatch[3].trimStart();
      const candidate =
        afterColon.length > 0 ? `${prefix}${kw} ${afterColon}${commentSuffix}` : undefined;
      return {
        code: 'QUADRANT_STRAY_COLON',
        line: lineNum,
        column: colonCol,
        hint: `Remove ':' after '${kw}' — quadrantChart uses a space, not a colon (for example, '${kw} ${truncateHintExcerpt(afterColon || 'Label', 32)}').`,
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }

    // P4a: Bare `x-axis` / `y-axis` or tab after `x-axis` / `y-axis` / `quadrant-1..4` / `-->`
    const bareAxisMatch = /^(x-axis|y-axis)$/i.exec(codeTrimmed);
    if (bareAxisMatch) {
      return {
        code: 'QUADRANT_AXIS_ARROW',
        line: lineNum,
        column: prefix.length + 1,
        hint: `Quadrant Chart '${bareAxisMatch[1]}' requires at least one label (for example, '${bareAxisMatch[1]} Low --> High').`,
      };
    }
    const tabAfterKwMatch = /^(x-axis|y-axis|quadrant-[1-4])(\t+)(.+)$/i.exec(codeTrimmed);
    if (tabAfterKwMatch) {
      const col = prefix.length + tabAfterKwMatch[1].length + 1;
      const candidate = `${prefix}${tabAfterKwMatch[1]} ${tabAfterKwMatch[3]}${commentSuffix}`;
      return {
        code: 'QUADRANT_AXIS_ARROW',
        line: lineNum,
        column: col,
        hint: `Use ASCII spaces (not tabs) after '${tabAfterKwMatch[1]}' in quadrantChart.`,
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }

    // P4b: Axis delimiter mistakes (`->`, `=>`, `~>`, `<->`, tab after `--+>`)
    if (
      (matchAsciiCaseInsensitiveAt(codeTrimmed, 0, 'x-axis') ||
        matchAsciiCaseInsensitiveAt(codeTrimmed, 0, 'y-axis')) &&
      codeTrimmed.charAt(6) === ' '
    ) {
      // Scan outside ASCII quotes (stopping at `;`) for `--+>[ ]*\t+` or wrong arrow operators
      let inQ = false;
      for (let i = 7; i < codeTrimmed.length; i++) {
        const ch = codeTrimmed.charAt(i);
        if (ch === '"') {
          inQ = !inQ;
          continue;
        }
        if (inQ) {
          continue;
        }
        if (ch === ';') {
          break;
        }
        if (codeTrimmed.startsWith('--', i)) {
          let end = i + 2;
          while (end < codeTrimmed.length && codeTrimmed.charAt(end) === '-') {
            end++;
          }
          if (codeTrimmed.charAt(end) === '>') {
            let spEnd = end + 1;
            while (spEnd < codeTrimmed.length && codeTrimmed.charAt(spEnd) === ' ') {
              spEnd++;
            }
            if (codeTrimmed.charAt(spEnd) === '\t') {
              let wsEnd = spEnd + 1;
              while (wsEnd < codeTrimmed.length && isPieHorizontalWs(codeTrimmed.charAt(wsEnd))) {
                wsEnd++;
              }
              const tailAfterTab = codeTrimmed.slice(wsEnd);
              const candidate = `${prefix}${codeTrimmed.slice(0, end + 1)}${tailAfterTab.length > 0 ? ` ${tailAfterTab}` : ''}${commentSuffix}`;
              return {
                code: 'QUADRANT_AXIS_ARROW',
                line: lineNum,
                column: prefix.length + spEnd + 1,
                hint: "Use ASCII spaces (not tabs) after '-->' in quadrantChart axis labels.",
                suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
              };
            }
            i = end;
            continue;
          }
        }
        let badTok: string | undefined;
        if (codeTrimmed.startsWith('<->', i)) {
          badTok = '<->';
        } else if (
          codeTrimmed.startsWith('->', i) &&
          !(i > 0 && codeTrimmed.charAt(i - 1) === '-')
        ) {
          badTok = '->';
        } else if (codeTrimmed.startsWith('=>', i)) {
          badTok = '=>';
        } else if (codeTrimmed.startsWith('~>', i)) {
          badTok = '~>';
        }
        if (badTok) {
          const leftRaw = codeTrimmed.slice(0, i);
          const rightRaw = codeTrimmed.slice(i + badTok.length);
          const leftNeedsSpace =
            leftRaw.length > 0 && !isPieHorizontalWs(leftRaw.charAt(leftRaw.length - 1));
          const rightNeedsSpace = rightRaw.length > 0 && !isPieHorizontalWs(rightRaw.charAt(0));
          const replacement = `${leftNeedsSpace ? ' ' : ''}-->${rightNeedsSpace ? ' ' : ''}`;
          const candidate = `${prefix}${leftRaw}${replacement}${rightRaw}${commentSuffix}`;
          return {
            code: 'QUADRANT_AXIS_ARROW',
            line: lineNum,
            column: prefix.length + i + 1,
            hint: `Quadrant Chart axis labels must be separated by '-->' (not '${badTok}').`,
            suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
      }

      // Check unquoted special chars or reserved keywords inside axis label(s) (preserving `; ...`)
      const axisKw = codeTrimmed.slice(0, 6);
      const { stmtPart: rest, semiRest: axisSemiRest } = splitQuadrantFirstSemicolonOutsideQuotes(
        codeTrimmed.slice(7)
      );
      let delimStart = -1;
      let delimEnd = -1;
      let inDelimQ = false;
      for (let i = 0; i < rest.length; i++) {
        const ch = rest.charAt(i);
        if (ch === '"') {
          inDelimQ = !inDelimQ;
          continue;
        }
        if (inDelimQ) {
          continue;
        }
        if (rest.startsWith('--', i)) {
          let end = i + 2;
          while (end < rest.length && rest.charAt(end) === '-') {
            end++;
          }
          if (rest.charAt(end) === '>') {
            delimStart = i;
            delimEnd = end + 1;
            break;
          }
        }
      }
      if (delimStart !== -1) {
        const leftPart = rest.slice(0, delimStart).trim();
        const rightPart = rest.slice(delimEnd).trim();
        const leftBad = hasQuadrantUnquotedSpecialOrReserved(leftPart);
        const rightBad = hasQuadrantUnquotedSpecialOrReserved(rightPart);
        if (leftBad || rightBad) {
          const fixedLeft = leftBad ? `"${leftPart}"` : leftPart;
          const fixedRight = rightBad ? `"${rightPart}"` : rightPart;
          const candidate = `${prefix}${axisKw} ${fixedLeft} ${rest.slice(delimStart, delimEnd)} ${fixedRight}${axisSemiRest}${commentSuffix}`;
          const badCol = leftBad
            ? prefix.length + 8
            : prefix.length + 7 + delimEnd + (rest.slice(delimEnd).length - rightPart.length) + 1;
          return {
            code: 'QUADRANT_UNQUOTED_TEXT',
            line: lineNum,
            column: badCol,
            hint: "Axis labels containing special characters (such as '(', ')', ':') or reserved keywords must be wrapped in double quotes.",
            suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
      } else if (hasQuadrantUnquotedSpecialOrReserved(rest)) {
        const candidate = `${prefix}${axisKw} "${rest.trim()}"${axisSemiRest}${commentSuffix}`;
        return {
          code: 'QUADRANT_UNQUOTED_TEXT',
          line: lineNum,
          column: prefix.length + 8,
          hint: "Axis labels containing special characters (such as '(', ')', ':') or reserved keywords must be wrapped in double quotes.",
          suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }

    // P5b: Quadrant section header mistakes (`quadrant-5`, `quadrant 1`, bare `quadrant-1`, unquoted special chars)
    const bareQuadMatch = /^(quadrant-[1-4])$/i.exec(codeTrimmed);
    if (bareQuadMatch) {
      return {
        code: 'QUADRANT_SECTION_SYNTAX',
        line: lineNum,
        column: prefix.length + 1,
        hint: `Quadrant label '${bareQuadMatch[1]}' requires text (for example, '${bareQuadMatch[1]} High Priority').`,
      };
    }
    const badQuadNumMatch = /^(quadrant-)([05-9]|\d{2,})(?=[\t ]|$)/i.exec(codeTrimmed);
    if (badQuadNumMatch && !codeTrimmed.includes(': [')) {
      return {
        code: 'QUADRANT_SECTION_SYNTAX',
        line: lineNum,
        column: prefix.length + 1,
        hint: `Quadrant Chart only has four quadrants: 'quadrant-1' through 'quadrant-4' ('${truncateHintExcerpt(badQuadNumMatch[0], 32)}' is invalid).`,
      };
    }
    const missingHyphenQuadMatch = /^(quadrant(?:[\t ]+|_)?([1-4]))([\t ]+)(.+)$/i.exec(
      codeTrimmed
    );
    if (
      missingHyphenQuadMatch &&
      !matchAsciiCaseInsensitiveAt(codeTrimmed, 0, 'quadrant-') &&
      !codeTrimmed.includes('[')
    ) {
      const candidate = `${prefix}quadrant-${missingHyphenQuadMatch[2]} ${missingHyphenQuadMatch[4]}${commentSuffix}`;
      return {
        code: 'QUADRANT_SECTION_SYNTAX',
        line: lineNum,
        column: prefix.length + 1,
        hint: `Use a hyphen in quadrant labels: 'quadrant-${missingHyphenQuadMatch[2]}' instead of '${missingHyphenQuadMatch[1]}'.`,
        suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }
    if (
      matchAsciiCaseInsensitiveAt(codeTrimmed, 0, 'quadrant-') &&
      codeTrimmed.charAt(9) >= '1' &&
      codeTrimmed.charAt(9) <= '4' &&
      codeTrimmed.charAt(10) === ' '
    ) {
      const qKw = codeTrimmed.slice(0, 10);
      const { stmtPart: qRest, semiRest: qSemiRest } = splitQuadrantFirstSemicolonOutsideQuotes(
        codeTrimmed.slice(11)
      );
      const qLabel = qRest.trim();
      if (hasQuadrantUnquotedSpecialOrReserved(qLabel)) {
        const candidate = `${prefix}${qKw} "${qLabel}"${qSemiRest}${commentSuffix}`;
        return {
          code: 'QUADRANT_UNQUOTED_TEXT',
          line: lineNum,
          column: prefix.length + 12,
          hint: "Quadrant labels containing special characters (such as '(', ')', ':') or reserved keywords must be wrapped in double quotes.",
          suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }

    // P3a: `classDef` syntax mistakes (bare `classDef cls1`, double space, underscore in id, trailing comma)
    if (matchXyWordAt(codeTrimmed, 0, 'classdef')) {
      const doubleSpaceCd = /^(classdef)([\t ]{2,})(\S+)([\t ]+)(.+)$/i.exec(codeTrimmed);
      if (doubleSpaceCd) {
        const candidate = `${prefix}${doubleSpaceCd[1]} ${doubleSpaceCd[3]} ${doubleSpaceCd[5]}${commentSuffix}`;
        return {
          code: 'QUADRANT_POINT_SYNTAX',
          line: lineNum,
          column: prefix.length + doubleSpaceCd[1].length + 1,
          hint: "Use a single space between 'classDef' and the class name in quadrantChart.",
          suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
      const underscoreCd = /^(classdef[\t ])([\w-]*_[\w-]*)([\t ]+)(.+)$/i.exec(codeTrimmed);
      if (underscoreCd) {
        const fixedId = underscoreCd[2].replaceAll('_', '');
        const candidate =
          fixedId.length > 0
            ? `${prefix}${underscoreCd[1]}${fixedId}${underscoreCd[3]}${underscoreCd[4]}${commentSuffix}`
            : undefined;
        return {
          code: 'QUADRANT_POINT_SYNTAX',
          line: lineNum,
          column: prefix.length + underscoreCd[1].length + underscoreCd[2].indexOf('_') + 1,
          hint: `Underscore '_' is not allowed in 'classDef' names ('${truncateHintExcerpt(underscoreCd[2], 32)}') in quadrantChart. Use letters or digits instead.`,
          suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
      const bareCd = /^classdef[\t ]+(\S+)$/i.exec(codeTrimmed);
      if (bareCd) {
        return {
          code: 'QUADRANT_POINT_SYNTAX',
          line: lineNum,
          column: prefix.length + 1,
          hint: `A 'classDef' declaration requires at least one style property (for example, 'classDef ${truncateHintExcerpt(bareCd[1], 32)} color: #ff0000').`,
        };
      }
      if (codeTrimmed.endsWith(',')) {
        const candidate = `${prefix}${codeTrimmed.slice(0, -1).trimEnd()}${commentSuffix}`;
        return {
          code: 'QUADRANT_POINT_SYNTAX',
          line: lineNum,
          column: prefix.length + codeTrimmed.length,
          hint: "Remove the trailing ',' after the last style property.",
          suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }

    // P2 & P3: Point line analysis (find `:` + `[` or missing `:` before `[` or `: (...)` outside quotes)
    let inQ = false;
    let firstBracketIdx = -1;
    let closeBracketIdx = -1;
    let colonBeforeBracketIdx = -1;
    let tripleColonIdx = -1;
    for (let i = 0; i < codeTrimmed.length; i++) {
      const ch = codeTrimmed.charAt(i);
      if (ch === '"') {
        inQ = !inQ;
        continue;
      }
      if (inQ) {
        continue;
      }
      if (tripleColonIdx === -1 && codeTrimmed.startsWith(':::', i)) {
        tripleColonIdx = i;
        i += 2;
        continue;
      }
      if (firstBracketIdx === -1 && ch === '[') {
        firstBracketIdx = i;
        // Check if preceded by `:` (skipping horizontal ws)
        let back = i - 1;
        while (back >= 0 && isPieHorizontalWs(codeTrimmed.charAt(back))) {
          back--;
        }
        if (back >= 0 && codeTrimmed.charAt(back) === ':') {
          colonBeforeBracketIdx = back;
        }
        continue;
      }
      if (firstBracketIdx !== -1 && closeBracketIdx === -1 && ch === ']') {
        closeBracketIdx = i;
        break;
      }
    }

    // P3b: Hyphen or invalid character in `:::className` (`Campaign A:::cls-1: [0.5, 0.5]`)
    if (tripleColonIdx !== -1 && colonBeforeBracketIdx > tripleColonIdx) {
      const clsRaw = codeTrimmed.slice(tripleColonIdx + 3, colonBeforeBracketIdx).trim();
      const badCharIdx = clsRaw.search(/\W/);
      if (badCharIdx !== -1) {
        const fixedCls = clsRaw.replaceAll('-', '_').replaceAll(/\W+/g, '');
        const candidate =
          fixedCls.length > 0
            ? `${prefix}${codeTrimmed.slice(0, tripleColonIdx + 3)}${fixedCls}${codeTrimmed.slice(colonBeforeBracketIdx)}${commentSuffix}`
            : undefined;
        return {
          code: 'QUADRANT_POINT_SYNTAX',
          line: lineNum,
          column: prefix.length + tripleColonIdx + 3 + badCharIdx + 1,
          hint: `Point class name '${truncateHintExcerpt(clsRaw, 32)}' contains invalid character '${clsRaw.charAt(badCharIdx)}'. Point ':::' class names only allow letters, digits, and '_'.`,
          suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }

    // P2: Point has `: [...]` -> validate coordinate syntax/range, unclosed `[`, trailing style comma, or unquoted label
    if (firstBracketIdx !== -1 && colonBeforeBracketIdx !== -1) {
      if (closeBracketIdx === -1) {
        const afterOpen = codeTrimmed.slice(firstBracketIdx + 1).trim();
        if (afterOpen.includes(',')) {
          const candidate = `${prefix}${codeTrimmed}]${commentSuffix}`;
          return {
            code: 'QUADRANT_POINT_SYNTAX',
            line: lineNum,
            column: prefix.length + firstBracketIdx + 1,
            hint: "Unclosed '[' in point coordinates. Add a closing ']'.",
            suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
      } else {
        const inner = codeTrimmed.slice(firstBracketIdx + 1, closeBracketIdx);
        const innerTrim = inner.trim();
        if (innerTrim.length === 0) {
          return {
            code: 'QUADRANT_INVALID_COORD',
            line: lineNum,
            column: prefix.length + firstBracketIdx + 1,
            hint: "Point coordinates cannot be empty. Provide two numbers between 0 and 1 (for example, '[0.5, 0.5]').",
          };
        }
        const rawParts = inner.split(',');
        if (rawParts.length !== 2) {
          return {
            code: 'QUADRANT_INVALID_COORD',
            line: lineNum,
            column: prefix.length + firstBracketIdx + 2,
            hint: `Quadrant Chart points require exactly two coordinates '[x, y]' between 0 and 1 (found ${rawParts.length}).`,
          };
        }

        const xPart = rawParts[0].trim();
        const yPart = rawParts[1].trim();
        const xOffset = firstBracketIdx + 1 + rawParts[0].indexOf(xPart);
        const commaPosInInner = inner.indexOf(',');
        const yOffset = firstBracketIdx + 1 + commaPosInInner + 1 + rawParts[1].indexOf(yPart);
        const isExactValidCoord = (s: string): boolean =>
          s === '0' || s === '1' || /^0\.\d+$/.test(s);

        if (!isExactValidCoord(xPart) || !isExactValidCoord(yPart)) {
          // Helper to patch `[x, y]` in place
          const makeCoordCandidate = (nx: string, ny: string): string =>
            `${prefix}${codeTrimmed.slice(0, firstBracketIdx + 1)}${nx}, ${ny}${codeTrimmed.slice(closeBracketIdx)}${commentSuffix}`;

          // Check quick syntax-only normalizations first (`1.0` -> `1`, `.5` -> `0.5`, `01` -> `1`)
          const normalizeSimpleCoord = (
            s: string
          ):
            | { fixed: string; kind: 'one-decimal' | 'leading-dot' | 'leading-zero' }
            | undefined => {
            if (/^1\.0+$/.test(s)) {
              return { fixed: '1', kind: 'one-decimal' };
            }
            const dotMatch = /^\.(\d+)$/.exec(s);
            if (dotMatch) {
              return { fixed: `0.${dotMatch[1]}`, kind: 'leading-dot' };
            }
            const zeroOneMatch = /^0+([01])$/.exec(s);
            if (zeroOneMatch) {
              return { fixed: zeroOneMatch[1], kind: 'leading-zero' };
            }
            const zeroFracMatch = /^0+(0\.\d+)$/.exec(s);
            if (zeroFracMatch) {
              return { fixed: zeroFracMatch[1], kind: 'leading-zero' };
            }
            return undefined;
          };

          const xNorm = isExactValidCoord(xPart)
            ? { fixed: xPart, kind: undefined }
            : normalizeSimpleCoord(xPart);
          const yNorm = isExactValidCoord(yPart)
            ? { fixed: yPart, kind: undefined }
            : normalizeSimpleCoord(yPart);

          if (xNorm && yNorm) {
            const firstBadIsX = !isExactValidCoord(xPart);
            const badStr = truncateHintExcerpt(firstBadIsX ? xPart : yPart, 32);
            const fixedExcerpt = truncateHintExcerpt(firstBadIsX ? xNorm.fixed : yNorm.fixed, 32);
            const badKind = firstBadIsX ? xNorm.kind : yNorm.kind;
            const badCol = prefix.length + (firstBadIsX ? xOffset : yOffset) + 1;
            let hint: string;
            if (badKind === 'one-decimal') {
              hint = `Quadrant Chart rejects '${badStr}' (trailing decimals on 1). Use '1' instead of '${badStr}'.`;
            } else if (badKind === 'leading-dot') {
              hint = `Quadrant Chart requires a leading '0' before the decimal point. Use '0${badStr}' instead of '${badStr}'.`;
            } else {
              hint = `Quadrant Chart rejects leading zeros in '${badStr}'. Use '${fixedExcerpt}' instead.`;
            }
            return {
              code: 'QUADRANT_INVALID_COORD',
              line: lineNum,
              column: badCol,
              hint,
              suggestion: formatQuadrantSuggestion(
                rawLines,
                headerIdx,
                lineNum,
                makeCoordCandidate(xNorm.fixed, yNorm.fixed)
              ),
            };
          }

          // Check 0–100 percentage / scale coordinates (`[50, 80]`, `[50%, 80%]`, `[0.5, 50%]`, `[50, 80%]`)
          const pctNumRe = /^(\d+(?:\.\d+)?)(%?)$/;
          const xm = pctNumRe.exec(xPart);
          const ym = pctNumRe.exec(yPart);
          if (xm && ym) {
            const xv = Number.parseFloat(xm[1]);
            const yv = Number.parseFloat(ym[1]);
            const xHasPct = xm[2] === '%';
            const yHasPct = ym[2] === '%';
            const xValid = isExactValidCoord(xPart);
            const yValid = isExactValidCoord(yPart);
            if (xv >= 0 && xv <= 100 && yv >= 0 && yv <= 100) {
              let nx: string | undefined;
              let ny: string | undefined;
              if (xHasPct || yHasPct) {
                nx = xHasPct
                  ? formatNormalizedQuadrantPercent(xv)
                  : xValid
                    ? xPart
                    : xv >= 2
                      ? formatNormalizedQuadrantPercent(xv)
                      : undefined;
                ny = yHasPct
                  ? formatNormalizedQuadrantPercent(yv)
                  : yValid
                    ? yPart
                    : yv >= 2
                      ? formatNormalizedQuadrantPercent(yv)
                      : undefined;
              } else if ((xv >= 2 || yv >= 2) && !(xv > 0 && xv < 1) && !(yv > 0 && yv < 1)) {
                nx = formatNormalizedQuadrantPercent(xv);
                ny = formatNormalizedQuadrantPercent(yv);
              }
              if (nx !== undefined && ny !== undefined) {
                const firstBadCol = prefix.length + (!xValid ? xOffset : yOffset) + 1;
                return {
                  code: 'QUADRANT_INVALID_COORD',
                  line: lineNum,
                  column: firstBadCol,
                  hint: `Quadrant Chart coordinates must be normalized between 0 and 1 (not 0–100 or percentages). Divide by 100 (for example, '[${nx}, ${ny}]').`,
                  suggestion: formatQuadrantSuggestion(
                    rawLines,
                    headerIdx,
                    lineNum,
                    makeCoordCandidate(nx, ny)
                  ),
                };
              }
            }
          }

          // General invalid coordinate (negative, > 1, or non-numeric)
          const firstBadIsX = !isExactValidCoord(xPart);
          const badStrRaw = firstBadIsX ? xPart : yPart;
          const badStr = truncateHintExcerpt(badStrRaw, 32);
          const badCol = prefix.length + (firstBadIsX ? xOffset : yOffset) + 1;
          const parsedNum = /^-?\d+(?:\.\d+)?$/.test(badStrRaw)
            ? Number.parseFloat(badStrRaw)
            : Number.NaN;
          let hint: string;
          if (Number.isFinite(parsedNum) && parsedNum < 0) {
            hint = `Quadrant Chart coordinate '${badStr}' is negative. Coordinates must be between 0 and 1 (for example, '0', '0.5', or '1').`;
          } else if (Number.isFinite(parsedNum) && parsedNum > 1) {
            hint = `Quadrant Chart coordinate '${badStr}' is outside the valid [0, 1] range. Use numbers between 0 and 1 (for example, '0', '0.5', or '1').`;
          } else {
            hint = `Quadrant Chart coordinate '${badStr}' must be a number between 0 and 1 (for example, '0', '0.5', or '1').`;
          }
          return {
            code: 'QUADRANT_INVALID_COORD',
            line: lineNum,
            column: badCol,
            hint,
          };
        }

        // Coords are valid — check trailing comma in inline point styles (`A: [0.5, 0.5] radius: 10,`)
        const afterCloseRaw = codeTrimmed.slice(closeBracketIdx + 1);
        if (afterCloseRaw.trimEnd().endsWith(',')) {
          const commaIdx = codeTrimmed.lastIndexOf(',');
          const candidate = `${prefix}${codeTrimmed.slice(0, commaIdx).trimEnd()}${commentSuffix}`;
          return {
            code: 'QUADRANT_POINT_SYNTAX',
            line: lineNum,
            column: prefix.length + commaIdx + 1,
            hint: "Remove the trailing ',' after the last point style property.",
            suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }

        // Coords are valid — check unquoted special characters or reserved keywords in point name
        const labelEndIdx =
          tripleColonIdx !== -1 && tripleColonIdx < colonBeforeBracketIdx
            ? tripleColonIdx
            : colonBeforeBracketIdx;
        const pointName = codeTrimmed.slice(0, labelEndIdx).trim();
        if (hasQuadrantUnquotedSpecialOrReserved(pointName)) {
          const candidate = `${prefix}"${pointName}"${codeTrimmed.slice(labelEndIdx)}${commentSuffix}`;
          return {
            code: 'QUADRANT_UNQUOTED_TEXT',
            line: lineNum,
            column: prefix.length + 1,
            hint: "Point names containing special characters (such as '(', ')', ':') or reserved keywords must be wrapped in double quotes.",
            suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
      }
    }

    // P3c: Missing `:` before `[x, y]` (`Campaign A [0.5, 0.5]`)
    if (firstBracketIdx > 0 && colonBeforeBracketIdx === -1 && closeBracketIdx > firstBracketIdx) {
      const beforeBracket = codeTrimmed.slice(0, firstBracketIdx).trimEnd();
      if (
        beforeBracket.length > 0 &&
        !matchAsciiCaseInsensitiveAt(beforeBracket, 0, 'x-axis') &&
        !matchAsciiCaseInsensitiveAt(beforeBracket, 0, 'y-axis') &&
        !matchAsciiCaseInsensitiveAt(beforeBracket, 0, 'quadrant-') &&
        !matchXyWordAt(beforeBracket, 0, 'title') &&
        !matchXyWordAt(beforeBracket, 0, 'classdef')
      ) {
        const candidate = `${prefix}${beforeBracket}: ${codeTrimmed.slice(firstBracketIdx)}${commentSuffix}`;
        return {
          code: 'QUADRANT_POINT_SYNTAX',
          line: lineNum,
          column: prefix.length + firstBracketIdx + 1,
          hint: "Missing ':' between point name and coordinates '[x, y]'.",
          suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }

    // P3d: Parentheses instead of square brackets for point coordinates (`Campaign A: (0.5, 0.5)`)
    // Linear outside-quotes scan avoids matching `: (a, b)` inside quoted strings and avoids backtracking.
    if (firstBracketIdx === -1) {
      let inParenQ = false;
      for (let i = 0; i < codeTrimmed.length; i++) {
        const ch = codeTrimmed.charAt(i);
        if (ch === '"') {
          inParenQ = !inParenQ;
          continue;
        }
        if (inParenQ) {
          continue;
        }
        if (ch === ';') {
          break;
        }
        if (codeTrimmed.startsWith(':::', i)) {
          i += 2;
          continue;
        }
        if (ch === ':' && i > 0) {
          let openIdx = i + 1;
          while (openIdx < codeTrimmed.length && isPieHorizontalWs(codeTrimmed.charAt(openIdx))) {
            openIdx++;
          }
          if (codeTrimmed.charAt(openIdx) === '(') {
            let closeIdx = -1;
            let hasComma = false;
            for (let scan = openIdx + 1; scan < codeTrimmed.length; scan++) {
              const sc = codeTrimmed.charAt(scan);
              if (sc === '(') {
                break;
              }
              if (sc === ',') {
                hasComma = true;
              } else if (sc === ')') {
                closeIdx = scan;
                break;
              }
            }
            if (closeIdx !== -1 && hasComma) {
              const candidate = `${prefix}${codeTrimmed.slice(0, openIdx)}[${codeTrimmed.slice(openIdx + 1, closeIdx)}]${codeTrimmed.slice(closeIdx + 1)}${commentSuffix}`;
              return {
                code: 'QUADRANT_POINT_SYNTAX',
                line: lineNum,
                column: prefix.length + openIdx + 1,
                hint: "Use square brackets '[x, y]' instead of parentheses '(x, y)' for point coordinates.",
                suggestion: formatQuadrantSuggestion(rawLines, headerIdx, lineNum, candidate),
              };
            }
          }
        }
      }
    }
  }

  return undefined;
};

// Linear O(N) equivalent of `sankeyUtils.ts` `prepareTextForParsing` without the O(L^2)
// unanchored `[^\S\n\r]+$` regex backtracking on 45K-space adversarial lines.
const prepareSankeyCleanedText = (text: string): string => text.replaceAll(/[\n\r]+/g, '\n').trim();

const buildSankeyEffectiveCleanedText = (
  rawLines: readonly string[],
  frontmatterLineOffset: number,
  cleanedText: string | undefined
): string => {
  if (cleanedText !== undefined) {
    return prepareSankeyCleanedText(cleanedText);
  }
  const safeStart = Math.max(0, Math.min(frontmatterLineOffset, rawLines.length));
  const out: string[] = [];
  let inDirective = false;
  for (let i = safeStart; i < rawLines.length; i++) {
    let line = rawLines[i];
    if (line.endsWith('\r')) {
      line = line.slice(0, -1);
    }
    let processed = line;
    if (inDirective) {
      const closeDir = line.indexOf('}%%');
      if (closeDir !== -1) {
        inDirective = false;
        const afterClose = line.slice(closeDir + 3);
        processed = afterClose.includes('%%{')
          ? stripInlineDirectivesLinear(afterClose)
          : afterClose;
      } else {
        out.push('');
        continue;
      }
    } else if (line.includes('%%{')) {
      const openDir = line.indexOf('%%{');
      const closeDir = line.indexOf('}%%', openDir + 3);
      if (closeDir === -1) {
        inDirective = true;
        processed = line.slice(0, openDir);
      } else {
        processed = stripInlineDirectivesLinear(line);
      }
    }
    const trimmedStart = processed.trimStart();
    // Exact `comments.ts:39-43` parity: strip full-line `%%` comments ONLY when length > 2
    if (
      trimmedStart.startsWith('%%') &&
      !trimmedStart.startsWith('%%{') &&
      trimmedStart.length > 2
    ) {
      continue;
    }
    out.push(processed);
  }
  return prepareSankeyCleanedText(out.join('\n'));
};

const isSankeyTextDataCode = (code: number): boolean =>
  code >= 0x20 && code <= 0x7e && code !== 0x22 && code !== 0x2c;

const matchSankeyEncodedEntityEnd = (str: string, pos: number): number => {
  if (str.charAt(pos) !== '#') {
    return -1;
  }
  let end = pos + 1;
  while (end < str.length && isXyWordChar(str.charCodeAt(end))) {
    end++;
  }
  if (end > pos + 1 && str.charAt(end) === ';') {
    return end + 1;
  }
  return -1;
};

const isSankeyHeaderExact = (text: string): boolean =>
  text === 'sankey' ||
  (text.length === 11 &&
    text.startsWith('sankey-') &&
    matchAsciiCaseInsensitiveAt(text, 7, 'beta'));

/**
 * Iterative O(V + E) 3-color DFS cycle finder mirroring `d3-sankey`'s DAG constraint
 * (`Error("circular link")`). Prototype-safe via `Map` and stack-overflow-safe on 50K chains.
 */
const findSankeyFirstCycle = (links: readonly SankeyLinkEntry[]): SankeyCycleInfo | undefined => {
  if (links.length === 0) {
    return undefined;
  }
  const adj = new Map<string, { target: string; line: number }[]>();
  const nodeOrder: string[] = [];
  const seenNode = new Set<string>();
  for (const link of links) {
    if (link.source === link.target) {
      return {
        backEdgeLine: link.line,
        source: link.source,
        target: link.target,
        path: [link.source, link.target],
      };
    }
    if (!seenNode.has(link.source)) {
      seenNode.add(link.source);
      nodeOrder.push(link.source);
    }
    if (!seenNode.has(link.target)) {
      seenNode.add(link.target);
      nodeOrder.push(link.target);
    }
    let edges = adj.get(link.source);
    if (!edges) {
      edges = [];
      adj.set(link.source, edges);
    }
    edges.push({ target: link.target, line: link.line });
  }

  // 1 = visiting (on active DFS stack), 2 = visited (finished)
  const color = new Map<string, 1 | 2>();
  const stack: { node: string; edgeIdx: number }[] = [];
  const stackNodes: string[] = [];
  const stackPos = new Map<string, number>();

  for (const startNode of nodeOrder) {
    if (color.has(startNode)) {
      continue;
    }
    color.set(startNode, 1);
    stackPos.set(startNode, 0);
    stackNodes.push(startNode);
    stack.push({ node: startNode, edgeIdx: 0 });

    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const edges = adj.get(top.node);
      if (!edges || top.edgeIdx >= edges.length) {
        stack.pop();
        stackNodes.pop();
        stackPos.delete(top.node);
        color.set(top.node, 2);
        continue;
      }
      const edge = edges[top.edgeIdx++];
      const nextColor = color.get(edge.target);
      if (nextColor === 1) {
        const cycleStartIdx = stackPos.get(edge.target) ?? 0;
        const path = [...stackNodes.slice(cycleStartIdx), edge.target];
        return {
          backEdgeLine: edge.line,
          source: top.node,
          target: edge.target,
          path,
        };
      }
      if (nextColor === undefined) {
        color.set(edge.target, 1);
        stackPos.set(edge.target, stackNodes.length);
        stackNodes.push(edge.target);
        stack.push({ node: edge.target, edgeIdx: 0 });
      }
    }
  }

  return undefined;
};

const scanSankeyCore = (
  rawLines: readonly string[],
  headerIdx: number,
  overrideLineIdx?: number,
  overrideLineText?: string
): SankeyDiagramStructure => {
  const lineContexts: SankeyLineContext[] = Array.from({ length: rawLines.length }, () => ({
    inDirective: false,
    hasInlineDirective: false,
    inQuote: false,
    isComment: false,
  }));
  const validStatementLines = new Set<number>();
  const links: SankeyLinkEntry[] = [];

  let valid = true;
  let seenHeader = false;
  let unclosedQuoteLine: number | undefined;
  let firstDisallowedChar: SankeyDiagramStructure['firstDisallowedChar'];
  let firstError: { line: number; col: number } | undefined;

  const safeStart = Math.max(0, Math.min(headerIdx, rawLines.length));

  // Pre-pass: strip `\r`, `%%{...}%%` directives, `normalizeHtmlTagQuotes`, and full-line `%%` comments
  // (length > 2) in strictly O(N) so we know `lastActiveIdx` to mirror `prepareTextForParsing().trim()`.
  const processedLines: (string | undefined)[] = Array.from({ length: rawLines.length });
  const colOffsets: number[] = Array.from({ length: rawLines.length }, () => 0);
  let inDirective = false;
  let lastActiveIdx = -1;

  for (let i = safeStart; i < rawLines.length; i++) {
    const rawLineInput =
      overrideLineIdx === i && overrideLineText !== undefined ? overrideLineText : rawLines[i];
    let rEnd = rawLineInput.length;
    while (rEnd > 0 && rawLineInput.charCodeAt(rEnd - 1) === 0x0d) {
      rEnd--;
    }
    const rawLine = rEnd === rawLineInput.length ? rawLineInput : rawLineInput.slice(0, rEnd);
    let processed = rawLine;
    let colOffset = 0;

    if (inDirective) {
      lineContexts[i].inDirective = true;
      const closeDir = rawLine.indexOf('}%%');
      if (closeDir !== -1) {
        inDirective = false;
        const afterClose = rawLine.slice(closeDir + 3);
        processed = afterClose.includes('%%{')
          ? stripInlineDirectivesLinear(afterClose)
          : afterClose;
        colOffset = closeDir + 3;
        if (processed.length === 0) {
          processedLines[i] = '';
          continue;
        }
        lineContexts[i].hasInlineDirective = true;
      } else {
        processedLines[i] = '';
        continue;
      }
    } else if (rawLine.includes('%%{')) {
      const openDir = rawLine.indexOf('%%{');
      const closeDir = rawLine.indexOf('}%%', openDir + 3);
      if (closeDir === -1) {
        inDirective = true;
        lineContexts[i].inDirective = true;
        processed = rawLine.slice(0, openDir);
        if (processed.length === 0) {
          processedLines[i] = '';
          continue;
        }
      } else {
        processed = stripInlineDirectivesLinear(rawLine);
        if (processed.length === 0) {
          lineContexts[i].inDirective = true;
          processedLines[i] = '';
          continue;
        }
        lineContexts[i].hasInlineDirective = true;
        colOffset = computeLeadingDirectiveColOffset(rawLine, processed);
      }
    }

    // Exact `comments.ts:39-43` parity: full-line `%%` stripped ONLY when trimmed length > 2
    const trimmedStart = processed.trimStart();
    if (
      trimmedStart.startsWith('%%') &&
      !trimmedStart.startsWith('%%{') &&
      trimmedStart.length > 2
    ) {
      lineContexts[i].isComment = true;
      processedLines[i] = undefined;
      continue;
    }

    if (processed.includes('<') && processed.includes('="')) {
      processed = normalizeHtmlTagQuotes(processed);
    }

    processedLines[i] = processed;
    colOffsets[i] = colOffset;
    if (processed.trim().length > 0) {
      lastActiveIdx = i;
    }
  }

  // Main CSV state machine mirroring compiled `sankey.jison` + `prepareTextForParsing`
  let inQuote = false;
  let quoteOpenLine = 0;
  let recordStartLine = 0;
  let activeFieldIdx: 0 | 1 | 2 = 0;
  let field0 = '';
  let field1 = '';
  let escapedHasChar = false;

  const recordDisallowed = (lineNum: number, col: number, str: string, pos: number): void => {
    if (firstDisallowedChar !== undefined) {
      return;
    }
    const ch = str.charAt(pos);
    const code = str.charCodeAt(pos);
    if (code === 0x09) {
      firstDisallowedChar = { line: lineNum, col, kind: 'tab', token: '\t' };
    } else if (code < 0x20 || code > 0x7e) {
      firstDisallowedChar = { line: lineNum, col, kind: 'non-ascii', token: ch };
    } else {
      const entityEnd = matchSankeyEncodedEntityEnd(str, pos);
      if (entityEnd !== -1) {
        firstDisallowedChar = {
          line: lineNum,
          col,
          kind: 'entity',
          token: str.slice(pos, entityEnd),
        };
      }
    }
  };

  const resetRecordState = (): void => {
    inQuote = false;
    activeFieldIdx = 0;
    field0 = '';
    field1 = '';
    escapedHasChar = false;
  };

  for (let i = safeStart; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    let processed = processedLines[i];
    if (processed === undefined) {
      // Stripped full-line `%%` comment
      continue;
    }
    const colOffset = colOffsets[i];

    // Trailing blank or whitespace-only lines after `lastActiveIdx` are stripped by `.trim()`
    if (lastActiveIdx !== -1 && i > lastActiveIdx) {
      continue;
    }

    // Apply `prepareTextForParsing` `.trim()` on the last active line
    if (i === lastActiveIdx) {
      processed = processed.trimEnd();
    }

    if (!seenHeader) {
      // Leading empty lines before header collapse; strip leading whitespace (incl. BOM) on header
      if (processed.length === 0) {
        continue;
      }
      const trimmedLead = processed.replace(/^[^\S\n\r]+/, '');
      const leadShift = processed.length - trimmedLead.length;
      if (trimmedLead.length === 0) {
        // Leading whitespace-only lines before the header are stripped by `prepareTextForParsing().trim()`
        continue;
      }
      if (!isSankeyHeaderExact(trimmedLead)) {
        firstError ??= { line: lineNumber, col: colOffset + leadShift + 1 };
        valid = false;
        // Still mark seenHeader if line starts with `sankey` so body lines get scanned for diagnostics
        if (/^sankey\b/i.test(trimmedLead)) {
          seenHeader = true;
        }
        continue;
      }
      seenHeader = true;
      validStatementLines.add(lineNumber);
      continue;
    }

    // Truly empty lines (`""`) collapse via `replaceAll(/[\n\r]+/g, '\n')`
    if (processed.length === 0) {
      if (inQuote) {
        lineContexts[i].inQuote = true;
      }
      continue;
    }

    if (inQuote) {
      lineContexts[i].inQuote = true;
    } else {
      recordStartLine = lineNumber;
      activeFieldIdx = 0;
      field0 = '';
      field1 = '';
      escapedHasChar = false;
    }

    let pos = 0;
    let lineFailed = false;

    while (!lineFailed) {
      if (inQuote) {
        // Inside `<escaped_text>`: `({TEXTDATA}|{COMMA}|{CR}|{LF}|{DQUOTE}{DQUOTE})*`
        let closedQuote = false;
        while (pos < processed.length) {
          const ch = processed.charAt(pos);
          const code = processed.charCodeAt(pos);
          if (ch === '"') {
            if (processed.charAt(pos + 1) === '"') {
              escapedHasChar = true;
              if (activeFieldIdx === 0) {
                field0 += '"';
              } else if (activeFieldIdx === 1) {
                field1 += '"';
              }
              pos += 2;
              continue;
            }
            // Unescaped `"` closes `<escaped_text>`
            if (!escapedHasChar) {
              firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
              lineFailed = true;
              break;
            }
            inQuote = false;
            pos++;
            closedQuote = true;
            break;
          }
          if (ch === '#' && matchSankeyEncodedEntityEnd(processed, pos) !== -1) {
            recordDisallowed(lineNumber, colOffset + pos + 1, processed, pos);
            firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
            lineFailed = true;
            break;
          }
          if (ch === ',' || isSankeyTextDataCode(code)) {
            escapedHasChar = true;
            if (activeFieldIdx === 0) {
              field0 += ch;
            } else if (activeFieldIdx === 1) {
              field1 += ch;
            }
            pos++;
            continue;
          }
          recordDisallowed(lineNumber, colOffset + pos + 1, processed, pos);
          firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
          lineFailed = true;
          break;
        }
        if (lineFailed) {
          break;
        }
        if (!closedQuote) {
          // Multi-line `<escaped_text>` continues across `\n`
          escapedHasChar = true;
          if (activeFieldIdx === 0) {
            field0 += '\n';
          } else if (activeFieldIdx === 1) {
            field1 += '\n';
          }
          break;
        }
        // Quoted field just closed: must be followed by `,` (field 0/1) or EOL (field 2)
        if (activeFieldIdx < 2) {
          if (pos >= processed.length || processed.charAt(pos) !== ',') {
            firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
            lineFailed = true;
            break;
          }
          pos++;
          activeFieldIdx = activeFieldIdx === 0 ? 1 : 2;
          continue;
        }
        if (pos !== processed.length) {
          firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
          lineFailed = true;
          break;
        }
        // Complete 3-column CSV record
        links.push({ source: field0.trim(), target: field1.trim(), line: recordStartLine });
        for (let ln = recordStartLine; ln <= lineNumber; ln++) {
          validStatementLines.add(ln);
        }
        resetRecordState();
        break;
      }

      // Not inside quote: start of field `activeFieldIdx`
      if (pos >= processed.length) {
        firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
        lineFailed = true;
        break;
      }
      if (processed.charAt(pos) === '"') {
        inQuote = true;
        quoteOpenLine = lineNumber;
        escapedHasChar = false;
        pos++;
        continue;
      }
      // Unquoted `non_escaped`: 1+ `TEXTDATA` chars
      const fieldStart = pos;
      while (pos < processed.length && processed.charAt(pos) !== ',') {
        const ch = processed.charAt(pos);
        const code = processed.charCodeAt(pos);
        if (ch === '#' && matchSankeyEncodedEntityEnd(processed, pos) !== -1) {
          recordDisallowed(lineNumber, colOffset + pos + 1, processed, pos);
          firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
          lineFailed = true;
          break;
        }
        if (!isSankeyTextDataCode(code)) {
          recordDisallowed(lineNumber, colOffset + pos + 1, processed, pos);
          firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
          lineFailed = true;
          break;
        }
        pos++;
      }
      if (lineFailed) {
        break;
      }
      if (pos === fieldStart) {
        // Empty unquoted field (e.g. `,B,10` or `A,,10`)
        firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
        lineFailed = true;
        break;
      }
      if (activeFieldIdx === 0) {
        field0 = processed.slice(fieldStart, pos);
      } else if (activeFieldIdx === 1) {
        field1 = processed.slice(fieldStart, pos);
      }
      if (activeFieldIdx < 2) {
        if (pos >= processed.length || processed.charAt(pos) !== ',') {
          firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
          lineFailed = true;
          break;
        }
        pos++;
        activeFieldIdx = activeFieldIdx === 0 ? 1 : 2;
        continue;
      }
      if (pos !== processed.length) {
        // Extra comma (4th column)
        firstError ??= { line: lineNumber, col: colOffset + pos + 1 };
        lineFailed = true;
        break;
      }
      links.push({ source: field0.trim(), target: field1.trim(), line: recordStartLine });
      for (let ln = recordStartLine; ln <= lineNumber; ln++) {
        validStatementLines.add(ln);
      }
      resetRecordState();
      break;
    }

    if (lineFailed) {
      valid = false;
      resetRecordState();
    }
  }

  if (!seenHeader || links.length === 0) {
    valid = false;
  }
  if (inQuote) {
    unclosedQuoteLine = quoteOpenLine;
    valid = false;
  }

  const firstCycle = findSankeyFirstCycle(links);

  return {
    headerIdx,
    lineContexts,
    links,
    firstCycle,
    unclosedQuoteLine,
    firstDisallowedChar,
    firstError,
    validStatementLines,
    valid,
  };
};

/**
 * Single-pass O(N) Sankey CSV structure & O(V+E) cycle scanner mirroring `sankey.jison`,
 * `sankeyUtils.ts` (`prepareTextForParsing`), `comments.ts`, `normalizeHtmlTagQuotes`,
 * `encodeEntities`, and `d3-sankey`'s DAG cycle constraint.
 */
export function scanSankeyStructure(
  rawLines: readonly string[],
  headerIdx: number
): SankeyDiagramStructure {
  return scanSankeyCore(rawLines, headerIdx);
}

/**
 * O(N) round-trip gate for single-line Sankey `Try:` suggestions. Replaces
 * `rawLines[lineNumber - 1]` with `candidateLine` and returns `true` iff the entire
 * Sankey diagram lexes and parses cleanly (and is acyclic when `requireAcyclic` is `true`).
 */
export function simulatePatchedSankey(
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidateLine: string,
  requireAcyclic = false
): boolean {
  if (lineNumber < 1 || lineNumber > rawLines.length) {
    return false;
  }
  const result = scanSankeyCore(rawLines, headerIdx, lineNumber - 1, candidateLine);
  return result.valid && (!requireAcyclic || result.firstCycle === undefined);
}

const formatSankeySuggestion = (
  rawLines: readonly string[],
  headerIdx: number,
  lineNumber: number,
  candidate: string | undefined,
  requireAcyclic = false
): string | undefined => {
  if (!candidate) {
    return undefined;
  }
  const trimmed = candidate.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SUGGESTION_LENGTH) {
    return undefined;
  }
  return simulatePatchedSankey(rawLines, headerIdx, lineNumber, trimmed, requireAcyclic)
    ? trimmed
    : undefined;
};

const isSankeySingleRowValid = (candidate: string | undefined): boolean =>
  candidate !== undefined && scanSankeyCore(['sankey-beta', candidate], 0).valid;

const SANKEY_FULLWIDTH_MAP = new Map<string, string>([
  ['，', ','],
  ['；', ';'],
  ['：', ':'],
  ['（', '('],
  ['）', ')'],
  ['【', '['],
  ['】', ']'],
  ['［', '['],
  ['］', ']'],
  ['．', '.'],
  ['－', '-'],
  ['　', ' '],
]);

const mapSankeyFullwidthChar = (ch: string, inAsciiQuote: boolean): string | undefined => {
  if (ch === '“' || ch === '”') {
    return inAsciiQuote ? '""' : '"';
  }
  const direct = SANKEY_FULLWIDTH_MAP.get(ch);
  if (direct !== undefined) {
    return direct;
  }
  const code = ch.charCodeAt(0);
  // Full-width ASCII digits (`０`-`９`), uppercase (`Ａ`-`Ｚ`), lowercase (`ａ`-`ｚ`)
  if (
    (code >= 0xff10 && code <= 0xff19) ||
    (code >= 0xff21 && code <= 0xff3a) ||
    (code >= 0xff41 && code <= 0xff5a)
  ) {
    return String.fromCharCode(code - 0xfee0);
  }
  return undefined;
};

const scanSankeyLineForFullwidth = (
  rawLines: readonly string[],
  line: string,
  lineNumber: number,
  headerIdx: number,
  structure: SankeyDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  if (structure.validStatementLines.has(lineNumber)) {
    return undefined;
  }
  const ctx = structure.lineContexts[lineNumber - 1];
  if (ctx?.isComment || ctx?.inDirective) {
    return undefined;
  }
  if (line.trim().length === 0) {
    return undefined;
  }

  // Case A: Failing Sankey header with full-width punctuation (`sankey-beta：`, `sankey；`, `sankey-beta，`)
  if (lineNumber === headerIdx + 1) {
    const { prefix, rest: trimmed } = splitLeadingInlineDirectives(line);
    const headerFull = /^(sankey(?:-beta)?)([\t ]*)([，：；])[\t ]*$/i.exec(trimmed);
    if (headerFull?.[1].startsWith('sankey')) {
      const badChar = headerFull[3];
      const badCol = prefix.length + headerFull[1].length + headerFull[2].length + 1;
      const candidate = `${prefix}${headerFull[1]}`;
      if (scanSankeyCore([candidate, 'A,B,10'], 0).valid) {
        return {
          code: 'FULLWIDTH_PUNCTUATION',
          line: lineNumber,
          column: badCol,
          hint: `Full-width '${badChar}' is not allowed on the '${headerFull[1]}' header line. Remove '${badChar}'.`,
          suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNumber, candidate),
        };
      }
    }
  }

  // Case B: Strictly O(L) scan skipping inline `%%{...}%%` directives (which natively allow CJK!).
  // Gated strictly by `simulatePatchedSankey` so rows with remaining non-ASCII CJK text (`能源，发电，10`)
  // or structural errors (`A,B，C,10`, `A——>B,10`) yield cleanly to Step 7 root-cause diagnostics.
  const issues: { column: number; token: string; ascii: string }[] = [];
  let totalIssues = 0;
  const replacements: { idx: number; len: number; replacement: string }[] = [];
  let inAsciiQuote = ctx?.inQuote ?? false;

  for (let i = 0; i < line.length; i++) {
    if (line.startsWith('%%{', i)) {
      const closeDir = line.indexOf('}%%', i + 3);
      if (closeDir !== -1) {
        i = closeDir + 2;
        continue;
      }
      break;
    }
    const ch = line.charAt(i);
    if (ch === '"') {
      if (inAsciiQuote && line.charAt(i + 1) === '"') {
        i++;
        continue;
      }
      inAsciiQuote = !inAsciiQuote;
      continue;
    }
    const mapped = mapSankeyFullwidthChar(ch, inAsciiQuote);
    if (mapped !== undefined) {
      totalIssues++;
      if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
        issues.push({ column: i + 1, token: ch, ascii: mapped });
      }
      replacements.push({ idx: i, len: 1, replacement: mapped });
    }
  }

  if (issues.length === 0) {
    return undefined;
  }

  let candidate: string | undefined;
  if (line.length <= MAX_SUGGESTION_LENGTH) {
    let rebuilt = '';
    let copiedFrom = 0;
    for (const r of replacements) {
      rebuilt += line.slice(copiedFrom, r.idx) + r.replacement;
      copiedFrom = r.idx + r.len;
    }
    rebuilt += line.slice(copiedFrom);
    candidate = rebuilt;
  }

  const singleLineValid =
    lineNumber === headerIdx + 1
      ? candidate !== undefined && scanSankeyCore([candidate, 'A,B,10'], 0).valid
      : isSankeySingleRowValid(candidate);
  const suggestion = formatSankeySuggestion(rawLines, headerIdx, lineNumber, candidate);
  if (!singleLineValid && suggestion === undefined) {
    return undefined;
  }

  const issueLines = issues.map(
    (issue) =>
      `  line ${lineNumber}, col ${issue.column}: full-width '${issue.token}' -> use '${issue.ascii}'`
  );
  if (totalIssues > issues.length) {
    issueLines.push(`  ... and ${totalIssues - issues.length} more on line ${lineNumber}`);
  }

  return {
    code: 'FULLWIDTH_PUNCTUATION',
    line: lineNumber,
    column: issues[0].column,
    hint: `Full-width punctuation detected:\n${issueLines.join('\n')}`,
    suggestion,
  };
};

/**
 * Parses a single-line valid 3-column Sankey CSV record in strictly O(L) to locate the exact
 * character span of the 2nd field (`target`) so `SANKEY_CIRCULAR_LINK` can rename only the target
 * while preserving the source, numeric value, and any inline `%%{...}%%` directive.
 */
const buildSankeyCycleBreakCandidate = (line: string, targetName: string): string | undefined => {
  const commaIndices: number[] = [];
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    if (!inQ && line.startsWith('%%{', i)) {
      const closeDir = line.indexOf('}%%', i + 3);
      if (closeDir !== -1) {
        i = closeDir + 2;
        continue;
      }
      break;
    }
    const ch = line.charAt(i);
    if (ch === '"') {
      if (inQ && line.charAt(i + 1) === '"') {
        i++;
        continue;
      }
      inQ = !inQ;
      continue;
    }
    if (!inQ && ch === ',') {
      commaIndices.push(i);
    }
  }
  if (inQ || commaIndices.length !== 2) {
    return undefined;
  }
  const renamedRaw = targetName.length > 0 ? `${targetName} (return)` : 'return';
  const needsQuotes = renamedRaw.includes(',') || renamedRaw.includes('"');
  const formattedTarget = needsQuotes ? `"${renamedRaw.replaceAll('"', '""')}"` : renamedRaw;
  return `${line.slice(0, commaIndices[0] + 1)}${formattedTarget}${line.slice(commaIndices[1])}`;
};

const detectSankeyDomainErrors = (
  message: string,
  rawLines: readonly string[],
  headerIdx: number,
  structure: SankeyDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  // 1. `d3-sankey` cycle error: `Error("circular link")`
  if (/circular link/i.test(message)) {
    const cycle = structure.firstCycle;
    if (cycle) {
      const displayHops = cycle.path
        .slice(0, 6)
        .map((n) => truncateHintExcerpt(n || '(empty)', 24));
      const pathDisplay =
        cycle.path.length > 6 ? `${displayHops.join(' -> ')} -> ...` : displayHops.join(' -> ');
      const lineText = rawLines[cycle.backEdgeLine - 1] ?? '';
      const candidate = buildSankeyCycleBreakCandidate(lineText, cycle.target);
      const isSelfLoop = cycle.source === cycle.target;
      return {
        code: 'SANKEY_CIRCULAR_LINK',
        line: cycle.backEdgeLine,
        column: 1,
        hint: isSelfLoop
          ? `Self-loop detected ('${truncateHintExcerpt(cycle.source || '(empty)', 24)}' -> itself). Sankey diagrams must be acyclic (DAG) — rename the target node or remove this link.`
          : `Circular link detected (${pathDisplay}). Sankey diagrams must be acyclic (DAG) — rename the feedback target node or remove this cycle-closing link.`,
        suggestion: formatSankeySuggestion(
          rawLines,
          headerIdx,
          cycle.backEdgeLine,
          candidate,
          true
        ),
      };
    }
    return {
      code: 'SANKEY_CIRCULAR_LINK',
      line: headerIdx + 1,
      column: 1,
      hint: 'Circular link detected. Sankey diagrams must be acyclic (DAG) — break cycles by renaming feedback target nodes or removing cycle-closing links.',
    };
  }

  // 2. Invalid `config.sankey.nodeAlignment` runtime TypeError from `d3-sankey`
  if (
    structure.valid &&
    structure.firstCycle === undefined &&
    /cannot read properties of undefined \(reading 'length'\)/i.test(message)
  ) {
    let alignLine = headerIdx + 1;
    let alignCol = 1;
    for (const [i, rawLine] of rawLines.entries()) {
      const idx = rawLine.indexOf('nodeAlignment');
      if (idx !== -1) {
        alignLine = i + 1;
        alignCol = idx + 1;
        break;
      }
    }
    return {
      code: 'SANKEY_INVALID_ALIGNMENT',
      line: alignLine,
      column: alignCol,
      hint: "Invalid Sankey 'nodeAlignment' option. Supported values are: 'left', 'right', 'center', or 'justify'.",
    };
  }

  return undefined;
};

/**
 * Removes inline `%%{...}%%` directives while keeping an index map back to raw 0-based columns.
 */
const stripSankeyInlineDirectivesWithMap = (
  line: string
): { clean: string; rawIdxOf: number[] } => {
  let clean = '';
  const rawIdxOf: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line.startsWith('%%{', i)) {
      const closeDir = line.indexOf('}%%', i + 3);
      if (closeDir !== -1) {
        i = closeDir + 2;
        continue;
      }
      break;
    }
    clean += line.charAt(i);
    rawIdxOf.push(i);
  }
  return { clean, rawIdxOf };
};

/**
 * Strips spaces directly adjacent to `"` at CSV field boundaries (`^[ ]+"`, `,[ ]+"`, `"[ ]+,`, `"[ ]+$`)
 * outside inline `%%{...}%%` directives. Returns `{ patched, firstSpaceCol }` if any space was removed.
 */
const stripSankeySpacesAroundQuotes = (
  line: string
): { patched: string; firstSpaceCol: number } | undefined => {
  let out = '';
  let firstSpaceCol = -1;
  let i = 0;
  let inQ = false;
  let atFieldStart = true;

  while (i < line.length) {
    if (!inQ && line.startsWith('%%{', i)) {
      const closeDir = line.indexOf('}%%', i + 3);
      if (closeDir !== -1) {
        out += line.slice(i, closeDir + 3);
        i = closeDir + 3;
        continue;
      }
    }
    if (inQ) {
      const ch = line.charAt(i);
      if (ch === '"') {
        if (line.charAt(i + 1) === '"') {
          out += '""';
          i += 2;
          continue;
        }
        inQ = false;
        out += '"';
        i++;
        // Check for spaces immediately after closing `"` before `,`, `%%{`, or EOL
        let spEnd = i;
        while (spEnd < line.length && line.charAt(spEnd) === ' ') {
          spEnd++;
        }
        if (
          spEnd > i &&
          (spEnd >= line.length || line.charAt(spEnd) === ',' || line.startsWith('%%{', spEnd))
        ) {
          if (firstSpaceCol === -1) {
            firstSpaceCol = i + 1;
          }
          i = spEnd;
        }
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    if (atFieldStart && line.charAt(i) === ' ') {
      let spEnd = i;
      while (spEnd < line.length && line.charAt(spEnd) === ' ') {
        spEnd++;
      }
      if (line.charAt(spEnd) === '"') {
        if (firstSpaceCol === -1) {
          firstSpaceCol = i + 1;
        }
        i = spEnd;
        continue;
      }
      out += line.slice(i, spEnd);
      i = spEnd;
      atFieldStart = false;
      continue;
    }

    const ch = line.charAt(i);
    if (ch === '"' && atFieldStart) {
      inQ = true;
      atFieldStart = false;
      out += '"';
      i++;
      continue;
    }
    if (ch === ',') {
      atFieldStart = true;
      out += ',';
      i++;
      continue;
    }
    atFieldStart = false;
    out += ch;
    i++;
  }

  return firstSpaceCol !== -1 ? { patched: out, firstSpaceCol } : undefined;
};

const isValidSankeyQuotedField = (field: string): boolean => {
  if (field.length < 3 || !field.startsWith('"') || !field.endsWith('"')) {
    return false;
  }
  for (let i = 1; i < field.length - 1; i++) {
    if (field.charAt(i) === '"') {
      if (i + 1 < field.length - 1 && field.charAt(i + 1) === '"') {
        i++;
        continue;
      }
      return false;
    }
  }
  return true;
};

const tryFixSankeyInnerQuotes = (line: string): string | undefined => {
  if (line.includes('%%{')) {
    return undefined;
  }
  const parts = line.split(',');
  if (parts.length !== 3) {
    return undefined;
  }
  let changed = false;
  const fixed: string[] = [];
  for (const rawField of parts) {
    if (!rawField.includes('"') || isValidSankeyQuotedField(rawField)) {
      fixed.push(rawField);
      continue;
    }
    const trimmed = rawField.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 3) {
      // Unescaped inner quotes like `"Say "Hi""` -> `"Say ""Hi"""`
      const inner = trimmed.slice(1, -1);
      const escaped = inner.replaceAll('""', '"').replaceAll('"', '""');
      fixed.push(`"${escaped}"`);
      changed = true;
      continue;
    }
    if (!trimmed.startsWith('"')) {
      // Mid-field quotes like `A "x" B` -> `"A ""x"" B"`
      const escaped = trimmed.replaceAll('"', '""');
      fixed.push(`"${escaped}"`);
      changed = true;
      continue;
    }
    // Field starts with `"` and has trailing text after closing `"` (e.g. `"A" extra` or `"10" %% note`)
    return undefined;
  }
  return changed ? fixed.join(',') : undefined;
};

const SANKEY_ARROW_TOKENS = ['<-->', '-->', '->', '=>', '——>', '—>'] as const;

/**
 * Strictly O(L), zero-backtracking detector for arrow-style links (`A -> B: 10`, `A --> B, 10`, `A -> B`).
 */
const matchSankeyArrowSeparator = (
  clean: string
): { arrowTok: string; arrowIdx: number; src: string; tgt: string; val?: string } | undefined => {
  let bestIdx = -1;
  let bestTok = '';
  let inQ = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charAt(i);
    if (ch === '"') {
      if (inQ && clean.charAt(i + 1) === '"') {
        i++;
        continue;
      }
      inQ = !inQ;
      continue;
    }
    if (inQ) {
      continue;
    }
    for (const tok of SANKEY_ARROW_TOKENS) {
      if (clean.startsWith(tok, i)) {
        bestIdx = i;
        bestTok = tok;
        break;
      }
    }
    if (bestIdx !== -1) {
      break;
    }
  }
  if (bestIdx === -1) {
    return undefined;
  }
  const src = clean.slice(0, bestIdx).trim();
  const right = clean.slice(bestIdx + bestTok.length).trim();
  if (
    src.length === 0 ||
    right.length === 0 ||
    src.includes(',') ||
    src.includes('\t') ||
    src.includes(';')
  ) {
    return undefined;
  }
  // Find first `:` or `,` outside quotes on the right side (`B: 10` or `B, 10`)
  let sepIdx = -1;
  let rightInQ = false;
  for (let i = 0; i < right.length; i++) {
    const ch = right.charAt(i);
    if (ch === '"') {
      if (rightInQ && right.charAt(i + 1) === '"') {
        i++;
        continue;
      }
      rightInQ = !rightInQ;
      continue;
    }
    if (!rightInQ && (ch === ':' || ch === ',')) {
      sepIdx = i;
      break;
    }
  }
  if (sepIdx === -1) {
    if (right.includes('\t') || right.includes(';')) {
      return undefined;
    }
    return { arrowTok: bestTok, arrowIdx: bestIdx, src, tgt: right };
  }
  const tgt = right.slice(0, sepIdx).trim();
  const val = right.slice(sepIdx + 1).trim();
  if (
    tgt.length === 0 ||
    val.length === 0 ||
    tgt.includes('\t') ||
    val.includes('\t') ||
    val.includes(',')
  ) {
    return undefined;
  }
  return { arrowTok: bestTok, arrowIdx: bestIdx, src, tgt, val };
};

interface SankeyCleanCsvAnalysis {
  fields: string[];
  commaPositions: number[];
  firstEmptyQuotedIdx: number;
  firstMalformedQuoteIdx: number;
}

/**
 * Strictly O(L) quote-aware CSV field analysis on directive-stripped, HTML-quote-normalized text.
 */
const analyzeSankeyCleanCsv = (clean: string): SankeyCleanCsvAnalysis => {
  const fields: string[] = [];
  const commaPositions: number[] = [];
  let firstEmptyQuotedIdx = -1;
  let firstMalformedQuoteIdx = -1;
  let pos = 0;

  while (pos <= clean.length) {
    const fieldStart = pos;
    if (pos < clean.length && clean.charAt(pos) === '"') {
      pos++;
      let closed = false;
      let hasContent = false;
      while (pos < clean.length) {
        if (clean.charAt(pos) === '"') {
          if (clean.charAt(pos + 1) === '"') {
            hasContent = true;
            pos += 2;
            continue;
          }
          closed = true;
          pos++;
          break;
        }
        hasContent = true;
        pos++;
      }
      if (closed && !hasContent && (pos >= clean.length || clean.charAt(pos) === ',')) {
        if (firstEmptyQuotedIdx === -1) {
          firstEmptyQuotedIdx = fieldStart;
        }
      } else if (!closed || (pos < clean.length && clean.charAt(pos) !== ',')) {
        if (firstMalformedQuoteIdx === -1) {
          firstMalformedQuoteIdx = pos < clean.length ? pos : fieldStart;
        }
        while (pos < clean.length && clean.charAt(pos) !== ',') {
          pos++;
        }
      }
      fields.push(clean.slice(fieldStart, pos));
    } else {
      while (pos < clean.length && clean.charAt(pos) !== ',') {
        if (clean.charAt(pos) === '"' && firstMalformedQuoteIdx === -1) {
          firstMalformedQuoteIdx = pos;
        }
        pos++;
      }
      fields.push(clean.slice(fieldStart, pos));
    }

    if (pos < clean.length && clean.charAt(pos) === ',') {
      commaPositions.push(pos);
      pos++;
      continue;
    }
    break;
  }

  return { fields, commaPositions, firstEmptyQuotedIdx, firstMalformedQuoteIdx };
};

/**
 * Splits a Sankey row on an unquoted delimiter (`;` or `:`) when it has no CSV commas,
 * preserving valid quoted fields like `"Sales, Q1";Revenue;10`.
 */
const splitSankeyByUnquotedDelimiter = (
  text: string,
  delim: ';' | ':'
): { parts: string[]; firstDelimIdx: number } | undefined => {
  const parts: string[] = [];
  let firstDelimIdx = -1;
  let start = 0;
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === '"') {
      if (inQ && text.charAt(i + 1) === '"') {
        i++;
        continue;
      }
      inQ = !inQ;
      continue;
    }
    if (!inQ && ch === delim) {
      if (firstDelimIdx === -1) {
        firstDelimIdx = i;
      }
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  if (inQ || firstDelimIdx === -1) {
    return undefined;
  }
  parts.push(text.slice(start));
  return { parts, firstDelimIdx };
};

const detectSankeySyntaxMistakes = (
  rawLines: readonly string[],
  baseLine: number,
  headerIdx: number,
  structure: SankeyDiagramStructure
): DiagnosticMistakeMatch | undefined => {
  // P0: Unclosed double-quoted CSV field
  if (structure.unclosedQuoteLine !== undefined) {
    const qLineNum = structure.unclosedQuoteLine;
    const qLine = rawLines[qLineNum - 1] ?? '';
    const openIdx = qLine.indexOf('"');
    return {
      code: 'SANKEY_UNCLOSED_QUOTE',
      line: qLineNum,
      column: openIdx !== -1 ? openIdx + 1 : 1,
      hint: "Unclosed double-quoted CSV field in sankey-beta. Add a matching closing '\"' (and escape literal quotes inside quoted fields as '\"\"').",
    };
  }

  // P1a: Empty Sankey diagram (valid header, zero links, no row error)
  if (
    structure.validStatementLines.has(headerIdx + 1) &&
    structure.links.length === 0 &&
    structure.firstError === undefined
  ) {
    return {
      code: 'SANKEY_HEADER_SYNTAX',
      line: headerIdx + 1,
      column: 1,
      hint: "Sankey diagram requires at least one CSV data row below the header (for example, 'Source,Target,10').",
    };
  }

  // P1b: Failing header line (`sankey-beta   `, `sankey-beta:`, `sankey-beta TD`, `sankey-beta %% note`, `sankey-beta %%{...}%%`, `sankey-beta A,B,10`)
  if (!structure.validStatementLines.has(headerIdx + 1)) {
    const headerRaw = rawLines[headerIdx] ?? '';
    const { prefix: hPrefix, rest: hRest } = splitLeadingInlineDirectives(headerRaw);
    const headerKwMatch = /^(sankey(?:-beta)?)(.*)$/i.exec(hRest);
    if (headerKwMatch?.[1].startsWith('sankey')) {
      const kw = headerKwMatch[1];
      const tail = headerKwMatch[2];
      const tailCol = hPrefix.length + kw.length + 1;
      if (tail.length > 0 && tail.trim().length === 0) {
        const candidate = `${hPrefix}${kw}`;
        return {
          code: 'SANKEY_HEADER_SYNTAX',
          line: headerIdx + 1,
          column: tailCol,
          hint: `Remove trailing spaces after '${kw}' on the header line (sankey-beta requires a newline immediately after '${kw}').`,
          suggestion: formatSankeySuggestion(rawLines, headerIdx, headerIdx + 1, candidate),
        };
      }
      if (/^[\t ]+%%{/.test(tail) && stripInlineDirectivesLinear(tail).trim().length === 0) {
        const candidate = `${hPrefix}${kw}${tail.trim()}`;
        return {
          code: 'SANKEY_HEADER_SYNTAX',
          line: headerIdx + 1,
          column: tailCol,
          hint: `Remove spaces between '${kw}' and inline '%%{...}%%' directive (or move the directive onto its own line).`,
          suggestion: formatSankeySuggestion(rawLines, headerIdx, headerIdx + 1, candidate),
        };
      }
      if (tail.includes(',')) {
        return {
          code: 'SANKEY_HEADER_SYNTAX',
          line: headerIdx + 1,
          column: tailCol,
          hint: `Place CSV data rows on new lines below '${kw}' rather than on the header line.`,
        };
      }
      const candidate =
        normalizeSankeyHeaderRest(tail) !== undefined ? `${hPrefix}${kw}` : undefined;
      return {
        code: 'SANKEY_HEADER_SYNTAX',
        line: headerIdx + 1,
        column: tailCol,
        hint: `The Sankey header line must contain only '${kw}' (remove '${truncateHintExcerpt(tail.trim(), 32)}').`,
        suggestion: formatSankeySuggestion(rawLines, headerIdx, headerIdx + 1, candidate),
      };
    }
  }

  // Ordered unique candidate lines prioritizing baseLine, scanner firstError, and firstDisallowedChar
  const candidateLines: number[] = [];
  const pushCandidate = (ln: number | undefined): void => {
    if (
      ln !== undefined &&
      ln >= headerIdx + 1 &&
      ln <= rawLines.length &&
      !candidateLines.includes(ln)
    ) {
      candidateLines.push(ln);
    }
  };
  pushCandidate(baseLine);
  pushCandidate(structure.firstError?.line);
  pushCandidate(structure.firstDisallowedChar?.line);
  pushCandidate(baseLine - 1);
  pushCandidate(baseLine + 1);

  for (const lineNum of candidateLines) {
    if (structure.validStatementLines.has(lineNum)) {
      continue;
    }
    const ctx = structure.lineContexts[lineNum - 1];
    if (ctx?.isComment || ctx?.inDirective) {
      continue;
    }
    const rawLine = rawLines[lineNum - 1] ?? '';
    if (rawLine.length === 0) {
      continue;
    }

    const { clean, rawIdxOf } = stripSankeyInlineDirectivesWithMap(rawLine);
    const cleanTrim = clean.trim();

    // P3a: Interior whitespace-only blank line (`   ` / `\t` / indented `  %%{init:{}}%%`)
    if (clean.length > 0 && cleanTrim.length === 0) {
      const hasDir = rawLine.includes('%%{');
      if (hasDir) {
        const strippedTrim = rawLine.trim();
        return {
          code: 'SANKEY_WHITESPACE_LINE',
          line: lineNum,
          column: 1,
          hint: "Remove leading spaces before '%%{...}%%' in sankey-beta (leftover spaces break CSV parsing).",
          suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNum, strippedTrim),
        };
      }
      return {
        code: 'SANKEY_WHITESPACE_LINE',
        line: lineNum,
        column: 1,
        hint: 'Blank lines inside sankey-beta must be completely empty — remove spaces or tabs on this line.',
      };
    }

    // P3b: Comment syntax (`//`, `#`, bare `%%`) & unsupported directives (`title`, `accTitle`, `accDescr`)
    if (cleanTrim === '%%') {
      const col = rawLine.indexOf('%%') + 1;
      return {
        code: 'SANKEY_COMMENT_SYNTAX',
        line: lineNum,
        column: col,
        hint: "Sankey '%%' comments require at least one space or character after '%%' (a bare '%%' line is parsed as CSV).",
      };
    }
    if (
      cleanTrim.startsWith('//') ||
      (cleanTrim.startsWith('#') &&
        matchSankeyEncodedEntityEnd(cleanTrim, 0) === -1 &&
        (!cleanTrim.includes(',') || cleanTrim.startsWith('# ')))
    ) {
      const tok = cleanTrim.startsWith('//') ? '//' : '#';
      const tokIdx = clean.indexOf(tok);
      const col = (rawIdxOf[tokIdx] ?? 0) + 1;
      const commentBody = cleanTrim.slice(tok.length).trim();
      const candidate = commentBody.length > 0 ? `%% ${commentBody}` : undefined;
      return {
        code: 'SANKEY_COMMENT_SYNTAX',
        line: lineNum,
        column: col,
        hint: `Sankey comments must start with '%% ' (not '${tok}').`,
        suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }
    const unsupportedDirMatch = /^(title|acctitle|accdescr)(?=[\t :;{]|$)/i.exec(cleanTrim);
    if (unsupportedDirMatch && !cleanTrim.includes(',')) {
      const kw = unsupportedDirMatch[1];
      return {
        code: 'SANKEY_UNSUPPORTED_DIRECTIVE',
        line: lineNum,
        column: (rawIdxOf[clean.indexOf(kw)] ?? 0) + 1,
        hint: `Sankey does not support '${kw}' inside the diagram body. Use YAML frontmatter ('---\\ntitle: ...\\n---') for titles and 3-column CSV rows ('source,target,value') for links.`,
      };
    }

    // P5a (before non-ASCII so `A——>B,10` gets wrong-separator with verified Try!):
    // Strictly O(L) arrow separator check (`->`, `-->`, `=>`, `<-->`, `—>`, `——>`)
    const arrowInfo = matchSankeyArrowSeparator(clean);
    if (arrowInfo) {
      const col = (rawIdxOf[arrowInfo.arrowIdx] ?? 0) + 1;
      const candidate =
        arrowInfo.val !== undefined && !rawLine.includes('%%{')
          ? `${arrowInfo.src},${arrowInfo.tgt},${arrowInfo.val}`
          : undefined;
      return {
        code: 'SANKEY_WRONG_SEPARATOR',
        line: lineNum,
        column: col,
        hint: `Sankey uses 3 comma-separated CSV columns ('source,target,value'), not '${arrowInfo.arrowTok}' arrows.`,
        suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }

    // P2: Disallowed characters outside inline directives: `#\w+;` entity, `\t` (TSV vs stray tab), non-ASCII / control
    let entityPos = -1;
    let entityToken = '';
    let tabPos = -1;
    let nonAsciiPos = -1;
    let nonAsciiCp = 0;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean.charAt(i);
      const code = clean.charCodeAt(i);
      if (entityPos === -1 && ch === '#') {
        const entityEnd = matchSankeyEncodedEntityEnd(clean, i);
        if (entityEnd !== -1) {
          entityPos = i;
          entityToken = clean.slice(i, entityEnd);
        }
      }
      if (tabPos === -1 && code === 0x09) {
        tabPos = i;
      }
      if (nonAsciiPos === -1 && (code < 0x20 || code > 0x7e) && code !== 0x09) {
        nonAsciiPos = i;
        nonAsciiCp = clean.codePointAt(i) ?? code;
      }
    }

    if (entityPos !== -1) {
      return {
        code: 'SANKEY_NON_ASCII_CHAR',
        line: lineNum,
        column: (rawIdxOf[entityPos] ?? entityPos) + 1,
        hint: `Mermaid encodes '${truncateHintExcerpt(entityToken, 32)}' into internal non-ASCII placeholders that sankey-beta's ASCII CSV parser rejects. Avoid '#name;' entity syntax in Sankey labels.`,
      };
    }

    if (tabPos !== -1) {
      // Check 3-column TSV (`A\tB\t10`)
      if (!clean.includes(',')) {
        const tsvParts = clean.trim().split(/\t+/);
        if (tsvParts.length === 3) {
          const candidate = !rawLine.includes('%%{')
            ? tsvParts.map((p) => p.trim()).join(',')
            : undefined;
          return {
            code: 'SANKEY_WRONG_SEPARATOR',
            line: lineNum,
            column: (rawIdxOf[tabPos] ?? tabPos) + 1,
            hint: "Sankey requires comma-separated CSV ('source,target,value'), not tab-separated values.",
            suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNum, candidate),
          };
        }
      }
      const candidate = rawLine.replace(/^\t+/, '').replaceAll('\t', ' ');
      return {
        code: 'SANKEY_TAB_CHARACTER',
        line: lineNum,
        column: (rawIdxOf[tabPos] ?? tabPos) + 1,
        hint: 'Tab characters are not allowed in sankey-beta CSV rows (only ASCII spaces U+0020 are permitted). Replace tabs with spaces.',
        suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNum, candidate),
      };
    }

    if (nonAsciiPos !== -1) {
      const hex = nonAsciiCp.toString(16).toUpperCase().padStart(4, '0');
      const isControlOrNonChar =
        nonAsciiCp < 0x20 || nonAsciiCp === 0x7f || nonAsciiCp === 0xfffe || nonAsciiCp === 0xffff;
      const charDesc = isControlOrNonChar
        ? `Control character U+${hex}`
        : `Non-ASCII character '${String.fromCodePoint(nonAsciiCp)}' (U+${hex})`;
      return {
        code: 'SANKEY_NON_ASCII_CHAR',
        line: lineNum,
        column: (rawIdxOf[nonAsciiPos] ?? nonAsciiPos) + 1,
        hint: `Mermaid's sankey-beta CSV parser currently only supports printable ASCII characters (U+0020–U+007E). ${charDesc} cannot be parsed in Sankey labels (even inside quotes).`,
      };
    }

    // Quote-aware CSV analysis (length-preserving HTML tag quote normalization matches parser)
    const cleanForCsv =
      clean.includes('<') && clean.includes('="') ? normalizeHtmlTagQuotes(clean) : clean;
    const csvInfo = analyzeSankeyCleanCsv(cleanForCsv);

    // P4a: Spaces directly before or after `"` at CSV field boundaries (`A, "B", 10`, `"A" ,B,10`, ` "A",B,10`)
    if (cleanForCsv.includes('"')) {
      const quoteSpaceFix = stripSankeySpacesAroundQuotes(rawLine);
      if (quoteSpaceFix) {
        const suggestion = formatSankeySuggestion(
          rawLines,
          headerIdx,
          lineNum,
          quoteSpaceFix.patched
        );
        if (suggestion !== undefined || isSankeySingleRowValid(quoteSpaceFix.patched)) {
          return {
            code: 'SANKEY_QUOTED_SPACE',
            line: lineNum,
            column: quoteSpaceFix.firstSpaceCol,
            hint: "Remove spaces directly before or after '\"' in CSV fields — sankey-beta requires quotes to sit flush against ',' and line edges.",
            suggestion,
          };
        }
      }

      // P4b: Empty quoted field `""` (`"",B,10`, `A,"",10`, `A,B,""`)
      if (csvInfo.firstEmptyQuotedIdx !== -1) {
        return {
          code: 'SANKEY_QUOTE_SYNTAX',
          line: lineNum,
          column: (rawIdxOf[csvInfo.firstEmptyQuotedIdx] ?? csvInfo.firstEmptyQuotedIdx) + 1,
          hint: 'Quoted CSV fields in sankey-beta cannot be empty (\'""\'). Provide a non-empty value inside quotes.',
        };
      }
    }

    // P5b: Semicolon or colon 3-column separators (`A;B;10`, `"Sales, Q1";Revenue;10`, `A: B: 10`) when no unquoted CSV commas
    if (csvInfo.commaPositions.length === 0) {
      const semiSplit = splitSankeyByUnquotedDelimiter(cleanForCsv, ';');
      if (
        semiSplit &&
        semiSplit.parts.length === 3 &&
        semiSplit.parts.every((p) => p.trim().length > 0)
      ) {
        const col = (rawIdxOf[semiSplit.firstDelimIdx] ?? 0) + 1;
        const candidate = !rawLine.includes('%%{')
          ? semiSplit.parts.map((p) => p.trim()).join(',')
          : undefined;
        return {
          code: 'SANKEY_WRONG_SEPARATOR',
          line: lineNum,
          column: col,
          hint: "Sankey uses commas ',' to separate columns ('source,target,value'), not ';'.",
          suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
      const colonSplit = splitSankeyByUnquotedDelimiter(cleanForCsv, ':');
      if (
        colonSplit &&
        colonSplit.parts.length === 3 &&
        colonSplit.parts.every((p) => p.trim().length > 0)
      ) {
        const col = (rawIdxOf[colonSplit.firstDelimIdx] ?? 0) + 1;
        const candidate = !rawLine.includes('%%{')
          ? colonSplit.parts.map((p) => p.trim()).join(',')
          : undefined;
        return {
          code: 'SANKEY_WRONG_SEPARATOR',
          line: lineNum,
          column: col,
          hint: "Sankey uses commas ',' to separate columns ('source,target,value'), not ':'.",
          suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
    }

    // P4c: Malformed quotes ONLY (`"Say "Hi"",B,10`, `A "x" B,C,10`, `"A" extra,B,10`, `A,B,"10" %% note`)
    if (csvInfo.firstMalformedQuoteIdx !== -1) {
      const innerQuoteCandidate = tryFixSankeyInnerQuotes(rawLine);
      return {
        code: 'SANKEY_QUOTE_SYNTAX',
        line: lineNum,
        column: (rawIdxOf[csvInfo.firstMalformedQuoteIdx] ?? csvInfo.firstMalformedQuoteIdx) + 1,
        hint: "Double quotes inside a Sankey CSV field must be wrapped in outer quotes and escaped as '\"\"' (RFC 4180), with no trailing text after the closing '\"'.",
        suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNum, innerQuoteCandidate),
      };
    }

    // P6: Quote-aware column count & empty field errors
    const { commaPositions, fields } = csvInfo;

    if (commaPositions.length >= 3) {
      // Trailing stray comma (`A,B,10,`, `"Sales, Q1",Revenue,10,`)
      if (
        commaPositions.length === 3 &&
        (fields[3] ?? '').trim().length === 0 &&
        (fields[2] ?? '').trim().length > 0
      ) {
        const lastCommaRaw = rawIdxOf[commaPositions[2]] ?? commaPositions[2];
        const candidate = `${rawLine.slice(0, lastCommaRaw)}${rawLine.slice(lastCommaRaw + 1)}`;
        return {
          code: 'SANKEY_EXTRA_COLUMNS',
          line: lineNum,
          column: lastCommaRaw + 1,
          hint: "Remove the trailing ',' — Sankey rows require exactly 3 columns ('source,target,value').",
          suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
      // Thousands-separator comma in numeric value (`A,B,1,000`, `"Sales, Q1",Revenue,1,234,567.5`)
      const valParts = fields.slice(2).map((p) => p.trim());
      if (
        valParts.length >= 2 &&
        /^\d{1,3}$/.test(valParts[0]) &&
        valParts.slice(1, -1).every((p) => /^\d{3}$/.test(p)) &&
        /^\d{3}(?:\.\d+)?$/.test(valParts.at(-1) ?? '')
      ) {
        const joinedNum = valParts.join('');
        const thirdCommaRaw = rawIdxOf[commaPositions[2]] ?? commaPositions[2];
        const secondCommaRaw = rawIdxOf[commaPositions[1]] ?? commaPositions[1];
        const trimmedCleanEnd = clean.trimEnd().length;
        const tailRawStart =
          trimmedCleanEnd > 0 ? (rawIdxOf[trimmedCleanEnd - 1] ?? rawLine.length - 1) + 1 : 0;
        const hasMidDirective = rawLine.slice(secondCommaRaw + 1, tailRawStart).includes('%%{');
        const candidate = hasMidDirective
          ? undefined
          : `${rawLine.slice(0, secondCommaRaw + 1)}${joinedNum}${rawLine.slice(tailRawStart)}`;
        return {
          code: 'SANKEY_EXTRA_COLUMNS',
          line: lineNum,
          column: thirdCommaRaw + 1,
          hint: `Remove thousands-separator commas from numeric values (use '${truncateHintExcerpt(joinedNum, 32)}' without commas; quoting '"1,000"' would parse as 1).`,
          suggestion: formatSankeySuggestion(rawLines, headerIdx, lineNum, candidate),
        };
      }
      // General 4+ columns (unquoted comma inside node label)
      const thirdCommaRaw = rawIdxOf[commaPositions[2]] ?? commaPositions[2];
      return {
        code: 'SANKEY_EXTRA_COLUMNS',
        line: lineNum,
        column: thirdCommaRaw + 1,
        hint: `Sankey rows require exactly 3 columns ('source,target,value'), but found ${fields.length}. Wrap any label containing ',' in double quotes (for example, '"Sales, Q1",Revenue,100').`,
      };
    }

    if (commaPositions.length === 2) {
      // One of the 3 fields is empty (`,B,10`, `A,,10`, `A,B,`, `"Sales, Q1",,10`, or last-line `A,B, `)
      const c0 = commaPositions[0];
      const c1 = commaPositions[1];
      let emptyCol = 1;
      if (c0 === 0) {
        emptyCol = (rawIdxOf[0] ?? 0) + 1;
      } else if (c1 === c0 + 1) {
        emptyCol = (rawIdxOf[c1] ?? c1) + 1;
      } else {
        emptyCol = (rawIdxOf[c1] ?? c1) + 2;
      }
      return {
        code: 'SANKEY_MISSING_COLUMNS',
        line: lineNum,
        column: emptyCol,
        hint: "Sankey CSV fields cannot be empty — provide all 3 non-empty columns ('source,target,value').",
      };
    }

    // 0 or 1 comma (`A,B`, `"Sales, Q1",Revenue`, or `A`)
    const foundCols = commaPositions.length + 1;
    return {
      code: 'SANKEY_MISSING_COLUMNS',
      line: lineNum,
      column: (rawIdxOf[0] ?? 0) + 1,
      hint: `Sankey rows require exactly 3 comma-separated columns: 'source,target,value' (found ${foundCols}).`,
    };
  }

  return undefined;
};

/**
 * Builds a structured, source-aligned diagnostic for a Mermaid parse or validation error
 * without mutating the original error object (additive-only per D-011).
 */
export function buildErrorDiagnostic(
  error: unknown,
  rawText: string,
  options?: BuildErrorDiagnosticOptions
): MermaidErrorDiagnostic {
  const normalizedRaw = normalizeNewlines(rawText ?? '');
  const rawLines = normalizedRaw.split('\n');
  const message = extractRawErrorMessage(error);

  // 1. YAML frontmatter parse error (`js-yaml` YAMLException)
  if (error instanceof Error && error.name === 'YAMLException') {
    const mark = extractYamlMark(error);
    const fmMatch = matchFrontMatter(normalizedRaw);
    if (mark && fmMatch) {
      const firstNewline = normalizedRaw.indexOf('\n');
      const bodyStartIdx =
        firstNewline !== -1 ? normalizedRaw.indexOf(fmMatch.body, firstNewline + 1) : 0;
      const bodyStartLine =
        bodyStartIdx > 0 ? (normalizedRaw.slice(0, bodyStartIdx).match(/\n/g) ?? []).length + 1 : 2;
      return buildFrontmatterYamlDiagnostic(
        message,
        rawLines,
        bodyStartLine + mark.line,
        fmMatch.indent.length + mark.column + 1
      );
    }
    if (mark) {
      return buildFrontmatterYamlDiagnostic(message, rawLines, mark.line + 2, mark.column + 1);
    }
  }

  const frontmatterLineOffset = computeFrontmatterLineOffset(
    normalizedRaw,
    options?.frontmatterLineOffset
  );

  // 2. Unclosed YAML frontmatter (`---` without closing `---`)
  const isFrontmatterUnclosedError =
    options?.diagramType === '---' ||
    /diagrams beginning with --- are not valid/i.test(message) ||
    (error instanceof Error && error.name === 'UnknownDiagramError') ||
    /no diagram type detected/i.test(message);
  if (isFrontmatterUnclosedError) {
    const unclosedFm = findUnclosedFrontmatter(normalizedRaw, rawLines);
    if (unclosedFm) {
      return finalizeDiagnostic({
        code: unclosedFm.code,
        message,
        line: unclosedFm.line,
        column: unclosedFm.column,
        rawLines,
        hint: unclosedFm.hint,
        suggestion: unclosedFm.suggestion,
        diagramType: options?.diagramType,
      });
    }
  }

  // 3. Map parser position (Jison / Langium / Chevrotain) back to exact raw-source coordinates
  const headerIdx = findFirstDiagramHeaderLineIndex(rawLines, frontmatterLineOffset);
  const headerLine = rawLines[headerIdx] ?? '';
  const isClass = isClassDiagram(options?.diagramType, headerLine);
  const isEr = isErDiagram(options?.diagramType, headerLine);
  const isState = isStateDiagram(options?.diagramType, headerLine);
  const isGantt = isGanttDiagram(options?.diagramType, headerLine);
  const isGitGraph = isGitGraphDiagram(options?.diagramType, headerLine);
  const isMindmap = isMindmapDiagram(options?.diagramType, headerLine);
  const isPie = isPieDiagram(options?.diagramType, headerLine);
  const isTimeline = isTimelineDiagram(options?.diagramType, headerLine);
  const isJourney = isJourneyDiagram(options?.diagramType, headerLine);
  const isXyChart = isXyChartDiagram(options?.diagramType, headerLine);
  const isQuadrant = isQuadrantDiagram(options?.diagramType, headerLine);
  const isSankey = isSankeyDiagram(options?.diagramType, headerLine);
  const stateJisonHash = isState ? extractJisonHash(error) : undefined;
  const ganttJisonHash = isGantt ? extractJisonHash(error) : undefined;
  const mindmapJisonHash = isMindmap ? extractJisonHash(error) : undefined;
  const timelineJisonHash = isTimeline ? extractJisonHash(error) : undefined;
  const journeyJisonHash = isJourney ? extractJisonHash(error) : undefined;
  const xyChartJisonHash = isXyChart ? extractJisonHash(error) : undefined;
  const quadrantJisonHash = isQuadrant ? extractJisonHash(error) : undefined;
  const sankeyJisonHash = isSankey ? extractJisonHash(error) : undefined;
  const rawStateToken = stateJisonHash?.token;
  const rawStateTextHasNewline =
    typeof stateJisonHash?.text === 'string' && /[\n\r]/.test(stateJisonHash.text);
  const isStateStatementBoundary =
    Array.isArray(stateJisonHash?.expected) && stateJisonHash.expected.includes("'HIDE_EMPTY'");
  const isGanttStatementBoundary =
    Array.isArray(ganttJisonHash?.expected) && ganttJisonHash.expected.includes("'dateFormat'");
  const isMindmapStatementBoundary =
    Array.isArray(mindmapJisonHash?.expected) && mindmapJisonHash.expected.includes("'NODE_ID'");
  const isTimelineStatementBoundary =
    Array.isArray(timelineJisonHash?.expected) && timelineJisonHash.expected.includes("'section'");
  const isJourneyStatementBoundary =
    Array.isArray(journeyJisonHash?.expected) && journeyJisonHash.expected.includes("'taskName'");
  const isXyChartStatementBoundary =
    Array.isArray(xyChartJisonHash?.expected) &&
    xyChartJisonHash.expected.includes("'X_AXIS'") &&
    xyChartJisonHash.expected.includes("'Y_AXIS'");
  const isQuadrantStatementBoundary =
    Array.isArray(quadrantJisonHash?.expected) &&
    quadrantJisonHash.expected.includes("'QUADRANT_1'") &&
    quadrantJisonHash.expected.includes("'X-AXIS'");
  const isSankeyStatementBoundary =
    Array.isArray(sankeyJisonHash?.expected) &&
    sankeyJisonHash.expected.includes("'DQUOTE'") &&
    sankeyJisonHash.expected.includes("'NON_ESCAPED_TEXT'");
  const advanceLookahead =
    isClass ||
    isEr ||
    (isState &&
      isStateStatementBoundary &&
      !rawStateTextHasNewline &&
      rawStateToken !== 'STRUCT_STOP') ||
    (isGantt && isGanttStatementBoundary) ||
    (isMindmap && isMindmapStatementBoundary) ||
    (isTimeline && isTimelineStatementBoundary) ||
    (isJourney && isJourneyStatementBoundary) ||
    (isXyChart && isXyChartStatementBoundary) ||
    (isQuadrant && isQuadrantStatementBoundary) ||
    (isSankey && isSankeyStatementBoundary);
  const effectiveCleanedText = isSankey
    ? buildSankeyEffectiveCleanedText(rawLines, frontmatterLineOffset, options?.cleanedText)
    : options?.cleanedText;
  const parsedPos = extractParserPosition(error, message, effectiveCleanedText, advanceLookahead);
  const mapped = parsedPos.hasExplicitPosition
    ? mapCleanedLineToRawLine(
        parsedPos.cleanedLine,
        rawLines,
        effectiveCleanedText,
        frontmatterLineOffset
      )
    : {
        line: headerIdx + 1,
        columnShift: 0,
      };
  const baseLine = mapped.line;
  const baseColumn = Math.max(1, parsedPos.column + mapped.columnShift);
  let mappedEndLine: number | undefined;
  if (parsedPos.endLine !== undefined) {
    mappedEndLine =
      parsedPos.endLine === parsedPos.cleanedLine
        ? baseLine
        : mapCleanedLineToRawLine(
            parsedPos.endLine,
            rawLines,
            effectiveCleanedText,
            frontmatterLineOffset
          ).line;
  }

  // 4. Missing header space (`graphTD`) & unknown diagram typo / case-sensitivity mismatch
  const headerMistake = detectUnknownDiagramHeader(
    error,
    message,
    rawLines,
    headerIdx,
    options?.diagramType
  );
  if (headerMistake) {
    return finalizeDiagnostic({
      code: headerMistake.code,
      message,
      line: headerMistake.line,
      column: headerMistake.column,
      rawLines,
      hint: headerMistake.hint,
      suggestion: headerMistake.suggestion,
      diagramType: options?.diagramType,
    });
  }

  const isFlowchart = isFlowchartDiagram(options?.diagramType, headerLine);
  const isSequence = isSequenceDiagram(options?.diagramType, headerLine);
  const classStructure = isClass ? scanClassDiagramStructure(rawLines, headerIdx) : undefined;
  const erStructure = isEr ? scanErDiagramStructure(rawLines, headerIdx) : undefined;
  const stateStructure = isState ? scanStateDiagramStructure(rawLines, headerIdx) : undefined;
  const ganttStructure = isGantt ? scanGanttDiagramStructure(rawLines, headerIdx) : undefined;
  const gitGraphStructure = isGitGraph ? scanGitGraphStructure(rawLines, headerIdx) : undefined;
  const mindmapStructure = isMindmap ? scanMindmapStructure(rawLines, headerIdx) : undefined;
  const pieStructure = isPie ? scanPieStructure(rawLines, headerIdx) : undefined;
  const timelineStructure = isTimeline ? scanTimelineStructure(rawLines, headerIdx) : undefined;
  const journeyStructure = isJourney ? scanJourneyStructure(rawLines, headerIdx) : undefined;
  const xyChartStructure = isXyChart ? scanXyChartStructure(rawLines, headerIdx) : undefined;
  const quadrantStructure = isQuadrant ? scanQuadrantStructure(rawLines, headerIdx) : undefined;
  const sankeyStructure = isSankey ? scanSankeyStructure(rawLines, headerIdx) : undefined;
  const stopAtAsciiColon = isColonDelimitedDiagram(options?.diagramType, headerLine);
  const skipFreeTextDecl = hasFreeTextDeclarations(options?.diagramType, headerLine);
  const isEofError = /got 'eof'|unexpected end of input/i.test(message);
  const isStateEofError = isEofError || rawStateToken === 1 || message.includes("got '1'");
  const rawGanttToken = ganttJisonHash?.token;
  const isGanttEofError = isEofError || rawGanttToken === 1 || message.includes("got '1'");
  const ganttExpected = Array.isArray(ganttJisonHash?.expected)
    ? ganttJisonHash.expected.filter((x): x is string => typeof x === 'string')
    : undefined;
  const fullwidthOptions: FullwidthScanOptions = {
    isFlowchart,
    isSequence,
    isClass,
    isEr,
    isState,
    isGantt,
    isGitGraph,
    isMindmap,
    isPie,
    isTimeline,
    isJourney,
    isXyChart,
    isQuadrant,
    isSankey,
    stopAtAsciiColon,
    skipFreeTextDecl,
    classLineContexts: classStructure?.lineContexts,
    erLineContexts: erStructure?.lineContexts,
    stateStructure,
    ganttStructure,
    gitGraphStructure,
    gitGraphHeaderLine: headerIdx + 1,
    mindmapStructure,
    mindmapRawLines: rawLines,
    pieStructure,
    pieRawLines: rawLines,
    timelineStructure,
    timelineRawLines: rawLines,
    journeyStructure,
    journeyRawLines: rawLines,
    xyChartStructure,
    xyChartRawLines: rawLines,
    quadrantStructure,
    quadrantRawLines: rawLines,
    sankeyStructure,
    sankeyRawLines: rawLines,
  };

  // 5. Domain errors (Flowchart, Sequence, State, Gantt, gitGraph, mindmap, pie, timeline)
  const domainMistake =
    detectFlowchartDomainErrors(message, rawLines, headerIdx) ??
    detectSequenceDomainErrors(
      message,
      rawLines,
      baseLine,
      baseColumn,
      headerIdx,
      parsedPos.hasExplicitPosition
    ) ??
    (isState && stateStructure
      ? detectStateDomainErrors(message, rawLines, headerIdx, stateStructure)
      : undefined) ??
    (isGantt && ganttStructure
      ? detectGanttDomainErrors(
          message,
          rawLines,
          baseLine,
          headerIdx,
          parsedPos.hasExplicitPosition,
          ganttStructure
        )
      : undefined) ??
    (isGitGraph && gitGraphStructure
      ? detectGitGraphDomainErrors(message, rawLines, baseLine, headerIdx, gitGraphStructure)
      : undefined) ??
    (isMindmap && mindmapStructure
      ? detectMindmapDomainErrors(
          message,
          rawLines,
          baseLine,
          baseColumn,
          headerIdx,
          mindmapStructure
        )
      : undefined) ??
    (isPie && pieStructure
      ? detectPieDomainErrors(message, rawLines, baseLine, baseColumn, headerIdx, pieStructure)
      : undefined) ??
    (isTimeline && timelineStructure
      ? detectTimelineDomainErrors(
          message,
          rawLines,
          baseLine,
          baseColumn,
          headerIdx,
          timelineStructure
        )
      : undefined) ??
    (isXyChart && xyChartStructure
      ? detectXyChartDomainErrors(message, rawLines, headerIdx, xyChartStructure)
      : undefined) ??
    (isQuadrant && quadrantStructure
      ? detectQuadrantDomainErrors(
          message,
          rawLines,
          baseLine,
          baseColumn,
          headerIdx,
          quadrantStructure
        )
      : undefined) ??
    (isSankey && sankeyStructure
      ? detectSankeyDomainErrors(message, rawLines, headerIdx, sankeyStructure)
      : undefined);
  if (domainMistake) {
    return finalizeDiagnostic({
      code: domainMistake.code,
      message,
      line: domainMistake.line,
      column: domainMistake.column,
      endLine: mappedEndLine,
      endColumn: parsedPos.endColumn,
      rawLines,
      hint: domainMistake.hint,
      suggestion: domainMistake.suggestion,
      preserveSuggestionIndent: isMindmap,
      diagramType: options?.diagramType,
    });
  }

  // 6. Full-width punctuation in parser error neighborhood (D-011 / D-014)
  const localFullwidthMistake = detectFullwidthInNeighborhood(
    rawLines,
    baseLine,
    headerIdx,
    fullwidthOptions
  );
  if (localFullwidthMistake) {
    return finalizeDiagnostic({
      code: localFullwidthMistake.code,
      message,
      line: localFullwidthMistake.line,
      column: localFullwidthMistake.column,
      rawLines,
      hint: localFullwidthMistake.hint,
      suggestion: localFullwidthMistake.suggestion,
      preserveSuggestionIndent: isMindmap,
      diagramType: options?.diagramType,
    });
  }

  // 7. Diagram-family syntax mistake detectors (Flowchart PR #2B, Sequence PR #2C, Class PR #2F, ER PR #2G)
  let syntaxMistake: DiagnosticMistakeMatch | undefined;
  if (isFlowchart) {
    syntaxMistake = detectFlowchartSyntaxMistakes(rawLines, baseLine, headerIdx, isEofError);
  } else if (isSequence) {
    syntaxMistake = detectSequenceSyntaxMistakes(rawLines, baseLine, headerIdx, isEofError);
  } else if (isClass && classStructure) {
    syntaxMistake = detectClassSyntaxMistakes(
      error,
      message,
      rawLines,
      baseLine,
      baseColumn,
      headerIdx,
      isEofError,
      parsedPos.hasExplicitPosition,
      classStructure
    );
  } else if (isEr && erStructure) {
    syntaxMistake = detectErSyntaxMistakes(rawLines, baseLine, headerIdx, isEofError, erStructure);
  } else if (isState && stateStructure) {
    syntaxMistake = detectStateSyntaxMistakes(
      message,
      rawLines,
      baseLine,
      headerIdx,
      isStateEofError,
      parsedPos.hasExplicitPosition,
      rawStateToken,
      stateStructure
    );
  } else if (isGantt && ganttStructure) {
    syntaxMistake = detectGanttSyntaxMistakes(
      rawLines,
      baseLine,
      headerIdx,
      isGanttEofError,
      rawGanttToken,
      ganttExpected,
      ganttStructure
    );
  } else if (isGitGraph && gitGraphStructure) {
    syntaxMistake = detectGitGraphSyntaxMistakes(rawLines, baseLine, headerIdx, gitGraphStructure);
  } else if (isMindmap && mindmapStructure) {
    syntaxMistake = detectMindmapSyntaxMistakes(
      rawLines,
      baseLine,
      headerIdx,
      mindmapJisonHash,
      mindmapStructure
    );
  } else if (isPie && pieStructure) {
    syntaxMistake = detectPieSyntaxMistakes(rawLines, baseLine, headerIdx, pieStructure);
  } else if (isTimeline && timelineStructure) {
    syntaxMistake = detectTimelineSyntaxMistakes(rawLines, baseLine, headerIdx, timelineStructure);
  } else if (isJourney && journeyStructure) {
    syntaxMistake = detectJourneySyntaxMistakes(rawLines, baseLine, headerIdx, journeyStructure);
  } else if (isXyChart && xyChartStructure) {
    syntaxMistake = detectXyChartSyntaxMistakes(rawLines, baseLine, headerIdx, xyChartStructure);
  } else if (isQuadrant && quadrantStructure) {
    syntaxMistake = detectQuadrantSyntaxMistakes(rawLines, baseLine, headerIdx, quadrantStructure);
  } else if (isSankey && sankeyStructure) {
    syntaxMistake = detectSankeySyntaxMistakes(rawLines, baseLine, headerIdx, sankeyStructure);
  }
  if (syntaxMistake) {
    return finalizeDiagnostic({
      code: syntaxMistake.code,
      message,
      line: syntaxMistake.line,
      column: syntaxMistake.column,
      endLine: mappedEndLine,
      endColumn: parsedPos.endColumn,
      rawLines,
      hint: syntaxMistake.hint,
      suggestion: syntaxMistake.suggestion,
      preserveSuggestionIndent: isMindmap,
      diagramType: options?.diagramType,
    });
  }

  // 8. Wider diagram-body full-width punctuation fallback (only if Step 7 found no specific mistake)
  const bodyFullwidthMistake = detectFullwidthInBody(
    rawLines,
    baseLine,
    headerIdx,
    fullwidthOptions
  );
  if (bodyFullwidthMistake) {
    return finalizeDiagnostic({
      code: bodyFullwidthMistake.code,
      message,
      line: bodyFullwidthMistake.line,
      column: bodyFullwidthMistake.column,
      rawLines,
      hint: bodyFullwidthMistake.hint,
      suggestion: bodyFullwidthMistake.suggestion,
      preserveSuggestionIndent: isMindmap,
      diagramType: options?.diagramType,
    });
  }

  return finalizeDiagnostic({
    message,
    line: baseLine,
    column: baseColumn,
    endLine: mappedEndLine,
    endColumn: parsedPos.endColumn,
    rawLines,
    diagramType: options?.diagramType,
  });
}

/**
 * Builds and attaches a `FRONTMATTER_INVALID_YAML` diagnostic for `js-yaml` frontmatter
 * errors without mutating the original `YAMLException` fields.
 */
export function attachFrontmatterYamlDiagnostic<T>(
  error: T,
  rawText: string,
  line: number,
  column: number
): T {
  if (error === null || typeof error !== 'object' || !Object.isExtensible(error)) {
    return error;
  }
  try {
    const target = error as { diagnostic?: MermaidErrorDiagnostic };
    if (target.diagnostic) {
      return error;
    }
    const normalizedRaw = normalizeNewlines(rawText ?? '');
    const rawLines = normalizedRaw.split('\n');
    const message = extractRawErrorMessage(error);
    const diagnostic = buildFrontmatterYamlDiagnostic(message, rawLines, line, column);
    target.diagnostic = diagnostic;
  } catch {
    // Never replace or mask the caller's original error if diagnostic attachment fails.
  }
  return error;
}

/**
 * Attaches an additive `error.diagnostic` property onto an error object without mutating
 * existing fields (`message`, `str`, `hash`). Idempotent if `error.diagnostic` is already set.
 */
export function attachErrorDiagnostic<T>(
  error: T,
  rawText: string,
  options?: BuildErrorDiagnosticOptions
): T {
  if (error === null || typeof error !== 'object' || !Object.isExtensible(error)) {
    return error;
  }
  try {
    const target = error as { diagnostic?: MermaidErrorDiagnostic };
    if (target.diagnostic) {
      return error;
    }
    target.diagnostic = buildErrorDiagnostic(error, rawText, options);
  } catch {
    // Never replace or mask the caller's original error if diagnostic attachment fails.
  }
  return error;
}
