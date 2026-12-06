/* global injected */ // build-time constant injected via esbuild `define` (see .esbuild/util.ts)
import { layout as dagreLayout } from 'dagre-d3-es/src/dagre/index.js';
import * as graphlib from 'dagre-d3-es/src/graphlib/index.js';
import {
  createLayoutElementGroups,
  insertMeasuredNode,
  measureGroupLabel,
} from '../../createGraph.js';
import { createCommonLayoutRenderer } from '../common/index.js';
import { profiler } from '../../../profiler.js';
import { updateNodeBounds } from '../../rendering-elements/shapes/util.js';
import {
  clusterDb,
  adjustClustersAndEdges,
  findNonClusterChild,
  sortNodesByHierarchy,
} from './mermaid-graphlib.js';
import { positionNode, setNodeElem } from '../../rendering-elements/nodes.js';
import { insertCluster } from '../../rendering-elements/clusters.js';
import { insertEdgeLabel, positionEdgeLabel, insertEdge } from '../../rendering-elements/edges.js';
import { log } from '../../../logger.js';
import { getSubGraphTitleMargins } from '../../../utils/subGraphTitleMargins.js';
import { getConfig } from '../../../diagram-api/diagramAPI.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const getDefaultSelfLoopSide = (rankdir = 'TB') => {
  switch (rankdir) {
    case 'BT':
      return 'bottom';
    case 'LR':
      return 'right';
    case 'RL':
      return 'left';
    case 'TB':
    default:
      return 'top';
  }
};

export const shouldMergeSelfLoopSegments = (diagramType) =>
  diagramType === 'flowchart' ||
  diagramType === 'flowchart-v2' ||
  diagramType === 'stateDiagram' ||
  diagramType === 'er' ||
  diagramType === 'classDiagram';

// Keep this a fixed literal allowlist — never derive keys from graph data, since node ids and
// other graph keys are user-controlled and copying them wholesale onto LayoutData would open a
// property-injection surface. `intersect`/`calcIntersect` are function references installed by
// the shape handlers; the painter needs them alongside the geometry.
const DAGRE_NODE_LAYOUT_PROPERTIES = [
  'x',
  'y',
  'width',
  'height',
  'labelBBox',
  'intersect',
  'calcIntersect',
  'diff',
  'clusterNode',
];

// Use dagre's dummy self-loop placement as a hint, so loops are not always forced above the node.
const getSelfLoopSide = (graph, node, segments, originalNodeId, rankdir) => {
  const layoutHints = [];
  const dummyNodeIds = new Set();

  segments.forEach(({ start, end }) => {
    if (start !== originalNodeId) {
      dummyNodeIds.add(start);
    }
    if (end !== originalNodeId) {
      dummyNodeIds.add(end);
    }
  });

  dummyNodeIds.forEach((id) => {
    const dummyNode = graph.node(id);
    if (typeof dummyNode?.x === 'number' && typeof dummyNode?.y === 'number') {
      layoutHints.push(dummyNode);
    }
  });

  if (layoutHints.length === 0) {
    segments.forEach(({ edge }) => {
      (edge.points ?? []).forEach((point) => {
        if (typeof point?.x === 'number' && typeof point?.y === 'number') {
          layoutHints.push(point);
        }
      });
    });
  }

  if (layoutHints.length === 0) {
    return getDefaultSelfLoopSide(rankdir);
  }

  const center = layoutHints.reduce(
    (acc, point) => ({
      x: acc.x + point.x / layoutHints.length,
      y: acc.y + point.y / layoutHints.length,
    }),
    { x: 0, y: 0 }
  );
  const dx = center.x - node.x;
  const dy = center.y - node.y;

  if (Math.abs(dx) > Math.abs(dy)) {
    return dx > 0 ? 'right' : 'left';
  }
  if (Math.abs(dy) > 0) {
    return dy > 0 ? 'bottom' : 'top';
  }
  return getDefaultSelfLoopSide(rankdir);
};

// Build a compact loop around the node instead of rendering dagre's long dummy-edge route.
const getSelfLoopPoints = (node, side = 'top', yOffset = 0, labelWidth = 0) => {
  const x = node.x;
  const y = node.y - yOffset;
  const halfWidth = node.width / 2;
  const halfHeight = node.height / 2;
  const maxSpan = Math.max(36, Math.min(100, node.width * 0.8));
  const span = clamp(Math.max(labelWidth, node.width * 0.35), 36, maxSpan);
  const depth = clamp(Math.min(node.width, node.height) * 0.45, 24, 48);

  switch (side) {
    case 'bottom': {
      const bottom = y + halfHeight;
      return [
        { x: x - span / 2, y: bottom },
        { x: x - span / 2, y: bottom + depth },
        { x: x + span / 2, y: bottom + depth },
        { x: x + span / 2, y: bottom },
      ];
    }
    case 'right': {
      const right = x + halfWidth;
      return [
        { x: right, y: y - span / 2 },
        { x: right + depth, y: y - span / 2 },
        { x: right + depth, y: y + span / 2 },
        { x: right, y: y + span / 2 },
      ];
    }
    case 'left': {
      const left = x - halfWidth;
      return [
        { x: left, y: y - span / 2 },
        { x: left - depth, y: y - span / 2 },
        { x: left - depth, y: y + span / 2 },
        { x: left, y: y + span / 2 },
      ];
    }
    case 'top':
    default: {
      const top = y - halfHeight;
      return [
        { x: x - span / 2, y: top },
        { x: x - span / 2, y: top - depth },
        { x: x + span / 2, y: top - depth },
        { x: x + span / 2, y: top },
      ];
    }
  }
};

const getSelfLoopLabelPosition = (node, points, side = 'top', yOffset = 0, label = {}) => {
  const gap = 4;
  const x = node.x;
  const y = node.y - yOffset;
  const labelWidth = label.width ?? 0;
  const labelHeight = label.height ?? 0;

  switch (side) {
    case 'bottom':
      return { x, y: Math.max(...points.map((point) => point.y)) + labelHeight / 2 + gap };
    case 'right':
      return { x: Math.max(...points.map((point) => point.x)) + labelWidth / 2 + gap, y };
    case 'left':
      return { x: Math.min(...points.map((point) => point.x)) - labelWidth / 2 - gap, y };
    case 'top':
    default:
      return { x, y: Math.min(...points.map((point) => point.y)) - labelHeight / 2 - gap };
  }
};

