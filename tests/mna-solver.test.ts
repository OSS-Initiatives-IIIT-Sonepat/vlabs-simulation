import { describe, expect, it } from 'vitest'
import { GMIN, MnaSystem } from '../src/sim/mna'

/** Small deterministic PRNG so a failure is reproducible. */
function rng(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

describe('MnaSystem', () => {
  it('solves random sparse networks to a tiny residual, across value changes', () => {
    const rand = rng(7)
    for (let trial = 0; trial < 40; trial++) {
      const n = 2 + Math.floor(rand() * 60)
      const sys = new MnaSystem(n)
      const edges = Array.from({ length: n * 2 }, () => [
        Math.floor(rand() * (n + 1)) - 1,
        Math.floor(rand() * (n + 1)) - 1,
      ])
      for (let pass = 0; pass < 3; pass++) {
        const A = Array.from({ length: n }, (_, i) =>
          Array.from({ length: n }, (_, j) => (i === j ? GMIN : 0)),
        )
        const rhs = new Array<number>(n).fill(0)
        sys.beginStamp()
        for (const [p, q] of edges) {
          if (p === q) continue
          const g = 10 ** (rand() * 6 - 4)
          sys.addConductance(p, q, g)
          if (p >= 0) A[p][p] += g
          if (q >= 0) A[q][q] += g
          if (p >= 0 && q >= 0) {
            A[p][q] -= g
            A[q][p] -= g
          }
          const i = rand() - 0.5
          sys.addCurrent(p, i)
          sys.addCurrent(q, -i)
          if (p >= 0) rhs[p] += i
          if (q >= 0) rhs[q] -= i
        }
        // tie the network to ground so the answer is well conditioned
        sys.addElement(0, 0, 1)
        A[0][0] += 1
        expect(sys.factorIfNeeded()).toBe(true)
        const x = new Float64Array(n)
        sys.solveInto(x)
        for (let r = 0; r < n; r++) {
          let s = -rhs[r]
          let scale = 1
          for (let c = 0; c < n; c++) {
            s += A[r][c] * x[c]
            scale = Math.max(scale, Math.abs(A[r][c] * x[c]))
          }
          expect(Math.abs(s) / scale).toBeLessThan(1e-9)
        }
      }
    }
  })

  it('falls back to partial pivoting when the diagonal is weak', () => {
    const sys = new MnaSystem(2)
    sys.beginStamp()
    sys.addElement(0, 1, 2)
    sys.addElement(1, 0, 4)
    sys.addCurrent(0, 6)
    sys.addCurrent(1, 8)
    expect(sys.factorIfNeeded()).toBe(true)
    const x = new Float64Array(2)
    sys.solveInto(x)
    expect(x[0]).toBeCloseTo(2, 6)
    expect(x[1]).toBeCloseTo(3, 6)
  })

  it('replans when a later stamp touches a new pair of nodes', () => {
    const sys = new MnaSystem(3)
    const solve = (link: boolean): Float64Array => {
      sys.beginStamp()
      sys.addNorton(0, -1, 10, 1)
      sys.addConductance(0, 1, 1)
      sys.addConductance(1, -1, 1)
      sys.addConductance(2, -1, 1)
      if (link) sys.addConductance(1, 2, 1)
      expect(sys.factorIfNeeded()).toBe(true)
      const x = new Float64Array(3)
      sys.solveInto(x)
      return x
    }
    expect(solve(false)[2]).toBeCloseTo(0, 6)
    expect(solve(true)[2]).toBeCloseTo(solve(true)[1] / 2, 6)
    expect(solve(false)[1]).toBeCloseTo(10 / 3, 6)
  })
})
