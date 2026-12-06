import type cytoscape from 'cytoscape';
import { getConfig } from '../../diagram-api/diagramAPI.js';
import { createText } from '../../rendering-util/createText.js';
import { getIconSVG } from '../../rendering-util/icons.js';
import type { D3Element } from '../../types.js';
import { sanitizeText } from '../common/common.js';
import type { ArchitectureDB } from './architectureDb.js';
import { architectureIcons } from './architectureIcons.js';
import {
  computeArchitectureEdgeLabelWidth,
  computeArchitecturePortPoint,
  estimateArchitectureTextSize,
  type ArchitectureGroupBox,
  type ArchitectureLabelSize,
} from './architectureLayout.js';
import {
  ArchitectureDirectionArrow,
  ArchitectureDirectionArrowShift,
  edgeData,
  getArchitectureDirectionPair,
  getArchitectureDirectionXYFactors,
  isArchitectureDirectionX,
  isArchitectureDirectionXY,
  isArchitectureDirectionY,
  isArchitecturePairXY,
  nodeData,
  type ArchitectureGroup,
  type ArchitectureJunction,
  type ArchitectureService,
} from './architectureTypes.js';
import { getEdgeId } from '../../utils.js';

interface MeasuredBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function resolveLabelHaloColor(config: ReturnType<typeof getConfig>): string {
  const background = config.themeVariables?.background;
  if (typeof background === 'string' && background.trim().length > 0) {
    return background;
  }
  return '#ffffff';
}

function measureElementBox(elem: D3Element): MeasuredBox | null {
  const node = elem.node() as SVGGElement | null;
  if (!node || typeof node.getBBox !== 'function') {
    return null;
  }
  try {
    const box = node.getBBox();
    if (
      Number.isFinite(box.x) &&
      Number.isFinite(box.y) &&
      Number.isFinite(box.width) &&
      Number.isFinite(box.height) &&
      box.width > 0 &&
      box.height > 0
    ) {
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    }
  } catch {
    return null;
  }
  return null;
}

function insertLabelBackground(
  textElem: D3Element,
  fallbackWidth: number,
  fallbackHeight: number,
  fillColor: string,
  centered: boolean
): ArchitectureLabelSize {
  const measured = measureElementBox(textElem);
  const rectX = measured ? measured.x : centered ? -fallbackWidth / 2 : 0;
  const rectY = measured ? measured.y : 2;
  const rectWidth = measured ? measured.width : fallbackWidth;
  const rectHeight = measured ? measured.height : fallbackHeight;

  if (rectWidth > 0 && rectHeight > 0) {
    const horizontalPadding = 4;
    const verticalPadding = 2;
    textElem
      .insert('rect', ':first-child')
      .attr('class', 'architecture-label-bg')
      .attr('x', rectX - horizontalPadding)
      .attr('y', rectY - verticalPadding)
      .attr('width', rectWidth + horizontalPadding * 2)
      .attr('height', rectHeight + verticalPadding * 2)
      .attr('rx', 3)
      .attr('ry', 3)
      .attr('fill', fillColor)
      .attr('fill-opacity', '0.92')
      .attr('stroke', 'none');
  }

  const bottomExtent = measured ? Math.max(rectHeight, rectY + rectHeight) : rectHeight + 4;
  return {
    width: rectWidth,
    height: rectHeight,
    bottomExtent,
  };
}

