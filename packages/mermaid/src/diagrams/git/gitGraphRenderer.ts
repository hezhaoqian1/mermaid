import { select } from 'd3';
import { getConfig, setupGraphViewbox } from '../../diagram-api/diagramAPI.js';
import { log } from '../../logger.js';
import utils from '../../utils.js';
import type { DrawDefinition } from '../../diagram-api/types.js';
import type d3 from 'd3';
import type { Commit, GitGraphDBRenderProvider, DiagramOrientation } from './gitGraphTypes.js';
import { commitType } from './gitGraphTypes.js';
import type { GitGraphDiagramConfig } from '../../config.type.js';

interface BranchPosition {
  pos: number;
  index: number;
}

interface CommitPosition {
  x: number;
  y: number;
}

interface CommitPositionOffset extends CommitPosition {
  posWithOffset: number;
}

interface MeasuredCommitMetrics {
  labelWidth: number;
  labelHeight: number;
  maxTagWidth: number;
  maxTagHeight: number;
  tagCount: number;
}

const SQRT1_2 = Math.SQRT1_2;
const LABEL_CLEARANCE_GAP = 10;
const TAG_HORIZONTAL_GAP = 12;
const BRANCH_BOX_CLEARANCE_GAP = 12;

const toNonNegativeFinite = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

const safeGetBBox = (
  el: SVGGraphicsElement | null | undefined
): { width: number; height: number } => {
  if (!el || typeof el.getBBox !== 'function') {
    return { width: 0, height: 0 };
  }
  const bbox = el.getBBox();
  return {
    width: toNonNegativeFinite(bbox?.width),
    height: toNonNegativeFinite(bbox?.height),
  };
};

const shouldShowCommitLabel = (commit: Commit, gitGraphConfig: GitGraphDiagramConfig): boolean =>
  commit.type !== commitType.CHERRY_PICK &&
  ((Boolean(commit.customId) && commit.type === commitType.MERGE) ||
    commit.type !== commitType.MERGE) &&
  Boolean(gitGraphConfig.showCommitLabel);

/**
 * Exact downward reach (below spineY) of an LR commit label drawn by `drawCommitLabel`.
 */
const getLrCommitLabelDownReach = (
  labelWidth: number,
  labelHeight: number,
  rotateCommitLabel: boolean
): number => {
  if (labelWidth <= 0 && labelHeight <= 0) {
    return 0;
  }
  if (!rotateCommitLabel) {
    return 17.5 + labelHeight;
  }
  // Exact bottom-left corner projection under drawCommitLabel's translate(r_x, r_y) rotate(-45, pos, y)
  return (9.5 + labelHeight) * SQRT1_2 + 10 + (0.5 * SQRT1_2 + 8.5 / 25) * labelWidth;
};

/**
 * Exact leftward offset (relative to commit `pos`) of an LR commit label drawn by `drawCommitLabel`.
 */
const getLrCommitLabelMinXOffset = (
  labelWidth: number,
  labelHeight: number,
  rotateCommitLabel: boolean
): number => {
  if (labelWidth <= 0 && labelHeight <= 0) {
    return 0;
  }
  if (!rotateCommitLabel) {
    return LAYOUT_OFFSET - labelWidth / 2 - PY;
  }
  // Exact top-left corner (dx = 8 - w/2, dy = 13.5) projection under translate(r_x, r_y) rotate(-45, pos, y)
  return 21.5 * SQRT1_2 - 7.5 - 3.8 - (0.5 * SQRT1_2 + 9.5 / 25) * labelWidth;
};

const measureCommitMetrics = (
  diagram: d3.Selection<d3.BaseType, unknown, HTMLElement, unknown>,
  commits: Map<string, Commit>,
  gitGraphConfig: GitGraphDiagramConfig
): Map<string, MeasuredCommitMetrics> => {
  const metrics = new Map<string, MeasuredCommitMetrics>();
  const measureGroup = diagram.append('g').attr('class', 'commit-labels');
  try {
    for (const commit of commits.values()) {
      let labelWidth = 0;
      let labelHeight = 0;
      if (shouldShowCommitLabel(commit, gitGraphConfig)) {
        const text = measureGroup.append('text').attr('class', 'commit-label').text(commit.id);
        const box = safeGetBBox(text.node());
        labelWidth = box.width;
        labelHeight = box.height;
        text.remove();
      }
      let maxTagWidth = 0;
      let maxTagHeight = 0;
      const tagCount = commit.tags.length;
      if (tagCount > 0) {
        for (const tagValue of commit.tags) {
          const tag = measureGroup.append('text').attr('class', 'tag-label').text(tagValue);
          const box = safeGetBBox(tag.node());
          maxTagWidth = Math.max(maxTagWidth, box.width);
          maxTagHeight = Math.max(maxTagHeight, box.height);
          tag.remove();
        }
      }
      metrics.set(commit.id, {
        labelWidth,
        labelHeight,
        maxTagWidth,
        maxTagHeight,
        tagCount,
      });
    }
  } finally {
    measureGroup.remove();
  }
  return metrics;
};

const LAYOUT_OFFSET = 10;
const COMMIT_STEP = 40;
const PX = 4;
const PY = 2;

const THEME_COLOR_LIMIT = 8;

/**
 * Themes that use redux-style geometry — smaller commit bullets, sharper label edges.
 * Note: neo themes are intentionally excluded; they use standard geometry.
 */
const REDUX_GEOMETRY_THEMES = new Set(['redux', 'redux-dark', 'redux-color', 'redux-dark-color']);

/** Vertical padding inside the LR branch label rect for redux themes (`drawBranches` `labelPaddingY`). */
const REDUX_BRANCH_LABEL_PADDING_Y = 12;

/**
 * Themes that use per-branch color cycling with a non-default first color
 * (avoidDefaultColor logic in calcColorIndex).
 */
const COLOR_THEMES = new Set(['redux-color', 'redux-dark-color']);

/** Themes rendered on a dark background. */
const DARK_THEMES = new Set(['dark', 'redux-dark', 'redux-dark-color', 'neo-dark']);

/**
 * Map a raw branch index to a CSS color-class index.
 * When avoidMainColor is true (redux-color / redux-dark-color themes only),
 * non-main branches cycle through 1…(limit-1) so color 0 is never reused.
 * For all other themes the plain modulo is used.
 */
export const calcColorIndex = (
  rawIndex: number,
  limit: number,
  avoidDefaultColor = false
): number => {
  if (avoidDefaultColor && rawIndex > 0) {
    return ((rawIndex - 1) % (limit - 1)) + 1;
  }
  return rawIndex % limit;
};
const branchPos = new Map<string, BranchPosition>();
const commitPos = new Map<string, CommitPosition>();
const defaultPos = 30;

let allCommitsDict = new Map();
let lanes: number[] = [];
let maxPos = 0;
let dir: DiagramOrientation = 'LR';

const clear = () => {
  branchPos.clear();
  commitPos.clear();
  allCommitsDict.clear();
  maxPos = 0;
  lanes = [];
  dir = 'LR';
};

const drawText = (txt: string | string[]) => {
  const svgLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  const rows = typeof txt === 'string' ? txt.split(/\\n|\n|<br\s*\/?>/gi) : txt;

  rows.forEach((row) => {
    const tspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
    tspan.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    tspan.setAttribute('dy', '1em');
    tspan.setAttribute('x', '0');
    tspan.setAttribute('class', 'row');
    tspan.textContent = row.trim();
    svgLabel.appendChild(tspan);
  });

  return svgLabel;
};

const findClosestParent = (parents: string[]): string | undefined => {
  let closestParent: string | undefined;
  let comparisonFunc;
  let targetPosition: number;
  if (dir === 'BT') {
    comparisonFunc = (a: number, b: number) => a <= b;
    targetPosition = Infinity;
  } else {
    comparisonFunc = (a: number, b: number) => a >= b;
    targetPosition = 0;
  }

  parents.forEach((parent) => {
    const parentPosition =
      dir === 'TB' || dir == 'BT' ? commitPos.get(parent)?.y : commitPos.get(parent)?.x;

    if (parentPosition !== undefined && comparisonFunc(parentPosition, targetPosition)) {
      closestParent = parent;
      targetPosition = parentPosition;
    }
  });

  return closestParent;
};

const findClosestParentBT = (parents: string[]) => {
  let closestParent = '';
  let maxPosition = Infinity;

  parents.forEach((parent) => {
    const parentPosition = commitPos.get(parent)!.y;
    if (parentPosition <= maxPosition) {
      closestParent = parent;
      maxPosition = parentPosition;
    }
  });
  return closestParent || undefined;
};

const setParallelBTPos = (
  sortedKeys: string[],
  commits: Map<string, Commit>,
  defaultPos: number
) => {
  let curPos = defaultPos;
  let maxPosition = defaultPos;
  const roots: Commit[] = [];

  sortedKeys.forEach((key) => {
    const commit = commits.get(key);
    if (!commit) {
      throw new Error(`Commit not found for key ${key}`);
    }

    if (commit.parents.length) {
      curPos = calculateCommitPosition(commit);
      maxPosition = Math.max(curPos, maxPosition);
    } else {
      roots.push(commit);
    }
    setCommitPosition(commit, curPos);
  });

  curPos = maxPosition;
  roots.forEach((commit) => {
    setRootPosition(commit, curPos, defaultPos);
  });
  sortedKeys.forEach((key) => {
    const commit = commits.get(key);

    if (commit?.parents.length) {
      const closestParent = findClosestParentBT(commit.parents)!;
      curPos = commitPos.get(closestParent)!.y - COMMIT_STEP;
      if (curPos <= maxPosition) {
        maxPosition = curPos;
      }
      const x = branchPos.get(commit.branch)!.pos;
      const y = curPos - LAYOUT_OFFSET;
      commitPos.set(commit.id, { x: x, y: y });
    }
  });
};

