/**
 * Dock — bottom tab bar / desktop left rail.
 * Flat VLabs chrome (no glass specular, tone adapt, or gel press).
 */
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { tick } from './haptics'
import { setMorphOrigin } from './glass'

export interface DockItem<K extends string = string> {
  key: K
  icon: ReactNode
  label: string
}

export interface DockProps<K extends string> {
  items: readonly DockItem<K>[]
  activeKey: K
  onSelect: (key: K) => void
  /** Vertical left rail instead of bottom bar. */
  desktop?: boolean
  'aria-label'?: string
  className?: string
}

export function Dock<K extends string>({
  items,
  activeKey,
  onSelect,
  desktop = false,
  className,
  ...aria
}: DockProps<K>) {
  const barRef = useRef<HTMLDivElement | null>(null)
  const bubbleRef = useRef<HTMLDivElement | null>(null)
  const firstPaintRef = useRef(true)

  useLayoutEffect(() => {
    const bar = barRef.current
    const bubble = bubbleRef.current
    if (!bar || !bubble) return
    const measure = () => {
      const active = bar.querySelector<HTMLElement>('[aria-selected="true"]')
      if (!active) {
        bubble.style.opacity = '0'
        return
      }
      bubble.style.opacity = '1'
      bubble.style.width = `${active.offsetWidth}px`
      bubble.style.height = `${active.offsetHeight}px`
      const t = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`
      bubble.style.setProperty('--lg-dock-bub-x', `${active.offsetLeft}px`)
      bubble.style.setProperty('--lg-dock-bub-y', `${active.offsetTop}px`)
      if (firstPaintRef.current) {
        const prev = bubble.style.transition
        bubble.style.transition = 'none'
        bubble.style.transform = t
        void bubble.offsetWidth
        bubble.style.transition = prev
        firstPaintRef.current = false
      } else {
        bubble.style.transform = t
      }
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(bar)
    return () => ro.disconnect()
  }, [activeKey, items.length, desktop])

  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={barRef}
      role="tablist"
      aria-label={aria['aria-label'] ?? 'Navigation'}
      aria-orientation={desktop ? 'vertical' : 'horizontal'}
      className={[
        'lg-surface',
        'lg-dock',
        desktop ? 'is-rail' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div ref={bubbleRef} className="lg-dock-bubble" aria-hidden="true" />
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={item.key === activeKey}
          className="lg-dock-item lg-pressable"
          onPointerDown={(e) => {
            e.currentTarget.dataset.pressed = 'true'
          }}
          onPointerUp={(e) => {
            delete e.currentTarget.dataset.pressed
          }}
          onPointerCancel={(e) => {
            delete e.currentTarget.dataset.pressed
          }}
          onPointerLeave={(e) => {
            delete e.currentTarget.dataset.pressed
          }}
          onClick={(e) => {
            tick()
            setMorphOrigin(e.currentTarget)
            onSelect(item.key)
          }}
        >
          {item.icon}
          <span className="lg-dock-label">{item.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  )
}
