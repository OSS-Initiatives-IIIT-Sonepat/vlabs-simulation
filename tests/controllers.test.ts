/**
 * The 8051, the PIC18F4550, the ADC0804 and the ESP32 board, each running real
 * programs in the circuit that a student builds around it.
 */
import { describe, expect, it } from 'vitest'
import { SimEngine } from '../src/sim/engine'
import { compile } from '../src/sim/arduino/compile'
import { TARGET_8051, TARGET_PIC } from '../src/sim/chips/controllers'
import { validateLayout } from '../src/model/validate'
import type { CircuitLayout, ComponentInstance, ParamValue, Wire } from '../src/model/types'

let n = 0
const w = (from: string, to: string): Wire => ({ id: `w${++n}`, from, to })
const two = (id: string, type: string, a: string, b: string, params?: Record<string, ParamValue>): ComponentInstance => ({
  id, type, holes: [a, b], params,
})
const DT = 1e-4
function build(components: ComponentInstance[], wires: Wire[]) {
  const layout: CircuitLayout = { version: 1, components, wires }
  const res = validateLayout(layout)
  expect(res.errors).toEqual([])
  return new SimEngine(res.layout as CircuitLayout)
}
const errors = (e: SimEngine) => e.issues.filter((i) => i.level === 'error').map((i) => i.message)
const lit = (e: SimEngine, id = 'D') => (e.telemetry().components[id].ledBrightness ?? 0) > 0.05
const volts = (e: SimEngine, id: string, pin: string) => e.telemetry().components[id].pinVoltages[pin]
/** Moments (s) at which `seen` changes. */
function changes(e: SimEngine, seconds: number, seen: () => boolean, step = 2e-3): number[] {
  const out: number[] = []
  let was = seen()
  for (let t = 0; t < seconds; t += step) {
    e.advance(step, DT)
    if (seen() !== was) {
      was = !was
      out.push(e.time)
    }
  }
  return out
}
const supply: ComponentInstance = { id: 'PS', type: 'power_supply', params: { voltage: 5 } }
const rails = [w('PS:+', 'top+0'), w('PS:-', 'top-0'), w('top+49', 'bot+49'), w('top-48', 'bot-48')]

/** 8051 in columns 3 to 22: pins 1-20 in row g, 40-21 in row d. */
function mcs51(program: string, parts: ComponentInstance[] = [], wires: Wire[] = [], leave: string[] = []) {
  const all: Record<string, Wire> = {
    vcc: w('a3', 'top+2'), ea: w('a12', 'top+9'), gnd: w('j22', 'bot-18'), reset: w('j11', 'bot-9'),
  }
  return build(
    [supply, { id: 'U', type: 'at89s52', at: 'g3', params: { program } },
      ...(leave.includes('crystal') ? [] : [two('X', 'crystal', 'h20', 'h21')]), ...parts],
    [...rails, ...Object.keys(all).filter((k) => !leave.includes(k)).map((k) => all[k]), ...wires],
  )
}
/** An LED from +5 V through 470 Ω into P1.0. */
const sink = [two('R', 'resistor', 'b30', 'b34', { resistance: 470 }), two('D', 'led', 'c34', 'c35')]
const sinkWires = [w('a30', 'top+25'), w('a35', 'i3')]
const DELAY = 'void delay(unsigned int ms){unsigned int i,j;for(i=0;i<ms;i++)for(j=0;j<120;j++);}\n'
const BLINK51 = `#include <reg51.h>\nsbit LED = P1^0;\n${DELAY}void main(void){while(1){LED=0;delay(50);LED=1;delay(50);}}`

