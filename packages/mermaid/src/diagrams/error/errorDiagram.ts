import type { DiagramDefinition } from '../../diagram-api/types.js';
import type { MermaidErrorDiagnostic } from '../../errorDiagnostics.js';
import { renderer } from './errorRenderer.js';

let errorMessage: string | undefined;
let errorDiagnostic: MermaidErrorDiagnostic | undefined;

const db = {
  clear() {
    errorMessage = undefined;
    errorDiagnostic = undefined;
  },
  setErrorMessage(message: string) {
    errorMessage = message;
  },
  getErrorMessage(): string | undefined {
    return errorMessage;
  },
  setErrorDiagnostic(diagnostic: MermaidErrorDiagnostic) {
    errorDiagnostic = diagnostic;
  },
  getErrorDiagnostic(): MermaidErrorDiagnostic | undefined {
    return errorDiagnostic;
  },
};

const diagram: DiagramDefinition = {
  db,
  renderer,
  parser: {
    parse: (): void => {
      return;
    },
  },
};

export default diagram;
