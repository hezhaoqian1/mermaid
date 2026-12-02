import type {
  BoundingRect,
  Dimension,
  DrawableElem,
  Point,
  XYChartAxisConfig,
  XYChartAxisThemeConfig,
} from '../../interfaces.js';
import type { TextDimensionCalculator } from '../../textDimensionCalculator.js';
import {
  computeBottomAxisLabelPlan,
  estimateMaxWrappedLineWidth,
  wrapXYChartTextLines,
} from '../../xyChartTextLayout.js';
import type { Axis, AxisPosition } from './index.js';

const BAR_WIDTH_TO_TICK_WIDTH_RATIO = 0.7;
const MAX_OUTER_PADDING_PERCENT_FOR_WRT_LABEL = 0.2;
const PREFERRED_LEFT_CATEGORY_WIDTH_RATIO = 0.56;
const MIN_PREFERRED_LEFT_CATEGORY_WIDTH = 120;

export abstract class BaseAxis implements Axis {
  protected boundingRect: BoundingRect = { x: 0, y: 0, width: 0, height: 0 };
  protected axisPosition: AxisPosition = 'left';
  private range: [number, number];
  protected showTitle = false;
  protected showLabel = false;
  protected showTick = false;
  protected showAxisLine = false;
  protected outerPadding = 0;
  protected titleTextHeight = 0;
  protected labelTextHeight = 0;
  protected normalizedLabelRotationInRad = 0;
  protected plotLeftX = 0;
  protected autoRotated = false;
  protected effectiveRotationDeg = 0;
  protected wrappedLeftLabels: string[][] = [];
  protected leftLineHeight = 0;

  constructor(
    protected axisConfig: XYChartAxisConfig,
    protected title: string,
    protected textDimensionCalculator: TextDimensionCalculator,
    protected axisThemeConfig: XYChartAxisThemeConfig
  ) {
    this.range = [0, 10];
    this.boundingRect = { x: 0, y: 0, width: 0, height: 0 };
    this.axisPosition = 'left';
    this.normalizedLabelRotationInRad =
      this.axisConfig.labelRotation >= -90 && this.axisConfig.labelRotation <= 90
        ? (this.axisConfig.labelRotation * Math.PI) / 180
        : 0;
  }

  setRange(range: [number, number]): void {
    this.range = range;
    if (this.axisPosition === 'left' || this.axisPosition === 'right') {
      this.boundingRect.height = range[1] - range[0];
    } else {
      this.boundingRect.width = range[1] - range[0];
    }
    this.recalculateScale();
  }

  getRange(): [number, number] {
    return [this.range[0] + this.outerPadding, this.range[1] - this.outerPadding];
  }

  setAxisPosition(axisPosition: AxisPosition): void {
    this.axisPosition = axisPosition;
    this.setRange(this.range);
  }

  abstract getScaleValue(value: number | string): number;

  abstract recalculateScale(): void;

  abstract getTickValues(): (string | number)[];

  setPlotLeftX(leftX: number): void {
    this.plotLeftX = Number.isFinite(leftX) && leftX >= 0 ? leftX : 0;
  }

  getTickDistance(): number {
    const ticks = this.getTickValues();
    if (ticks.length === 0) {
      return 0;
    }
    const range = this.getRange();
    return Math.abs(range[0] - range[1]) / ticks.length;
  }

  getAxisOuterPadding(): number {
    return this.outerPadding;
  }

  private getLabelDimensions(tickStrings: string[]): Dimension[] {
    if (tickStrings.length === 0) {
      return [];
    }
    if (typeof this.textDimensionCalculator.getDimensions === 'function') {
      return this.textDimensionCalculator.getDimensions(tickStrings, this.axisConfig.labelFontSize);
    }
    return tickStrings.map((t) =>
      this.textDimensionCalculator.getMaxDimension([t], this.axisConfig.labelFontSize)
    );
  }

  private getLabelDimension(): Dimension {
    return this.textDimensionCalculator.getMaxDimension(
      this.getTickValues().map((tick) => tick.toString()),
      this.axisConfig.labelFontSize
    );
  }

