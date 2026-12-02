import type { SVGGroup } from '../../../../diagram-api/types.js';
import type {
  BoundingRect,
  ChartComponent,
  Dimension,
  DrawableElem,
  Point,
  XYChartConfig,
  XYChartData,
  XYChartThemeConfig,
} from '../interfaces.js';
import type { TextDimensionCalculator } from '../textDimensionCalculator.js';
import { TextDimensionCalculatorWithFont } from '../textDimensionCalculator.js';
import { estimateMaxWrappedLineWidth, wrapXYChartTextLines } from '../xyChartTextLayout.js';

const TITLE_EDGE_MARGIN = 16;

export class ChartTitle implements ChartComponent {
  private boundingRect: BoundingRect;
  private showChartTitle: boolean;
  private titleWidth = 0;
  private wrappedLines: string[] = [];
  private lineHeight = 0;
  constructor(
    private textDimensionCalculator: TextDimensionCalculator,
    private chartConfig: XYChartConfig,
    private chartData: XYChartData,
    private chartThemeConfig: XYChartThemeConfig
  ) {
    this.boundingRect = {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    };
    this.showChartTitle = false;
  }
  setBoundingBoxXY(point: Point): void {
    this.boundingRect.x = point.x;
    this.boundingRect.y = point.y;
  }
  calculateSpace(availableSpace: Dimension): Dimension {
    this.wrappedLines = [];
    this.showChartTitle = false;
    this.boundingRect.width = 0;
    this.boundingRect.height = 0;

    if (!this.chartConfig.showTitle || !this.chartData.title) {
      return { width: 0, height: 0 };
    }

    const titleDimension = this.textDimensionCalculator.getMaxDimension(
      [this.chartData.title],
      this.chartConfig.titleFontSize
    );
    const maxAllowedTitleW = Math.max(1, availableSpace.width - TITLE_EDGE_MARGIN);
    const singleLineHeight = titleDimension.height || this.chartConfig.titleFontSize;
    let lines = [this.chartData.title];
    let effectiveW = titleDimension.width;
    let lineStep = singleLineHeight;
    let contentHeight = singleLineHeight;

    if (titleDimension.width > maxAllowedTitleW) {
      const candidateLines = wrapXYChartTextLines(
        this.chartData.title,
        titleDimension.width,
        maxAllowedTitleW
      );
      if (candidateLines.length > 1) {
        const candidateLineStep = Math.max(
          singleLineHeight,
          Math.round(this.chartConfig.titleFontSize * 1.25)
        );
        const candidateHeight = (candidateLines.length - 1) * candidateLineStep + singleLineHeight;
        if (candidateHeight + 2 * this.chartConfig.titlePadding <= availableSpace.height) {
          lines = candidateLines;
          lineStep = candidateLineStep;
          contentHeight = candidateHeight;
          const measuredWrappedW = this.textDimensionCalculator.getMaxDimension(
            candidateLines,
            this.chartConfig.titleFontSize
          ).width;
          effectiveW =
            Number.isFinite(measuredWrappedW) && measuredWrappedW > 0
              ? measuredWrappedW
              : estimateMaxWrappedLineWidth(
                  this.chartData.title,
                  titleDimension.width,
                  candidateLines
                );
        }
      }
    }

    const widthRequired = Math.max(effectiveW, availableSpace.width);
    const heightRequired = contentHeight + 2 * this.chartConfig.titlePadding;
    if (heightRequired <= availableSpace.height) {
      this.boundingRect.width = widthRequired;
      this.boundingRect.height = heightRequired;
      this.titleWidth = lines.length > 1 ? this.chartConfig.width : effectiveW;
      this.wrappedLines = lines;
      this.lineHeight = lineStep;
      this.showChartTitle = true;
    }

    return {
      width: this.boundingRect.width,
      height: this.boundingRect.height,
    };
  }
  /**
   * Centre the title over [start, end], shifted as needed to keep it inside the chart.
   * The title has its own row above the plot and legend, so it may use the full chart width.
   */
  alignTo(start: number, end: number): void {
    const halfWidth = Math.min(this.titleWidth, this.chartConfig.width) / 2;
    const center = Math.min(
      Math.max((start + end) / 2, halfWidth),
      this.chartConfig.width - halfWidth
    );
    this.boundingRect.x = center - halfWidth;
    this.boundingRect.width = halfWidth * 2;
  }
  getDrawableElements(): DrawableElem[] {
    const drawableElem: DrawableElem[] = [];
    if (this.showChartTitle) {
      const cx = this.boundingRect.x + this.boundingRect.width / 2;
      const cy = this.boundingRect.y + this.boundingRect.height / 2;
      const isWrapped = this.wrappedLines.length > 1;
      drawableElem.push({
        groupTexts: ['chart-title'],
        type: 'text',
        data: [
          {
            fontSize: this.chartConfig.titleFontSize,
            text: this.chartData.title,
            verticalPos: 'middle',
            horizontalPos: 'center',
            x: cx,
            y: cy,
            fill: this.chartThemeConfig.titleColor,
            rotation: 0,
            ...(isWrapped
              ? {
                  lines: this.wrappedLines,
                  lineHeight: this.lineHeight || Math.round(this.chartConfig.titleFontSize * 1.25),
                }
              : {}),
          },
        ],
      });
    }
    return drawableElem;
  }
}

export function getChartTitleComponent(
  chartConfig: XYChartConfig,
  chartData: XYChartData,
  chartThemeConfig: XYChartThemeConfig,
  tmpSVGGroup: SVGGroup
): ChartTitle {
  const textDimensionCalculator = new TextDimensionCalculatorWithFont(tmpSVGGroup);
  return new ChartTitle(textDimensionCalculator, chartConfig, chartData, chartThemeConfig);
}
