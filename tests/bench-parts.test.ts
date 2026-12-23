/**
 * Meters, AC source, battery, transformers, rectifier, transistors by part
 * number, op-amps on a dual rail, second board row, and 0 V detection.
 * Expected values come from the circuit equations, not from the simulator.
 */
import { describe, expect, it } from 'vitest'
import { SimEngine } from '../src/sim/engine'
import { formatReading } from '../src/sim/bench-devices'
import { VT } from '../src/sim/device-api'
import { validateLayout } from '../src/model/validate'
import type { CircuitLayout, ComponentInstance, ParamValue, Wire } from '../src/model/types'
import { dip, entryOf, layout, leads, pinHole, poweredLayout, sampleNet, tap, twoLead, wire } from './helpers'

const part = (id: string, type: string, params?: Record<string, ParamValue>): ComponentInstance => ({ id, type, params })
const R = (id: string, a: string, b: string, resistance: number) => twoLead(id, 'resistor', a, b, { resistance })

function run(l: CircuitLayout, seconds = 0.25): SimEngine {
  const e = new SimEngine(l)
  expect(e.issues).toEqual([])
  e.advance(seconds)
  expect(e.issues.filter((i) => /converge|singular|numerical/.test(i.message))).toEqual([])
  return e
}
const reading = (e: SimEngine, id: string) => e.telemetry().components[id].reading!
const near = (got: number, want: number, rel = 0.01) =>
  expect(Math.abs(got - want), `got ${got}, want ${want}`).toBeLessThanOrEqual(Math.abs(want) * rel)

describe('meters', () => {
  // 5 V across 2k + 3k, ammeter in the ground return
  const divider = () =>
    layout(
      [
        part('PS1', 'power_supply', { voltage: 5 }),
        R('R1', 'a5', 'a10', 2000),
        R('R2', 'b10', 'a15', 3000),
        part('VM', 'voltmeter'),
        part('AM', 'ammeter'),
      ],
      [
        wire('PS1:+', 'b5'),
        wire('VM:+', 'c10'),
        wire('VM:COM', 'b15'),
        wire('AM:+', 'c15'),
        wire('AM:COM', 'top-0'),
        wire('PS1:-', 'top-1'),
      ],
    )

  it('voltmeter and ammeter read a divider', () => {
    const e = run(divider())
    near(reading(e, 'VM').value, 3, 0.001)
    near(reading(e, 'AM').value, 1e-3, 0.001)
    expect(reading(e, 'VM').text).toMatch(/^(3\.00\d|2\.999) V$/)
    expect(reading(e, 'AM').text).toMatch(/^(1\.00\d m|999\.\d µ)A$/)
  })

  it('reversed leads read negative', () => {
    const l = divider()
    l.wires = l.wires.map((w) => ({ ...w, from: w.from.replace(/^VM:(\+|COM)$/, (_, p) => (p === '+' ? 'VM:COM' : 'VM:+')) }))
    near(reading(run(l), 'VM').value, -3, 0.001)
  })

  it('a reading follows the supply knob', () => {
    const e = run(divider())
    e.setRuntimeParam('PS1', 'voltage', 10)
    e.advance(0.25)
    near(reading(e, 'VM').value, 6, 0.001)
  })

  it('the 10 MΩ input loads a high-resistance divider, as a real one does', () => {
    const e = run(
      poweredLayout(
        [R('R1', 'top+1', 'a10', 1e7), R('R2', 'b10', 'top-1', 1e7), part('VM', 'voltmeter')],
        [wire('VM:+', 'c10'), wire('VM:COM', 'top-2')],
      ),
    )
    // 10M over (10M ∥ 10M), less the solver's 1 nS leak
    expect(reading(e, 'VM').value).toBeCloseTo(5 / 3, 1)
  })

  it('ohms mode measures a loose resistor, open leads and a short', () => {
    const ohms = (r: number | null) => {
      const comps = [part('M', 'multimeter', { mode: 'Ohm' })]
      const wires = [wire('M:+', 'a5'), wire('M:COM', r === 0 ? 'b5' : 'a10')]
      if (r) comps.push(R('R1', 'c5', 'c10', r))
      const e = new SimEngine(layout(comps, wires))
      e.advance(0.2)
      return reading(e, 'M')
    }
    for (const r of [47, 1000, 220e3, 4.7e6]) near(ohms(r).value, r, 0.02)
    expect(ohms(null).text).toBe('OL')
    expect(ohms(0).value).toBeCloseTo(0, 3)
  })

  it('changing the mode starts a fresh measurement', () => {
    const e = run(
      layout(
        [part('AC', 'ac_source', { voltage: 10 }), R('R1', 'a5', 'a10', 1000), part('M', 'multimeter', { mode: 'DC V' })],
        [wire('AC:L', 'b5'), wire('AC:N', 'b10'), wire('M:+', 'c5'), wire('M:COM', 'c10')],
      ),
    )
    expect(Math.abs(reading(e, 'M').value)).toBeLessThan(0.02)
    e.setRuntimeParam('M', 'mode', 'AC V')
    e.advance(0.2)
    near(reading(e, 'M').value, 10, 0.005)
  })

  it('formats four digits with a prefix', () => {
    expect(formatReading(5, 'V')).toBe('5.000 V')
    expect(formatReading(0.0123456, 'A')).toBe('12.35 mA')
    expect(formatReading(0.999999, 'V')).toBe('1.000 V')
    expect(formatReading(-229.96, 'V')).toBe('-230.0 V')
    expect(formatReading(47000, 'Ω')).toBe('47.00 kΩ')
    expect(formatReading(1e-12, 'A')).toBe('0.000 A')
    expect(formatReading(Infinity, 'Ω')).toBe('OL')
  })
})

