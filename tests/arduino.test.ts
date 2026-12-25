/**
 * The Arduino Uno: the language of a sketch, its timing, and its pins as
 * circuit elements. Expected values are worked out from the C++ rules for
 * 16-bit integers and from Ohm's law with the 25 Ω pins.
 */
import { describe, expect, it } from 'vitest'
import { SimEngine } from '../src/sim/engine'
import { compile, SketchError } from '../src/sim/arduino/compile'
import { validateLayout } from '../src/model/validate'
import { CATALOG } from '../src/model/catalog'
import blinkExample from '../examples/arduino-uno-blink.json'
import dimmerExample from '../examples/arduino-uno-dimmer.json'
import type { CircuitLayout, ComponentInstance, ParamValue, Wire } from '../src/model/types'

let n = 0
const w = (from: string, to: string): Wire => ({ id: `w${++n}`, from, to })
const two = (id: string, type: string, a: string, b: string, params?: Record<string, ParamValue>): ComponentInstance => ({
  id, type, holes: [a, b], params,
})
function uno(sketch: string, parts: ComponentInstance[] = [], wires: Wire[] = [], params: Record<string, ParamValue> = {}) {
  const layout: CircuitLayout = {
    version: 1,
    components: [{ id: 'U', type: 'arduino_uno', params: { sketch, ...params } }, ...parts],
    wires,
  }
  const res = validateLayout(layout)
  expect(res.errors).toEqual([])
  return new SimEngine(res.layout as CircuitLayout)
}
const DT = 1e-4
const run = (e: SimEngine, s: number, dt = DT) => e.advance(s, dt)
const tele = (e: SimEngine) => e.telemetry().components.U
const pin = (e: SimEngine, name: string) => tele(e).pinVoltages[name]
const errors = (e: SimEngine) => e.issues.filter((i) => i.level === 'error').map((i) => i.message)

/** What a sketch prints, with `body` in setup(). */
function prints(body: string, before = ''): string {
  const e = uno(`${before}\nvoid setup() { Serial.begin(115200);\n${body}\n}\nvoid loop() {}`)
  run(e, 0.3, 1e-3)
  expect(errors(e)).toEqual([])
  return tele(e).serial!.trimEnd()
}
/** The message for a sketch that must be refused. */
function refused(body: string, before = ''): string {
  try {
    compile(`${before}\nvoid setup() {\n${body}\n}\nvoid loop() {}`)
  } catch (err) {
    expect(err).toBeInstanceOf(SketchError)
    return (err as Error).message
  }
  throw new Error(`accepted: ${body}`)
}

