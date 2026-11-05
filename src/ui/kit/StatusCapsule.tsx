/**
 * StatusCapsule — top-center status pill (Run/Pause tap, Reset long-press).
 * Flat VLabs chrome (no glass specular / tone / gel).
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { tick } from './haptics'
import { DURATION } from './springs'
import { captureRect, morphFromRect } from './glass'

export interface StatusCapsuleProps {
  /** Status dot / small leading element. */
  dot?: ReactNode
  /** Always-visible primary line (clock, run state). */
  children: ReactNode
  /** When true, the two-line layer is shown (crossfade + translate). */
  expanded?: boolean
  /** Second line shown while expanded. */
  expandedContent?: ReactNode
  onTap?: () => void
  onLongPress?: () => void
  'aria-label'?: string
  className?: string
}

const LONG_PRESS_MS = 500
const MOVE_TOLERANCE = 10

export function StatusCapsule({
  dot,
  children,
  expanded = false,
  expandedContent,
  onTap,
  onLongPress,
  className,
  ...aria
}: StatusCapsuleProps) {
  const timerRef = useRef<number | null>(null)
  const pressRef = useRef<{ id: number; x: number; y: number; fired: boolean; moved: boolean } | null>(null)
  const hitRef = useRef<HTMLDivElement | null>(null)

  const expandedWasRef = useRef(expanded)
  useLayoutEffect(() => {
    if (expandedWasRef.current === expanded) return
    expandedWasRef.current = expanded
    const hit = hitRef.current
    if (!hit) return
    const layers = hit.querySelectorAll<HTMLElement>('.lg-capsule')
    const collapsedEl = layers[0]
    const expandedEl = layers[1]
    if (!collapsedEl || !expandedEl) return
    const incoming = expanded ? expandedEl : collapsedEl
    const outgoing = expanded ? collapsedEl : expandedEl
    morphFromRect(incoming, captureRect(outgoing), { duration: DURATION.control + 80 })
  }, [expanded])

  const clearTimer = () => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }
  useEffect(() => clearTimer, [])

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.dataset.pressed = 'true'
    pressRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, fired: false, moved: false }
    clearTimer()
    timerRef.current = window.setTimeout(() => {
      const p = pressRef.current
      if (p && !p.moved) {
        p.fired = true
        tick(16)
        onLongPress?.()
      }
    }, LONG_PRESS_MS)
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pressRef.current
    if (!p || e.pointerId !== p.id || p.moved) return
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_TOLERANCE) {
      p.moved = true
      clearTimer()
      delete e.currentTarget.dataset.pressed
    }
  }
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pressRef.current
    if (!p || e.pointerId !== p.id) return
    pressRef.current = null
    clearTimer()
    delete e.currentTarget.dataset.pressed
    if (!p.fired && !p.moved) {
      tick()
      onTap?.()
    }
  }
  const onPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    pressRef.current = null
    clearTimer()
    delete e.currentTarget.dataset.pressed
  }
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onTap?.()
    }
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <div className={`lg-capsule-wrap ${className ?? ''}`}>
      <div
        ref={hitRef}
        role="button"
        tabIndex={0}
        aria-label={aria['aria-label']}
        className="lg-capsule-hit"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          className={`lg-surface lg-capsule ${expanded ? 'is-hidden' : ''}`}
          aria-hidden={expanded}
        >
          {dot != null && <span className="lg-capsule-dot">{dot}</span>}
          <span className="lg-capsule-main">{children}</span>
        </div>
        <div
          className={`lg-surface lg-capsule is-expanded ${expanded ? '' : 'is-hidden'}`}
          aria-hidden={!expanded}
        >
          <div className="lg-capsule-line">
            {dot != null && <span className="lg-capsule-dot">{dot}</span>}
            <span className="lg-capsule-main">{children}</span>
          </div>
          <div className="lg-capsule-detail">{expandedContent}</div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
