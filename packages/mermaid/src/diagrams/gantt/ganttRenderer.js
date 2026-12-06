import dayjs from 'dayjs';
import dayjsDuration from 'dayjs/plugin/duration.js';
import { log } from '../../logger.js';
import {
  select,
  scaleTime,
  min,
  max,
  scaleLinear,
  interpolateHcl,
  axisBottom,
  axisTop,
  timeFormat,
  timeMillisecond,
  timeSecond,
  timeMinute,
  timeHour,
  timeDay,
  timeMonday,
  timeTuesday,
  timeWednesday,
  timeThursday,
  timeFriday,
  timeSaturday,
  timeSunday,
  timeMonth,
} from 'd3';
import common from '../common/common.js';
import { getConfig } from '../../diagram-api/diagramAPI.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import {
  computeGanttVertBottomLayout,
  computeGanttVertRectHeight,
  computeTaskVisualInterval,
  packCompactGanttSection,
  staggerGanttVertLabels,
} from './ganttLayout.js';

dayjs.extend(dayjsDuration);

export const setConf = function () {
  log.debug('Something is calling, setConf, remove the call');
};

/**
 * This will map any day of the week that can be set in the `weekday` option to
 * the corresponding d3-time function that is used to calculate the ticks.
 */
const mapWeekdayToTimeFunction = {
  monday: timeMonday,
  tuesday: timeTuesday,
  wednesday: timeWednesday,
  thursday: timeThursday,
  friday: timeFriday,
  saturday: timeSaturday,
  sunday: timeSunday,
};

/**
 * Converts a Gantt task timestamp (`Date` or numeric epoch) to milliseconds, returning `NaN`
 * for invalid or missing values instead of coercing `null`/`''` to `0`.
 *
 * @param {unknown} value
 * @returns {number}
 */
const toTimestampMs = (value) =>
  value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Number.NaN;

let w;
const MAX_TICK_COUNT = 10000;
const SECTION_LABEL_X = 10;
const SECTION_GRID_CLEARANCE = 12;
const MIN_PLOT_WIDTH = 240;

/**
 * Returns `value` when it is a finite non-negative number, otherwise `fallback`.
 *
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
const toNonNegativeFinite = (value, fallback) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;

/**
 * Safely reads finite bounding-box metrics (`width`, `height`, `y`) in a single `getBBox()` call.
 *
 * @param {SVGGraphicsElement | null | undefined} element
 * @returns {{ width: number; height: number; y: number }}
 */
const safeGetBBox = (element) => {
  if (!element || typeof element.getBBox !== 'function') {
    return { width: 0, height: 0, y: 0 };
  }
  try {
    const bbox = element.getBBox();
    return {
      width: bbox && Number.isFinite(bbox.width) && bbox.width > 0 ? bbox.width : 0,
      height: bbox && Number.isFinite(bbox.height) && bbox.height > 0 ? bbox.height : 0,
      y: bbox && Number.isFinite(bbox.y) ? bbox.y : 0,
    };
  } catch {
    return { width: 0, height: 0, y: 0 };
  }
};

/**
 * Safely reads a finite non-negative bounding-box width from an SVG element.
 *
 * @param {SVGGraphicsElement | null | undefined} element
 * @returns {number}
 */
const safeGetBBoxWidth = (element) => safeGetBBox(element).width;