describe('sketch language', () => {
  it.each([
    ['Serial.println(7 / 2);', '3'],
    ['Serial.println(-7 / 2);', '-3'],
    ['Serial.println(-7 % 3);', '-1'],
    ['Serial.println(7 / 2.0);', '3.50'],
    ['Serial.println(1.0 / 3, 4);', '0.3333'],
    ['Serial.println(2 + 3 * 4 - (6 - 1));', '9'],
    ['Serial.println(1 << 4 | 3);', '19'],
    ['Serial.println(~5);', '-6'],
    ['Serial.println(5 > 3 && 2 > 4);', '0'],
    ['Serial.println(1 ? 10 : 20);', '10'],
    ['Serial.println(255, HEX);', 'FF'],
    ['Serial.println(B1010, BIN);', '1010'],
    ["Serial.println('A');", 'A'],
    ["Serial.println('A' + 1);", '66'],
    ["Serial.println(char('A' + 1));", 'B'],
    ['Serial.println((int) 3.9);', '3'],
    ['byte b = 250; b += 10; Serial.println(b);', '4'],
    ['int i = 5; int j = i++ + ++i; Serial.println(j); Serial.println(i);', '12\n7'],
    ['Serial.println(map(512, 0, 1023, 0, 255));', '127'],
    ['Serial.println(constrain(300, 0, 255));', '255'],
    ['Serial.println(max(3, 7) - min(3, 7));', '4'],
    ['Serial.println(sizeof(long));', '4'],
    ['Serial.println(round(2.5));', '3'],
    ['Serial.println(sqrt(2), 3);', '1.414'],
    ['String s = "V = "; s += 2.5; s += \'!\'; Serial.println(s); Serial.println(s.length());', 'V = 2.50!\n9'],
    ['char t[] = "ok"; Serial.println(t); Serial.println(sizeof(t));', 'ok\n3'],
    ['byte x = 0; bitSet(x, 3); bitWrite(x, 0, 1); bitClear(x, 3); Serial.println(x);', '1'],
  ])('%s', (body, expected) => {
    expect(prints(body)).toBe(expected)
  })

  it('has 16-bit ints that overflow, and longs that do not', () => {
    expect(prints('int a = 1023; Serial.println(a * 100); Serial.println(a * 100L); Serial.println(32767 + 1);')).toBe(
      // 102300 − 2·65536 = −28772
      '-28772\n102300\n-32768',
    )
    expect(prints('unsigned int a = 1; int b = -1; Serial.println(b > a);')).toBe('1')
  })

  it('runs loops, switch, functions, references, arrays and statics', () => {
    expect(
      prints(
        `for (int i = 0; i < 6; i++) { if (i == 1) continue; if (i == 4) break; Serial.print(i); }
         int k = 3; while (k) k--; do { k += 2; } while (k < 5); Serial.println(k);
         for (int i = 0; i < 4; i++) switch (i) { case 1: Serial.print("one "); break; case 2: Serial.print("two "); default: Serial.print("d "); }
         Serial.println(factorial(7));
         int a = 1, b = 2; swap(a, b); Serial.println(a * 10 + b);
         Serial.println(sum(data, sizeof(data) / sizeof(data[0])));
         Serial.println(grid[1][2]);
         count(); count(); Serial.println(count());`,
        `int data[] = {1, 2, 3, 4};
         const byte grid[2][3] = {{1, 2, 3}, {4, 5, 6}};
         long factorial(int n) { return n < 2 ? 1 : n * factorial(n - 1); }
         void swap(int &x, int &y) { int t = x; x = y; y = t; }
         int sum(int v[], int n) { int s = 0; for (int i = 0; i < n; i++) s += v[i]; return s; }
         int count() { static int n = 0; n++; return n; }`,
      ),
    ).toBe('0236\nd one two d d 5040\n21\n10\n6\n3')
  })

  it('knows #define, const and enum', () => {
    expect(
      prints('state = ON; Serial.println(state + LED + N);', '#define LED 9 // pin\nconst int N = 4;\nenum State { OFF, ON };\nState state = OFF;'),
    ).toBe('14')
  })

  it.each([
    ['int a = 5\nint b = 6;', /^line 3: ";" expected before "int"/],
    ['digitalwrite(13, HIGH);', /did you mean "digitalWrite"/],
    ['digitalWrite(D13, HIGH);', /write the pin as 13/],
    ['x = 5;', /"x" was not declared/],
    ['int x = 1; if (x = 5) { }', /to compare, write "=="/],
    ['int x = 1; if (x == 5); { }', /ends the if/],
    ['pinMode(13);', /takes 2 values, not 1/],
    ['const int c = 1; c = 2;', /cannot be changed/],
    ['int x = "text";', /the value is text/],
    ['if (1) {', /every "\{" needs one|no closing/],
    ['struct P { int x; };', /not supported/],
    ['Serial.printf("x");', /Serial has no "printf"/],
  ])('refuses %s', (body, message) => {
    expect(refused(body)).toMatch(message)
  })
  it('refuses a sketch without loop() and unknown libraries', () => {
    expect(() => compile('void setup() {}')).toThrow(/no loop\(\)/)
    expect(() => compile('#include <Wire.h>\nvoid setup() {} void loop() {}')).toThrow(/line 1: the library "Wire.h"/)
    expect(() => compile('digitalWrite(13, 1);\nvoid setup() {}\nvoid loop() {}')).toThrow(/outside every function/)
  })
  it('reports a compile error and a bad array position instead of running on', () => {
    const e = uno('void setup() { oops(); }\nvoid loop() {}')
    run(e, 0.01)
    expect(errors(e)[0]).toMatch(/does not compile. Line 1: there is no function "oops"/)
    const f = uno('int a[3];\nvoid setup() {}\nvoid loop() {\n  static int i = 0;\n  a[i++] = 1;\n}')
    run(f, 0.01)
    expect(errors(f)[0]).toMatch(/stopped at line 5: position 3 is outside the array/)
  })
})

