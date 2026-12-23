/**
 * The 74xx parts on logic-kit.ts, each checked alone against its datasheet
 * truth table or count sequence, then wired to each other.
 *
 * Every input has its own settable source, so any pattern can be applied to a
 * running chip.
 */
import { describe, expect, it } from 'vitest'
import { SimEngine } from '../src/sim/engine'
import { CATALOG } from '../src/model/catalog'
import { LOGIC_PARTS } from '../src/model/parts-logic'
import { validateLayout } from '../src/model/validate'
import type { ComponentInstance, ParamValue, Wire } from '../src/model/types'
import { RailTap, dcSource, dip, entryOf, pinHole, poweredLayout, tap, twoLead, wire } from './helpers'

type Bit = 0 | 1

class Bench {
  readonly engine: SimEngine
  private readonly u: ComponentInstance

  constructor(
    private readonly type: string,
    private readonly inputs: string[],
    params?: Record<string, ParamValue>,
  ) {
    const entry = entryOf(type)
    this.u = { ...dip('U1', type, 'f20'), params }
    const rt = new RailTap()
    const comps: ComponentInstance[] = [this.u]
    const wires: Wire[] = [
      wire(tap(this.u, entry, 'VCC'), rt.plus()),
      wire(tap(this.u, entry, 'GND'), rt.minus()),
    ]
    for (const pin of inputs) {
      comps.push(dcSource(`S_${pin}`))
      wires.push(wire(`S_${pin}:out`, tap(this.u, entry, pin)), wire(`S_${pin}:gnd`, rt.minus()))
    }
    this.engine = new SimEngine(poweredLayout(comps, wires))
    expect(this.engine.issues).toEqual([])
  }

  /** Set some inputs, then let the chip settle. */
  set(levels: Record<string, Bit | boolean>): this {
    for (const [pin, v] of Object.entries(levels)) {
      expect(this.inputs).toContain(pin)
      this.engine.setRuntimeParam(`S_${pin}`, 'offset', v ? 5 : 0)
    }
    this.engine.advance(4e-4)
    return this
  }

  /** Put a number on pins, least significant first. */
  put(pins: string[], n: number): this {
    return this.set(Object.fromEntries(pins.map((p, i) => [p, ((n >> i) & 1) as Bit])))
  }

  rise(pin: string): this {
    return this.set({ [pin]: 0 }).set({ [pin]: 1 })
  }

  fall(pin: string): this {
    return this.set({ [pin]: 1 }).set({ [pin]: 0 })
  }

  volts(pin: string): number {
    return this.engine.netVoltage(pinHole(this.u, entryOf(this.type), pin))
  }

  bit(pin: string): Bit {
    const v = this.volts(pin)
    expect(v > 3.5 || v < 1.5, `${this.type}.${pin} is at ${v}V`).toBe(true)
    return v > 2.5 ? 1 : 0
  }

  num(pins: string[]): number {
    return pins.reduce((n, p, i) => n | (this.bit(p) << i), 0)
  }

  floats(pin: string): boolean {
    return !(pin in (this.engine.telemetry().components.U1.outputs ?? {}))
  }
}

const seq = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i))

describe('catalog', () => {
  it('every 74xx part has power pins, a model and unique pin names', () => {
    for (const e of Object.values(LOGIC_PARTS)) {
      expect(CATALOG[e.type]).toBe(e)
      expect(new Set(e.pins).size, e.type).toBe(e.pins.length)
      expect(e.pins.length % 2, e.type).toBe(0)
      expect(e.pins, e.type).toEqual(expect.arrayContaining(['VCC', 'GND']))
    }
  })

  it('a model only names pins its package has', () => {
    // unknown pins read NaN and ignore drives, so a typo would pass silently
    for (const e of Object.values(LOGIC_PARTS)) {
      const b = new Bench(e.type, [])
      b.engine.advance(1e-3)
      const outs = b.engine.telemetry().components.U1.outputs ?? {}
      for (const pin of Object.keys(outs)) expect(e.pins, e.type).toContain(pin)
    }
  })
})

