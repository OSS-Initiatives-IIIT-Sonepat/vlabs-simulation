/**
 * VLabs Circuit → simulator CircuitLayout.
 *
 * Pin spans (from VLabs LabScene / netlist):
 *   resistor / diode / inductor / capacitor: +3 cols
 *   LED: +1 col
 *
 * Rails: vcc_top→top+, gnd_top→top-, vcc_bot→bot+, gnd_bot→bot-
 * Power: inject a 5 V supply on top+/top- when any rail pin is used.
 */

import type {
  CircuitLayout,
  ComponentInstance,
  HoleRef,
  EndpointRef,
  Wire,
  StripRow,
} from '../model/types'
import { STRIP_ROWS as STRIP_ROW_LIST } from '../model/types'
import type {
  VlabsCircuitJson,
  VlabsComponent,
  VlabsPinRef,
  VlabsRail,
  VlabsRow,
} from './vlabs-types'

const STRIP_ROWS = new Set<string>(STRIP_ROW_LIST)
const TOP_HALF: readonly StripRow[] = ['a', 'b', 'c', 'd', 'e']
const BOT_HALF: readonly StripRow[] = ['f', 'g', 'h', 'i', 'j']

/** Parse "c5" / "top+5" into parts; null if not a simple strip hole. */
function parseStripRef(ref: string): { row: StripRow; col: number } | null {
  const m = /^([a-j])(\d+)$/i.exec(ref)
  if (!m) return null
  return { row: m[1].toLowerCase() as StripRow, col: Number(m[2]) }
}

/**
 * A wire and a lead cannot share one hole. Pick a free hole in the
 * same column-half (same electrical strip) as `preferred`.
 */
function allocateStripMate(preferred: HoleRef, occupied: Set<string>): HoleRef | null {
  const parsed = parseStripRef(preferred)
  if (!parsed) {
    // Rail / terminal: use as-is if free; rails rarely collide with leads.
    if (!occupied.has(preferred)) {
      occupied.add(preferred)
      return preferred
    }
    return null
  }
  const half = TOP_HALF.includes(parsed.row) ? TOP_HALF : BOT_HALF
  // Prefer rows farthest from the lead first so jumpers look cleaner.
  const ordered = [...half].sort((a, b) => {
    const da = Math.abs(STRIP_ROW_LIST.indexOf(a) - STRIP_ROW_LIST.indexOf(parsed.row))
    const db = Math.abs(STRIP_ROW_LIST.indexOf(b) - STRIP_ROW_LIST.indexOf(parsed.row))
    return db - da
  })
  for (const row of ordered) {
    const ref = `${row}${parsed.col}`
    if (!occupied.has(ref)) {
      occupied.add(ref)
      return ref
    }
  }
  return null
}

const RAIL_MAP: Record<VlabsRail, string> = {
  vcc_top: 'top+',
  gnd_top: 'top-',
  vcc_bot: 'bot+',
  gnd_bot: 'bot-',
}

/** Axial two-terminal span in columns (pin2 = pin1.col + span). */
const SPAN: Record<string, number> = {
  resistor: 3,
  diode: 3,
  zener: 3,
  inductor: 3,
  capacitor: 3,
  led: 1,
}

const PASSIVE_TYPES = new Set([
  'resistor',
  'capacitor',
  'inductor',
  'diode',
  'zener',
  'led',
])

export type ConvertOptions = {
  /** Injected supply voltage when rails are used (default 5). */
  supplyVolts?: number
  /** Board size id for the layout (default standard). */
  board?: CircuitLayout['board']
  name?: string
  description?: string
}

export type ConvertResult = {
  layout: CircuitLayout
  warnings: string[]
}

function stripHole(col: number, row: VlabsRow): HoleRef {
  return `${row}${col}`
}

function railHole(rail: VlabsRail, col: number): HoleRef {
  const id = RAIL_MAP[rail]
  const index = Math.max(0, Math.floor(col))
  return `${id}${index}`
}

function otherEnd(type: string, mounted: { col: number; row: VlabsRow }): HoleRef {
  const span = SPAN[type] ?? 3
  return stripHole(mounted.col + span, mounted.row)
}

function isRailPin(pin: VlabsPinRef): boolean {
  return 'rail' in pin && !!(pin as { rail?: string }).rail
}

/**
 * Resolve a VLabs PinRef to an EndpointRef / HoleRef.
 * Component ends become the physical hole the lead occupies (not "id:pin"),
 * matching how VLabs wires land on the board after mount.
 */
