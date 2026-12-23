import { describe, expect, it } from 'vitest'
import { looksSame } from '../src/three/internal/telemetry-diff'

const pinVoltages = { a: 1 }

describe('looksSame', () => {
  it('ignores voltages, current and power', () => {
    expect(looksSame({ pinVoltages, current: 1, power: 2 }, { pinVoltages: { a: 9 }, current: 3, power: 4 })).toBe(true)
  })
  it('sees brightness, burnout and segment changes', () => {
    expect(looksSame({ pinVoltages, ledBrightness: 0.2 }, { pinVoltages, ledBrightness: 0.21 })).toBe(false)
    expect(looksSame({ pinVoltages, ledBrightness: 0.2 }, { pinVoltages, ledBrightness: 0.201 })).toBe(true)
    expect(looksSame({ pinVoltages, burned: false }, { pinVoltages, burned: true })).toBe(false)
    expect(looksSame({ pinVoltages, segments: { a: true } }, { pinVoltages, segments: { a: false } })).toBe(false)
  })
  it('sees the sim starting and stopping', () => {
    expect(looksSame(null, { pinVoltages })).toBe(false)
    expect(looksSame({ pinVoltages }, null)).toBe(false)
    expect(looksSame(null, null)).toBe(true)
  })
  it('keeps refreshing a part that moves by itself', () => {
    expect(looksSame({ pinVoltages, speed: 40 }, { pinVoltages, speed: 40 })).toBe(false)
    expect(looksSame({ pinVoltages, sounding: true }, { pinVoltages, sounding: true })).toBe(false)
    expect(looksSame({ pinVoltages, speed: 0 }, { pinVoltages, speed: 0 })).toBe(true)
  })
})