const findClosestParentPos = (commit: Commit): number => {
  const closestParent = findClosestParent(commit.parents.filter((p) => p !== null));
  if (!closestParent) {
    throw new Error(`Closest parent not found for commit ${commit.id}`);
  }

  const closestParentPos = commitPos.get(closestParent)?.y;
  if (closestParentPos === undefined) {
    throw new Error(`Closest parent position not found for commit ${commit.id}`);
  }
  return closestParentPos;
};

const calculateCommitPosition = (commit: Commit): number => {
  const closestParentPos = findClosestParentPos(commit);
  return closestParentPos + COMMIT_STEP;
};

const setCommitPosition = (commit: Commit, curPos: number): CommitPosition => {
  const branch = branchPos.get(commit.branch);

  if (!branch) {
    throw new Error(`Branch not found for commit ${commit.id}`);
  }

  const x = branch.pos;
  const y = curPos + LAYOUT_OFFSET;
  commitPos.set(commit.id, { x, y });
  return { x, y };
};

const setRootPosition = (commit: Commit, curPos: number, defaultPos: number) => {
  const branch = branchPos.get(commit.branch);
  if (!branch) {
    throw new Error(`Branch not found for commit ${commit.id}`);
  }

  const y = curPos + defaultPos;
  const x = branch.pos;
  commitPos.set(commit.id, { x, y });
};

const drawCommitBullet = (
  gBullets: d3.Selection<SVGGElement, unknown, HTMLElement, any>,
  commit: Commit,
  commitPosition: CommitPositionOffset,
  typeClass: string,
  branchIndex: number,
  commitSymbolType: number
) => {
  const { theme } = getConfig();
  const useReduxGeometry = REDUX_GEOMETRY_THEMES.has(theme ?? '');
  const useColorTheme = COLOR_THEMES.has(theme ?? '');
  const isDark = DARK_THEMES.has(theme ?? '');
  if (commitSymbolType === commitType.HIGHLIGHT) {
    gBullets
      .append('rect')
      .attr('x', commitPosition.x - 10 + (useReduxGeometry ? 3 : 0))
      .attr('y', commitPosition.y - 10 + (useReduxGeometry ? 3 : 0))
      .attr('width', useReduxGeometry ? 14 : 20)
      .attr('height', useReduxGeometry ? 14 : 20)
      .attr(
        'class',
        `commit ${commit.id} commit-highlight${calcColorIndex(branchIndex, THEME_COLOR_LIMIT, useColorTheme)} ${typeClass}-outer`
      );
    gBullets
      .append('rect')
      .attr('x', commitPosition.x - 6 + (useReduxGeometry ? 2 : 0))
      .attr('y', commitPosition.y - 6 + (useReduxGeometry ? 2 : 0))
      .attr('width', useReduxGeometry ? 8 : 12)
      .attr('height', useReduxGeometry ? 8 : 12)
      .attr(
        'class',
        `commit ${commit.id} commit${calcColorIndex(branchIndex, THEME_COLOR_LIMIT, useColorTheme)} ${typeClass}-inner`
      );
  } else if (commitSymbolType === commitType.CHERRY_PICK) {
    gBullets
      .append('circle')
      .attr('cx', commitPosition.x)
      .attr('cy', commitPosition.y)
      .attr('r', useReduxGeometry ? 7 : 10)
      .attr('class', `commit ${commit.id} ${typeClass}`);
    gBullets
      .append('circle')
      .attr('cx', commitPosition.x - 3)
      .attr('cy', commitPosition.y + 2)
      .attr('r', useReduxGeometry ? 2.5 : 2.75)
      .attr('fill', isDark ? '#000000' : '#fff')
      .attr('class', `commit ${commit.id} ${typeClass}`);
    gBullets
      .append('circle')
      .attr('cx', commitPosition.x + 3)
      .attr('cy', commitPosition.y + 2)
      .attr('r', useReduxGeometry ? 2.5 : 2.75)
      .attr('fill', isDark ? '#000000' : '#fff')
      .attr('class', `commit ${commit.id} ${typeClass}`);
    gBullets
      .append('line')
      .attr('x1', commitPosition.x + 3)
      .attr('y1', commitPosition.y + 1)
      .attr('x2', commitPosition.x)
      .attr('y2', commitPosition.y - 5)
      .attr('stroke', isDark ? '#000000' : '#fff')
      .attr('class', `commit ${commit.id} ${typeClass}`);
    gBullets
      .append('line')
      .attr('x1', commitPosition.x - 3)
      .attr('y1', commitPosition.y + 1)
      .attr('x2', commitPosition.x)
      .attr('y2', commitPosition.y - 5)
      .attr('stroke', isDark ? '#000000' : '#fff')
      .attr('class', `commit ${commit.id} ${typeClass}`);
  } else {
    const circle = gBullets.append('circle');
    circle.attr('cx', commitPosition.x);
    circle.attr('cy', commitPosition.y);
    circle.attr('r', useReduxGeometry ? 7 : 10);
    circle.attr(
      'class',
      `commit ${commit.id} commit${calcColorIndex(branchIndex, THEME_COLOR_LIMIT, useColorTheme)}`
    );
    if (commitSymbolType === commitType.MERGE) {
      const circle2 = gBullets.append('circle');
      circle2.attr('cx', commitPosition.x);
      circle2.attr('cy', commitPosition.y);
      circle2.attr('r', useReduxGeometry ? 5 : 6);
      circle2.attr(
        'class',
        `commit ${typeClass} ${commit.id} commit${calcColorIndex(branchIndex, THEME_COLOR_LIMIT, useColorTheme)}`
      );
    }
    if (commitSymbolType === commitType.REVERSE) {
      const cross = gBullets.append('path');
      const constValue = useReduxGeometry ? 4 : 5;
      cross
        .attr(
          'd',
          `M ${commitPosition.x - constValue},${commitPosition.y - constValue}L${commitPosition.x + constValue},${commitPosition.y + constValue}M${commitPosition.x - constValue},${commitPosition.y + constValue}L${commitPosition.x + constValue},${commitPosition.y - constValue}`
        )
        .attr(
          'class',
          `commit ${typeClass} ${commit.id} commit${calcColorIndex(branchIndex, THEME_COLOR_LIMIT, useColorTheme)}`
        );
    }
  }
};

const drawCommitLabel = (
  gLabels: d3.Selection<SVGGElement, unknown, HTMLElement, any>,
  commit: Commit,
  commitPosition: CommitPositionOffset,
  pos: number,
  gitGraphConfig: GitGraphDiagramConfig
) => {
  if (
    commit.type !== commitType.CHERRY_PICK &&
    ((commit.customId && commit.type === commitType.MERGE) || commit.type !== commitType.MERGE) &&
    gitGraphConfig.showCommitLabel
  ) {
    const wrapper = gLabels.append('g');
    const labelBkg = wrapper.insert('rect').attr('class', 'commit-label-bkg');
    const text = wrapper
      .append('text')
      .attr('x', pos)
      .attr('y', commitPosition.y + 25)
      .attr('class', 'commit-label')
      .text(commit.id);
    const bbox = text.node()?.getBBox();

    if (bbox) {
      labelBkg
        .attr('x', commitPosition.posWithOffset - bbox.width / 2 - PY)
        .attr('y', commitPosition.y + 13.5)
        .attr('width', bbox.width + 2 * PY)
        .attr('height', bbox.height + 2 * PY);

      if (dir === 'TB' || dir === 'BT') {
        labelBkg
          .attr('x', commitPosition.x - (bbox.width + 4 * PX + 5))
          .attr('y', commitPosition.y - 12);
        text
          .attr('x', commitPosition.x - (bbox.width + 4 * PX))
          .attr('y', commitPosition.y + bbox.height - 12);
      } else {
        text.attr('x', commitPosition.posWithOffset - bbox.width / 2);
      }

      if (gitGraphConfig.rotateCommitLabel) {
        if (dir === 'TB' || dir === 'BT') {
          text.attr(
            'transform',
            'rotate(' + -45 + ', ' + commitPosition.x + ', ' + commitPosition.y + ')'
          );
          labelBkg.attr(
            'transform',
            'rotate(' + -45 + ', ' + commitPosition.x + ', ' + commitPosition.y + ')'
          );
        } else {
          const r_x = -7.5 - ((bbox.width + 10) / 25) * 9.5;
          const r_y = 10 + (bbox.width / 25) * 8.5;
          wrapper.attr(
            'transform',
            'translate(' +
              r_x +
              ', ' +
              r_y +
              ') rotate(' +
              -45 +
              ', ' +
              pos +
              ', ' +
              commitPosition.y +
              ')'
          );
        }
      }
    }
  }
};

