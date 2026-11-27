import type { GanttDiagramConfig, MermaidConfig } from '../config.type.js';
import { attachFrontmatterYamlDiagnostic } from '../errorDiagnostics.js';
import { matchFrontMatter } from './regexes.js';
// The "* as yaml" part is necessary for tree-shaking
import * as yaml from 'js-yaml';

interface FrontMatterMetadata {
  title?: string;
  // Allows custom display modes. Currently used for compact mode in gantt charts.
  displayMode?: GanttDiagramConfig['displayMode'];
  config?: MermaidConfig;
}

export interface FrontMatterResult {
  text: string;
  metadata: FrontMatterMetadata;
}

/**
 * Extract and parse frontmatter from text, if present, and sets appropriate
 * properties in the provided db.
 * @param text - The text that may have a YAML frontmatter.
 * @returns text with frontmatter stripped out
 */
export function extractFrontMatter(text: string): FrontMatterResult {
  const match = matchFrontMatter(text);
  if (!match) {
    return {
      text,
      metadata: {},
    };
  }

  // Dedent by the captured indent — js-yaml rejects tab-indented documents.
  const indent = match.indent;
  const yamlBody = indent
    ? match.body
        .split('\n')
        .map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line))
        .join('\n')
    : match.body;

  let parsed: FrontMatterMetadata;
  try {
    parsed =
      yaml.load(yamlBody, {
        // To support config, we need JSON schema.
        // https://www.yaml.org/spec/1.2/spec.html#id2803231
        schema: yaml.JSON_SCHEMA,
      }) ?? {};
  } catch (error) {
    const firstNewline = text.indexOf('\n');
    const bodyStartIdx = firstNewline !== -1 ? text.indexOf(match.body, firstNewline + 1) : 0;
    const bodyStartLine =
      bodyStartIdx > 0 ? (text.slice(0, bodyStartIdx).match(/\n/g) ?? []).length + 1 : 2;
    const mark =
      error !== null && typeof error === 'object' && 'mark' in error
        ? (error as { mark?: { line?: unknown; column?: unknown } }).mark
        : undefined;
    const markLine =
      typeof mark?.line === 'number' && Number.isFinite(mark.line) ? Math.max(0, mark.line) : 0;
    const markCol =
      typeof mark?.column === 'number' && Number.isFinite(mark.column)
        ? Math.max(0, mark.column)
        : 0;
    attachFrontmatterYamlDiagnostic(
      error,
      text,
      bodyStartLine + markLine,
      indent.length + markCol + 1
    );
    throw error;
  }

  // To handle runtime data type changes
  parsed = typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};

  const metadata: FrontMatterMetadata = {};

  // Only add properties that are explicitly supported, if they exist
  if (parsed.displayMode) {
    metadata.displayMode = parsed.displayMode.toString() as GanttDiagramConfig['displayMode'];
  }
  if (parsed.title) {
    metadata.title = parsed.title.toString();
  }
  if (parsed.config) {
    metadata.config = parsed.config;
  }

  return {
    text: text.slice(match.length),
    metadata,
  };
}