function resolvePin(
  pin: VlabsPinRef,
  byId: Map<string, VlabsComponent>,
  warnings: string[],
): EndpointRef | null {
  if ('row' in pin && 'col' in pin && !('rail' in pin) && !('ic' in pin)) {
    const row = String(pin.row).toLowerCase()
    if (!STRIP_ROWS.has(row)) {
      warnings.push(`Unknown strip row "${pin.row}"`)
      return null
    }
    return stripHole(pin.col, row as VlabsRow)
  }

  if (isRailPin(pin)) {
    const p = pin as { rail: VlabsRail; col: number }
    return railHole(p.rail, p.col)
  }

  if ('ic' in pin && typeof (pin as { ic?: unknown }).ic === 'string') {
    const icPin = pin as { ic: string; pin: string }
    warnings.push(`IC pin refs (${icPin.ic}:${icPin.pin}) are not mapped yet`)
    return null
  }

  if ('component' in pin) {
    const c = byId.get(pin.component)
    if (!c || !('mountedAt' in c) || !c.mountedAt) {
      warnings.push(`Missing mount for component end ${pin.component}`)
      return null
    }
    const m = c.mountedAt
    if (pin.end === 'p1' || pin.end === 'anode') return stripHole(m.col, m.row)
    return otherEnd(c.type, m)
  }

  if ('led' in pin) {
    const c = byId.get(pin.led)
    if (!c || !('mountedAt' in c) || !c.mountedAt) {
      warnings.push(`Missing mount for LED end ${pin.led}`)
      return null
    }
    const m = c.mountedAt
    if (pin.end === 'anode') return stripHole(m.col, m.row)
    return otherEnd('led', m)
  }

  warnings.push(`Unrecognized pin ref ${JSON.stringify(pin)}`)
  return null
}

function ledColor(raw: string): string {
  const c = raw.toLowerCase()
  if (c === 'red' || c === 'green' || c === 'yellow' || c === 'blue' || c === 'white') return c
  return 'red'
}

/** VLabs teaching kits store capacitance in µF. */
function capacitanceFarads(uf: number): number {
  return uf * 1e-6
}

function toComponent(c: VlabsComponent, warnings: string[]): ComponentInstance | null {
  if (!('mountedAt' in c) || !c.mountedAt) return null
  const m = c.mountedAt
  const h1 = stripHole(m.col, m.row)
  const h2 = otherEnd(c.type === 'zener' ? 'diode' : c.type, m)

  switch (c.type) {
    case 'resistor':
      return {
        id: c.id,
        type: 'resistor',
        holes: [h1, h2],
        params: { resistance: (c as { ohms: number }).ohms },
      }
    case 'capacitor':
      return {
        id: c.id,
        type: 'capacitor',
        holes: [h1, h2],
        params: {
          capacitance: capacitanceFarads((c as { capacitance: number }).capacitance),
        },
      }
    case 'inductor':
      return {
        id: c.id,
        type: 'inductor',
        holes: [h1, h2],
        params: { inductance: (c as { henrys: number }).henrys },
      }
    case 'led':
      return {
        id: c.id,
        type: 'led',
        holes: [h1, h2],
        params: { color: ledColor((c as { color: string }).color) },
      }
    case 'diode':
      return { id: c.id, type: 'diode', holes: [h1, h2] }
    case 'zener':
      return {
        id: c.id,
        type: 'zener',
        holes: [h1, h2],
        params: { vz: (c as { vz?: number }).vz ?? 5.1 },
      }
    default:
      warnings.push(`Skipped unsupported type "${c.type}" (${c.id})`)
      return null
  }
}

function parseInput(input: VlabsCircuitJson | VlabsComponent[]): {
  components: VlabsComponent[]
  name?: string
  description?: string
} {
  if (Array.isArray(input)) return { components: input }
  return {
    components: input.components ?? [],
    name: input.title,
    description: input.description,
  }
}

/**
 * Convert a VLabs circuit JSON (or components array) into a CircuitLayout.
 */
