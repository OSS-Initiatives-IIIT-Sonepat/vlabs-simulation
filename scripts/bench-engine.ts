/**
 * ENGINE BENCH — how many times faster than real time each circuit solves.
 * Usage: npx vite-node scripts/bench-engine.ts   (or: npx tsx scripts/bench-engine.ts)
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SimEngine } from '../src/sim/engine'
import { layoutFromUnknownJson } from '../src/bridge/vlabs-to-layout'

const root = join(import.meta.dirname, '../examples')
for (const dir of ['', 'labs', 'vlabs']) {
  for (const f of readdirSync(join(root, dir)).filter((n) => n.endsWith('.json'))) {
    const { layout } = layoutFromUnknownJson(JSON.parse(readFileSync(join(root, dir, f), 'utf8')))
    const e = new SimEngine(layout)
    e.advance(0.02) // JIT + turn-on transient
    const t0 = performance.now()
    let sim = 0
    while (performance.now() - t0 < 300) {
      e.advance(0.005)
      sim += 0.005
    }
    const wall = (performance.now() - t0) / 1000
    const nodes = (e as unknown as { sys: { nodeCount: number } }).sys.nodeCount
    console.log(`${(dir + '/' + f).padEnd(34)} nodes ${String(nodes).padStart(3)}  ${((wall / sim) * 50).toFixed(1).padStart(7)} us/step  ${(sim / wall).toFixed(1).padStart(7)}x real time`)
  }
}