describe('sketch timing', () => {
  it('blinks with the period its delays ask for', () => {
    const e = uno(CATALOG.arduino_uno.params![0].default as string)
    const edges: number[] = []
    let last = 0
    while (e.time < 3) {
      e.step(1e-3)
      const high = pin(e, 'D13') > 2.5 ? 1 : 0
      if (high && !last) edges.push(e.time)
      last = high
    }
    expect(edges).toHaveLength(3)
    expect(edges[2] - edges[1]).toBeCloseTo(1, 2)
  })
  it('millis() follows the circuit clock, and loops without delay keep up', () => {
    const e = uno(`unsigned long last = 0; bool on = false;
      void setup() { pinMode(8, OUTPUT); }
      void loop() { if (millis() - last >= 20) { last = millis(); on = !on; digitalWrite(8, on); } }`)
    let edges = 0
    let was = false
    while (e.time < 0.4) {
      e.step(DT)
      const now = pin(e, 'D8') > 2.5
      if (now !== was) edges++
      was = now
    }
    expect(edges).toBeGreaterThanOrEqual(19)
    expect(edges).toBeLessThanOrEqual(20)
  })
  it('sends serial text at the baud rate', () => {
    // 200 characters at 9600 baud take 208 ms; 64 of them wait in the buffer
    const e = uno(`void setup() { Serial.begin(9600); for (int i = 0; i < 200; i++) Serial.print('x'); pinMode(4, OUTPUT); digitalWrite(4, HIGH); } void loop() {}`)
    run(e, 0.13)
    expect(pin(e, 'D4')).toBeLessThan(1)
    run(e, 0.02)
    expect(pin(e, 'D4')).toBeGreaterThan(4)
    expect(tele(e).board!.tx).toBe(1)
    run(e, 0.1)
    expect(tele(e).board!.tx).toBe(0)
  })
  it('reads what is typed into the monitor', () => {
    const e = uno(`void setup() { Serial.begin(9600); } void loop() { if (Serial.available()) { char c = Serial.read(); if (c == '1') digitalWrite(13, HIGH); Serial.print(c); } }`)
    run(e, 0.01)
    e.setRuntimeParam('U', 'serialIn', 'a1')
    run(e, 0.02)
    expect(tele(e).serial).toBe('a1')
  })
  it('starts again after a reset', () => {
    const e = uno(`void setup() { Serial.begin(9600); Serial.println("start"); } void loop() { delay(10); }`)
    run(e, 0.05)
    e.setRuntimeParam('U', 'reset', true)
    run(e, 0.01)
    expect(tele(e).serial).toBe('')
    e.setRuntimeParam('U', 'reset', false)
    run(e, 0.05)
    expect(tele(e).serial).toBe('start\n')
  })
  it('counts button edges with an interrupt while loop() is in a delay', () => {
    const e = uno(
      `volatile int n = 0; void hit() { n++; }
       void setup() { pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), hit, FALLING); Serial.begin(9600); }
       void loop() { delay(500); Serial.println(n); }`,
      [{ id: 'S', type: 'pushbutton', at: 'f5' }],
      [w('U:D2', 'd5'), w('g7', 'top-1'), w('U:GND', 'top-0')],
    )
    for (let i = 0; i < 3; i++) {
      run(e, 0.05)
      e.setRuntimeParam('S', 'pressed', true)
      run(e, 0.05)
      e.setRuntimeParam('S', 'pressed', false)
    }
    run(e, 0.25)
    expect(tele(e).serial).toBe('3\n')
  })
})