describe('sources', () => {
  it('the AC source peaks at √2 × RMS, at 50 and 60 Hz', () => {
    for (const frequency of [50, 60]) {
      const e = new SimEngine(
        layout(
          [part('AC', 'ac_source', { voltage: 12, frequency }), R('R1', 'a5', 'a10', 1000)],
          [wire('AC:L', 'b5'), wire('AC:N', 'b10')],
        ),
      )
      const v = sampleNet(e, 'a5', 0.1, 5e-5)
      near(Math.max(...v), 12 * Math.SQRT2, 0.002)
      near(Math.min(...v), -12 * Math.SQRT2, 0.002)
    }
  })

  it('a battery sags across its internal resistance', () => {
    const e = run(
      layout(
        [part('B', 'battery', { voltage: 9, resistance: 2 }), R('R1', 'a5', 'a10', 16)],
        [wire('B:+', 'b5'), wire('B:-', 'b10')],
      ),
    )
    near(e.netVoltage('a5'), 8, 0.001)
  })
})

describe('a resonant circuit keeps its Q', () => {
  // 10 mH, 0.1 µF and 100 Ω in series: f0 = 5.03 kHz, Q = 3.16
  it.each([
    [5033, 1],
    [4300, 0.707],
    [5890, 0.707],
    [10000, 0.21],
  ])('%d Hz passes %d of the input', (frequency, gain) => {
    const e = new SimEngine(
      layout(
        [
          part('FG', 'function_generator', { waveform: 'sine', frequency, amplitude: 1, offset: 0, resistance: 0.1 }),
          twoLead('L', 'inductor', 'a5', 'a10', { inductance: 0.01 }),
          twoLead('C', 'capacitor', 'b10', 'b15', { capacitance: 1e-7 }),
          R('R', 'a15', 'a20', 100),
          part('VM', 'voltmeter', { mode: 'AC V' }),
        ],
        [wire('FG:out', 'b5'), wire('FG:gnd', 'top-0'), wire('b20', 'top-1'), wire('VM:+', 'c15'), wire('VM:COM', 'c20')],
      ),
    )
    e.advance(0.25, 1 / (frequency * 200))
    near(reading(e, 'VM').value, (gain * 1) / Math.SQRT2, 0.015)
  })
})

