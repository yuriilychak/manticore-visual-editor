import { CanvasFontStringBuilder } from './CanvasFontStringBuilder';
import type {
  FontReference,
  AdaptedPath,
  Canvas2DContext,
  CanvasFontStyle,
  FontBaselines,
  FontBaselinesFromCanvas,
  LetterSize,
  MeasureTextConfig,
  PathCommand,
  VariationCssProps
} from './types';

const MEASURE_CANVAS_SIZE = 256;
const BASELINE_CANVAS_SIZE = 1000;
let measureCanvas: OffscreenCanvas;
let baselineCanvas: OffscreenCanvas;

/**
 * Extract CSS font properties from variation settings.
 * Maps registered axes (wght, ital, slnt, wdth) to standard CSS properties,
 * which work reliably in ctx.font across all browsers supporting variable fonts.
 * Non-registered axes are returned in remainingSettings for ctx.fontVariationSettings.
 */
export function variationSettingsToCssProps(settings: Record<string, number> | undefined): VariationCssProps {
  if (!settings || Object.keys(settings).length === 0) {
    return { remainingSettings: {} };
  }

  const result: VariationCssProps = { remainingSettings: {} };

  for (const [tag, value] of Object.entries(settings)) {
    switch (tag) {
      case 'wght':
        result.fontWeight = Math.round(value);
        break;
      case 'ital':
        if (value === 1) {
          result.fontStyle = 'italic';
        }
        break;
      case 'slnt':
        // slnt only applies if ital didn't already set fontStyle, and only when non-zero
        if (!result.fontStyle && value !== 0) {
          result.fontStyle = 'oblique';
        }
        break;
      case 'wdth':
        result.fontStretch = `${value}%`;
        break;
      default:
        result.remainingSettings[tag] = value;
        break;
    }
  }

  return result;
}

/**
 * Apply font variation settings and fontStretch to a canvas context.
 * - fontStretch: Chrome 99+ (for wdth axis via CSS property)
 * - fontVariationSettings: Chrome 117+ (all axes including wdth, wght etc.)
 *
 * Registered axes (wght, ital) are ALSO handled via ctx.font shorthand
 * for cross-browser compatibility. This function provides additional
 * coverage on Chrome 117+ and handles non-registered custom axes.
 */
export function applyCanvasVariationSettings(
  ctx: Canvas2DContext,
  settings: Record<string, number>,
  fontStretch?: string
): void {
  // fontStretch (Chrome 99+)
  if (fontStretch && 'fontStretch' in ctx) {
    (ctx as any).fontStretch = fontStretch;
  }

  // fontVariationSettings (Chrome 117+), all variation axes
  if ('fontVariationSettings' in ctx) {
    const cssValue = Object.entries(settings)
      .map(([tag, val]) => `"${tag}" ${val}`)
      .join(', ');
    (ctx as any).fontVariationSettings = cssValue || 'normal';
  }
}

export function measureTextSize(letter: string, config: MeasureTextConfig): LetterSize {
  if (!measureCanvas) {
    measureCanvas = new OffscreenCanvas(MEASURE_CANVAS_SIZE, MEASURE_CANVAS_SIZE);
  }

  const ctx = measureCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Get context 2d failed.');
  }

  ctx.font = new CanvasFontStringBuilder(config).build();

  // Apply non-registered variation axes + fontStretch
  // Always call to reset previous settings when variationSettings is undefined
  applyCanvasVariationSettings(ctx, config.variationSettings ?? {}, config.fontStretch);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const primaryMetrics = ctx.measureText(letter);

  if (typeof primaryMetrics.actualBoundingBoxLeft === 'undefined') {
    const fallbackSize =
      typeof config.fontSize === 'number' ? config.fontSize : parseInt(String(config.fontSize || 14), 10);

    return {
      letter,
      width: Math.ceil(primaryMetrics.width),
      height: fallbackSize,
      fontWidth: Math.ceil(primaryMetrics.width),
      fontHeight: fallbackSize,
      trimOffsetTop: 0,
      trimOffsetLeft: 0
    };
  }

  const {
    actualBoundingBoxLeft: left,
    actualBoundingBoxRight: right,
    actualBoundingBoxAscent: ascent,
    actualBoundingBoxDescent: descent,
    width: textWidth
  } = primaryMetrics;

  const trimOffsetLeft = Math.ceil(left);
  const trimOffsetTop = Math.ceil(ascent);
  const width = trimOffsetLeft + Math.ceil(right);
  const height = Math.ceil(descent) + Math.ceil(ascent);
  const fontWidth = textWidth;
  const fontHeight = height;

  return {
    letter,
    width,
    height,
    fontWidth,
    fontHeight,
    trimOffsetTop,
    trimOffsetLeft
  };
}

