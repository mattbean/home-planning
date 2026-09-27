import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Drawings are laid out at a fixed size in pixels. This scales one to the
 * width it's given (up to `max`), centers it, and keeps its height in the flow.
 */
export function Fitted({ children, max = 1, className }: { children: ReactNode; max?: number; className?: string }) {
  const frame = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [s, setS] = useState({ fit: 1, h: 0, x: 0 })
  useLayoutEffect(() => {
    const el = frame.current
    const box = inner.current
    if (!el || !box) return
    const measure = () => {
      const w = box.offsetWidth
      const fit = Math.min(max, el.clientWidth / w)
      setS({ fit, h: box.offsetHeight * fit, x: (el.clientWidth - w * fit) / 2 })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [max])
  return (
    <div ref={frame} className={className} style={{ height: s.h || undefined }}>
      <div ref={inner} className="fitted" style={{ transform: `translateX(${s.x}px) scale(${s.fit})` }}>
        {children}
      </div>
    </div>
  )
}