describe('transformers', () => {
  const secondary = (load: number, extra: Record<string, ParamValue> = {}) =>
    layout(
      [
        part('AC', 'ac_source', { voltage: 230 }),
        leads('T', 'transformer', ['a5', 'a10', 'a15', 'a20'], extra),
        R('RL', 'b15', 'b20', load),
        part('VM', 'voltmeter', { mode: 'AC V' }),
        leads('G', 'ground_clip', ['c20']),
      ],
      [wire('AC:L', 'b5'), wire('AC:N', 'b10'), wire('VM:+', 'c15'), wire('VM:COM', 'd20')],
    )

  it('steps 230 V down to 12 V', () => {
    near(reading(run(secondary(1e4), 0.5), 'VM').value, 12, 0.01)
  })

  it('drops voltage across its windings under load', () => {
    // seen from the secondary: 0.2 Ω + 10 Ω·(12/230)² in series with 10 Ω
    const rs = 0.2 + 10 * (12 / 230) ** 2
    near(reading(run(secondary(10), 0.5), 'VM').value, (12 * 10) / (10 + rs), 0.01)
  })

  it('steps up as well', () => {
    near(reading(run(secondary(1e5, { primary: 230, secondary: 460 }), 0.5), 'VM').value, 460, 0.01)
  })

  // 230/115 V, 230 VA: core 1322 Ω and 639 Ω seen from the 115 V side,
  // windings 8 Ω and 6 Ω in all seen from the 230 V side
  const W = 2 * Math.PI * 50
  const rated = part('T', 'power_transformer', {
    primary: 230,
    secondary: 115,
    primaryResistance: 4,
    secondaryResistance: 1,
    primaryLeakage: 3 / W,
    secondaryLeakage: 0.75 / W,
    coreResistance: 4 * 1322,
    magnetising: (4 * 639) / W,
  })
  const test = (volts: number, side: 'P' | 'S', wires: Wire[] = []) =>
    layout(
      [part('AC', 'ac_source', { voltage: volts }), rated, part('AM', 'ammeter', { mode: 'AC A' }), part('VM', 'voltmeter', { mode: 'AC V' })],
      [
        wire('AC:L', 'a5'),
        wire('AM:+', 'b5'),
        wire('AM:COM', `T:${side}1`),
        wire('VM:+', 'c5'),
        wire('VM:COM', 'top-1'),
        wire('AC:N', 'top-0'),
        wire(`T:${side}2`, 'top-2'),
        ...wires,
      ],
    )

  it('takes its no-load current in the open-circuit test', () => {
    const e = new SimEngine(test(115, 'S'))
    e.advance(1.5, 1e-4)
    near(reading(e, 'VM').value, 115, 0.01)
    near(reading(e, 'AM').value, 0.2, 0.02)
  })

  it('needs 10 V for full-load current in the short-circuit test', () => {
    const e = new SimEngine(test(10, 'P', [wire('T:S1', 'T:S2')]))
    e.advance(1, 1e-4)
    near(reading(e, 'AM').value, 1, 0.02)
  })

  it('does not pass DC', () => {
    const e = run(
      layout(
        [
          part('PS1', 'power_supply', { voltage: 5 }),
          leads('T', 'transformer', ['a5', 'a10', 'a15', 'a20'], { primary: 10, secondary: 10, magnetising: 0.1 }),
          R('RS', 'top+1', 'b5', 100),
          R('RL', 'b15', 'b20', 1000),
          leads('G', 'ground_clip', ['c20']),
        ],
        [wire('PS1:+', 'top+0'), wire('PS1:-', 'top-0'), wire('b10', 'top-1')],
      ),
    )
    expect(Math.abs(e.netVoltage('a15'))).toBeLessThan(0.01)
  })

  it('the two halves of a centre tap are equal and opposite', () => {
    const e = new SimEngine(
      layout(
        [
          part('AC', 'ac_source', { voltage: 230 }),
          leads('T', 'transformer_ct', ['a5', 'a10', 'a15', 'a18', 'a21']),
          R('R1', 'b15', 'b18', 1000),
          R('R2', 'c18', 'b21', 1000),
          leads('G', 'ground_clip', ['d18']),
        ],
        [wire('AC:L', 'b5'), wire('AC:N', 'b10')],
      ),
    )
    e.advance(0.045) // a quarter wave past two periods
    const [a, b] = [e.netVoltage('a15'), e.netVoltage('a21')]
    near(a, 12 * Math.SQRT2, 0.01)
    expect(a + b).toBeCloseTo(0, 3)
  })
})