/** Measure browser text-baseline offsets for a font. */
export function getFontBaselinesFromCanvas(text: string, styleConfig: CanvasFontStyle): FontBaselinesFromCanvas {
  if (!baselineCanvas) baselineCanvas = new OffscreenCanvas(BASELINE_CANVAS_SIZE, BASELINE_CANVAS_SIZE);
  const context = baselineCanvas.getContext('2d');
  if (!context) throw new Error('Failed to get 2D context from canvas');

  const testText = (!text || text.trim() === '' ? 'Ag' : text).substring(0, 20);
  baselineCanvas.width = BASELINE_CANVAS_SIZE;
  baselineCanvas.height = BASELINE_CANVAS_SIZE;
  context.font = new CanvasFontStringBuilder(styleConfig).build();
  context.textAlign = 'left';

  context.textBaseline = 'middle';
  const middle = context.measureText(testText);
  context.textBaseline = 'hanging';
  const hanging = context.measureText(testText);
  context.textBaseline = 'top';
  const top = context.measureText(testText);
  context.textBaseline = 'alphabetic';
  const alphabetic = context.measureText(testText);
  context.textBaseline = 'ideographic';
  const ideographic = context.measureText(testText);
  context.textBaseline = 'bottom';
  const bottom = context.measureText(testText);

  return {
    middle: 0,
    hanging: hanging.actualBoundingBoxAscent - middle.actualBoundingBoxAscent,
    top: top.actualBoundingBoxAscent - middle.actualBoundingBoxAscent,
    alphabetic: middle.actualBoundingBoxDescent - alphabetic.actualBoundingBoxDescent,
    ideographic: middle.actualBoundingBoxDescent - ideographic.actualBoundingBoxDescent,
    bottom: middle.actualBoundingBoxDescent - bottom.actualBoundingBoxDescent,
    lineHeight: Math.max(
      1,
      Math.max(
        middle.actualBoundingBoxAscent + middle.actualBoundingBoxDescent,
        alphabetic.actualBoundingBoxAscent + alphabetic.actualBoundingBoxDescent
      ) / styleConfig.fontSize
    )
  };
}

export function getFontBaselinesFromMetrics(font: FontReference, fontSize: number): FontBaselines {
  const scale = fontSize / font.unitsPerEm;

  // Get key font metrics
  const ascender = font.ascender * scale;
  const descender = font.descender * scale;
  const lineGap = (font.tables.hhea?.lineGap || 0) * scale;

  // Calculate total height and middle baseline position
  const totalHeight = ascender - descender;
  const middleY = totalHeight / 2; // middle baseline position relative to alphabetic

  // Calculate baseline offsets relative to middle based on Canvas coordinate system
  // Upward is negative, downward is positive
  const baselines = {
    // middle baseline: vertical center of the font, used as reference point
    middle: 0,

    // hanging baseline: offset upward, negative value
    hanging: -(ascender - middleY),

    // top baseline: offset upward, negative value
    top: -(ascender - middleY),

    // alphabetic baseline: below middle, positive value
    alphabetic: middleY,

    // ideographic baseline: offset downward, positive value
    ideographic: middleY - descender,

    // bottom baseline: offset downward, positive value
    bottom: middleY - descender,

    // line height: total height including line spacing
    lineHeight: Math.max(1, (totalHeight + lineGap) / fontSize)
  };

  return baselines;
}

export function ctxDoPath(ctx: Canvas2DContext, commands: PathCommand[]) {
  ctx.beginPath();
  for (let i = 0; i < commands.length; i += 1) {
    const cmd = commands[i];
    if (cmd.type === 'M') {
      ctx.moveTo(cmd.x, cmd.y);
    } else if (cmd.type === 'L') {
      ctx.lineTo(cmd.x, cmd.y);
    } else if (cmd.type === 'C') {
      ctx.bezierCurveTo(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.x, cmd.y);
    } else if (cmd.type === 'Q') {
      ctx.quadraticCurveTo(cmd.x1, cmd.y1, cmd.x, cmd.y);
    } else if (cmd.type === 'Z') {
      ctx.closePath();
    }
  }
}

/**
 * Snap code adapted from: https://opentype.js.org/
 */
export function pathDoSharp(path: AdaptedPath, snapStrength = 80, snapDistance = 1, snapX = 0, snapY = 0) {
  const strength = snapStrength / 100.0;

  function sharp(value: number, offset: number) {
    const shifted = value + offset;
    return shifted * (1 - strength) + strength * Math.round(shifted / snapDistance) * snapDistance - offset;
  }

  for (const cmd of path.commands) {
    switch (cmd.type) {
      case 'M':
      case 'L':
        cmd.x = sharp(cmd.x, snapX);
        cmd.y = sharp(cmd.y, snapY);
        break;
      case 'Q':
        cmd.x = sharp(cmd.x, snapX);
        cmd.y = sharp(cmd.y, snapY);
        cmd.x1 = sharp(cmd.x1, snapX);
        cmd.y1 = sharp(cmd.y1, snapY);
        break;
      case 'C':
        cmd.x = sharp(cmd.x, snapX);
        cmd.y = sharp(cmd.y, snapY);
        cmd.x1 = sharp(cmd.x1, snapX);
        cmd.y1 = sharp(cmd.y1, snapY);
        cmd.x2 = sharp(cmd.x2, snapX);
        cmd.y2 = sharp(cmd.y2, snapY);
        break;
      case 'Z':
        continue;
    }
  }
}
