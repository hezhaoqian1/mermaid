/** Decorates with functions required by mermaids dagre-wrapper. */
import { log } from '../../../logger.js';
import * as graphlib from 'dagre-d3-es/src/graphlib/index.js';

export let clusterDb = new Map();
let descendants = new Map();
let parents = new Map();

export const clear = () => {
  descendants.clear();
  parents.clear();
  clusterDb.clear();
};

const isDescendant = (id, ancestorId) => {
  const ancestorDescendants = descendants.get(ancestorId);
  const found = ancestorDescendants ? ancestorDescendants.has(id) : false;
  log.trace('In isDescendant', ancestorId, ' ', id, ' = ', found);
  return found;
};

const edgeInCluster = (edge, clusterId) => {
  const clusterDescendants = descendants.get(clusterId);
  log.info('Descendants of ', clusterId, ' is ', clusterDescendants);
  log.info('Edge is ', edge);
  if (edge.v === clusterId || edge.w === clusterId) {
    return false;
  }

  if (!clusterDescendants) {
    log.debug('Tilt, ', clusterId, ',not in descendants');
    return false;
  }

  return clusterDescendants.has(edge.v) || clusterDescendants.has(edge.w);
};

const copy = (clusterId, graph, newGraph, rootId) => {
  log.debug(
    'Copying children of ',
    clusterId,
    'root',
    rootId,
    'data',
    graph.node(clusterId),
    rootId
  );
  const nodes = graph.children(clusterId) || [];

  if (clusterId !== rootId) {
    nodes.push(clusterId);
  }

  log.debug('Copying (nodes) clusterId', clusterId, 'nodes', nodes);

  nodes.forEach((node) => {
    if (graph.children(node).length > 0) {
      copy(node, graph, newGraph, rootId);
    } else {
      const data = graph.node(node);
      log.info('cp ', node, ' to ', rootId, ' with parent ', clusterId);
      newGraph.setNode(node, data);
      if (rootId !== graph.parent(node)) {
        log.debug('Setting parent', node, graph.parent(node));
        newGraph.setParent(node, graph.parent(node));
      }

      if (clusterId !== rootId && node !== clusterId) {
        log.debug('Setting parent', node, clusterId);
        newGraph.setParent(node, clusterId);
      } else {
        log.info('In copy ', clusterId, 'root', rootId, 'data', graph.node(clusterId), rootId);
        log.debug(
          'Not Setting parent for node=',
          node,
          'cluster!==rootId',
          clusterId !== rootId,
          'node!==clusterId',
          node !== clusterId
        );
      }
      const edges = graph.edges(node);
      log.debug('Copying Edges', edges);
      edges.forEach((edge) => {
        log.info('Edge', edge);
        const data = graph.edge(edge.v, edge.w, edge.name);
        log.info('Edge data', data, rootId);
        try {
          if (edgeInCluster(edge, rootId)) {
            log.info('Copying as ', edge.v, edge.w, data, edge.name);
            newGraph.setEdge(edge.v, edge.w, data, edge.name);
            log.info('newGraph edges ', newGraph.edges(), newGraph.edge(newGraph.edges()[0]));
          } else {
            log.info(
              'Skipping copy of edge ',
              edge.v,
              '-->',
              edge.w,
              ' rootId: ',
              rootId,
              ' clusterId:',
              clusterId
            );
          }
        } catch (e) {
          log.error(e);
        }
      });
    }
    log.debug('Removing node', node);
    graph.removeNode(node);
  });
};

const collectDescendants = (id, graph, out) => {
  const children = graph.children(id);
  for (const child of children) {
    parents.set(child, id);
    out.push(child);
    collectDescendants(child, graph, out);
  }
};

export const extractDescendants = (id, graph) => {
  const res = [];
  collectDescendants(id, graph, res);
  return res;
};

export const validate = (graph) => {
  const edges = graph.edges();
  log.trace('Edges: ', edges);
  for (const edge of edges) {
    if (graph.children(edge.v).length > 0) {
      log.trace('The node ', edge.v, ' is part of and edge even though it has children');
      return false;
    }
    if (graph.children(edge.w).length > 0) {
      log.trace('The node ', edge.w, ' is part of and edge even though it has children');
      return false;
    }
  }
  return true;
};

const findCommonEdges = (graph, id1, id2) => {
  const edges1 = graph.nodeEdges(id1) ?? [];
  const edges2 = graph.nodeEdges(id2) ?? [];
  if (edges1.length === 0 || edges2.length === 0) {
    return [];
  }
  const edges2Pairs = new Set(edges2.map((edge) => `${edge.v}\0${edge.w}`));
  const result = [];
  for (const edge of edges1) {
    const v = edge.v === id1 ? id2 : edge.v;
    const w = edge.w === id1 ? id1 : edge.w;
    if (edges2Pairs.has(`${v}\0${w}`)) {
      result.push({ v, w });
    }
  }
  return result;
};

