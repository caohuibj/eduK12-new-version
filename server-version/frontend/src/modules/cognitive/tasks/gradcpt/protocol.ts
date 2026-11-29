import { gradConfig, gradPlan, type GradRaw, type GradSlot } from './classic'
export type Profile = 'experience' | 'research'
export const version = '1.0.0',
  algorithm = 'grad-tmb300-or-fnv1a-xorshift32-90-10-v1'
export function configFor(profile: Profile) {
  return {
    profile,
    totalTrials: 1,
    imageCount: profile === 'research' ? 300 : 100,
    transitionMs: 800,
    materialVersion: 'tmb-apr24-ec09ea0',
    report: { reportVersion: '3.0.0', referenceMode: 'none' },
  } as const
}
export type Config = ReturnType<typeof configFor>
export const formalPlan = (c: Config, seed: string) => gradPlan(gradConfig(c.profile), seed)
export function matchesConfig(v: Record<string, unknown>): v is Config {
  if (v.profile !== 'research' && v.profile !== 'experience') return false
  const c = configFor(v.profile),
    r = v.report as Config['report'] | undefined
  return (
    v.totalTrials === 1 &&
    v.imageCount === c.imageCount &&
    v.transitionMs === 800 &&
    v.materialVersion === c.materialVersion &&
    r?.reportVersion === '3.0.0' &&
    r.referenceMode === 'none'
  )
}
export type Stop = 'visibility_lost' | 'window_blur' | 'paint_stall' | 'frame-log-bound' | 'input-log-bound'
export type Block = {
  phase: 'test'
  startUs: number
  endUs: number
  status: 'complete' | 'interrupted'
  stopReason: Stop | null
  stages: { startUs: number; endUs: number | null; framesUs: number[] }[]
  events: GradRaw['events']
}
export const clock = () => Math.round(performance.now() * 1000) / 1000
// Each rAF gets an actual time offset. Keeping integer microseconds avoids storing redundant opacity/slot labels for every frame.
export function compact(raw: GradRaw): Block {
  const startUs = Math.round(raw.startedAtPerfMs * 1000)
  const stages = raw.slots.map((s) => ({
    startUs: Math.round(s.startMs * 1000) - startUs,
    endUs: s.endMs === null ? null : Math.round(s.endMs * 1000) - startUs,
    framesUs: [] as number[],
  }))
  for (const f of raw.frames) {
    const s = stages[f.slotIndex]
    s.framesUs.push(Math.round(f.atMs * 1000) - startUs - s.startUs)
  }
  return {
    phase: 'test',
    startUs,
    endUs: Math.round(raw.endedAtPerfMs * 1000),
    status: raw.status,
    stopReason: raw.stopReason as Stop | null,
    stages,
    events: raw.events.map((e) => ({ ...e })),
  }
}
export function opacityForOffset(offsetUs: number, durationMs: number) {
  return Math.round(Math.min(1, offsetUs / (durationMs * 1000)) * 1e6) / 1e6
}
export function expand(b: Block, plan: GradSlot[]): GradRaw {
  const slots = b.stages.map((s, index) => ({
    index,
    startMs: (s.startUs + b.startUs) / 1000,
    endMs: s.endUs === null ? null : (s.endUs + b.startUs) / 1000,
  }))
  const frames = b.stages.flatMap((s, slotIndex) =>
    s.framesUs.map((offset) => ({
      atMs: (s.startUs + b.startUs + offset) / 1000,
      slotIndex,
      opacity: opacityForOffset(offset, plan[slotIndex].durationMs),
    })),
  )
  return {
    plan,
    startedAtPerfMs: b.startUs / 1000,
    endedAtPerfMs: b.endUs / 1000,
    status: b.status,
    stopReason: b.stopReason,
    slots,
    frames,
    events: b.events,
    overflow: b.stopReason === 'frame-log-bound' || b.stopReason === 'input-log-bound',
  }
}