describe('gates', () => {
  const cases: [string, number, string, (v: number[]) => boolean][] = [
    ['sn7402', 4, 'AB', ([a, b]) => !(a | b)],
    ['sn74266', 4, 'AB', ([a, b]) => a === b],
    ['sn7410', 3, 'ABC', (v) => !v.every(Boolean)],
    ['sn7411', 3, 'ABC', (v) => v.every(Boolean)],
    ['sn7420', 2, 'ABCD', (v) => !v.every(Boolean)],
    ['sn7434', 6, 'A', ([a]) => !!a],
  ]
  it.each(cases)('%s: every gate, every input pattern', (type, units, inputs, f) => {
    const b = new Bench(type, seq(units, (i) => [...inputs].map((c) => `${i + 1}${c}`).join()).join().split(','))
    for (let n = 0; n < 1 << inputs.length; n++) {
      for (let u = 1; u <= units; u++) b.put([...inputs].map((c) => `${u}${c}`), n)
      const bits = [...inputs].map((_, i) => (n >> i) & 1)
      for (let u = 1; u <= units; u++) expect(b.bit(`${u}Y`), `${u}Y for ${bits}`).toBe(f(bits) ? 1 : 0)
    }
  })

  it('sn74125 passes A or lets go of the line', () => {
    const b = new Bench('sn74125', ['1A', '1OE'])
    expect(b.set({ '1A': 1 }).bit('1Y')).toBe(1)
    expect(b.set({ '1A': 0 }).bit('1Y')).toBe(0)
    expect(b.set({ '1A': 1, '1OE': 1 }).floats('1Y')).toBe(true)
    expect(Math.abs(b.volts('1Y'))).toBeLessThan(0.01)
  })
})

describe('arithmetic', () => {
  it('sn74283 adds all 512 input combinations', () => {
    const A = ['A1', 'A2', 'A3', 'A4']
    const B = ['B1', 'B2', 'B3', 'B4']
    const b = new Bench('sn74283', [...A, ...B, 'C0'])
    for (let n = 0; n < 512; n++) {
      const [x, y, c] = [n & 15, (n >> 4) & 15, n >> 8]
      b.put([...A, ...B, 'C0'], n)
      expect(b.num(['S1', 'S2', 'S3', 'S4', 'C4']), `${x}+${y}+${c}`).toBe(x + y + c)
    }
  })

  it('sn7485 orders all 256 pairs and follows the cascade inputs when equal', () => {
    const W = ['A0', 'A1', 'A2', 'A3', 'B0', 'B1', 'B2', 'B3']
    const b = new Bench('sn7485', [...W, 'IEQ', 'IGT', 'ILT']).set({ IEQ: 1 })
    for (let n = 0; n < 256; n++) {
      const [x, y] = [n & 15, n >> 4]
      b.put(W, n)
      expect([b.bit('OGT'), b.bit('OEQ'), b.bit('OLT')], `${x}?${y}`).toEqual([+(x > y), +(x === y), +(x < y)])
    }
    b.set({ IEQ: 0, IGT: 1 }) // the word is 15 = 15 here
    expect([b.bit('OGT'), b.bit('OEQ'), b.bit('OLT')]).toEqual([1, 0, 0])
    b.set({ IGT: 0, ILT: 1 })
    expect([b.bit('OGT'), b.bit('OEQ'), b.bit('OLT')]).toEqual([0, 0, 1])
  })
})

