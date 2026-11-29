export type Profile = 'experience' | 'standard' | 'research'
export const version = '2.0.0',
  algorithm = 'mot-ten-objects-balanced-load-2-3-5-v2'
export const loads = [2, 3, 5] as const
export type Load = (typeof loads)[number]
export const configFor = (profile: Profile) =>
  ({
    profile,
    totalTrials: profile === 'experience' ? 9 : profile === 'standard' ? 27 : 45,
    objectCount: 10,
    fieldDeg: 12,
    objectDiameterDeg: 1.2,
    speedDegPerSecond: 4,
    cueMs: 1000,
    motionMs: 8000,
    maskMs: 500,
    layoutVersion: algorithm,
    report: { reportVersion: '3.0.0', referenceMode: 'none' },
  }) as const
export type Config = ReturnType<typeof configFor>
export function matchesConfig(v: Record<string, unknown>): v is Config {
  if (!['experience', 'standard', 'research'].includes(String(v.profile))) return false
  const c = configFor(v.profile as Profile)
  return Object.entries(c).every(([k, val]) =>
    k === 'report'
      ? (v.report as Config['report'])?.reportVersion === '3.0.0' &&
        (v.report as Config['report']).referenceMode === 'none'
      : v[k] === val,
  )
}
export type Calibration = {
  referenceCssPx: number
  viewingDistanceMm: number
  viewportWidth: number
  viewportHeight: number
  devicePixelRatio: number
  zoom: number
}
export function fieldSize(c: Calibration) {
  return (2 * c.viewingDistanceMm * Math.tan((6 * Math.PI) / 180) * c.referenceCssPx) / 50
}
export type Circle = { x: number; y: number; vx: number; vy: number }
function random(seed: string) {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function shuffled<T>(a: readonly T[], rnd: () => number) {
  const copy = [...a]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    const prev = copy[j]
    copy[j] = copy[i]
    copy[i] = prev
  }
  return copy
}
function reflect(value: number) {
  const doubled = 21.6
  const p = (((value - 0.6) % doubled) + doubled) % doubled
  return 0.6 + (p <= 10.8 ? p : doubled - p)
}
export function position(o: Circle, ms: number) {
  return { x: reflect(o.x + (o.vx * ms) / 1000), y: reflect(o.y + (o.vy * ms) / 1000) }
}
export function planFor(config: Config, seed: string, index: number, practice = false) {
  if (!seed || !Number.isInteger(index) || index < 0 || index >= (practice ? 2 : config.totalTrials))
    throw Error('追踪呈现序号无效')
  const block = Math.floor(index / 9),
    load: Load = practice
      ? ([2, 3] as const)[index]
      : shuffled([...loads, ...loads, ...loads], random(seed + ':load:' + block))[index % 9]
  const rnd = random(algorithm + ':' + seed + ':' + (practice ? 'practice' : 'formal') + ':' + index)
  const ids = Array.from({ length: 10 }, (_, i) => i),
    targetIds = shuffled(ids, rnd)
      .slice(0, load)
      .sort((a, b) => a - b),
    labels = shuffled(ids, rnd)
  const objects: Circle[] = [],
    start: Circle[] = [],
    end: { x: number; y: number }[] = []
  // The reviewed historical runner used reflection in a 12-degree field. Also keep the final response disks physically separate.
  while (objects.length < 10) {
    let found = false
    for (let i = 0; i < 4000; i++) {
      const x = 0.6 + rnd() * 10.8,
        y = 0.6 + rnd() * 10.8,
        a = rnd() * Math.PI * 2
      const o = {
          x,
          y,
          vx: config.speedDegPerSecond * Math.cos(a),
          vy: config.speedDegPerSecond * Math.sin(a),
        },
        p = position(o, config.motionMs)
      if (
        start.some((v) => Math.hypot(v.x - x, v.y - y) < 1.5) ||
        end.some((v) => Math.hypot(v.x - p.x, v.y - p.y) < 1.5)
      )
        continue
      objects.push(o)
      start.push(o)
      end.push(p)
      found = true
      break
    }
    if (!found) throw Error('无法构建不重叠的追踪终点')
  }
  return { load, objects, targetIds, labels }
}
export type Trial = {
  phase: 'test'
  index: number
  load: Load
  calibration: Calibration
  cueOn: number
  motionOn: number | null
  hideOn: number | null
  probeOn: number | null
  end: number
  frameOffsetsMs: number[]
  frameDeltasUs?: number[]
  selected: number[]
  stop: 'complete' | 'visibility_lost' | 'window_blur' | 'layout_changed' | 'frame_capacity'
}
export function encodeFrames(trial: Trial): Trial {
  // Small recordings retain millisecond offsets. At high refresh, store successive integer microseconds, preserving the original clock precision.
  if (trial.frameOffsetsMs.length < 1000) return structuredClone(trial)
  let previousUs = 0
  const frameDeltasUs = trial.frameOffsetsMs.map((offset) => {
    const timeUs = Math.round(offset * 1000)
    const delta = timeUs - previousUs
    previousUs = timeUs
    return delta
  })
  return { ...trial, frameOffsetsMs: [], frameDeltasUs }
}
export function frameTimesUs(trial: Trial) {
  if (!trial.frameDeltasUs) return trial.frameOffsetsMs.map((offset) => Math.round(offset * 1000))
  let time = 0
  return trial.frameDeltasUs.map((delta) => (time += delta))
}

// This is a display-quality check. Complete but technically invalid sequences contribute to the exclusion count.
export function timingFault(t: Trial, config: Config, timesUs = frameTimesUs(t)) {
  if (t.motionOn === null || t.hideOn === null || t.probeOn === null || timesUs.length < 200) return true
  const us = (ms: number) => Math.round(ms * 1000)
  const duration = us(t.hideOn) - us(t.motionOn)
  const tolerance = 50000
  if (
    us(t.motionOn) - us(t.cueOn) > us(config.cueMs) + tolerance ||
    us(t.probeOn) - us(t.hideOn) > us(config.maskMs) + tolerance ||
    duration > us(config.motionMs) + tolerance
  )
    return true
  return (
    duration - timesUs[timesUs.length - 1] > tolerance ||
    timesUs.some((time, i) => i > 0 && time - timesUs[i - 1] > tolerance)
  )
}
