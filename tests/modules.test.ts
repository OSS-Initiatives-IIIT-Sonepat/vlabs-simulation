/**
 * New platform parts: RGB LED, NTC, relay, DC motor, servo, Arduino Nano, ESP32.
 * Each assertion is about the electrical model, not the mesh.
 */
import { describe, expect, it } from 'vitest'
import { SimEngine } from '../src/sim/engine'
import { CATALOG } from '../src/model/catalog'
import { validateLayout } from '../src/model/validate'
import blink from '../examples/arduino-blink.json'
import {
  altHole,
  dip,
  layout,
  leads,
  poweredLayout,
  runFor,
  tap,
  twoLead,
  wire,
} from './helpers'
import type { CircuitLayout } from '../src/model/types'

function errorsOf(engine: SimEngine): string[] {
  return engine.issues.filter((i) => i.level === 'error').map((i) => i.message)
}

describe('platform parts', () => {
  it('loads the Arduino blink example and flashes D13', () => {
    const res = validateLayout(blink)
    expect(res.ok, res.errors.join('; ')).toBe(true)
    const engine = new SimEngine(res.layout as CircuitLayout)
    expect(errorsOf(engine)).toEqual([])
    runFor(engine, 0.05)
    expect(engine.netVoltage('f27')).toBeGreaterThan(3.5)
    expect(engine.telemetry().components.U1.ledBrightness).toBe(1)
    runFor(engine, 0.5)
    expect(engine.netVoltage('f27')).toBeLessThan(1)
    expect(engine.telemetry().components.U1.ledBrightness).toBe(0)
  }, 20000)

  it('Nano 3V3 regulator sits near 3.3 V when 5 V is applied', () => {
    const u = dip('U1', 'arduino_nano', 'f10')
    const entry = CATALOG.arduino_nano
    const engine = new SimEngine(
      poweredLayout(
        [u],
        [wire(tap(u, entry, '5V'), 'top+1'), wire(tap(u, entry, 'GND'), 'top-1')],
      ),
    )
    expect(errorsOf(engine)).toEqual([])
    runFor(engine, 0.002)
    const v = engine.netVoltage(tap(u, entry, '3V3'))
    expect(v).toBeGreaterThan(3.1)
    expect(v).toBeLessThan(3.5)
  })

  it('ESP32 blink drives GPIO2 from a 3.3 V rail', () => {
    const u = { id: 'U1', type: 'esp32', at: 'a6', params: { sketch: 'blink' } }
    const entry = CATALOG.esp32
    const engine = new SimEngine(
      layout(
        [{ id: 'PS1', type: 'power_supply', params: { voltage: 3.3 } }, u],
        [
          wire('PS1:+', 'top+0'),
          wire('PS1:-', 'top-0'),
          wire(tap(u, entry, '3V3'), 'top+1'),
          wire(tap(u, entry, 'GND'), 'top-1'),
        ],
      ),
    )
    expect(errorsOf(engine)).toEqual([])
    runFor(engine, 0.02)
    expect(engine.netVoltage(tap(u, entry, 'GPIO2'))).toBeGreaterThan(2.8)
    expect(engine.telemetry().components.U1.ledBrightness).toBe(1)
  })

  it('button sketch lights D13 when D2 is pulled to ground', () => {
    const u = dip('U1', 'arduino_nano', 'f12')
    u.params = { sketch: 'button' }
    const entry = CATALOG.arduino_nano
    const engine = new SimEngine(
      poweredLayout(
        [u],
        [
          wire(tap(u, entry, '5V'), 'top+1'),
          wire(tap(u, entry, 'GND'), 'top-1'),
          wire(tap(u, entry, 'D2'), tap(u, entry, 'GND', 1)),
        ],
      ),
    )
    expect(errorsOf(engine)).toEqual([])
    runFor(engine, 0.002)
    expect(engine.netVoltage(tap(u, entry, 'D13'))).toBeGreaterThan(3.5)
  })

  it('RGB red die conducts and the others stay dark', () => {
    const led = leads('D1', 'rgb_led', ['a10', 'a14', 'a18', 'a22'])
    const engine = new SimEngine(
      poweredLayout(
        [led, twoLead('R1', 'resistor', 'b10', 'top+1', { resistance: 220 })],
        [wire('b22', 'top-1')],
      ),
    )
    expect(errorsOf(engine)).toEqual([])
    runFor(engine, 0.002)
    const rgb = engine.telemetry().components.D1.rgb
    expect(rgb?.r).toBeGreaterThan(0.5)
    expect(rgb?.g ?? 1).toBeLessThan(0.05)
    expect(rgb?.b ?? 1).toBeLessThan(0.05)
  })

  it('NTC is 10 kΩ at 25 °C and rises when cooled', () => {
    const engine = new SimEngine(
      poweredLayout(
        [
          twoLead('TH1', 'ntc', 'a12', 'a16'),
          twoLead('R1', 'resistor', 'b12', 'top+1', { resistance: 10000 }),
        ],
        [wire('b16', 'top-1')],
      ),
    )
    runFor(engine, 0.001)
    expect(engine.netVoltage('d12')).toBeGreaterThan(2.4)
    expect(engine.netVoltage('d12')).toBeLessThan(2.6)
    engine.setRuntimeParam('TH1', 'temperature', 0)
    runFor(engine, 0.001)
    expect(engine.netVoltage('d12')).toBeGreaterThan(3.5)
  })

  it('relay connects COM to NO only after the coil pulls in', () => {
    const k = leads('K1', 'relay', ['a8', 'a12', 'a20', 'a24', 'a28'])
    const engine = new SimEngine(
      poweredLayout(
        [k, twoLead('R1', 'resistor', 'b24', 'top-2', { resistance: 10000 })],
        [wire('b8', 'top+1'), wire('b12', 'top-1'), wire('b20', 'top+2')],
      ),
    )
    expect(errorsOf(engine)).toEqual([])
    runFor(engine, 0.001)
    expect(engine.telemetry().components.K1.outputs?.coil).toBe(true)
    expect(engine.netVoltage('d24')).toBeGreaterThan(4.5)
  })

  it('DC motor spins up under 5 V', () => {
    const engine = new SimEngine(
      poweredLayout(
        [twoLead('M1', 'dc_motor', 'a10', 'a16')],
        [wire('b10', 'top+1'), wire('b16', 'top-1')],
      ),
    )
    runFor(engine, 0.05)
    expect(engine.telemetry().components.M1.speed ?? 0).toBeGreaterThan(100)
  })

  it('servo horn centers on the Nano 1.5 ms pulse', () => {
    const u = dip('U1', 'arduino_nano', 'f8')
    u.params = { sketch: 'servo' }
    const entry = CATALOG.arduino_nano
    const engine = new SimEngine(
      poweredLayout(
        [u, leads('SV1', 'servo', ['a40', 'a42', 'a44'])],
        [
          wire(tap(u, entry, '5V'), 'top+1'),
          wire(tap(u, entry, 'GND'), 'top-1'),
          wire(tap(u, entry, 'D9'), altHole('a44')),
          wire(altHole('a40'), 'top+3'),
          wire(altHole('a42'), 'top-3'),
        ],
      ),
    )
    expect(errorsOf(engine), engine.issues.map((i) => i.message).join('; ')).toEqual([])
    runFor(engine, 0.04)
    const angle = engine.telemetry().components.SV1.angle ?? -1
    expect(angle).toBeGreaterThan(60)
    expect(angle).toBeLessThan(120)
  })
})