const drawCommitTags = (
  gLabels: d3.Selection<SVGGElement, unknown, HTMLElement, any>,
  commit: Commit,
  commitPosition: CommitPositionOffset,
  pos: number
) => {
  if (commit.tags.length > 0) {
    let yOffset = 0;
    let maxTagBboxWidth = 0;
    let maxTagBboxHeight = 0;
    const tagElements = [];

    for (const tagValue of commit.tags.reverse()) {
      const rect = gLabels.insert('polygon');
      const hole = gLabels.append('circle');
      const tag = gLabels
        .append('text')
        .attr('y', commitPosition.y - 16 - yOffset)
        .attr('class', 'tag-label')
        .text(tagValue);
      const tagBbox = tag.node()?.getBBox();
      if (!tagBbox) {
        throw new Error('Tag bbox not found');
      }

      maxTagBboxWidth = Math.max(maxTagBboxWidth, tagBbox.width);
      maxTagBboxHeight = Math.max(maxTagBboxHeight, tagBbox.height);

      tag.attr('x', commitPosition.posWithOffset - tagBbox.width / 2);

      tagElements.push({
        tag,
        hole,
        rect,
        yOffset,
      });

      yOffset += 20;
    }

    for (const { tag, hole, rect, yOffset } of tagElements) {
      const h2 = maxTagBboxHeight / 2;
      const ly = commitPosition.y - 19.2 - yOffset;
      rect.attr('class', 'tag-label-bkg').attr(
        'points',
        `
      ${pos - maxTagBboxWidth / 2 - PX / 2},${ly + PY}  
      ${pos - maxTagBboxWidth / 2 - PX / 2},${ly - PY}
      ${commitPosition.posWithOffset - maxTagBboxWidth / 2 - PX},${ly - h2 - PY}
      ${commitPosition.posWithOffset + maxTagBboxWidth / 2 + PX},${ly - h2 - PY}
      ${commitPosition.posWithOffset + maxTagBboxWidth / 2 + PX},${ly + h2 + PY}
      ${commitPosition.posWithOffset - maxTagBboxWidth / 2 - PX},${ly + h2 + PY}`
      );

      hole
        .attr('cy', ly)
        .attr('cx', pos - maxTagBboxWidth / 2 + PX / 2)
        .attr('r', 1.5)
        .attr('class', 'tag-hole');

      if (dir === 'TB' || dir === 'BT') {
        const yOrigin = pos + yOffset;

        rect
          .attr('class', 'tag-label-bkg')
          .attr(
            'points',
            `
        ${commitPosition.x},${yOrigin + 2}
        ${commitPosition.x},${yOrigin - 2}
        ${commitPosition.x + LAYOUT_OFFSET},${yOrigin - h2 - 2}
        ${commitPosition.x + LAYOUT_OFFSET + maxTagBboxWidth + 4},${yOrigin - h2 - 2}
        ${commitPosition.x + LAYOUT_OFFSET + maxTagBboxWidth + 4},${yOrigin + h2 + 2}
        ${commitPosition.x + LAYOUT_OFFSET},${yOrigin + h2 + 2}`
          )
          .attr('transform', 'translate(12,12) rotate(45, ' + commitPosition.x + ',' + pos + ')');
        hole
          .attr('cx', commitPosition.x + PX / 2)
          .attr('cy', yOrigin)
          .attr('transform', 'translate(12,12) rotate(45, ' + commitPosition.x + ',' + pos + ')');
        tag
          .attr('x', commitPosition.x + 5)
          .attr('y', yOrigin + 3)
          .attr('transform', 'translate(14,14) rotate(45, ' + commitPosition.x + ',' + pos + ')');
      }
    }
  }
};

const getCommitClassType = (commit: Commit): string => {
  const commitSymbolType = commit.customType ?? commit.type;
  switch (commitSymbolType) {
    case commitType.NORMAL:
      return 'commit-normal';
    case commitType.REVERSE:
      return 'commit-reverse';
    case commitType.HIGHLIGHT:
      return 'commit-highlight';
    case commitType.MERGE:
      return 'commit-merge';
    case commitType.CHERRY_PICK:
      return 'commit-cherry-pick';
    default:
      return 'commit-normal';
  }
};

const calculatePosition = (
  commit: Commit,
  dir: string,
  pos: number,
  commitPos: Map<string, CommitPosition>
): number => {
  const defaultCommitPosition = { x: 0, y: 0 }; // Default position if commit is not found

  if (commit.parents.length > 0) {
    const closestParent = findClosestParent(commit.parents);
    if (closestParent) {
      const parentPosition = commitPos.get(closestParent) ?? defaultCommitPosition;

      if (dir === 'TB') {
        return parentPosition.y + COMMIT_STEP;
      } else if (dir === 'BT') {
        const currentPosition = commitPos.get(commit.id) ?? defaultCommitPosition;
        return currentPosition.y - COMMIT_STEP;
      } else {
        return parentPosition.x + COMMIT_STEP;
      }
    }
  } else {
    if (dir === 'TB') {
      return defaultPos;
    } else if (dir === 'BT') {
      const currentPosition = commitPos.get(commit.id) ?? defaultCommitPosition;
      return currentPosition.y - COMMIT_STEP;
    } else {
      return 0;
    }
  }
  return 0;
};

const getCommitPosition = (
  commit: Commit,
  pos: number,
  isParallelCommits: boolean
): CommitPositionOffset => {
  const posWithOffset = dir === 'BT' && isParallelCommits ? pos : pos + LAYOUT_OFFSET;
  const branchY = branchPos.get(commit.branch)?.pos;
  const x = dir === 'TB' || dir === 'BT' ? branchPos.get(commit.branch)?.pos : posWithOffset;
  if (x === undefined || branchY === undefined) {
    throw new Error(`Position were undefined for commit ${commit.id}`);
  }
  const useReduxGeometry = REDUX_GEOMETRY_THEMES.has(getConfig().theme ?? '');
  const y =
    dir === 'TB' || dir === 'BT'
      ? posWithOffset
      : branchY + (useReduxGeometry ? REDUX_BRANCH_LABEL_PADDING_Y / 2 + 1 : -2);
  return { x, y, posWithOffset };
};

const drawCommits = (
  svg: d3.Selection<d3.BaseType, unknown, HTMLElement, any>,
  commits: Map<string, Commit>,
  modifyGraph: boolean,
  gitGraphConfig: GitGraphDiagramConfig,
  commitMetrics?: Map<string, MeasuredCommitMetrics>
) => {
  const gBullets = svg.append('g').attr('class', 'commit-bullets');
  const gLabels = svg.append('g').attr('class', 'commit-labels');
  let pos = dir === 'TB' || dir === 'BT' ? defaultPos : 0;
  const keys = [...commits.keys()];
  const isParallelCommits = gitGraphConfig.parallelCommits ?? false;
  const rotateCommitLabel = gitGraphConfig.rotateCommitLabel ?? false;
  const lastTagRightByBranch = new Map<string, number>();
  const lastHorizontalLabelRightByBranch = new Map<string, number>();

  const sortKeys = (a: string, b: string) => {
    const seqA = commits.get(a)?.seq;
    const seqB = commits.get(b)?.seq;
    return seqA !== undefined && seqB !== undefined ? seqA - seqB : 0;
  };

  let sortedKeys = keys.sort(sortKeys);
  if (dir === 'BT') {
    if (isParallelCommits) {
      setParallelBTPos(sortedKeys, commits, pos);
    }
    sortedKeys = sortedKeys.reverse();
  }

  sortedKeys.forEach((key) => {
    const commit = commits.get(key);
    if (!commit) {
      throw new Error(`Commit not found for key ${key}`);
    }
    if (isParallelCommits) {
      pos = calculatePosition(commit, dir, pos, commitPos);
    }

    // In LR orientation, prevent adjacent wide tags or horizontal commit labels on the same branch
    // from overlapping horizontally while keeping short ASCII spacing completely unchanged.
    if (dir === 'LR' && commitMetrics) {
      const m = commitMetrics.get(commit.id);
      if (m) {
        let minCommitPos = pos;
        if (m.tagCount > 0 && m.maxTagWidth > 0) {
          const prevTagRight = lastTagRightByBranch.get(commit.branch);
          if (prevTagRight !== undefined) {
            const neededPos = prevTagRight + m.maxTagWidth / 2 + PX / 2 + TAG_HORIZONTAL_GAP;
            if (neededPos > minCommitPos) {
              minCommitPos = Math.ceil(neededPos);
            }
          }
        }
        if (!rotateCommitLabel && m.labelWidth > 0) {
          const prevLabelRight = lastHorizontalLabelRightByBranch.get(commit.branch);
          if (prevLabelRight !== undefined) {
            const neededPos =
              prevLabelRight + m.labelWidth / 2 + PY - LAYOUT_OFFSET + TAG_HORIZONTAL_GAP;
            if (neededPos > minCommitPos) {
              minCommitPos = Math.ceil(neededPos);
            }
          }
        }
        pos = minCommitPos;
        const commitX = pos + LAYOUT_OFFSET;
        if (m.tagCount > 0 && m.maxTagWidth > 0) {
          lastTagRightByBranch.set(commit.branch, commitX + m.maxTagWidth / 2 + PX);
        }
        if (!rotateCommitLabel && m.labelWidth > 0) {
          lastHorizontalLabelRightByBranch.set(commit.branch, commitX + m.labelWidth / 2 + PY);
        }
      }
    }

    const commitPosition = getCommitPosition(commit, pos, isParallelCommits);
    // Don't draw the commits now but calculate the positioning which is used by the branch lines etc.
    if (modifyGraph) {
      const typeClass = getCommitClassType(commit);
      const commitSymbolType = commit.customType ?? commit.type;
      const branchIndex = branchPos.get(commit.branch)?.index ?? 0;
      drawCommitBullet(gBullets, commit, commitPosition, typeClass, branchIndex, commitSymbolType);
      drawCommitLabel(gLabels, commit, commitPosition, pos, gitGraphConfig);
      drawCommitTags(gLabels, commit, commitPosition, pos);
    }
    if (dir === 'TB' || dir === 'BT') {
      commitPos.set(commit.id, { x: commitPosition.x, y: commitPosition.posWithOffset });
    } else {
      commitPos.set(commit.id, { x: commitPosition.posWithOffset, y: commitPosition.y });
    }
    pos = dir === 'BT' && isParallelCommits ? pos + COMMIT_STEP : pos + COMMIT_STEP + LAYOUT_OFFSET;
    if (pos > maxPos) {
      maxPos = pos;
    }
  });
};

const shouldRerouteArrow = (
  commitA: Commit,
  commitB: Commit,
  p1: CommitPosition,
  p2: CommitPosition,
  allCommits: Map<string, Commit>
) => {
  const commitBIsFurthest = dir === 'TB' || dir === 'BT' ? p1.x < p2.x : p1.y < p2.y;
  const branchToGetCurve = commitBIsFurthest ? commitB.branch : commitA.branch;
  const isOnBranchToGetCurve = (x: Commit) => x.branch === branchToGetCurve;
  const isBetweenCommits = (x: Commit) => x.seq > commitA.seq && x.seq < commitB.seq;
  return [...allCommits.values()].some((commitX) => {
    return isBetweenCommits(commitX) && isOnBranchToGetCurve(commitX);
  });
};

