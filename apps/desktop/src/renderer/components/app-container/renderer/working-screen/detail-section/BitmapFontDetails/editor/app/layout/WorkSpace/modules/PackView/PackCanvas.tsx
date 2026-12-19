import Box from '@mui/material/Box'
import CircularProgress from '@mui/material/CircularProgress'
import {
  FunctionComponent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import useDrag from 'src/app/hooks/useDrag'
import useWheel from 'src/app/hooks/useWheel'
import { zoomAtPoint } from 'src/app/hooks/zoomAtPoint'
import { darkBgPixel, lightBgPixel } from 'src/app/theme/bgPixel'
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlasLimits'
import { isAtlasRegenerating } from 'src/store/legend/actions/packingActions'
import type { CanvasSource } from 'src/store/legend/types'
import {
  setTransform,
  useIsDarkBg,
  useIsPacking,
  useIsRenderingGlyphs,
  usePackFailed,
  useUiTransform,
} from 'src/store/legend'

const PackCanvas: FunctionComponent<{ atlas: CanvasSource | null; atlasName: string }> = ({ atlas, atlasName }) => {
  const isDarkBg = useIsDarkBg()
  const isPacking = useIsPacking()
  const isRenderingGlyphs = useIsRenderingGlyphs()
  const atlasIsPacking = isPacking && isAtlasRegenerating(atlasName)
  const atlasIsRendering = isRenderingGlyphs && isAtlasRegenerating(atlasName)
  const packFailed = usePackFailed()
  const { scale, offsetX, offsetY } = useUiTransform()
  const packWidth = atlas?.width ?? 0
  const packHeight = atlas?.height ?? 0
  const gridWidth = packWidth
  const gridHeight = packHeight
  const pageCount = 1
  const packCanvases = atlas ? [atlas] : []
  const canvasRefs = useRef<HTMLCanvasElement[]>([])
  const domRef = useRef<HTMLDivElement>(null)
  const [refsReady, setRefsReady] = useState(false)

  // Use refs to avoid stale closures in drag/wheel callbacks
  const transformRef = useRef({ scale, offsetX, offsetY })
  transformRef.current = { scale, offsetX, offsetY }

  // Check if all required canvas refs are available
  const checkRefsReady = useCallback(() => {
    const ready = canvasRefs.current
      .slice(0, pageCount)
      .every((ref) => ref != null)
    setRefsReady(ready)
    return ready
  }, [pageCount])

  // Ensure canvas refs array matches pageCount and check readiness after DOM updates.
  // React guarantees callback refs fire before layout effects, so refs are available here.
  useLayoutEffect(() => {
    if (canvasRefs.current.length !== pageCount) {
      const newRefs = new Array(pageCount)
      for (let i = 0; i < Math.min(canvasRefs.current.length, pageCount); i++) {
        newRefs[i] = canvasRefs.current[i]
      }
      canvasRefs.current = newRefs
    }
    checkRefsReady()
  }, [pageCount, checkRefsReady])

  // Calculate grid layout for canvas positioning
  const cols = Math.ceil(Math.sqrt(pageCount))
  const spacing = 20

  const [isDragging, handleMouseDown] = useDrag((offsetInfo) => {
    const { scale: s, offsetX: ox, offsetY: oy } = transformRef.current
    const { offsetX: ix, offsetY: iy } = offsetInfo
    const next = { scale: s, offsetX: ox + ix / s, offsetY: oy + iy / s }
    transformRef.current = next
    setTransform(next)
  })

  useWheel(domRef, ({ factor, x, y }) => {
    const { scale: cs, offsetX: cox, offsetY: coy } = transformRef.current
    const next = zoomAtPoint(cs, cox, coy, factor, x, y)
    transformRef.current = next
    setTransform(next)
  })

  useEffect(() => {
    if (
      atlasIsPacking ||
      packFailed ||
      packWidth > MAX_ATLAS_SIZE ||
      !packWidth ||
      !packHeight
    ) {
      return
    }

    // Check if all canvas refs are available before drawing
    if (!refsReady) {
      return
    }

    // Unified rendering logic: directly copy corresponding page from packCanvases
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
      const canvas = canvasRefs.current[pageIndex]
      if (!canvas) {
        continue
      }

      canvas.width = packWidth
      canvas.height = packHeight

      const ctx = canvas.getContext('2d')
      if (!ctx) {
        continue
      }

      if (packCanvases[pageIndex]) {
        ctx.drawImage(packCanvases[pageIndex], 0, 0)
      }
    }
  }, [
    atlas,
    atlasIsPacking,
    packFailed,
    packWidth,
    packHeight,
    pageCount,
    refsReady,
  ])

  return (
    <Box
      ref={domRef}
      sx={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        flex: 1,
        minHeight: 0,
      }}
      style={{
        cursor: isDragging ? 'grabbing' : 'grab',
        userSelect: 'none',
      }}
      onMouseDown={handleMouseDown}
    >
      <Box
        aria-hidden
        sx={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: `${gridWidth}px`,
          height: `${gridHeight}px`,
          marginLeft: `${gridWidth / -2}px`,
          marginTop: `${gridHeight / -2}px`,
          transformOrigin: '50% 50%',
        }}
        style={{
          transform: `scale(${scale}) translate(${offsetX}px,${offsetY}px)`,
        }}
      >
        {/* Pages are identified by their index position; there is no unique page ID */}
        {!packFailed &&
          packWidth <= MAX_ATLAS_SIZE &&
          Array.from({ length: pageCount }).map((_, pageIndex) => {
            const col = pageIndex % cols
            const row = Math.floor(pageIndex / cols)
            const canvasX = col * (packWidth + spacing)
            const canvasY = row * (packHeight + spacing)

            return (
              <Box
                component='canvas'
                key={pageIndex}
                ref={(el) => {
                  if (el) {
                    canvasRefs.current[pageIndex] = el as HTMLCanvasElement
                    // Check if all refs are now ready
                    checkRefsReady()
                  }
                }}
                sx={{
                  imageRendering: 'pixelated',
                  ...(isDarkBg ? darkBgPixel : lightBgPixel),
                  position: 'absolute',
                  left: `${canvasX}px`,
                  top: `${canvasY}px`,
                  width: `${packWidth}px`,
                  height: `${packHeight}px`,
                }}
              />
            )
          })}
      </Box>
      {(atlasIsPacking || atlasIsRendering) && (
        <Box
          aria-label='Regenerating atlas'
          role='status'
          sx={{ position: 'absolute', inset: 0, zIndex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', color: '#fff' }}
        >
          <CircularProgress color='inherit' size={40} />
        </Box>
      )}
    </Box>
  )
}

export default PackCanvas
