import { describe, expect, it } from 'vitest'
import { validateLayout } from '../src/model/validate'
import {
  isVlabsCircuitJson,
  layoutFromUnknownJson,
  loadVlabsLab,
  vlabsToLayout,
} from '../src/bridge'
import ohmsLaw from '../examples/vlabs/ohms-law.json'

describe('vlabs → simulator bridge', () => {
  it('detects VLabs ohms-law JSON', () => {
    expect(isVlabsCircuitJson(ohmsLaw)).toBe(true)
  })

  it('converts ohms-law with resistor, LED, rails, and injected PSU', () => {
    const { layout, warnings } = vlabsToLayout(ohmsLaw as never, { supplyVolts: 5 })
    expect(warnings.filter((w) => w.startsWith('Skipped unsupported'))).toHaveLength(0)

    const types = layout.components.map((c) => c.type).sort()
    expect(types).toEqual(['led', 'power_supply', 'resistor'])

    const r1 = layout.components.find((c) => c.id === 'r1')
    expect(r1?.holes).toEqual(['c5', 'c8'])
    expect(r1?.params?.resistance).toBe(1000)

    const led = layout.components.find((c) => c.id === 'led1')
    expect(led?.holes).toEqual(['c10', 'c11'])
    expect(led?.params?.color).toBe('green')

    expect(layout.wires.some((w) => w.from === 'PS1:+' && w.to === 'top+0')).toBe(true)
    expect(layout.wires.some((w) => w.from === 'top+5' || w.to === 'top+5')).toBe(true)
    expect(layout.wires.some((w) => w.from === 'top-11' || w.to === 'top-11')).toBe(true)
  })

  it('produces a layout that validates', () => {
    const { layout } = loadVlabsLab('ohms-law')!
    const res = validateLayout(layout)
    expect(res.ok, res.errors?.join('; ')).toBe(true)
  })

  it('layoutFromUnknownJson routes VLabs vs a native layout', () => {
    const v = layoutFromUnknownJson(ohmsLaw)
    expect(v.source).toBe('vlabs')
    expect(v.layout.components.some((c) => c.type === 'power_supply')).toBe(true)

    const native = {
      version: 1 as const,
      components: [{ id: 'PS1', type: 'power_supply', params: { voltage: 5 } }],
      wires: [{ id: 'w1', from: 'PS1:+', to: 'top+0' }],
    }
    const o = layoutFromUnknownJson(native)
    expect(o.source).toBe('simulator')
  })
})
