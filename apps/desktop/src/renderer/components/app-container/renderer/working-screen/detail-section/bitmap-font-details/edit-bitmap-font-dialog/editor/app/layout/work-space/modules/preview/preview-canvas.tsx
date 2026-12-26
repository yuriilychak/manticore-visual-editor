import { previewGeometry, type PreviewResult } from '@snowb/font-engine'
import {
  FunctionComponent,
  useEffect,
  useRef,
  useState,
} from 'react'
import { DARK_CHECKERBOARD, LIGHT_CHECKERBOARD } from 'src/app/checkerboard'
import { engine } from 'src/engine'
import {
  useFontBaselines,
  useImageGlyphs,
  useIsPacking,
  useIsRenderingGlyphs,
  useOutputFont,
  usePackFailed,
  usePreviewText,
} from 'src/store/legend'

import Box from '@mui/material/Box'
import CircularProgress from '@mui/material/CircularProgress'

import { useCanvasControls, useWorkspace } from '../../use-workspace'

import type { CombinedFontPreview } from '../main-view/use-combined-font-preview'

import LetterList from './letter-list'

const PreviewCanvas: FunctionComponent<{ font: CombinedFontPreview | null; error: string | null; fontSize: number; isDarkBg: boolean }> = ({ font, error, fontSize, isDarkBg }) => {
  const { size: outputSize, lineHeight: outputLineHeight } = useOutputFont()
  const imageGlyphs = useImageGlyphs()
  const { middle, hanging, top, alphabetic, ideographic, bottom } =
    useFontBaselines()
  const isPacking = useIsPacking()
  const isRenderingGlyphs = useIsRenderingGlyphs()
  const packFailed = usePackFailed()
  const [{ preview: {
    scale: previewScale,
    offsetX: previewOffsetX,
    offsetY: previewOffsetY,
  }, showBaselines: isShowBaselines }, dispatch] = useWorkspace()
  const previewText = usePreviewText()
  const imagePreviewLetters = [...new Set(imageGlyphs
    .filter((glyph) => glyph.selected && glyph.letter && !previewText.includes(glyph.letter))
    .map((glyph) => glyph.letter))]
  const displayText = imagePreviewLetters.length
    ? `${previewText}${previewText ? '\n' : ''}${imagePreviewLetters.join('')}`
    : previewText
  const { level, layerScale, lineHeight, sizeRatio, drawYOffset } = previewGeometry(font, fontSize, previewScale, {
    size: outputSize,
    lineHeight: outputLineHeight,
  })
  const [layout, setLayout] = useState<PreviewResult | null>(null)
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


  const canvasRef = useRef<HTMLCanvasElement>(null)
  const domRef = useRef<HTMLDivElement>(null)

  const [isDragging, handleMouseDown] = useCanvasControls('preview', domRef)

  useEffect(() => {
    if (!font) return
    const controller = new AbortController()
    const geometry = previewGeometry(font, fontSize, previewScale, { size: outputSize, lineHeight: outputLineHeight })
    void engine().preview.render(font, geometry, displayText, maxBaseLine - minBaseLine, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return
        setLayout(result)
        setLayoutError(null)
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted || (reason instanceof DOMException && reason.name === 'AbortError')) return
        setLayoutError(reason instanceof Error ? reason.message : String(reason))
      })
    return () => controller.abort()
  }, [font, fontSize, previewScale, outputSize, outputLineHeight, displayText, maxBaseLine, minBaseLine])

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
    dispatch({ type: 'select-letter', letter: '', next: '' })
  }
  const toggleBaselines = (event: React.MouseEvent) => {
    event.stopPropagation()
    dispatch({ type: 'toggle-baselines' })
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
        ...(isDarkBg ? DARK_CHECKERBOARD : LIGHT_CHECKERBOARD),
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
          onClick={toggleBaselines}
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