export const measureArchitectureGroupLabels = async function (
  db: ArchitectureDB,
  groupsEl: D3Element,
  groups: ArchitectureGroup[],
  contentWidthsByGroup?: Map<string, number>
): Promise<Map<string, { width: number; height: number }>> {
  const measured = new Map<string, { width: number; height: number }>();
  if (groups.length === 0) {
    return measured;
  }

  const config = getConfig();
  const padding = db.getConfigField('padding');
  const iconSize = db.getConfigField('iconSize');
  const fontSize = db.getConfigField('fontSize');
  const groupIconSize = padding * 0.75;
  const basePreferredWidth = Math.max(iconSize * 4.75, 240);

  const probeContainer = groupsEl.append('g').attr('visibility', 'hidden');
  try {
    // Batch all DOM writes first, then perform a single read pass to avoid G interleaved reflows.
    const probes: {
      group: ArchitectureGroup;
      maxTitleWidth: number;
      textProbe: D3Element;
    }[] = [];

    for (const group of groups) {
      if (!group.title) {
        continue;
      }
      const iconAllowance = group.icon ? 8 + groupIconSize + 8 : 10;
      const contentWidth = contentWidthsByGroup?.get(group.id) ?? 0;
      const maxPreferredWidth = Math.max(
        basePreferredWidth,
        Number.isFinite(contentWidth) && contentWidth > 0 ? contentWidth : 0
      );
      const maxTitleWidth = Math.max(48, maxPreferredWidth - iconAllowance - 12);
      const textProbe = probeContainer.append('g');
      await createText(
        textProbe,
        group.title,
        {
          useHtmlLabels: false,
          width: maxTitleWidth,
          classes: 'architecture-service-label',
        },
        config
      );
      textProbe
        .attr('dy', '1em')
        .attr('alignment-baseline', 'middle')
        .attr('dominant-baseline', 'start')
        .attr('text-anchor', 'start');
      probes.push({ group, maxTitleWidth, textProbe });
    }

    for (const { group, maxTitleWidth, textProbe } of probes) {
      const box = measureElementBox(textProbe);
      if (box) {
        measured.set(group.id, {
          width: Math.ceil(box.width),
          height: Math.ceil(box.height),
        });
      } else {
        const estimated = estimateArchitectureTextSize(group.title, fontSize, maxTitleWidth);
        measured.set(group.id, {
          width: Math.ceil(estimated.width * 1.06),
          height: estimated.height,
        });
      }
    }
  } finally {
    probeContainer.remove();
  }
  return measured;
};

