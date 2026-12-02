// @ts-nocheck TODO: fix file
import { select } from 'd3';
import svgDraw from './svgDraw.js';
import { getConfig } from '../../diagram-api/diagramAPI.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import {
  computeCardLayout,
  computeJourneyLeftMargin,
  wrapJourneyLabelLines,
} from './journeyLayout.js';

export const setConf = function (cnf) {
  const keys = Object.keys(cnf);

  keys.forEach(function (key) {
    conf[key] = cnf[key];
  });
};

const actors = Object.create(null);
let maxWidth = 0;

function safeGetSvgTextWidth(node) {
  if (!node) {
    return 0;
  }
  try {
    if (typeof node.getBBox === 'function') {
      const bbox = node.getBBox();
      if (bbox && Number.isFinite(bbox.width) && bbox.width > 0) {
        return bbox.width;
      }
    }
  } catch {
    // Fallback to getBoundingClientRect below
  }
  try {
    if (typeof node.getBoundingClientRect === 'function') {
      const rect = node.getBoundingClientRect();
      if (rect && Number.isFinite(rect.width) && rect.width > 0) {
        return rect.width;
      }
    }
  } catch {
    return 0;
  }
  return 0;
}

function measureCardTextHeight(handle, conf) {
  if (!handle?.g) {
    return 0;
  }
  const foSel = handle.g.select('foreignObject');
  if (!foSel.empty()) {
    const foNode = foSel.node();
    const labelDiv = foNode?.querySelector?.('.label');
    if (!labelDiv) {
      return 0;
    }
    let scale = 1;
    try {
      const rectNode = handle.rectSel?.node?.();
      const rectBox = rectNode?.getBoundingClientRect?.();
      if (rectBox && Number.isFinite(rectBox.width) && rectBox.width > 0 && handle.rect.width > 0) {
        scale = rectBox.width / handle.rect.width;
      }
    } catch {
      scale = 1;
    }
    try {
      const doc = labelDiv.ownerDocument;
      if (doc && typeof doc.createRange === 'function') {
        const range = doc.createRange();
        range.selectNodeContents(labelDiv);
        const r = range.getBoundingClientRect();
        if (r && Number.isFinite(r.height) && r.height > 0) {
          return r.height / scale;
        }
      }
    } catch {
      // Fallback to element rect / scrollHeight below
    }
    try {
      const box = labelDiv.getBoundingClientRect?.();
      if (box && Number.isFinite(box.height) && box.height > 0) {
        return box.height / scale;
      }
    } catch {
      // Fallback to scrollHeight below
    }
    const sh = labelDiv.scrollHeight;
    return Number.isFinite(sh) && sh > 0 ? sh : 0;
  }

  if (conf.textPlacement === 'tspan') {
    const textNodes = handle.g.selectAll('text').nodes();
    if (!textNodes || textNodes.length === 0) {
      return 0;
    }
    const fontSize =
      Number.isFinite(Number(conf.taskFontSize)) && Number(conf.taskFontSize) > 0
        ? Number(conf.taskFontSize)
        : 14;
    const maxInnerW = Math.max(24, handle.rect.width - 12);
    const wrapped = [];
    let didWrap = false;
    for (const node of textNodes) {
      const lineTxt = node.textContent ?? '';
      const lineW = safeGetSvgTextWidth(node);
      if (lineW > maxInnerW) {
        const parts = wrapJourneyLabelLines(lineTxt, lineW, maxInnerW);
        if (parts.length > 1) {
          didWrap = true;
        }
        wrapped.push(...parts);
      } else {
        wrapped.push(lineTxt);
      }
    }
    if (didWrap) {
      handle.wrappedLines = wrapped;
    }
    if (didWrap || wrapped.length > 1) {
      return wrapped.length * Math.round(fontSize * 1.25);
    }
  }

  return 0;
}