export const draw = function (text, id, version, diagObj) {
  const conf = getConfig().gantt;

  diagObj.db.setDiagramId(id);

  const securityLevel = getConfig().securityLevel;
  // Handle root and Document for when rendering in sandbox mode
  let sandboxElement;
  if (securityLevel === 'sandbox') {
    sandboxElement = select('#i' + id);
  }
  const root =
    securityLevel === 'sandbox'
      ? select(sandboxElement.nodes()[0].contentDocument.body)
      : select('body');
  const doc = securityLevel === 'sandbox' ? sandboxElement.nodes()[0].contentDocument : document;

  const elem = doc.getElementById(id);
  w = elem.parentElement.offsetWidth;

  if (w === undefined || !Number.isFinite(w) || w < 0) {
    w = 1200;
  }

  if (conf.useWidth !== undefined && Number.isFinite(conf.useWidth) && conf.useWidth >= 0) {
    w = conf.useWidth;
  }

  const taskArray = diagObj.db.getTasks();

  // Filter out vertical markers to ensure they don't take up rows
  const tasksWithoutVert = taskArray.filter((task) => !task.vert);

  // Set height based on number of tasks

  let categories = [];

  for (const element of tasksWithoutVert) {
    categories.push(element.type);
  }

  categories = checkUnique(categories);
  const categoryIndexMap = new Map();
  for (const [i, category] of categories.entries()) {
    categoryIndexMap.set(category, i);
  }
  const categoryHeights = Object.create(null);
  const isCompact = diagObj.db.getDisplayMode() === 'compact' || conf.displayMode === 'compact';
  const safeBarHeight = toNonNegativeFinite(conf.barHeight, 20);
  const safeBarGap = toNonNegativeFinite(conf.barGap, 4);
  const safeTopPadding = toNonNegativeFinite(conf.topPadding, 50);
  const safeGridLineStartPadding = toNonNegativeFinite(conf.gridLineStartPadding, 35);
  const baseLeftPadding = toNonNegativeFinite(conf.leftPadding, 75);
  const baseRightPadding = toNonNegativeFinite(conf.rightPadding, 75);
  const rowGap = safeBarHeight + safeBarGap;

  const categoryElements = isCompact ? Object.create(null) : null;
  if (isCompact) {
    for (const element of tasksWithoutVert) {
      if (categoryElements[element.section] === undefined) {
        categoryElements[element.section] = [element];
      } else {
        categoryElements[element.section].push(element);
      }
    }
  }
  const sectionKeys = isCompact ? Object.keys(categoryElements) : categories;

  const svg = root.select(`[id="${id}"]`);

  const measureMaxSectionLabelWidth = () => {
    const sectionNames = sectionKeys.filter((name) => name.trim().length > 0);
    if (sectionNames.length === 0) {
      return 0;
    }
    const measureGroup = svg
      .append('g')
      .attr('class', 'section-title-measure')
      .style('visibility', 'hidden');
    let maxWidth = 0;
    try {
      const measureNode = measureGroup.node();
      if (!measureNode) {
        return 0;
      }
      const labels = [];
      for (const name of sectionNames) {
        const rows = name.split(common.lineBreakRegex);
        const svgLabel = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
        svgLabel.setAttribute('x', String(SECTION_LABEL_X));
        if (conf.sectionFontSize !== undefined) {
          svgLabel.setAttribute('font-size', String(conf.sectionFontSize));
        }
        svgLabel.setAttribute('class', 'sectionTitle');
        for (const [j, row] of rows.entries()) {
          const tspan = doc.createElementNS('http://www.w3.org/2000/svg', 'tspan');
          tspan.setAttribute('x', String(SECTION_LABEL_X));
          if (j > 0) {
            tspan.setAttribute('dy', '1em');
          }
          tspan.textContent = row;
          svgLabel.appendChild(tspan);
        }
        measureNode.appendChild(svgLabel);
        labels.push(svgLabel);
      }
      // Batch layout reads after all DOM writes to collapse measurement into a single reflow
      for (const svgLabel of labels) {
        const measured = safeGetBBoxWidth(svgLabel);
        if (measured > maxWidth) {
          maxWidth = measured;
        }
      }
    } finally {
      measureGroup.remove();
    }
    return maxWidth;
  };

  const minTaskStartTime = min(taskArray, function (d) {
    return d.startTime;
  });
  const maxTaskEndTime = max(taskArray, function (d) {
    return d.endTime;
  });

  // Account for early milestones whose rotated diamond protrudes left of the first grid line
  let maxMilestoneLeftOverhang = 0;
  if (minTaskStartTime !== undefined && maxTaskEndTime !== undefined) {
    const minMs = Number(minTaskStartTime);
    const maxMs = Number(maxTaskEndTime);
    const spanMs = maxMs - minMs;
    const tentativePlotW = Math.max(1, w - baseLeftPadding - baseRightPadding);
    const milestoneHalfExtent = Math.ceil(Math.SQRT1_2 * safeBarHeight + 2);
    for (const task of tasksWithoutVert) {
      if (!task.milestone) {
        continue;
      }
      const centerMs = 0.5 * (Number(task.startTime) + Number(task.endTime));
      const relX =
        spanMs > 0 && Number.isFinite(centerMs)
          ? ((centerMs - minMs) / spanMs) * tentativePlotW
          : 0;
      const overhang = milestoneHalfExtent - relX;
      if (overhang > maxMilestoneLeftOverhang) {
        maxMilestoneLeftOverhang = Math.ceil(overhang);
      }
    }
  }

  const maxSectionWidth = measureMaxSectionLabelWidth();
  const sectionRightEdge = SECTION_LABEL_X + maxSectionWidth;
  const maxAllowedLeftPadding = Math.max(
    baseLeftPadding,
    Math.floor(w - baseRightPadding - MIN_PLOT_WIDTH)
  );
  const collidesWithGrid = sectionRightEdge > baseLeftPadding;
  const collidesWithStartMilestone =
    maxMilestoneLeftOverhang > 0 && sectionRightEdge > baseLeftPadding - maxMilestoneLeftOverhang;
  const effectiveLeftPadding =
    maxSectionWidth > 0 && (collidesWithGrid || collidesWithStartMilestone)
      ? Math.min(
          Math.ceil(sectionRightEdge + SECTION_GRID_CLEARANCE + maxMilestoneLeftOverhang),
          maxAllowedLeftPadding
        )
      : baseLeftPadding;

  const hasPositivePlotWidth = w > effectiveLeftPadding + baseRightPadding;

  // Set timescale prior to compact row packing so external label visual intervals match rendered coordinates
  const timeScale = scaleTime()
    .domain([minTaskStartTime, maxTaskEndTime])
    .rangeRound([0, w - effectiveLeftPadding - baseRightPadding]);

  const milestoneHalfWidth =
    Math.SQRT1_2 * safeBarHeight > 0.5 * safeBarHeight + 5
      ? Math.ceil(Math.SQRT1_2 * safeBarHeight)
      : 0.5 * safeBarHeight;
  const milestoneVisualHalfWidth = Math.max(
    milestoneHalfWidth,
    Math.ceil(Math.SQRT1_2 * safeBarHeight * 0.8 + 2)
  );
  const rightOverflowThreshold = effectiveLeftPadding + 0.5 * baseLeftPadding;

  /**
   * Measures unique non-empty task labels for multi-task compact sections in a single
   * hidden-group reflow without emitting `-text` IDs.
   *
   * @param {string[]} uniqueLabels
   * @returns {Map<string, number>}
   */
  const measureCompactTaskLabelWidths = (uniqueLabels) => {
    const widths = new Map();
    if (uniqueLabels.length === 0) {
      return widths;
    }
    const measureGroup = svg
      .append('g')
      .attr('class', 'task-label-measure')
      .style('visibility', 'hidden');
    try {
      const measureNode = measureGroup.node();
      if (!measureNode) {
        return widths;
      }
      const probeEntries = [];
      for (const labelText of uniqueLabels) {
        const probeText = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
        if (conf.fontSize !== undefined) {
          probeText.setAttribute('font-size', String(conf.fontSize));
        }
        probeText.textContent = labelText;
        measureNode.appendChild(probeText);
        probeEntries.push({ labelText, probeText });
      }
      for (const entry of probeEntries) {
        widths.set(entry.labelText, safeGetBBoxWidth(entry.probeText));
      }
    } finally {
      measureGroup.remove();
    }
    return widths;
  };

  let h = 2 * safeTopPadding;
  let totalRowCount = 0;
  if (isCompact) {
    const canMeasureVisualCompact =
      hasPositivePlotWidth && minTaskStartTime !== undefined && maxTaskEndTime !== undefined;
    const uniqueLabelsSet = new Set();
    if (canMeasureVisualCompact) {
      for (const category of sectionKeys) {
        const sectionTasks = categoryElements[category];
        if (sectionTasks.length <= 1) {
          continue;
        }
        for (const task of sectionTasks) {
          if (typeof task.task === 'string' && task.task.length > 0) {
            uniqueLabelsSet.add(task.task);
          }
        }
      }
    }
    const compactLabelWidths = measureCompactTaskLabelWidths([...uniqueLabelsSet]);

    let intersections = 0;
    for (const category of sectionKeys) {
      const sectionTasks = categoryElements[category];
      const useVisual = canMeasureVisualCompact && sectionTasks.length > 1;
      const packItems = sectionTasks.map((task, index) => {
        let visual;
        if (useVisual) {
          let barStartX = timeScale(task.startTime);
          let barEndX = timeScale(task.renderEndTime ?? task.endTime);
          if (task.milestone) {
            const centerX = barStartX + 0.5 * (timeScale(task.endTime) - barStartX);
            barStartX = centerX - milestoneHalfWidth;
            barEndX = centerX + milestoneHalfWidth;
          }
          const textWidth =
            typeof task.task === 'string' && task.task.length > 0
              ? (compactLabelWidths.get(task.task) ?? 0)
              : 0;
          visual = computeTaskVisualInterval({
            barStartX,
            barEndX,
            sidePadding: effectiveLeftPadding,
            textWidth,
            isMilestone: Boolean(task.milestone),
            isClickable: Array.isArray(task.classes) && task.classes.includes('clickable'),
            visualBarHalfWidth: task.milestone ? milestoneVisualHalfWidth : undefined,
            rightOverflowThreshold,
            totalWidth: w,
            hasPositivePlotWidth,
          });
        }
        return {
          index,
          startTime: toTimestampMs(task.startTime),
          endTime: toTimestampMs(task.endTime),
          originalOrder: typeof task.order === 'number' ? task.order : index,
          visual,
        };
      });

      const packed = packCompactGanttSection(packItems, intersections);
      for (const [index, task] of sectionTasks.entries()) {
        const assignedOrder = packed.orders.get(index);
        if (assignedOrder !== undefined) {
          task.order = assignedOrder;
        }
      }
      intersections += packed.rowCount;
      h += packed.rowCount * rowGap;
      categoryHeights[category] = packed.rowCount;
    }
    totalRowCount = intersections;
  } else {
    totalRowCount = tasksWithoutVert.length;
    h += totalRowCount * rowGap;
    for (const category of categories) {
      categoryHeights[category] = 0;
    }
    for (const task of tasksWithoutVert) {
      categoryHeights[task.type] = (categoryHeights[task.type] ?? 0) + 1;
    }
  }

  // Set initial viewBox
  elem.setAttribute('viewBox', '0 0 ' + w + ' ' + h);

  let maxContentRight = w;
  let maxContentBottom = h;
  let sectionBackgroundRects = null;

  /**
   * @param a
   * @param b
   */
  function taskCompare(a, b) {
    const taskA = a.startTime;
    const taskB = b.startTime;
    let result = 0;
    if (taskA > taskB) {
      result = 1;
    } else if (taskA < taskB) {
      result = -1;
    }
    return result;
  }

  // Sort the task array using the above taskCompare() so that
  // tasks are created based on their order of startTime
  taskArray.sort(taskCompare);

  makeGantt(taskArray, w, h);

  let finalW = w > 0 && maxContentRight > w ? maxContentRight : w;
  const finalH = maxContentBottom > h ? maxContentBottom : h;

  const diagramTitle = diagObj.db.getDiagramTitle();
  const titleText = svg
    .append('text')
    .text(diagramTitle)
    .attr('x', finalW / 2)
    .attr('y', conf.titleTopMargin)
    .attr('class', 'titleText');

  if (w > 0 && diagramTitle) {
    const measuredTitleW = safeGetBBoxWidth(titleText.node());
    if (measuredTitleW > 0 && measuredTitleW + 20 > finalW) {
      finalW = Math.ceil(measuredTitleW + 20);
      titleText.attr('x', finalW / 2);
    }
  }

  if (finalW > w || finalH > h) {
    elem.setAttribute('viewBox', '0 0 ' + finalW + ' ' + finalH);
  }
  if (finalW > w) {
    sectionBackgroundRects?.attr('width', Math.max(finalW - baseRightPadding / 2, finalW - 4));
  }

  configureSvgSize(svg, finalH, finalW, conf.useMaxWidth);

  /**
   * @param tasks
   * @param pageWidth
   * @param pageHeight
   */
  function makeGantt(tasks, pageWidth, pageHeight) {
    const barHeight = safeBarHeight;
    const gap = rowGap;
    const topPadding = safeTopPadding;
    const leftPadding = effectiveLeftPadding;

    const colorScale = scaleLinear()
      .domain([0, categories.length])
      .range(['#00B9FA', '#F95002'])
      .interpolate(interpolateHcl);

    drawExcludeDays(
      gap,
      topPadding,
      leftPadding,
      pageWidth,
      pageHeight,
      tasks,
      diagObj.db.getExcludes(),
      diagObj.db.getIncludes()
    );
    makeGrid(leftPadding, topPadding, pageWidth, pageHeight);
    drawRects(tasks, gap, topPadding, leftPadding, barHeight, colorScale, pageWidth, pageHeight);
    vertLabels(gap, topPadding, leftPadding, barHeight, colorScale);
    drawToday(leftPadding, topPadding, pageWidth, pageHeight);
  }

  /**
   * @param theArray
   * @param theGap
   * @param theTopPad
   * @param theSidePad
   * @param theBarHeight
   * @param theColorScale
   * @param w
   */
  function drawRects(theArray, theGap, theTopPad, theSidePad, theBarHeight, theColorScale, w) {
    // Sort theArray so that tasks with `vert` come last
    theArray.sort((a, b) => (a.vert === b.vert ? 0 : a.vert ? 1 : -1));
    // Filter out vertical markers from background rects so that they don't take up rows
    const tasksWithoutVert = theArray.filter((task) => !task.vert);
    // Get unique task orders in O(N). Required to draw the background rects when display mode is compact.
    const seenTaskOrders = new Set();
    const uniqueTasks = [];
    for (const item of tasksWithoutVert) {
      if (!seenTaskOrders.has(item.order)) {
        seenTaskOrders.add(item.order);
        uniqueTasks.push(item);
      }
    }
    // Draw background rects covering the entire width of the graph, these form the section rows.
    sectionBackgroundRects = svg
      .append('g')
      .selectAll('rect')
      .data(uniqueTasks)
      .enter()
      .append('rect')
      .attr('x', 0)
      .attr('y', function (d, i) {
        // Ignore the incoming i value and use our order instead
        i = d.order;
        return i * theGap + theTopPad - 2;
      })
      .attr('width', function () {
        return w - baseRightPadding / 2;
      })
      .attr('height', theGap)
      .attr('class', function (d) {
        const categoryIdx = categoryIndexMap.get(d.type);
        if (categoryIdx !== undefined) {
          return 'section section' + (categoryIdx % conf.numberSectionStyles);
        }
        return 'section section0';
      });
    sectionBackgroundRects.enter();

    // Draw the rects representing the tasks
    const rectangles = svg.append('g').selectAll('rect').data(theArray).enter();

    const links = diagObj.db.getLinks();

    // Render the tasks with links
    // Render the other tasks
    rectangles
      .append('rect')
      .attr('id', function (d) {
        return id + '-' + d.id;
      })
      .attr('rx', 3)
      .attr('ry', 3)
      .attr('x', function (d) {
        if (d.milestone) {
          return (
            timeScale(d.startTime) +
            theSidePad +
            0.5 * (timeScale(d.endTime) - timeScale(d.startTime)) -
            0.5 * theBarHeight
          );
        }
        return timeScale(d.startTime) + theSidePad;
      })
      .attr('y', function (d, i) {
        // Ignore the incoming i value and use our order instead
        i = d.order;
        if (d.vert) {
          return safeGridLineStartPadding;
        }
        return i * theGap + theTopPad;
      })
      .attr('width', function (d) {
        if (d.milestone) {
          return theBarHeight;
        }
        if (d.vert) {
          return 0.08 * theBarHeight;
        }
        return timeScale(d.renderEndTime || d.endTime) - timeScale(d.startTime);
      })
      .attr('height', function (d) {
        if (d.vert) {
          return computeGanttVertRectHeight(totalRowCount, theGap, safeBarHeight);
        }
        return theBarHeight;
      })
      .attr('transform-origin', function (d, i) {
        // Ignore the incoming i value and use our order instead
        i = d.order;

        return (
          (
            timeScale(d.startTime) +
            theSidePad +
            0.5 * (timeScale(d.endTime) - timeScale(d.startTime))
          ).toString() +
          'px ' +
          (i * theGap + theTopPad + 0.5 * theBarHeight).toString() +
          'px'
        );
      })
      .attr('class', function (d) {
        const res = 'task';

        let classStr = '';
        if (d.classes.length > 0) {
          classStr = d.classes.join(' ');
        }

        const categoryIdx = categoryIndexMap.get(d.type);
        const secNum = categoryIdx !== undefined ? categoryIdx % conf.numberSectionStyles : 0;

        let taskClass = '';
        if (d.active) {
          if (d.crit) {
            taskClass += ' activeCrit';
          } else {
            taskClass = ' active';
          }
        } else if (d.done) {
          if (d.crit) {
            taskClass = ' doneCrit';
          } else {
            taskClass = ' done';
          }
        } else {
          if (d.crit) {
            taskClass += ' crit';
          }
        }

        if (taskClass.length === 0) {
          taskClass = ' task';
        }

        if (d.milestone) {
          taskClass = ' milestone ' + taskClass;
        }
        if (d.vert) {
          taskClass = ' vert ' + taskClass;
        }

        taskClass += secNum;

        taskClass += ' ' + classStr;

        return res + taskClass;
      });

    const placementCache = new WeakMap();
    const resolveTaskLabelPlacement = (textEl, d) => {
      const cached = placementCache.get(textEl);
      if (cached) {
        return cached;
      }

      let startX = timeScale(d.startTime);
      let endX = timeScale(d.renderEndTime ?? d.endTime);
      if (d.milestone) {
        const centerX = startX + 0.5 * (timeScale(d.endTime) - startX);
        startX = centerX - milestoneHalfWidth;
        endX = centerX + milestoneHalfWidth;
      }

      if (d.vert) {
        const bbox = safeGetBBox(textEl);
        const textWidth = bbox.width;
        const isClickable = Array.isArray(d.classes) && d.classes.includes('clickable');
        const boldSlack = isClickable && textWidth > 0 ? Math.ceil(textWidth * 0.08) + 2 : 0;
        const reservedWidth = textWidth + boldSlack;
        let x = timeScale(d.startTime) + theSidePad;
        if (w > 0 && reservedWidth > 0 && x - reservedWidth / 2 < 4) {
          x = Math.ceil(reservedWidth / 2 + 4);
        }
        const mode =
          textWidth > endX - startX
            ? endX + textWidth + rightOverflowThreshold > w
              ? 'outsideLeft'
              : 'outsideRight'
            : 'inside';
        const descent = bbox.y < 0 ? Math.max(0, bbox.y + bbox.height) : 0;
        const placement = { x, mode, textWidth, reservedWidth, textHeight: bbox.height, descent };
        placementCache.set(textEl, placement);
        if (w > 0 && x + reservedWidth / 2 + 10 > maxContentRight) {
          maxContentRight = Math.ceil(x + reservedWidth / 2 + 10);
        }
        return placement;
      }

      const textWidth = safeGetBBoxWidth(textEl);
      const interval = computeTaskVisualInterval({
        barStartX: startX,
        barEndX: endX,
        sidePadding: theSidePad,
        textWidth,
        isMilestone: Boolean(d.milestone),
        rightOverflowThreshold,
        totalWidth: w,
        hasPositivePlotWidth,
      });
      if (
        interval.mode === 'outsideRight' &&
        w > 0 &&
        interval.labelX + textWidth + 10 > maxContentRight
      ) {
        maxContentRight = Math.ceil(interval.labelX + textWidth + 10);
      }

      const placement = { x: interval.labelX, mode: interval.mode, textWidth };
      placementCache.set(textEl, placement);
      return placement;
    };

    // Append task labels in 3 strict DOM phases (create -> read getBBox -> write layout attrs)
    // so N tasks trigger at most 1 layout reflow while preserving exact attribute serialization order.
    const taskTextSelection = rectangles
      .append('text')
      .attr('id', function (d) {
        return id + '-' + d.id + '-text';
      })
      .text(function (d) {
        return d.task;
      })
      .attr('font-size', conf.fontSize)
      .each(function (d) {
        if (d.vert) {
          // Apply .vertText before batched measurement so CSS font-size (15px) is reflected in getBBox()
          this.setAttribute('class', 'vertText');
        }
      });

    // Phase 2 (pure read): measure all task labels before mutating any layout attributes
    const vertEntries = [];
    const vertElementIndex = new WeakMap();
    let maxVertTextHeight = 0;
    let maxVertDescent = 0;
    let hasVisibleVertLabels = false;
    taskTextSelection.each(function (d) {
      const placement = resolveTaskLabelPlacement(this, d);
      if (d.vert) {
        const vertIndex = vertEntries.length;
        vertElementIndex.set(this, vertIndex);
        vertEntries.push({
          index: vertIndex,
          x: placement.x,
          width: placement.reservedWidth,
        });
        if (placement.textWidth > 0) {
          hasVisibleVertLabels = true;
        }
        if (placement.textHeight > maxVertTextHeight) {
          maxVertTextHeight = placement.textHeight;
        }
        if (placement.descent > maxVertDescent) {
          maxVertDescent = placement.descent;
        }
      }
    });

    let vertLanes = null;
    let vertBottomLayout = null;
    if (vertEntries.length > 0) {
      const staggered = staggerGanttVertLabels(vertEntries);
      vertLanes = staggered.lanes;
      vertBottomLayout = computeGanttVertBottomLayout({
        baseHeight: h,
        gridLineStartPadding: safeGridLineStartPadding,
        totalRowCount,
        rowGap: theGap,
        barHeight: safeBarHeight,
        maxLane: staggered.maxLane,
        maxVertTextHeight,
        maxVertDescent,
        hasVisibleLabels: hasVisibleVertLabels,
      });
      if (vertBottomLayout.finalHeight > maxContentBottom) {
        maxContentBottom = vertBottomLayout.finalHeight;
      }
    }

    // Phase 3 (pure write): apply cached coordinates and classes
    taskTextSelection
      .attr('x', function (d) {
        return resolveTaskLabelPlacement(this, d).x;
      })
      .attr('y', function (d, i) {
        // Ignore the incoming i value and use our order instead
        if (d.vert) {
          const vertIndex = vertElementIndex.get(this) ?? 0;
          const lane = vertLanes?.get(vertIndex) ?? 0;
          return vertBottomLayout.baseVertY + lane * vertBottomLayout.vertLineStep;
        }
        i = d.order;
        return i * theGap + safeBarHeight / 2 + (conf.fontSize / 2 - 2) + theTopPad;
      })
      .attr('text-height', theBarHeight)
      .attr('class', function (d) {
        const { mode, textWidth } = resolveTaskLabelPlacement(this, d);

        let classStr = '';
        if (d.classes.length > 0) {
          classStr = d.classes.join(' ');
        }

        const categoryIdx = categoryIndexMap.get(d.type);
        const secNum = categoryIdx !== undefined ? categoryIdx % conf.numberSectionStyles : 0;

        let taskType = '';
        if (d.active) {
          if (d.crit) {
            taskType = 'activeCritText' + secNum;
          } else {
            taskType = 'activeText' + secNum;
          }
        }

        if (d.done) {
          if (d.crit) {
            taskType = taskType + ' doneCritText' + secNum;
          } else {
            taskType = taskType + ' doneText' + secNum;
          }
        } else {
          if (d.crit) {
            taskType = taskType + ' critText' + secNum;
          }
        }

        if (d.milestone) {
          taskType += ' milestoneText';
        }

        if (d.vert) {
          taskType += ' vertText';
        }

        if (mode === 'outsideLeft') {
          return classStr + ' taskTextOutsideLeft taskTextOutside' + secNum + ' ' + taskType;
        }
        if (mode === 'outsideRight') {
          return (
            classStr +
            ' taskTextOutsideRight taskTextOutside' +
            secNum +
            ' ' +
            taskType +
            ' width-' +
            textWidth
          );
        }
        return classStr + ' taskText taskText' + secNum + ' ' + taskType + ' width-' + textWidth;
      });

    const securityLevel = getConfig().securityLevel;

    // Wrap the tasks in a tag for working links without javascript
    if (securityLevel === 'sandbox') {
      let sandboxElement;
      sandboxElement = select('#i' + id);
      const doc = sandboxElement.nodes()[0].contentDocument;

      rectangles
        .filter(function (d) {
          return links.has(d.id);
        })
        .each(function (o) {
          var taskRect = doc.querySelector('#' + CSS.escape(id + '-' + o.id));
          var taskText = doc.querySelector('#' + CSS.escape(id + '-' + o.id + '-text'));
          const oldParent = taskRect.parentNode;
          var Link = doc.createElement('a');
          Link.setAttribute('xlink:href', links.get(o.id));
          Link.setAttribute('target', '_top');
          oldParent.appendChild(Link);
          Link.appendChild(taskRect);
          Link.appendChild(taskText);
        });
    }
  }
  /**
   * @param theGap
   * @param theTopPad
   * @param theSidePad
   * @param w
   * @param h
   * @param tasks
   * @param {unknown[]} excludes
   * @param {unknown[]} includes
   */
  function drawExcludeDays(theGap, theTopPad, theSidePad, w, h, tasks, excludes, includes) {
    if (excludes.length === 0 && includes.length === 0) {
      return;
    }

    let minTime;
    let maxTime;
    for (const { startTime, endTime } of tasks) {
      if (minTime === undefined || startTime < minTime) {
        minTime = startTime;
      }
      if (maxTime === undefined || endTime > maxTime) {
        maxTime = endTime;
      }
    }

    if (!minTime || !maxTime) {
      return;
    }

    if (dayjs(maxTime).diff(dayjs(minTime), 'year') > 5) {
      log.warn(
        'The difference between the min and max time is more than 5 years. This will cause performance issues. Skipping drawing exclude days.'
      );
      return;
    }

    const dateFormat = diagObj.db.getDateFormat();
    const excludeRanges = [];
    let range = null;
    let d = dayjs(minTime);
    while (d.valueOf() <= maxTime) {
      if (diagObj.db.isInvalidDate(d, dateFormat, excludes, includes)) {
        if (!range) {
          range = {
            start: d,
            end: d,
          };
        } else {
          range.end = d;
        }
      } else {
        if (range) {
          excludeRanges.push(range);
          range = null;
        }
      }
      d = d.add(1, 'd');
    }

    const rectangles = svg.append('g').selectAll('rect').data(excludeRanges).enter();

    rectangles
      .append('rect')
      .attr('id', (d) => id + '-exclude-' + d.start.format('YYYY-MM-DD'))
      .attr('x', (d) => timeScale(d.start.startOf('day')) + theSidePad)
      .attr('y', safeGridLineStartPadding)
      .attr('width', (d) => timeScale(d.end.endOf('day')) - timeScale(d.start.startOf('day')))

      .attr('height', h - theTopPad - safeGridLineStartPadding)
      .attr('transform-origin', function (d, i) {
        return (
          (
            timeScale(d.start) +
            theSidePad +
            0.5 * (timeScale(d.end) - timeScale(d.start))
          ).toString() +
          'px ' +
          (i * theGap + 0.5 * h).toString() +
          'px'
        );
      })
      .attr('class', 'exclude-range');
  }

  /**
   * Calculates the estimated number of ticks based on the time domain and tick interval.
   * Returns the estimated number of ticks as a number.
   * @param {Date} minTime - The minimum time in the domain
   * @param {Date} maxTime - The maximum time in the domain
   * @param {number} every - The interval count (e.g., 1 for "1second")
   * @param {string} interval - The interval unit (e.g., "second", "day")
   * @returns {number} The estimated number of ticks
   */
  function getEstimatedTickCount(minTime, maxTime, every, interval) {
    if (every <= 0 || minTime > maxTime) {
      return Infinity;
    }
    const timeDiffMs = maxTime - minTime;
    const intervalMs = dayjs.duration({ [interval ?? 'day']: every }).asMilliseconds();
    if (intervalMs <= 0) {
      return Infinity;
    }
    return Math.ceil(timeDiffMs / intervalMs);
  }

  /**
   * @param theSidePad
   * @param theTopPad
   * @param w
   * @param h
   */
  function makeGrid(theSidePad, theTopPad, w, h) {
    const dateFormat = diagObj.db.getDateFormat();
    const userAxisFormat = diagObj.db.getAxisFormat();
    let axisFormat;
    if (userAxisFormat) {
      axisFormat = userAxisFormat;
    } else if (dateFormat === 'D') {
      axisFormat = '%d';
    } else {
      axisFormat = conf.axisFormat ?? '%Y-%m-%d';
    }

    let bottomXAxis = axisBottom(timeScale)
      .tickSize(-h + theTopPad + safeGridLineStartPadding)
      .tickFormat(timeFormat(axisFormat));

    const reTickInterval = /^([1-9]\d*)(millisecond|second|minute|hour|day|week|month)$/;
    const resultTickInterval = reTickInterval.exec(
      diagObj.db.getTickInterval() || conf.tickInterval
    );

    if (resultTickInterval !== null) {
      const every = parseInt(resultTickInterval[1], 10);
      if (isNaN(every) || every <= 0) {
        log.warn(
          `Invalid tick interval value: "${resultTickInterval[1]}". Skipping custom tick interval.`
        );
        // Skip applying custom ticks
      } else {
        const interval = resultTickInterval[2];
        const weekday = diagObj.db.getWeekday() || conf.weekday;

        // Get the time domain to check tick count
        const domain = timeScale.domain();
        const minTime = domain[0];
        const maxTime = domain[1];
        const estimatedTicks = getEstimatedTickCount(minTime, maxTime, every, interval);

        if (estimatedTicks > MAX_TICK_COUNT) {
          log.warn(
            `The tick interval "${every}${interval}" would generate ${estimatedTicks} ticks, ` +
              `which exceeds the maximum allowed (${MAX_TICK_COUNT}). ` +
              `This may indicate an invalid date or time range. Skipping custom tick interval.`
          );
          // D3 will use its default automatic tick generation
        } else {
          switch (interval) {
            case 'millisecond':
              bottomXAxis.ticks(timeMillisecond.every(every));
              break;
            case 'second':
              bottomXAxis.ticks(timeSecond.every(every));
              break;
            case 'minute':
              bottomXAxis.ticks(timeMinute.every(every));
              break;
            case 'hour':
              bottomXAxis.ticks(timeHour.every(every));
              break;
            case 'day':
              bottomXAxis.ticks(timeDay.every(every));
              break;
            case 'week':
              bottomXAxis.ticks(mapWeekdayToTimeFunction[weekday].every(every));
              break;
            case 'month':
              bottomXAxis.ticks(timeMonth.every(every));
              break;
          }
        }
      }
    }

    svg
      .append('g')
      .attr('class', 'grid')
      .attr('transform', 'translate(' + theSidePad + ', ' + (h - 50) + ')')
      .call(bottomXAxis)
      .selectAll('text')
      .style('text-anchor', 'middle')
      .attr('fill', '#000')
      .attr('stroke', 'none')
      .attr('font-size', 10)
      .attr('dy', '1em');

    if (diagObj.db.topAxisEnabled() || conf.topAxis) {
      let topXAxis = axisTop(timeScale)
        .tickSize(-h + theTopPad + safeGridLineStartPadding)
        .tickFormat(timeFormat(axisFormat));

      if (resultTickInterval !== null) {
        const every = parseInt(resultTickInterval[1], 10);
        if (isNaN(every) || every <= 0) {
          log.warn(
            `Invalid tick interval value: "${resultTickInterval[1]}". Skipping custom tick interval.`
          );
          // Skip applying custom ticks
        } else {
          const interval = resultTickInterval[2];
          const weekday = diagObj.db.getWeekday() || conf.weekday;

          // Get the time domain to check tick count
          const domain = timeScale.domain();
          const minTime = domain[0];
          const maxTime = domain[1];
          const estimatedTicks = getEstimatedTickCount(minTime, maxTime, every, interval);

          // Only apply custom ticks if the count is reasonable
          if (estimatedTicks <= MAX_TICK_COUNT) {
            switch (interval) {
              case 'millisecond':
                topXAxis.ticks(timeMillisecond.every(every));
                break;
              case 'second':
                topXAxis.ticks(timeSecond.every(every));
                break;
              case 'minute':
                topXAxis.ticks(timeMinute.every(every));
                break;
              case 'hour':
                topXAxis.ticks(timeHour.every(every));
                break;
              case 'day':
                topXAxis.ticks(timeDay.every(every));
                break;
              case 'week':
                topXAxis.ticks(mapWeekdayToTimeFunction[weekday].every(every));
                break;
              case 'month':
                topXAxis.ticks(timeMonth.every(every));
                break;
            }
          }
        }
      }

      svg
        .append('g')
        .attr('class', 'grid')
        .attr('transform', 'translate(' + theSidePad + ', ' + theTopPad + ')')
        .call(topXAxis)
        .selectAll('text')
        .style('text-anchor', 'middle')
        .attr('fill', '#000')
        .attr('stroke', 'none')
        .attr('font-size', 10);
      // .attr('dy', '1em');
    }
  }

  /**
   * @param theGap
   * @param theTopPad
   */
  function vertLabels(theGap, theTopPad) {
    let prevGap = 0;

    const numOccurrences = Object.keys(categoryHeights).map((d) => [d, categoryHeights[d]]);

    svg
      .append('g') // without doing this, impossible to put grid lines behind text
      .selectAll('text')
      .data(numOccurrences)
      .enter()
      .append(function (d) {
        const rows = d[0].split(common.lineBreakRegex);
        const dy = -(rows.length - 1) / 2;

        const svgLabel = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
        svgLabel.setAttribute('dy', dy + 'em');

        for (const [j, row] of rows.entries()) {
          const tspan = doc.createElementNS('http://www.w3.org/2000/svg', 'tspan');
          tspan.setAttribute('alignment-baseline', 'central');
          tspan.setAttribute('x', '10');
          if (j > 0) {
            tspan.setAttribute('dy', '1em');
          }
          tspan.textContent = row;
          svgLabel.appendChild(tspan);
        }
        return svgLabel;
      })
      .attr('x', 10)
      .attr('y', function (d, i) {
        if (i > 0) {
          for (let j = 0; j < i; j++) {
            prevGap += numOccurrences[i - 1][1];
            return (d[1] * theGap) / 2 + prevGap * theGap + theTopPad;
          }
        } else {
          return (d[1] * theGap) / 2 + theTopPad;
        }
      })
      .attr('font-size', conf.sectionFontSize)
      .attr('class', function (d) {
        const categoryIdx = categoryIndexMap.get(d[0]);
        if (categoryIdx !== undefined) {
          return 'sectionTitle sectionTitle' + (categoryIdx % conf.numberSectionStyles);
        }
        return 'sectionTitle';
      });
  }

  /**
   * @param theSidePad
   * @param theTopPad
   * @param w
   * @param h
   */
  function drawToday(theSidePad, theTopPad, w, h) {
    const todayMarker = diagObj.db.getTodayMarker();
    if (todayMarker === 'off') {
      return;
    }

    const today = new Date();
    const todayX = timeScale(today) + theSidePad;
    if (!Number.isFinite(todayX)) {
      return;
    }

    const todayG = svg.append('g').attr('class', 'today');
    const todayLine = todayG.append('line');

    todayLine
      .attr('x1', todayX)
      .attr('x2', todayX)
      .attr('y1', conf.titleTopMargin)
      .attr('y2', h - conf.titleTopMargin)
      .attr('class', 'today');

    if (todayMarker !== '') {
      todayLine.attr('style', todayMarker.replace(/,/g, ';'));
    }
  }

  /**
   * From this stack exchange question:
   * http://stackoverflow.com/questions/1890203/unique-for-arrays-in-javascript
   *
   * @param arr
   */
  function checkUnique(arr) {
    const hash = Object.create(null);
    const result = [];
    for (let i = 0, l = arr.length; i < l; ++i) {
      if (!Object.prototype.hasOwnProperty.call(hash, arr[i])) {
        // it works with objects! in FF, at least
        hash[arr[i]] = true;
        result.push(arr[i]);
      }
    }
    return result;
  }
};

export default {
  setConf,
  draw,
};