describe('rectifiers', () => {
  /** Mean of |peak·sin| after a drop that only depends on current: numeric reference. */
  function rectifiedMean(peak: number, r: number, diodes: number, fullWave: boolean): number {
    let sum = 0
    const n = 2000
    for (let i = 0; i < n; i++) {
      let v = peak * Math.sin((2 * Math.PI * (i + 0.5)) / n)
      if (fullWave) v = Math.abs(v)
      if (v <= 0) continue
      let [lo, hi] = [0, v]
      for (let k = 0; k < 60; k++) {
        const out = (lo + hi) / 2
        const vd = diodes * 1.8 * VT * Math.log(1 + out / r / 7e-9)
        if (out + vd > v) hi = out
        else lo = out
      }
      sum += lo
    }
    return sum / n
  }
  const D = (id: string, a: string, c: string) => twoLead(id, 'diode', a, c, { model: '1N4007' })

  it('half wave: the DC meter shows the mean', () => {
    const e = run(
      layout(
        [part('AC', 'ac_source', { voltage: 12 }), D('D1', 'a5', 'a10'), R('RL', 'b10', 'a15', 1000), part('VM', 'voltmeter')],
        [wire('AC:L', 'b5'), wire('AC:N', 'b15'), wire('VM:+', 'c10'), wire('VM:COM', 'c15')],
      ),
    )
    near(reading(e, 'VM').value, rectifiedMean(12 * Math.SQRT2, 1000, 1, false), 0.01)
  })

  const bridge = (extra: ComponentInstance[] = [], transformer: Record<string, ParamValue> = {}) =>
    layout(
      [
        part('AC', 'ac_source', { voltage: 230 }),
        leads('T', 'transformer', ['a5', 'a8', 'a12', 'a15'], transformer),
        leads('BR', 'bridge_rectifier', ['a20', 'a22', 'a24', 'a26']),
        R('RL', 'b24', 'b26', 1000),
        part('VM', 'voltmeter'),
        leads('G', 'ground_clip', ['c26']),
        ...extra,
      ],
      [
        wire('AC:L', 'b5'), wire('AC:N', 'b8'),
        wire('b12', 'b20'), wire('b15', 'b22'),
        wire('VM:+', 'c24'), wire('VM:COM', 'd26'),
      ],
    )

  it('transformer + bridge: full-wave mean', () => {
    near(reading(run(bridge(), 0.5), 'VM').value, rectifiedMean(12 * Math.SQRT2, 1000, 2, true), 0.01)
  })

  it('a filter capacitor lifts the output near the peak and leaves 100 Hz ripple', () => {
    // switch-on inrush dies out with L/R of the primary; 1 H / 10 Ω settles in 0.5 s
    const cap = twoLead('C1', 'capacitor', 'd24', 'e26', { capacitance: 470e-6 })
    const e = run(bridge([cap], { magnetising: 1 }), 1)
    const v = sampleNet(e, 'a24', 0.1, 5e-5)
    const [lo, hi] = [Math.min(...v), Math.max(...v)]
    expect(hi).toBeGreaterThan(15)
    expect(hi).toBeLessThan(12 * Math.SQRT2 - 1)
    // droop I/(f·C) is the upper bound; conduction shortens it
    const bound = hi / 1000 / (100 * 470e-6)
    expect(hi - lo).toBeGreaterThan(0.6 * bound)
    expect(hi - lo).toBeLessThan(bound)
    let peaks = 0
    for (let i = 1; i < v.length - 1; i++) if (v[i] > v[i - 1] && v[i] >= v[i + 1] && v[i] > (lo + hi) / 2) peaks++
    expect(peaks).toBe(10)
  })

  it('centre tap with two diodes matches one diode drop', () => {
    const e = run(
      layout(
        [
          part('AC', 'ac_source', { voltage: 230 }),
          leads('T', 'transformer_ct', ['a5', 'a8', 'a12', 'a15', 'a18']),
          D('D1', 'b12', 'a24'),
          D('D2', 'b18', 'b24'),
          R('RL', 'c24', 'b15', 1000),
          part('VM', 'voltmeter'),
          leads('G', 'ground_clip', ['c15']),
        ],
        [wire('AC:L', 'b5'), wire('AC:N', 'b8'), wire('VM:+', 'd24'), wire('VM:COM', 'd15')],
      ),
      0.5,
    )
    near(reading(e, 'VM').value, rectifiedMean(12 * Math.SQRT2, 1000, 1, true), 0.01)
  })
})

