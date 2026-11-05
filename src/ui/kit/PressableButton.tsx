/**
 * PressableButton — flat VLabs-style button (no glass gel/specular).
 *
 * Variants: filled (primary), tinted (soft accent), plain (text only),
 * destructive (red). Sizes sm/md/lg (md = 44px default).
 */
import {
  forwardRef,
  type ButtonHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { tick } from './haptics'

/**
 * Reusable pointer handlers that flip `data-pressed` on the element itself
 * (styled by .lg-pressable). Spread onto any interactive element:
 *   <button {...pressProps} className="lg-pressable" />
 */
export const pressProps = {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
    e.currentTarget.dataset.pressed = 'true'
  },
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
    delete e.currentTarget.dataset.pressed
  },
  onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => {
    delete e.currentTarget.dataset.pressed
  },
  onPointerLeave: (e: ReactPointerEvent<HTMLElement>) => {
    delete e.currentTarget.dataset.pressed
  },
} as const

export interface PressableButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'filled' | 'tinted' | 'plain' | 'destructive'
  size?: 'sm' | 'md' | 'lg'
  /** Leading icon slot (a kit icon, sized by the caller). */
  icon?: ReactNode
  /** Fire a haptic tick on pointerdown. */
  haptic?: boolean
}

export const PressableButton = forwardRef<HTMLButtonElement, PressableButtonProps>(
  function PressableButton(
    { variant = 'tinted', size = 'md', icon, haptic = false, className, children, ...rest },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type="button"
        {...rest}
        className={[
          'lg-btn',
          `lg-btn-${variant}`,
          `lg-btn-${size}`,
          'lg-pressable',
          size === 'sm' ? 'lg-hit' : '',
          className ?? '',
        ]
          .filter(Boolean)
          .join(' ')}
        onPointerDown={(e) => {
          e.currentTarget.dataset.pressed = 'true'
          if (haptic) tick()
          rest.onPointerDown?.(e)
        }}
        onPointerUp={(e) => {
          delete e.currentTarget.dataset.pressed
          rest.onPointerUp?.(e)
        }}
        onPointerCancel={(e) => {
          delete e.currentTarget.dataset.pressed
          rest.onPointerCancel?.(e)
        }}
        onPointerLeave={(e) => {
          delete e.currentTarget.dataset.pressed
          rest.onPointerLeave?.(e)
        }}
      >
        {icon}
        {children}
      </button>
    )
  },
)
