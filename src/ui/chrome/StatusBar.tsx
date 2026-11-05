/**
 * StatusBar — top-left transport: play, pause, reset, and the sim clock.
 * A short note appears under it when a new sim issue or Studio progress arrives.
 */
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../../state/store'
import type { RenderProgress } from '../../three/scene-api'
import { PauseIcon, PlayIcon, ResetIcon, showToast, tick } from '../kit'

const EXPAND_MS = 3000
/** sampling updates reach React at most this often (perf budget: ≤10Hz) */
const PROGRESS_THROTTLE_MS = 250

// --- Studio render progress (module-level sink, like the kit's showToast) ---
// The scene's RenderModeManager emits progress from inside the rAF loop; the
// App glue routes it here and the mounted StatusBar renders it through the
// capsule's existing expansion mechanism. Throttled so per-sample events
// can't drive 60Hz React renders; phase changes always pass through.
let renderProgressSink: ((p: RenderProgress) => void) | null = null
let lastProgressPhase: RenderProgress['phase'] | null = null
let lastProgressPushMs = 0

/** Feed Studio convergence progress into the status capsule (safe pre-mount). */
export function pushRenderProgress(p: RenderProgress): void {
  if (p.phase === lastProgressPhase && p.phase === 'sampling') {
    const now = performance.now()
    if (now - lastProgressPushMs < PROGRESS_THROTTLE_MS) return
    lastProgressPushMs = now
  }
  lastProgressPhase = p.phase
  renderProgressSink?.(p)
}

/** Capsule line for a Studio progress payload. */
export function renderProgressText(p: RenderProgress): string {
  switch (p.phase) {
    case 'loading':
      return 'Studio: loading ray tracer…'
    case 'building':
      return 'Studio: preparing scene…'
    case 'sampling':
      return `Studio: rendering… ${p.samples}/${p.targetSamples} samples`
    case 'converged':
      return `Studio render complete · ${p.samples} samples`
  }
}

/** Compact tabular clock: seconds with 2 decimals, m:ss.s past a minute. */
export function formatSimTime(t: number): string {
  if (!Number.isFinite(t) || t < 0) return '0.00 s'
  if (t < 60) return `${t.toFixed(2)} s`
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`
}

export function StatusBar() {
  const running = useStore((s) => s.running)
  const simTime = useStore((s) => s.simTime)
  const issues = useStore((s) => s.issues)

  const [detail, setDetail] = useState<string | null>(null)
  const expandTimer = useRef<number | null>(null)
  const flash = (text: string) => {
    setDetail(text)
    if (expandTimer.current != null) window.clearTimeout(expandTimer.current)
    expandTimer.current = window.setTimeout(() => {
      expandTimer.current = null
      setDetail(null)
    }, EXPAND_MS)
  }
  useEffect(
    () => () => {
      if (expandTimer.current != null) window.clearTimeout(expandTimer.current)
    },
    [],
  )

  // expand when a message we haven't shown yet appears in the issue list
  const prevIssuesRef = useRef<string[]>([])
  useEffect(() => {
    const msgs = issues.map((i) => i.message)
    const fresh = msgs.find((m) => !prevIssuesRef.current.includes(m))
    prevIssuesRef.current = msgs
    if (fresh) flash(fresh)
  }, [issues])

  // Studio render-mode progress: every update re-arms the 3s collapse timer,
  // so the capsule stays open while sampling and collapses after convergence
  useEffect(() => {
    renderProgressSink = (p) => flash(renderProgressText(p))
    return () => {
      renderProgressSink = null
    }
  }, [])

  const play = () => {
    tick()
    useStore.getState().startSim()
  }
  const pause = () => {
    tick()
    useStore.getState().stopSim()
  }
  const reset = () => {
    tick(16)
    useStore.getState().resetSim()
    showToast('Simulation reset')
  }

  return (
    <div className="app-transport">
      <div className="app-transport-bar" role="group" aria-label="Simulation">
        <button
          type="button"
          className="app-transport-btn"
          aria-label="Pause simulation"
          aria-pressed={!running}
          onClick={pause}
        >
          <PauseIcon size={18} />
        </button>
        <button
          type="button"
          className="app-transport-btn"
          aria-label="Run simulation"
          aria-pressed={running}
          onClick={play}
        >
          <PlayIcon size={18} />
        </button>
        <button type="button" className="app-transport-btn" aria-label="Reset simulation" onClick={reset}>
          <ResetIcon size={18} />
        </button>
        <span className="app-transport-time lg-tabular">{formatSimTime(simTime)}</span>
      </div>
      {detail && <div className="app-transport-note">{detail}</div>}
    </div>
  )
}
