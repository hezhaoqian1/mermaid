import { describe, expect, it } from 'vitest';
import { getUsecaseSystemBoundaryGeometry, resolveMarkdownClusterLabelWidth } from './clusters.js';

const node = {
  x: 150,
  y: 100,
  width: 200,
  height: 140,
  padding: 20,
};

describe('usecaseSystemBoundary geometry', () => {
  it('keeps a rect boundary centered and expands it for its measured title', () => {
    const geometry = getUsecaseSystemBoundaryGeometry(node, { width: 230, height: 18 });

    expect(geometry).toMatchObject({
      boundaryType: 'rect',
      width: 250,
      height: 140,
      x: 25,
      y: 30,
      bodyY: 30,
      bodyHeight: 140,
      tabHeight: 0,
      tabWidth: 0,
    });
  });

  it('includes the package tab in the union while reserving a non-overlapping body', () => {
    const geometry = getUsecaseSystemBoundaryGeometry(
      { ...node, boundaryType: 'package' },
      { width: 110, height: 22 }
    );

    expect(geometry.tabHeight).toBe(32);
    expect(geometry.bodyY).toBe(geometry.y + geometry.tabHeight);
    expect(geometry.bodyHeight).toBe(geometry.height - geometry.tabHeight);
    expect(geometry.bodyY + geometry.bodyHeight).toBe(geometry.y + geometry.height);
    expect(geometry.tabWidth).toBe(130);
    expect(geometry.tabWidth).toBeLessThanOrEqual(geometry.width);
  });

  it('grows a short package enough to preserve boundary padding below the title tab', () => {
    const geometry = getUsecaseSystemBoundaryGeometry(
      { ...node, height: 30, boundaryType: 'package' },
      { width: 80, height: 20 }
    );

    expect(geometry.height).toBe(70);
    expect(geometry.bodyHeight).toBe(40);
  });
});

describe('resolveMarkdownClusterLabelWidth', () => {
  it('never paints narrower than the wrappingWidth used during layout measurement', () => {
    const width = resolveMarkdownClusterLabelWidth(
      {
        width: 120,
        padding: 8,
        labelBBox: { width: 185, height: 48 },
      },
      { flowchart: { wrappingWidth: 200 } }
    );
    expect(width).toBe(200);
  });

  it('honors a wider measured labelBBox width or node-specific wrappingWidth', () => {
    const width = resolveMarkdownClusterLabelWidth(
      {
        width: 150,
        padding: 8,
        wrappingWidth: 160,
        labelBBox: { width: 220, height: 48 },
      },
      { flowchart: { wrappingWidth: 200 } }
    );
    expect(width).toBe(220);
  });

  it('allows wide clusters to use their inner width beyond wrappingWidth', () => {
    const width = resolveMarkdownClusterLabelWidth(
      {
        width: 360,
        padding: 16,
        labelBBox: { width: 190, height: 48 },
      },
      { flowchart: { wrappingWidth: 200 } }
    );
    expect(width).toBe(344);
  });

  it('falls back safely when node width, config, or numeric fields are omitted or NaN', () => {
    expect(resolveMarkdownClusterLabelWidth({}, {})).toBe(200);
    expect(
      resolveMarkdownClusterLabelWidth(
        {
          width: Number.NaN,
          padding: Number.NaN,
          wrappingWidth: Number.NaN,
          labelBBox: { width: Number.NaN, height: 24 },
        },
        { flowchart: { wrappingWidth: Number.NaN } }
      )
    ).toBe(200);
  });
});
