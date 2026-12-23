/**
 * SMOOTHNESS PROBE — short, cross-platform frame-time check (~40 s).
 *
 * Serves dist/ and drives four windows over a dense circuit: idle, orbit,
 * sim running, and sim running + orbit. Reports rAF frame times, how many
 * frames actually hit the GPU, and main-thread CPU per second.
 *
 * Usage: npm run build && node scripts/smoothness.mjs
 *        SMOOTH_MODE=performance  SMOOTH_LAYOUT=examples/blinky-555.json
 *        SMOOTH_DPR=1             SMOOTH_PROFILE=1 (top self-time functions)
 *        CHROME_PATH=... to use an installed Chrome instead of Playwright's
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const MODE = process.env.SMOOTH_MODE ?? '' // '' = the app's own default
const LAYOUT = process.env.SMOOTH_LAYOUT ?? 'examples/date-display.json'
const DPR = Number(process.env.SMOOTH_DPR ?? 1.25)
const WINDOW_MS = 2500

const server = await preview({ root, preview: { port: 0 }, logLevel: 'error' })
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }), args: ['--ignore-gpu-blocklist'] })
const context = await browser.newContext({
  viewport: { width: 1440, height: 810 },
  deviceScaleFactor: DPR,
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.addInitScript(
  ({ layout, mode }) => {
    localStorage.setItem('bb.onboarded', '1')
    if (mode) localStorage.setItem('bb.renderMode', mode)
    localStorage.setItem('bb.layout', layout)
    const p = (window.__p = { draws: 0, log: [], gl: '' })
    const orig = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...a) {
      const gl = orig.call(this, kind, ...a)
      if (gl && kind === 'webgl2' && !gl.__w) {
        gl.__w = true
        const ext = gl.getExtension('WEBGL_debug_renderer_info')
        p.gl = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?'
        for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
          const f = gl[k]
          gl[k] = function (...x) {
            p.draws++
            return f.apply(this, x)
          }
        }
      }
      return gl
    }
    const tick = (t) => {
      p.log.push([t, p.draws])
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  },
  { layout: readFileSync(new URL(LAYOUT, new URL('..', import.meta.url)), 'utf8'), mode: MODE },
)
await page.goto(url)
await page.waitForSelector('canvas')
await page.waitForTimeout(3500) // shaders, HDRI, entry camera glide

const cdp = await context.newCDPSession(page)
await cdp.send('Performance.enable')
const cpu = async () =>
  (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value

async function orbit(ms) {
  const end = Date.now() + ms
  let dir = 1
  while (Date.now() < end) {
    await page.mouse.move(720, 230)
    await page.mouse.down()
    for (let i = 0; i < 25 && Date.now() < end; i++) {
      await page.mouse.move(720 + dir * i * 8, 230)
      await page.waitForTimeout(12)
    }
    await page.mouse.up()
    dir = -dir
  }
}

async function measure(name, drive) {
  await page.evaluate(() => (window.__p.log = []))
  const c0 = await cpu()
  await drive()
  const c1 = await cpu()
  const log = await page.evaluate(() => window.__p.log)
  const dts = log.slice(1).map((f, i) => f[0] - log[i][0]).sort((a, b) => a - b)
  const drawn = log.slice(1).filter((f, i) => f[1] > log[i][1])
  const secs = (log.at(-1)[0] - log[0][0]) / 1000
  const q = (p) => (dts[Math.floor(p * (dts.length - 1))] ?? 0).toFixed(1)
  console.log(
    `${name.padEnd(14)} fps ${(dts.length / secs).toFixed(1).padStart(5)}  p50 ${q(0.5)}ms  p95 ${q(0.95)}ms  ` +
      `gpu-frames/s ${(drawn.length / secs).toFixed(1).padStart(5)}  draws/frame ${Math.round((log.at(-1)[1] - log[0][1]) / Math.max(1, drawn.length))}  ` +
      `main-thread ${(((c1 - c0) / secs) * 100).toFixed(0)}%`,
  )
}

console.log(`${await page.evaluate(() => window.__p.gl)} | mode ${MODE || 'default'} | dpr ${DPR} | ${LAYOUT}`)
await measure('idle', () => page.waitForTimeout(WINDOW_MS))
await measure('orbit', () => orbit(WINDOW_MS))
await page.keyboard.press('Space') // run
await page.waitForTimeout(500)
if (process.env.SMOOTH_PROFILE) {
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.start')
}
const t0 = Date.now()
await measure('sim', () => page.waitForTimeout(WINDOW_MS))
if (process.env.SMOOTH_PROFILE) {
  const { profile } = await cdp.send('Profiler.stop')
  const self = new Map()
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  profile.samples.forEach((id, i) => {
    const n = byId.get(id)
    const k = `${n.callFrame.functionName || '(anon)'} :${n.callFrame.lineNumber}:${n.callFrame.columnNumber}`
    self.set(k, (self.get(k) ?? 0) + profile.timeDeltas[i])
  })
  const total = profile.endTime - profile.startTime
  for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 14))
    console.log(`    ${((v / total) * 100).toFixed(1).padStart(5)}%  ${k}`)
}
await measure('sim + orbit', () => orbit(WINDOW_MS))
const clock = await page.evaluate(() => document.body.innerText.match(/\d+\.\d+\s*s/)?.[0] ?? '?')
console.log(`sim clock after ${((Date.now() - t0) / 1000 + 0.5).toFixed(1)}s wall: ${clock}`)
if (errors.length) console.log('page errors:', errors.slice(0, 3))
await browser.close()
await server.close()
process.exit(0)