export const drawEdges = async function (
  edgesEl: D3Element,
  cy: cytoscape.Core,
  db: ArchitectureDB,
  diagramId: string,
  groupBoxes?: Map<string, ArchitectureGroupBox>
) {
  const config = getConfig();
  const haloColor = resolveLabelHaloColor(config);
  const padding = db.getConfigField('padding');
  const iconSize = db.getConfigField('iconSize');
  const fontSize = db.getConfigField('fontSize');
  const halfIconSize = iconSize / 2;
  const arrowSize = iconSize / 6;
  const halfArrowSize = arrowSize / 2;

  await Promise.all(
    cy.edges().map(async (edge) => {
      const {
        source,
        sourceDir,
        sourceArrow,
        sourceGroup,
        target,
        targetDir,
        targetArrow,
        targetGroup,
        label,
      } = edgeData(edge);
      const sourceNode = edge.source?.();
      const targetNode = edge.target?.();
      const computedStart =
        sourceNode && typeof sourceNode.position === 'function'
          ? computeArchitecturePortPoint(sourceNode.position(), sourceDir, iconSize)
          : edge[0].sourceEndpoint();
      const computedEnd =
        targetNode && typeof targetNode.position === 'function'
          ? computeArchitecturePortPoint(targetNode.position(), targetDir, iconSize)
          : edge[0].targetEndpoint();

      let { x: startX, y: startY } = computedStart;
      let { x: endX, y: endY } = computedEnd;

      // Adjust the edge distance if it has the {group} modifier
      const groupEdgeShift = padding + 4;
      // +18 fallback comes from the service label height that extends the padding on the bottom side of each group
      if (sourceGroup) {
        const sourceParentId = db.getNode(source)?.in;
        const sourceBox = sourceParentId ? groupBoxes?.get(sourceParentId) : undefined;
        if (sourceBox) {
          if (isArchitectureDirectionX(sourceDir)) {
            startX = sourceDir === 'L' ? sourceBox.x : sourceBox.x + sourceBox.width;
          } else {
            startY = sourceDir === 'T' ? sourceBox.y : sourceBox.y + sourceBox.height;
          }
        } else if (isArchitectureDirectionX(sourceDir)) {
          startX += sourceDir === 'L' ? -groupEdgeShift : groupEdgeShift;
        } else {
          startY += sourceDir === 'T' ? -groupEdgeShift : groupEdgeShift + 18;
        }
      }

      if (targetGroup) {
        const targetParentId = db.getNode(target)?.in;
        const targetBox = targetParentId ? groupBoxes?.get(targetParentId) : undefined;
        if (targetBox) {
          if (isArchitectureDirectionX(targetDir)) {
            endX = targetDir === 'L' ? targetBox.x : targetBox.x + targetBox.width;
          } else {
            endY = targetDir === 'T' ? targetBox.y : targetBox.y + targetBox.height;
          }
        } else if (isArchitectureDirectionX(targetDir)) {
          endX += targetDir === 'L' ? -groupEdgeShift : groupEdgeShift;
        } else {
          endY += targetDir === 'T' ? -groupEdgeShift : groupEdgeShift + 18;
        }
      }

      // Adjust the edge distance if it doesn't have the {group} modifier and the endpoint is a junction node
      if (!sourceGroup && db.getNode(source)?.type === 'junction') {
        if (isArchitectureDirectionX(sourceDir)) {
          startX += sourceDir === 'L' ? halfIconSize : -halfIconSize;
        } else {
          startY += sourceDir === 'T' ? halfIconSize : -halfIconSize;
        }
      }
      if (!targetGroup && db.getNode(target)?.type === 'junction') {
        if (isArchitectureDirectionX(targetDir)) {
          endX += targetDir === 'L' ? halfIconSize : -halfIconSize;
        } else {
          endY += targetDir === 'T' ? halfIconSize : -halfIconSize;
        }
      }

      // Compute final midpoint/bend deterministically from final snapped endpoints so both
      // shifted groups and unshifted `{group}` borders stay aligned without rscratch races.
      let midX: number;
      let midY: number;
      if (isArchitectureDirectionXY(sourceDir, targetDir)) {
        [midX, midY] = isArchitectureDirectionY(sourceDir) ? [startX, endY] : [endX, startY];
      } else {
        midX = (startX + endX) / 2;
        midY = (startY + endY) / 2;
      }

      if (edge[0]._private.rscratch) {
        // const bounds = edge[0]._private.rscratch;

        const g = edgesEl.insert('g');

        g.insert('path')
          .attr('d', `M ${startX},${startY} L ${midX},${midY} L${endX},${endY} `)
          .attr('class', 'edge')
          .attr('id', `${diagramId}-${getEdgeId(source, target, { prefix: 'L' })}`);

        if (sourceArrow) {
          const xShift = isArchitectureDirectionX(sourceDir)
            ? ArchitectureDirectionArrowShift[sourceDir](startX, arrowSize)
            : startX - halfArrowSize;
          const yShift = isArchitectureDirectionY(sourceDir)
            ? ArchitectureDirectionArrowShift[sourceDir](startY, arrowSize)
            : startY - halfArrowSize;

          g.insert('polygon')
            .attr('points', ArchitectureDirectionArrow[sourceDir](arrowSize))
            .attr('transform', `translate(${xShift},${yShift})`)
            .attr('class', 'arrow');
        }
        if (targetArrow) {
          const xShift = isArchitectureDirectionX(targetDir)
            ? ArchitectureDirectionArrowShift[targetDir](endX, arrowSize)
            : endX - halfArrowSize;
          const yShift = isArchitectureDirectionY(targetDir)
            ? ArchitectureDirectionArrowShift[targetDir](endY, arrowSize)
            : endY - halfArrowSize;

          g.insert('polygon')
            .attr('points', ArchitectureDirectionArrow[targetDir](arrowSize))
            .attr('transform', `translate(${xShift},${yShift})`)
            .attr('class', 'arrow');
        }

        if (label) {
          const axis = !isArchitectureDirectionXY(sourceDir, targetDir)
            ? isArchitectureDirectionX(sourceDir)
              ? 'X'
              : 'Y'
            : 'XY';

          const width = computeArchitectureEdgeLabelWidth(
            axis,
            startX,
            startY,
            endX,
            endY,
            iconSize
          );

          const textElem = g.append('g');
          await createText(
            textElem,
            label,
            {
              useHtmlLabels: false,
              width,
              classes: 'architecture-service-label',
            },
            config
          );

          textElem
            .attr('dy', '1em')
            .attr('alignment-baseline', 'middle')
            .attr('dominant-baseline', 'middle')
            .attr('text-anchor', 'middle');

          const estimatedEdgeLabel = estimateArchitectureTextSize(label, fontSize, width);
          insertLabelBackground(
            textElem,
            estimatedEdgeLabel.width,
            estimatedEdgeLabel.height,
            haloColor,
            true
          );

          if (axis === 'X') {
            textElem.attr('transform', 'translate(' + midX + ', ' + midY + ')');
          } else if (axis === 'Y') {
            textElem.attr('transform', 'translate(' + midX + ', ' + midY + ') rotate(-90)');
          } else if (axis === 'XY') {
            const pair = getArchitectureDirectionPair(sourceDir, targetDir);
            if (pair && isArchitecturePairXY(pair)) {
              const bboxOrig = textElem.node().getBoundingClientRect();
              const [x, y] = getArchitectureDirectionXYFactors(pair);

              textElem
                .attr('dominant-baseline', 'auto')
                .attr('transform', `rotate(${-1 * x * y * 45})`);

              // Calculate the new width/height with the rotation applied, and transform to the proper position
              const bboxNew = textElem.node().getBoundingClientRect();
              textElem.attr(
                'transform',
                `
                translate(${midX}, ${midY - bboxOrig.height / 2})
                translate(${(x * bboxNew.width) / 2}, ${(y * bboxNew.height) / 2})
                rotate(${-1 * x * y * 45}, 0, ${bboxOrig.height / 2})
              `
              );
            }
          }
        }
      }
    })
  );
};