// Convert internal dagre layout edges into the public SVG edges we actually render.
export const getEdgesToRender = (graph, yOffset = 0, { mergeSelfLoops = true } = {}) => {
  const selfLoopEdgeGroups = new Map();
  const edgesToRender = [];
  const rankdir = graph.graph()?.rankdir;

  graph.edges().forEach((e) => {
    const edge = graph.edge(e);
    if (mergeSelfLoops && edge.selfLoop) {
      const key = edge.selfLoop.id;
      if (!selfLoopEdgeGroups.has(key)) {
        selfLoopEdgeGroups.set(key, []);
      }
      selfLoopEdgeGroups.get(key).push({ edge, start: e.v, end: e.w });
    } else {
      edgesToRender.push({ edge, start: e.v, end: e.w });
    }
  });

  selfLoopEdgeGroups.forEach((segments) => {
    if (segments.length !== 3) {
      // Unexpected self-loop state: preserve the old rendering behavior rather than dropping edges.
      segments.forEach((segment) => edgesToRender.push(segment));
      return;
    }

    segments.sort((a, b) => a.edge.selfLoop.order - b.edge.selfLoop.order);
    const [firstSegment, middleSegment, lastSegment] = segments;
    const originalEdge =
      firstSegment.edge.originalEdge ??
      middleSegment.edge.originalEdge ??
      lastSegment.edge.originalEdge ??
      middleSegment.edge;
    const node = graph.node(originalEdge.start);
    if (!node) {
      segments.forEach((segment) => edgesToRender.push(segment));
      return;
    }
    const label = {
      width: middleSegment.edge.width,
      height: middleSegment.edge.height,
    };
    // Dagre uses the dummy route for layout; the SVG output should still be one logical edge.
    const side = getSelfLoopSide(graph, node, segments, originalEdge.start, rankdir);
    const points = getSelfLoopPoints(node, side, yOffset, label.width ?? 0);
    const labelPosition = getSelfLoopLabelPosition(node, points, side, yOffset, label);
    const mergedEdge = {
      ...middleSegment.edge,
      ...originalEdge,
      id: originalEdge.id,
      points,
      start: originalEdge.start,
      end: originalEdge.end,
      x: labelPosition.x,
      y: labelPosition.y,
      width: label.width,
      height: label.height,
      labelStyle: middleSegment.edge.labelStyle,
      fromCluster:
        firstSegment.edge.fromCluster ??
        middleSegment.edge.fromCluster ??
        lastSegment.edge.fromCluster,
      toCluster:
        firstSegment.edge.toCluster ?? middleSegment.edge.toCluster ?? lastSegment.edge.toCluster,
    };
    delete mergedEdge.selfLoop;
    delete mergedEdge.originalEdge;

    edgesToRender.push({ edge: mergedEdge, start: mergedEdge.start, end: mergedEdge.end });
  });

  return edgesToRender;
};

const measureDagreGraph = async ({
  element: _elem,
  graph,
  diagramType,
  id,
  parentCluster,
  siteConfig,
}) => {
  // perf: skip eager graphlibJson.write() serialization (the arg runs every render even when the log is a no-op)
  // log.warn('Graph in recursive render:XAX', graphlibJson.write(graph), parentCluster);
  const dir = graph.graph().rankdir;
  log.trace('Dir in recursive render - dir:', dir);

  const {
    clusters,
    edgePaths,
    edgeLabels,
    nodes,
    rootGroups: elem,
  } = createLayoutElementGroups(_elem, {
    edgePathsClass: 'edgePaths',
  });
  if (!graph.nodes()) {
    log.info('No nodes found for', graph);
  } else {
    log.info('Recursive render XXX', graph.nodes());
  }
  if (graph.edges().length > 0) {
    log.info('Recursive edges', graph.edge(graph.edges()[0]));
  }
  const mergeSelfLoops = shouldMergeSelfLoopSegments(diagramType);

  // Insert nodes, this will insert them into the dom and each node will get a size. The size is updated
  // to the abstract node and is later used by dagre for the layout
  await Promise.all(
    graph.nodes().map(async function (v) {
      const node = graph.node(v);
      if (parentCluster !== undefined) {
        const data = JSON.parse(JSON.stringify(parentCluster.clusterData));
        // data.clusterPositioning = true;
        log.trace(
          'Setting data for parent cluster XXX\n Node.id = ',
          v,
          '\n data=',
          data.height,
          '\nParent cluster',
          parentCluster.height
        );
        graph.setNode(parentCluster.id, data);
        if (!graph.parent(v)) {
          log.trace('Setting parent', v, parentCluster.id);
          graph.setParent(v, parentCluster.id, data);
        }
      }
      log.info('(Insert) Node XXX', v, graph.node(v));
      if (node?.clusterNode) {
        // const children = graph.children(v);
        log.info('Cluster identified XBX', v, node.width, graph.node(v));

        // `node.graph.setGraph` applies the graph configurations such as nodeSpacing to subgraphs as without this the default values would be used
        // We override only the `ranksep` and `nodesep` configurations to allow for setting subgraph spacing while avoiding overriding other properties
        const { ranksep, nodesep } = graph.graph();
        node.graph.setGraph({
          ...node.graph.graph(),
          ranksep: ranksep + 25,
          nodesep,
        });

        // "o" will contain the full cluster not just the children
        const o = await renderDagreSubgraph({
          element: nodes,
          graph: node.graph,
          diagramType,
          id,
          parentCluster: graph.node(v),
          siteConfig,
        });
        const newEl = o.elem;
        updateNodeBounds(node, newEl);
        // node.height = o.diff;
        node.diff = o.diff || 0;
        log.info(
          'New compound node after recursive render XAX',
          v,
          'width',
          // node,
          node.width,
          'height',
          node.height
          // node.x,
          // node.y
        );
        setNodeElem(newEl, node);
      } else {
        if (graph.children(v).length > 0) {
          // This is a cluster but not to be rendered recursively
          // Render as before
          log.trace(
            'Cluster - the non recursive path XBX',
            v,
            node.id,
            node,
            node.width,
            'Graph:',
            graph
          );
          const anchorId = findNonClusterChild(node.id, graph);
          log.trace(anchorId);
          clusterDb.set(node.id, { id: anchorId, node });
          // insertCluster(clusters, graph.node(v));
        } else {
          log.trace('Node - the non recursive path XAX', v, nodes, graph.node(v), dir);
          await insertMeasuredNode(nodes, graph.node(v), { config: siteConfig, dir });
        }
      }
    })
  );

  const processEdges = async () => {
    const edgePromises = graph.edges().map(async function (e) {
      const edge = graph.edge(e.v, e.w, e.name);
      log.info('Edge', e.v, '->', e.w, e, edge);

      // Check if link is either from or to a cluster
      log.info(
        'Fix',
        clusterDb,
        'ids:',
        e.v,
        e.w,
        'Translating: ',
        clusterDb.get(e.v),
        clusterDb.get(e.w)
      );
      if (mergeSelfLoops && edge.selfLoop) {
        // Only the middle layout segment owns the label, using the original edge id for lookup.
        if (edge.selfLoop.order !== 1) {
          return;
        }
        const labelEdge = {
          ...edge.originalEdge,
          ...edge,
          id: edge.selfLoop.id,
          startLabelLeft: edge.originalEdge?.startLabelLeft ?? edge.startLabelLeft,
          startLabelRight: edge.originalEdge?.startLabelRight ?? edge.startLabelRight,
          endLabelLeft: edge.originalEdge?.endLabelLeft ?? edge.endLabelLeft,
          endLabelRight: edge.originalEdge?.endLabelRight ?? edge.endLabelRight,
        };
        await insertEdgeLabel(edgeLabels, labelEdge);
        edge.width = labelEdge.width;
        edge.height = labelEdge.height;
        edge.labelStyle = labelEdge.labelStyle;
        return;
      }
      await insertEdgeLabel(edgeLabels, edge);
    });

    await Promise.all(edgePromises);
  };

  // Measure non-recursive top-overlay cluster titles (including `parentCluster` added during
  // recursive subgraph rendering) so `runDagreGraphLayout` knows real title dimensions before layout.
  const hasDom = nodes.node() != null;
  if (hasDom) {
    const nonRecursiveClusters = graph
      .nodes()
      .filter((v) => graph.children(v).length > 0)
      .map((v) => graph.node(v))
      .filter((node) => isTopOverlayTitleCluster(node));

    await Promise.all(
      nonRecursiveClusters.map((clusterNode) => {
        const measureWidth =
          clusterNode.shape === 'roundedWithTitle' || clusterNode.labelType !== 'markdown'
            ? Number.POSITIVE_INFINITY
            : undefined;
        return measureGroupLabel(nodes, clusterNode, measureWidth);
      })
    );
  }

  await processEdges();

  const subGraphTitleMargins = getSubGraphTitleMargins(siteConfig);
  const { subGraphTitleTotalMargin } = subGraphTitleMargins;
  return {
    elem,
    graph,
    groups: { clusters, edgePaths, edgeLabels, nodes, rootGroups: elem },
    diagramType,
    id,
    mergeSelfLoops,
    subGraphTitleTotalMargin,
    subGraphTitleMargins,
  };
};