describe('selectors', () => {
  it('sn74153 routes each data line, and the enable forces 0', () => {
    const data = seq(4, (i) => `1C${i}`)
    const b = new Bench('sn74153', [...data, 'A', 'B', '1G', '2C2'])
    for (let sel = 0; sel < 4; sel++) {
      b.put(['A', 'B'], sel)
      for (let d = 0; d < 4; d++) expect(b.put(data, 1 << d).bit('1Y')).toBe(d === sel ? 1 : 0)
    }
    b.put(data, 15)
    expect(b.set({ '1G': 1 }).bit('1Y')).toBe(0)
    expect(b.put(['A', 'B'], 2).set({ '2C2': 1 }).bit('2Y')).toBe(1)
  })

  it('sn74151 routes each data line with its complement', () => {
    const data = seq(8, (i) => `D${i}`)
    const b = new Bench('sn74151', [...data, 'A', 'B', 'C', 'G'])
    for (let sel = 0; sel < 8; sel++) {
      b.put(['A', 'B', 'C'], sel)
      for (let d = 0; d < 8; d++) {
        b.put(data, 1 << d)
        expect([b.bit('Y'), b.bit('W')]).toEqual(d === sel ? [1, 0] : [0, 1])
      }
    }
    expect(b.put(data, 255).set({ G: 1 }).bit('Y')).toBe(0)
  })

  it('sn74157 picks the A word or the B word', () => {
    const A = seq(4, (i) => `${i + 1}A`)
    const B = seq(4, (i) => `${i + 1}B`)
    const Y = seq(4, (i) => `${i + 1}Y`)
    const b = new Bench('sn74157', [...A, ...B, 'S', 'G']).put(A, 0b0101).put(B, 0b0011)
    expect(b.num(Y)).toBe(0b0101)
    expect(b.set({ S: 1 }).num(Y)).toBe(0b0011)
    expect(b.set({ G: 1 }).num(Y)).toBe(0)
  })

  it('sn74138 pulls exactly the selected output low, only when enabled', () => {
    const Y = seq(8, (i) => `Y${i}`)
    const b = new Bench('sn74138', ['A', 'B', 'C', 'G1', 'G2A', 'G2B'])
    expect(b.set({ G1: 0 }).num(Y)).toBe(255)
    b.set({ G1: 1 })
    for (let n = 0; n < 8; n++) expect(b.put(['A', 'B', 'C'], n).num(Y)).toBe(255 ^ (1 << n))
    expect(b.set({ G2A: 1 }).num(Y)).toBe(255)
    expect(b.set({ G2A: 0, G2B: 1 }).num(Y)).toBe(255)
  })

  it('sn74139 has two independent decoders', () => {
    const b = new Bench('sn74139', ['1A', '1B', '1G', '2A', '2B', '2G'])
    for (let n = 0; n < 4; n++) {
      b.put(['1A', '1B'], n).put(['2A', '2B'], 3 - n)
      expect(b.num(seq(4, (i) => `1Y${i}`))).toBe(15 ^ (1 << n))
      expect(b.num(seq(4, (i) => `2Y${i}`))).toBe(15 ^ (8 >> n))
    }
    expect(b.set({ '1G': 1 }).num(seq(4, (i) => `1Y${i}`))).toBe(15)
  })

  it('sn74148 reports the highest active input for all 256 patterns', () => {
    const I = seq(8, (i) => `I${i}`)
    const b = new Bench('sn74148', [...I, 'EI'])
    for (let n = 0; n < 256; n++) {
      b.put(I, n)
      const active = n ^ 255
      const top = active ? 31 - Math.clz32(active) : -1
      expect(b.num(['A0', 'A1', 'A2']), `inputs ${n.toString(2)}`).toBe(top < 0 ? 7 : 7 - top)
      expect([b.bit('GS'), b.bit('EO')]).toEqual(top < 0 ? [1, 0] : [0, 1])
    }
    b.put(I, 0).set({ EI: 1 })
    expect([b.num(['A0', 'A1', 'A2']), b.bit('GS'), b.bit('EO')]).toEqual([7, 1, 1])
  })
})