/** @param diagram - The diagram to draw to. */
function drawActorLegend(diagram) {
  const conf = getConfig().journey;
  const maxLabelWidth = conf.maxLabelWidth;
  maxWidth = 0;
  let yPos = 60;
  const actorList = Object.keys(actors);

  // Phase 1 & 2: measure every actor name in ONE batched reflow instead of per-character thrashing.
  const fullWidths = new Map();
  if (actorList.length > 0) {
    const measureGroup = diagram
      .append('g')
      .attr('class', 'journey-actor-measure')
      .attr('visibility', 'hidden');
    try {
      const measureNodes = actorList.map((person) =>
        measureGroup.append('text').attr('class', 'legend').text(person).node()
      );
      for (const [i, person] of actorList.entries()) {
        fullWidths.set(person, safeGetSvgTextWidth(measureNodes[i]));
      }
    } finally {
      measureGroup.remove();
    }
  }

  // Phase 3: draw all legend circles and wrapped text lines (pure DOM write pass).
  const renderedTextNodes = [];
  const textMargin = conf.boxTextMargin ?? 5;
  actorList.forEach((person) => {
    const colour = actors[person].color;
    const circleData = {
      cx: 20,
      cy: yPos,
      r: 7,
      fill: colour,
      stroke: '#000',
      pos: actors[person].position,
    };
    svgDraw.drawCircle(diagram, circleData);

    const fullTextWidth = fullWidths.get(person) ?? 0;
    const lines = wrapJourneyLabelLines(person, fullTextWidth, maxLabelWidth);

    lines.forEach((line, index) => {
      const labelData = {
        x: 40,
        y: yPos + 7 + index * 20,
        fill: '#666',
        text: line,
        textMargin,
      };
      const textElement = svgDraw.drawText(diagram, labelData);
      renderedTextNodes.push(textElement.node());
    });

    yPos += lines.length > 1 ? lines.length * 20 + 6 : 20;
  });

  // Phase 4: single batched read of rendered legend line widths.
  for (const textNode of renderedTextNodes) {
    const lineWidth = safeGetSvgTextWidth(textNode);
    if (lineWidth > maxWidth) {
      maxWidth = lineWidth;
    }
  }

  const labelStartX = 40 + textMargin * 2;
  return {
    leftMargin: computeJourneyLeftMargin(conf.leftMargin, maxWidth, labelStartX, 16),
    legendBottomY: actorList.length > 0 ? yPos : 0,
  };
}

