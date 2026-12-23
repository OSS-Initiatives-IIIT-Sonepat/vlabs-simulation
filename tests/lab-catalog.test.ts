/**
 * Every lab in the More sheet has to validate, and the ones with a closed-form
 * answer have to match it.
 */
import { describe, expect, it } from 'vitest'
import { SimEngine } from '../src/sim/engine'
import { listVlabsLabs, loadVlabsLab } from '../src/bridge'
import { validateLayout } from '../src/model/validate'
import type { CircuitLayout } from '../src/model/types'

function engineOf(id: string, seconds = 0.02): SimEngine {
  const converted = loadVlabsLab(id)
  expect(converted, id).not.toBeNull()
  const res = validateLayout(converted!.layout)
  expect(res.ok, `${id}: ${res.errors?.join('; ')}`).toBe(true)
  const engine = new SimEngine(res.layout as CircuitLayout)
  const fatal = engine.issues.filter((i) => i.level === 'error')
  expect(fatal, fatal.map((i) => i.message).join('; ')).toEqual([])
  engine.advance(seconds)
  return engine
}

function volts(engine: SimEngine, id: string, pin: string): number {
  const v = engine.telemetry().components[id]?.pinVoltages?.[pin]
  if (v === undefined || Number.isNaN(v)) throw new Error(`no voltage for ${id}.${pin}`)
  return v
}

function amps(engine: SimEngine, id: string): number {
  const i = engine.telemetry().components[id]?.current
  if (i === undefined || Number.isNaN(i)) throw new Error(`no current for ${id}`)
  return i
}

