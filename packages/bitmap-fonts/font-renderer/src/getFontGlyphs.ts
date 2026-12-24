import {
  type GlyphInfo,
  type GlyphItem,
  type GlyphRenderConfig,
  applyInnerShadow,
  applyShadow,
  applyStrokeType2,
  computeLayout,
  createCanvas2D,
  finalizeTwoPassRender,
  prepareTwoPassRender,
  renderSingleGlyph,
  setupStrokeContext,
  trimGlyphs,
} from './glyphRenderHelper.js'

export type { GlyphItem, GlyphInfo }
export type Config = GlyphRenderConfig

export default function getFontGlyphs(
  text: string[],
  config: Config,
  { start = 0, end = text.length, rawCells = false } = {},
) {
  const { stroke, shadow, innerShadow } = config
  const layout = computeLayout(text.length, config)
  const { lineWidth, itemWidth, itemHeight, padding, columnNum, lineNum } =
    layout

  let { canvas, ctx } = createCanvas2D()

  canvas.width = (itemWidth + padding * 2) * columnNum
  canvas.height = (itemHeight + padding * 2) * lineNum
  const map = new Map<string, GlyphItem>()

  // Workers need the original fill grid, before trimming or copying into
  // a display canvas. Keep every cell at its normal antialiasing origin.
  if (rawCells) {
    if (stroke || shadow || innerShadow || config.noTrim)
      throw new Error('Raw text cells require a basic fill')
    const width = itemWidth + padding * 2
    const height = itemHeight + padding * 2
    for (let i = start; i < end; i++) {
      // With no stroke, renderSingleGlyph never touches the stroke context.
      renderSingleGlyph(i, text[i], ctx, ctx, map, config, layout)
      const glyph = map.get(text[i])!
      if (!glyph.width || !glyph.height) continue
      glyph.canvasX = (i % columnNum) * width
      glyph.canvasY = Math.floor(i / columnNum) * height
      glyph.width = width
      glyph.height = height
      glyph.trimOffsetLeft += layout.addX + padding
      glyph.trimOffsetTop += layout.addY + padding
    }
    return { canvas, glyphs: map }
  }

  const { canvas: strokeCanvas, ctx: strokeCtx } = createCanvas2D()
  strokeCanvas.width = canvas.width
  strokeCanvas.height = canvas.height

  setupStrokeContext(ctx, strokeCtx, stroke, lineWidth)

  const hasStroke = !!(stroke && lineWidth)

  if (innerShadow && hasStroke) {
    // Two-pass rendering so stroke appears above inner shadow:
    // 1. Render fill-only → apply inner shadow
    // 2. Render fill+stroke → extract stroke-only → draw on top
    const fillOnlyConfig: Config = { ...config, stroke: undefined }
    for (let i = start; i < end; i++) {
      renderSingleGlyph(i, text[i], ctx, strokeCtx, map, fillOnlyConfig, layout)
    }

    const twoPass = prepareTwoPassRender(
      canvas,
      innerShadow,
      stroke!,
      lineWidth,
    )
    for (let i = start; i < end; i++) {
      renderSingleGlyph(
        i,
        text[i],
        twoPass.fullCtx,
        twoPass.fullStrokeCtx,
        twoPass.tempMap,
        config,
        layout,
      )
    }
    finalizeTwoPassRender(ctx, twoPass, stroke!, lineWidth)
  } else {
    for (let i = start; i < end; i++) {
      renderSingleGlyph(i, text[i], ctx, strokeCtx, map, config, layout)
    }
    applyStrokeType2(ctx, strokeCanvas, stroke, lineWidth)
    if (innerShadow) {
      applyInnerShadow(canvas, innerShadow)
    }
  }

  if (shadow) {
    const result = applyShadow(canvas, strokeCanvas, strokeCtx, shadow)
    canvas = result.canvas
    ctx = result.ctx
  }

  trimGlyphs(text, map, ctx, layout, start, end, !config.noTrim)

  // Copy to a clean canvas without willReadFrequently
  // to ensure Safari compatibility when used as drawImage source
  const cleanCanvas = new OffscreenCanvas(canvas.width, canvas.height)
  const cleanCtx = cleanCanvas.getContext('2d')
  if (cleanCtx) {
    cleanCtx.drawImage(canvas, 0, 0)
  }

  return {
    canvas: cleanCanvas,
    glyphs: map,
  }
}
