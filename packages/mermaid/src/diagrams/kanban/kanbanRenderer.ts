import { getConfig } from '../../diagram-api/diagramAPI.js';
import type { DrawDefinition } from '../../diagram-api/types.js';
import { log } from '../../logger.js';
import { selectSvgElement } from '../../rendering-util/selectSvgElement.js';
import { setupGraphViewbox } from '../../setupGraphViewbox.js';
import type { KanbanDB } from './kanbanTypes.js';
import defaultConfig from '../../defaultConfig.js';
import { insertCluster } from '../../rendering-util/rendering-elements/clusters.js';
import { insertNode, positionNode } from '../../rendering-util/rendering-elements/nodes.js';
import type { ClusterNode } from '../../rendering-util/types.js';
import {
  computeKanbanColumnCenterX,
  computeKanbanColumnHeight,
  computeKanbanColumnMetrics,
} from './kanbanLayout.js';

export const draw: DrawDefinition = async (text, id, _version, diagObj) => {
  log.debug('Rendering kanban diagram\n' + text);

  const db = diagObj.db as KanbanDB;
  const data4Layout = db.getData();

  const conf = getConfig();
  const previousHtmlLabels = conf.htmlLabels;
  conf.htmlLabels = false;

  try {
    const svg = selectSvgElement(id);

    // Prefix all node domIds with the diagram's SVG element ID to ensure uniqueness
    // across multiple diagrams on the same page. This mirrors render.ts lines 63-70.
    for (const node of data4Layout.nodes) {
      node.domId = `${id}-${node.id}`;
    }

    const sectionsElem = svg.append('g');
    sectionsElem.attr('class', 'sections');
    const nodesElem = svg.append('g');
    nodesElem.attr('class', 'items');
    const sections = data4Layout.nodes.filter(
      // TODO: TypeScript 5.5 will infer this predicate automatically
      (node): node is typeof node & ClusterNode => node.isGroup
    );
    const padding = 10;
    const sectionWidth =
      typeof conf?.kanban?.sectionWidth === 'number' &&
      Number.isFinite(conf.kanban.sectionWidth) &&
      conf.kanban.sectionWidth > 0
        ? conf.kanban.sectionWidth
        : 200;
    const columnGap = Math.max(12, padding);

    const sectionObjects = [];
    let maxLabelHeight = 25;
    for (const [index, section] of sections.entries()) {
      const columnNumber = index + 1;
      section.x = computeKanbanColumnCenterX(index, sectionWidth, columnGap);
      section.width = sectionWidth;
      section.y = 0;
      section.height = sectionWidth * 3;
      section.padding = padding;
      section.rx = 5;
      section.ry = 5;

      // Todo, use theme variable THEME_COLOR_LIMIT instead of 10
      section.cssClasses = section.cssClasses + ' section-' + columnNumber;
      const sectionObj = await insertCluster(sectionsElem, section);
      const measuredLabelHeight = sectionObj?.labelBBox?.height;
      if (typeof measuredLabelHeight === 'number' && Number.isFinite(measuredLabelHeight)) {
        maxLabelHeight = Math.max(maxLabelHeight, measuredLabelHeight);
      }
      sectionObjects.push(sectionObj);
    }

    const columnMetrics = computeKanbanColumnMetrics({
      sectionWidth,
      padding,
      titleTopMargin: 8,
      maxLabelHeight,
    });

    // Group items by parentId in O(N) once rather than scanning all nodes per section.
    const itemsBySection = new Map<string, typeof data4Layout.nodes>();
    for (const node of data4Layout.nodes) {
      if (!node.parentId) {
        continue;
      }
      const list = itemsBySection.get(node.parentId);
      if (list) {
        list.push(node);
      } else {
        itemsBySection.set(node.parentId, [node]);
      }
    }

    const cardGap = Math.max(8, Math.round(padding * 0.8));

    for (const [index, section] of sections.entries()) {
      const sectionObj = sectionObjects[index];
      let y = columnMetrics.cardsStartY;
      let lastCardBottomY: number | null = null;
      const sectionItems = itemsBySection.get(section.id) ?? [];
      for (const item of sectionItems) {
        if (item.isGroup) {
          // Kanban diagrams should not have groups within groups
          // this should never happen
          throw new Error('Groups within groups are not allowed in Kanban diagrams');
        }
        item.x = section.x;
        item.width = columnMetrics.cardWidth;
        const nodeEl = await insertNode(nodesElem, item, { config: conf });
        const measuredBox = nodeEl.node()?.getBBox?.();
        const cardHeight =
          typeof item.height === 'number' && Number.isFinite(item.height) && item.height > 0
            ? item.height
            : measuredBox && Number.isFinite(measuredBox.height) && measuredBox.height > 0
              ? measuredBox.height
              : 40;
        item.y = y + cardHeight / 2;
        await positionNode(item);
        lastCardBottomY = item.y + cardHeight / 2;
        y = lastCardBottomY + cardGap;
      }
      const rect = sectionObj.cluster.select('rect');
      const height = computeKanbanColumnHeight(
        columnMetrics.rectTopY,
        lastCardBottomY,
        padding,
        columnMetrics.minEmptyHeight
      );
      if (!rect.empty()) {
        rect.attr('height', height);
      }
    }

    // Setup the view box and size of the svg element
    setupGraphViewbox(
      undefined,
      svg,
      conf.kanban?.padding ?? defaultConfig.kanban.padding,
      conf.kanban?.useMaxWidth ?? defaultConfig.kanban.useMaxWidth
    );
  } finally {
    conf.htmlLabels = previousHtmlLabels;
  }
};

export default {
  draw,
};
