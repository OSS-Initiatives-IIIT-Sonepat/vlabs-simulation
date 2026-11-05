/**
 * Curated VLabs lab JSON → simulator layouts (bundled; no fetch in Vite).
 */
import type { CircuitLayout } from '../model/types'
import ohmsLaw from '../../examples/vlabs/ohms-law.json'
import { vlabsToLayout, type ConvertResult } from './vlabs-to-layout'
import type { VlabsCircuitJson } from './vlabs-types'

export type VlabsLabId = 'ohms-law'

const LAB_JSON: Record<VlabsLabId, VlabsCircuitJson> = {
  'ohms-law': ohmsLaw as VlabsCircuitJson,
}

const LAB_TITLES: Record<VlabsLabId, string> = {
  'ohms-law': "VLabs: Ohm's Law",
}

export function listVlabsLabs(): { id: VlabsLabId; title: string }[] {
  return (Object.keys(LAB_JSON) as VlabsLabId[]).map((id) => ({
    id,
    title: LAB_TITLES[id],
  }))
}

export function loadVlabsLab(id: string): ConvertResult | null {
  if (!(id in LAB_JSON)) return null
  const labId = id as VlabsLabId
  return vlabsToLayout(LAB_JSON[labId], {
    name: LAB_TITLES[labId],
    supplyVolts: 5,
  })
}

export function vlabsLabLayout(id: string): CircuitLayout | null {
  return loadVlabsLab(id)?.layout ?? null
}
