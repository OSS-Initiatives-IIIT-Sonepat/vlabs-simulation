/**
 * Replicate semester-01 VLabs experiments in the simulator and check the readings.
 *
 * Breadboard JSON is converted through vlabsToLayout. Where the published
 * observation table disagrees with the procedure (or with KCL/KVL), the
 * expected value is the circuit the procedure actually describes.
 */
import { describe, expect, it, afterEach } from 'vitest'
import { SimEngine } from '../src/sim/engine'
import { LED_FULL_CURRENT, LED_VF, VT } from '../src/sim/devices'
import { vlabsToLayout, type VlabsComponent } from '../src/bridge'
import { validateLayout } from '../src/model/validate'
import type { CircuitLayout } from '../src/model/types'
import { useStore } from '../src/state/store'
import { layout, twoLead, wire, type EngineLike } from './helpers'

const NVT_LED = 2 * VT
const DIODE_IS = 1e-12
const DIODE_NVT = 1.2 * VT

function run(l: CircuitLayout, seconds = 0.02): SimEngine {
  const res = validateLayout(l)
  expect(res.ok, res.errors?.join('; ')).toBe(true)
  const engine = new SimEngine(res.layout!)
  const fatal = engine.issues.filter((i) => i.level === 'error')
  expect(fatal, fatal.map((i) => i.message).join('; ')).toEqual([])
  engine.advance(seconds)
  return engine
}

function volts(engine: EngineLike, id: string, pin: string): number {
  const v = engine.telemetry().components[id]?.pinVoltages?.[pin]
  if (v === undefined || Number.isNaN(v)) throw new Error(`no voltage for ${id}.${pin}`)
  return v
}

function amps(engine: EngineLike, id: string): number {
  const i = engine.telemetry().components[id]?.current
  if (i === undefined || Number.isNaN(i)) throw new Error(`no current for ${id}`)
  return i
}

/** Solve (Vs − v)/R = Is (e^{v/nVt} − 1) for the junction voltage. */
function shockleyDrop(vs: number, r: number, isat: number, nVt: number): { v: number; i: number } {
  let v = Math.min(vs * 0.5, nVt * 20)
  for (let n = 0; n < 40; n++) {
    const u = Math.min(v / nVt, 80)
    const e = Math.exp(u)
    const id = isat * (e - 1)
    const gd = (isat * e) / nVt
    const f = (vs - v) / r - id
    const df = -1 / r - gd
    const step = f / df
    v -= Math.abs(step) > 0.2 ? Math.sign(step) * 0.2 : step
  }
  return { v, i: (vs - v) / r }
}

function dividerNode(v1: number, v2: number, r1: number, r2: number, r3: number): number {
  return (v1 / r1 + v2 / r2) / (1 / r1 + 1 / r2 + 1 / r3)
}

describe("Ohm's law", () => {
  const components: VlabsComponent[] = [
    { id: 'bb', type: 'breadboard' },
    { id: 'r1', type: 'resistor', ohms: 1000, mountedAt: { board: 'bb', col: 5, row: 'c' } },
    { id: 'led1', type: 'led', color: 'green', mountedAt: { board: 'bb', col: 10, row: 'c' } },
    {
      id: 'w_vcc',
      type: 'wire',
      color: 'red',
      from: { board: 'bb', rail: 'vcc_top', col: 5 },
      to: { component: 'r1', end: 'p1' },
    },
    {
      id: 'w_r1_led',
      type: 'wire',
      color: 'orange',
      from: { component: 'r1', end: 'p2' },
      to: { led: 'led1', end: 'anode' },
    },
    {
      id: 'w_gnd',
      type: 'wire',
      color: 'black',
      from: { led: 'led1', end: 'cathode' },
      to: { board: 'bb', rail: 'gnd_top', col: 11 },
    },
  ]

  it('series 1 kΩ + green LED obeys KVL, equal branch current, and V/I = 1 kΩ', () => {
    const { layout: raw, warnings } = vlabsToLayout(components, { supplyVolts: 5 })
    expect(warnings.filter((w) => w.startsWith('No free') || w.startsWith('Skipped'))).toEqual([])
    const engine = run(raw)
    const vr = volts(engine, 'r1', 'p1') - volts(engine, 'r1', 'p2')
    const vled = volts(engine, 'led1', 'anode') - volts(engine, 'led1', 'cathode')
    const vs = volts(engine, 'PS1', '+') - volts(engine, 'PS1', '-')
    const ir = amps(engine, 'r1')
    const iled = amps(engine, 'led1')
    const isat = LED_FULL_CURRENT / (Math.exp(LED_VF.green / NVT_LED) - 1)
    const expected = shockleyDrop(5, 1000, isat, NVT_LED)

    expect(Math.abs(ir - iled)).toBeLessThan(1e-6)
    expect(Math.abs(vr + vled - vs)).toBeLessThan(0.01)
    expect(vr / ir).toBeCloseTo(1000, 0)
    expect(vled).toBeCloseTo(expected.v, 2)
    expect(ir).toBeCloseTo(expected.i, 5)
    expect(engine.telemetry().components.led1?.ledBrightness ?? 0).toBeGreaterThan(0.05)
    expect(engine.time).toBeGreaterThan(0.019)
  })

  it('a lone 1 kΩ tracks V = IR from 1 V to 10 V (the observation sweep)', () => {
    const lone = run(
      layout(
        [
          { id: 'PS1', type: 'power_supply', params: { voltage: 1 } },
          twoLead('r1', 'resistor', 'c5', 'c8', { resistance: 1000 }),
        ],
        [wire('PS1:+', 'a5'), wire('PS1:-', 'top-0'), wire('a8', 'top-1')],
      ),
      0.01,
    )
    // Published "measured" column is 1% below theory (5 V → 4.95 V). The ratio is 1.0 kΩ.
    for (const supply of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      lone.setRuntimeParam('PS1', 'voltage', supply)
      lone.advance(0.01)
      const vr = volts(lone, 'r1', 'p1') - volts(lone, 'r1', 'p2')
      const ir = amps(lone, 'r1')
      expect(vr / ir).toBeCloseTo(1000, 0)
      expect(ir * 1000).toBeCloseTo(supply, 2)
      expect(vr).toBeCloseTo(supply, 2)
    }
  })
})

