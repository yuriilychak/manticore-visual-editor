import { useCallback, useEffect, useRef, useState } from 'react'

interface OffsetInfo {
  offsetX: number
  offsetY: number
}

function useDrag<T extends HTMLElement>(
  onMove: (offsetInfo: OffsetInfo) => void,
): [boolean, (e: React.MouseEvent<T, MouseEvent>) => void] {
  const pointRef = useRef({ x: 0, y: 0 })
  const callbackRef = useRef(onMove)
  const [isDragging, setIsDragging] = useState(false)

  useEffect(() => {
    callbackRef.current = onMove
  }, [onMove])

  const handleMouseDown = (e: React.MouseEvent<T, MouseEvent>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    pointRef.current = { x: e.clientX, y: e.clientY }
    setIsDragging(true)
  }

  const handleMove = useCallback((e: MouseEvent) => {
    const { x, y } = pointRef.current
    const offsetX = e.clientX - x
    const offsetY = e.clientY - y
    if (offsetX || offsetY) callbackRef.current({ offsetX, offsetY })
    pointRef.current = { x: e.clientX, y: e.clientY }
  }, [])

  const handleEnd = useCallback(() => setIsDragging(false), [])

  useEffect(() => {
    if (!isDragging) return
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleEnd)
    return () => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleEnd)
    }
  }, [handleEnd, handleMove, isDragging])

  return [isDragging, handleMouseDown]
}

export default useDrag
