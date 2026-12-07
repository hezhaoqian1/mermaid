import type { Selection } from 'd3';
import * as graphlib from 'dagre-d3-es/src/graphlib/index.js';
import type { ClusterNode, LayoutData, NonClusterNode, ShapeRenderOptions } from './types.js';
import { getConfig } from '../diagram-api/diagramAPI.js';
import { evaluate } from '../config.js';
import { hasEdgeLabel, insertEdgeLabel } from './rendering-elements/edges.js';
import { insertNode } from './rendering-elements/nodes.js';
import { labelHelper } from './rendering-elements/shapes/util.js';
import { hasKnownNodeBounds } from './rendering-elements/shapes/knownBounds.js';
import fastdom from './fastdom.js';

// Update type:
type D3Selection<T extends SVGElement = SVGElement> = Selection<
  T,
  unknown,
  Element | null,
  unknown
>;

interface LayoutElementGroups {
  clusters: D3Selection<SVGGElement>;
  edgePaths: D3Selection<SVGGElement>;
  edgeLabels: D3Selection<SVGGElement>;
  nodes: D3Selection<SVGGElement>;
  rootGroups: D3Selection<SVGGElement>;
}

export interface CreateLayoutElementGroupsOptions {
  edgePathsClass?: string;
}

export function createLayoutElementGroups(
  element: D3Selection,
  { edgePathsClass = 'edges edgePaths' }: CreateLayoutElementGroupsOptions = {}
): LayoutElementGroups {
  const rootGroups = element.insert('g').attr('class', 'root');
  const clusters = rootGroups.insert('g').attr('class', 'clusters');
  const edgePaths = rootGroups.insert('g').attr('class', edgePathsClass);
  const edgeLabels = rootGroups.insert('g').attr('class', 'edgeLabels');
  const nodes = rootGroups.insert('g').attr('class', 'nodes');

  return { clusters, edgePaths, edgeLabels, nodes, rootGroups };
}

export async function measureGroupLabel(
  nodesGroup: D3Selection<SVGGElement>,
  node: ClusterNode,
  measureWidth?: number
): Promise<void> {
  if (node.label) {
    // `roundedWithTitle` composite states always paint via `createLabel` (`markdown: false`,
    // `width: Infinity`) even though `state/dataFetcher.ts` tags nodes with `labelType: 'markdown'`.
    // `usecaseSystemBoundary` always paints via `createText` with its default `width: 200` and
    // `markdown: true` (`clusters.js:786`), whereas `usecaseDb.ts` sets `wrappingWidth: 120`
    // and ELK passes `unwrapGroupLabels: true`. Match the paint configuration 1:1 on a temporary
    // clone so `node.labelBBox` is exact across both Dagre and ELK without mutating `node`.
    const isRoundedHeader = node.shape === 'roundedWithTitle';
    const isUsecaseBoundary = node.shape === 'usecaseSystemBoundary';
    const isSwimlaneHeader = node.shape === 'swimlane' || node.shape === 'pool';
    const effectiveWidth =
      isRoundedHeader || isSwimlaneHeader
        ? Number.POSITIVE_INFINITY
        : isUsecaseBoundary
          ? 200
          : measureWidth;
    const measureNode =
      effectiveWidth === undefined && !isRoundedHeader && !isUsecaseBoundary && !isSwimlaneHeader
        ? node
        : {
            ...node,
            ...(effectiveWidth === undefined ? {} : { width: effectiveWidth }),
            ...(isRoundedHeader
              ? { labelType: 'text' as const }
              : isUsecaseBoundary || isSwimlaneHeader
                ? { labelType: 'markdown' as const }
                : {}),
          };
    const { shapeSvg, bbox } = await labelHelper(nodesGroup, measureNode);
    node.labelBBox = { width: bbox.width, height: bbox.height };
    shapeSvg.remove();
  } else {
    node.labelBBox = { width: 0, height: 0 };
  }
}