describe('lab catalog', () => {
  it('lists the VLabs set', () => {
    const ids = listVlabsLabs().map((l) => l.id)
    expect(ids).toContain('ohms-law')
    expect(ids).toContain('thevenin')
    expect(ids).toContain('zener-regulator')
    expect(ids).toContain('nand-gate')
    expect(ids.length).toBeGreaterThanOrEqual(13)
  })

  it('every lab validates and runs', () => {
    for (const lab of listVlabsLabs()) {
      const engine = engineOf(lab.id, 0.005)
      expect(engine.time).toBeGreaterThan(0)
    }
  })

  it('Thevenin load is about 5.12 V at 9 V', () => {
    const engine = engineOf('thevenin')
    const vl = volts(engine, 'r_load', 'p1') - volts(engine, 'r_load', 'p2')
    expect(vl).toBeCloseTo(5.12, 1)
  })

  it('Norton short draws about 9 mA', () => {
    const engine = engineOf('norton')
    expect(amps(engine, 'r_load') * 1000).toBeCloseTo(9, 0)
  })

  it('Kirchhoff node matches the two-source divider', () => {
    const engine = engineOf('kirchhoff')
    const va = volts(engine, 'r1', 'p2')
    const expected = (9 / 1000 + 6 / 2200) / (1 / 1000 + 1 / 2200 + 1 / 3300)
    expect(va).toBeCloseTo(expected, 2)
    expect(amps(engine, 'r1') + amps(engine, 'r2') - amps(engine, 'r3')).toBeCloseTo(0, 5)
  })

  it('zener regulator holds near 5.1 V', () => {
    const engine = engineOf('zener-regulator')
    const vz = volts(engine, 'dz', 'cathode') - volts(engine, 'dz', 'anode')
    expect(vz).toBeGreaterThan(4.9)
    expect(vz).toBeLessThan(5.4)
    expect(amps(engine, 'dz')).toBeLessThan(0)
  })

  it('forward diode drops about 0.7 V', () => {
    const engine = engineOf('diode')
    const vd = volts(engine, 'd1', 'anode') - volts(engine, 'd1', 'cathode')
    expect(vd).toBeGreaterThan(0.6)
    expect(vd).toBeLessThan(0.8)
  })

  it('RC capacitor is climbing through the step', () => {
    const engine = engineOf('rc', 0.001)
    const vc = volts(engine, 'c', 'p1')
    expect(vc).toBeGreaterThan(2)
    expect(vc).toBeLessThan(5)
  })

  it('series RLC at resonance swings harder than it does an octave down', () => {
    const on = engineOf('rlc', 0)
    let peakOn = 0
    for (let n = 0; n < 1000; n++) {
      on.advance(5e-6, 5e-6)
      peakOn = Math.max(peakOn, Math.abs(volts(on, 'r1', 'p1')))
    }
    const off = engineOf('rlc', 0)
    off.setRuntimeParam('FG', 'frequency', 500)
    let peakOff = 0
    for (let n = 0; n < 1000; n++) {
      off.advance(5e-6, 5e-6)
      peakOff = Math.max(peakOff, Math.abs(volts(off, 'r1', 'p1')))
    }
    expect(peakOn).toBeGreaterThan(0.45)
    expect(peakOn).toBeGreaterThan(peakOff * 3)
  })

  it('half-wave load goes positive and stays under the 5 V crest', () => {
    const engine = engineOf('half-wave', 0)
    let peak = 0
    let min = 0
    for (let n = 0; n < 500; n++) {
      engine.advance(4e-4, 4e-4)
      const vl = volts(engine, 'rl', 'p1')
      peak = Math.max(peak, vl)
      min = Math.min(min, vl)
    }
    expect(peak).toBeGreaterThan(3.5)
    expect(peak).toBeLessThan(5)
    expect(min).toBeGreaterThan(-0.2)
  })

  it('transistor switch lights the LED, and a grounded base puts it out', () => {
    const on = engineOf('bjt-switch', 0.01)
    expect(on.telemetry().components.led?.ledBrightness ?? 0).toBeGreaterThan(0.2)
    on.setRuntimeParam('SW', 'state', 'b')
    on.advance(0.01)
    expect(on.telemetry().components.led?.ledBrightness ?? 0).toBeLessThan(0.02)
  })

  it('NAND LED is off for 1,1 and on for 0,0', () => {
    const engine = engineOf('nand-gate', 0.01)
    expect(engine.telemetry().components.led?.ledBrightness ?? 0).toBeLessThan(0.05)
    engine.setRuntimeParam('SWA', 'state', 'b')
    engine.setRuntimeParam('SWB', 'state', 'b')
    engine.advance(0.01)
    expect(engine.telemetry().components.led?.ledBrightness ?? 0).toBeGreaterThan(0.2)
  })

  it('op-amp follower holds the 2.5 V divider', () => {
    const engine = engineOf('op-amp-follower', 0.02)
    const vout = volts(engine, 'U1', 'OUT1')
    expect(vout).toBeGreaterThan(2.2)
    expect(vout).toBeLessThan(2.8)
  })

  it('the bridge rectifier meters agree with each other and with the peak', () => {
    const engine = engineOf('bridge-rectifier', 1)
    const { VM1, AM1 } = engine.telemetry().components
    expect(VM1.reading!.value).toBeCloseTo(15.3, 0)
    expect(AM1.reading!.value * 1000).toBeCloseTo(VM1.reading!.value, 1) // 1 kΩ load
  })

  it('the adder lab adds whatever the switches say', () => {
    const engine = engineOf('adder-4bit')
    const sum = () => {
      const t = engine.telemetry().components
      return ['S1', 'S2', 'S3', 'S4', 'C4'].reduce(
        (n, s, i) => n | ((t[`LED_${s}`].ledBrightness ?? 0) > 0.3 ? 1 << i : 0),
        0,
      )
    }
    expect(sum()).toBe(11)
    for (const [a, b] of [[0, 0], [15, 15], [9, 7], [3, 12]]) {
      const bits = (n: number) => [0, 1, 2, 3].map((i) => (n >> i) & 1).join('')
      engine.setRuntimeParam('SW1', 'on', bits(a) + bits(b))
      engine.advance(0.005)
      expect(sum(), `${a}+${b}`).toBe(a + b)
    }
  })

  it('the 74161 lab counts one per clock', () => {
    const engine = engineOf('counter-74161', 0.1)
    const count = () =>
      ['QA', 'QB', 'QC', 'QD'].reduce(
        (n, q, i) => n | ((engine.telemetry().components.U1.outputs![q] ? 1 : 0) << i),
        0,
      )
    engine.setRuntimeParam('CLK', 'frequency', 100)
    engine.advance(0.05)
    const start = count()
    for (let i = 1; i <= 18; i++) {
      engine.advance(0.01)
      expect(count()).toBe((start + i) % 16)
    }
  })
})
