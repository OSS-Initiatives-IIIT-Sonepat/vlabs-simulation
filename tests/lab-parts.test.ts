/**
 * JFETs, the wattmeter, AC sources with a phase, and a transistor's leakage
 * and high-injection regions. Expected values come from the device equations.
 */
import { describe, expect, it } from 'vitest'
import { SimEngine } from '../src/sim/engine'
import { VT } from '../src/sim/device-api'
import { validateLayout } from '../src/model/validate'
import type { CircuitLayout, ComponentInstance, ParamValue } from '../src/model/types'
import { layout, leads, twoLead, wire } from './helpers'

const part = (id: string, type: string, params?: Record<string, ParamValue>): ComponentInstance => ({ id, type, params })
const R = (id: string, a: string, b: string, resistance: number) => twoLead(id, 'resistor', a, b, { resistance })

function read(l: CircuitLayout, dt = 1e-4) {
  expect(validateLayout(l).errors).toEqual([])
  const e = new SimEngine(l)
  e.advance(0.25, dt)
  expect(e.issues.filter((i) => i.level === 'error' || /converge|singular|numerical/.test(i.message))).toEqual([])
  const t = e.telemetry()
  return (id: string) => t.components[id].reading!.value
}

describe('JFET', () => {
  /** Gate and drain on their own supplies, common source, ammeter in the drain. */
  const bench = (type: 'njfet' | 'pjfet', vgs: number, vds: number) => {
    const n = type === 'njfet'
    // PS_D's minus is ground for the N part; both supplies are turned round for the P part
    return layout(
      [
        part('PS_D', 'power_supply', { voltage: Math.abs(vds) }),
        part('PS_G', 'power_supply', { voltage: Math.abs(vgs) }),
        leads('Q1', type, ['a10', 'a11', 'a12']),
        part('AM', 'ammeter'),
        part('AG', 'ammeter'),
      ],
      [
        wire(n ? 'PS_D:+' : 'PS_D:-', 'AM:+'),
        wire('AM:COM', 'b10'),
        wire(n ? 'PS_D:-' : 'PS_D:+', 'b11'),
        wire(vgs <= 0 ? 'PS_G:-' : 'PS_G:+', 'AG:+'),
        wire('AG:COM', 'b12'),
        wire(vgs <= 0 ? 'PS_G:+' : 'PS_G:-', 'c11'),
      ],
    )
  }
  const LAMBDA = 0.01
  const id = (idss: number, vp: number, vgs: number, vds: number) => {
    const ov = vgs + vp
    if (ov <= 0) return 0
    const cl = 1 + LAMBDA * vds
    return vds < ov ? (idss * (2 * ov * vds - vds * vds) * cl) / vp ** 2 : idss * (ov / vp) ** 2 * cl
  }

  it.each([
    [0, 10],
    [-1, 10],
    [-2, 10],
    [0, 1],
    [-1, 0.5],
    [-3.5, 10],
  ])('N-channel follows the square law at VGS %d, VDS %d', (vgs, vds) => {
    const at = read(bench('njfet', vgs, vds))
    expect(at('AM')).toBeCloseTo(id(3e-3, 3, vgs, vds), 6)
    expect(Math.abs(at('AG'))).toBeLessThan(1e-7) // the gate is a reverse-biased junction
  })

  it.each([
    [0, 10],
    [1, 10],
    [2, 10],
    [1, 0.5],
    [3.5, 10],
  ])('P-channel mirrors it at VGS +%d, VDS −%d', (vgs, vds) => {
    const at = read(bench('pjfet', vgs, vds))
    expect(-at('AM')).toBeCloseTo(id(2.5e-3, 3, -vgs, vds), 6)
    expect(Math.abs(at('AG'))).toBeLessThan(1e-7)
  })

  it('conducts through the gate when that junction is forward biased', () => {
    // gate at +0.65 V: IS·exp(V/VT) to the source, next to nothing to a drain at 10 V
    const at = read(bench('njfet', 0.65, 10))
    expect(at('AG') / (1e-14 * Math.exp(0.65 / VT))).toBeCloseTo(1, 1)
  })
})