export const drawGroups = async function (
  groupsEl: D3Element,
  cy: cytoscape.Core,
  db: ArchitectureDB,
  diagramId: string,
  groupBoxes?: Map<string, ArchitectureGroupBox>
) {
  const config = getConfig();
  const padding = db.getConfigField('padding');
  const groupIconSize = padding * 0.75;

  const fontSize = db.getConfigField('fontSize');

  const iconSize = db.getConfigField('iconSize');
  const halfIconSize = iconSize / 2;

  await Promise.all(
    cy.nodes().map(async (node) => {
      const data = nodeData(node);
      if (data.type === 'group') {
        const computedBox = groupBoxes?.get(data.id);
        const fallbackBox = computedBox ? null : node.boundingBox();
        const boxX = computedBox ? computedBox.x : fallbackBox!.x1 + halfIconSize;
        const boxY = computedBox ? computedBox.y : fallbackBox!.y1 + halfIconSize;
        const boxWidth = computedBox ? computedBox.width : fallbackBox!.w;
        const boxHeight = computedBox ? computedBox.height : fallbackBox!.h;

        const groupsNode = groupsEl.append('rect');
        groupsNode
          .attr('id', `${diagramId}-group-${data.id}`)
          .attr('x', boxX)
          .attr('y', boxY)
          .attr('width', boxWidth)
          .attr('height', boxHeight)
          .attr('class', 'node-bkg');

        const groupLabelContainer = groupsEl.append('g');
        const iconInsetX = computedBox ? 8 : 1;
        const iconInsetY = computedBox ? 6 : 1;
        if (data.icon) {
          const bkgElem = groupLabelContainer.append('g');
          bkgElem.html(
            `<g>${await getIconSVG(data.icon, { height: groupIconSize, width: groupIconSize, fallbackPrefix: architectureIcons.prefix })}</g>`
          );
          bkgElem.attr('transform', `translate(${boxX + iconInsetX}, ${boxY + iconInsetY})`);
        }
        if (data.label) {
          const titleLeft = boxX + (data.icon ? iconInsetX + groupIconSize + 8 : 10);
          const availableTitleWidth = Math.max(48, boxWidth - (titleLeft - boxX) - 10);
          const textElem = groupLabelContainer.append('g');
          await createText(
            textElem,
            data.label,
            {
              useHtmlLabels: false,
              width: availableTitleWidth,
              classes: 'architecture-service-label',
            },
            config
          );
          textElem
            .attr('dy', '1em')
            .attr('alignment-baseline', 'middle')
            .attr('dominant-baseline', 'start')
            .attr('text-anchor', 'start');

          const measuredLabel = measureElementBox(textElem);
          let titleTop: number;
          let titleY: number;
          if (measuredLabel) {
            titleTop =
              data.icon && measuredLabel.height <= groupIconSize
                ? boxY + iconInsetY + (groupIconSize - measuredLabel.height) / 2
                : boxY + iconInsetY + 2;
            titleY = titleTop - measuredLabel.y;
          } else {
            titleTop =
              boxY +
              iconInsetY +
              (data.icon ? Math.max(0, (groupIconSize - fontSize * 1.2) / 2) : 2);
            titleY = titleTop;
          }

          textElem.attr('transform', `translate(${titleLeft}, ${titleY})`);
        }
        db.setElementForId(data.id, groupsNode);
      }
    })
  );
};