const DEFAULT_TITLE_CLEARANCE_GAP = 16;
const DEFAULT_LR_TITLE_CLEARANCE_GAP = 12;
const ARROWHEAD_TITLE_CLEARANCE = 7;

/**
 * Shared eligibility predicate for clusters that paint a top header/overlay title via
 * `rect`, `squareRect`, `flowGroup`, `roundedWithTitle` (stateDiagram-v2 composite states),
 * or `usecaseSystemBoundary` (use-case `rect` and `package` tab frames).
 * Other cluster shapes (`kanbanSection`, `swimlane`, `divider`, `noteGroup`) manage their
 * own frame geometry and must not receive top-title spacers.
 */
const isTopOverlayTitleCluster = (node) => {
  if (!node) {
    return false;
  }
  if (
    node.shape &&
    node.shape !== 'rect' &&
    node.shape !== 'squareRect' &&
    node.shape !== 'flowGroup' &&
    node.shape !== 'roundedWithTitle' &&
    node.shape !== 'usecaseSystemBoundary'
  ) {
    return false;
  }
  const rawLabel = Array.isArray(node.label) ? node.label[0] : node.label;
  return typeof rawLabel === 'string' && rawLabel.trim().length > 0;
};

const getAncestorClusters = (graph, nodeId) => {
  const ancestors = [];
  let current = graph.parent(nodeId);
  while (current !== undefined) {
    ancestors.push(current);
    current = graph.parent(current);
  }
  return ancestors;
};

const collectEntryLeafTargets = (
  graph,
  nodeId,
  titleSpacerByCluster,
  internalPredecessorChildrenByCluster
) => {
  if (titleSpacerByCluster.has(nodeId)) {
    return [titleSpacerByCluster.get(nodeId)];
  }
  const children = graph.children(nodeId);
  if (children.length === 0) {
    return [nodeId];
  }
  const internalPredecessors = internalPredecessorChildrenByCluster.get(nodeId);
  const entryChildren = children.filter((childId) => !internalPredecessors?.has(childId));
  const selected = entryChildren.length > 0 ? entryChildren : children;
  const targets = [];
  for (const childId of selected) {
    targets.push(
      ...collectEntryLeafTargets(
        graph,
        childId,
        titleSpacerByCluster,
        internalPredecessorChildrenByCluster
      )
    );
  }
  return targets;
};

const makeUniqueTitleSpacerId = (graph, clusterId) => {
  let candidate = `__mermaid_cluster_title__${clusterId}`;
  let suffix = 0;
  while (graph.hasNode(candidate)) {
    candidate = `__mermaid_cluster_title__${clusterId}_${++suffix}`;
  }
  return candidate;
};