describe('latches and flip-flops', () => {
  it('sn74279 sets, resets and holds', () => {
    const b = new Bench('sn74279', ['1S1', '1S2', '1R', '2S', '2R']).set({ '1S1': 1, '1S2': 1, '1R': 1, '2S': 1, '2R': 1 })
    expect(b.set({ '1S2': 0 }).set({ '1S2': 1 }).bit('1Q')).toBe(1)
    expect(b.set({ '1R': 0 }).set({ '1R': 1 }).bit('1Q')).toBe(0)
    expect(b.set({ '2S': 0 }).set({ '2S': 1 }).bit('2Q')).toBe(1)
    expect(b.bit('1Q')).toBe(0)
  })

  it('sn7475 is transparent while enabled and holds after', () => {
    const b = new Bench('sn7475', ['1D', '12EN', '3D', '34EN']).set({ '12EN': 1, '1D': 1 })
    expect([b.bit('1Q'), b.bit('1QN')]).toEqual([1, 0])
    expect(b.set({ '1D': 0 }).bit('1Q')).toBe(0)
    b.set({ '1D': 1 }).set({ '12EN': 0 }).set({ '1D': 0 })
    expect(b.bit('1Q')).toBe(1)
    expect(b.bit('3Q')).toBe(0)
  })

  it('sn7476 follows the JK table on falling edges only', () => {
    const b = new Bench('sn7476', ['1J', '1K', '1CLK', '1PRE', '1CLR']).set({ '1PRE': 1, '1CLR': 0 }).set({ '1CLR': 1 })
    let q = 0
    for (const [j, k] of [[1, 0], [0, 0], [0, 1], [0, 0], [1, 1], [1, 1], [1, 1]] as [Bit, Bit][]) {
      b.set({ '1J': j, '1K': k, '1CLK': 1 })
      expect(b.bit('1Q'), 'no change on the rising edge').toBe(q)
      b.set({ '1CLK': 0 })
      q = j && k ? 1 - q : j ? 1 : k ? 0 : q
      expect([b.bit('1Q'), b.bit('1QN')], `J=${j} K=${k}`).toEqual([q, 1 - q])
    }
    expect(b.set({ '1CLR': 0 }).bit('1Q')).toBe(0)
    expect(b.set({ '1CLR': 1, '1PRE': 0 }).bit('1Q')).toBe(1)
  })

  it.each([['sn74175', 4], ['sn74273', 8]] as const)('%s stores a word on the rising clock', (type, n) => {
    const D = seq(n, (i) => `${i + 1}D`)
    const Q = seq(n, (i) => `${i + 1}Q`)
    const b = new Bench(type, [...D, 'CLK', 'CLR']).set({ CLR: 1 })
    for (const word of [0b10100101, 0b01011010, 255].map((w) => w & ((1 << n) - 1))) {
      expect(b.put(D, word).rise('CLK').num(Q)).toBe(word)
      b.put(D, 0)
      expect(b.num(Q), 'held while D changes').toBe(word)
    }
    if (n === 4) expect(b.bit('1QN')).toBe(0)
    expect(b.set({ CLR: 0 }).num(Q)).toBe(0)
  })
})