describe('AT89S52', () => {
  it('blinks with the delay loop of the labs, about 1 ms a round', () => {
    const e = mcs51(BLINK51, sink, sinkWires)
    const t = changes(e, 0.3, () => lit(e))
    expect(errors(e)).toEqual([])
    expect(t.length).toBeGreaterThan(3)
    expect(t[3] - t[1]).toBeGreaterThan(0.085)
    expect(t[3] - t[1]).toBeLessThan(0.125)
  })
  it.each([['crystal', 'no clock'], ['ea', 'EA (pin 31)']])('without its %s it says why it does not run', (part, why) => {
    const e = mcs51(BLINK51, sink, sinkWires, [part])
    e.advance(0.1, DT)
    expect(errors(e).join()).toContain(why)
    expect(lit(e)).toBe(false)
  })
  it('a HIGH pin is too weak for an LED, and reads a button to ground', () => {
    const e = mcs51(`#include <reg51.h>\nsbit K = P3^2;\nvoid main(void){K=1;P1=0xFF;while(1){P2=K?0x0F:0xF0;}}`,
      [two('R', 'resistor', 'h14', 'h30', { resistance: 100 })], [w('j30', 'bot-25')])
    e.advance(0.02, DT)
    expect(volts(e, 'U', 'P2.4')).toBeGreaterThan(4.5)
    expect(volts(e, 'U', 'P2.0')).toBeLessThan(0.1)
  })
  it('refuses what the chip or the compiler does not have', () => {
    const no = (body: string, before = '') => () => compile(`#include <reg51.h>\n${before}\nvoid main(void){${body}}`, TARGET_8051)
    expect(no('TMOD = 1;')).toThrow(/TMOD/)
    expect(no('unsigned char code = 0;')).toThrow(/C51/)
    expect(no('', 'sbit RD = P3^7;')).toThrow(/already/)
    expect(no('digitalWrite(1, 1);')).toThrow()
  })
})

/** ADC0804 in columns 40 to 49: pins 1-10 in row f, 20-11 in row e. */
const adcParts = (vin: number): ComponentInstance[] => [
  { id: 'A', type: 'adc0804', at: 'f40' },
  two('RC', 'resistor', 'd41', 'd36', { resistance: 1e4 }),
  two('CC', 'capacitor', 'h43', 'h53', { capacitance: 150e-12 }),
  { id: 'VS', type: 'power_supply', params: { voltage: vin }, pos: { x: 40, z: -7 } },
]
const adcWires = () => [
  w('a40', 'top+32'), w('j40', 'bot-32'), w('j46', 'bot-37'), w('j47', 'bot-38'), w('j49', 'bot-40'),
  w('j53', 'bot-43'), w('c36', 'g43'), w('VS:+', 'j45'), w('VS:-', 'top-35'),
  w('j19', 'g41'), w('i18', 'g42'), w('i14', 'g44'),
  // DB0..DB7 (columns 42..49, row e) to P1.0..P1.7
  ...Array.from({ length: 8 }, (_, b) => w(`c${42 + b}`, `i${3 + b}`)),
]
describe('ADC0804', () => {
  it.each([[0, 0], [1, 51], [2.5, 128], [5, 255]])('an 8051 reads %s V as %i', (vin, code) => {
    const e = mcs51(
      `#include <reg51.h>\nsbit ADC_RD=P3^7;sbit ADC_WR=P3^6;sbit ADC_INTR=P3^2;
void main(void){unsigned char v;while(1){ADC_WR=0;ADC_WR=1;while(ADC_INTR==1);P1=0xFF;ADC_RD=0;v=P1;ADC_RD=1;P2=v;}}`,
      adcParts(vin), adcWires())
    e.advance(0.05, DT)
    expect(errors(e)).toEqual([])
    const read = Array.from({ length: 8 }, (_, b) => (volts(e, 'U', `P2.${b}`) > 2.5 ? 1 << b : 0)).reduce((a, b) => a + b, 0)
    expect(Math.abs(read - code)).toBeLessThanOrEqual(1)
    expect(e.telemetry().components.U.registers?.P2).toBe(read)
  })
  it('keeps converting by itself with INTR joined to WR', () => {
    const e = build(
      [supply, { id: 'A', type: 'adc0804', at: 'f36' }, { id: 'VS', type: 'power_supply', params: { voltage: 1.5 } },
        two('RC', 'resistor', 'b37', 'b33', { resistance: 1e4 }), two('CC', 'capacitor', 'c33', 'c32', { capacitance: 150e-12 })],
      [...rails, w('a36', 'top+30'), w('g36', 'bot-30'), w('g37', 'bot-31'), w('g42', 'bot-35'), w('g43', 'bot-36'), w('g45', 'bot-38'),
        w('g38', 'g40'), w('d33', 'g39'), w('a32', 'top-27'), w('VS:+', 'g41'), w('VS:-', 'bot-40')],
    )
    e.advance(0.01, DT)
    expect(errors(e)).toEqual([])
    const bits = Array.from({ length: 8 }, (_, b) => (volts(e, 'A', `DB${b}`) > 2.5 ? 1 << b : 0)).reduce((a, b) => a + b, 0)
    expect(bits).toBe(77)
  })
})

