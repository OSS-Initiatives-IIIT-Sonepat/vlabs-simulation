/**
 * src/ui/kit — the glass design-system kit.
 *
 * Import everything from here; importing this barrel also loads kit.css
 * (the material recipe, iOS dark palette, type scale, spring tokens, press
 * states, safe-area + reduced-motion handling).
 *
 *   import { Sheet, Dock, PressableButton, showToast, SPRING } from '../ui/kit'
 */
import './kit.css'
import './vlabs-theme.css'
// Glass SVG lens defs intentionally skipped — VLabs white theme replaces glass.

// material system
export {
  GlassDefs,
  ensureGlassDefs,
  buildDisplacementMap,
  GLASS_TIERS,
  LENS_READY_CLASS,
  type GlassTier,
  useSpecular,
  attachSpecular,
  attachToneAdapt,
  bloomAt,
  gelRelease,
  captureRect,
  morphFromRect,
  morphFromElement,
  morphToRect,
  setMorphOrigin,
  takeMorphOrigin,
  type MorphRect,
  type MorphOptions,
} from './glass'

// motion + haptics + environment
export { SPRING, DURATION, runSpring, prefersReducedMotion } from './springs'
export { tick } from './haptics'
export {
  useMediaQuery,
  useIsDesktop,
  useCoarsePointer,
  useSafeAreaInsets,
  readSafeAreaInsets,
  type SafeAreaInsets,
} from './hooks'

// controls
export { PressableButton, pressProps, type PressableButtonProps } from './PressableButton'
export { Switch, type SwitchProps } from './Switch'
export { Segmented, type SegmentedProps, type SegmentedOption } from './Segmented'
export { SliderIOS, type SliderIOSProps } from './SliderIOS'
export { Stepper, type StepperProps } from './Stepper'
export { ListGroup, type ListGroupProps } from './ListGroup'
export { ListRow, type ListRowProps } from './ListRow'

// containers + chrome
export { Sheet, DEFAULT_SNAP_POINTS, type SheetProps } from './Sheet'
export { ActionSheet, type ActionSheetProps, type ActionSheetAction } from './ActionSheet'
export { Dock, type DockProps, type DockItem } from './Dock'
export { StatusCapsule, type StatusCapsuleProps } from './StatusCapsule'
export { ToastHost } from './Toast'
export {
  showToast,
  dismissToast,
  getToasts,
  subscribeToasts,
  type ToastItem,
  type ToastOptions,
} from './toasts'

// icons
export * from './icons'