export const drawServices = async function (
  db: ArchitectureDB,
  elem: D3Element,
  services: ArchitectureService[],
  diagramId: string,
  labelMetrics?: Map<string, ArchitectureLabelSize>
): Promise<number> {
  const config = getConfig();
  const haloColor = resolveLabelHaloColor(config);
  const iconSize = db.getConfigField('iconSize');
  const configuredFontSize = db.getConfigField('fontSize');
  for (const service of services) {
    const serviceElem = elem.append('g');

    if (service.title) {
      const labelWidthLimit = iconSize * 1.5;
      const textElem = serviceElem.append('g');
      await createText(
        textElem,
        service.title,
        {
          useHtmlLabels: false,
          width: labelWidthLimit,
          classes: 'architecture-service-label',
        },
        config
      );

      textElem
        .attr('dy', '1em')
        .attr('alignment-baseline', 'middle')
        .attr('dominant-baseline', 'middle')
        .attr('text-anchor', 'middle');

      textElem.attr('transform', 'translate(' + iconSize / 2 + ', ' + iconSize + ')');

      const estimated = estimateArchitectureTextSize(
        service.title,
        configuredFontSize,
        labelWidthLimit
      );
      const measured = insertLabelBackground(
        textElem,
        estimated.width,
        estimated.height,
        haloColor,
        true
      );
      labelMetrics?.set(service.id, measured);
    }

    const bkgElem = serviceElem.append('g');
    if (service.icon) {
      // TODO: should a warning be given to end-users saying which icon names are available?
      // if (!isIconNameInUse(service.icon)) {
      //   throw new Error(`Invalid SVG Icon name: "${service.icon}"`);
      // }
      bkgElem.html(
        `<g>${await getIconSVG(service.icon, { height: iconSize, width: iconSize, fallbackPrefix: architectureIcons.prefix })}</g>`
      );
    } else if (service.iconText) {
      bkgElem.html(
        `<g>${await getIconSVG('blank', { height: iconSize, width: iconSize, fallbackPrefix: architectureIcons.prefix })}</g>`
      );
      const textElemContainer = bkgElem.append('g');
      const fo = textElemContainer
        .append('foreignObject')
        .attr('width', iconSize)
        .attr('height', iconSize);
      const divElem = fo
        .append('div')
        .attr('class', 'node-icon-text')
        .attr('style', `height: ${iconSize}px;`)
        .append('div')
        .html(sanitizeText(service.iconText, config));
      const parsedFontSize = Number.parseInt(
        window
          .getComputedStyle(divElem.node(), null)
          .getPropertyValue('font-size')
          .replace(/\D/g, ''),
        10
      );
      const fontSize =
        Number.isFinite(parsedFontSize) && parsedFontSize > 0
          ? parsedFontSize
          : configuredFontSize || 16;
      const lineClamp = Math.max(1, Math.floor((iconSize - 2) / fontSize));
      divElem.attr('style', `-webkit-line-clamp: ${lineClamp};`);
    } else {
      bkgElem
        .append('path')
        .attr('class', 'node-bkg')
        .attr('id', `${diagramId}-node-${service.id}`)
        .attr(
          'd',
          `M0,${iconSize} V5 Q0,0 5,0 H${iconSize - 5} Q${iconSize},0 ${iconSize},5 V${iconSize} Z`
        );
    }

    serviceElem
      .attr('id', `${diagramId}-service-${service.id}`)
      .attr('class', 'architecture-service');

    const { width, height } = serviceElem.node().getBBox();
    service.width = width;
    service.height = height;
    db.setElementForId(service.id, serviceElem);
  }
  return 0;
};

export const drawJunctions = function (
  db: ArchitectureDB,
  elem: D3Element,
  junctions: ArchitectureJunction[],
  diagramId: string
) {
  junctions.forEach((junction) => {
    const junctionElem = elem.append('g');
    const iconSize = db.getConfigField('iconSize');

    const bkgElem = junctionElem.append('g');
    bkgElem
      .append('rect')
      .attr('id', `${diagramId}-node-${junction.id}`)
      .attr('fill-opacity', '0')
      .attr('width', iconSize)
      .attr('height', iconSize);

    junctionElem.attr('class', 'architecture-junction');

    const { width, height } = junctionElem._groups[0][0].getBBox();
    junctionElem.width = width;
    junctionElem.height = height;
    db.setElementForId(junction.id, junctionElem);
  });
};