describe('part numbers', () => {
  const diodeDrop = (model?: string) => {
    const e = run(
      poweredLayout(
        [R('R1', 'top+1', 'a10', 1000), twoLead('D1', 'diode', 'b10', 'top-1', model ? { model } : undefined)],
      ),
      5e-3,
    )
    return e.netVoltage('a10')
  }

  it('diodes differ in forward drop, and the default is the 1N4148', () => {
    expect(diodeDrop()).toBe(diodeDrop('1N4148'))
    expect(diodeDrop()).toBeCloseTo(0.69, 1)
    expect(diodeDrop('1N5819')).toBeLessThan(0.3)
    expect(diodeDrop('nonsense')).toBe(diodeDrop())
  })

  const collector = (type: string, params?: Record<string, ParamValue>) => {
    const npn = type === 'npn'
    // base current through 1 MΩ; emitter to the rail the type wants
    const e = run(
      poweredLayout([
        leads('Q1', type, [npn ? 'top-1' : 'top+1', 'a10', 'a12'], params),
        R('RB', 'b10', npn ? 'top+2' : 'top-2', 1e6),
        R('RC', 'b12', npn ? 'top+3' : 'top-3', 1000),
      ]),
      5e-3,
    )
    const t = e.telemetry().components
    return Math.abs(t.RC.current! / t.RB.current!)
  }

  it('collector current is hFE × base current', () => {
    near(collector('npn'), 150, 0.02)
    near(collector('npn', { model: 'BC547' }), 290, 0.02)
    near(collector('npn', { model: 'custom', gain: 80 }), 80, 0.02)
    near(collector('pnp', { model: '2N2907' }), 200, 0.02)
  })

  it('a P-MOSFET mirrors the N-MOSFET', () => {
    const drain = (type: string, vg: number) => {
      const p = type === 'pmos'
      const e = run(
        poweredLayout(
          [
            part('VG', 'power_supply', { voltage: vg }),
            leads('Q1', type, [p ? 'top+1' : 'top-1', 'a10', 'a12'], { model: 'custom', threshold: 2 }),
            R('RL', 'b12', p ? 'top-2' : 'top+2', 1000),
          ],
          [wire('VG:+', 'b10'), wire('VG:-', 'top-3')],
        ),
        5e-3,
      )
      return e.netVoltage('a12')
    }
    for (const vgs of [0, 1.5, 2.2, 3, 5]) expect(drain('pmos', 5 - vgs)).toBeCloseTo(5 - drain('nmos', vgs), 3)
    expect(drain('pmos', 0)).toBeGreaterThan(4.9)
    expect(drain('pmos', 5)).toBeLessThan(0.01)
  })

  it('a CMOS inverter from one of each', () => {
    const out = (vin: number) =>
      run(
        poweredLayout(
          [
            part('VG', 'power_supply', { voltage: vin }),
            leads('QP', 'pmos', ['top+1', 'a10', 'a12']),
            leads('QN', 'nmos', ['top-1', 'b10', 'b12']),
          ],
          [wire('VG:+', 'c10'), wire('VG:-', 'top-3')],
        ),
        5e-3,
      ).netVoltage('a12')
    expect(out(0)).toBeGreaterThan(4.99)
    expect(out(5)).toBeLessThan(0.01)
  })
})