export const findNonClusterChild = (id, graph, clusterId) => {
  const children = graph.children(id);
  log.trace('Searching children of id ', id, children);
  if (children.length < 1) {
    return id;
  }
  let reserve;
  for (const child of children) {
    const _id = findNonClusterChild(child, graph, clusterId);

    const commonEdges = findCommonEdges(graph, clusterId, _id);

    if (_id) {
      if (commonEdges.length > 0) {
        reserve = _id;
      } else {
        return _id;
      }
    }
  }
  return reserve;
};

const getAnchorId = (id) => {
  if (!clusterDb.has(id)) {
    return id;
  }
  if (!clusterDb.get(id).externalConnections) {
    return id;
  }

  if (clusterDb.has(id)) {
    return clusterDb.get(id).id;
  }
  return id;
};

export const adjustClustersAndEdges = (graph, depth) => {
  if (!graph || depth > 10) {
    log.debug('Opting out, no graph ');
    return;
  } else {
    log.debug('Opting in, graph ');
  }

  for (const id of graph.nodes()) {
    const children = graph.children(id);
    if (children.length > 0) {
      const replacementId = findNonClusterChild(id, graph, id);
      log.debug('Cluster identified', id, ' Replacement id in edges: ', replacementId);
      descendants.set(id, new Set(extractDescendants(id, graph)));
      clusterDb.set(id, { id: replacementId, clusterData: graph.node(id) });
    }
  }

  // Mark every cluster crossed by an edge in O(E * depth) by walking parent chains
  // instead of scanning all edges for every node/cluster in O(N * E + C * E * N).
  const edges = graph.edges();
  const ancestorsV = new Set();
  for (const edge of edges) {
    ancestorsV.clear();
    let curV = graph.parent(edge.v);
    while (curV !== undefined) {
      ancestorsV.add(curV);
      curV = graph.parent(curV);
    }
    let curW = graph.parent(edge.w);
    while (curW !== undefined) {
      if (ancestorsV.has(curW)) {
        ancestorsV.delete(curW);
      } else {
        const entry = clusterDb.get(curW);
        if (entry) {
          entry.externalConnections = true;
        }
      }
      curW = graph.parent(curW);
    }
    for (const anc of ancestorsV) {
      const entry = clusterDb.get(anc);
      if (entry) {
        entry.externalConnections = true;
      }
    }
  }

  for (const id of clusterDb.keys()) {
    const nonClusterChild = clusterDb.get(id).id;
    const parent = graph.parent(nonClusterChild);

    if (parent !== id && clusterDb.has(parent) && !clusterDb.get(parent).externalConnections) {
      clusterDb.get(id).id = parent;
    }
    // When this cluster has a direct outgoing edge AND its current anchor sits inside
    // a sibling subgraph that will be extracted (collapsed into a clusterNode), the
    // anchor will disappear by render time and the edge endpoint becomes undefined.
    // Re-anchor onto a node that survives extraction.
    const hasDirectOutgoingEdge = (graph.outEdges(id)?.length ?? 0) > 0;
    if (
      nonClusterChild &&
      clusterDb.get(id)?.externalConnections &&
      hasDirectOutgoingEdge &&
      isNodeInExtractableCluster(graph, nonClusterChild, id)
    ) {
      const safeAnchor = findSafeAnchorNode(graph, id, graph.parent(nonClusterChild));
      if (safeAnchor) {
        clusterDb.get(id).id = safeAnchor;
      }
    }
  }

  edges.forEach(function (e) {
    const edge = graph.edge(e);
    log.debug('Edge', e.v, '->', e.w, e, edge);

    let v = e.v;
    let w = e.w;
    log.debug(
      'Fix XXX',
      clusterDb,
      'ids:',
      e.v,
      e.w,
      'Translating: ',
      clusterDb.get(e.v),
      ' --- ',
      clusterDb.get(e.w)
    );
    if (clusterDb.get(e.v) || clusterDb.get(e.w)) {
      log.debug('Fixing and trying - removing XXX', e.v, e.w, e.name);
      v = getAnchorId(e.v);
      w = getAnchorId(e.w);
      graph.removeEdge(e.v, e.w, e.name);
      if (v !== e.v) {
        const parent = graph.parent(v);
        clusterDb.get(parent).externalConnections = true;
        edge.fromCluster = e.v;
      }
      if (w !== e.w) {
        const parent = graph.parent(w);
        clusterDb.get(parent).externalConnections = true;
        edge.toCluster = e.w;
      }
      log.debug('Fix Replacing with XXX', v, w, e.name);
      graph.setEdge(v, w, edge, e.name);
    }
  });
  // perf: skip eager graphlibJson.write() serialization (the arg runs every render even when the log is a no-op)
  // log.debug('Adjusted Graph', graphlibJson.write(graph));
  extractor(graph, 0);

  log.trace(clusterDb);
};

