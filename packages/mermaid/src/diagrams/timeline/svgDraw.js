import { arc as d3arc, select } from 'd3';
import { splitLineToWords, splitTextToChars } from '../../rendering-util/splitText.js';
let nodeCount = 0;

// Closing CJK/ASCII punctuation, unit signs, and inline hyphens that should stay attached
// to the preceding token rather than starting a new wrapped line.
const CLOSING_PUNCTUATION_RE = /^[!%),.:;?\]}°·—’”…‰℃、。〉》」』】〕〗〙〛！），：；？-]+$/;
// Opening CJK/ASCII brackets, opening quotes, and leading currency signs that should stay
// attached to the following token rather than stranding at the end of a wrapped line.
const OPENING_PUNCTUATION_RE = /^[$([{£¥‘“€〈《「『【〔〖〘〚（]+$/;
const NEUTRAL_QUOTE_RE = /^["']+$/;
const MAX_BOUND_PUNCTUATION = 2;

export function parseTimelineFontSize(fontSize) {
  if (typeof fontSize === 'number') {
    return Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 16;
  }
  if (typeof fontSize === 'string') {
    const trimmed = fontSize.trim();
    const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:\s*(px|rem|em|pt|%))?$/i.exec(trimmed);
    if (!match) {
      return 16;
    }
    const value = Number.parseFloat(match[1]);
    if (!Number.isFinite(value) || value <= 0) {
      return 16;
    }
    const unit = (match[2] ?? 'px').toLowerCase();
    switch (unit) {
      case 'rem':
      case 'em':
        return value * 16;
      case 'pt':
        return (value * 4) / 3;
      case '%':
        return value * 0.16;
      default:
        return value;
    }
  }
  return 16;
}

export function getArrowheadMarkerId(id) {
  return id ? `${id}-arrowhead` : 'arrowhead';
}

function tokenizeLineForWrap(line) {
  const rawTokens = splitLineToWords(line);
  const tokens = [];
  let pendingPrefix = '';
  let pendingPrefixCount = 0;
  let trailingPunctuationCount = 0;

  const flushPendingPrefix = () => {
    if (pendingPrefix) {
      tokens.push(pendingPrefix);
      pendingPrefix = '';
      pendingPrefixCount = 0;
    }
  };

  for (let i = 0; i < rawTokens.length; i++) {
    const raw = rawTokens[i];
    if (!raw) {
      continue;
    }
    if (/^\s+$/.test(raw)) {
      flushPendingPrefix();
      trailingPunctuationCount = 0;
      if (tokens.length > 0 && tokens[tokens.length - 1] !== ' ') {
        tokens.push(' ');
      }
      continue;
    }

    const nextRaw = rawTokens[i + 1];
    const hasAdjacentNextWord = nextRaw !== undefined && !/^\s+$/.test(nextRaw);
    const hasAdjacentPrevWord =
      !pendingPrefix && tokens.length > 0 && tokens[tokens.length - 1] !== ' ';

    // Opening brackets/quotes/currency bind forward onto the following token (up to MAX_BOUND_PUNCTUATION).
    const isOpeningQuote =
      NEUTRAL_QUOTE_RE.test(raw) && !hasAdjacentPrevWord && hasAdjacentNextWord;
    if (
      (OPENING_PUNCTUATION_RE.test(raw) || isOpeningQuote) &&
      hasAdjacentNextWord &&
      pendingPrefixCount < MAX_BOUND_PUNCTUATION
    ) {
      pendingPrefix += raw;
      pendingPrefixCount += raw.length;
      continue;
    }

    // Closing punctuation, unit signs, closing quotes, and inline hyphens bind backward onto the
    // preceding token (up to MAX_BOUND_PUNCTUATION) so lines never start with orphan punctuation/hyphens.
    const isClosingQuote = NEUTRAL_QUOTE_RE.test(raw) && hasAdjacentPrevWord;
    if (
      (CLOSING_PUNCTUATION_RE.test(raw) || isClosingQuote) &&
      hasAdjacentPrevWord &&
      trailingPunctuationCount < MAX_BOUND_PUNCTUATION
    ) {
      tokens[tokens.length - 1] += raw;
      trailingPunctuationCount += raw.length;
      continue;
    }

    tokens.push(pendingPrefix + raw);
    pendingPrefix = '';
    pendingPrefixCount = 0;
    trailingPunctuationCount = 0;
  }

  flushPendingPrefix();
  if (tokens.length > 0 && tokens[tokens.length - 1] === ' ') {
    tokens.pop();
  }
  return tokens;
}

export const drawRect = function (elem, rectData) {
  const rectElem = elem.append('rect');
  rectElem.attr('x', rectData.x);
  rectElem.attr('y', rectData.y);
  rectElem.attr('fill', rectData.fill);
  rectElem.attr('stroke', rectData.stroke);
  rectElem.attr('width', rectData.width);
  rectElem.attr('height', rectData.height);
  rectElem.attr('rx', rectData.rx);
  rectElem.attr('ry', rectData.ry);

  if (rectData.class !== undefined) {
    rectElem.attr('class', rectData.class);
  }

  return rectElem;
};

export const drawFace = function (element, faceData) {
  const radius = 15;
  const circleElement = element
    .append('circle')
    .attr('cx', faceData.cx)
    .attr('cy', faceData.cy)
    .attr('class', 'face')
    .attr('r', radius)
    .attr('stroke-width', 2)
    .attr('overflow', 'visible');

  const face = element.append('g');

  //left eye
  face
    .append('circle')
    .attr('cx', faceData.cx - radius / 3)
    .attr('cy', faceData.cy - radius / 3)
    .attr('r', 1.5)
    .attr('stroke-width', 2)
    .attr('fill', '#666')
    .attr('stroke', '#666');

  //right eye
  face
    .append('circle')
    .attr('cx', faceData.cx + radius / 3)
    .attr('cy', faceData.cy - radius / 3)
    .attr('r', 1.5)
    .attr('stroke-width', 2)
    .attr('fill', '#666')
    .attr('stroke', '#666');

  /** @param {any} face */
  function smile(face) {
    const arc = d3arc()
      .startAngle(Math.PI / 2)
      .endAngle(3 * (Math.PI / 2))
      .innerRadius(radius / 2)
      .outerRadius(radius / 2.2);
    //mouth
    face
      .append('path')
      .attr('class', 'mouth')
      .attr('d', arc)
      .attr('transform', 'translate(' + faceData.cx + ',' + (faceData.cy + 2) + ')');
  }

  /** @param {any} face */
  function sad(face) {
    const arc = d3arc()
      .startAngle((3 * Math.PI) / 2)
      .endAngle(5 * (Math.PI / 2))
      .innerRadius(radius / 2)
      .outerRadius(radius / 2.2);
    //mouth
    face
      .append('path')
      .attr('class', 'mouth')
      .attr('d', arc)
      .attr('transform', 'translate(' + faceData.cx + ',' + (faceData.cy + 7) + ')');
  }

  /** @param {any} face */
  function ambivalent(face) {
    face
      .append('line')
      .attr('class', 'mouth')
      .attr('stroke', 2)
      .attr('x1', faceData.cx - 5)
      .attr('y1', faceData.cy + 7)
      .attr('x2', faceData.cx + 5)
      .attr('y2', faceData.cy + 7)
      .attr('class', 'mouth')
      .attr('stroke-width', '1px')
      .attr('stroke', '#666');
  }

  if (faceData.score > 3) {
    smile(face);
  } else if (faceData.score < 3) {
    sad(face);
  } else {
    ambivalent(face);
  }

  return circleElement;
};

export const drawCircle = function (element, circleData) {
  const circleElement = element.append('circle');
  circleElement.attr('cx', circleData.cx);
  circleElement.attr('cy', circleData.cy);
  circleElement.attr('class', 'actor-' + circleData.pos);
  circleElement.attr('fill', circleData.fill);
  circleElement.attr('stroke', circleData.stroke);
  circleElement.attr('r', circleData.r);

  if (circleElement.class !== undefined) {
    circleElement.attr('class', circleElement.class);
  }

  if (circleData.title !== undefined) {
    circleElement.append('title').text(circleData.title);
  }

  return circleElement;
};

export const drawText = function (elem, textData) {
  // Remove and ignore br:s
  const nText = textData.text.replace(/<br\s*\/?>/gi, ' ');

  const textElem = elem.append('text');
  textElem.attr('x', textData.x);
  textElem.attr('y', textData.y);
  textElem.attr('class', 'legend');

  textElem.style('text-anchor', textData.anchor);

  if (textData.class !== undefined) {
    textElem.attr('class', textData.class);
  }

  const span = textElem.append('tspan');
  span.attr('x', textData.x + textData.textMargin * 2);
  span.text(nText);

  return textElem;
};

export const drawLabel = function (elem, txtObject) {
  /**
   * @param {any} x
   * @param {any} y
   * @param {any} width
   * @param {any} height
   * @param {any} cut
   */
  function genPoints(x, y, width, height, cut) {
    return (
      x +
      ',' +
      y +
      ' ' +
      (x + width) +
      ',' +
      y +
      ' ' +
      (x + width) +
      ',' +
      (y + height - cut) +
      ' ' +
      (x + width - cut * 1.2) +
      ',' +
      (y + height) +
      ' ' +
      x +
      ',' +
      (y + height)
    );
  }
  const polygon = elem.append('polygon');
  polygon.attr('points', genPoints(txtObject.x, txtObject.y, 50, 20, 7));
  polygon.attr('class', 'labelBox');

  txtObject.y = txtObject.y + txtObject.labelMargin;
  txtObject.x = txtObject.x + 0.5 * txtObject.labelMargin;
  drawText(elem, txtObject);
};

export const drawSection = function (elem, section, conf) {
  const g = elem.append('g');

  const rect = getNoteRect();
  rect.x = section.x;
  rect.y = section.y;
  rect.fill = section.fill;
  rect.width = conf.width;
  rect.height = conf.height;
  rect.class = 'journey-section section-type-' + section.num;
  rect.rx = 3;
  rect.ry = 3;
  drawRect(g, rect);

  _drawTextCandidateFunc(conf)(
    section.text,
    g,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    { class: 'journey-section section-type-' + section.num },
    conf,
    section.colour
  );
};

let taskCount = -1;
/**
 * Draws an actor in the diagram with the attached line
 *
 * @param {any} elem The HTML element
 * @param {any} task The task to render
 * @param {any} conf The global configuration
 */
export const drawTask = function (elem, task, conf, diagramId) {
  const center = task.x + conf.width / 2;
  const g = elem.append('g');
  taskCount++;
  const maxHeight = 300 + 5 * 30;
  g.append('line')
    .attr('id', diagramId + '-task' + taskCount)
    .attr('x1', center)
    .attr('y1', task.y)
    .attr('x2', center)
    .attr('y2', maxHeight)
    .attr('class', 'task-line')
    .attr('stroke-width', '1px')
    .attr('stroke-dasharray', '4 2')
    .attr('stroke', '#666');

  drawFace(g, {
    cx: center,
    cy: 300 + (5 - task.score) * 30,
    score: task.score,
  });

  const rect = getNoteRect();
  rect.x = task.x;
  rect.y = task.y;
  rect.fill = task.fill;
  rect.width = conf.width;
  rect.height = conf.height;
  rect.class = 'task task-type-' + task.num;
  rect.rx = 3;
  rect.ry = 3;
  drawRect(g, rect);

  _drawTextCandidateFunc(conf)(
    task.task,
    g,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    { class: 'task' },
    conf,
    task.colour
  );
};

/**
 * Draws a background rectangle
 *
 * @param {any} elem The html element
 * @param {any} bounds The bounds of the drawing
 */
export const drawBackgroundRect = function (elem, bounds) {
  const rectElem = drawRect(elem, {
    x: bounds.startx,
    y: bounds.starty,
    width: bounds.stopx - bounds.startx,
    height: bounds.stopy - bounds.starty,
    fill: bounds.fill,
    class: 'rect',
  });
  rectElem.lower();
};

export const getTextObj = function () {
  return {
    x: 0,
    y: 0,
    fill: undefined,
    'text-anchor': 'start',
    width: 100,
    height: 100,
    textMargin: 0,
    rx: 0,
    ry: 0,
  };
};

export const getNoteRect = function () {
  return {
    x: 0,
    y: 0,
    width: 100,
    anchor: 'start',
    height: 100,
    rx: 0,
    ry: 0,
  };
};

const _drawTextCandidateFunc = (function () {
  /**
   * @param {any} content
   * @param {any} g
   * @param {any} x
   * @param {any} y
   * @param {any} width
   * @param {any} height
   * @param {any} textAttrs
   * @param {any} colour
   */
  function byText(content, g, x, y, width, height, textAttrs, colour) {
    const text = g
      .append('text')
      .attr('x', x + width / 2)
      .attr('y', y + height / 2 + 5)
      .style('font-color', colour)
      .style('text-anchor', 'middle')
      .text(content);
    _setTextAttrs(text, textAttrs);
  }

  /**
   * @param {any} content
   * @param {any} g
   * @param {any} x
   * @param {any} y
   * @param {any} width
   * @param {any} height
   * @param {any} textAttrs
   * @param {any} conf
   * @param {any} colour
   */
  function byTspan(content, g, x, y, width, height, textAttrs, conf, colour) {
    const { taskFontSize, taskFontFamily } = conf;

    const lines = content.split(/<br\s*\/?>/gi);
    for (let i = 0; i < lines.length; i++) {
      const dy = i * taskFontSize - (taskFontSize * (lines.length - 1)) / 2;
      const text = g
        .append('text')
        .attr('x', x + width / 2)
        .attr('y', y)
        .attr('fill', colour)
        .style('text-anchor', 'middle')
        .style('font-size', taskFontSize)
        .style('font-family', taskFontFamily);
      text
        .append('tspan')
        .attr('x', x + width / 2)
        .attr('dy', dy)
        .text(lines[i]);

      text
        .attr('y', y + height / 2.0)
        .attr('dominant-baseline', 'central')
        .attr('alignment-baseline', 'central');

      _setTextAttrs(text, textAttrs);
    }
  }

  /**
   * @param {any} content
   * @param {any} g
   * @param {any} x
   * @param {any} y
   * @param {any} width
   * @param {any} height
   * @param {any} textAttrs
   * @param {any} conf
   */
  function byFo(content, g, x, y, width, height, textAttrs, conf) {
    const body = g.append('switch');
    const f = body
      .append('foreignObject')
      .attr('x', x)
      .attr('y', y)
      .attr('width', width)
      .attr('height', height)
      .attr('position', 'fixed');

    const text = f
      .append('xhtml:div')
      .style('display', 'table')
      .style('height', '100%')
      .style('width', '100%');

    text
      .append('div')
      .attr('class', 'label')
      .style('display', 'table-cell')
      .style('text-align', 'center')
      .style('vertical-align', 'middle')
      .text(content);

    byTspan(content, body, x, y, width, height, textAttrs, conf);
    _setTextAttrs(text, textAttrs);
  }

  /**
   * @param {any} toText
   * @param {any} fromTextAttrsDict
   */
  function _setTextAttrs(toText, fromTextAttrsDict) {
    for (const key in fromTextAttrsDict) {
      if (key in fromTextAttrsDict) {
        // noinspection JSUnfilteredForInLoop
        toText.attr(key, fromTextAttrsDict[key]);
      }
    }
  }

  return function (conf) {
    return conf.textPlacement === 'fo' ? byFo : conf.textPlacement === 'old' ? byText : byTspan;
  };
})();

const initGraphics = function (graphics, id) {
  nodeCount = 0;
  taskCount = -1;
  graphics
    .append('defs')
    .append('marker')
    .attr('id', getArrowheadMarkerId(id))
    .attr('refX', 5)
    .attr('refY', 2)
    .attr('markerWidth', 6)
    .attr('markerHeight', 4)
    .attr('orient', 'auto')
    .append('path')
    .attr('d', 'M 0,0 V 4 L6,2 Z'); // this is actual shape for arrowhead
};

function appendWrappedTspan(textSel, y, dy, content, includeY) {
  const tspan = textSel.append('tspan').attr('x', 0);
  if (includeY && y !== null && y !== undefined) {
    tspan.attr('y', y);
  }
  return tspan.attr('dy', dy).text(content);
}

/**
 * Wrap SVG text inside `width` with CJK / mixed-script word segmentation,
 * grapheme-level breaking for oversized tokens/URLs, and `<br>` / `<br/>` / `\n` support.
 *
 * @param {any} text D3 selection of `<text>` elements
 * @param {number} width Maximum line width in SVG px
 */
function wrap(text, width) {
  const maxWidth = Number.isFinite(width) && width > 0 ? width : Number.POSITIVE_INFINITY;
  text.each(function () {
    const textSel = select(this);
    const rawText = textSel.text() ?? '';
    const lineHeight = 1.1; // ems
    const y = textSel.attr('y');
    const parsedDy = Number.parseFloat(textSel.attr('dy'));
    const firstDy = Number.isFinite(parsedDy) ? parsedDy : 1;

    textSel.text(null);

    const paragraphs = rawText.split(/<br\s*\/?>|\r?\n/i);
    let isFirstLine = true;
    // Empty <tspan> elements have no glyphs, so SVG renderers ignore their `dy`.
    // Fold blank paragraphs into the next non-empty line's `dy` instead.
    let pendingBlankLines = 0;

    const createLineTspan = (initialText = '') => {
      const wasFirst = isFirstLine;
      const dyVal = wasFirst
        ? firstDy + pendingBlankLines * lineHeight
        : (1 + pendingBlankLines) * lineHeight;
      pendingBlankLines = 0;
      isFirstLine = false;
      return appendWrappedTspan(textSel, y, `${Number(dyVal.toFixed(4))}em`, initialText, wasFirst);
    };

    const measureTspan = (tspan) => {
      const node = tspan.node();
      if (!node || typeof node.getComputedTextLength !== 'function') {
        return 0;
      }
      const len = node.getComputedTextLength();
      return Number.isFinite(len) ? len : 0;
    };

    // Exponential + binary search over graphemes so very long unbroken strings stay O(N log k).
    const appendOversizedToken = (token, existingTspan) => {
      const graphemes = splitTextToChars(token);
      let offset = 0;
      let tspan = existingTspan;
      while (offset < graphemes.length) {
        tspan ??= createLineTspan('');
        const remaining = graphemes.length - offset;
        if (remaining <= 1) {
          const lastChar = graphemes[offset];
          tspan.text(lastChar);
          return { tspan, currentText: lastChar };
        }
        let low = 1;
        let high = 2;
        while (high < remaining) {
          const probe = graphemes.slice(offset, offset + high).join('');
          tspan.text(probe);
          if (measureTspan(tspan) <= maxWidth) {
            low = high;
            high *= 2;
          } else {
            break;
          }
        }
        const upper = Math.min(high, remaining);
        if (upper === remaining) {
          const restStr = graphemes.slice(offset).join('');
          tspan.text(restStr);
          if (measureTspan(tspan) <= maxWidth) {
            return { tspan, currentText: restStr };
          }
        }
        let left = low + 1;
        let right = upper - 1;
        let best = low;
        while (left <= right) {
          const mid = (left + right) >>> 1;
          const candidate = graphemes.slice(offset, offset + mid).join('');
          tspan.text(candidate);
          if (measureTspan(tspan) <= maxWidth) {
            best = mid;
            left = mid + 1;
          } else {
            right = mid - 1;
          }
        }
        const chunk = graphemes.slice(offset, offset + best).join('');
        tspan.text(chunk);
        offset += best;
        if (offset < graphemes.length) {
          tspan = null;
        } else {
          return { tspan, currentText: chunk };
        }
      }
      return { tspan: tspan ?? createLineTspan(''), currentText: '' };
    };

    for (const [pIdx, rawParagraph] of paragraphs.entries()) {
      const trimmedParagraph = rawParagraph.trim();
      if (!trimmedParagraph) {
        // Ignore a trailing empty segment produced by a trailing `<br/>` (e.g. `"foo<br/>"`),
        // while preserving blank-line vertical spacing for leading/middle `<br/><br/>`.
        if (paragraphs.length === 1) {
          createLineTspan('');
        } else if (pIdx < paragraphs.length - 1) {
          pendingBlankLines++;
        }
        continue;
      }

      const tokens = tokenizeLineForWrap(trimmedParagraph);
      let tspan = createLineTspan('');
      let currentText = '';

      for (const token of tokens) {
        if (token === ' ') {
          if (currentText && !currentText.endsWith(' ')) {
            currentText += ' ';
          }
          continue;
        }

        const candidate = currentText + token;
        tspan.text(candidate);
        if (measureTspan(tspan) <= maxWidth) {
          currentText = candidate;
          continue;
        }

        const committedLine = currentText.trimEnd();
        if (committedLine.length > 0) {
          tspan.text(committedLine);
          tspan = createLineTspan(token);
          if (measureTspan(tspan) <= maxWidth) {
            currentText = token;
          } else {
            const res = appendOversizedToken(token, tspan);
            tspan = res.tspan;
            currentText = res.currentText;
          }
        } else {
          const res = appendOversizedToken(token, tspan);
          tspan = res.tspan;
          currentText = res.currentText;
        }
      }

      tspan.text(currentText.trimEnd());
    }

    // Ensure at least one <tspan> exists if input was purely `<br/>` breaks
    if (isFirstLine) {
      createLineTspan('');
    }
  });
}

export const drawNode = function (elem, node, fullSection, conf, diagramId, isEvent = false) {
  const { theme, look } = conf;
  const isReduxTheme = theme?.includes('redux');
  const maxSections = conf?.themeVariables?.THEME_COLOR_LIMIT ?? 12;
  const section = (fullSection % maxSections) - 1;
  const nodeElem = elem.append('g');
  node.section = section;
  nodeElem.attr(
    'class',
    (node.class ? node.class + ' ' : '') + 'timeline-node ' + ('section-' + section)
  );
  const bkgElem = nodeElem.append('g');

  // Create the wrapped text element
  const textElem = nodeElem.append('g');

  const txt = textElem
    .append('text')
    .text(String(node.descr ?? ''))
    .attr('dy', '1em')
    .attr('alignment-baseline', 'middle')
    .attr('dominant-baseline', 'middle')
    .attr('text-anchor', 'middle')
    .call(wrap, node.width);
  const txtNode = txt.node();
  const bbox =
    txtNode && typeof txtNode.getBBox === 'function'
      ? txtNode.getBBox()
      : { x: 0, y: 0, width: 0, height: 0 };
  const bboxHeight = Number.isFinite(bbox.height) && bbox.height > 0 ? bbox.height : 0;
  const bboxY = Number.isFinite(bbox.y) ? bbox.y : 0;
  const fontSize = parseTimelineFontSize(conf.fontSize);
  const pad = Number.isFinite(node.padding) && node.padding >= 0 ? node.padding : 0;
  const minHeight = Number.isFinite(node.maxHeight) && node.maxHeight > 0 ? node.maxHeight : 0;
  const innerWidth = Number.isFinite(node.width) && node.width > 0 ? node.width : 0;
  node.height = Math.max(bboxHeight + fontSize * 1.1 * 0.5 + pad, minHeight);
  node.width = innerWidth + 2 * pad;

  const textOffsetY =
    bboxHeight > 0
      ? (node.height - bboxHeight) / 2 - bboxY
      : isReduxTheme
        ? isEvent
          ? pad / 2 + 3
          : pad
        : pad / 2;
  textElem.attr('transform', `translate(${node.width / 2}, ${textOffsetY})`);

  // Create the background element
  defaultBkg(bkgElem, node, section, diagramId, conf);

  if (look === 'neo') {
    nodeElem.attr('data-look', `neo`);
    if (isReduxTheme) {
      const isDark = theme.includes('dark');
      const rootSvgNode = elem.node()?.ownerSVGElement ?? elem.node();
      const rootSvg = select(rootSvgNode);
      const svgId = rootSvg.attr('id') ?? '';
      const dropShadowId = svgId ? `${svgId}-drop-shadow` : 'drop-shadow';

      // Only add the filter once per SVG to avoid duplicate definitions
      if (rootSvg.select(`#${dropShadowId}`).empty()) {
        const existingDefs = rootSvg.select('defs');
        const defsEl = existingDefs.empty() ? rootSvg.append('defs') : existingDefs;
        defsEl
          .append('filter')
          .attr('id', dropShadowId)
          .attr('height', '130%')
          .attr('width', '130%')
          .append('feDropShadow')
          .attr('dx', '4')
          .attr('dy', '4')
          .attr('stdDeviation', 0)
          .attr('flood-opacity', isDark ? '0.2' : '0.06')
          .attr('flood-color', isDark ? '#FFFFFF' : '#000000');
      }
    }
  }

  return node;
};

export const getVirtualNodeHeight = function (elem, node, conf) {
  const maxSections = conf?.themeVariables?.THEME_COLOR_LIMIT ?? 12;
  const sectionClass =
    typeof node.section === 'number' && Number.isFinite(node.section)
      ? ` section-${(node.section % maxSections) - 1}`
      : '';
  const textElem = elem
    .append('g')
    .attr('class', `${node.class ? `${node.class} ` : ''}timeline-node${sectionClass}`);
  try {
    const txt = textElem
      .append('text')
      .text(String(node.descr ?? ''))
      .attr('dy', '1em')
      .attr('alignment-baseline', 'middle')
      .attr('dominant-baseline', 'middle')
      .attr('text-anchor', 'middle')
      .call(wrap, node.width);
    const txtNode = txt.node();
    const bbox =
      txtNode && typeof txtNode.getBBox === 'function'
        ? txtNode.getBBox()
        : { x: 0, y: 0, width: 0, height: 0 };
    const bboxHeight = Number.isFinite(bbox.height) && bbox.height > 0 ? bbox.height : 0;
    const fontSize = parseTimelineFontSize(conf?.fontSize);
    const pad = Number.isFinite(node.padding) && node.padding >= 0 ? node.padding : 0;
    return bboxHeight + fontSize * 1.1 * 0.5 + pad;
  } finally {
    textElem.remove();
  }
};

const defaultBkg = function (elem, node, section, diagramId, config) {
  const { theme } = config;
  const safeW = Number.isFinite(node.width) && node.width > 0 ? node.width : 0;
  const safeH = Number.isFinite(node.height) && node.height > 0 ? node.height : 0;
  const rd = Math.min(5, safeW / 2, safeH / 2);
  const r = theme?.includes('redux') ? 0 : rd;
  // When r=0 (redux themes), use straight line segments for sharp corners instead of
  // degenerate quadratic bezier curves (q0,-0,0,-0) which are functionally a no-op.
  const d =
    r > 0
      ? `M0 ${safeH - rd} v${-safeH + 2 * rd} q0,-${r},${r},-${r} h${safeW - 2 * rd} q${r},0,${r},${r} v${safeH - rd} H0 Z`
      : `M0 ${safeH - rd} v${-(safeH - rd)} h${safeW} v${safeH} H0 Z`;
  elem
    .append('path')
    .attr('id', diagramId + '-node-' + nodeCount++)
    .attr('class', 'node-bkg node-' + node.type)
    .attr('d', d);
  if (!theme?.includes('redux')) {
    elem
      .append('line')
      .attr('class', 'node-line-' + section)
      .attr('x1', 0)
      .attr('y1', safeH)
      .attr('x2', safeW)
      .attr('y2', safeH);
  }
};

export default {
  drawRect,
  drawCircle,
  drawSection,
  drawText,
  drawLabel,
  drawTask,
  drawBackgroundRect,
  getTextObj,
  getNoteRect,
  initGraphics,
  drawNode,
  getVirtualNodeHeight,
  parseTimelineFontSize,
  getArrowheadMarkerId,
};