describe('counters', () => {
  const Q = ['QA', 'QB', 'QC', 'QD']

  it.each(['sn74161', 'sn74163'])('%s counts, carries, holds and loads', (type) => {
    const b = new Bench(type, ['CLK', 'CLR', 'LOAD', 'ENP', 'ENT', 'A', 'B', 'C', 'D'])
    b.set({ CLR: 0, LOAD: 1, ENP: 1, ENT: 1 }).rise('CLK').set({ CLR: 1 })
    for (let i = 1; i <= 20; i++) {
      expect(b.rise('CLK').num(Q)).toBe(i % 16)
      expect(b.bit('RCO')).toBe(i % 16 === 15 ? 1 : 0)
    }
    expect(b.set({ ENP: 0 }).rise('CLK').num(Q)).toBe(4)
    expect(b.put(['A', 'B', 'C', 'D'], 11).set({ LOAD: 0 }).rise('CLK').num(Q)).toBe(11)
    b.set({ LOAD: 1, CLK: 0, CLR: 0 })
    expect(b.num(Q), 'clear without a clock').toBe(type === 'sn74161' ? 0 : 11)
    expect(b.set({ CLK: 1 }).num(Q)).toBe(0)
  })

  it.each([['sn7490', 5], ['sn7493', 8]] as const)('%s: both stages divide on falling edges', (type, high) => {
    const b = new Bench(type, ['CKA', 'CKB', 'R01', 'R02'])
    for (let i = 1; i <= 2 * high; i++) {
      b.set({ CKA: 1, CKB: 1 }).set({ CKA: 0, CKB: 0 })
      expect(b.num(Q)).toBe((i % 2) | ((i % high) << 1))
    }
    b.fall('CKA')
    expect(b.set({ R01: 1 }).num(Q), 'one reset pin is not enough').toBe(1)
    expect(b.set({ R02: 1 }).num(Q)).toBe(0)
  })

  it('sn7490 presets to 9', () => {
    expect(new Bench('sn7490', ['R91', 'R92']).set({ R91: 1, R92: 1 }).num(Q)).toBe(9)
  })
})

describe('shift registers and memory', () => {
  const Q8 = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH']

  it('sn74164 shifts a serial byte in', () => {
    const b = new Bench('sn74164', ['A', 'B', 'CLK', 'CLR']).set({ CLR: 1, B: 1 })
    for (let i = 7; i >= 0; i--) b.set({ A: ((0b11010010 >> i) & 1) as Bit }).rise('CLK')
    expect(b.num(Q8)).toBe(0b11010010)
    expect(b.set({ CLR: 0 }).num(Q8)).toBe(0)
  })

  it('sn74194 loads, shifts both ways and holds', () => {
    const Q = ['QA', 'QB', 'QC', 'QD']
    const b = new Bench('sn74194', ['A', 'B', 'C', 'D', 'S0', 'S1', 'SR', 'SL', 'CLK', 'CLR']).set({ CLR: 1 })
    expect(b.put(['A', 'B', 'C', 'D'], 0b0110).set({ S0: 1, S1: 1 }).rise('CLK').num(Q)).toBe(0b0110)
    expect(b.set({ S1: 0, SR: 1 }).rise('CLK').num(Q)).toBe(0b1101)
    expect(b.set({ S0: 0, S1: 1 }).rise('CLK').num(Q)).toBe(0b0110)
    expect(b.set({ S1: 0 }).rise('CLK').num(Q)).toBe(0b0110)
  })

  it('sn74595 shows a byte only after the latch clock', () => {
    const b = new Bench('sn74595', ['SER', 'SRCLK', 'RCLK', 'SRCLR', 'OE']).set({ SRCLR: 1 })
    for (let i = 7; i >= 0; i--) b.set({ SER: ((0x5a >> i) & 1) as Bit }).rise('SRCLK')
    expect(b.num(Q8)).toBe(0)
    expect(b.rise('RCLK').num(Q8)).toBe(0x5a)
    expect(b.set({ OE: 1 }).floats('QB')).toBe(true)
  })

  it('sn74219 remembers a different word at each of 16 addresses', () => {
    const A = seq(4, (i) => `A${i}`)
    const D = seq(4, (i) => `D${i + 1}`)
    const O = seq(4, (i) => `O${i + 1}`)
    const b = new Bench('sn74219', [...A, ...D, 'CS', 'WE']).set({ WE: 1 })
    for (let n = 0; n < 16; n++) b.put(A, n).put(D, (n * 7) & 15).set({ WE: 0 }).set({ WE: 1 })
    for (let n = 0; n < 16; n++) expect(b.put(A, n).num(O)).toBe((n * 7) & 15)
    expect(b.set({ CS: 1 }).floats('O1')).toBe(true)
  })

  it('sn74288 reads back the bytes in its data param', () => {
    const A = seq(5, (i) => `A${i}`)
    const b = new Bench('sn74288', [...A, 'CE'], { data: 'DE AD, be EF zz' })
    const O = seq(8, (i) => `O${i + 1}`)
    const want = [0xde, 0xad, 0xbe, 0xef, 0, 0]
    want.forEach((byte, n) => expect(b.put(A, n).num(O)).toBe(byte))
    expect(b.set({ CE: 1 }).floats('O1')).toBe(true)
  })
})