  recalculateOuterPaddingToDrawBar(): void {
    if (BAR_WIDTH_TO_TICK_WIDTH_RATIO * this.getTickDistance() > this.outerPadding * 2) {
      this.outerPadding = Math.floor((BAR_WIDTH_TO_TICK_WIDTH_RATIO * this.getTickDistance()) / 2);
    }
    this.recalculateScale();
  }

  private calculateSpaceIfDrawnHorizontally(availableSpace: Dimension) {
    this.showAxisLine = false;
    this.showLabel = false;
    this.showTick = false;
    this.showTitle = false;
    this.autoRotated = false;
    this.effectiveRotationDeg = (this.normalizedLabelRotationInRad * 180) / Math.PI;
    let availableHeight = availableSpace.height;
    if (this.axisConfig.showAxisLine && availableHeight > this.axisConfig.axisLineWidth) {
      availableHeight -= this.axisConfig.axisLineWidth;
      this.showAxisLine = true;
    }
    if (this.axisConfig.showLabel) {
      const tickStrings = this.getTickValues().map((tick) => tick.toString());
      const tickDims = this.getLabelDimensions(tickStrings);
      let maxW = 0;
      let maxH = 0;
      for (const dim of tickDims) {
        if (dim.width > maxW) {
          maxW = dim.width;
        }
        if (dim.height > maxH) {
          maxH = dim.height;
        }
      }
      const spaceRequired: Dimension = { width: maxW, height: maxH };
      const maxPadding = MAX_OUTER_PADDING_PERCENT_FOR_WRT_LABEL * availableSpace.width;
      const baseOuterPadding = Math.min(spaceRequired.width / 2, maxPadding);
      this.outerPadding = baseOuterPadding;

      let heightRequired = spaceRequired.height;
      if (this.axisPosition === 'bottom' && this.normalizedLabelRotationInRad !== 0) {
        heightRequired = Math.max(
          heightRequired,
          Math.abs(Math.sin(this.normalizedLabelRotationInRad) * spaceRequired.width) +
            Math.abs(Math.cos(this.normalizedLabelRotationInRad) * spaceRequired.height)
        );
      } else if (this.axisPosition === 'bottom' && this.normalizedLabelRotationInRad === 0) {
        const plan = computeBottomAxisLabelPlan({
          tickWidths: tickDims.map((d) => d.width),
          labelHeight: spaceRequired.height || this.axisConfig.labelFontSize,
          axisWidth: availableSpace.width,
          plotLeftX: this.plotLeftX,
          baseOuterPadding,
          userRotationDeg: 0,
        });
        if (plan.autoRotated) {
          const rotatedTotalHeight = plan.requiredHeight + this.axisConfig.labelPadding * 2;
          if (rotatedTotalHeight <= availableHeight) {
            this.autoRotated = true;
            this.effectiveRotationDeg = plan.rotationDeg;
            this.outerPadding = plan.outerPadding;
            heightRequired = plan.requiredHeight;
          } else if (plan.rotationDeg < -35) {
            // Try gentler -35 deg tilt if steeper tilt exceeds available height.
            const angle35Rad = (35 * Math.PI) / 180;
            const labelHeight = spaceRequired.height || this.axisConfig.labelFontSize;
            const heightAt35 = Math.ceil(
              spaceRequired.width * Math.sin(angle35Rad) + labelHeight * Math.cos(angle35Rad)
            );
            if (heightAt35 + this.axisConfig.labelPadding * 2 <= availableHeight) {
              const firstWidth = tickDims[0]?.width ?? spaceRequired.width;
              const neededOuter = Math.max(
                0,
                Math.ceil(firstWidth * Math.cos(angle35Rad) + 8 - this.plotLeftX)
              );
              this.autoRotated = true;
              this.effectiveRotationDeg = -35;
              this.outerPadding = Math.min(
                Math.max(baseOuterPadding, neededOuter),
                Math.floor(availableSpace.width * 0.25)
              );
              heightRequired = heightAt35;
            }
          }
        }
      }
      heightRequired += this.axisConfig.labelPadding * 2;

      this.labelTextHeight = spaceRequired.height;
      if (heightRequired <= availableHeight) {
        availableHeight -= heightRequired;
        this.showLabel = true;
      }
    }
    if (this.axisConfig.showTick && availableHeight >= this.axisConfig.tickLength) {
      this.showTick = true;
      availableHeight -= this.axisConfig.tickLength;
    }
    if (this.axisConfig.showTitle && this.title) {
      const spaceRequired = this.textDimensionCalculator.getMaxDimension(
        [this.title],
        this.axisConfig.titleFontSize
      );
      const heightRequired = spaceRequired.height + this.axisConfig.titlePadding * 2;
      this.titleTextHeight = spaceRequired.height;
      if (heightRequired <= availableHeight) {
        availableHeight -= heightRequired;
        this.showTitle = true;
      }
    }
    this.boundingRect.width = availableSpace.width;
    this.boundingRect.height = availableSpace.height - availableHeight;
  }