const prepareVerticalClusterTitleSpacers = (graph, subGraphTitleMargins, isReversed) => {
  const compoundIds = graph.nodes().filter((v) => graph.children(v).length > 0);
  if (compoundIds.length === 0) {
    return { addedDummies: [], modifiedEdges: [], titledClusters: new Set() };
  }

  const graphConfig = graph.graph() ?? {};
  const ranksep = typeof graphConfig.ranksep === 'number' ? graphConfig.ranksep : 50;
  const nodesep = typeof graphConfig.nodesep === 'number' ? graphConfig.nodesep : 50;
  const edgesep = typeof graphConfig.edgesep === 'number' ? graphConfig.edgesep : 20;
  const borderSidePadding = nodesep + edgesep;
  const {
    subGraphTitleTopMargin = 0,
    subGraphTitleBottomMargin = 0,
    subGraphTitleTotalMargin = 0,
  } = subGraphTitleMargins ?? {};

  const ancestorsByNode = new Map();
  const maxDescendantWidthByCluster = new Map();
  for (const v of graph.nodes()) {
    const ancestors = getAncestorClusters(graph, v);
    ancestorsByNode.set(v, new Set(ancestors));
    if (graph.children(v).length === 0) {
      const leafWidth = graph.node(v)?.width ?? 0;
      for (const anc of ancestors) {
        const prev = maxDescendantWidthByCluster.get(anc) ?? 0;
        if (leafWidth > prev) {
          maxDescendantWidthByCluster.set(anc, leafWidth);
        }
      }
    }
  }

  // Single O(E * depth) pre-index pass recording, for every enclosing cluster:
  // - which direct children have an internal predecessor inside that cluster (fixes both
  //   O(C * E) scanning and 2-level nested cluster predecessor resolution), and
  // - which direct children receive an incoming boundary edge from outside that cluster.
  const originalEdges = graph.edges();
  const internalPredecessorChildrenByCluster = new Map();
  const boundaryEntryChildrenByCluster = new Map();
  const recordClusterChild = (map, clusterId, childId) => {
    let set = map.get(clusterId);
    if (!set) {
      set = new Set();
      map.set(clusterId, set);
    }
    set.add(childId);
  };

  for (const e of originalEdges) {
    const from = isReversed ? e.w : e.v;
    const to = isReversed ? e.v : e.w;
    const fromAncestors = ancestorsByNode.get(from);
    let step = to;
    let container = graph.parent(step);
    while (container !== undefined) {
      if (fromAncestors?.has(container)) {
        if (from !== step && !fromAncestors.has(step)) {
          recordClusterChild(internalPredecessorChildrenByCluster, container, step);
        }
      } else if (from !== container) {
        recordClusterChild(boundaryEntryChildrenByCluster, container, step);
      }
      step = container;
      container = graph.parent(step);
    }
  }

  // Process bottom-up (inner clusters before outer clusters) so an outer cluster can
  // connect its spacer cleanly to a nested cluster's title spacer.
  const orderedClusters = sortNodesByHierarchy(graph)
    .filter((v) => graph.children(v).length > 0)
    .reverse();

  const titleSpacerByCluster = new Map();
  const addedDummies = [];
  const titledClusters = new Set();

  for (const clusterId of orderedClusters) {
    const node = graph.node(clusterId);
    if (!isTopOverlayTitleCluster(node)) {
      continue;
    }
    const labelBBox = node.labelBBox;
    if (
      !labelBBox ||
      !Number.isFinite(labelBBox.width) ||
      !Number.isFinite(labelBBox.height) ||
      (labelBBox.width <= 0 && labelBBox.height <= 0)
    ) {
      continue;
    }

    const directChildren = graph.children(clusterId);
    if (directChildren.length === 0) {
      continue;
    }

    const hasInternalPredecessor = internalPredecessorChildrenByCluster.get(clusterId);
    const entryDirectChildren = directChildren.filter(
      (childId) => !hasInternalPredecessor?.has(childId)
    );
    const chosenDirectChildren =
      entryDirectChildren.length > 0 ? entryDirectChildren : directChildren;

    const boundaryEntryChildren = boundaryEntryChildrenByCluster.get(clusterId);
    const hasTopEntryBoundaryEdge = boundaryEntryChildren
      ? chosenDirectChildren.some((childId) => boundaryEntryChildren.has(childId))
      : false;

    const isRoundedHeader = node.shape === 'roundedWithTitle';
    const isUsecasePackage =
      node.shape === 'usecaseSystemBoundary' && node.boundaryType === 'package';
    const usesOwnTopChrome = isRoundedHeader || isUsecasePackage;
    const padding = Number.isFinite(node.padding) ? node.padding : 8;
    const effectiveTitlePadX = isUsecasePackage
      ? 20
      : isRoundedHeader
        ? Math.max(padding, 16)
        : padding;
    const headerTopMargin = isUsecasePackage ? 10 : isRoundedHeader ? 8 : subGraphTitleTopMargin;
    const defaultTopClearance = ranksep / 2 + (usesOwnTopChrome ? 0 : subGraphTitleTotalMargin);
    const titleGap = isUsecasePackage
      ? hasTopEntryBoundaryEdge
        ? 22
        : 16
      : isRoundedHeader
        ? 12
        : Math.max(DEFAULT_TITLE_CLEARANCE_GAP, subGraphTitleBottomMargin);
    const requiredTopClearance = labelBBox.height + headerTopMargin + titleGap;
    const maxChildWidth = maxDescendantWidthByCluster.get(clusterId) ?? 0;

    const needsHeight = labelBBox.height + headerTopMargin > defaultTopClearance;
    const needsArrowClearance =
      hasTopEntryBoundaryEdge &&
      labelBBox.height + headerTopMargin + ARROWHEAD_TITLE_CLEARANCE > defaultTopClearance;
    const needsWidth =
      labelBBox.width + effectiveTitlePadX + 16 > maxChildWidth + borderSidePadding;

    if (!needsHeight && !needsArrowClearance && !needsWidth) {
      continue;
    }

    const connectTargets = [];
    const seenTargets = new Set();
    for (const childId of chosenDirectChildren) {
      for (const leafId of collectEntryLeafTargets(
        graph,
        childId,
        titleSpacerByCluster,
        internalPredecessorChildrenByCluster
      )) {
        if (!seenTargets.has(leafId)) {
          seenTargets.add(leafId);
          connectTargets.push(leafId);
        }
      }
    }
    if (connectTargets.length === 0) {
      continue;
    }

    const dummyId = makeUniqueTitleSpacerId(graph, clusterId);
    const dummyWidth = Math.max(0, labelBBox.width + effectiveTitlePadX + 16 - borderSidePadding);
    const dummyHeight = Math.max(
      0,
      requiredTopClearance - (ranksep + (usesOwnTopChrome ? 0 : subGraphTitleTotalMargin))
    );

    graph.setNode(dummyId, {
      id: dummyId,
      width: dummyWidth,
      height: dummyHeight,
    });
    graph.setParent(dummyId, clusterId);

    connectTargets.forEach((targetId, idx) => {
      const edgeName = `${dummyId}__${idx}`;
      if (isReversed) {
        graph.setEdge(targetId, dummyId, { minlen: 1, weight: 1 }, edgeName);
      } else {
        graph.setEdge(dummyId, targetId, { minlen: 1, weight: 1 }, edgeName);
      }
    });

    titleSpacerByCluster.set(clusterId, dummyId);
    addedDummies.push(dummyId);
    titledClusters.add(clusterId);
  }

  // Bump minlen on edges entering titled clusters so the inserted title rank never pushes
  // a downstream cluster's top border upward into an upstream cluster.
  const modifiedEdges = [];
  if (titledClusters.size > 0) {
    for (const e of originalEdges) {
      const entryNode = isReversed ? e.v : e.w;
      const otherNode = isReversed ? e.w : e.v;
      const otherAncestors = ancestorsByNode.get(otherNode);
      let crossedCount = 0;
      for (const anc of ancestorsByNode.get(entryNode) ?? []) {
        if (titledClusters.has(anc) && otherNode !== anc && !otherAncestors?.has(anc)) {
          crossedCount++;
        }
      }
      if (crossedCount > 0) {
        const edgeObj = graph.edge(e);
        if (edgeObj) {
          const hadMinlen = Object.hasOwn(edgeObj, 'minlen');
          const prevMinlen = edgeObj.minlen;
          modifiedEdges.push({ edgeObj, hadMinlen, prevMinlen });
          edgeObj.minlen = (typeof prevMinlen === 'number' ? prevMinlen : 1) + crossedCount;
        }
      }
    }
  }

  return { addedDummies, modifiedEdges, titledClusters };
};

