import { describe, expect, it } from 'vitest'
import { decodeLayout, encodeLayout, sharedCircuit } from '../src/bridge/share'
import { validateLayout } from '../src/model/validate'
import type { CircuitLayout, ComponentInstance, Wire } from '../src/model/types'
import { SimEngine } from '../src/sim/engine'

const wire = (id: string, from: string, to: string): Wire => ({ id, from, to })
const layout = (components: ComponentInstance[], wires: Wire[]): CircuitLayout => ({ version: 1, components, wires })

describe('oscilloscope', () => {
  const run = (params: Record<string, number | string>, scope: Record<string, number | string>, time: number, dt: number) => {
    const l = layout(
      [
        { id: 'FG1', type: 'function_generator', params },
        { id: 'CRO1', type: 'oscilloscope', params: scope },
      ],
      [
        wire('w1', 'FG1:out', 'a5'), wire('w2', 'FG1:gnd', 'top-0'),
        wire('w3', 'CRO1:CH1', 'b5'), wire('w4', 'CRO1:GND', 'top-1'),
      ],
    )
    expect(validateLayout(l).errors).toEqual([])
    const e = new SimEngine(l)
    e.advance(time, dt)
    return e.telemetry().components.CRO1
  }

  it('measures a sine and starts the sweep on a rising edge', () => {
    const t = run({ waveform: 'sine', frequency: 1000, amplitude: 1, offset: 0.5 }, { timePerDiv: 2e-4 }, 0.02, 5e-6)
    expect(t.trace!.vpp).toBeCloseTo(2, 2)
    expect(t.trace!.mean).toBeCloseTo(0.5, 2)
    expect(t.trace!.frequency).toBeCloseTo(1000, -1)
    expect(t.trace!.v).toHaveLength(400)
    expect(t.trace!.v[0]).toBeCloseTo(0.5, 1)
    expect(t.trace!.v[5]).toBeGreaterThan(t.trace!.v[0])
    expect(t.reading!.text).toMatch(/^[12]\.\d+ Vpp$/)
  })

  it('takes the average out when AC coupled', () => {
    const t = run({ waveform: 'sine', frequency: 1000, amplitude: 1, offset: 3 }, { timePerDiv: 2e-4, coupling: 'AC' }, 0.02, 5e-6)
    expect(t.trace!.max).toBeCloseTo(1, 1)
    expect(t.trace!.min).toBeCloseTo(-1, 1)
  })

  it('shows a flat line for DC', () => {
    const t = run({ waveform: 'sine', frequency: 1, amplitude: 0, offset: 2 }, {}, 0.05, 1e-4)
    expect(t.trace!.frequency).toBeNull()
    expect(t.reading!.text).toBe('2.000 V DC')
  })
})

describe('mains transformer', () => {
  it('gives two equal halves in opposite phase', () => {
    const l = layout(
      [{ id: 'T1', type: 'mains_transformer', params: { voltage: 12 } }],
      [wire('w1', 'T1:S1', 'a5'), wire('w2', 'T1:CT', 'top-0'), wire('w3', 'T1:S2', 'a9')],
    )
    expect(validateLayout(l).errors).toEqual([])
    const e = new SimEngine(l)
    e.advance(0.005)
    const v = e.telemetry().components.T1.pinVoltages
    expect(v.CT).toBe(0)
    expect(v.S1).toBeCloseTo(12 * Math.SQRT2, 1)
    expect(v.S2).toBeCloseTo(-v.S1, 6)
  })
})

describe('custom transistor parameters', () => {
  const collector = (vce: number, early: number) => {
    const e = new SimEngine(layout(
      [
        { id: 'PS1', type: 'power_supply', params: { voltage: vce } },
        { id: 'PS2', type: 'power_supply', params: { voltage: 4.69 } },
        { id: 'R1', type: 'resistor', params: { resistance: 1e5 }, holes: ['a10', 'a15'] },
        { id: 'Q1', type: 'npn', params: { model: 'custom', gain: 100, early }, holes: ['c16', 'c15', 'c14'] },
      ],
      [
        wire('w1', 'PS1:+', 'a14'), wire('w2', 'PS1:-', 'top-0'), wire('w3', 'PS2:+', 'b10'),
        wire('w4', 'PS2:-', 'top-1'), wire('w5', 'a16', 'top-2'),
      ],
    ))
    e.advance(0.01)
    return e.telemetry().components.Q1.current!
  }
  it('raises the collector current with vCE by the Early voltage', () => {
    expect(collector(5, 0) / collector(2, 0)).toBeCloseTo(1, 5)
    const slope = (collector(5, 200) - collector(2, 200)) / 3
    expect(collector(2, 0) / slope).toBeCloseTo(200, -1)
  })
})

describe('junctions with coarse time steps', () => {
  const run = (parts: ComponentInstance[], volts: number) => {
    const e = new SimEngine(layout(
      [
        { id: 'PS1', type: 'power_supply', params: { voltage: volts } },
        { id: 'R1', type: 'resistor', params: { resistance: 330 }, holes: ['a10', 'a14'] },
        ...parts,
      ],
      [wire('w1', 'PS1:+', 'b10'), wire('w2', 'PS1:-', 'top-0'), wire('w3', 'a20', 'top-1')],
    ))
    e.advance(0.05, 1e-3)
    const t = e.telemetry()
    expect(t.issues.map((i) => i.message)).toEqual([])
    return t.components
  }
  it('does not take an unfinished iteration for a burned-out LED', () => {
    const t = run([{ id: 'D1', type: 'led', holes: ['b14', 'b20'] }], 5)
    expect(t.D1.burned).toBe(false)
    expect(t.D1.current!).toBeGreaterThan(0.007)
    expect(t.D1.current!).toBeLessThan(0.011)
  })
  it.each([[0, 0], [3, 3], [8, 5.1], [30, 5.2]])('a 5.1 V zener on a %d V supply holds %d V', (volts, expected) => {
    const t = run([{ id: 'D1', type: 'zener', params: { vz: 5.1 }, holes: ['b20', 'b14'] }], volts)
    expect(t.D1.pinVoltages.cathode).toBeCloseTo(expected, 0)
    expect(Math.abs(t.D1.pinVoltages.cathode - expected)).toBeLessThan(0.06)
  })
})

describe('circuit links', () => {
  it('round-trips a layout through the hash', async () => {
    const l = layout([{ id: 'R1', type: 'resistor', holes: ['a1', 'a5'] }], [wire('w1', 'b1', 'top+0')])
    l.name = 'Ω · step 3'
    const code = await encodeLayout(l)
    expect(code).toMatch(/^[\w-]+$/)
    expect(await decodeLayout(sharedCircuit(`#circuit=${code}`)!)).toEqual(l)
  })
  it('rejects a damaged link', async () => {
    await expect(decodeLayout('AAAA')).rejects.toThrow()
  })
})
