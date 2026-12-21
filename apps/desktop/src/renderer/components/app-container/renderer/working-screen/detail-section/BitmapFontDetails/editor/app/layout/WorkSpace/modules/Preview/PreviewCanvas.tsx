import { getGlyphBaseAdvance, selectBitmapFontLevel } from '@snowb/export-core'
import {
  FunctionComponent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import useDrag from 'src/app/hooks/useDrag'
import useWheel from 'src/app/hooks/useWheel'
import { zoomAtPoint } from 'src/app/hooks/zoomAtPoint'
import { darkBgPixel, lightBgPixel } from 'src/app/theme/bgPixel'
import { tintToCss } from 'src/file/export/packedTint'
import type { FontGlyphData, ImageGlyphData } from 'src/store/legend'
import {
  clearSelection,
  getGlyphForLetter,
  setPreviewTransform,
  setShowBaselines,
  useFontBaselines,
  useGlobalAdjustMetric,
  useGlyphDataVersion,
  useGlyphGroups,
  useImageGlyphs,
  useIsPacking,
  useIsRenderingGlyphs,
  useOutputFont,
  usePackCanvases,
  usePackFailed,
  usePadding,
  usePreviewText,
  usePreviewTransform,
  useShowBaselines,
} from 'src/store/legend'
import { scaleImageEffectStyle } from 'src/store/legend/imageGlyphEffects'
import { renderImageGlyphEffectsAsync } from 'src/store/legend/imageGlyphWorker'
import { styleStore$ } from 'src/store/legend/stores/styleStore'
import type { CanvasSource } from 'src/store/legend/types'
import { composeCanvas, type DrawCommand } from 'src/utils/canvasComposition'

import Box from '@mui/material/Box'
import CircularProgress from '@mui/material/CircularProgress'

import type { CombinedFontPreview } from '../MainView/useCombinedFontPreview'

import LetterList from './LetterList'

interface PreviewData {
  lines: number
  list: {
    x: number
    y: number
    width: number
    height: number
    letter: string
    next: string
    glyph: FontGlyphData | ImageGlyphData
  }[]
  xOffset: number
  yOffset: number
  width: number
  height: number
  /** Glyph size ratio used during layout calculation. */
  sizeRatio: number
}

// TODO: Consider extracting usePreviewData (data calculation logic) and
// usePreviewDraw (canvas drawing logic) hooks to reduce component size.
// Currently deferred due to tight coupling between canvas ref, multiple
// store subscriptions, and interdependent useEffect chains.
const PreviewCanvas: FunctionComponent<{ font: CombinedFontPreview | null; error: string | null; fontSize: number; isDarkBg: boolean }> = ({ font, error, fontSize, isDarkBg }) => {
  const outputFont = useOutputFont()
  const groups = useGlyphGroups()
  const imageGlyphs = useImageGlyphs()
  const effectiveFontSize = fontSize
  const effectiveLineHeight = outputFont.lineHeight / outputFont.size
  const sizeRatio = fontSize / outputFont.size
  const { middle, hanging, top, alphabetic, ideographic, bottom } =
    useFontBaselines()
  const padding = usePadding()
  const isPacking = useIsPacking()
  const isRenderingGlyphs = useIsRenderingGlyphs()
  const packFailed = usePackFailed()
  const globalAdjustMetric = useGlobalAdjustMetric()
  const packCanvases = usePackCanvases()
  const {
    scale: previewScale,
    offsetX: previewOffsetX,
    offsetY: previewOffsetY,
  } = usePreviewTransform()
  const previewText = usePreviewText()
  const imagePreviewLetters = [...new Set(imageGlyphs
    .filter((glyph) => glyph.selected && glyph.letter && !previewText.includes(glyph.letter))
    .map((glyph) => glyph.letter))]
  const displayText = imagePreviewLetters.length
    ? `${previewText}${previewText ? '\n' : ''}${imagePreviewLetters.join('')}`
    : previewText
  const selectedMipSize = useMemo(() => {
    if (!font) return null
    const level = selectBitmapFontLevel({
      version: 1,
      baseSize: outputFont.size,
      selection: 'nearest-logarithmic',
      atlas: '',
      levels: font.sizes.map((size) => ({ size, lineHeight: 0, file: '' })),
    }, fontSize * previewScale)
    return level.size
  }, [font, outputFont.size, fontSize, previewScale])
  const mipGlyphs = useMemo(() => selectedMipSize === null || !font ? null
    : new Map(font.levels[font.sizes.indexOf(selectedMipSize)].glyphList.map((glyph) => [glyph.letter, glyph])), [font, selectedMipSize])

  // Subscribe to glyph data version for reactivity (excludes position-only changes)
  const glyphDataVersion = useGlyphDataVersion()
  const [imageSources, setImageSources] = useState(new Map<string, ImageGlyphData>())
  const [imagesLoading, setImagesLoading] = useState(true)
  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => { if (!cancelled) setImagesLoading(true) })
    const style = scaleImageEffectStyle(styleStore$.style.get(), sizeRatio)
    const seen = new Set<string>()
    const selected = imageGlyphs.filter((glyph) => {
      if (!glyph.selected || !glyph.letter || !glyph.rawSource || seen.has(glyph.letter)) return false
      seen.add(glyph.letter)
      return true
    })
    void Promise.all(selected.map(async (glyph) => {
      const { canvas, padding: effectPadding } = await renderImageGlyphEffectsAsync(glyph.rawSource!, glyph.effectFlags, style, glyph.scale * sizeRatio)
      return [glyph.letter, {
        ...glyph,
        source: canvas,
        width: canvas.width / sizeRatio,
        height: canvas.height / sizeRatio,
        trimOffsetLeft: (Math.round(glyph.naturalTrimOffsetLeft * glyph.scale * sizeRatio) + effectPadding) / sizeRatio,
        trimOffsetTop: (Math.round(glyph.naturalTrimOffsetTop * glyph.scale * sizeRatio) + effectPadding) / sizeRatio,
      }] as const
    })).then((entries) => {
      if (!cancelled) setImageSources(new Map(entries))
    }).catch((reason: unknown) => {
      if (!cancelled) console.error('[Preview] Failed to render image glyphs:', reason)
    }).finally(() => {
      if (!cancelled) setImagesLoading(false)
    })
    return () => { cancelled = true }
  }, [imageGlyphs, sizeRatio, glyphDataVersion])
  const [compositionLoading, setCompositionLoading] = useState(true)
  const canCompose = Boolean(font) && !isPacking && !isRenderingGlyphs && !imagesLoading
  const isReady = canCompose && !compositionLoading
  const isLoading = !isReady && !packFailed && !error

  // Calculate min/max baselines
  const minBaseLine = Math.min(
    middle,
    hanging,
    top,
    alphabetic,
    ideographic,
    bottom,
  )
  const maxBaseLine = Math.max(
    middle,
    hanging,
    top,
    alphabetic,
    ideographic,
    bottom,
  )

  const isShowBaselines = useShowBaselines()

  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const domRef = useRef<HTMLDivElement>(null)

  // Use ref to avoid stale closures in drag/wheel callbacks
  const previewTransformRef = useRef({
    previewScale,
    previewOffsetX,
    previewOffsetY,
  })
  previewTransformRef.current = { previewScale, previewOffsetX, previewOffsetY }

  const [isDragging, handleMouseDown] = useDrag((offsetInfo) => {
    const {
      previewScale: s,
      previewOffsetX: ox,
      previewOffsetY: oy,
    } = previewTransformRef.current
    const { offsetX: ix, offsetY: iy } = offsetInfo
    const next = { previewScale: s, previewOffsetX: ox + ix / s, previewOffsetY: oy + iy / s }
    previewTransformRef.current = next
    setPreviewTransform(next)
  })

  const [data, setData] = useState<PreviewData | null>(null)

  const initData = useCallback(() => {
    if (!canvas) {
      return
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return
    }

    const lh = effectiveFontSize * effectiveLineHeight
    const fontHeight = (maxBaseLine - minBaseLine) * sizeRatio
    const list: {
      x: number
      y: number
      width: number
      height: number
      letter: string
      next: string
      glyph: FontGlyphData | ImageGlyphData
    }[] = []
    const lines = displayText.split(/\r\n|\r|\n/)
    let minX = 0
    let minY = 0
    let maxX = 0
    let maxY = 0
    lines.forEach((str, index) => {
      const y = lh * index
      let x = 0
      const arr = Array.from(str)
      arr.forEach((letter, idx) => {
        const glyph = imageSources.get(letter) ?? getGlyphForLetter(letter)
        if (!glyph) {
          return
        }
        const next = arr[idx + 1]
        const isUnEmpty = !!(glyph && glyph.width && glyph.height)
        const scaledPadding = padding * sizeRatio
        const width = isUnEmpty
          ? glyph.width * sizeRatio + scaledPadding * 2
          : 0
        const height = isUnEmpty
          ? glyph.height * sizeRatio + scaledPadding * 2
          : 0
        const xoffset =
          (globalAdjustMetric.xOffset +
            glyph.adjustMetric.xOffset -
            (isUnEmpty ? glyph.trimOffsetLeft : 0) -
            (isUnEmpty ? padding : 0)) *
          sizeRatio
        const yoffset =
          (globalAdjustMetric.yOffset +
            glyph.adjustMetric.yOffset -
            (isUnEmpty ? glyph.trimOffsetTop : 0) -
            (isUnEmpty ? padding : 0) +
            (() => {
              const group = groups.find((item) => item.text.includes(letter)) ?? groups[0]
              return group ? (outputFont.lineHeight - group.size * group.lineHeight) / 2 : 0
            })()) *
          sizeRatio
        const xadvance =
          (Math.ceil(getGlyphBaseAdvance(glyph)) +
            globalAdjustMetric.xAdvance +
            glyph.adjustMetric.xAdvance) *
          sizeRatio

        const obj = {
          x: x + xoffset + (width === 0 ? 0 : scaledPadding),
          y: y + yoffset + (width === 0 ? 0 : scaledPadding),
          width: (width || xadvance) - (width === 0 ? 0 : scaledPadding * 2),
          height:
            (height || fontHeight) - (width === 0 ? 0 : scaledPadding * 2),
          letter,
          next,
          glyph,
        }

        x += xadvance

        const kerningValue = (glyph.kerning as Record<string, number>)[next]
        if (kerningValue) {
          x += kerningValue * sizeRatio
        }

        minX = Math.min(obj.x, minX)
        minY = Math.min(obj.y, minY)
        maxX = Math.max(obj.x + obj.width, maxX)
        maxY = Math.max(obj.y + obj.height, maxY)
        list.push(obj)
      })
    })

    setData({
      lines: lines.length,
      list,
      xOffset: minX,
      yOffset: minY,
      width: maxX - minX,
      height: Math.max(maxY - minY, lines.length * lh - minY) + 2,
      sizeRatio,
    })
    // getGlyphForLetter is intentionally omitted from deps — it reads directly
    // from Legend State observables via .get() on each call, so it always returns
    // the latest data. Glyph reactivity is triggered by allGlyphs/imageGlyphs
    // subscriptions in the useEffect that calls initData below.
  }, [
    canvas,
    effectiveFontSize,
    effectiveLineHeight,
    groups,
    outputFont.lineHeight,
    maxBaseLine,
    minBaseLine,
    displayText,
    padding,
    sizeRatio,
    globalAdjustMetric.xOffset,
    globalAdjustMetric.yOffset,
    globalAdjustMetric.xAdvance,
    imageSources,
  ])

  useWheel(domRef, ({ factor, x, y }) => {
    const {
      previewScale: cs,
      previewOffsetX: cx,
      previewOffsetY: cy,
    } = previewTransformRef.current
    const { scale, offsetX, offsetY } = zoomAtPoint(cs, cx, cy, factor, x, y)
    const next = {
      previewOffsetX: offsetX,
      previewOffsetY: offsetY,
      previewScale: scale,
    }
    previewTransformRef.current = next
    setPreviewTransform(next)
  })

  // Draw canvas when data changes
  useEffect(() => {
    if (!canvas || !canCompose || !data) {
      return
    }
    let cancelled = false
    queueMicrotask(() => { if (!cancelled) setCompositionLoading(true) })
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return
    }

    const lh = effectiveFontSize * effectiveLineHeight
    const drawYOffset = Math.max((lh - effectiveFontSize) / 2, 0)
    const { sizeRatio: dataSizeRatio } = data

    canvas.width = Math.max(Math.round(data.width), 1)
    canvas.height = Math.max(Math.round(data.height), 1)
    canvas.style.width = `${data.width}px`
    canvas.style.height = `${data.height}px`

    const sources: CanvasSource[] = []
    const commands: DrawCommand[] = []
    const sourceIndex = (source: CanvasSource): number => {
      let index = sources.indexOf(source)
      if (index < 0) {
        index = sources.length
        sources.push(source)
      }
      return index
    }
    data.list.forEach((item) => {
      if (outputFont.composit && mipGlyphs?.get(item.letter)?.effects?.size) return
      if (item.glyph.type === 'image') {
        const imageGlyph = item.glyph as ImageGlyphData
        if (imageGlyph.source && imageGlyph.width > 0 && imageGlyph.height > 0) {
          const source = imageGlyph.source
          commands.push({ source: sourceIndex(source), sx: 0, sy: 0, sw: source.width, sh: source.height,
            dx: item.x - data.xOffset, dy: item.y - data.yOffset + drawYOffset,
            dw: imageGlyph.width * dataSizeRatio, dh: imageGlyph.height * dataSizeRatio })
        }
        return
      }
      const mipGlyph = mipGlyphs?.get(item.letter)
      const mipAtlas = font?.atlases[mipGlyph?.page ?? 0]
      if (mipAtlas && mipGlyph && mipGlyph.width > 0 && mipGlyph.height > 0) {
        commands.push({ source: sourceIndex(mipAtlas), sx: mipGlyph.x + padding, sy: mipGlyph.y + padding,
          sw: mipGlyph.width, sh: mipGlyph.height, dx: item.x - data.xOffset,
          dy: item.y - data.yOffset + drawYOffset, dw: item.glyph.width * dataSizeRatio,
          dh: item.glyph.height * dataSizeRatio })
        return
      }
      if (item.glyph.type === 'text') {
        // Unified coordinate processing: always use packed page coordinates
        const glyphPage = item.glyph.page || 0
        const sourceCanvas = packCanvases?.[glyphPage]

        if (sourceCanvas) {
          try {
            commands.push({ source: sourceIndex(sourceCanvas), sx: item.glyph.x + padding,
              sy: item.glyph.y + padding, sw: item.glyph.width, sh: item.glyph.height,
              dx: item.x - data.xOffset, dy: item.y - data.yOffset + drawYOffset,
              dw: item.glyph.width * dataSizeRatio, dh: item.glyph.height * dataSizeRatio })
          } catch (error) {
            console.warn(
              `[Preview] Failed to draw glyph ${item.glyph.letter} from page ${glyphPage}:`,
              error,
            )
          }
        }
      }
    })

    void composeCanvas(canvas.width, canvas.height, sources, commands, true).then((composed) => {
      if (cancelled) return
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(composed, 0, 0)
      if (outputFont.composit && font) {
        const layerScale = fontSize / (selectedMipSize ?? outputFont.size)
        const tintedSprites = new Map<string, OffscreenCanvas>()
        data.list.forEach((item) => {
          const glyph = mipGlyphs?.get(item.letter)
          if (!glyph) return
          for (const [effect, layers] of glyph.effects ?? []) for (const layer of layers) {
            const atlas = font.atlases[glyph.page]
            if (!atlas || !layer.width || !layer.height) continue
            const tint = font.tints.get(effect)?.get(layer.sprite)
            const key = `${glyph.page}:${layer.sprite}:${tint ?? ''}`
            let tinted = tintedSprites.get(key)
            if (!tinted) {
              tinted = new OffscreenCanvas(layer.width, layer.height)
              const tintCtx = tinted.getContext('2d')!
              tintCtx.drawImage(atlas, layer.x, layer.y, layer.width, layer.height, 0, 0, layer.width, layer.height)
              if (tint !== undefined) {
                tintCtx.globalCompositeOperation = 'source-in'
                tintCtx.fillStyle = tintToCss(tint)
                tintCtx.fillRect(0, 0, layer.width, layer.height)
              }
              tintedSprites.set(key, tinted)
            }
            ctx.drawImage(tinted, item.x - data.xOffset + layer.xOffset * layerScale,
              item.y - data.yOffset + drawYOffset + layer.yOffset * layerScale,
              layer.width * layerScale, layer.height * layerScale)
          }
        })
        ctx.globalCompositeOperation = 'source-over'
      }
      if (isShowBaselines) {
        for (let index = 0; index < data.lines; index += 1) {
          ;[middle, hanging, top, alphabetic, ideographic, bottom].forEach(
            (baseLine) => {
              const baseY = Math.round(
                (baseLine - minBaseLine) * sizeRatio + index * lh,
              )
              ctx.beginPath()
              ctx.moveTo(-data.xOffset, baseY + 0.5 - data.yOffset + drawYOffset)
              ctx.lineTo(data.width, baseY + 0.5 - data.yOffset + drawYOffset)
              if (baseLine === minBaseLine || baseLine === maxBaseLine) {
                ctx.strokeStyle = 'rgba(0,0,0,1)'
                ctx.setLineDash([])
              } else {
                ctx.strokeStyle = 'rgba(0,0,0,0.5)'
                ctx.setLineDash([10, 3, 2, 3])
              }
              ctx.stroke()
            },
          )
          ctx.beginPath()
          ctx.moveTo(-data.xOffset + 0.5, index * lh - data.yOffset + drawYOffset)
          ctx.lineTo(
            -data.xOffset + 0.5,
            index * lh -
              data.yOffset +
              (maxBaseLine - minBaseLine) * sizeRatio +
              drawYOffset,
          )
          ctx.strokeStyle = 'rgba(0,0,0,1)'
          ctx.setLineDash([])
          ctx.stroke()
        }
      }
      setCompositionLoading(false)
    }).catch((reason: unknown) => {
      if (!cancelled) {
        console.error('[Preview] Failed to compose canvas:', reason)
        setCompositionLoading(false)
      }
    })
    return () => { cancelled = true }
  }, [
    alphabetic,
    bottom,
    canvas,
    data,
    effectiveFontSize,
    effectiveLineHeight,
    hanging,
    ideographic,
    canCompose,
    isShowBaselines,
    maxBaseLine,
    middle,
    minBaseLine,
    packCanvases,
    font,
    fontSize,
    mipGlyphs,
    outputFont.composit,
    padding,
    previewScale,
    selectedMipSize,
    sizeRatio,
    top,
  ])

  // Initialize data when glyphs change or packing completes
  // packCanvases changes at the END of packing flow (after positions are updated)
  useEffect(() => {
    initData()
  }, [initData, glyphDataVersion, packCanvases])

  const handleClearSelection = () => {
    clearSelection()
  }

  return (
    <Box
      ref={domRef}
      style={{
        position: 'relative',
        flex: 1,
        minWidth: 0,
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        ...(isDarkBg ? darkBgPixel : lightBgPixel),
        cursor: isDragging ? 'grabbing' : 'grab',
        userSelect: 'none',
      }}
      onMouseDown={handleMouseDown}
      onClick={handleClearSelection}
    >
      <Box
        sx={{
          position: 'absolute',
          top: 8,
          right: 8,
          zIndex: 10,
          display: 'flex',
          gap: 1,
        }}
      >
        <Box
          title='Toggle baselines'
          sx={{
            width: 24,
            height: 24,
            borderRadius: 1,
            border: '2px solid rgba(133, 133, 133, 0.7)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 12,
            fontWeight: 'bold',
            color: isShowBaselines ? '#fff' : '#888',
            backgroundColor: isShowBaselines ? '#272727' : '#ececec',
            transition: 'background-color 0.2s, color 0.2s',
            userSelect: 'none',
          }}
          onClick={(e) => {
            e.stopPropagation()
            setShowBaselines(!isShowBaselines)
          }}
        >
          L
        </Box>
      </Box>
      {isLoading && (
        <Box
          aria-label='Regenerating preview'
          role='status'
          sx={{ position: 'absolute', inset: 0, zIndex: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', color: isDarkBg ? '#fff' : '#333' }}
        >
          <CircularProgress color='inherit' size={32} />
        </Box>
      )}
      <Box
        sx={{
          visibility: isReady ? 'visible' : 'hidden',
          transformOrigin: '50% 50%',
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: `${data ? data.width : 0}px`,
          height: `${data ? data.height : 0}px`,
          marginLeft: `${(data ? data.width : 0) / -2}px`,
          marginTop: `${(data ? data.height : 0) / -2}px`,
          transform: `scale(${previewScale}) translate(${previewOffsetX}px,${previewOffsetY}px)`,
          '& canvas': {
            width: '100%',
            height: '100%',
            imageRendering: 'pixelated',
          },
        }}
      >
        <canvas ref={(node) => setCanvas(node)} />
        {data ? (
          <LetterList
            data={data}
            drawYOffset={Math.max(
              (effectiveFontSize * effectiveLineHeight - effectiveFontSize) / 2,
              0,
            )}
          />
        ) : null}
      </Box>
    </Box>
  )
}

export default PreviewCanvas