const adjustHorizontalClusterTitleBounds = (graph, subGraphTitleMargins) => {
  const orderedClusters = sortNodesByHierarchy(graph)
    .filter((v) => graph.children(v).length > 0)
    .reverse();
  if (orderedClusters.length === 0) {
    return;
  }

  const graphConfig = graph.graph() ?? {};
  const ranksep = typeof graphConfig.ranksep === 'number' ? graphConfig.ranksep : 50;
  const edgesep = typeof graphConfig.edgesep === 'number' ? graphConfig.edgesep : 20;
  const minVertGap = Math.max(12, Math.min(edgesep, 20));
  const minHorizGap = Math.max(12, Math.min(ranksep / 2, 20));

  const {
    subGraphTitleTopMargin = 0,
    subGraphTitleBottomMargin = 0,
    subGraphTitleTotalMargin = 0,
  } = subGraphTitleMargins ?? {};

  // Snapshot original post-Dagre bounds before any title expansion so sibling overlap
  // resolution preserves Dagre's exact pre-expansion relative ordering.
  const origBounds = new Map();
  for (const v of graph.nodes()) {
    const n = graph.node(v);
    if (
      n &&
      typeof n.x === 'number' &&
      typeof n.y === 'number' &&
      typeof n.width === 'number' &&
      typeof n.height === 'number'
    ) {
      origBounds.set(v, {
        x: n.x,
        y: n.y,
        left: n.x - n.width / 2,
        right: n.x + n.width / 2,
        top: n.y - n.height / 2,
        bottom: n.y + n.height / 2,
      });
    }
  }

  const cumulativeShiftByNode = new Map();
  const expandedNodes = new Set();

  const shiftSubtree = (rootId, dx, dy) => {
    if (dx === 0 && dy === 0) {
      return;
    }
    const stack = [rootId];
    while (stack.length > 0) {
      const id = stack.pop();
      const n = graph.node(id);
      if (n) {
        if (typeof n.x === 'number') {
          n.x += dx;
        }
        if (typeof n.y === 'number') {
          n.y += dy;
        }
      }
      const prev = cumulativeShiftByNode.get(id);
      if (prev) {
        prev.dx += dx;
        prev.dy += dy;
      } else {
        cumulativeShiftByNode.set(id, { dx, dy });
      }
      for (const childId of graph.children(id)) {
        stack.push(childId);
      }
    }
  };

  const getCurrentBox = (id) => {
    const n = graph.node(id);
    if (
      !n ||
      typeof n.x !== 'number' ||
      typeof n.y !== 'number' ||
      typeof n.width !== 'number' ||
      typeof n.height !== 'number'
    ) {
      return undefined;
    }
    return {
      left: n.x - n.width / 2,
      right: n.x + n.width / 2,
      top: n.y - n.height / 2,
      bottom: n.y + n.height / 2,
    };
  };

  const resolveSiblingOverlaps = (siblingIds) => {
    if (siblingIds.length < 2 || !siblingIds.some((id) => expandedNodes.has(id))) {
      return;
    }
    const measuredIds = siblingIds.filter((id) => origBounds.has(id) && getCurrentBox(id));
    if (measuredIds.length < 2) {
      return;
    }

    // Resolve vertical overlaps (stacked LR/RL clusters whose titles grew upward).
    const byOrigY = [...measuredIds].sort((a, b) => origBounds.get(a).y - origBounds.get(b).y);
    for (let i = 1; i < byOrigY.length; i++) {
      const lowerId = byOrigY[i];
      const origLower = origBounds.get(lowerId);
      const lowerBox = getCurrentBox(lowerId);
      let neededDy = 0;
      for (let j = 0; j < i; j++) {
        const upperId = byOrigY[j];
        const origUpper = origBounds.get(upperId);
        if (origUpper.bottom > origLower.top + 1) {
          continue;
        }
        const upperBox = getCurrentBox(upperId);
        if (upperBox.left < lowerBox.right && lowerBox.left < upperBox.right) {
          const overlap = upperBox.bottom + minVertGap - (lowerBox.top + neededDy);
          if (overlap > 0) {
            neededDy += overlap;
          }
        }
      }
      if (neededDy > 0) {
        shiftSubtree(lowerId, 0, neededDy);
        expandedNodes.add(lowerId);
      }
    }

    // Resolve horizontal overlaps (side-by-side LR/RL clusters whose titles widened).
    const byOrigX = [...measuredIds].sort((a, b) => origBounds.get(a).x - origBounds.get(b).x);
    for (let i = 1; i < byOrigX.length; i++) {
      const rightId = byOrigX[i];
      const origRight = origBounds.get(rightId);
      const rightBox = getCurrentBox(rightId);
      let neededDx = 0;
      for (let j = 0; j < i; j++) {
        const leftId = byOrigX[j];
        const origLeft = origBounds.get(leftId);
        if (origLeft.right > origRight.left + 1) {
          continue;
        }
        const leftBox = getCurrentBox(leftId);
        if (leftBox.top < rightBox.bottom && rightBox.top < leftBox.bottom) {
          const overlap = leftBox.right + minHorizGap - (rightBox.left + neededDx);
          if (overlap > 0) {
            neededDx += overlap;
          }
        }
      }
      if (neededDx > 0) {
        shiftSubtree(rightId, neededDx, 0);
        expandedNodes.add(rightId);
      }
    }
  };

  for (const clusterId of orderedClusters) {
    const directChildren = graph.children(clusterId);
    resolveSiblingOverlaps(directChildren);

    const node = graph.node(clusterId);
    if (
      !node ||
      typeof node.x !== 'number' ||
      typeof node.y !== 'number' ||
      typeof node.height !== 'number' ||
      typeof node.width !== 'number'
    ) {
      continue;
    }

    let minChildTop = Number.POSITIVE_INFINITY;
    let maxChildBottom = Number.NEGATIVE_INFINITY;
    let minChildLeft = Number.POSITIVE_INFINITY;
    let maxChildRight = Number.NEGATIVE_INFINITY;

    for (const childId of directChildren) {
      const childBox = getCurrentBox(childId);
      if (childBox) {
        minChildTop = Math.min(minChildTop, childBox.top);
        maxChildBottom = Math.max(maxChildBottom, childBox.bottom);
        minChildLeft = Math.min(minChildLeft, childBox.left);
        maxChildRight = Math.max(maxChildRight, childBox.right);
      }
    }

    if (!Number.isFinite(minChildTop)) {
      continue;
    }

    const prevLeft = node.x - node.width / 2;
    const prevRight = node.x + node.width / 2;
    const prevTop = node.y - node.height / 2;
    const prevBottom = node.y + node.height / 2;

    let clusterLeft = Math.min(prevLeft, minChildLeft);
    let clusterRight = Math.max(prevRight, maxChildRight);
    let clusterTop = Math.min(prevTop, minChildTop);
    const clusterBottom = Math.max(prevBottom, maxChildBottom);

    if (isTopOverlayTitleCluster(node)) {
      const labelBBox = node.labelBBox;
      if (
        labelBBox &&
        Number.isFinite(labelBBox.width) &&
        Number.isFinite(labelBBox.height) &&
        (labelBBox.height > 0 || labelBBox.width > 0)
      ) {
        const isRoundedHeader = node.shape === 'roundedWithTitle';
        const isUsecasePackage =
          node.shape === 'usecaseSystemBoundary' && node.boundaryType === 'package';
        const usesOwnTopChrome = isRoundedHeader || isUsecasePackage;
        const headerTopMargin = isUsecasePackage
          ? 10
          : isRoundedHeader
            ? 8
            : subGraphTitleTopMargin;
        const titleGap = isUsecasePackage
          ? 16
          : isRoundedHeader
            ? 12
            : Math.max(DEFAULT_LR_TITLE_CLEARANCE_GAP, subGraphTitleBottomMargin);
        const requiredTopGap = labelBBox.height + headerTopMargin + titleGap;
        const currentTopGap =
          minChildTop - clusterTop + (usesOwnTopChrome ? 0 : subGraphTitleTotalMargin);
        if (requiredTopGap > currentTopGap) {
          clusterTop -= requiredTopGap - currentTopGap;
        }

        const padding = Number.isFinite(node.padding) ? node.padding : 8;
        const effectiveTitlePadX = isUsecasePackage
          ? 20
          : isRoundedHeader
            ? Math.max(padding, 16)
            : padding;
        const minTitleWidth = labelBBox.width + effectiveTitlePadX + 8;
        const currentWidth = clusterRight - clusterLeft;
        if (currentWidth < minTitleWidth) {
          const extraHalfWidth = (minTitleWidth - currentWidth) / 2;
          clusterLeft -= extraHalfWidth;
          clusterRight += extraHalfWidth;
        }
      }
    }

    node.width = clusterRight - clusterLeft;
    node.x = (clusterLeft + clusterRight) / 2;
    node.height = clusterBottom - clusterTop;
    node.y = (clusterTop + clusterBottom) / 2;

    if (
      clusterLeft < prevLeft - 1e-6 ||
      clusterRight > prevRight + 1e-6 ||
      clusterTop < prevTop - 1e-6 ||
      clusterBottom > prevBottom + 1e-6
    ) {
      expandedNodes.add(clusterId);
    }
  }

  const rootIds = graph.nodes().filter((v) => graph.parent(v) === undefined);
  resolveSiblingOverlaps(rootIds);

  if (cumulativeShiftByNode.size > 0) {
    const zeroShift = { dx: 0, dy: 0 };
    for (const e of graph.edges()) {
      const shiftV = cumulativeShiftByNode.get(e.v) ?? zeroShift;
      const shiftW = cumulativeShiftByNode.get(e.w) ?? zeroShift;
      if (shiftV.dx === 0 && shiftV.dy === 0 && shiftW.dx === 0 && shiftW.dy === 0) {
        continue;
      }
      const edgeObj = graph.edge(e);
      if (!edgeObj) {
        continue;
      }
      if (Array.isArray(edgeObj.points) && edgeObj.points.length > 0) {
        const lastIndex = edgeObj.points.length - 1;
        edgeObj.points.forEach((pt, idx) => {
          const t = lastIndex > 0 ? idx / lastIndex : 0.5;
          if (typeof pt.x === 'number') {
            pt.x += (1 - t) * shiftV.dx + t * shiftW.dx;
          }
          if (typeof pt.y === 'number') {
            pt.y += (1 - t) * shiftV.dy + t * shiftW.dy;
          }
        });
      }
      if (typeof edgeObj.x === 'number') {
        edgeObj.x += (shiftV.dx + shiftW.dx) / 2;
      }
      if (typeof edgeObj.y === 'number') {
        edgeObj.y += (shiftV.dy + shiftW.dy) / 2;
      }
    }
  }
};