describe('Uno pins in a circuit', () => {
  const HIGH13 = 'void setup() { pinMode(13, OUTPUT); digitalWrite(13, HIGH); } void loop() {}'
  const ledParts = (ohms: number) => [
    two('R', 'resistor', 'a5', 'a9', { resistance: ohms }),
    two('L', 'led', 'b9', 'b10', { color: 'red' }),
  ]

  it('drives an LED through 220 Ω with the current of 5 V − Vf over 245 Ω', () => {
    const e = uno(HIGH13, ledParts(220), [w('U:D13', 'b5'), w('c10', 'top-3'), w('U:GND', 'top-0')])
    run(e, 0.05)
    const t = e.telemetry().components
    const vf = t.L.pinVoltages.anode - t.L.pinVoltages.cathode
    expect(t.R.current).toBeCloseTo((5 - vf) / 245, 4)
    expect(pin(e, 'D13')).toBeCloseTo(5 - 25 * t.R.current!, 2)
    expect(t.L.ledBrightness).toBeGreaterThan(0.95)
    expect(errors(e)).toEqual([])
  })
  it('stays dark when the ground wire is missing', () => {
    const e = uno(HIGH13, ledParts(220), [w('U:D13', 'b5'), w('c10', 'top-3')])
    run(e, 0.05)
    expect(e.telemetry().components.L.ledBrightness).toBeLessThan(0.001)
  })
  it('warns when a pin gives more than 40 mA', () => {
    const e = uno(HIGH13, [two('R', 'resistor', 'a5', 'a9', { resistance: 47 })], [w('U:D13', 'b5'), w('b9', 'top-3'), w('U:GND', 'top-0')])
    run(e, 0.05)
    expect(errors(e).join()).toMatch(/pin 13 carries 69 mA/) // 5 / 72
  })
  it('reads a button with INPUT_PULLUP: 1 open, 0 pressed', () => {
    const e = uno(
      'void setup() { pinMode(2, INPUT_PULLUP); pinMode(13, OUTPUT); } void loop() { digitalWrite(13, digitalRead(2)); }',
      [{ id: 'S', type: 'pushbutton', at: 'f5' }],
      [w('U:D2', 'd5'), w('g7', 'top-1'), w('U:GND', 'top-0')],
    )
    run(e, 0.01)
    expect(pin(e, 'D2')).toBeGreaterThan(4.9)
    expect(pin(e, 'D13')).toBeGreaterThan(4.9)
    e.setRuntimeParam('S', 'pressed', true)
    run(e, 0.01)
    expect(pin(e, 'D2')).toBeLessThan(0.1)
    expect(pin(e, 'D13')).toBeLessThan(0.1)
  })
  const divider = (ref = '') =>
    uno(
      `void setup() { ${ref} Serial.begin(9600); } void loop() { Serial.println(analogRead(A0)); delay(100); }`,
      [two('R1', 'resistor', 'a5', 'a9', { resistance: 10e3 }), two('R2', 'resistor', 'b9', 'b13', { resistance: 1e3 })],
      [w('U:5V', 'b5'), w('U:A0', 'c9'), w('c13', 'top-1'), w('U:GND', 'top-0')],
    )
  it('converts a divider: 1/11 of the supply is count 93', () => {
    const e = divider()
    run(e, 0.05)
    expect(tele(e).serial).toBe('93\n') // 1024 / 11 = 93.09
  })
  it('uses the 1.1 V reference when asked', () => {
    const e = divider('analogReference(INTERNAL);')
    run(e, 0.05)
    expect(tele(e).serial).toBe('423\n') // 5/11 V over 1.1 V · 1024 = 423.1
  })
  it('dims an LED with PWM in proportion to the duty', () => {
    const dim = (duty: number, p = 9) => {
      const e = uno(`void setup() { analogWrite(${p}, ${duty}); } void loop() {}`, ledParts(330), [
        w(`U:D${p}`, 'b5'), w('c10', 'top-3'), w('U:GND', 'top-0'),
      ])
      run(e, 0.1)
      return e.telemetry().components.L.ledBrightness!
    }
    const full = dim(255)
    expect(dim(64) / full).toBeCloseTo(0.25, 1)
    expect(dim(128) / full).toBeCloseTo(0.5, 1)
    expect(dim(0)).toBe(0)
    // pin 8 has no PWM: it goes to the nearer level
    expect(dim(64, 8)).toBe(0)
    expect(dim(200, 8)).toBeCloseTo(full, 2)
  })
  it('shows the mean voltage of a PWM pin, as a meter does', () => {
    const e = uno('void setup() { analogWrite(9, 51); } void loop() {}', [], [w('U:D9', 'a1')])
    run(e, 0.5)
    expect(pin(e, 'D9')).toBeGreaterThan(0.9)
    expect(pin(e, 'D9')).toBeLessThan(1.1) // 5 V · 51 / 255
  })
  it('runs a shift register with shiftOut', () => {
    const e = uno(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT);
      digitalWrite(4, LOW); shiftOut(2, 3, MSBFIRST, B10100000); digitalWrite(4, HIGH); } void loop() {}`)
    let bits = ''
    let clock = false
    while (e.time < 0.01) {
      e.step(DT)
      const now = pin(e, 'D3') > 2.5
      if (now && !clock) bits += pin(e, 'D2') > 2.5 ? 1 : 0
      clock = now
    }
    expect(bits).toBe('10100000')
    expect(pin(e, 'D4')).toBeGreaterThan(4.9)
  })
  it('measures a pulse with pulseIn', () => {
    const e = uno(`void setup() { Serial.begin(9600); analogWrite(9, 128); } void loop() { Serial.println(pulseIn(7, HIGH)); delay(500); }`, [], [w('U:D9', 'a1'), w('U:D7', 'b1')])
    run(e, 0.1, 2e-5)
    // half of 1/490.2 s
    expect(Math.abs(Number(tele(e).serial) - 1024)).toBeLessThan(45)
  })
  it('turns a servo to the angle the sketch writes', () => {
    const e = uno(`#include <Servo.h>\nServo s; void setup() { s.attach(9); s.write(45); } void loop() {}`, [
      { id: 'SV', type: 'servo', holes: ['a5', 'a6', 'a7'] },
    ], [w('U:5V', 'b5'), w('U:GND', 'b6'), w('U:D9', 'b7')])
    run(e, 0.2, 2e-5)
    // 1008 µs, seen in steps of 20 µs (2°)
    expect(Math.abs(e.telemetry().components.SV.angle! - 45)).toBeLessThan(2)
  })
  it('feeds 3.3 V, warns on a short, and lives from VIN without USB', () => {
    const e = uno(HIGH13)
    run(e, 0.01)
    expect(pin(e, '3V3')).toBeCloseTo(3.3, 1)
    const short = uno(HIGH13, [], [w('U:5V', 'a1'), w('U:GND', 'b1')])
    run(short, 0.01)
    expect(errors(short).join()).toMatch(/is 5V joined to GND/)
    const battery: ComponentInstance = { id: 'B', type: 'battery', pos: { x: 0, z: -7 } }
    const v = uno(HIGH13, [battery], [w('B:+', 'U:VIN'), w('B:-', 'U:GND')], { usb: false })
    run(v, 0.01)
    expect(pin(v, 'D13')).toBeCloseTo(5, 1)
    const dead = uno(HIGH13, [], [], { usb: false })
    run(dead, 0.01)
    expect(pin(dead, 'D13')).toBeCloseTo(0, 3)
    expect(tele(dead).board!.on).toBe(0)
  })
})

