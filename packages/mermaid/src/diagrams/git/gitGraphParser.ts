import type { GitGraph } from '@mermaid-js/parser';
import { parse } from '@mermaid-js/parser';
import type { ParserDefinition } from '../../diagram-api/types.js';
import { registerDiagnosticLocation } from '../../errorDiagnostics.js';
import { log } from '../../logger.js';
import { populateCommonDb } from '../common/populateCommonDb.js';
import { db } from './gitGraphAst.js';
import { commitType } from './gitGraphTypes.js';
import type {
  CheckoutAst,
  CherryPickingAst,
  MergeAst,
  CommitAst,
  BranchAst,
  GitGraphDBParseProvider,
  CommitDB,
  BranchDB,
  MergeDB,
  CherryPickDB,
} from './gitGraphTypes.js';

const stripUnquotedTrailingComment = (line: string): string => {
  let quote: '"' | "'" | undefined;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (quote) {
      if (ch === '\\' && i + 1 < line.length) {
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
    if (ch === '%' && line.charAt(i + 1) === '%') {
      return line.slice(0, i);
    }
  }
  return line;
};

const populate = (ast: GitGraph, db: GitGraphDBParseProvider) => {
  populateCommonDb(ast, db);
  // @ts-ignore: this wont exist if the direction is not specified
  if (ast.dir) {
    // @ts-ignore: this wont exist if the direction is not specified
    db.setDirection(ast.dir);
  }
  for (const statement of ast.statements) {
    try {
      parseStatement(statement, db);
    } catch (error) {
      if (error !== null && typeof error === 'object' && statement.$cstNode) {
        const { start } = statement.$cstNode.range;
        const rawFirstLine = statement.$cstNode.text.split(/\r?\n/, 1)[0] ?? '';
        const firstLine = stripUnquotedTrailingComment(rawFirstLine).trimEnd();
        registerDiagnosticLocation(error, {
          first_line: start.line + 1,
          first_column: start.character,
          last_line: start.line + 1,
          last_column: start.character + firstLine.length,
        });
      }
      throw error;
    }
  }
};

const parseStatement = (statement: any, db: GitGraphDBParseProvider) => {
  const parsers: Record<string, (stmt: any) => void> = {
    Commit: (stmt) => db.commit(parseCommit(stmt)),
    Branch: (stmt) => db.branch(parseBranch(stmt)),
    Merge: (stmt) => db.merge(parseMerge(stmt)),
    Checkout: (stmt) => db.checkout(parseCheckout(stmt)),
    CherryPicking: (stmt) => db.cherryPick(parseCherryPicking(stmt)),
  };

  const parser = parsers[statement.$type];
  if (parser) {
    parser(statement);
  } else {
    log.error(`Unknown statement type: ${statement.$type}`);
  }
};

const parseCommit = (commit: CommitAst): CommitDB => {
  const commitDB: CommitDB = {
    id: commit.id,
    msg: commit.message ?? '',
    type: commit.type !== undefined ? commitType[commit.type] : commitType.NORMAL,
    tags: commit.tags ?? undefined,
  };
  return commitDB;
};

const parseBranch = (branch: BranchAst): BranchDB => {
  const branchDB: BranchDB = {
    name: branch.name,
    order: branch.order ?? 0,
  };
  return branchDB;
};

const parseMerge = (merge: MergeAst): MergeDB => {
  const mergeDB: MergeDB = {
    branch: merge.branch,
    id: merge.id ?? '',
    type: merge.type !== undefined ? commitType[merge.type] : undefined,
    tags: merge.tags ?? undefined,
  };
  return mergeDB;
};

const parseCheckout = (checkout: CheckoutAst): string => {
  const branch = checkout.branch;
  return branch;
};

const parseCherryPicking = (cherryPicking: CherryPickingAst): CherryPickDB => {
  const cherryPickDB: CherryPickDB = {
    id: cherryPicking.id,
    targetId: '',
    tags: cherryPicking.tags?.length === 0 ? undefined : cherryPicking.tags,
    parent: cherryPicking.parent,
  };
  return cherryPickDB;
};

export const parser: ParserDefinition = {
  parse: async (input: string): Promise<void> => {
    const ast: GitGraph = await parse('gitGraph', input);
    log.debug(ast);
    populate(ast, db);
  },
};

if (import.meta.vitest) {
  const { it, expect, describe } = import.meta.vitest;

  const mockDB: GitGraphDBParseProvider = {
    commitType: commitType,
    setDirection: vi.fn(),
    commit: vi.fn(),
    branch: vi.fn(),
    merge: vi.fn(),
    cherryPick: vi.fn(),
    checkout: vi.fn(),
  };

  describe('GitGraph Parser', () => {
    it('should parse a commit statement', () => {
      const commit = {
        $type: 'Commit',
        id: '1',
        message: 'test',
        tags: ['tag1', 'tag2'],
        type: 'NORMAL',
      };
      parseStatement(commit, mockDB);
      expect(mockDB.commit).toHaveBeenCalledWith({
        id: '1',
        msg: 'test',
        tags: ['tag1', 'tag2'],
        type: 0,
      });
    });
    it('should parse a branch statement', () => {
      const branch = {
        $type: 'Branch',
        name: 'newBranch',
        order: 1,
      };
      parseStatement(branch, mockDB);
      expect(mockDB.branch).toHaveBeenCalledWith({ name: 'newBranch', order: 1 });
    });
    it('should parse a checkout statement', () => {
      const checkout = {
        $type: 'Checkout',
        branch: 'newBranch',
      };
      parseStatement(checkout, mockDB);
      expect(mockDB.checkout).toHaveBeenCalledWith('newBranch');
    });
    it('should parse a merge statement', () => {
      const merge = {
        $type: 'Merge',
        branch: 'newBranch',
        id: '1',
        tags: ['tag1', 'tag2'],
        type: 'NORMAL',
      };
      parseStatement(merge, mockDB);
      expect(mockDB.merge).toHaveBeenCalledWith({
        branch: 'newBranch',
        id: '1',
        tags: ['tag1', 'tag2'],
        type: 0,
      });
    });
    it('should parse a cherry picking statement', () => {
      const cherryPick = {
        $type: 'CherryPicking',
        id: '1',
        tags: ['tag1', 'tag2'],
        parent: '2',
      };
      parseStatement(cherryPick, mockDB);
      expect(mockDB.cherryPick).toHaveBeenCalledWith({
        id: '1',
        targetId: '',
        parent: '2',
        tags: ['tag1', 'tag2'],
      });
    });

    it('should parse a langium generated gitGraph ast', () => {
      const dummy: GitGraph = {
        $type: 'GitGraph',
        statements: [],
        accDescr: '',
        accTitle: '',
        title: '',
      };
      const gitGraphAst: GitGraph = {
        $type: 'GitGraph',
        statements: [
          {
            $container: dummy,
            $type: 'Commit',
            id: '1',
            message: 'test',
            tags: ['tag1', 'tag2'],
            type: 'NORMAL',
          },
          {
            $container: dummy,
            $type: 'Branch',
            name: 'newBranch',
            order: 1,
          },
          {
            $container: dummy,
            $type: 'Merge',
            branch: 'newBranch',
            id: '1',
            tags: ['tag1', 'tag2'],
            type: 'NORMAL',
          },
          {
            $container: dummy,
            $type: 'Checkout',
            branch: 'newBranch',
          },
          {
            $container: dummy,
            $type: 'CherryPicking',
            id: '1',
            tags: ['tag1', 'tag2'],
            parent: '2',
          },
        ],
        accDescr: '',
        accTitle: '',
        title: '',
      };

      populate(gitGraphAst, mockDB);

      expect(mockDB.commit).toHaveBeenCalledWith({
        id: '1',
        msg: 'test',
        tags: ['tag1', 'tag2'],
        type: 0,
      });
      expect(mockDB.branch).toHaveBeenCalledWith({ name: 'newBranch', order: 1 });
      expect(mockDB.merge).toHaveBeenCalledWith({
        branch: 'newBranch',
        id: '1',
        tags: ['tag1', 'tag2'],
        type: 0,
      });
      expect(mockDB.checkout).toHaveBeenCalledWith('newBranch');
    });
  });
}