const interpolateEdgeXAtY = (points, targetY, fallbackX) => {
  if (!Array.isArray(points) || points.length < 2) {
    return fallbackX;
  }
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    if (
      !Number.isFinite(p1?.x) ||
      !Number.isFinite(p1?.y) ||
      !Number.isFinite(p2?.x) ||
      !Number.isFinite(p2?.y)
    ) {
      continue;
    }
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);
    if (targetY >= minY - 1e-3 && targetY <= maxY + 1e-3) {
      const dy = p2.y - p1.y;
      if (Math.abs(dy) < 1e-3) {
        return (p1.x + p2.x) / 2;
      }
      const t = Math.min(1, Math.max(0, (targetY - p1.y) / dy));
      return p1.x + t * (p2.x - p1.x);
    }
  }
  return fallbackX;
};

/**
 * Repositions edge labels that land on top of a `usecaseSystemBoundary` `package` tab
 * (after vertical title-spacer `minlen` bumping pushes an entry edge's midpoint onto the
 * tab rank). Runs in pure Dagre coordinates with zero DOM access and is an O(1) no-op
 * when no `usecaseSystemBoundary` package clusters exist.
 */
export const clearUsecasePackageTabEdgeLabels = (graph, subGraphTitleMargins = {}) => {
  const { subGraphTitleTotalMargin = 0 } = subGraphTitleMargins ?? {};
  const packageTabs = [];
  for (const v of graph.nodes()) {
    const n = graph.node(v);
    if (
      n?.isGroup &&
      n.shape === 'usecaseSystemBoundary' &&
      n.boundaryType === 'package' &&
      graph.children(v).length > 0 &&
      Number.isFinite(n.x) &&
      Number.isFinite(n.y) &&
      Number.isFinite(n.width) &&
      Number.isFinite(n.height) &&
      n.labelBBox &&
      Number.isFinite(n.labelBBox.width) &&
      Number.isFinite(n.labelBBox.height)
    ) {
      const tabHeight = n.labelBBox.height + 10;
      const nodePadding = Number.isFinite(n.padding) ? Math.max(0, n.padding) : 20;
      const effectiveWidth = Math.max(n.width, n.labelBBox.width + 20);
      const effectiveHeight = Math.max(
        n.height + subGraphTitleTotalMargin,
        tabHeight + nodePadding * 2
      );
      const tabLeft = n.x - effectiveWidth / 2;
      const tabTop = n.y - effectiveHeight / 2;
      const tabWidth = Math.min(effectiveWidth, Math.max(80, n.labelBBox.width + 20));
      packageTabs.push({
        left: tabLeft,
        right: tabLeft + tabWidth,
        top: tabTop,
        bottom: tabTop + tabHeight,
      });
    }
  }
  if (packageTabs.length === 0) {
    return;
  }

  const edgeOffsetY = subGraphTitleTotalMargin / 2;
  const tabPad = 8;
  for (const e of graph.edges()) {
    const edge = graph.edge(e);
    if (
      !edge?.label ||
      edge.toCluster ||
      edge.fromCluster ||
      !Number.isFinite(edge.x) ||
      !Number.isFinite(edge.y) ||
      !Number.isFinite(edge.width) ||
      !Number.isFinite(edge.height) ||
      edge.width <= 0 ||
      edge.height <= 0
    ) {
      continue;
    }
    const halfW = edge.width / 2;
    const halfH = edge.height / 2;
    const drawnY = edge.y + edgeOffsetY;
    const startNode = graph.node(e.v);
    const endNode = graph.node(e.w);
    const hasFiniteEndpoints =
      startNode && endNode && Number.isFinite(startNode.y) && Number.isFinite(endNode.y);
    const startHalfH = Number.isFinite(startNode?.height) ? startNode.height / 2 : 0;
    const endHalfH = Number.isFinite(endNode?.height) ? endNode.height / 2 : 0;
    for (const tab of packageTabs) {
      const horizOverlap = edge.x + halfW > tab.left - 2 && edge.x - halfW < tab.right + 2;
      const vertOverlap = drawnY + halfH > tab.top - tabPad && drawnY - halfH < tab.bottom + tabPad;
      if (!horizOverlap || !vertOverlap) {
        continue;
      }
      const upperLimit = hasFiniteEndpoints
        ? Math.min(
            startNode.y < endNode.y
              ? startNode.y + startHalfH + edgeOffsetY
              : endNode.y + endHalfH + edgeOffsetY,
            tab.top
          )
        : Number.NEGATIVE_INFINITY;
      const lowerLimit = hasFiniteEndpoints
        ? Math.max(
            startNode.y < endNode.y
              ? endNode.y - endHalfH + edgeOffsetY
              : startNode.y - startHalfH + edgeOffsetY,
            tab.bottom
          )
        : Number.POSITIVE_INFINITY;
      const aboveSpace = tab.top - upperLimit;
      const belowSpace = lowerLimit - tab.bottom;
      let nextDrawnY = drawnY;
      if (aboveSpace >= edge.height + 12) {
        nextDrawnY = Number.isFinite(upperLimit)
          ? (upperLimit + tab.top) / 2
          : tab.top - halfH - tabPad;
      } else if (belowSpace >= edge.height + 16) {
        nextDrawnY = tab.bottom + halfH + 10;
      } else {
        nextDrawnY =
          aboveSpace >= belowSpace ? tab.top - halfH - tabPad : tab.bottom + halfH + tabPad;
      }
      const nextPreOffsetY = nextDrawnY - edgeOffsetY;
      if (Number.isFinite(nextPreOffsetY)) {
        edge.y = nextPreOffsetY;
        const nextX = interpolateEdgeXAtY(edge.points, nextPreOffsetY, edge.x);
        if (Number.isFinite(nextX)) {
          edge.x = nextX;
        }
      }
      break;
    }
  }
};

