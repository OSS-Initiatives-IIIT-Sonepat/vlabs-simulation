/**
 * PartsSheet — the iOS-grade component browser.
 *
 * Self-contained: renders the kit <Sheet> itself (snaps peek/half/full —
 * 0.28 / 0.55 / 0.92; desktop = floating glass panel anchored right).
 * Search filters by label/type, horizontally scrollable category chips,
 * a single column of cards with a rendered 3D preview. Tapping a
 * card arms placement mode (store.setMode place) with a haptic and drops
 * the sheet to the peek snap so the canvas is free for placing while the
 * sheet stays reachable. The armed card shows a blue "Placing" state while
 * its type is the active placement mode. Placement hint text is the shell's
 * job (toasts) — not duplicated here.
 *
 * Usage:
 *   <PartsSheet open={partsOpen} onDismiss={() => setPartsOpen(false)}
 *     desktop={isDesktop} />
 */
import { useEffect, useMemo, useState } from 'react'
import { Sheet, pressProps, tick, CloseIcon } from '../kit'
import { useStore } from '../../state/store'
import { CATALOG, type CatalogEntry, type ComponentCategory } from '../../model/catalog'
import { enqueueThumb, peekThumb } from './part-thumbs'
import './PartsSheet.css'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** peek (place-on-canvas) / half (browse) / full (search + scroll) */
const SNAPS = [0.28, 0.55, 0.92] as const
const HALF = 1
const PEEK = 0
const FULL = 2

const CATEGORY_ORDER: ComponentCategory[] = [
  'passive',
  'semiconductor',
  'switch',
  'display',
  'ic',
  'power',
  'instrument',
]

const CATEGORY_LABELS: Record<ComponentCategory, string> = {
  passive: 'Passives',
  semiconductor: 'Semis',
  switch: 'Switches',
  display: 'Displays',
  ic: 'ICs',
  power: 'Power',
  instrument: 'Instruments',
}

function placementMeta(entry: CatalogEntry): string {
  switch (entry.placement) {
    case 'leads':
      return `${entry.pins.length} leads`
    case 'dip':
      return `DIP-${entry.pins.length}`
    case 'footprint':
      return `${entry.pins.length}-pin`
    case 'offboard':
      return 'off-board'
    case 'probe':
      return 'probe'
  }
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Search field — iOS search bar (magnifier, clear button, no-zoom 17px text)
// ---------------------------------------------------------------------------

function SearchField({
  value,
  onChange,
  onFocus,
}: {
  value: string
  onChange: (v: string) => void
  onFocus?: () => void
}) {
  return (
    <div className="psh-search">
      <span className="psh-search-icon" aria-hidden="true">
        <svg width="17" height="17" viewBox="0 0 17 17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="7.2" cy="7.2" r="5.2" />
          <path d="M11.2 11.2 15 15" />
        </svg>
      </span>
      <input
        className="psh-search-input"
        type="search"
        inputMode="search"
        enterKeyHint="search"
        placeholder="Search parts"
        aria-label="Search parts"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
      />
      {value !== '' && (
        <button
          type="button"
          className="psh-search-clear lg-pressable"
          aria-label="Clear search"
          {...pressProps}
          onClick={() => onChange('')}
        >
          <CloseIcon size={13} />
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sheet
// ---------------------------------------------------------------------------

export interface PartsSheetProps {
  open: boolean
  /** Called when the user dismisses the sheet (swipe down / scrim / Esc). */
  onDismiss: () => void
  /** Render as the desktop floating panel (anchored right) instead. */
  desktop?: boolean
}

function PartThumb({ entry }: { entry: CatalogEntry }) {
  const [url, setUrl] = useState<string | null>(() => peekThumb(entry.type))
  useEffect(() => {
    if (url) return
    return enqueueThumb(entry, setUrl)
  }, [entry, url])
  if (!url) return <span className="psh-thumb psh-thumb-pending" aria-hidden="true" />
  return <img className="psh-thumb" src={url} alt="" draggable={false} />
}

type CatFilter = 'all' | ComponentCategory

export function PartsSheet({ open, onDismiss, desktop = false }: PartsSheetProps) {
  const mode = useStore((s) => s.mode)
  const setMode = useStore((s) => s.setMode)

  const [snap, setSnap] = useState<number>(HALF)
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState<CatFilter>('all')

  // fresh presentation each time the sheet opens
  useEffect(() => {
    if (open) setSnap(HALF)
  }, [open])

  const armedType = mode.kind === 'place' ? mode.type : null

  const parts = useMemo(() => {
    const entries = Object.values(CATALOG)
    const ordered = CATEGORY_ORDER.flatMap((c) => entries.filter((e) => e.category === c))
    const q = query.trim().toLowerCase()
    return ordered.filter(
      (e) =>
        (cat === 'all' || e.category === cat) &&
        (q === '' || e.label.toLowerCase().includes(q) || e.type.toLowerCase().includes(q)),
    )
  }, [query, cat])

  const onCard = (entry: CatalogEntry) => {
    tick()
    if (armedType === entry.type) {
      // tapping the armed card cancels placement
      setMode({ kind: 'select' })
      return
    }
    setMode({ kind: 'place', type: entry.type, pickedHoles: [] })
    // drop to peek so the canvas is free to place on — NOT a full dismiss
    if (!desktop) setSnap(PEEK)
  }

  return (
    <Sheet
      open={open}
      onDismiss={onDismiss}
      snapPoints={SNAPS}
      activeSnap={snap}
      onSnapChange={setSnap}
      desktop={desktop}
      anchor="right"
      ariaLabel="Parts"
      className="psh"
    >
      <div className="psh-body">
        <div className="psh-title lg-headline">Parts</div>

        <SearchField
          value={query}
          onChange={setQuery}
          // searching needs the keyboard + room for results: spring to full
          onFocus={() => {
            if (!desktop) setSnap(FULL)
          }}
        />

        <div className="psh-chips" role="group" aria-label="Filter by category">
          <CategoryChip label="All" active={cat === 'all'} onSelect={() => setCat('all')} />
          {CATEGORY_ORDER.map((c) => (
            <CategoryChip
              key={c}
              label={CATEGORY_LABELS[c]}
              active={cat === c}
              onSelect={() => setCat(c)}
            />
          ))}
        </div>

        {parts.length === 0 ? (
          <div className="psh-empty lg-caption">No parts match “{query.trim()}”</div>
        ) : (
          <div className="psh-grid">
            {parts.map((entry) => {
              const armed = armedType === entry.type
              return (
                <button
                  key={entry.type}
                  type="button"
                  className={
                    `psh-card lg-card lg-pressable cat-${entry.category}`
                  }
                  aria-pressed={armed}
                  aria-label={`${entry.label}, ${placementMeta(entry)}${armed ? ', placing' : ''}`}
                  {...pressProps}
                  onClick={() => onCard(entry)}
                >
                  <PartThumb entry={entry} />
                  <span className="psh-card-text">
                    <span className="psh-card-label">{entry.label}</span>
                    <span className="psh-card-meta lg-tabular">{placementMeta(entry)}</span>
                  </span>
                  {armed && <span className="psh-card-armed">Placing</span>}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </Sheet>
  )
}

function CategoryChip({
  label,
  active,
  onSelect,
}: {
  label: string
  active: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      className="psh-chip lg-pressable"
      aria-pressed={active}
      {...pressProps}
      onClick={() => {
        if (!active) {
          tick()
          onSelect()
        }
      }}
    >
      {label}
    </button>
  )
}
