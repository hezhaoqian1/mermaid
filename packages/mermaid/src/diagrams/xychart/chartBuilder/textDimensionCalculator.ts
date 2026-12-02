import type { SVGGroup } from '../../../diagram-api/types.js';
import { computeDimensionOfText } from '../../../rendering-util/createText.js';
import type { Dimension } from './interfaces.js';

export interface TextDimensionCalculator {
  getMaxDimension(texts: string[], fontSize: number): Dimension;
  getDimensions?(texts: string[], fontSize: number): Dimension[];
}

export class TextDimensionCalculatorWithFont implements TextDimensionCalculator {
  constructor(private parentGroup: SVGGroup) {}

  getDimensions(texts: string[], fontSize: number): Dimension[] {
    if (texts.length === 0) {
      return [];
    }
    if (!this.parentGroup) {
      return texts.map((t) => ({ width: t.length * fontSize, height: fontSize }));
    }

    const elem = this.parentGroup
      .append('g')
      .attr('visibility', 'hidden')
      .attr('font-size', fontSize);

    try {
      // computeDimensionOfText measures in screen pixels. When the SVG is scaled to fit its
      // container (useMaxWidth), convert back to SVG user units so layout matches drawing.
      const ctm = elem.node()?.getScreenCTM?.();
      const toScale = (s: number | undefined) => (s && s > 0 ? s : 1);
      const scaleX = toScale(ctm?.a);
      const scaleY = toScale(ctm?.d);

      // Batch all DOM writes before reading getBBox() so N labels trigger at most 1 reflow.
      if (typeof elem.append === 'function') {
        const textNodes = texts.map((t) => elem.append('text').text(t).node());
        const dims: Dimension[] = [];
        let allMeasured = true;
        for (const [i, node] of textNodes.entries()) {
          if (node && typeof node.getBBox === 'function') {
            try {
              const bbox = node.getBBox();
              if (
                bbox &&
                Number.isFinite(bbox.width) &&
                Number.isFinite(bbox.height) &&
                (bbox.width > 0 || texts[i].length === 0)
              ) {
                dims.push({ width: bbox.width, height: bbox.height || fontSize });
                continue;
              }
            } catch {
              // Fall back below
            }
          }
          allMeasured = false;
          break;
        }
        if (allMeasured && dims.length === texts.length) {
          return dims;
        }
      }

      return texts.map((t) => {
        const bbox = computeDimensionOfText(elem, 1, t);
        const width = bbox ? bbox.width / scaleX : t.length * fontSize;
        const height = bbox ? bbox.height / scaleY : fontSize;
        return { width, height };
      });
    } finally {
      elem.remove();
    }
  }

  getMaxDimension(texts: string[], fontSize: number): Dimension {
    if (!this.parentGroup) {
      return {
        width: texts.reduce((acc, cur) => Math.max(cur.length, acc), 0) * fontSize,
        height: fontSize,
      };
    }

    const dims = this.getDimensions(texts, fontSize);
    const dimension: Dimension = { width: 0, height: 0 };
    for (const d of dims) {
      if (d.width > dimension.width) {
        dimension.width = d.width;
      }
      if (d.height > dimension.height) {
        dimension.height = d.height;
      }
    }
    return dimension;
  }
}
