import { select } from 'd3';
import { describe, expect, it, vi } from 'vitest';
import type { Node } from '../../types.js';
import type { D3Selection } from '../../../types.js';

const mockBBox = { width: 80, height: 24 };

const labelHelperMock = vi.hoisted(() =>
  vi.fn((parent: D3Selection<SVGGElement>, node: Node) => {
    const shapeSvg = parent.insert('g').attr('class', 'node').attr('id', node.id);
    return Promise.resolve({ shapeSvg, bbox: { ...mockBBox } });
  })
);

const updateNodeBoundsMock = vi.hoisted(() =>
  vi.fn((node: Node, element: D3Selection<SVGPolygonElement>) => {
    const pointsAttr = element.attr('points') ?? '';
    const coords = pointsAttr
      .trim()
      .split(/\s+/)
      .map((pair) => pair.split(',').map(Number));
    const xs = coords.map(([x]) => x);
    const ys = coords.map(([, y]) => y);
    if (xs.length > 0 && ys.length > 0) {
      node.width = Math.max(...xs) - Math.min(...xs);
      node.height = Math.max(...ys) - Math.min(...ys);
    }
  })
);

vi.mock('./util.js', () => ({
  labelHelper: labelHelperMock,
  updateNodeBounds: updateNodeBoundsMock,
  getNodeClasses: () => 'node default',
}));

const { hexagon } = await import('./hexagon.js');

const createParent = () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const g = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'));
  return select(g) as unknown as D3Selection<SVGGElement>;
};

describe('hexagon shape geometry and padding', () => {
  it('applies wa=70 to width and ha=32 to height in neo look (no X/Y inversion)', async () => {
    labelHelperMock.mockClear();
    const node: Node = {
      id: 'hex-neo',
      isGroup: false,
      label: '订单校验',
      look: 'neo',
      padding: 15,
    };

    const shapeSvg = await hexagon(createParent(), node);
    const polygon = shapeSvg.select('polygon');

    const expectedH = mockBBox.height + 32;
    const expectedM = expectedH / 3.5;
    const expectedW = mockBBox.width + 2 * expectedM + 70;

    expect(polygon.node()).toBeTruthy();
    expect(node.height).toBeCloseTo(expectedH, 5);
    expect(node.width).toBeCloseTo(expectedW, 5);
    // Horizontal padding (70) must strictly exceed vertical padding (32) in neo look.
    expect(node.width! - mockBBox.width - 2 * expectedM).toBeCloseTo(70, 5);
    expect(node.height! - mockBBox.height).toBeCloseTo(32, 5);
  });

  it('applies node.padding to both axes in classic look', async () => {
    const node: Node = {
      id: 'hex-classic',
      isGroup: false,
      label: 'Check',
      look: 'classic',
      padding: 16,
    };

    await hexagon(createParent(), node);

    const expectedH = mockBBox.height + 16;
    const expectedM = expectedH / 4;
    const expectedW = mockBBox.width + 2 * expectedM + 16;

    expect(node.height).toBeCloseTo(expectedH, 5);
    expect(node.width).toBeCloseTo(expectedW, 5);
  });

  it('does not collapse height to zero when only explicit node.width is supplied', async () => {
    const node: Node = {
      id: 'hex-width-only',
      isGroup: false,
      label: 'Width only',
      look: 'neo',
      width: 240,
    };

    await hexagon(createParent(), node);

    expect(node.height).toBeCloseTo(mockBBox.height + 32, 5);
    expect(node.width).toBeCloseTo(240, 5);
  });

  it('does not collapse width to zero when only explicit node.height is supplied', async () => {
    const node: Node = {
      id: 'hex-height-only',
      isGroup: false,
      label: 'Height only',
      look: 'neo',
      height: 100,
    };

    await hexagon(createParent(), node);

    const expectedM = 100 / 3.5;
    expect(node.height).toBeCloseTo(100, 5);
    expect(node.width).toBeCloseTo(mockBBox.width + 2 * expectedM + 70, 5);
  });

  it('honors explicit width and height while never shrinking below label plus padding', async () => {
    const largeNode: Node = {
      id: 'hex-explicit-large',
      isGroup: false,
      label: 'Explicit',
      look: 'neo',
      width: 260,
      height: 110,
    };
    await hexagon(createParent(), largeNode);
    expect(largeNode.width).toBeCloseTo(260, 5);
    expect(largeNode.height).toBeCloseTo(110, 5);

    const smallNode: Node = {
      id: 'hex-explicit-small',
      isGroup: false,
      label: 'Small',
      look: 'neo',
      width: 40,
      height: 20,
    };
    await hexagon(createParent(), smallNode);
    const minH = mockBBox.height + 32;
    const minW = mockBBox.width + 2 * (minH / 3.5) + 70;
    expect(smallNode.height).toBeCloseTo(minH, 5);
    expect(smallNode.width).toBeCloseTo(minW, 5);

    const nonFiniteNode: Node = {
      id: 'hex-non-finite',
      isGroup: false,
      label: 'NaN safe',
      look: 'neo',
      width: Number.NaN,
      height: Number.POSITIVE_INFINITY,
    };
    labelHelperMock.mockClear();
    await hexagon(createParent(), nonFiniteNode);
    expect(labelHelperMock).toHaveBeenCalledTimes(1);
    expect(labelHelperMock.mock.calls[0][1].width).toBeUndefined();
    expect(labelHelperMock.mock.calls[0][1].height).toBeUndefined();
    expect(nonFiniteNode.height).toBeCloseTo(minH, 5);
    expect(nonFiniteNode.width).toBeCloseTo(minW, 5);
  });
});