describe('power', () => {
  it('a chip loses its state with power and drives nothing without it', () => {
    const b = new Bench('sn74273', ['1D', 'CLK', 'CLR']).set({ CLR: 1, '1D': 1 }).rise('CLK')
    expect(b.bit('1Q')).toBe(1)
    b.engine.setRuntimeParam('PS1', 'voltage', 0)
    b.engine.advance(1e-3)
    expect(Math.abs(b.volts('1Q'))).toBeLessThan(0.1)
    b.engine.setRuntimeParam('PS1', 'voltage', 5)
    b.engine.advance(1e-3)
    expect(b.bit('1Q'), 'a clock already high at power-up is not an edge').toBe(0)
  })
})

// ------------------------------------------------------------- combined

/** Wire two chip pins (or a pin and a rail) together, each on a fresh hole. */
class Board {
  readonly parts = new Map<string, ComponentInstance>()
  readonly comps: ComponentInstance[] = []
  readonly wires: Wire[] = []
  readonly rt = new RailTap()
  private readonly used = new Map<string, number>()

  chip(id: string, type: string, at: string): this {
    const c = dip(id, type, at)
    this.parts.set(id, c)
    this.comps.push(c)
    return this.hi(`${id}.VCC`).lo(`${id}.GND`)
  }
  end(ref: string): string {
    const [id, pin] = ref.split('.')
    const c = this.parts.get(id)!
    const k = this.used.get(ref) ?? 0
    this.used.set(ref, k + 1)
    return tap(c, entryOf(c.type), pin, k)
  }
  join(a: string, b: string): this {
    this.wires.push(wire(this.end(a), this.end(b)))
    return this
  }
  hi(...refs: string[]): this {
    for (const r of refs) this.wires.push(wire(this.end(r), this.rt.plus()))
    return this
  }
  lo(...refs: string[]): this {
    for (const r of refs) this.wires.push(wire(this.end(r), this.rt.minus()))
    return this
  }
  source(id: string, ref: string, params?: Record<string, ParamValue>): this {
    this.comps.push(params ? { id, type: 'function_generator', params } : dcSource(id))
    this.wires.push(wire(`${id}:out`, this.end(ref)), wire(`${id}:gnd`, this.rt.minus()))
    return this
  }
  build(): SimEngine {
    const l = poweredLayout(this.comps, this.wires)
    // instruments default to one shelf column; that is all the validator needs
    const res = validateLayout(l)
    expect(res.errors).toEqual([])
    const e = new SimEngine(l)
    expect(e.issues).toEqual([])
    return e
  }
  bits(e: SimEngine, refs: string[]): number {
    return refs.reduce((n, ref, i) => {
      const [id, pin] = ref.split('.')
      const c = this.parts.get(id)!
      return n | ((e.netVoltage(pinHole(c, entryOf(c.type), pin)) > 2.5 ? 1 : 0) << i)
    }, 0)
  }
}

