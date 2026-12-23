/**
 * Lab circuits shown in the More sheet and via ?lab=<id>.
 * VLabs JSON is converted through the bridge. Native layouts are boards
 * wired to the same values as those labs.
 */
import type { CircuitLayout } from '../model/types'
import type { VlabsCircuitJson } from './vlabs-types'
import { vlabsToLayout, type ConvertResult } from './vlabs-to-layout'

import ohmsLaw from '../../examples/vlabs/ohms-law.json'
import thevenin from '../../examples/vlabs/thevenin.json'
import norton from '../../examples/vlabs/norton.json'
import zenerReg from '../../examples/vlabs/zener-regulator.json'
import kirchhoff from '../../examples/labs/kirchhoff.json'
import diode from '../../examples/labs/diode.json'
import rc from '../../examples/labs/rc.json'
import rlc from '../../examples/labs/rlc.json'
import halfWave from '../../examples/labs/half-wave.json'
import halfWaveFilter from '../../examples/labs/half-wave-filter.json'
import bjtSwitch from '../../examples/labs/bjt-switch.json'
import nandGate from '../../examples/labs/nand-gate.json'
import follower from '../../examples/labs/op-amp-follower.json'
import bridgeRectifier from '../../examples/labs/bridge-rectifier.json'
import adder from '../../examples/labs/adder-4bit.json'
import counter from '../../examples/labs/counter-74161.json'

export type VlabsLabId =
  | 'ohms-law'
  | 'thevenin'
  | 'norton'
  | 'kirchhoff'
  | 'diode'
  | 'zener-regulator'
  | 'rc'
  | 'rlc'
  | 'half-wave'
  | 'half-wave-filter'
  | 'bjt-switch'
  | 'nand-gate'
  | 'op-amp-follower'
  | 'bridge-rectifier'
  | 'adder-4bit'
  | 'counter-74161'

type LabEntry = {
  title: string
  vlabs?: { json: VlabsCircuitJson; supplyVolts: number }
  native?: CircuitLayout
}

const LABS: Record<VlabsLabId, LabEntry> = {
  'ohms-law': { title: "VLabs: Ohm's Law", vlabs: { json: ohmsLaw as VlabsCircuitJson, supplyVolts: 5 } },
  thevenin: { title: 'VLabs: Thevenin', vlabs: { json: thevenin as VlabsCircuitJson, supplyVolts: 9 } },
  norton: { title: 'VLabs: Norton', vlabs: { json: norton as VlabsCircuitJson, supplyVolts: 9 } },
  kirchhoff: { title: 'VLabs: Kirchhoff and superposition', native: kirchhoff as unknown as CircuitLayout },
  diode: { title: 'VLabs: PN junction diode', native: diode as unknown as CircuitLayout },
  'zener-regulator': {
    title: 'VLabs: Zener regulator',
    vlabs: { json: zenerReg as VlabsCircuitJson, supplyVolts: 12 },
  },
  rc: { title: 'VLabs: RC transient', native: rc as unknown as CircuitLayout },
  rlc: { title: 'VLabs: Series RLC', native: rlc as unknown as CircuitLayout },
  'half-wave': { title: 'VLabs: Half-wave rectifier', native: halfWave as unknown as CircuitLayout },
  'half-wave-filter': { title: 'VLabs: Half-wave with capacitor filter', native: halfWaveFilter as unknown as CircuitLayout },
  'bjt-switch': { title: 'VLabs: Transistor switch', native: bjtSwitch as unknown as CircuitLayout },
  'nand-gate': { title: 'VLabs: NAND gate', native: nandGate as unknown as CircuitLayout },
  'op-amp-follower': { title: 'VLabs: Op-amp follower', native: follower as unknown as CircuitLayout },
  'bridge-rectifier': { title: 'VLabs: Bridge rectifier with filter', native: bridgeRectifier as unknown as CircuitLayout },
  'adder-4bit': { title: 'VLabs: 4-bit adder', native: adder as unknown as CircuitLayout },
  'counter-74161': { title: 'VLabs: 4-bit synchronous counter', native: counter as unknown as CircuitLayout },
}

export function listVlabsLabs(): { id: VlabsLabId; title: string }[] {
  return (Object.keys(LABS) as VlabsLabId[]).map((id) => ({ id, title: LABS[id].title }))
}

export function loadVlabsLab(id: string): ConvertResult | null {
  if (!(id in LABS)) return null
  const lab = LABS[id as VlabsLabId]
  if (lab.native) return { layout: lab.native, warnings: [] }
  const src = lab.vlabs!
  return vlabsToLayout(src.json, { name: lab.title, supplyVolts: src.supplyVolts })
}

export function vlabsLabLayout(id: string): CircuitLayout | null {
  return loadVlabsLab(id)?.layout ?? null
}