describe('AC source phase and wattmeter', () => {
  const V = 100
  const source = (id: string, phase: number) => part(id, 'ac_source', { voltage: V, phase, resistance: 0.001 })

  it('two sources 120° apart have √3 times the voltage between them', () => {
    const at = read(
      layout(
        [source('A', 0), source('B', -120), part('VM', 'voltmeter', { mode: 'AC V' })],
        [wire('A:N', 'top-0'), wire('B:N', 'top-1'), wire('A:L', 'VM:+'), wire('B:L', 'VM:COM')],
      ),
    )
    expect(at('VM')).toBeCloseTo(V * Math.sqrt(3), 0)
  })

  it('reads V·I·cos φ, and negative with the current coil turned round', () => {
    const [ohms, henrys] = [100, 0.2]
    const xl = 2 * Math.PI * 50 * henrys
    const want = (V * V * ohms) / (ohms ** 2 + xl ** 2)
    const circuit = (m: string, l: string) =>
      layout(
        [
          source('A', 0),
          { ...part('W', 'wattmeter'), pos: { x: 20, z: -8 } },
          R('R1', 'a5', 'a10', ohms),
          twoLead('L1', 'inductor', 'b10', 'b15', { inductance: henrys }),
        ],
        [wire('A:L', `W:${m}`), wire(`W:${l}`, 'c5'), wire('W:C', 'd5'), wire('A:N', 'c15'), wire('W:V', 'd15')],
      )
    expect(read(circuit('M', 'L'))('W') / want).toBeCloseTo(1, 1)
    expect(read(circuit('L', 'M'))('W') / want).toBeCloseTo(-1, 1)
  })

  it('two wattmeters add up to the power of an unbalanced three-wire load', () => {
    const loads = [50, 80, 120]
    const parts = [source('A', 0), source('B', -120), source('C', 120), { ...part('W1', 'wattmeter'), pos: { x: 5, z: -8 } }, { ...part('W2', 'wattmeter'), pos: { x: 20, z: -8 } }]
    loads.forEach((r, k) => parts.push(R(`R${k}`, `a${5 + 5 * k}`, 'a30', r)))
    // resistors cannot share one hole: give each its own on the star strip
    loads.forEach((_, k) => (parts[5 + k] = R(`R${k}`, `a${5 + 5 * k}`, `${'bcd'[k]}30`, loads[k])))
    const at = read(
      layout(parts, [
        ...['A', 'B', 'C'].map((s, k) => wire(`${s}:N`, `top-${k}`)),
        wire('A:L', 'W1:M'), wire('W1:L', 'b5'), wire('W1:C', 'c5'), wire('W1:V', 'c10'),
        wire('B:L', 'b10'),
        wire('C:L', 'W2:M'), wire('W2:L', 'b15'), wire('W2:C', 'c15'), wire('W2:V', 'd10'),
      ]),
    )
    // Millman for the floating star point
    const e = [0, -120, 120].map((d) => [V * Math.cos((d * Math.PI) / 180), V * Math.sin((d * Math.PI) / 180)])
    const g = loads.reduce((s, r) => s + 1 / r, 0)
    const n = [0, 1].map((k) => e.reduce((s, v, j) => s + v[k] / loads[j], 0) / g)
    const want = e.reduce((s, v, j) => s + ((v[0] - n[0]) ** 2 + (v[1] - n[1]) ** 2) / loads[j], 0)
    expect((at('W1') + at('W2')) / want).toBeCloseTo(1, 2)
  })
})

describe('Gummel regions of the BC547B', () => {
  /** Emitter grounded, base and collector on supplies, VCB = 0. */
  const gummel = (vbe: number, model: string) => {
    const at = read(
      layout(
        [
          part('PS', 'power_supply', { voltage: vbe, resistance: 0.001 }),
          leads('Q1', 'npn', ['a10', 'a11', 'a12'], { model }),
          part('IB', 'ammeter'),
          part('IC', 'ammeter'),
        ],
        [
          wire('PS:-', 'b10'),
          wire('PS:+', 'IB:+'), wire('IB:COM', 'b11'),
          wire('IB:+', 'IC:+'), wire('IC:COM', 'b12'),
        ],
      ),
    )
    return { ib: at('IB'), ic: at('IC') }
  }
  const [IS, BF, ISE, NE, IKF] = [1.8e-14, 290, 5e-14, 1.8, 0.08]

  it.each([0.52, 0.58, 0.65, 0.75])('matches the equations at VBE = %d V', (vbe) => {
    const { ib, ic } = gummel(vbe, 'BC547B')
    const f = IS * Math.exp(vbe / VT)
    const want = (2 * f) / (1 + Math.sqrt(1 + (4 * f) / IKF))
    // the ammeters' 0.01 Ω costs a little at the top end
    expect(Math.abs(ic / want - 1)).toBeLessThan(0.03)
    expect(Math.abs(ib / (f / BF + ISE * Math.exp(vbe / (NE * VT))) - 1)).toBeLessThan(0.03)
  })

  it('leaves the plain BC547 with one gain everywhere', () => {
    for (const vbe of [0.5, 0.7]) {
      const { ib, ic } = gummel(vbe, 'BC547')
      expect(ic / ib / 290).toBeCloseTo(1, 1)
    }
  })
})