describe('chips working together', () => {
  it('two 74283s add 8-bit numbers through the carry chain', () => {
    const [x, y] = [0b10111001, 0b01101110]
    const b = new Board().chip('LO', 'sn74283', 'f5').chip('HI', 'sn74283', 'f20').join('LO.C4', 'HI.C0').lo('LO.C0')
    for (let i = 0; i < 8; i++) {
      const u = i < 4 ? 'LO' : 'HI'
      for (const [w, n] of [['A', x], ['B', y]] as const) {
        const pin = `${u}.${w}${(i % 4) + 1}`
        if ((n >> i) & 1) b.hi(pin)
        else b.lo(pin)
      }
    }
    const e = b.build()
    e.advance(2e-3)
    const S = seq(8, (i) => `${i < 4 ? 'LO' : 'HI'}.S${(i % 4) + 1}`)
    expect(b.bits(e, [...S, 'HI.C4'])).toBe(x + y)
  })

  it('a 74161 stepping a 74138 walks one low output across all eight', () => {
    const b = new Board().chip('CNT', 'sn74161', 'f5').chip('DEC', 'sn74138', 'f20')
    b.hi('CNT.CLR', 'CNT.LOAD', 'CNT.ENP', 'CNT.ENT', 'DEC.G1').lo('DEC.G2A', 'DEC.G2B')
    b.join('CNT.QA', 'DEC.A').join('CNT.QB', 'DEC.B').join('CNT.QC', 'DEC.C').source('CK', 'CNT.CLK')
    const e = b.build()
    e.advance(1e-3)
    for (let i = 1; i <= 16; i++) {
      e.setRuntimeParam('CK', 'offset', 5)
      e.advance(5e-4)
      e.setRuntimeParam('CK', 'offset', 0)
      e.advance(5e-4)
      expect(b.bits(e, seq(8, (k) => `DEC.Y${k}`))).toBe(255 ^ (1 << i % 8))
    }
  })

  it('a 7490 with QA joined to CKB counts BCD from a running clock', () => {
    const b = new Board().chip('CNT', 'sn7490', 'f5').join('CNT.QA', 'CNT.CKB')
    b.lo('CNT.R01', 'CNT.R02', 'CNT.R91', 'CNT.R92')
    b.source('CK', 'CNT.CKA', { waveform: 'square', frequency: 200, amplitude: 2.5, offset: 2.5 })
    const e = b.build()
    const seen: number[] = []
    e.advance(1.25e-3)
    for (let i = 0; i < 12; i++) {
      seen.push(b.bits(e, ['CNT.QA', 'CNT.QB', 'CNT.QC', 'CNT.QD']))
      e.advance(5e-3)
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1])
  })

  it('a 7493 resets itself at 6 through its own outputs', () => {
    const b = new Board().chip('CNT', 'sn7493', 'f5').join('CNT.QA', 'CNT.CKB')
    b.join('CNT.QB', 'CNT.R01').join('CNT.QC', 'CNT.R02')
    b.source('CK', 'CNT.CKA', { waveform: 'square', frequency: 200, amplitude: 2.5, offset: 2.5 })
    const e = b.build()
    const seen: number[] = []
    e.advance(1.25e-3)
    for (let i = 0; i < 8; i++) {
      seen.push(b.bits(e, ['CNT.QA', 'CNT.QB', 'CNT.QC', 'CNT.QD']))
      e.advance(5e-3)
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 0, 1])
  })

  it('two tri-state buffers share one line', () => {
    const b = new Board().chip('U', 'sn74125', 'f5').join('U.1Y', 'U.2Y').hi('U.1A').lo('U.2A')
    b.source('EN1', 'U.1OE').source('EN2', 'U.2OE')
    b.comps.push(twoLead('RL', 'resistor', 'a40', b.rt.minus(), { resistance: 1e4 }))
    b.wires.push(wire('b40', b.end('U.1Y')))
    const e = b.build()
    const line = (en1: number, en2: number) => {
      e.setRuntimeParam('EN1', 'offset', en1 ? 0 : 5)
      e.setRuntimeParam('EN2', 'offset', en2 ? 0 : 5)
      e.advance(1e-3)
      return e.netVoltage('a40')
    }
    expect(line(1, 0)).toBeGreaterThan(4.8)
    expect(line(0, 1)).toBeLessThan(0.1)
    expect(line(0, 0)).toBeLessThan(0.1)
  })
})