const runDagreGraphLayout = (graph, subGraphTitleMargins = {}) => {
  // perf: skip eager graphlibJson.write() serialization (the arg runs every render even when the log is a no-op)
  // log.info('Graph before layout:', JSON.stringify(graphlibJson.write(graph)));

  log.info('############################################# XXX');
  log.info('###                Layout                 ### XXX');
  log.info('############################################# XXX');

  const rankdir = (graph.graph()?.rankdir ?? 'TB').toUpperCase();
  const isVertical = rankdir === 'TB' || rankdir === 'TD' || rankdir === 'BT';
  const isReversed = rankdir === 'BT';

  const { addedDummies, modifiedEdges } = isVertical
    ? prepareVerticalClusterTitleSpacers(graph, subGraphTitleMargins, isReversed)
    : { addedDummies: [], modifiedEdges: [] };

  // Time the actual external dagre call on its own ("layoutCore"); the rest of
  // this function is our wrapper (DOM, graph (de)serialization, …).
  if (injected.profiling) {
    profiler.begin('layoutCore');
  }
  try {
    dagreLayout(graph);
  } finally {
    if (injected.profiling) {
      profiler.end(); // layoutCore
    }
    for (const dummyId of addedDummies) {
      if (graph.hasNode(dummyId)) {
        graph.removeNode(dummyId);
      }
    }
    for (const { edgeObj, hadMinlen, prevMinlen } of modifiedEdges) {
      if (hadMinlen) {
        edgeObj.minlen = prevMinlen;
      } else {
        delete edgeObj.minlen;
      }
    }
  }

  if (isVertical) {
    clearUsecasePackageTabEdgeLabels(graph, subGraphTitleMargins);
  } else {
    adjustHorizontalClusterTitleBounds(graph, subGraphTitleMargins);
  }

  // perf: skip eager graphlibJson.write() serialization (the arg runs every render even when the log is a no-op)
  // log.info('Graph after layout:', JSON.stringify(graphlibJson.write(graph)));
};

const normalizeDagreNode = (graph, nodeId, subGraphTitleTotalMargin) => {
  const node = graph.node(nodeId);
  if (!node) {
    return undefined;
  }

  const normalizedNode = { ...node };
  if (node?.clusterNode) {
    normalizedNode.y = (node.y ?? 0) + subGraphTitleTotalMargin;
  } else if (graph.children(nodeId).length > 0) {
    normalizedNode.height = (node.height ?? 0) + subGraphTitleTotalMargin;
  } else {
    normalizedNode.y = (node.y ?? 0) + subGraphTitleTotalMargin / 2;
  }
  return normalizedNode;
};

const applyDagreNodeLayout = (targetNode, dagreNode) => {
  DAGRE_NODE_LAYOUT_PROPERTIES.forEach((property) => {
    if (dagreNode[property] !== undefined) {
      targetNode[property] = dagreNode[property];
    }
  });
};

const normalizeDagreEdge = (edge, start, end, edgeOffsetY) => ({
  ...edge,
  start: edge.start ?? start,
  end: edge.end ?? end,
  points: (edge.points ?? []).map((point) => ({
    ...point,
    y: typeof point.y === 'number' ? point.y + edgeOffsetY : point.y,
  })),
});

/**
 * Copy the Dagre layout results back onto LayoutData.
 *
 * Known limitations — the normalization only covers the top-level graph:
 * - Recursive clusters: `adjustClustersAndEdges` moves cluster children and intra-cluster edges
 *   into the nested `node.graph`, where they are laid out and painted during the recursive
 *   measure pass in their own coordinate space. Those nodes keep their pre-layout LayoutData
 *   values, and intra-cluster edges are absent from the normalized `data4Layout.edges`.
 * - Self-loops on diagram types where segments are not merged: the three `*-cyclic-special-*`
 *   layout segments replace the original self-edge in `data4Layout.edges`, since they are what
 *   is actually rendered.
 * Consumers of the normalized LayoutData must not assume it is a complete description of the
 * rendered output for cluster diagrams — the recursive paint path owns the nested content.
 */
export const applyDagreLayoutResult = (data4Layout, measuredLayout) => {
  const { graph, mergeSelfLoops, subGraphTitleTotalMargin = 0 } = measuredLayout;
  const nodeById = new Map(data4Layout.nodes.map((node) => [node.id, node]));

  sortNodesByHierarchy(graph).forEach((nodeId) => {
    const dagreNode = normalizeDagreNode(graph, nodeId, subGraphTitleTotalMargin);
    if (!dagreNode) {
      return;
    }

    applyDagreNodeLayout(graph.node(nodeId), dagreNode);

    const targetNode = nodeById.get(nodeId);
    if (targetNode) {
      applyDagreNodeLayout(targetNode, dagreNode);
    }
  });

  const edgeOffsetY = subGraphTitleTotalMargin / 2;
  data4Layout.edges = getEdgesToRender(graph, edgeOffsetY, { mergeSelfLoops }).map(
    ({ edge, start, end }) => normalizeDagreEdge(edge, start, end, edgeOffsetY)
  );

  return data4Layout;
};

const paintDagreLayoutCore = async ({
  elem,
  graph,
  groups: { clusters, edgePaths },
  diagramType,
  id,
  mergeSelfLoops,
  subGraphTitleTotalMargin,
}) => {
  // Move the nodes to the correct place
  let diff = 0;
  await Promise.all(
    sortNodesByHierarchy(graph).map(async function (v) {
      const node = graph.node(v);
      log.info(
        'Position XBX => ' + v + ': (' + node.x,
        ',' + node.y,
        ') width: ',
        node.width,
        ' height: ',
        node.height
      );
      if (node?.clusterNode) {
        // Adjust for padding when on root level
        node.y += subGraphTitleTotalMargin;

        log.info(
          'A tainted cluster node XBX1',
          v,
          node.id,
          node.width,
          node.height,
          node.x,
          node.y,
          graph.parent(v)
        );
        clusterDb.get(node.id).node = node;
        positionNode(node);
      } else {
        // A tainted cluster node
        if (graph.children(v).length > 0) {
          log.info(
            'A pure cluster node XBX1',
            v,
            node.id,
            node.x,
            node.y,
            node.width,
            node.height,
            graph.parent(v)
          );
          node.height += subGraphTitleTotalMargin;
          graph.node(node.parentId);
          const halfPadding = node?.padding / 2 || 0;
          const labelHeight = node?.labelBBox?.height || 0;
          const offsetY = labelHeight - halfPadding || 0;
          log.debug('OffsetY', offsetY, 'labelHeight', labelHeight, 'halfPadding', halfPadding);
          await insertCluster(clusters, node);

          // A cluster in the non-recursive way
          clusterDb.get(node.id).node = node;
        } else {
          // Regular node
          const parent = graph.node(node.parentId);
          node.y += subGraphTitleTotalMargin / 2;
          log.info(
            'A regular node XBX1 - using the padding',
            node.id,
            'parent',
            node.parentId,
            node.width,
            node.height,
            node.x,
            node.y,
            'offsetY',
            node.offsetY,
            'parent',
            parent,
            parent?.offsetY,
            node
          );

          positionNode(node);
        }
      }
    })
  );

  // Move the edge labels to the correct place after layout
  const edgeOffsetY = subGraphTitleTotalMargin / 2;
  const edgesToRender = getEdgesToRender(graph, edgeOffsetY, { mergeSelfLoops });

  edgesToRender.forEach(function ({ edge, start, end }) {
    log.info('Edge', start, '->', end, edge);

    edge.points.forEach((point) => (point.y += edgeOffsetY));
    const startNode = graph.node(start);
    const endNode = graph.node(end);
    const paths = insertEdge(edgePaths, edge, clusterDb, diagramType, startNode, endNode, id);
    positionEdgeLabel(edge, paths);
  });

  graph.nodes().forEach(function (v) {
    const n = graph.node(v);
    log.info(v, n.type, n.diff);
    if (n.isGroup) {
      diff = n.diff;
    }
  });
  log.warn('Returning from recursive render XAX', elem, diff);
  return { elem, diff };
};

