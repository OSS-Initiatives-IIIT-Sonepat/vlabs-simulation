/**
 * Minimal VLabs circuit shapes for the simulator bridge.
 * Kept local so the simulator does not depend on the Next.js VLabs package.
 */

export type VlabsRow = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j'

export type VlabsMountPoint = { board: string; col: number; row: VlabsRow }

export type VlabsRail = 'vcc_top' | 'gnd_top' | 'vcc_bot' | 'gnd_bot'

export type VlabsPinRef =
  | { board: string; col: number; row: VlabsRow }
  | { board: string; rail: VlabsRail; col: number }
  | { ic: string; pin: string }
  | { component: string; end: 'p1' | 'p2' | 'anode' | 'cathode' }
  | { led: string; end: 'anode' | 'cathode' }

export type VlabsComponent =
  | { id: string; type: 'breadboard' | 'long-breadboard' }
  | {
      id: string
      type: 'wire'
      from: VlabsPinRef
      to: VlabsPinRef
      color?: string
    }
  | {
      id: string
      type: 'resistor'
      ohms: number
      mountedAt: VlabsMountPoint
    }
  | {
      id: string
      type: 'capacitor'
      capacitance: number
      mountedAt: VlabsMountPoint
    }
  | {
      id: string
      type: 'inductor'
      henrys: number
      mountedAt: VlabsMountPoint
    }
  | {
      id: string
      type: 'led'
      color: string
      mountedAt: VlabsMountPoint
    }
  | {
      id: string
      type: 'diode' | 'zener'
      mountedAt: VlabsMountPoint
      vz?: number
      model?: string
    }
  | {
      id: string
      type: string
      mountedAt?: VlabsMountPoint
      [key: string]: unknown
    }

/** Wire-format blob: either a full circuit or a bare components array. */
export type VlabsCircuitJson = {
  id?: string
  title?: string
  description?: string
  components: VlabsComponent[]
}
