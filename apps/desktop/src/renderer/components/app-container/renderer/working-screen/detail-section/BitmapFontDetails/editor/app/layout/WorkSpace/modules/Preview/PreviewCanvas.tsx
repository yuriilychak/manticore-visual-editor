import { layoutGlyphPreview } from '@snowb/export-core/compositor-wasm'
import {
  FunctionComponent,
  useEffect,
  useRef,
  useState,
} from 'react'
import useDrag from 'src/app/hooks/useDrag'
import useWheel from 'src/app/hooks/useWheel'
import { zoomAtPoint } from 'src/app/hooks/zoomAtPoint'
import { darkBgPixel, lightBgPixel } from 'src/app/theme/bgPixel'
import {
  clearSelection,
  setPreviewTransform,
  setShowBaselines,
  useFontBaselines,
  useImageGlyphs,
  useIsPacking,
  useIsRenderingGlyphs,
  useOutputFont,
  usePackFailed,
  usePreviewText,
  usePreviewTransform,
  useShowBaselines,
} from 'src/store/legend'
import type { JobResult } from 'src/workers/fontJobs'
import { runFontJob } from 'src/workers/fontPool'

import Box from '@mui/material/Box'
import CircularProgress from '@mui/material/CircularProgress'

import type { CombinedFontPreview } from '../MainView/useCombinedFontPreview'

import LetterList from './LetterList'

const PreviewCanvas: FunctionComponent<{ font: CombinedFontPreview | null; error: string | null; fontSize: number; isDarkBg: boolean }> = ({ font, error, fontSize, isDarkBg }) => {
  const outputFont = useOutputFont()
  const imageGlyphs = useImageGlyphs()
  const effectiveFontSize = fontSize
  const effectiveLineHeight = outputFont.lineHeight / outputFont.size
  const sizeRatio = fontSize / outputFont.size
  const { middle, hanging, top, alphabetic, ideographic, bottom } =
    useFontBaselines()
  const isPacking = useIsPacking()
  const isRenderingGlyphs = useIsRenderingGlyphs()
  const packFailed = usePackFailed()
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
  const levelIndex = font?.selectIndex(fontSize * previewScale) ?? 0
  const selectedMipSize = font?.sizes[levelIndex]
  const level = font?.levels[levelIndex] ?? null
  const lineHeight = effectiveFontSize * effectiveLineHeight
  const drawYOffset = Math.max((lineHeight - effectiveFontSize) / 2, 0)
  const source = useRef<Promise<void> | null>(null)
  const layerScale = fontSize / (selectedMipSize ?? outputFont.size)
  const [layout, setLayout] = useState<{
    level: typeof level
    text: string
    scale: number
    lineHeight: number
    frame: JobResult<'preview'>
    data: Awaited<ReturnType<typeof layoutGlyphPreview>>
  } | null>(null)
  const data = layout && layout.level === level && layout.text === displayText && layout.scale === layerScale && layout.lineHeight === lineHeight
    ? layout.data : null
  const [layoutError, setLayoutError] = useState<string | null>(null)
  const canCompose = Boolean(font && level && data) && !isPacking && !isRenderingGlyphs
  const isReady = canCompose && !error && !layoutError
  const isLoading = !isReady && !packFailed && !error && !layoutError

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

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const domRef = useRef<HTMLDivElement>(null)

  // Use ref to avoid stale closures in drag/wheel callbacks
  const previewTransformRef = useRef({
    previewScale,
    previewOffsetX,
    previewOffsetY,
  })
  useEffect(() => {
    previewTransformRef.current = { previewScale, previewOffsetX, previewOffsetY }
  }, [previewScale, previewOffsetX, previewOffsetY])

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

  useEffect(() => {
    if (!font) return
    const controller = new AbortController()
    const ready = runFontJob('previewSource', {
      directory: font.previewDirectory, pages: font.atlasPixels,
    }, controller.signal)
    // A cancelled source may have no remaining frame waiting on it.
    void ready.catch(() => {})
    source.current = ready
    return () => {
      controller.abort()
      source.current = null
    }
  }, [font])

  useEffect(() => {
    const ready = source.current
    if (!level || !ready) return
    const controller = new AbortController()
    const { signal } = controller
    const render = async () => {
      await ready
      if (signal.aborted) return
      const result = await layoutGlyphPreview(level, displayText, layerScale, lineHeight,
        (maxBaseLine - minBaseLine) * sizeRatio)
      const frame = await runFontJob('preview', {
        level: levelIndex, layout: result, scale: layerScale, drawYOffset,
      }, signal)
      if (signal.aborted) return
      setLayout({ level, text: displayText, scale: layerScale, lineHeight, data: result, frame })
      setLayoutError(null)
    }
    void render().catch((reason: unknown) => {
      if (!signal.aborted) setLayoutError(reason instanceof Error ? reason.message : String(reason))
    })
    return () => controller.abort()
  }, [font, level, levelIndex, displayText, layerScale, lineHeight, drawYOffset, maxBaseLine, minBaseLine, sizeRatio])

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
    const canvas = canvasRef.current
    if (!canvas || !canCompose || !data || !layout) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const lh = lineHeight
    const { width, height, pixels } = layout.frame
    canvas.width = width
    canvas.height = height
    canvas.style.width = `${data.width}px`
    canvas.style.height = `${data.height}px`
    ctx.putImageData(new ImageData(pixels, width, height), 0, 0)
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

  }, [
    alphabetic, bottom, data, layout, lineHeight, drawYOffset, hanging, ideographic,
    canCompose, isShowBaselines, maxBaseLine, middle, minBaseLine, sizeRatio, top,
  ])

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
      {layoutError && <Box role="alert">{layoutError}</Box>}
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
        <canvas ref={canvasRef} aria-label="Bitmap font preview" />
        {data ? (
          <LetterList
            data={data}
            drawYOffset={drawYOffset}
          />
        ) : null}
      </Box>
    </Box>
  )
}

export default PreviewCanvas
