import { RefObject, useCallback, useEffect, useRef } from 'react'

interface WheelZoom {
  factor: number
  x: number
  y: number
}

interface WheelCallback {
  (zoom: WheelZoom): void
}

function useWheel(
  ref: RefObject<HTMLElement | null>,
  onWheel: WheelCallback,
): void {
  const callbackRef = useRef(onWheel)

  useEffect(() => {
    callbackRef.current = onWheel
  }, [onWheel])

  const handleWheel = useCallback((e: WheelEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1)
    callbackRef.current({
      factor: Math.exp(-delta * 0.001),
      x: e.clientX - rect.left - rect.width / 2,
      y: e.clientY - rect.top - rect.height / 2,
    })
  }, [])

  useEffect(() => {
    if (!ref.current) return undefined

    const dom = ref.current

    dom.addEventListener('wheel', handleWheel, {
      passive: false,
    })

    return () => dom.removeEventListener('wheel', handleWheel)
  }, [ref, handleWheel])
}
export default useWheel