describe('op-amps', () => {
  /** ±12 V: PS1 is the positive rail, PS2 hangs below ground. */
  function dual(u: ComponentInstance, comps: ComponentInstance[], wires: Wire[]): CircuitLayout {
    const [vp, vn] = u.type === 'lm741' ? ['V+', 'V-'] : ['VCC', 'GND']
    return layout(
      [part('PS1', 'power_supply', { voltage: 12 }), part('PS2', 'power_supply', { voltage: 12 }), u, ...comps],
      [
        wire('PS1:+', 'top+0'), wire('PS1:-', 'top-0'), wire('PS2:+', 'top-1'), wire('PS2:-', 'bot-0'),
        wire(tap(u, entryOf(u.type), vp), 'top+1'), wire(tap(u, entryOf(u.type), vn), 'bot-1'),
        ...wires,
      ],
    )
  }

  it('an LM741 inverting amplifier swings both ways and clips near the rails', () => {
    const u = dip('U1', 'lm741', 'f20')
    const t = (pin: string, k = 0) => tap(u, entryOf('lm741'), pin, k)
    const out = (vin: number, rf: number) => {
      const e = run(
        dual(
          u,
          [
            part('VIN', 'function_generator', { amplitude: 0, offset: vin }),
            R('RIN', 'a40', t('IN-'), 1e4),
            R('RF', t('IN-', 1), t('OUT'), rf),
          ],
          [wire('VIN:out', 'b40'), wire('VIN:gnd', 'top-2'), wire(t('IN+'), 'top-3')],
        ),
        0.05,
      )
      return e.netVoltage(pinHole(u, entryOf('lm741'), 'OUT'))
    }
    near(out(1, 5e4), -5, 0.01)
    near(out(-1, 5e4), 5, 0.01)
    expect(out(1, 1e6)).toBeCloseTo(-10.5, 1)
    expect(out(-1, 1e6)).toBeCloseTo(10.5, 1)
  })

  it('all four LM324 units follow their inputs', () => {
    const u = dip('U1', 'lm324', 'f20')
    const t = (pin: string, k = 0) => tap(u, entryOf('lm324'), pin, k)
    const comps: ComponentInstance[] = []
    const wires: Wire[] = []
    for (let n = 1; n <= 4; n++) {
      comps.push(part(`V${n}`, 'function_generator', { amplitude: 0, offset: n - 2.5 }))
      wires.push(wire(`V${n}:out`, t(`IN${n}+`)), wire(`V${n}:gnd`, `top-${n + 4}`), wire(t(`OUT${n}`), t(`IN${n}-`)))
    }
    const e = run(dual(u, comps, wires), 0.05)
    for (let n = 1; n <= 4; n++) {
      expect(e.netVoltage(pinHole(u, entryOf('lm324'), `OUT${n}`))).toBeCloseTo(n - 2.5, 2)
    }
  })

  it('an LM393 needs its pull-up to go high', () => {
    const u = dip('U1', 'lm393', 'f20')
    const t = (pin: string, k = 0) => tap(u, entryOf('lm393'), pin, k)
    const e = run(
      poweredLayout(
        [
          part('VIN', 'function_generator', { amplitude: 0, offset: 1 }),
          R('RP', t('OUT1'), 'top+3', 1e4),
          R('R1', 'top+4', 'a40', 1e4),
          R('R2', 'b40', 'top-4', 1e4),
        ].concat(u),
        [
          wire(t('VCC'), 'top+1'), wire(t('GND'), 'top-1'),
          wire('VIN:out', t('IN1+')), wire('VIN:gnd', 'top-2'), wire('c40', t('IN1-')),
        ],
      ),
      5e-3,
    )
    const out = () => e.netVoltage(pinHole(u, entryOf('lm393'), 'OUT1'))
    expect(out()).toBeLessThan(0.05)
    e.setRuntimeParam('VIN', 'offset', 4)
    e.advance(5e-3)
    expect(out()).toBeGreaterThan(4.9)
  })
})

