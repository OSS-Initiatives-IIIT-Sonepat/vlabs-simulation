/**
 * The Arduino Uno R3 as a part: its header pins, where they are on the real
 * board, and the sketch a new one runs. One plan unit is 0.1 inch.
 */
import type { OffboardShape } from './breadboard'

/** Arduino pin number → name on the header (A0 is 14). */
export const UNO_IO = [
  'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5',
] as const

/** Header pins in inches/1000 from the front left corner, USB on the left. */
const HEADERS: [name: string, x: number, y: number][] = [
  ...Array.from({ length: 8 }, (_, i): [string, number, number] => [`D${i}`, 2600 - 100 * i, 2000]),
  // the wider gap between 7 and 8 is on the real board too
  ...Array.from({ length: 6 }, (_, i): [string, number, number] => [`D${i + 8}`, 1740 - 100 * i, 2000]),
  ...Array.from({ length: 6 }, (_, i): [string, number, number] => [`A${i}`, 2160 + 100 * i, 100]),
  ['GND', 1760, 100],
  ['5V', 1660, 100],
  ['3V3', 1560, 100],
  ['VIN', 1960, 100],
  ['RESET', 1460, 100],
  ['IOREF', 1360, 100],
  ['AREF', 1040, 2000],
  ['GND2', 1860, 100],
  ['GND3', 1140, 2000],
  ['SDA', 940, 2000],
  ['SCL', 840, 2000],
]
export const UNO_PINS: readonly string[] = HEADERS.map(([name]) => name)

/** The USB socket stands out over the left edge. */
export const UNO_OVERHANG = 2.6
export const UNO_SIZE = { w: 27, d: 21 }
/** Underside of the board, on short feet on the table. */
export const UNO_BASE_Y = -0.95
/** Board 1.6 mm (drawn a little thinner), header 8.5 mm. */
export const UNO_PCB_H = 0.55
export const UNO_HEADER_H = 3.35

const top = UNO_BASE_Y + UNO_PCB_H + UNO_HEADER_H
export const UNO_SHAPE: OffboardShape = {
  w: UNO_SIZE.w + UNO_OVERHANG,
  d: UNO_SIZE.d,
  h: top,
  y: top,
  terminals: HEADERS.map(([, x, y]) => ({
    x: UNO_OVERHANG + x / 100,
    z: UNO_SIZE.d - y / 100,
    exit: y > 1000 ? -1 : 1,
  })),
}

export const BLINK_SKETCH = `void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, HIGH);
  delay(500);
  digitalWrite(13, LOW);
  delay(500);
}
`