  private calculateSpaceIfDrawnVertical(availableSpace: Dimension) {
    this.showAxisLine = false;
    this.showLabel = false;
    this.showTick = false;
    this.showTitle = false;
    this.wrappedLeftLabels = [];
    this.leftLineHeight = 0;
    let availableWidth = availableSpace.width;
    if (this.axisConfig.showAxisLine && availableWidth > this.axisConfig.axisLineWidth) {
      availableWidth -= this.axisConfig.axisLineWidth;
      this.showAxisLine = true;
    }
    if (this.axisConfig.showLabel) {
      const ticks = this.getTickValues();
      const tickStrings = ticks.map((tick) => tick.toString());
      const tickDims = this.getLabelDimensions(tickStrings);
      let maxW = 0;
      let maxH = 0;
      for (const dim of tickDims) {
        if (dim.width > maxW) {
          maxW = dim.width;
        }
        if (dim.height > maxH) {
          maxH = dim.height;
        }
      }
      const spaceRequired: Dimension = { width: maxW, height: maxH };
      const maxPadding = MAX_OUTER_PADDING_PERCENT_FOR_WRT_LABEL * availableSpace.height;
      let effectiveLabelW = spaceRequired.width;
      let effectiveOuterHalfH = spaceRequired.height / 2;

      const tickReserve = this.axisConfig.showTick ? this.axisConfig.tickLength : 0;
      const titleReserve =
        this.axisConfig.showTitle && this.title
          ? this.axisConfig.titleFontSize + this.axisConfig.titlePadding * 2
          : 0;
      const maxFitLabelW = Math.max(
        40,
        availableWidth - tickReserve - titleReserve - this.axisConfig.labelPadding * 2
      );
      const isCategoryAxis = ticks.length > 0 && ticks.every((t) => typeof t === 'string');
      const wrapLimit = isCategoryAxis
        ? Math.min(
            maxFitLabelW,
            Math.max(
              MIN_PREFERRED_LEFT_CATEGORY_WIDTH,
              Math.floor(availableSpace.width * PREFERRED_LEFT_CATEGORY_WIDTH_RATIO)
            )
          )
        : maxFitLabelW;

      if (spaceRequired.width > wrapLimit && tickStrings.length > 0) {
        const candidateWrapped = tickStrings.map((str, i) => {
          const w = tickDims[i]?.width ?? spaceRequired.width;
          return w > wrapLimit ? wrapXYChartTextLines(str, w, wrapLimit) : [str];
        });
        const maxLines = candidateWrapped.reduce((acc, lines) => Math.max(acc, lines.length), 1);
        if (maxLines > 1) {
          const lineStep = Math.max(
            spaceRequired.height || this.axisConfig.labelFontSize,
            Math.round(this.axisConfig.labelFontSize * 1.25)
          );
          const bandHeight = availableSpace.height / tickStrings.length;
          const mustWrapToFit =
            spaceRequired.width + this.axisConfig.labelPadding * 2 > availableWidth;
          if (mustWrapToFit || maxLines * lineStep <= bandHeight - 4) {
            const allLines: string[] = [];
            for (const lines of candidateWrapped) {
              allLines.push(...lines);
            }
            const measuredWrappedW = this.textDimensionCalculator.getMaxDimension(
              allLines,
              this.axisConfig.labelFontSize
            ).width;
            let estimatedMaxW = 0;
            for (const [i, lines] of candidateWrapped.entries()) {
              const estimated = estimateMaxWrappedLineWidth(
                tickStrings[i],
                tickDims[i]?.width ?? spaceRequired.width,
                lines
              );
              if (estimated > estimatedMaxW) {
                estimatedMaxW = estimated;
              }
            }
            effectiveLabelW =
              Number.isFinite(measuredWrappedW) && measuredWrappedW > 0
                ? measuredWrappedW
                : estimatedMaxW;
            const maxBlockHeight =
              (maxLines - 1) * lineStep + (spaceRequired.height || this.axisConfig.labelFontSize);
            effectiveOuterHalfH = Math.max(effectiveOuterHalfH, maxBlockHeight / 2);
            this.wrappedLeftLabels = candidateWrapped;
            this.leftLineHeight = lineStep;
          }
        }
      }

      this.outerPadding = Math.min(effectiveOuterHalfH, maxPadding);
      const widthRequired = effectiveLabelW + this.axisConfig.labelPadding * 2;
      if (widthRequired <= availableWidth) {
        availableWidth -= widthRequired;
        this.showLabel = true;
      } else if (
        this.wrappedLeftLabels.length > 0 &&
        availableWidth > this.axisConfig.labelPadding * 2
      ) {
        availableWidth = 0;
        this.showLabel = true;
      }
    }
    if (this.axisConfig.showTick && availableWidth >= this.axisConfig.tickLength) {
      this.showTick = true;
      availableWidth -= this.axisConfig.tickLength;
    }
    if (this.axisConfig.showTitle && this.title) {
      const spaceRequired = this.textDimensionCalculator.getMaxDimension(
        [this.title],
        this.axisConfig.titleFontSize
      );
      const widthRequired = spaceRequired.height + this.axisConfig.titlePadding * 2;
      this.titleTextHeight = spaceRequired.height;
      if (widthRequired <= availableWidth) {
        availableWidth -= widthRequired;
        this.showTitle = true;
      }
    }
    this.boundingRect.width = availableSpace.width - availableWidth;
    this.boundingRect.height = availableSpace.height;
  }

