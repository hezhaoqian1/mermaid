export type {
  BuildErrorDiagnosticOptions,
  DiagnosticError,
  MermaidErrorDiagnostic,
} from './errorDiagnostics.js';
export {
  attachErrorDiagnostic,
  buildErrorDiagnostic,
  formatErrorDiagnostic,
  getVisualColumnWidth,
} from './errorDiagnostics.js';

export class UnknownDiagramError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnknownDiagramError';
  }
}