// TODO: Cleanup?
const conf = getConfig().journey;
let leftMargin = 0;
export const draw = function (text, id, version, diagObj) {
  const configObject = getConfig();
  const journeyConf = configObject.journey;
  const titleColor = journeyConf.titleColor;
  const titleFontSize = journeyConf.titleFontSize;
  const titleFontFamily = journeyConf.titleFontFamily;

  const securityLevel = configObject.securityLevel;
  // Handle root and Document for when rendering in sandbox mode
  let sandboxElement;
  if (securityLevel === 'sandbox') {
    sandboxElement = select('#i' + id);
  }
  const root =
    securityLevel === 'sandbox'
      ? select(sandboxElement.nodes()[0].contentDocument.body)
      : select('body');
  // const doc = securityLevel === 'sandbox' ? sandboxElement.nodes()[0].contentDocument : document;

  bounds.init();
  const diagram = root.select('#' + id);

  svgDraw.initGraphics(diagram, id);

  const tasks = diagObj.db.getTasks();
  const title = diagObj.db.getDiagramTitle();

  const actorNames = diagObj.db.getActors();
  for (const member of Object.keys(actors)) {
    delete actors[member];
  }
  let actorPos = 0;
  actorNames.forEach((actorName) => {
    actors[actorName] = {
      color: journeyConf.actorColours[actorPos % journeyConf.actorColours.length],
      position: actorPos,
    };
    actorPos++;
  });

  const legendLayout = drawActorLegend(diagram);
  leftMargin = legendLayout.leftMargin;
  bounds.insert(
    0,
    0,
    leftMargin,
    Math.max(Object.keys(actors).length * 50, legendLayout.legendBottomY)
  );
  const drawn = drawTasks(diagram, tasks, 0, id);

  let titleSel = null;
  if (title) {
    titleSel = diagram
      .append('text')
      .text(title)
      .attr('x', leftMargin)
      .attr('font-size', titleFontSize)
      .attr('font-weight', 'bold')
      .attr('y', 25)
      .attr('fill', titleColor)
      .attr('font-family', titleFontFamily);
  }

  // Batched Read Pass 1: measure title width and all section/task card text heights in one reflow.
  const titleWidth = titleSel ? safeGetSvgTextWidth(titleSel.node()) : 0;
  const sectionHandles = drawn?.sectionHandles ?? [];
  const taskHandles = drawn?.taskHandles ?? [];

  const sectionLayouts = sectionHandles.map((h) =>
    computeCardLayout({
      defaultHeight: journeyConf.height,
      measuredTextHeight: measureCardTextHeight(h, journeyConf),
      hasActors: false,
    })
  );
  const taskLayouts = taskHandles.map((h) =>
    computeCardLayout({
      defaultHeight: journeyConf.height,
      measuredTextHeight: measureCardTextHeight(h, journeyConf),
      hasActors: h.hasActors,
    })
  );

  // Batched Pass 2 (only when >= 1 foreignObject card needs side insets): re-measure at final
  // inner width so a card pushed from 2 lines to 3 lines by the 6px horizontal margin never clips.
  const adjustedFoSections = [];
  for (const [i, sectionHandle] of sectionHandles.entries()) {
    const fo = sectionHandle.g.select('foreignObject');
    if (sectionLayouts[i].adjusted && !fo.empty()) {
      fo.attr('width', Math.max(1, sectionHandle.rect.width - 2 * sectionLayouts[i].textSideInset));
      adjustedFoSections.push(i);
    }
  }
  const adjustedFoTasks = [];
  for (const [i, taskHandle] of taskHandles.entries()) {
    const fo = taskHandle.g.select('foreignObject');
    if (taskLayouts[i].adjusted && !fo.empty()) {
      fo.attr('width', Math.max(1, taskHandle.rect.width - 2 * taskLayouts[i].textSideInset));
      adjustedFoTasks.push(i);
    }
  }
  if (adjustedFoSections.length > 0 || adjustedFoTasks.length > 0) {
    for (const i of adjustedFoSections) {
      sectionLayouts[i] = computeCardLayout({
        defaultHeight: journeyConf.height,
        measuredTextHeight: measureCardTextHeight(sectionHandles[i], journeyConf),
        hasActors: false,
      });
    }
    for (const i of adjustedFoTasks) {
      taskLayouts[i] = computeCardLayout({
        defaultHeight: journeyConf.height,
        measuredTextHeight: measureCardTextHeight(taskHandles[i], journeyConf),
        hasActors: taskHandles[i].hasActors,
      });
    }
  }

  let maxSectionH = journeyConf.height;
  for (const layout of sectionLayouts) {
    if (layout.cardHeight > maxSectionH) {
      maxSectionH = layout.cardHeight;
    }
  }
  let maxTaskH = journeyConf.height;
  for (const layout of taskLayouts) {
    if (layout.cardHeight > maxTaskH) {
      maxTaskH = layout.cardHeight;
    }
  }

  const sectionExtraH = maxSectionH - journeyConf.height;
  const taskExtraH = maxTaskH - journeyConf.height;
  const hasAnyCardAdjustment =
    sectionExtraH > 0 ||
    taskExtraH > 0 ||
    sectionLayouts.some((l) => l.adjusted) ||
    taskLayouts.some((l) => l.adjusted) ||
    sectionHandles.some((h) => Boolean(h.wrappedLines)) ||
    taskHandles.some((h) => Boolean(h.wrappedLines));

  const extraSectionTaskGap =
    sectionExtraH > 0 || taskExtraH > 0 ? Math.max(0, 14 - journeyConf.diagramMarginY) : 0;
  const taskShiftY = sectionExtraH + extraSectionTaskGap;
  const deltaBottomY = taskShiftY + taskExtraH;

  // Final Batched Write Pass: only mutate cards when expansion or actor-circle insets are needed.
  if (hasAnyCardAdjustment) {
    for (const [i, h] of sectionHandles.entries()) {
      const l = sectionLayouts[i];
      if (maxSectionH !== journeyConf.height) {
        h.rectSel.attr('height', maxSectionH);
      }
      if (l.adjusted || maxSectionH !== journeyConf.height || h.wrappedLines) {
        const innerX = h.rect.x + l.textSideInset;
        const innerY = h.rect.y + l.textTopInset;
        const innerW = Math.max(1, h.rect.width - 2 * l.textSideInset);
        const innerH = Math.max(1, maxSectionH - l.textTopInset - l.textBottomInset);
        svgDraw.updateCardTextLayout(
          h.g,
          h.text,
          innerX,
          innerY,
          innerW,
          innerH,
          h.textAttrs,
          journeyConf,
          h.colour,
          h.wrappedLines
        );
      }
    }

    const newMaxLineY = 300 + 5 * 30 + deltaBottomY;
    for (const [i, h] of taskHandles.entries()) {
      const l = taskLayouts[i];
      const newTaskY = h.rect.y + taskShiftY;
      if (taskShiftY > 0) {
        h.rectSel.attr('y', newTaskY);
        h.lineSel.attr('y1', newTaskY);
        for (const c of h.actorCircles) {
          c.attr('cy', newTaskY);
        }
      }
      if (deltaBottomY > 0) {
        h.lineSel.attr('y2', newMaxLineY);
        const origFaceCy = Number(h.faceCircle.attr('cy'));
        if (Number.isFinite(origFaceCy)) {
          h.faceCircle.attr('cy', origFaceCy + deltaBottomY);
        }
        h.faceGroup.attr('transform', `translate(0, ${deltaBottomY})`);
      }
      if (maxTaskH !== journeyConf.height) {
        h.rectSel.attr('height', maxTaskH);
      }
      if (l.adjusted || taskShiftY > 0 || maxTaskH !== journeyConf.height || h.wrappedLines) {
        const innerX = h.rect.x + l.textSideInset;
        const innerY = newTaskY + l.textTopInset;
        const innerW = Math.max(1, h.rect.width - 2 * l.textSideInset);
        const innerH = Math.max(1, maxTaskH - l.textTopInset - l.textBottomInset);
        svgDraw.updateCardTextLayout(
          h.g,
          h.text,
          innerX,
          innerY,
          innerW,
          innerH,
          h.textAttrs,
          journeyConf,
          h.colour,
          h.wrappedLines
        );
      }
    }

    if (deltaBottomY > 0 && taskHandles.length > 0) {
      bounds.insert(leftMargin, 0, leftMargin, newMaxLineY);
    }
  }

  const box = bounds.getBounds();
  const height = box.stopy - box.starty + 2 * journeyConf.diagramMarginY;
  const baseWidth = leftMargin + box.stopx + 2 * journeyConf.diagramMarginX;
  const titleRequiredWidth =
    titleWidth > 0 ? Math.ceil(leftMargin + titleWidth + journeyConf.diagramMarginX) : 0;
  const width = Math.max(baseWidth, titleRequiredWidth);

  configureSvgSize(diagram, height, width, journeyConf.useMaxWidth);

  // Draw activity line
  diagram
    .append('line')
    .attr('x1', leftMargin)
    .attr('y1', journeyConf.height * 4 + deltaBottomY) // One section head + one task + margins
    .attr('x2', baseWidth - leftMargin - 4) // Subtract stroke width so arrow point is retained
    .attr('y2', journeyConf.height * 4 + deltaBottomY)
    .attr('stroke-width', 4)
    .attr('stroke', 'black')
    .attr('marker-end', 'url(#' + id + '-arrowhead)');

  const extraVertForTitle = title ? 70 : 0;
  diagram.attr('viewBox', `${box.startx} -25 ${width} ${height + extraVertForTitle}`);
  diagram.attr('preserveAspectRatio', 'xMinYMin meet');
  diagram.attr('height', height + extraVertForTitle + 25);
};