  calculateSpace(availableSpace: Dimension): Dimension {
    if (this.axisPosition === 'left' || this.axisPosition === 'right') {
      this.calculateSpaceIfDrawnVertical(availableSpace);
    } else {
      this.calculateSpaceIfDrawnHorizontally(availableSpace);
    }
    this.recalculateScale();
    return {
      width: this.boundingRect.width,
      height: this.boundingRect.height,
    };
  }

  setBoundingBoxXY(point: Point): void {
    this.boundingRect.x = point.x;
    this.boundingRect.y = point.y;
  }

  private calculateOffsetByRotation(reference: 'width' | 'height'): number {
    const rotation = this.normalizedLabelRotationInRad;
    if (rotation === 0) {
      return 0;
    }

    return (Math.sin(rotation) * this.getLabelDimension()[reference]) / 2;
  }

  private getDrawableElementsForLeftAxis(): DrawableElem[] {
    const drawableElement: DrawableElem[] = [];
    if (this.showAxisLine) {
      const x = this.boundingRect.x + this.boundingRect.width - this.axisConfig.axisLineWidth / 2;
      drawableElement.push({
        type: 'path',
        groupTexts: ['left-axis', 'axisl-line'],
        data: [
          {
            path: `M ${x},${this.boundingRect.y} L ${x},${
              this.boundingRect.y + this.boundingRect.height
            } `,
            strokeFill: this.axisThemeConfig.axisLineColor,
            strokeWidth: this.axisConfig.axisLineWidth,
          },
        ],
      });
    }
    if (this.showLabel) {
      const labelX =
        this.boundingRect.x +
        this.boundingRect.width -
        (this.showLabel ? this.axisConfig.labelPadding : 0) -
        (this.showTick ? this.axisConfig.tickLength : 0) -
        (this.showAxisLine ? this.axisConfig.axisLineWidth : 0);
      drawableElement.push({
        type: 'text',
        groupTexts: ['left-axis', 'label'],
        data: this.getTickValues().map((tick, index) => {
          const wrapped = this.wrappedLeftLabels[index];
          return {
            text: tick.toString(),
            x: labelX,
            y: this.getScaleValue(tick),
            fill: this.axisThemeConfig.labelColor,
            fontSize: this.axisConfig.labelFontSize,
            rotation: 0,
            verticalPos: 'middle',
            horizontalPos: 'right',
            ...(wrapped && wrapped.length > 1
              ? {
                  lines: wrapped,
                  lineHeight:
                    this.leftLineHeight || Math.round(this.axisConfig.labelFontSize * 1.25),
                }
              : {}),
          };
        }),
      });
    }
    if (this.showTick) {
      const x =
        this.boundingRect.x +
        this.boundingRect.width -
        (this.showAxisLine ? this.axisConfig.axisLineWidth : 0);
      drawableElement.push({
        type: 'path',
        groupTexts: ['left-axis', 'ticks'],
        data: this.getTickValues().map((tick) => ({
          path: `M ${x},${this.getScaleValue(tick)} L ${
            x - this.axisConfig.tickLength
          },${this.getScaleValue(tick)}`,
          strokeFill: this.axisThemeConfig.tickColor,
          strokeWidth: this.axisConfig.tickWidth,
        })),
      });
    }
    if (this.showTitle) {
      drawableElement.push({
        type: 'text',
        groupTexts: ['left-axis', 'title'],
        data: [
          {
            text: this.title,
            x: this.boundingRect.x + this.axisConfig.titlePadding,
            y: this.boundingRect.y + this.boundingRect.height / 2,
            fill: this.axisThemeConfig.titleColor,
            fontSize: this.axisConfig.titleFontSize,
            rotation: 270,
            verticalPos: 'top',
            horizontalPos: 'center',
          },
        ],
      });
    }
    return drawableElement;
  }
  private getDrawableElementsForBottomAxis(): DrawableElem[] {
    const drawableElement: DrawableElem[] = [];
    if (this.showAxisLine) {
      const y = this.boundingRect.y + this.axisConfig.axisLineWidth / 2;
      drawableElement.push({
        type: 'path',
        groupTexts: ['bottom-axis', 'axis-line'],
        data: [
          {
            path: `M ${this.boundingRect.x},${y} L ${
              this.boundingRect.x + this.boundingRect.width
            },${y}`,
            strokeFill: this.axisThemeConfig.axisLineColor,
            strokeWidth: this.axisConfig.axisLineWidth,
          },
        ],
      });
    }
    if (this.showLabel) {
      const baseY =
        this.boundingRect.y +
        this.axisConfig.labelPadding +
        (this.showTick ? this.axisConfig.tickLength : 0) +
        (this.showAxisLine ? this.axisConfig.axisLineWidth : 0);
      if (this.autoRotated) {
        drawableElement.push({
          type: 'text',
          groupTexts: ['bottom-axis', 'label'],
          data: this.getTickValues().map((tick) => ({
            text: tick.toString(),
            x: this.getScaleValue(tick),
            y: baseY,
            fill: this.axisThemeConfig.labelColor,
            fontSize: this.axisConfig.labelFontSize,
            rotation: this.effectiveRotationDeg,
            verticalPos: 'top',
            horizontalPos: 'right',
          })),
        });
      } else {
        const rotationOffsetX = this.calculateOffsetByRotation('height');
        const rotationOffsetY = Math.abs(this.calculateOffsetByRotation('width'));
        drawableElement.push({
          type: 'text',
          groupTexts: ['bottom-axis', 'label'],
          data: this.getTickValues().map((tick) => ({
            text: tick.toString(),
            x: this.getScaleValue(tick) + rotationOffsetX,
            y: baseY + rotationOffsetY,
            fill: this.axisThemeConfig.labelColor,
            fontSize: this.axisConfig.labelFontSize,
            rotation: (this.normalizedLabelRotationInRad * 180) / Math.PI,
            verticalPos: 'top',
            horizontalPos: 'center',
          })),
        });
      }
    }
    if (this.showTick) {
      const y = this.boundingRect.y + (this.showAxisLine ? this.axisConfig.axisLineWidth : 0);
      drawableElement.push({
        type: 'path',
        groupTexts: ['bottom-axis', 'ticks'],
        data: this.getTickValues().map((tick) => ({
          path: `M ${this.getScaleValue(tick)},${y} L ${this.getScaleValue(tick)},${
            y + this.axisConfig.tickLength
          }`,
          strokeFill: this.axisThemeConfig.tickColor,
          strokeWidth: this.axisConfig.tickWidth,
        })),
      });
    }
    if (this.showTitle) {
      drawableElement.push({
        type: 'text',
        groupTexts: ['bottom-axis', 'title'],
        data: [
          {
            text: this.title,
            x: this.range[0] + (this.range[1] - this.range[0]) / 2,
            y:
              this.boundingRect.y +
              this.boundingRect.height -
              this.axisConfig.titlePadding -
              this.titleTextHeight,
            fill: this.axisThemeConfig.titleColor,
            fontSize: this.axisConfig.titleFontSize,
            rotation: 0,
            verticalPos: 'top',
            horizontalPos: 'center',
          },
        ],
      });
    }
    return drawableElement;
  }
  private getDrawableElementsForTopAxis(): DrawableElem[] {
    const drawableElement: DrawableElem[] = [];
    if (this.showAxisLine) {
      const y = this.boundingRect.y + this.boundingRect.height - this.axisConfig.axisLineWidth / 2;
      drawableElement.push({
        type: 'path',
        groupTexts: ['top-axis', 'axis-line'],
        data: [
          {
            path: `M ${this.boundingRect.x},${y} L ${
              this.boundingRect.x + this.boundingRect.width
            },${y}`,
            strokeFill: this.axisThemeConfig.axisLineColor,
            strokeWidth: this.axisConfig.axisLineWidth,
          },
        ],
      });
    }
    if (this.showLabel) {
      drawableElement.push({
        type: 'text',
        groupTexts: ['top-axis', 'label'],
        data: this.getTickValues().map((tick) => ({
          text: tick.toString(),
          x: this.getScaleValue(tick),
          y:
            this.boundingRect.y +
            (this.showTitle ? this.titleTextHeight + this.axisConfig.titlePadding * 2 : 0) +
            this.axisConfig.labelPadding,
          fill: this.axisThemeConfig.labelColor,
          fontSize: this.axisConfig.labelFontSize,
          rotation: 0,
          verticalPos: 'top',
          horizontalPos: 'center',
        })),
      });
    }
    if (this.showTick) {
      const y = this.boundingRect.y;
      drawableElement.push({
        type: 'path',
        groupTexts: ['top-axis', 'ticks'],
        data: this.getTickValues().map((tick) => ({
          path: `M ${this.getScaleValue(tick)},${
            y + this.boundingRect.height - (this.showAxisLine ? this.axisConfig.axisLineWidth : 0)
          } L ${this.getScaleValue(tick)},${
            y +
            this.boundingRect.height -
            this.axisConfig.tickLength -
            (this.showAxisLine ? this.axisConfig.axisLineWidth : 0)
          }`,
          strokeFill: this.axisThemeConfig.tickColor,
          strokeWidth: this.axisConfig.tickWidth,
        })),
      });
    }
    if (this.showTitle) {
      drawableElement.push({
        type: 'text',
        groupTexts: ['top-axis', 'title'],
        data: [
          {
            text: this.title,
            x: this.boundingRect.x + this.boundingRect.width / 2,
            y: this.boundingRect.y + this.axisConfig.titlePadding,
            fill: this.axisThemeConfig.titleColor,
            fontSize: this.axisConfig.titleFontSize,
            rotation: 0,
            verticalPos: 'top',
            horizontalPos: 'center',
          },
        ],
      });
    }
    return drawableElement;
  }

  getDrawableElements(): DrawableElem[] {
    if (this.axisPosition === 'left') {
      return this.getDrawableElementsForLeftAxis();
    }
    if (this.axisPosition === 'right') {
      throw Error('Drawing of right axis is not implemented');
    }
    if (this.axisPosition === 'bottom') {
      return this.getDrawableElementsForBottomAxis();
    }
    if (this.axisPosition === 'top') {
      return this.getDrawableElementsForTopAxis();
    }
    return [];
  }
}