describe('Uno examples', () => {
  const load = (raw: unknown) => {
    const res = validateLayout(raw)
    expect(res.errors).toEqual([])
    expect(res.warnings).toEqual([])
    return new SimEngine(res.layout as CircuitLayout)
  }
  it('blinks the LED on the breadboard with the one on the board', () => {
    const e = load(blinkExample)
    run(e, 0.4)
    let t = e.telemetry().components
    expect(t.D1.ledBrightness).toBeGreaterThan(0.9)
    expect(t.UNO1.board!.l).toBeGreaterThan(0.9)
    run(e, 0.4)
    t = e.telemetry().components
    expect(t.D1.ledBrightness).toBeLessThan(0.01)
    expect(t.UNO1.board!.l).toBeLessThan(0.01)
    expect(e.issues).toEqual([])
  })
  it('dims the LED with the knob', () => {
    const e = load(dimmerExample)
    const at = (position: number) => {
      e.setRuntimeParam('RV1', 'position', position)
      run(e, 0.3)
      return e.telemetry().components.D1.ledBrightness!
    }
    expect(at(0)).toBeLessThan(0.01)
    const half = at(0.5)
    const full = at(1)
    expect(full).toBeGreaterThan(0.9)
    expect(half / full).toBeCloseTo(0.5, 1)
    expect(e.telemetry().components.UNO1.serial).toMatch(/knob 1023  level 255\n$/)
  })
})