export const bounds = {
  data: {
    startx: undefined,
    stopx: undefined,
    starty: undefined,
    stopy: undefined,
  },
  verticalPos: 0,

  sequenceItems: [],
  init: function () {
    this.sequenceItems = [];
    this.data = {
      startx: undefined,
      stopx: undefined,
      starty: undefined,
      stopy: undefined,
    };
    this.verticalPos = 0;
  },
  updateVal: function (obj, key, val, fun) {
    if (obj[key] === undefined) {
      obj[key] = val;
    } else {
      obj[key] = fun(val, obj[key]);
    }
  },
  updateBounds: function (startx, starty, stopx, stopy) {
    const conf = getConfig().journey;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const _self = this;
    let cnt = 0;
    /** @param type - Set to `activation` if activation */
    function updateFn(type?: 'activation') {
      return function updateItemBounds(item) {
        cnt++;
        // The loop sequenceItems is a stack so the biggest margins in the beginning of the sequenceItems
        const n = _self.sequenceItems.length - cnt + 1;
        _self.updateVal(item, 'starty', starty - n * conf.boxMargin, Math.min);
        _self.updateVal(item, 'stopy', stopy + n * conf.boxMargin, Math.max);

        _self.updateVal(bounds.data, 'startx', startx - n * conf.boxMargin, Math.min);
        _self.updateVal(bounds.data, 'stopx', stopx + n * conf.boxMargin, Math.max);

        if (!(type === 'activation')) {
          _self.updateVal(item, 'startx', startx - n * conf.boxMargin, Math.min);
          _self.updateVal(item, 'stopx', stopx + n * conf.boxMargin, Math.max);

          _self.updateVal(bounds.data, 'starty', starty - n * conf.boxMargin, Math.min);
          _self.updateVal(bounds.data, 'stopy', stopy + n * conf.boxMargin, Math.max);
        }
      };
    }

    this.sequenceItems.forEach(updateFn());
  },
  insert: function (startx, starty, stopx, stopy) {
    const _startx = Math.min(startx, stopx);
    const _stopx = Math.max(startx, stopx);
    const _starty = Math.min(starty, stopy);
    const _stopy = Math.max(starty, stopy);

    this.updateVal(bounds.data, 'startx', _startx, Math.min);
    this.updateVal(bounds.data, 'starty', _starty, Math.min);
    this.updateVal(bounds.data, 'stopx', _stopx, Math.max);
    this.updateVal(bounds.data, 'stopy', _stopy, Math.max);

    this.updateBounds(_startx, _starty, _stopx, _stopy);
  },
  bumpVerticalPos: function (bump) {
    this.verticalPos = this.verticalPos + bump;
    this.data.stopy = this.verticalPos;
  },
  getVerticalPos: function () {
    return this.verticalPos;
  },
  getBounds: function () {
    return this.data;
  },
};