/** PIC in columns 3 to 22: MCLR g3, VDD g13, VSS g14; RB7 d3, VDD2 d11, VSS2 d12, RD0 g21. */
function pic(program: string, parts: ComponentInstance[] = [], wires: Wire[] = [], mclr = true) {
  return build(
    [supply, { id: 'U', type: 'pic18f4550', at: 'g3', params: { program: `#include <xc.h>\n${program}` } },
      two('RM', 'resistor', 'h3', 'h1', { resistance: 1e4 }), ...parts],
    [...rails, w('j13', 'bot+10'), w('j14', 'bot-11'), w('a11', 'top+8'), w('a12', 'top-9'),
      ...(mclr ? [w('j1', 'bot+0')] : []), ...wires],
  )
}
const source = [two('R', 'resistor', 'h30', 'h34', { resistance: 330 }), two('D', 'led', 'i34', 'i35')]
const sourceWires = [w('i21', 'j30'), w('j35', 'bot-29')]
const XTAL = '#define _XTAL_FREQ 8000000UL\n'

describe('PIC18F4550', () => {
  it.each([['0x70', 0.1], ['0x60', 0.2]])('OSCCON = %s gives a period of %s s', (osc, period) => {
    const e = pic(`${XTAL}void main(void){OSCCON=${osc};TRISDbits.TRISD0=0;while(1){LATDbits.LATD0=1;__delay_ms(50);LATDbits.LATD0=0;__delay_ms(50);}}`,
      source, sourceWires)
    const t = changes(e, 0.5, () => lit(e))
    expect(errors(e)).toEqual([])
    expect(t[3] - t[1]).toBeCloseTo(period, 2)
  })
  it('Timer0 toggles the LED from its interrupt while main() waits', () => {
    const e = pic(`void __interrupt() isr(void){if(INTCONbits.TMR0IF){INTCONbits.TMR0IF=0;TMR0=62411;LATDbits.LATD0^=1;}}
void main(void){OSCCON=0x70;TRISDbits.TRISD0=0;T0CON=0x85;TMR0=62411;INTCONbits.TMR0IE=1;INTCONbits.GIE=1;while(1){}}`, source, sourceWires)
    const t = changes(e, 0.6, () => lit(e))
    expect(errors(e)).toEqual([])
    expect(t[2] - t[0]).toBeCloseTo(0.2, 2)
  })
  it.each([[2, false], [3, true]])('the ADC compares %s V with half the supply', (v, on) => {
    const e = pic(`void main(void){ADCON1=0x0E;TRISAbits.TRISA0=1;TRISDbits.TRISD0=0;ADCON2=0b10101010;ADCON0=0x01;while(1){
ADCON0bits.GO=1;while(ADCON0bits.GO);unsigned int v=((unsigned int)ADRESH<<8)|ADRESL;LATDbits.LATD0=(v>512);}}`,
      [...source, { id: 'VS', type: 'power_supply', params: { voltage: v }, pos: { x: 40, z: -7 } }],
      [...sourceWires, w('VS:+', 'j4'), w('VS:-', 'top-35')])
    e.advance(0.1, DT)
    expect(errors(e)).toEqual([])
    expect(lit(e)).toBe(on)
  })
  it('CCP1 gives a quarter of the time HIGH on RC2', () => {
    const e = pic('void main(void){OSCCON=0x70;TRISCbits.TRISC2=0;PR2=255;T2CON=0b00000100;CCP1CON=0b00001100;CCPR1L=64;while(1);}',
      [two('R', 'resistor', 'h19', 'h30', { resistance: 1000 })], [w('j30', 'bot-25')])
    e.advance(0.05, DT)
    let high = 0
    for (let i = 0; i < 400; i++) {
      e.advance(DT, DT)
      if (volts(e, 'U', 'RC2') > 2.5) high++
    }
    expect(errors(e)).toEqual([])
    expect(high / 400).toBeCloseTo(0.25, 1)
  })
  it('stays in reset while MCLR hangs in the air', () => {
    const e = pic(`${XTAL}void main(void){TRISDbits.TRISD0=0;LATDbits.LATD0=1;while(1);}`, source, sourceWires, false)
    e.advance(0.1, DT)
    expect(errors(e).join()).toContain('MCLR')
    expect(lit(e)).toBe(false)
  })
  it('refuses a register it does not model', () => {
    expect(() => compile('#include <xc.h>\nvoid main(void){TXSTA=1;}', TARGET_PIC)).toThrow(/TXSTA/)
  })
})