describe('board rows and 0 V', () => {
  it('a circuit works the same on the second board row', () => {
    const on = (row: string): CircuitLayout => ({
      ...layout(
        [part('PS1', 'power_supply', { voltage: 5 }), R('R1', `${row}a5`, `${row}a10`, 1000), R('R2', `${row}b10`, `${row}a15`, 1000)],
        [wire('PS1:+', `${row}b5`), wire('PS1:-', `${row}b15`)],
      ),
      boardRows: 2,
    })
    for (const row of ['', '1:']) {
      const l = on(row)
      expect(validateLayout(l).errors).toEqual([])
      near(run(l, 1e-3).netVoltage(`${row}a10`), 2.5, 0.001)
    }
  })

  it('0 V is the ground clip, then the best source, whatever the order', () => {
    const base = [
      part('AC', 'ac_source'),
      part('B', 'battery', { voltage: 9 }),
      R('R1', 'a5', 'a10', 1000),
      R('R2', 'a15', 'a20', 1000),
    ]
    const wires = [wire('AC:L', 'b15'), wire('AC:N', 'b20'), wire('B:+', 'b5'), wire('B:-', 'b10')]
    const battery = run(layout(base, wires), 1e-3)
    expect(battery.netVoltage('a10')).toBe(0)
    const clipped = run(layout([...base, leads('G', 'ground_clip', ['c5'])], wires), 1e-3)
    expect(clipped.netVoltage('a5')).toBe(0)
    near(clipped.netVoltage('a10'), -9 * (1000 / 1001), 0.001)
  })

  it('two ground clips join their nets', () => {
    const e = run(
      layout(
        [part('B', 'battery', { voltage: 9, resistance: 1 }), R('R1', 'a5', 'a10', 8), leads('G1', 'ground_clip', ['b10']), leads('G2', 'ground_clip', ['a20'])],
        [wire('B:+', 'b5'), wire('B:-', 'b20')],
      ),
      1e-3,
    )
    near(e.netVoltage('a5'), 8, 0.001)
  })
})

describe('diode breakdown', () => {
  // cathode to +, so the source pushes the diode backwards through 1 kΩ
  const reversed = (model: string, voltage: number) => {
    // one battery ends at 48 V: stack as many as it takes
    const n = Math.ceil(voltage / 48)
    const cells = Array.from({ length: n }, (_, k) =>
      part(`V${k + 1}`, 'battery', { voltage: voltage / n, resistance: 0.001 }),
    )
    const wires = cells.slice(1).map((c, k) => wire(`V${k + 1}:+`, `${c.id}:-`))
    return run(
      layout(
        [...cells, R('R1', 'a1', 'a5', 1000), twoLead('D1', 'diode', 'a9', 'b5', { model })],
        [...wires, wire(`V${n}:+`, 'c1'), wire('V1:-', 'c9')],
      ),
    ).telemetry().components.D1
  }

  it.each([
    ['1N5819', 40],
    ['1N4148', 100],
  ])('%s blocks below %d V and holds it above', (model, vbr) => {
    const below = reversed(model, vbr - 5)
    expect(Math.abs(below.current!)).toBeLessThan(1e-4)
    const above = reversed(model, vbr + 10)
    // 10 V are left for the resistor
    expect(above.current!).toBeCloseTo(-10 / 1000, 3)
  })

  it('1N4007 still blocks at 200 V', () => {
    expect(Math.abs(reversed('1N4007', 200).current!)).toBeLessThan(1e-6)
  })
})

describe('logic switches', () => {
  const circuit = (on: string) =>
    layout(
      [
        part('PS1', 'power_supply', { voltage: 5 }),
        part('IN1', 'logic_switches', { labels: 'A B', on }),
        dip('U1', 'sn7408', 'f20'),
      ],
      [
        wire('PS1:+', 'top+0'),
        wire('PS1:-', 'top-0'),
        wire('IN1:GND', 'top-1'),
        wire('IN1:1', 'g20'),
        wire('IN1:2', 'g21'),
        wire('a20', 'top+1'),
        wire('g26', 'top-2'),
      ],
    )

  it('give each input its level, also while running', () => {
    const e = run(circuit('10'), 0.01)
    expect(e.netVoltage('g20')).toBeGreaterThan(4.9)
    expect(e.netVoltage('g21')).toBeCloseTo(0, 2)
    expect(e.netVoltage('g22')).toBeLessThan(0.5)
    e.setRuntimeParam('IN1', 'on', '11')
    e.advance(0.01)
    expect(e.netVoltage('g22')).toBeGreaterThan(4)
  })
})