export const drawTasks = function (diagram, tasks, verticalPos, diagramId) {
  const conf = getConfig().journey;
  const sectionFills = conf.sectionFills;
  const sectionColours = conf.sectionColours;
  let lastSection = '';
  const sectionVHeight = conf.height * 2 + conf.diagramMarginY;
  const taskPos = verticalPos + sectionVHeight;

  let sectionNumber = 0;
  let fill = '#CCC';
  let colour = 'black';
  let num = 0;
  const sectionHandles = [];
  const taskHandles = [];

  // Draw the tasks
  for (const [i, task] of tasks.entries()) {
    if (lastSection !== task.section) {
      fill = sectionFills[sectionNumber % sectionFills.length];
      num = sectionNumber % sectionFills.length;
      colour = sectionColours[sectionNumber % sectionColours.length];

      // count how many consecutive tasks have the same section
      let taskInSectionCount = 0;
      const currentSection = task.section;
      for (let taskIndex = i; taskIndex < tasks.length; taskIndex++) {
        if (tasks[taskIndex].section == currentSection) {
          taskInSectionCount = taskInSectionCount + 1;
        } else {
          break;
        }
      }

      const section = {
        x: i * conf.taskMargin + i * conf.width + leftMargin,
        y: 50,
        text: task.section,
        fill,
        num,
        colour,
        taskCount: taskInSectionCount,
      };

      const sectionHandle = svgDraw.drawSection(diagram, section, conf);
      if (sectionHandle) {
        sectionHandles.push(sectionHandle);
      }
      lastSection = task.section;
      sectionNumber++;
    }

    // Collect the actors involved in the task (prototype-safe)
    const taskActors = task.people.reduce((acc, actorName) => {
      if (Object.prototype.hasOwnProperty.call(actors, actorName)) {
        acc[actorName] = actors[actorName];
      }

      return acc;
    }, Object.create(null));

    // Add some rendering data to the object
    task.x = i * conf.taskMargin + i * conf.width + leftMargin;
    task.y = taskPos;
    task.width = conf.diagramMarginX;
    task.height = conf.diagramMarginY;
    task.colour = colour;
    task.fill = fill;
    task.num = num;
    task.actors = taskActors;

    // Draw the box with the attached line
    const taskHandle = svgDraw.drawTask(diagram, task, conf, diagramId);
    if (taskHandle) {
      taskHandles.push(taskHandle);
    }
    bounds.insert(task.x, task.y, task.x + task.width + conf.taskMargin, 300 + 5 * 30); // stopY is the length of the descenders.
  }

  return { sectionHandles, taskHandles };
};

export default {
  setConf,
  draw,
};