export async function insertMeasuredNode(
  nodesGroup: D3Selection<SVGGElement>,
  node: NonClusterNode,
  renderOptions: ShapeRenderOptions
): Promise<D3Selection<SVGElement | SVGGElement>> {
  const childNodeEl = await insertNode(nodesGroup, node, renderOptions);
  // Shapes that passed exact analytical `knownBounds` to `updateNodeBounds` (such as
  // non-handDrawn `drawRect` and `folder`) already populated exact `width`/`height`
  // equal to `childNodeEl.getBBox()` for HTML labels; skip the synchronous reflow
  // completely. For SVG `<text>` labels (`htmlLabels: false`) or C4 stereotype nodes
  // (`node.stereotype !== undefined`, which `labelHelper` delegates to `c4LabelHelper`
  // as pure SVG `<text>`), always run batched `fastdom.measure(() => domNode.getBBox())`
  // so SVG text geometry parity is preserved.
  const configHtmlLabels =
    renderOptions.config?.htmlLabels ??
    renderOptions.config?.flowchart?.htmlLabels ??
    getConfig()?.htmlLabels ??
    getConfig()?.flowchart?.htmlLabels;
  const isHtmlLabel = node.useHtmlLabels ?? evaluate(configHtmlLabels);
  if (
    isHtmlLabel &&
    node.stereotype === undefined &&
    hasKnownNodeBounds(node) &&
    typeof node.width === 'number' &&
    typeof node.height === 'number' &&
    Number.isFinite(node.width) &&
    Number.isFinite(node.height) &&
    node.width > 0 &&
    node.height > 0
  ) {
    return childNodeEl as D3Selection<SVGElement | SVGGElement>;
  }
  // Batch DOM `getBBox()` across `Promise.all` nodes via `fastdom.measure` so all
  // non-rect shapes flush in a single reflow instead of one per node.
  const domNode = childNodeEl.node();
  const boundingBox = domNode
    ? ((await fastdom.measure(() => domNode.getBBox())) ?? { width: 0, height: 0 })
    : { width: 0, height: 0 };
  node.width = boundingBox.width;
  node.height = boundingBox.height;
  return childNodeEl as D3Selection<SVGElement | SVGGElement>;
}

/**
 * Creates a graph by merging the graph construction and DOM element insertion.
 *
 * This function creates the graph, inserts the SVG groups (clusters, edgePaths, edgeLabels, nodes)
 * into the provided element, and uses `insertNode` to add nodes to the diagram. Node dimensions
 * are computed using each node's bounding box.
 *
 * @param element - The D3 selection in which the SVG groups are inserted.
 * @param data4Layout - The layout data containing nodes and edges.
 * @returns A promise resolving to an object containing the graph and the inserted groups.
 */
export interface CreateGraphOptions {
  /**
   * Measure cluster labels at their natural width rather than wrapping them at
   * `flowchart.wrappingWidth`. Layouts that derive a compound node's size from
   * this measurement (ELK) opt in, so measurement matches what `insertCluster`
   * actually paints. Markdown labels are always measured wrapped — they are the
   * ones meant to wrap, and they are painted wrapped too.
   */
  unwrapGroupLabels?: boolean;
}

/**
 * Resolves the flow direction that applies to a node: the `dir` of the nearest
 * ancestor group that declares one (a subgraph or composite state with its own
 * direction), falling back to the diagram-level direction. Direction-sensitive
 * shapes (e.g. fork/join bars, which must run perpendicular to the flow) rely
 * on this — the dagre path gets the same information via each subgraph's
 * `rankdir` during its recursive render.
 */
function resolveNodeDir(
  node: NonClusterNode,
  nodeById: Map<string, LayoutData['nodes'][number]>,
  diagramDir?: string
): string | undefined {
  let current: LayoutData['nodes'][number] | undefined = node;
  const seen = new Set<string>();
  while (current) {
    if (current.dir) {
      return current.dir;
    }
    if (!current.parentId || seen.has(current.parentId)) {
      break;
    }
    seen.add(current.parentId);
    current = nodeById.get(current.parentId);
  }
  return diagramDir;
}