const renderDagreSubgraph = async (options) => {
  const measuredLayout = await measureDagreGraph(options);
  runDagreGraphLayout(measuredLayout.graph, measuredLayout.subGraphTitleMargins);
  return await paintDagreLayoutCore(measuredLayout);
};

export const prepareLayoutForDagre = (data4Layout) => {
  const graph = new graphlib.Graph({
    multigraph: true,
    compound: true,
  })
    .setGraph({
      rankdir: data4Layout.direction,
      // Precedence: an explicit top-level config override (only present when a
      // user sets it - it has no schema default) > the value the diagram's own
      // renderer put on data4Layout (usually derived from that diagram's config)
      // > the flowchart config as a generic fallback. The flowchart keys have
      // schema defaults and therefore always exist, so they must come last or
      // they silently shadow every diagram's own spacing (see #7932).
      nodesep:
        data4Layout.config?.nodeSpacing ||
        data4Layout.nodeSpacing ||
        data4Layout.config?.flowchart?.nodeSpacing,
      ranksep:
        data4Layout.config?.rankSpacing ||
        data4Layout.rankSpacing ||
        data4Layout.config?.flowchart?.rankSpacing,
      marginx: 8,
      marginy: 8,
    })
    .setDefaultEdgeLabel(function () {
      return {};
    });

  data4Layout.nodes.forEach((node) => {
    graph.setNode(node.id, { ...node });
    if (node.parentId) {
      graph.setParent(node.id, node.parentId);
    }
  });

  log.debug('Edges:', data4Layout.edges);
  data4Layout.edges.forEach((edge) => {
    if (edge.start === edge.end) {
      // Keep the dagre dummy-node workaround for layout, then merge these segments before rendering.
      const nodeId = edge.start;
      const specialId1 = nodeId + '---' + nodeId + '---1';
      const specialId2 = nodeId + '---' + nodeId + '---2';
      const node = graph.node(nodeId);
      graph.setNode(specialId1, {
        domId: specialId1,
        id: specialId1,
        parentId: node.parentId,
        labelStyle: '',
        label: '',
        padding: 0,
        shape: 'labelRect',
        // shape: 'rect',
        style: '',
        width: 10,
        height: 10,
      });
      graph.setParent(specialId1, node.parentId);
      graph.setNode(specialId2, {
        domId: specialId2,
        id: specialId2,
        parentId: node.parentId,
        labelStyle: '',
        padding: 0,
        // shape: 'rect',
        shape: 'labelRect',
        label: '',
        style: '',
        width: 10,
        height: 10,
      });
      graph.setParent(specialId2, node.parentId);

      const originalEdge = structuredClone(edge);
      const edge1 = structuredClone(edge);
      const edgeMid = structuredClone(edge);
      const edge2 = structuredClone(edge);
      // Preserve the original edge so the final SVG path uses the logical self-loop id and data.
      edge1.originalEdge = originalEdge;
      edge1.selfLoop = { id: originalEdge.id, order: 0 };
      edgeMid.originalEdge = originalEdge;
      edgeMid.selfLoop = { id: originalEdge.id, order: 1 };
      edge2.originalEdge = originalEdge;
      edge2.selfLoop = { id: originalEdge.id, order: 2 };
      edge1.label = '';
      edge1.arrowTypeEnd = 'none';
      edge1.endLabelLeft = '';
      edge1.endLabelRight = ''; // defensive
      edge1.startLabelLeft = ''; // defensive
      edge1.id = nodeId + '-cyclic-special-1';
      edgeMid.startLabelRight = '';
      edgeMid.startLabelLeft = ''; // defensive
      edgeMid.endLabelLeft = '';
      edgeMid.endLabelRight = ''; // defensive
      edgeMid.arrowTypeStart = 'none';
      edgeMid.arrowTypeEnd = 'none';
      edgeMid.id = nodeId + '-cyclic-special-mid';
      edge2.label = '';
      edge2.startLabelRight = '';
      edge2.startLabelLeft = ''; // defensive
      edge2.arrowTypeStart = 'none';
      if (node.isGroup) {
        edge1.fromCluster = nodeId;
        edge2.toCluster = nodeId;
      }
      edge2.id = nodeId + '-cyclic-special-2';
      edge2.arrowTypeStart = 'none';
      graph.setEdge(nodeId, specialId1, edge1, nodeId + '-cyclic-special-0');
      graph.setEdge(specialId1, specialId2, edgeMid, nodeId + '-cyclic-special-1');
      graph.setEdge(specialId2, nodeId, edge2, nodeId + '-cyclic-special-2');
    } else {
      graph.setEdge(edge.start, edge.end, { ...edge }, edge.id);
    }
  });

  // perf: skip eager graphlibJson.write() serialization (the arg runs every render even when the log is a no-op)
  // log.debug('Graph at first:', JSON.stringify(graphlibJson.write(graph)));
  adjustClustersAndEdges(graph);
  // perf: skip eager graphlibJson.write() serialization (the arg runs every render even when the log is a no-op)
  // log.warn('Graph after XAX:', JSON.stringify(graphlibJson.write(graph)));

  return { graph };
};

export const measureDagreLayout = async (data4Layout, { element, preparedLayout }) => {
  const prepared = preparedLayout ?? prepareLayoutForDagre(data4Layout);
  const siteConfig = getConfig();
  const measuredLayout = await measureDagreGraph({
    element,
    graph: prepared.graph,
    diagramType: data4Layout.type,
    id: data4Layout.diagramId,
    parentCluster: undefined,
    siteConfig,
  });
  prepared.measuredLayout = measuredLayout;
  return measuredLayout;
};

export const runDagreLayoutCore = (data4Layout, context) => {
  const measuredLayout = context.preparedLayout?.measuredLayout;

  if (!measuredLayout) {
    throw new Error('runDagreLayoutCore requires measureDagreLayout to run first');
  }

  runDagreGraphLayout(measuredLayout.graph, measuredLayout.subGraphTitleMargins);
  applyDagreLayoutResult(data4Layout, measuredLayout);
  return measuredLayout;
};

const getDagrePaintNodes = (_data4Layout, { measure }) =>
  sortNodesByHierarchy(measure.graph)
    .map((nodeId) => measure.graph.node(nodeId))
    .filter(Boolean);

const getDagreEdgeNode = (nodeId, _edge, { measure }) =>
  nodeId ? measure.graph.node(nodeId) : undefined;

export const render = createCommonLayoutRenderer({
  prepareLayout: prepareLayoutForDagre,
  measureLayout: measureDagreLayout,
  runLayoutCore: runDagreLayoutCore,
  paintOptions: {
    clusterDb,
    getNodes: getDagrePaintNodes,
    getEdgeNode: getDagreEdgeNode,
    skipNode: (node, { measure }) => !measure.graph.hasNode(node.id),
    isCluster: (node, { measure }) =>
      measure.graph.hasNode(node.id) && (measure.graph.children(node.id) ?? []).length > 0,
  },
});