export function vlabsToLayout(
  input: VlabsCircuitJson | VlabsComponent[],
  opts: ConvertOptions = {},
): ConvertResult {
  const warnings: string[] = []
  const { components: raw, name: jsonName, description: jsonDesc } = parseInput(input)
  const byId = new Map(raw.map((c) => [c.id, c]))

  const components: ComponentInstance[] = []
  const wires: Wire[] = []
  const occupied = new Set<string>()
  let usedRails = false
  let wireSeq = 0

  // Pass 1 — place parts so lead holes are reserved before wiring.
  for (const c of raw) {
    if (c.type === 'breadboard' || c.type === 'long-breadboard') continue
    if (c.type === 'wire') continue

    if (PASSIVE_TYPES.has(c.type)) {
      const inst = toComponent(c, warnings)
      if (inst) {
        components.push(inst)
        for (const h of inst.holes ?? []) occupied.add(h)
      }
      continue
    }

    if (c.type === 'power_supply' || c.type === 'function_generator' || c.type === 'oscilloscope') {
      warnings.push(
        `Skipped VLabs instrument "${c.type}" (${c.id}); a supply is injected when rails are used`,
      )
      continue
    }

    warnings.push(`Skipped unsupported type "${c.type}" (${c.id})`)
  }

  // Pass 2 — wires. Component-end refs resolve to the lead hole electrically;
  // allocate a free mate on the same strip so occupancy stays valid.
  const claimEndpoint = (preferred: HoleRef, forceMate: boolean): HoleRef | null => {
    if (!forceMate && !occupied.has(preferred)) {
      occupied.add(preferred)
      return preferred
    }
    return allocateStripMate(preferred, occupied)
  }

  for (const c of raw) {
    if (c.type !== 'wire') continue
    const w = c as Extract<VlabsComponent, { type: 'wire' }>
    if (isRailPin(w.from) || isRailPin(w.to)) usedRails = true
    const rawA = resolvePin(w.from, byId, warnings)
    const rawB = resolvePin(w.to, byId, warnings)
    if (!rawA || !rawB) continue

    const forceA = 'component' in w.from || 'led' in w.from
    const forceB = 'component' in w.to || 'led' in w.to
    const a = claimEndpoint(rawA, forceA)
    const b = claimEndpoint(rawB, forceB)

    if (!a || !b) {
      warnings.push(`No free strip hole for wire ${w.id}`)
      continue
    }
    if (a.startsWith('top') || a.startsWith('bot') || b.startsWith('top') || b.startsWith('bot')) {
      usedRails = true
    }
    wires.push({
      id: w.id || `w_vlabs_${++wireSeq}`,
      from: a,
      to: b,
      color: w.color,
    })
  }

  if (usedRails) {
    const volts = opts.supplyVolts ?? 5
    components.unshift({
      id: 'PS1',
      type: 'power_supply',
      params: { voltage: volts },
    })
    // Prefer unused rail taps near 0 for the supply jumpers.
    const vccTap = occupied.has('top+0') ? 'top+1' : 'top+0'
    const gndTap = occupied.has('top-0') ? 'top-1' : 'top-0'
    occupied.add(vccTap)
    occupied.add(gndTap)
    wires.unshift(
      { id: 'w_ps_vcc', from: 'PS1:+', to: vccTap, color: 'red' },
      { id: 'w_ps_gnd', from: 'PS1:-', to: gndTap, color: 'black' },
    )
  }

  const layout: CircuitLayout = {
    version: 1,
    name: opts.name ?? jsonName,
    description: opts.description ?? jsonDesc,
    board: opts.board ?? 'standard',
    components,
    wires,
  }

  return { layout, warnings }
}

/** True if the parsed JSON looks like a VLabs circuit (not a native CircuitLayout). */
export function isVlabsCircuitJson(data: unknown): data is VlabsCircuitJson | VlabsComponent[] {
  if (Array.isArray(data)) {
    return data.length > 0 && typeof data[0] === 'object' && data[0] != null && 'type' in data[0]
  }
  if (!data || typeof data !== 'object') return false
  const o = data as Record<string, unknown>
  if (!Array.isArray(o.components)) return false
  // Native layout: version + separate wires[]. VLabs: wires live inside components[].
  if (o.version === 1 && Array.isArray(o.wires)) {
    const hasWireComp = (o.components as { type?: string }[]).some((c) => c?.type === 'wire')
    return hasWireComp
  }
  const hasWireComp = (o.components as { type?: string }[]).some((c) => c?.type === 'wire')
  const hasMounted = (o.components as { mountedAt?: unknown }[]).some((c) => c?.mountedAt != null)
  return hasWireComp || hasMounted || !Array.isArray(o.wires)
}

/**
 * Load either a native CircuitLayout or a VLabs circuit blob into a layout.
 */
export function layoutFromUnknownJson(
  data: unknown,
  opts?: ConvertOptions,
): ConvertResult & { source: 'simulator' | 'vlabs' } {
  if (isVlabsCircuitJson(data)) {
    const r = vlabsToLayout(data, opts)
    return { ...r, source: 'vlabs' }
  }
  return {
    layout: data as CircuitLayout,
    warnings: [],
    source: 'simulator',
  }
}