export async function createGraphWithElements(
  element: D3Selection,
  data4Layout: LayoutData,
  options: CreateGraphOptions = {}
): Promise<{
  graph: graphlib.Graph;
  groups: {
    clusters: D3Selection<SVGGElement>;
    edgePaths: D3Selection<SVGGElement>;
    edgeLabels: D3Selection<SVGGElement>;
    nodes: D3Selection<SVGGElement>;
    rootGroups: D3Selection<SVGGElement>;
  };
  nodeElements: Map<string, D3Selection<SVGElement | SVGGElement>>;
}> {
  // Create a directed, multi graph.
  const graph = new graphlib.Graph({
    multigraph: true,
    compound: true,
  });
  const edgesToProcess = [...data4Layout.edges];
  const config = getConfig();
  const groups = createLayoutElementGroups(element);
  const { edgeLabels, nodes: nodesGroup } = groups;

  const nodeElements = new Map<string, D3Selection<SVGElement | SVGGElement>>();
  const nodeById = new Map(data4Layout.nodes.map((node) => [node.id, node]));
  const diagramDir = (data4Layout as { direction?: string }).direction;

  // When the container element is detached (no real DOM — e.g. headless unit
  // tests that exercise the layout engine without rendering), `insertNode`
  // cannot measure labels and would dereference a null node. The browser
  // always passes a live container, so render + measure only when one exists;
  // otherwise still build the graph topology with unmeasured (0) sizes.
  const hasDom = element.node() != null;

  // Insert nodes into the DOM and add them to the graph.
  await Promise.all(
    data4Layout.nodes.map(async (node) => {
      if (node.isGroup) {
        if (hasDom) {
          // `insertCluster` paints plain cluster labels (and `roundedWithTitle`
          // composite state headers) through `createLabel`, which uses an infinite
          // width, while `labelHelper` falls back to `flowchart.wrappingWidth` when
          // `node.width` is undefined — so measure and paint disagree unless unwrapped.
          // Markdown labels are painted wrapped (`width: node.width`), so they keep
          // wrapped measurement either way.
          const unwrap =
            node.shape === 'roundedWithTitle' ||
            (Boolean(options.unwrapGroupLabels) && node.labelType !== 'markdown');
          await measureGroupLabel(nodesGroup, node, unwrap ? Number.POSITIVE_INFINITY : undefined);
        }
        graph.setNode(node.id, { ...node });
      } else {
        if (hasDom) {
          const childNodeEl = await insertMeasuredNode(nodesGroup, node, {
            config,
            dir: resolveNodeDir(node, nodeById, diagramDir),
          });
          nodeElements.set(node.id, childNodeEl);
        }
        graph.setNode(node.id, { ...node });
      }
    })
  );
  // Measure edge labels concurrently so `fastdom.measure` batches all label reflows
  // into a single flush while preserving deterministic SVG child order (`insertEdgeLabel`
  // appends its `<g class="edgeLabel">` synchronously before its first `await`).
  if (hasDom) {
    await Promise.all(
      edgesToProcess.map((edge) =>
        hasEdgeLabel(edge) ? insertEdgeLabel(edgeLabels, edge) : undefined
      )
    );
  }

  // Add edges to the graph in deterministic order.
  const existingEdgeIds = new Set(data4Layout.edges.map((existingEdge) => existingEdge.id));
  for (const edge of edgesToProcess) {
    graph.setEdge(edge.start!, edge.end!, { ...edge }, edge.id);
    if (!existingEdgeIds.has(edge.id)) {
      data4Layout.edges.push(edge);
      existingEdgeIds.add(edge.id);
    }
  }

  // DDLT size capture (dev / test tooling only). The capture module is loaded
  // via dynamic import so it is never bundled into the production render path:
  // in published builds `window.mermaidCaptureSizes` is unset, so this guard is
  // a single property read and the import resolves to a lazily-loaded chunk that
  // is only fetched when a developer explicitly enables capture.
  // See layout-algorithms/ddlt/sizeCapture.ts.
  if ((globalThis as unknown as { mermaidCaptureSizes?: boolean }).mermaidCaptureSizes) {
    const { captureNodeSizes } = await import('./layout-algorithms/ddlt/sizeCapture.js');
    captureNodeSizes(element, data4Layout);
  }

  return {
    graph,
    groups,
    nodeElements,
  };
}