export const extractor = (graph, depth) => {
  // perf: skip eager graphlibJson.write() serialization (the arg runs every render even when the log is a no-op)
  // log.debug('extractor - ', depth, graphlibJson.write(graph), graph.children('D'));
  if (depth > 10) {
    log.error('Bailing out');
    return;
  }
  let nodes = graph.nodes();
  let hasChildren = false;
  for (const node of nodes) {
    const children = graph.children(node);
    hasChildren = hasChildren || children.length > 0;
  }

  if (!hasChildren) {
    log.debug('Done, no node has children', graph.nodes());
    return;
  }
  log.debug('Nodes = ', nodes, depth);
  for (const node of nodes) {
    log.debug(
      'Extracting node',
      node,
      clusterDb,
      clusterDb.has(node) && !clusterDb.get(node).externalConnections,
      !graph.parent(node),
      graph.node(node),
      graph.children('D'),
      ' Depth ',
      depth
    );
    if (!clusterDb.has(node)) {
      log.debug('Not a cluster', node, depth);
    } else if (
      !clusterDb.get(node).externalConnections &&
      graph.children(node) &&
      graph.children(node).length > 0
    ) {
      // Original behaviour: cluster without external connections gets its own sub-graph.
      log.debug(
        'Cluster without external connections, without a parent and with children',
        node,
        depth
      );

      const graphSettings = graph.graph();
      let dir = graphSettings.rankdir === 'TB' ? 'LR' : 'TB';
      if (clusterDb.get(node)?.clusterData?.dir) {
        dir = clusterDb.get(node).clusterData.dir;
        log.debug('Fixing dir', clusterDb.get(node).clusterData.dir, dir);
      }

      const clusterGraph = new graphlib.Graph({
        multigraph: true,
        compound: true,
      })
        .setGraph({
          rankdir: dir,
          nodesep: 50,
          ranksep: 50,
          marginx: 8,
          marginy: 8,
        })
        .setDefaultEdgeLabel(function () {
          return {};
        });

      // perf: skip eager graphlibJson.write() serialization (the arg runs every render even when the log is a no-op)
      // log.debug('Old graph before copy', graphlibJson.write(graph));
      copy(node, graph, clusterGraph, node);
      graph.setNode(node, {
        clusterNode: true,
        id: node,
        clusterData: clusterDb.get(node).clusterData,
        label: clusterDb.get(node).label,
        graph: clusterGraph,
      });
      // perf: skip eager graphlibJson.write() serialization (the arg runs every render even when the log is a no-op)
      // log.debug('Old graph after copy', graphlibJson.write(graph));
    } else {
      log.debug(
        'Cluster ** ',
        node,
        ' **not meeting the criteria !externalConnections:',
        !clusterDb.get(node).externalConnections,
        ' no parent: ',
        !graph.parent(node),
        ' children ',
        graph.children(node) && graph.children(node).length > 0,
        graph.children('D'),
        depth
      );
      log.debug(clusterDb);
    }
  }

  nodes = graph.nodes();
  log.debug('New list of nodes', nodes);
  for (const node of nodes) {
    const data = graph.node(node);
    log.debug(' Now next level', node, data);
    if (data?.clusterNode) {
      extractor(data.graph, depth + 1);
    }
  }
};

const collectSortedHierarchy = (graph, nodes, result) => {
  if (nodes.length === 0) {
    return;
  }
  for (const node of nodes) {
    result.push(node);
  }
  for (const node of nodes) {
    const children = graph.children(node);
    if (children.length > 0) {
      collectSortedHierarchy(graph, children, result);
    }
  }
};

export const sortNodesByHierarchy = (graph) => {
  const result = [];
  collectSortedHierarchy(graph, graph.children(), result);
  return result;
};

/** Checks if a node is inside a cluster that will be extracted (has no external connections). */
const isNodeInExtractableCluster = (graph, node, rootId) => {
  let parent = graph.parent(node);

  while (parent && parent !== rootId) {
    const cluster = clusterDb.get(parent);
    if (cluster && !cluster.externalConnections) {
      return true;
    }
    parent = graph.parent(parent);
  }

  return false;
};

/** Finds an alternative anchor node for a cluster that is not inside an extractable cluster. */
const findSafeAnchorNode = (graph, clusterId, excludedCluster) => {
  const children = graph.children(clusterId) ?? [];

  for (const child of children) {
    if (child === excludedCluster || isDescendant(child, excludedCluster)) {
      continue;
    }

    // findNonClusterChild returns the leaf itself when child is a leaf, or drills
    // into a subgraph to find a non-cluster descendant. A returned leaf sibling is
    // a perfectly valid anchor — only skip when the lookup found nothing usable.
    const candidate = findNonClusterChild(child, graph, clusterId);
    if (!candidate) {
      continue;
    }

    if (!isNodeInExtractableCluster(graph, candidate, clusterId)) {
      return candidate;
    }
  }

  return null;
};