function esp(sketch: string, pin: string) {
  return build(
    [{ id: 'E', type: 'esp32_devkitc', params: { sketch } },
      two('R', 'resistor', 'h30', 'h34', { resistance: 330 }), two('D', 'led', 'i34', 'i35')],
    [w(`E:${pin}`, 'j30'), w('E:GND', 'j35')],
  )
}
describe('ESP32-DevKitC', () => {
  it('blinks at 3.3 V', () => {
    const e = esp('void setup(){pinMode(2,OUTPUT);} void loop(){digitalWrite(2,HIGH);delay(50);digitalWrite(2,LOW);delay(50);}', 'GPIO2')
    let top = 0
    const t = changes(e, 0.4, () => {
      top = Math.max(top, volts(e, 'E', 'GPIO2') || 0)
      return lit(e)
    })
    expect(errors(e)).toEqual([])
    expect(t[3] - t[1]).toBeCloseTo(0.1, 2)
    expect(top).toBeGreaterThan(3)
    expect(top).toBeLessThan(3.31)
  })
  it('dims with ledcWrite', () => {
    const share = (duty: number) => {
      const e = esp(`void setup(){ledcAttach(5,5000,8);} void loop(){ledcWrite(5,${duty});}`, 'GPIO5')
      e.advance(0.8, DT)
      expect(errors(e)).toEqual([])
      return volts(e, 'E', 'GPIO5') / 3.3 // the mean, as a meter shows it
    }
    expect(share(64)).toBeCloseTo(0.25, 1)
    expect(share(128)).toBeCloseTo(0.5, 1)
    expect(share(255)).toBeGreaterThan(0.95)
  })
  it('has 32-bit int, a 12-bit ADC and pull-ups', () => {
    const e = esp('void setup(){Serial.begin(115200);pinMode(4,INPUT_PULLUP);int big=100000;Serial.println(big);Serial.println(digitalRead(4));Serial.println(analogRead(34));} void loop(){}', 'GPIO34')
    e.advance(0.1, DT)
    expect(errors(e)).toEqual([])
    expect(e.telemetry().components.E.serial!.trim().split(/\s+/)).toEqual(['100000', '1', '0'])
  })
})