const findLane = (y1: number, y2: number, depth = 0): number => {
  const candidate = y1 + Math.abs(y1 - y2) / 2;
  if (depth > 5) {
    return candidate;
  }

  const ok = lanes.every((lane) => Math.abs(lane - candidate) >= 10);
  if (ok) {
    lanes.push(candidate);
    return candidate;
  }
  const diff = Math.abs(y1 - y2);
  return findLane(y1, y2 - diff / 5, depth + 1);
};

const drawArrow = (
  svg: d3.Selection<SVGGElement, unknown, HTMLElement, any>,
  commitA: Commit,
  commitB: Commit,
  allCommits: Map<string, Commit>
) => {
  const { theme: arrowTheme } = getConfig();
  const useColorTheme = COLOR_THEMES.has(arrowTheme ?? '');
  const p1 = commitPos.get(commitA.id); // arrowStart
  const p2 = commitPos.get(commitB.id); // arrowEnd
  if (p1 === undefined || p2 === undefined) {
    throw new Error(`Commit positions not found for commits ${commitA.id} and ${commitB.id}`);
  }
  const arrowNeedsRerouting = shouldRerouteArrow(commitA, commitB, p1, p2, allCommits);
  // log.debug('drawArrow', p1, p2, arrowNeedsRerouting, commitA.id, commitB.id);

  // Lower-right quadrant logic; top-left is 0,0

  let arc = '';
  let arc2 = '';
  let radius = 0;
  let offset = 0;

  let colorClassNum = branchPos.get(commitB.branch)?.index;
  if (commitB.type === commitType.MERGE && commitA.id !== commitB.parents[0]) {
    colorClassNum = branchPos.get(commitA.branch)?.index;
  }

  let lineDef;
  if (arrowNeedsRerouting) {
    arc = 'A 10 10, 0, 0, 0,';
    arc2 = 'A 10 10, 0, 0, 1,';
    radius = 10;
    offset = 10;

    const lineY = p1.y < p2.y ? findLane(p1.y, p2.y) : findLane(p2.y, p1.y);

    const lineX = p1.x < p2.x ? findLane(p1.x, p2.x) : findLane(p2.x, p1.x);

    if (dir === 'TB') {
      if (p1.x < p2.x) {
        // Source commit is on branch position left of destination commit
        // so render arrow rightward with colour of destination branch

        lineDef = `M ${p1.x} ${p1.y} L ${lineX - radius} ${p1.y} ${arc2} ${lineX} ${
          p1.y + offset
        } L ${lineX} ${p2.y - radius} ${arc} ${lineX + offset} ${p2.y} L ${p2.x} ${p2.y}`;
      } else {
        // Source commit is on branch position right of destination commit
        // so render arrow leftward with colour of source branch

        colorClassNum = branchPos.get(commitA.branch)?.index;

        lineDef = `M ${p1.x} ${p1.y} L ${lineX + radius} ${p1.y} ${arc} ${lineX} ${p1.y + offset} L ${lineX} ${p2.y - radius} ${arc2} ${lineX - offset} ${p2.y} L ${p2.x} ${p2.y}`;
      }
    } else if (dir === 'BT') {
      if (p1.x < p2.x) {
        // Source commit is on branch position left of destination commit
        // so render arrow rightward with colour of destination branch

        lineDef = `M ${p1.x} ${p1.y} L ${lineX - radius} ${p1.y} ${arc} ${lineX} ${p1.y - offset} L ${lineX} ${p2.y + radius} ${arc2} ${lineX + offset} ${p2.y} L ${p2.x} ${p2.y}`;
      } else {
        // Source commit is on branch position right of destination commit
        // so render arrow leftward with colour of source branch

        colorClassNum = branchPos.get(commitA.branch)?.index;

        lineDef = `M ${p1.x} ${p1.y} L ${lineX + radius} ${p1.y} ${arc2} ${lineX} ${p1.y - offset} L ${lineX} ${p2.y + radius} ${arc} ${lineX - offset} ${p2.y} L ${p2.x} ${p2.y}`;
      }
    } else {
      if (p1.y < p2.y) {
        // Source commit is on branch positioned above destination commit
        // so render arrow downward with colour of destination branch

        lineDef = `M ${p1.x} ${p1.y} L ${p1.x} ${lineY - radius} ${arc} ${
          p1.x + offset
        } ${lineY} L ${p2.x - radius} ${lineY} ${arc2} ${p2.x} ${lineY + offset} L ${p2.x} ${p2.y}`;
      } else {
        // Source commit is on branch positioned below destination commit
        // so render arrow upward with colour of source branch

        colorClassNum = branchPos.get(commitA.branch)?.index;

        lineDef = `M ${p1.x} ${p1.y} L ${p1.x} ${lineY + radius} ${arc2} ${
          p1.x + offset
        } ${lineY} L ${p2.x - radius} ${lineY} ${arc} ${p2.x} ${lineY - offset} L ${p2.x} ${p2.y}`;
      }
    }
  } else {
    arc = 'A 20 20, 0, 0, 0,';
    arc2 = 'A 20 20, 0, 0, 1,';
    radius = 20;
    offset = 20;

    if (dir === 'TB') {
      if (p1.x < p2.x) {
        if (commitB.type === commitType.MERGE && commitA.id !== commitB.parents[0]) {
          lineDef = `M ${p1.x} ${p1.y} L ${p1.x} ${p2.y - radius} ${arc} ${p1.x + offset} ${
            p2.y
          } L ${p2.x} ${p2.y}`;
        } else {
          lineDef = `M ${p1.x} ${p1.y} L ${p2.x - radius} ${p1.y} ${arc2} ${p2.x} ${
            p1.y + offset
          } L ${p2.x} ${p2.y}`;
        }
      }

      if (p1.x > p2.x) {
        arc = 'A 20 20, 0, 0, 0,';
        arc2 = 'A 20 20, 0, 0, 1,';
        radius = 20;
        offset = 20;
        if (commitB.type === commitType.MERGE && commitA.id !== commitB.parents[0]) {
          lineDef = `M ${p1.x} ${p1.y} L ${p1.x} ${p2.y - radius} ${arc2} ${p1.x - offset} ${
            p2.y
          } L ${p2.x} ${p2.y}`;
        } else {
          lineDef = `M ${p1.x} ${p1.y} L ${p2.x + radius} ${p1.y} ${arc} ${p2.x} ${
            p1.y + offset
          } L ${p2.x} ${p2.y}`;
        }
      }
      if (p1.x === p2.x) {
        lineDef = `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
      }
    } else if (dir === 'BT') {
      if (p1.x < p2.x) {
        if (commitB.type === commitType.MERGE && commitA.id !== commitB.parents[0]) {
          lineDef = `M ${p1.x} ${p1.y} L ${p1.x} ${p2.y + radius} ${arc2} ${p1.x + offset} ${
            p2.y
          } L ${p2.x} ${p2.y}`;
        } else {
          lineDef = `M ${p1.x} ${p1.y} L ${p2.x - radius} ${p1.y} ${arc} ${p2.x} ${
            p1.y - offset
          } L ${p2.x} ${p2.y}`;
        }
      }
      if (p1.x > p2.x) {
        arc = 'A 20 20, 0, 0, 0,';
        arc2 = 'A 20 20, 0, 0, 1,';
        radius = 20;
        offset = 20;

        if (commitB.type === commitType.MERGE && commitA.id !== commitB.parents[0]) {
          lineDef = `M ${p1.x} ${p1.y} L ${p1.x} ${p2.y + radius} ${arc} ${p1.x - offset} ${
            p2.y
          } L ${p2.x} ${p2.y}`;
        } else {
          lineDef = `M ${p1.x} ${p1.y} L ${p2.x + radius} ${p1.y} ${arc2} ${p2.x} ${
            p1.y - offset
          } L ${p2.x} ${p2.y}`;
        }
      }

      if (p1.x === p2.x) {
        lineDef = `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
      }
    } else {
      if (p1.y < p2.y) {
        if (commitB.type === commitType.MERGE && commitA.id !== commitB.parents[0]) {
          lineDef = `M ${p1.x} ${p1.y} L ${p2.x - radius} ${p1.y} ${arc2} ${p2.x} ${
            p1.y + offset
          } L ${p2.x} ${p2.y}`;
        } else {
          lineDef = `M ${p1.x} ${p1.y} L ${p1.x} ${p2.y - radius} ${arc} ${p1.x + offset} ${
            p2.y
          } L ${p2.x} ${p2.y}`;
        }
      }
      if (p1.y > p2.y) {
        if (commitB.type === commitType.MERGE && commitA.id !== commitB.parents[0]) {
          lineDef = `M ${p1.x} ${p1.y} L ${p2.x - radius} ${p1.y} ${arc} ${p2.x} ${
            p1.y - offset
          } L ${p2.x} ${p2.y}`;
        } else {
          lineDef = `M ${p1.x} ${p1.y} L ${p1.x} ${p2.y + radius} ${arc2} ${p1.x + offset} ${
            p2.y
          } L ${p2.x} ${p2.y}`;
        }
      }

      if (p1.y === p2.y) {
        lineDef = `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
      }
    }
  }
  if (lineDef === undefined) {
    throw new Error('Line definition not found');
  }
  svg
    .append('path')
    .attr('d', lineDef)
    .attr(
      'class',
      'arrow arrow' + calcColorIndex(colorClassNum!, THEME_COLOR_LIMIT, useColorTheme)
    );
};

const drawArrows = (
  svg: d3.Selection<d3.BaseType, unknown, HTMLElement, any>,
  commits: Map<string, Commit>
) => {
  const gArrows = svg.append('g').attr('class', 'commit-arrows');
  [...commits.keys()].forEach((key) => {
    const commit = commits.get(key);

    if (commit!.parents && commit!.parents.length > 0) {
      commit!.parents.forEach((parent) => {
        drawArrow(gArrows, commits.get(parent)!, commit!, commits);
      });
    }
  });
};

const drawBranches = (
  svg: d3.Selection<d3.BaseType, unknown, HTMLElement, any>,
  branches: { name: string }[],
  gitGraphConfig: GitGraphDiagramConfig,
  id: string,
  extraLeftShift = 0
) => {
  const { look, theme, themeVariables } = getConfig();
  const { dropShadow, THEME_COLOR_LIMIT: themeColorLimit } = themeVariables;
  const useReduxGeometry = REDUX_GEOMETRY_THEMES.has(theme ?? '');
  const useColorTheme = COLOR_THEMES.has(theme ?? '');
  const g = svg.append('g');
  branches.forEach((branch, index) => {
    const adjustIndexForTheme = calcColorIndex(
      index,
      useReduxGeometry ? themeColorLimit : THEME_COLOR_LIMIT,
      useColorTheme
    );

    const pos = branchPos.get(branch.name)?.pos;
    if (pos === undefined) {
      throw new Error(`Position not found for branch ${branch.name}`);
    }
    // LR spine Y: bkg rect center, dotted line, and commits all sit here.
    // TB/BT use pos directly (their line attrs are overridden below).
    const spineY =
      dir === 'TB' || dir === 'BT'
        ? pos
        : useReduxGeometry
          ? pos + REDUX_BRANCH_LABEL_PADDING_Y / 2 + 1
          : pos - 2;
    const line = g.append('line');
    line.attr('x1', 0);
    line.attr('y1', spineY);
    line.attr('x2', maxPos);
    line.attr('y2', spineY);
    line.attr('class', 'branch branch' + adjustIndexForTheme);

    if (dir === 'TB') {
      line.attr('y1', defaultPos);
      line.attr('x1', pos);
      line.attr('y2', maxPos);
      line.attr('x2', pos);
    } else if (dir === 'BT') {
      line.attr('y1', maxPos);
      line.attr('x1', pos);
      line.attr('y2', defaultPos);
      line.attr('x2', pos);
    }
    lanes.push(spineY);

    const name = branch.name;

    // Create the actual text element
    const labelElement = drawText(name);
    // Create outer g, edgeLabel, this will be positioned after graph layout
    const bkg = g.insert('rect');
    const branchLabel = g.insert('g').attr('class', 'branchLabel');

    // Create inner g, label, this will be positioned now for centering the text
    const label = branchLabel.insert('g').attr('class', 'label branch-label' + adjustIndexForTheme);

    label.node()!.appendChild(labelElement);
    const bbox = labelElement.getBBox();
    const borderRadius = useReduxGeometry ? 0 : 4;
    const labelPaddingX = useReduxGeometry ? 16 : 0;
    const labelPaddingY = useReduxGeometry ? REDUX_BRANCH_LABEL_PADDING_Y : 0;
    if (look === 'neo') {
      bkg.attr('data-look', `neo`);
    }

    const leftShift = (gitGraphConfig.rotateCommitLabel === true ? 30 : 0) + extraLeftShift;
    bkg
      .attr('class', 'branchLabelBkg label' + adjustIndexForTheme)
      .attr(
        'style',
        look === 'neo' ? `filter:${useReduxGeometry ? `url(#${id}-drop-shadow)` : dropShadow}` : ''
      )
      .attr('rx', borderRadius)
      .attr('ry', borderRadius)
      .attr('x', -bbox.width - 4 - leftShift)
      .attr('y', -bbox.height / 2 + 10)
      .attr('width', bbox.width + 18 + labelPaddingX)
      .attr('height', bbox.height + 4 + labelPaddingY);
    label.attr(
      'transform',
      'translate(' +
        (-bbox.width - 14 - leftShift + labelPaddingX / 2) +
        ', ' +
        (spineY - bbox.height / 2 - 2) +
        ')'
    );
    if (dir === 'TB') {
      bkg.attr('x', pos - bbox.width / 2 - 10).attr('y', 0);
      label.attr('transform', 'translate(' + (pos - bbox.width / 2 - 5) + ', ' + 0 + ')');
      if (useReduxGeometry) {
        bkg.attr('transform', `translate(${-labelPaddingX / 2 - 3}, ${-labelPaddingY - 10})`);
        label.attr(
          'transform',
          'translate(' + (pos - bbox.width / 2 - 5) + ', ' + (-labelPaddingY * 2 + 7) + ')'
        );
      }
    } else if (dir === 'BT') {
      bkg.attr('x', pos - bbox.width / 2 - 10).attr('y', maxPos);
      label.attr('transform', 'translate(' + (pos - bbox.width / 2 - 5) + ', ' + maxPos + ')');
      if (useReduxGeometry) {
        bkg.attr('transform', `translate(${-labelPaddingX / 2 - 3}, ${labelPaddingY + 10})`);
        label.attr(
          'transform',
          'translate(' + (pos - bbox.width / 2 - 5) + ', ' + (maxPos + labelPaddingY * 2 + 4) + ')'
        );
      }
    } else {
      bkg.attr('transform', 'translate(-19, ' + (spineY - 12 - labelPaddingY / 2) + ')');
    }
  });
};

const setBranchPosition = function (
  name: string,
  pos: number,
  index: number,
  bbox: DOMRect,
  rotateCommitLabel: boolean,
  extraStep = 0
): number {
  branchPos.set(name, { pos, index });
  pos +=
    50 +
    (rotateCommitLabel ? 40 : 0) +
    (dir === 'TB' || dir === 'BT' ? toNonNegativeFinite(bbox.width) / 2 : 0) +
    extraStep;
  return pos;
};

const estimateTbBtCommitY = (
  commits: Map<string, Commit>,
  isParallelCommits: boolean
): Map<string, number> => {
  const yByCommit = new Map<string, number>();
  const sortedKeys = [...commits.keys()].sort((a, b) => {
    const seqA = commits.get(a)?.seq;
    const seqB = commits.get(b)?.seq;
    return seqA !== undefined && seqB !== undefined ? seqA - seqB : 0;
  });

  if (dir === 'BT' && isParallelCommits) {
    let curPos = defaultPos;
    let maxPosition = defaultPos;
    const roots: Commit[] = [];
    for (const key of sortedKeys) {
      const commit = commits.get(key);
      if (!commit) {
        continue;
      }
      if (commit.parents.length) {
        let closestParentY = 0;
        for (const p of commit.parents) {
          const py = yByCommit.get(p);
          if (py !== undefined && py >= closestParentY) {
            closestParentY = py;
          }
        }
        curPos = closestParentY + COMMIT_STEP;
        maxPosition = Math.max(curPos, maxPosition);
      } else {
        roots.push(commit);
      }
      yByCommit.set(commit.id, curPos + LAYOUT_OFFSET);
    }
    for (const commit of roots) {
      yByCommit.set(commit.id, maxPosition + defaultPos);
    }
    for (const key of sortedKeys) {
      const commit = commits.get(key);
      if (commit?.parents.length) {
        let closestParentY = Number.POSITIVE_INFINITY;
        for (const p of commit.parents) {
          const py = yByCommit.get(p);
          if (py !== undefined && py <= closestParentY) {
            closestParentY = py;
          }
        }
        if (Number.isFinite(closestParentY)) {
          yByCommit.set(commit.id, closestParentY - COMMIT_STEP - LAYOUT_OFFSET);
        }
      }
    }
    return yByCommit;
  }

  const orderedKeys = dir === 'BT' ? [...sortedKeys].reverse() : sortedKeys;
  let pos = defaultPos;
  for (const key of orderedKeys) {
    const commit = commits.get(key);
    if (!commit) {
      continue;
    }
    if (isParallelCommits) {
      if (commit.parents.length > 0) {
        let closestParentY = 0;
        let found = false;
        for (const p of commit.parents) {
          const py = yByCommit.get(p);
          if (py !== undefined && (!found || py >= closestParentY)) {
            closestParentY = py;
            found = true;
          }
        }
        pos = found ? closestParentY + COMMIT_STEP : defaultPos;
      } else {
        pos = defaultPos;
      }
    }
    yByCommit.set(commit.id, pos + LAYOUT_OFFSET);
    pos += COMMIT_STEP + LAYOUT_OFFSET;
  }
  return yByCommit;
};

interface SweepSpanEvent {
  y: number;
  endY: number;
  reach: number;
  isTag: boolean;
}

const pushMaxReachHeap = (heap: SweepSpanEvent[], item: SweepSpanEvent): void => {
  heap.push(item);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent].reach >= heap[i].reach) {
      break;
    }
    const tmp = heap[parent];
    heap[parent] = heap[i];
    heap[i] = tmp;
    i = parent;
  }
};

const popMaxReachHeap = (heap: SweepSpanEvent[]): void => {
  if (heap.length <= 1) {
    heap.length = 0;
    return;
  }
  heap[0] = heap.pop()!;
  let i = 0;
  const n = heap.length;
  while (true) {
    const left = (i << 1) + 1;
    const right = left + 1;
    let largest = i;
    if (left < n && heap[left].reach > heap[largest].reach) {
      largest = left;
    }
    if (right < n && heap[right].reach > heap[largest].reach) {
      largest = right;
    }
    if (largest === i) {
      break;
    }
    const tmp = heap[i];
    heap[i] = heap[largest];
    heap[largest] = tmp;
    i = largest;
  }
};

/**
 * Computes max(t.rightReach + l.leftReach + clearanceGap) over all tag/label pairs
 * whose vertical intervals satisfy `t.maxY + clearanceGap >= l.minY && l.maxY + clearanceGap >= t.minY`
 * in strict O((T + L) log(T + L)) time using a dual max-heap sweep line.
 */
const computeMaxVerticalOverlapGap = (
  curTags: { minY: number; maxY: number; rightReach: number }[],
  nextLabels: { minY: number; maxY: number; leftReach: number }[],
  clearanceGap: number
): number => {
  if (curTags.length === 0 || nextLabels.length === 0) {
    return 0;
  }
  const events: SweepSpanEvent[] = [];
  for (const t of curTags) {
    if (t.maxY + clearanceGap >= t.minY) {
      events.push({ y: t.minY, endY: t.maxY + clearanceGap, reach: t.rightReach, isTag: true });
    }
  }
  for (const l of nextLabels) {
    if (l.maxY + clearanceGap >= l.minY) {
      events.push({ y: l.minY, endY: l.maxY + clearanceGap, reach: l.leftReach, isTag: false });
    }
  }
  events.sort((a, b) => a.y - b.y);

  const tagHeap: SweepSpanEvent[] = [];
  const labelHeap: SweepSpanEvent[] = [];
  let maxNeeded = 0;

  for (const ev of events) {
    const ownHeap = ev.isTag ? tagHeap : labelHeap;
    const otherHeap = ev.isTag ? labelHeap : tagHeap;
    while (otherHeap.length > 0 && otherHeap[0].endY < ev.y) {
      popMaxReachHeap(otherHeap);
    }
    if (otherHeap.length > 0) {
      maxNeeded = Math.max(maxNeeded, ev.reach + otherHeap[0].reach + clearanceGap);
    }
    pushMaxReachHeap(ownHeap, ev);
  }

  return maxNeeded;
};

const computeBranchStepExtras = (
  branches: { name: string }[],
  branchBBoxes: DOMRect[],
  commitMetrics: Map<string, MeasuredCommitMetrics>,
  commits: Map<string, Commit>,
  rotateCommitLabel: boolean,
  useReduxGeometry: boolean,
  showBranches: boolean,
  isParallelCommits: boolean
): number[] => {
  const extras = branches.map(() => 0);
  if (branches.length <= 1) {
    return extras;
  }

  const labelPaddingX = useReduxGeometry ? 16 : 0;
  const labelPaddingY = useReduxGeometry ? REDUX_BRANCH_LABEL_PADDING_Y : 0;

  // Aggregate per-branch label and tag extents
  const maxLabelDownByBranch = new Map<string, number>();
  const maxTagUpByBranch = new Map<string, number>();
  const maxLabelLeftTbByBranch = new Map<string, number>();
  const maxTagRightTbByBranch = new Map<string, number>();
  const tbLabelSpansByBranch = new Map<
    string,
    { minY: number; maxY: number; leftReach: number }[]
  >();
  const tbTagSpansByBranch = new Map<
    string,
    { minY: number; maxY: number; rightReach: number }[]
  >();
  const tbCommitY =
    dir === 'TB' || dir === 'BT' ? estimateTbBtCommitY(commits, isParallelCommits) : undefined;

  for (const commit of commits.values()) {
    const m = commitMetrics.get(commit.id);
    if (!m) {
      continue;
    }
    if (dir === 'LR') {
      const downReach = getLrCommitLabelDownReach(m.labelWidth, m.labelHeight, rotateCommitLabel);
      maxLabelDownByBranch.set(
        commit.branch,
        Math.max(maxLabelDownByBranch.get(commit.branch) ?? 0, downReach)
      );
      if (m.tagCount > 0) {
        const tagUp = 21.2 + (m.tagCount - 1) * 20 + m.maxTagHeight / 2;
        maxTagUpByBranch.set(
          commit.branch,
          Math.max(maxTagUpByBranch.get(commit.branch) ?? 0, tagUp)
        );
      }
    } else {
      const commitY = tbCommitY?.get(commit.id) ?? defaultPos + LAYOUT_OFFSET;
      if (m.labelWidth > 0) {
        // Exact top-left corner (dx = -(w+21), dy = -12) projection under rotate(-45, cx, cy)
        const leftReach = rotateCommitLabel ? (m.labelWidth + 33) * SQRT1_2 : m.labelWidth + 21;
        maxLabelLeftTbByBranch.set(
          commit.branch,
          Math.max(maxLabelLeftTbByBranch.get(commit.branch) ?? 0, leftReach)
        );
        const minY = rotateCommitLabel ? commitY + 5 * SQRT1_2 : commitY - 12;
        const maxY = rotateCommitLabel
          ? commitY + (m.labelWidth + m.labelHeight + 13) * SQRT1_2
          : commitY + m.labelHeight - 8;
        const list = tbLabelSpansByBranch.get(commit.branch) ?? [];
        list.push({ minY, maxY, leftReach });
        tbLabelSpansByBranch.set(commit.branch, list);
      }
      if (m.tagCount > 0) {
        const halfH = m.maxTagHeight / 2;
        const rightReach = 12 + (LAYOUT_OFFSET + m.maxTagWidth + 4 + halfH + 2) * SQRT1_2;
        maxTagRightTbByBranch.set(
          commit.branch,
          Math.max(maxTagRightTbByBranch.get(commit.branch) ?? 0, rightReach)
        );
        const rawPos = dir === 'BT' && isParallelCommits ? commitY : commitY - LAYOUT_OFFSET;
        const minY = rawPos + 12 - (halfH + 2) * SQRT1_2;
        const maxY =
          rawPos +
          12 +
          (LAYOUT_OFFSET + m.maxTagWidth + 4 + (m.tagCount - 1) * 20 + halfH + 2) * SQRT1_2;
        const list = tbTagSpansByBranch.get(commit.branch) ?? [];
        list.push({ minY, maxY, rightReach });
        tbTagSpansByBranch.set(commit.branch, list);
      }
    }
  }

  for (let i = 0; i < branches.length - 1; i++) {
    const curBranch = branches[i].name;
    const nextBranch = branches[i + 1].name;
    const curBox = branchBBoxes[i];
    const nextBox = branchBBoxes[i + 1];
    const baseStep =
      50 +
      (rotateCommitLabel ? 40 : 0) +
      (dir === 'TB' || dir === 'BT' ? toNonNegativeFinite(curBox.width) / 2 : 0);

    if (dir === 'LR') {
      // Clear at least curBranch's r=10 commit bullet downward even when showCommitLabel is false
      const labelDown = Math.max(maxLabelDownByBranch.get(curBranch) ?? 0, 12);
      const tagUp = maxTagUpByBranch.get(nextBranch) ?? 12;
      const curHalfH = showBranches
        ? (toNonNegativeFinite(curBox.height) + 4 + labelPaddingY) / 2
        : 0;
      const nextHalfH = showBranches
        ? (toNonNegativeFinite(nextBox.height) + 4 + labelPaddingY) / 2
        : 0;
      const branchBoxGap = showBranches ? curHalfH + nextHalfH + 8 : 0;
      const requiredGap = Math.max(labelDown + tagUp + LABEL_CLEARANCE_GAP, branchBoxGap);
      extras[i] = Math.max(0, Math.ceil(requiredGap - baseStep));
    } else {
      const curW = toNonNegativeFinite(curBox.width);
      const nextW = toNonNegativeFinite(nextBox.width);
      const headerNeeded = showBranches ? (curW + nextW) / 2 + 18 + labelPaddingX + 16 : 0;
      const labelLeftNeeded = (maxLabelLeftTbByBranch.get(nextBranch) ?? 0) + 16;
      const tagRightNeeded = (maxTagRightTbByBranch.get(curBranch) ?? 0) + 16;
      // Check actual vertical interval overlap between branch i's tags and branch i+1's commit labels
      // in O((T + L) log(T + L)) time via sweep line (covers parallelCommits: true and stacked tags).
      const curTags = tbTagSpansByBranch.get(curBranch);
      const nextLabels = tbLabelSpansByBranch.get(nextBranch);
      const verticalOverlapTagLabelNeeded =
        curTags && nextLabels
          ? computeMaxVerticalOverlapGap(curTags, nextLabels, LABEL_CLEARANCE_GAP)
          : 0;
      const requiredGap = Math.max(
        headerNeeded,
        labelLeftNeeded,
        tagRightNeeded,
        verticalOverlapTagLabelNeeded
      );
      extras[i] = Math.max(0, Math.ceil(requiredGap - baseStep));
    }
  }

  return extras;
};

const computeLrBranchLabelLeftShift = (
  branches: { name: string }[],
  branchBBoxes: DOMRect[],
  commits: Map<string, Commit>,
  commitMetrics: Map<string, MeasuredCommitMetrics>,
  rotateCommitLabel: boolean,
  useReduxGeometry: boolean
): number => {
  if (dir !== 'LR') {
    return 0;
  }
  const labelPaddingX = useReduxGeometry ? 16 : 0;
  const labelPaddingY = useReduxGeometry ? REDUX_BRANCH_LABEL_PADDING_Y : 0;
  const baseRightEdge = -5 - (rotateCommitLabel ? 30 : 0) + labelPaddingX;
  const branchHalfHeightByName = new Map<string, number>();
  branches.forEach((b, idx) => {
    branchHalfHeightByName.set(
      b.name,
      (toNonNegativeFinite(branchBBoxes[idx]?.height) + 4 + labelPaddingY) / 2
    );
  });

  let minIntrudingLeftX = Number.POSITIVE_INFINITY;

  for (const commit of commits.values()) {
    const cPos = commitPos.get(commit.id);
    const m = commitMetrics.get(commit.id);
    if (!cPos || !m) {
      continue;
    }
    const rawPos = cPos.x - LAYOUT_OFFSET;
    if (m.labelWidth > 0) {
      // Rotated labels drop downward toward lower branch boxes; horizontal labels only collide
      // vertically with a tall branch box (e.g. redux padding or multi-line branch names).
      const branchHalfH = branchHalfHeightByName.get(commit.branch) ?? 0;
      const horizontalOverlapsBranchBox = !rotateCommitLabel && branchHalfH > 13.5;
      if (rotateCommitLabel || horizontalOverlapsBranchBox) {
        const labelMinX =
          rawPos + getLrCommitLabelMinXOffset(m.labelWidth, m.labelHeight, rotateCommitLabel);
        if (labelMinX < baseRightEdge && labelMinX < minIntrudingLeftX) {
          minIntrudingLeftX = labelMinX;
        }
      }
    }
    if (m.tagCount > 0 && m.maxTagWidth > 0) {
      const tagMinX = rawPos - m.maxTagWidth / 2 - PX / 2;
      if (tagMinX < baseRightEdge && tagMinX < minIntrudingLeftX) {
        minIntrudingLeftX = tagMinX;
      }
    }
  }

  if (!Number.isFinite(minIntrudingLeftX)) {
    return 0;
  }
  return Math.max(0, Math.ceil(baseRightEdge - (minIntrudingLeftX - BRANCH_BOX_CLEARANCE_GAP)));
};

export const draw: DrawDefinition = function (txt, id, ver, diagObj) {
  clear();

  log.debug('in gitgraph renderer', txt + '\n', 'id:', id, ver);
  const db = diagObj.db as GitGraphDBRenderProvider;
  if (!db.getConfig) {
    log.error('getConfig method is not available on db');
    return;
  }
  const gitGraphConfig = db.getConfig();
  const rotateCommitLabel = gitGraphConfig.rotateCommitLabel ?? false;
  allCommitsDict = db.getCommits();
  const branches = db.getBranchesAsObjArray();
  dir = db.getDirection();
  const diagram = select(`[id="${id}"]`);

  // Add linearGradient for neo look — render.ts does this for layout-based diagrams,
  // but gitGraph uses its own draw function so we must define it here.
  const { look, theme, themeVariables } = getConfig();
  const { useGradient, gradientStart, gradientStop, filterColor } = themeVariables;
  if (useGradient) {
    const gradient = diagram
      .append('defs')
      .append('linearGradient')
      .attr('id', id + '-gradient')
      .attr('gradientUnits', 'objectBoundingBox')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '100%')
      .attr('y2', '0%');
    gradient
      .append('stop')
      .attr('offset', '0%')
      .attr('stop-color', gradientStart)
      .attr('stop-opacity', 1);
    gradient
      .append('stop')
      .attr('offset', '100%')
      .attr('stop-color', gradientStop)
      .attr('stop-opacity', 1);
  }

  // Add drop-shadow SVG filter for neo+redux look. Defined once on the root <svg>
  // with a diagram-unique ID to avoid collisions when multiple diagrams share the page.
  if (look === 'neo' && REDUX_GEOMETRY_THEMES.has(theme ?? '')) {
    diagram
      .append('defs')
      .append('filter')
      .attr('id', id + '-drop-shadow')
      .attr('height', '130%')
      .attr('width', '130%')
      .append('feDropShadow')
      .attr('dx', '4')
      .attr('dy', '4')
      .attr('stdDeviation', 0)
      .attr('flood-opacity', '0.06')
      .attr('flood-color', filterColor);
  }

  const useReduxGeometry = REDUX_GEOMETRY_THEMES.has(theme ?? '');
  const commitMetrics = measureCommitMetrics(diagram, allCommitsDict, gitGraphConfig);
  const branchBBoxes: DOMRect[] = [];

  branches.forEach((branch) => {
    const labelElement = drawText(branch.name);
    const g = diagram.append('g');
    try {
      const branchLabel = g.insert('g').attr('class', 'branchLabel');
      const label = branchLabel.insert('g').attr('class', 'label branch-label');
      label.node()?.appendChild(labelElement);
      const bbox = labelElement.getBBox();
      branchBBoxes.push(bbox);
    } finally {
      g.remove();
    }
  });

  const branchExtras = computeBranchStepExtras(
    branches,
    branchBBoxes,
    commitMetrics,
    allCommitsDict,
    rotateCommitLabel,
    useReduxGeometry,
    Boolean(gitGraphConfig.showBranches),
    Boolean(gitGraphConfig.parallelCommits)
  );

  let pos = 0;
  branches.forEach((branch, index) => {
    pos = setBranchPosition(
      branch.name,
      pos,
      index,
      branchBBoxes[index],
      rotateCommitLabel,
      branchExtras[index]
    );
  });

  drawCommits(diagram, allCommitsDict, false, gitGraphConfig, commitMetrics);
  const extraLeftShift = gitGraphConfig.showBranches
    ? computeLrBranchLabelLeftShift(
        branches,
        branchBBoxes,
        allCommitsDict,
        commitMetrics,
        rotateCommitLabel,
        useReduxGeometry
      )
    : 0;
  if (gitGraphConfig.showBranches) {
    drawBranches(diagram, branches, gitGraphConfig, id, extraLeftShift);
  }
  drawArrows(diagram, allCommitsDict);
  drawCommits(diagram, allCommitsDict, true, gitGraphConfig, commitMetrics);

  utils.insertTitle(
    diagram,
    'gitTitleText',
    gitGraphConfig.titleTopMargin ?? 0,
    db.getDiagramTitle()
  );

  // Setup the view box and size of the svg element
  setupGraphViewbox(undefined, diagram, gitGraphConfig.diagramPadding, gitGraphConfig.useMaxWidth);
};

export default {
  draw,
};

if (import.meta.vitest) {
  const { it, expect, describe } = import.meta.vitest;

  describe('drawText', () => {
    it('should drawText', () => {
      const svgLabel = drawText('main');
      expect(svgLabel).toBeDefined();
      expect(svgLabel.children[0].innerHTML).toBe('main');
    });
  });

  describe('branchPosition', () => {
    const bbox: DOMRect = {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      toJSON: () => '',
    };

    it('should setBranchPositions LR with two branches', () => {
      dir = 'LR';

      const pos = setBranchPosition('main', 0, 0, bbox, true);
      expect(pos).toBe(90);
      expect(branchPos.get('main')).toEqual({ pos: 0, index: 0 });
      const posNext = setBranchPosition('develop', pos, 1, bbox, true);
      expect(posNext).toBe(180);
      expect(branchPos.get('develop')).toEqual({ pos: pos, index: 1 });
    });

    it('should setBranchPositions TB with two branches', () => {
      dir = 'TB';
      bbox.width = 34.9921875;

      const pos = setBranchPosition('main', 0, 0, bbox, true);
      expect(pos).toBe(107.49609375);
      expect(branchPos.get('main')).toEqual({ pos: 0, index: 0 });

      bbox.width = 56.421875;
      const posNext = setBranchPosition('develop', pos, 1, bbox, true);
      expect(posNext).toBe(225.70703125);
      expect(branchPos.get('develop')).toEqual({ pos: pos, index: 1 });
    });
  });

  describe('commitPosition', () => {
    const commits = new Map<string, Commit>([
      [
        'commitZero',
        {
          id: 'ZERO',
          message: '',
          seq: 0,
          type: commitType.NORMAL,
          tags: [],
          parents: [],
          branch: 'main',
        },
      ],
      [
        'commitA',
        {
          id: 'A',
          message: '',
          seq: 1,
          type: commitType.NORMAL,
          tags: [],
          parents: ['ZERO'],
          branch: 'feature',
        },
      ],
      [
        'commitB',
        {
          id: 'B',
          message: '',
          seq: 2,
          type: commitType.NORMAL,
          tags: [],
          parents: ['A'],
          branch: 'feature',
        },
      ],
      [
        'commitM',
        {
          id: 'M',
          message: 'merged branch feature into main',
          seq: 3,
          type: commitType.MERGE,
          tags: [],
          parents: ['ZERO', 'B'],
          branch: 'main',
          customId: true,
        },
      ],
      [
        'commitC',
        {
          id: 'C',
          message: '',
          seq: 4,
          type: commitType.NORMAL,
          tags: [],
          parents: ['ZERO'],
          branch: 'release',
        },
      ],
      [
        'commit5_8928ea0',
        {
          id: '5-8928ea0',
          message: 'cherry-picked [object Object] into release',
          seq: 5,
          type: commitType.CHERRY_PICK,
          tags: [],
          parents: ['C', 'M'],
          branch: 'release',
        },
      ],
      [
        'commitD',
        {
          id: 'D',
          message: '',
          seq: 6,
          type: commitType.NORMAL,
          tags: [],
          parents: ['5-8928ea0'],
          branch: 'release',
        },
      ],
      [
        'commit7_ed848ba',
        {
          id: '7-ed848ba',
          message: 'cherry-picked [object Object] into release',
          seq: 7,
          type: commitType.CHERRY_PICK,
          tags: [],
          parents: ['D', 'M'],
          branch: 'release',
        },
      ],
    ]);
    let pos = 0;
    branchPos.set('main', { pos: 0, index: 0 });
    branchPos.set('feature', { pos: 107.49609375, index: 1 });
    branchPos.set('release', { pos: 224.03515625, index: 2 });

    describe('TB', () => {
      pos = 30;
      dir = 'TB';
      const expectedCommitPositionTB = new Map<string, CommitPositionOffset>([
        ['commitZero', { x: 0, y: 40, posWithOffset: 40 }],
        ['commitA', { x: 107.49609375, y: 90, posWithOffset: 90 }],
        ['commitB', { x: 107.49609375, y: 140, posWithOffset: 140 }],
        ['commitM', { x: 0, y: 190, posWithOffset: 190 }],
        ['commitC', { x: 224.03515625, y: 240, posWithOffset: 240 }],
        ['commit5_8928ea0', { x: 224.03515625, y: 290, posWithOffset: 290 }],
        ['commitD', { x: 224.03515625, y: 340, posWithOffset: 340 }],
        ['commit7_ed848ba', { x: 224.03515625, y: 390, posWithOffset: 390 }],
      ]);
      commits.forEach((commit, key) => {
        it(`should give the correct position for commit ${key}`, () => {
          const position = getCommitPosition(commit, pos, false);
          expect(position).toEqual(expectedCommitPositionTB.get(key));
          pos += 50;
        });
      });
    });
    describe('LR', () => {
      let pos = 30;
      dir = 'LR';
      const expectedCommitPositionLR = new Map<string, CommitPositionOffset>([
        ['commitZero', { x: 0, y: 40, posWithOffset: 40 }],
        ['commitA', { x: 107.49609375, y: 90, posWithOffset: 90 }],
        ['commitB', { x: 107.49609375, y: 140, posWithOffset: 140 }],
        ['commitM', { x: 0, y: 190, posWithOffset: 190 }],
        ['commitC', { x: 224.03515625, y: 240, posWithOffset: 240 }],
        ['commit5_8928ea0', { x: 224.03515625, y: 290, posWithOffset: 290 }],
        ['commitD', { x: 224.03515625, y: 340, posWithOffset: 340 }],
        ['commit7_ed848ba', { x: 224.03515625, y: 390, posWithOffset: 390 }],
      ]);
      commits.forEach((commit, key) => {
        it(`should give the correct position for commit ${key}`, () => {
          const position = getCommitPosition(commit, pos, false);
          expect(position).toEqual(expectedCommitPositionLR.get(key));
          pos += 50;
        });
      });
    });
    describe('getCommitClassType', () => {
      const expectedCommitClassType = new Map<string, string>([
        ['commitZero', 'commit-normal'],
        ['commitA', 'commit-normal'],
        ['commitB', 'commit-normal'],
        ['commitM', 'commit-merge'],
        ['commitC', 'commit-normal'],
        ['commit5_8928ea0', 'commit-cherry-pick'],
        ['commitD', 'commit-normal'],
        ['commit7_ed848ba', 'commit-cherry-pick'],
      ]);
      commits.forEach((commit, key) => {
        it(`should give the correct class type for commit ${key}`, () => {
          const classType = getCommitClassType(commit);
          expect(classType).toBe(expectedCommitClassType.get(key));
        });
      });
    });
  });
  describe('building BT parallel commit diagram', () => {
    const commits = new Map<string, Commit>([
      [
        '1-abcdefg',
        {
          id: '1-abcdefg',
          message: '',
          seq: 0,
          type: 0,
          tags: [],
          parents: [],
          branch: 'main',
        },
      ],
      [
        '2-abcdefg',
        {
          id: '2-abcdefg',
          message: '',
          seq: 1,
          type: 0,
          tags: [],
          parents: ['1-abcdefg'],
          branch: 'main',
        },
      ],
      [
        '3-abcdefg',
        {
          id: '3-abcdefg',
          message: '',
          seq: 2,
          type: 0,
          tags: [],
          parents: ['2-abcdefg'],
          branch: 'develop',
        },
      ],
      [
        '4-abcdefg',
        {
          id: '4-abcdefg',
          message: '',
          seq: 3,
          type: 0,
          tags: [],
          parents: ['3-abcdefg'],
          branch: 'develop',
        },
      ],
      [
        '5-abcdefg',
        {
          id: '5-abcdefg',
          message: '',
          seq: 4,
          type: 0,
          tags: [],
          parents: ['2-abcdefg'],
          branch: 'feature',
        },
      ],
      [
        '6-abcdefg',
        {
          id: '6-abcdefg',
          message: '',
          seq: 5,
          type: 0,
          tags: [],
          parents: ['5-abcdefg'],
          branch: 'feature',
        },
      ],
      [
        '7-abcdefg',
        {
          id: '7-abcdefg',
          message: '',
          seq: 6,
          type: 0,
          tags: [],
          parents: ['2-abcdefg'],
          branch: 'main',
        },
      ],
      [
        '8-abcdefg',
        {
          id: '8-abcdefg',
          message: '',
          seq: 7,
          type: 0,
          tags: [],
          parents: ['7-abcdefg'],
          branch: 'main',
        },
      ],
    ]);
    const expectedCommitPosition = new Map<string, CommitPosition>([
      ['1-abcdefg', { x: 0, y: 40 }],
      ['2-abcdefg', { x: 0, y: 90 }],
      ['3-abcdefg', { x: 107.49609375, y: 140 }],
      ['4-abcdefg', { x: 107.49609375, y: 190 }],
      ['5-abcdefg', { x: 225.70703125, y: 140 }],
      ['6-abcdefg', { x: 225.70703125, y: 190 }],
      ['7-abcdefg', { x: 0, y: 140 }],
      ['8-abcdefg', { x: 0, y: 190 }],
    ]);

    const expectedCommitPositionAfterParallel = new Map<string, CommitPosition>([
      ['1-abcdefg', { x: 0, y: 210 }],
      ['2-abcdefg', { x: 0, y: 160 }],
      ['3-abcdefg', { x: 107.49609375, y: 110 }],
      ['4-abcdefg', { x: 107.49609375, y: 60 }],
      ['5-abcdefg', { x: 225.70703125, y: 110 }],
      ['6-abcdefg', { x: 225.70703125, y: 60 }],
      ['7-abcdefg', { x: 0, y: 110 }],
      ['8-abcdefg', { x: 0, y: 60 }],
    ]);

    const expectedCommitCurrentPosition = new Map<string, number>([
      ['1-abcdefg', 30],
      ['2-abcdefg', 80],
      ['3-abcdefg', 130],
      ['4-abcdefg', 180],
      ['5-abcdefg', 130],
      ['6-abcdefg', 180],
      ['7-abcdefg', 130],
      ['8-abcdefg', 180],
    ]);
    const sortedKeys = [...expectedCommitPosition.keys()];
    it('should get the correct commit position and current position', () => {
      dir = 'BT';
      let curPos = 30;
      commitPos.clear();
      branchPos.clear();
      branchPos.set('main', { pos: 0, index: 0 });
      branchPos.set('develop', { pos: 107.49609375, index: 1 });
      branchPos.set('feature', { pos: 225.70703125, index: 2 });
      commits.forEach((commit, key) => {
        if (commit.parents.length > 0) {
          curPos = calculateCommitPosition(commit);
        }
        const position = setCommitPosition(commit, curPos);
        expect(position).toEqual(expectedCommitPosition.get(key));
        expect(curPos).toEqual(expectedCommitCurrentPosition.get(key));
      });
    });

    it('should get the correct commit position after parallel commits', () => {
      commitPos.clear();
      branchPos.clear();
      dir = 'BT';
      const curPos = 30;
      commitPos.clear();
      branchPos.clear();
      branchPos.set('main', { pos: 0, index: 0 });
      branchPos.set('develop', { pos: 107.49609375, index: 1 });
      branchPos.set('feature', { pos: 225.70703125, index: 2 });
      setParallelBTPos(sortedKeys, commits, curPos);
      sortedKeys.forEach((commit) => {
        const position = commitPos.get(commit);
        expect(position).toEqual(expectedCommitPositionAfterParallel.get(commit));
      });
    });
  });
  it('add', () => {
    commitPos.set('parent1', { x: 1, y: 1 });
    commitPos.set('parent2', { x: 2, y: 2 });
    commitPos.set('parent3', { x: 3, y: 3 });
    dir = 'LR';
    const parents = ['parent1', 'parent2', 'parent3'];
    const closestParent = findClosestParent(parents);

    expect(closestParent).toBe('parent3');
    commitPos.clear();
  });

  it('computeMaxVerticalOverlapGap matches O(T*L) brute force and scales O((T+L) log(T+L))', () => {
    const gap = 8;
    // Exact equivalence across edge cases: exact ties, boundary touches, nested spans, non-overlapping spans
    const tags = [
      { minY: 0, maxY: 20, rightReach: 90 },
      { minY: 28, maxY: 50, rightReach: 140 }, // touches l1 at boundary (50+8 >= 58)
      { minY: 28, maxY: 30, rightReach: 200 }, // same minY tie, short span
      { minY: 100, maxY: 160, rightReach: 75 },
      { minY: 110, maxY: 120, rightReach: 180 },
      { minY: 300, maxY: 320, rightReach: 250 }, // isolated
    ];
    const labels = [
      { minY: 58, maxY: 90, leftReach: 60 },
      { minY: 28, maxY: 40, leftReach: 110 }, // exact minY tie with two tags
      { minY: 115, maxY: 150, leftReach: 85 },
      { minY: 140, maxY: 170, leftReach: 130 }, // overlaps tag[3] (100..160), NOT tag[4] (110..120)
      { minY: 400, maxY: 420, leftReach: 300 }, // isolated
    ];

    let bruteMax = 0;
    for (const t of tags) {
      for (const l of labels) {
        if (t.maxY + gap >= l.minY && l.maxY + gap >= t.minY) {
          bruteMax = Math.max(bruteMax, t.rightReach + l.leftReach + gap);
        }
      }
    }
    expect(computeMaxVerticalOverlapGap(tags, labels, gap)).toBe(bruteMax);
    expect(computeMaxVerticalOverlapGap([], labels, gap)).toBe(0);
    expect(computeMaxVerticalOverlapGap(tags, [], gap)).toBe(0);

    // Deterministic stress test: 2000 tags x 2000 labels must finish in O(N log N) time
    const largeTags = Array.from({ length: 2000 }, (_, i) => ({
      minY: i * 50,
      maxY: i * 50 + 60,
      rightReach: 40 + (i % 17) * 5,
    }));
    const largeLabels = Array.from({ length: 2000 }, (_, i) => ({
      minY: i * 50 + 10,
      maxY: i * 50 + 55,
      leftReach: 30 + (i % 13) * 7,
    }));
    const t0 = performance.now();
    const res = computeMaxVerticalOverlapGap(largeTags, largeLabels, gap);
    const elapsedMs = performance.now() - t0;
    expect(res).toBeGreaterThan(200);
    expect(elapsedMs).toBeLessThan(100);
  });
}
