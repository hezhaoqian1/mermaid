import type { Node } from '../../types.js';

const knownBoundsNodes = new WeakSet<Node>();

export const markNodeBoundsKnown = (node: Node): void => {
  knownBoundsNodes.add(node);
};

export const clearNodeBoundsKnown = (node: Node): void => {
  knownBoundsNodes.delete(node);
};

export const hasKnownNodeBounds = (node: Node): boolean => knownBoundsNodes.has(node);