describe("Thevenin and Norton", () => {
  const thevenin: VlabsComponent[] = [
    { id: 'bb', type: 'breadboard' },
    { id: 'r1', type: 'resistor', ohms: 1000, mountedAt: { board: 'bb', col: 3, row: 'c' } },
    { id: 'r2', type: 'resistor', ohms: 2200, mountedAt: { board: 'bb', col: 9, row: 'c' } },
    { id: 'r_load', type: 'resistor', ohms: 3300, mountedAt: { board: 'bb', col: 15, row: 'c' } },
    {
      id: 'w_vcc_r1',
      type: 'wire',
      from: { board: 'bb', rail: 'vcc_top', col: 3 },
      to: { component: 'r1', end: 'p1' },
    },
    {
      id: 'w_r1_r2',
      type: 'wire',
      from: { component: 'r1', end: 'p2' },
      to: { component: 'r2', end: 'p1' },
    },
    {
      id: 'w_r2_gnd',
      type: 'wire',
      from: { component: 'r2', end: 'p2' },
      to: { board: 'bb', rail: 'gnd_top', col: 12 },
    },
    {
      id: 'w_r2_rload',
      type: 'wire',
      from: { component: 'r2', end: 'p1' },
      to: { component: 'r_load', end: 'p1' },
    },
    {
      id: 'w_rload_gnd',
      type: 'wire',
      from: { component: 'r_load', end: 'p2' },
      to: { board: 'bb', rail: 'gnd_top', col: 18 },
    },
  ]

  const VTH = 9 * (2200 / 3200) // 6.1875 V
  const RTH = (1000 * 2200) / 3200 // 687.5 Ω
  const VL = (VTH * 3300) / (RTH + 3300) // 5.1207 V

  it('9 V divider with 3.3 kΩ load matches Vth, Rth, and VL', () => {
    const { layout: raw } = vlabsToLayout(thevenin, { supplyVolts: 9 })
    const engine = run(raw)
    const vl = volts(engine, 'r_load', 'p1') - volts(engine, 'r_load', 'p2')
    const vr2 = volts(engine, 'r2', 'p1') - volts(engine, 'r2', 'p2')
    const i1 = amps(engine, 'r1')
    const i2 = amps(engine, 'r2')
    const il = amps(engine, 'r_load')
    expect(vl).toBeCloseTo(VL, 2)
    expect(vr2).toBeCloseTo(vl, 2)
    expect(i1).toBeCloseTo(i2 + il, 6)
    expect(vl / il).toBeCloseTo(3300, 0)
    // I_N = Vth / Rth = 9.00 mA, and VL = I_N · (Rth ∥ RL)
    const inorton = VTH / RTH
    expect(inorton * 1000).toBeCloseTo(9, 2)
    expect(vl).toBeCloseTo(inorton * ((RTH * 3300) / (RTH + 3300)), 2)
  })

  it('open-circuit voltage is Vth and a short draws I_N', () => {
    const open = thevenin.filter((c) => c.id !== 'r_load' && c.id !== 'w_r2_rload' && c.id !== 'w_rload_gnd')
    const oc = run(vlabsToLayout(open, { supplyVolts: 9 }).layout)
    const vth = volts(oc, 'r2', 'p1')
    expect(vth).toBeCloseTo(VTH, 2)

    const shorted = thevenin.map((c) =>
      c.id === 'r_load' && c.type === 'resistor' ? { ...c, ohms: 0.001 } : c,
    )
    const sc = run(vlabsToLayout(shorted, { supplyVolts: 9 }).layout)
    expect(amps(sc, 'r_load') * 1000).toBeCloseTo(9, 1)
  })
})

