import type { DiagramStylesProvider } from '../../diagram-api/types.js';
import { cleanAndMerge } from '../../utils.js';
import { getThemeVariables } from '../../themes/theme-default.js';
import { getConfig as getConfigAPI } from '../../config.js';
import { sanitizeCynefinFontSizes } from './cynefinLayout.js';

/**
 * Resolve the cynefin-specific theme block from the current mermaid theme.
 * All presentation values (colors, font sizes, stroke widths) are sourced from
 * here rather than duplicated as inline SVG attributes in the renderer.
 */
const getCynefinTheme = () => {
  const defaultThemeVariables = getThemeVariables();
  const currentConfig = getConfigAPI();
  const themeVariables = cleanAndMerge(defaultThemeVariables, currentConfig.themeVariables);
  return themeVariables.cynefin as {
    domainFontSize: number;
    itemFontSize: number;
    boundaryColor: string;
    boundaryWidth: number;
    cliffColor: string;
    cliffWidth: number;
    arrowColor: string;
    arrowWidth: number;
    textColor: string;
    labelColor: string;
  };
};

const safeStrokeWidth = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;

export const styles: DiagramStylesProvider = () => {
  const t = getCynefinTheme();
  const { domainFontSize, itemFontSize, subtitleFontSize, titleFontSize } =
    sanitizeCynefinFontSizes(t.domainFontSize, t.itemFontSize);
  const boundaryWidth = safeStrokeWidth(t.boundaryWidth, 2);
  const cliffWidth = safeStrokeWidth(t.cliffWidth, 4);
  const arrowWidth = safeStrokeWidth(t.arrowWidth, 1.5);
  return `
	.cynefinDomain {
		stroke: none;
	}
	.cynefinDomainLabel {
		font-size: ${domainFontSize}px;
		font-weight: bold;
		fill: ${t.labelColor};
	}
	.cynefinSubtitle {
		font-size: ${subtitleFontSize}px;
		fill: ${t.textColor};
		font-style: italic;
	}
	.cynefinItem {
		fill-opacity: 0.95;
		stroke: ${t.boundaryColor};
		stroke-width: 1;
	}
	.cynefinItemText {
		font-size: ${itemFontSize}px;
		fill: ${t.textColor};
	}
	.cynefinItemOverflow {
		fill-opacity: 0.6;
		stroke: ${t.boundaryColor};
		stroke-width: 1;
		stroke-dasharray: 3 2;
	}
	.cynefinBoundary {
		stroke: ${t.boundaryColor};
		stroke-width: ${boundaryWidth};
		stroke-dasharray: 6 3;
	}
	.cynefinCliff {
		stroke: ${t.cliffColor};
		stroke-width: ${cliffWidth};
	}
	.cynefinConfusion {
		stroke: ${t.boundaryColor};
		stroke-width: 1.5;
		stroke-dasharray: 4 2;
	}
	.cynefinArrowLine {
		stroke: ${t.arrowColor};
		stroke-width: ${arrowWidth};
		fill: none;
	}
	.cynefinArrowHead {
		fill: ${t.arrowColor};
		stroke: none;
	}
	.cynefinArrowLabel {
		font-size: ${subtitleFontSize}px;
		fill: ${t.textColor};
	}
	.cynefinArrowLabelBg {
		stroke: none;
	}
	.cynefinTitle {
		font-size: ${titleFontSize}px;
		font-weight: bold;
		fill: ${t.labelColor};
	}
	`;
};

export default styles;