describe("Kirchhoff and superposition", () => {
  function twoSource(v1: number, v2: number, r3 = 3300) {
    return layout(
      [
        { id: 'PS1', type: 'power_supply', params: { voltage: v1 } },
        { id: 'PS2', type: 'power_supply', params: { voltage: v2 } },
        twoLead('r1', 'resistor', 'c5', 'c8', { resistance: 1000 }),
        twoLead('r2', 'resistor', 'c20', 'c16', { resistance: 2200 }),
        twoLead('r3', 'resistor', 'f8', 'f14', { resistance: r3 }),
      ],
      [
        wire('PS1:-', 'top-0'),
        wire('PS2:-', 'top-1'),
        wire('PS1:+', 'a5'),
        wire('PS2:+', 'a20'),
        wire('d16', 'd8'),
        wire('e8', 'g8'),
        wire('g14', 'top-2'),
      ],
    )
  }

  it('9 V and 6 V into 1 kΩ, 2.2 kΩ, and 3.3 kΩ satisfy KCL and KVL', () => {
    const engine = run(twoSource(9, 6))
    const va = volts(engine, 'r1', 'p2')
    const i1 = amps(engine, 'r1')
    const i2 = amps(engine, 'r2')
    const i3 = amps(engine, 'r3')
    const expected = dividerNode(9, 6, 1000, 2200, 3300)
    expect(va).toBeCloseTo(expected, 2)
    expect(i1 + i2 - i3).toBeCloseTo(0, 6)
    const vr1 = volts(engine, 'r1', 'p1') - va
    const vr3 = va - volts(engine, 'r3', 'p2')
    expect(9 - vr1 - vr3).toBeCloseTo(0, 2)
    expect(i3 * 1000).toBeCloseTo((expected / 3300) * 1000, 2)
  })

  it('load current with both sources equals the sum of the single-source currents', () => {
    const both = run(twoSource(9, 6))
    const iBoth = amps(both, 'r3')
    const only1 = run(twoSource(9, 0))
    const only2 = run(twoSource(0, 6))
    expect(amps(only1, 'r3') + amps(only2, 'r3')).toBeCloseTo(iBoth, 5)
    expect(iBoth * 1000).toBeCloseTo((dividerNode(9, 6, 1000, 2200, 3300) / 3300) * 1000, 2)
  })
})

describe('diode and RC', () => {
  it('1N4148 forward drop and current match the Shockley model; reverse blocks', () => {
    const forward = run(
      layout(
        [
          { id: 'PS1', type: 'power_supply', params: { voltage: 5 } },
          twoLead('r1', 'resistor', 'c5', 'c8', { resistance: 1000 }),
          twoLead('d1', 'diode', 'c12', 'c15'),
        ],
        [wire('PS1:+', 'a5'), wire('PS1:-', 'top-0'), wire('a8', 'a12'), wire('a15', 'top-1')],
      ),
    )
    const vd = volts(forward, 'd1', 'anode') - volts(forward, 'd1', 'cathode')
    const id = amps(forward, 'd1')
    const expected = shockleyDrop(5, 1000, DIODE_IS, DIODE_NVT)
    expect(vd).toBeGreaterThan(0.6)
    expect(vd).toBeLessThan(0.8)
    expect(vd).toBeCloseTo(expected.v, 2)
    expect(id).toBeCloseTo(expected.i, 4)
    expect(amps(forward, 'r1')).toBeCloseTo(id, 6)

    const reverse = run(
      layout(
        [
          { id: 'PS1', type: 'power_supply', params: { voltage: 5 } },
          twoLead('r1', 'resistor', 'c5', 'c8', { resistance: 1000 }),
          twoLead('d1', 'diode', 'c15', 'c12'),
        ],
        [wire('PS1:+', 'a5'), wire('PS1:-', 'top-0'), wire('a8', 'a12'), wire('a15', 'top-1')],
      ),
    )
    expect(Math.abs(amps(reverse, 'd1'))).toBeLessThan(1e-6)
    const vr = volts(reverse, 'd1', 'cathode') - volts(reverse, 'd1', 'anode')
    expect(vr).toBeCloseTo(5, 1)
  })

  it('RC step reaches 63.2% of 5 V at τ = RC', () => {
    const r = 10_000
    const c = 1e-7
    const rout = 50 // function-generator source resistance
    const tau = (r + rout) * c
    const engine = run(
      layout(
        [
          { id: 'PS1', type: 'power_supply', params: { voltage: 5 } },
          {
            id: 'FG',
            type: 'function_generator',
            params: { waveform: 'square', frequency: 100, amplitude: 2.5, offset: 2.5 },
          },
          twoLead('r', 'resistor', 'c5', 'c8', { resistance: r }),
          twoLead('c', 'capacitor', 'b8', 'b14', { capacitance: c }),
        ],
        [
          wire('PS1:-', 'top-0'),
          wire('PS1:+', 'top+0'),
          wire('FG:gnd', 'top-1'),
          wire('FG:out', 'a5'),
          wire('a14', 'top-2'),
        ],
      ),
      0,
    )
    let crossed = -1
    const dt = 2e-5
    for (let n = 0; n < 400; n++) {
      engine.advance(dt, dt)
      const vc = volts(engine, 'c', 'p1')
      if (crossed < 0 && vc >= 5 * (1 - Math.exp(-1))) crossed = engine.time
    }
    expect(crossed).toBeGreaterThan(0)
    expect(crossed).toBeCloseTo(tau, 4)
    const at5 = run(
      layout(
        [
          { id: 'PS1', type: 'power_supply', params: { voltage: 5 } },
          {
            id: 'FG',
            type: 'function_generator',
            params: { waveform: 'square', frequency: 100, amplitude: 2.5, offset: 2.5 },
          },
          twoLead('r', 'resistor', 'c5', 'c8', { resistance: r }),
          twoLead('c', 'capacitor', 'b8', 'b14', { capacitance: c }),
        ],
        [
          wire('PS1:-', 'top-0'),
          wire('PS1:+', 'top+0'),
          wire('FG:gnd', 'top-1'),
          wire('FG:out', 'a5'),
          wire('a14', 'top-2'),
        ],
      ),
      0.005,
    )
    const vc = volts(at5, 'c', 'p1')
    const theory = 5 * (1 - Math.exp(-0.005 / tau))
    expect(vc).toBeCloseTo(theory, 2)
    expect(vc).toBeGreaterThan(4.9)
    expect(vc).toBeLessThan(5)
  })
})

describe('timer is the engine clock', () => {
  const q: FrameRequestCallback[] = []
  const realRaf = globalThis.requestAnimationFrame
  const realCancel = globalThis.cancelAnimationFrame

  afterEach(() => {
    useStore.getState().resetSim()
    globalThis.requestAnimationFrame = realRaf
    globalThis.cancelAnimationFrame = realCancel
    q.length = 0
  })

  it('play advances simTime, pause holds it, reset returns it to 0', () => {
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      q.push(cb)
      return q.length
    }) as typeof requestAnimationFrame
    globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame

    const { layout: raw } = vlabsToLayout(
      [
        { id: 'bb', type: 'breadboard' },
        { id: 'r1', type: 'resistor', ohms: 1000, mountedAt: { board: 'bb', col: 5, row: 'c' } },
        {
          id: 'w1',
          type: 'wire',
          from: { board: 'bb', rail: 'vcc_top', col: 5 },
          to: { component: 'r1', end: 'p1' },
        },
        {
          id: 'w2',
          type: 'wire',
          from: { component: 'r1', end: 'p2' },
          to: { board: 'bb', rail: 'gnd_top', col: 8 },
        },
      ],
      { supplyVolts: 5 },
    )
    expect(useStore.getState().loadLayout(raw).ok).toBe(true)
    expect(useStore.getState().simTime).toBe(0)
    expect(useStore.getState().running).toBe(false)

    useStore.getState().startSim()
    expect(useStore.getState().running).toBe(true)
    const frame = q.shift()
    expect(frame).toBeTypeOf('function')
    frame!(1000)
    const t1 = useStore.getState().simTime
    const i1 = useStore.getState().telemetry?.components.r1?.current
    expect(t1).toBeGreaterThan(0.005)
    expect(i1).toBeCloseTo(0.005, 4)

    const frame2 = q.shift()
    frame2!(1200)
    const t2 = useStore.getState().simTime
    expect(t2).toBeGreaterThan(t1)

    useStore.getState().stopSim()
    expect(useStore.getState().running).toBe(false)
    const held = useStore.getState().simTime
    const extra = q.shift()
    if (extra) extra(1500)
    expect(useStore.getState().simTime).toBe(held)
    expect(useStore.getState().telemetry?.components.r1?.current).toBeCloseTo(0.005, 4)

    useStore.getState().resetSim()
    expect(useStore.getState().simTime).toBe(0)
    expect(useStore.getState().running).toBe(false)
    expect(useStore.getState().telemetry).toBeNull()
  })
})
