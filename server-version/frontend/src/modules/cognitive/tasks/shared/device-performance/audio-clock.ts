import { prepareAudioContext } from '../audio'
export async function openClock() {
  const audio = await prepareAudioContext()
  if (!audio || audio.context.state !== 'running') throw Error('当前设备未能启动声音，请检查输出后重试。')
  const ctx = audio.context,
    stamp = ctx.getOutputTimestamp?.(),
    now = performance.now()
  const mapped = Boolean(
    stamp &&
      Number.isFinite(stamp.contextTime) &&
      Number.isFinite(stamp.performanceTime) &&
      stamp.performanceTime! > 0 &&
      Math.abs(now - stamp.performanceTime!) < 250,
  )
  const offset = mapped ? stamp!.performanceTime! - stamp!.contextTime! * 1000 : now - ctx.currentTime * 1000
  const nodes: OscillatorNode[] = []
  return {
    facts: {
      sampleRate: ctx.sampleRate,
      estimate: mapped ? ('output-timestamp' as const) : ('context-clock' as const),
      latencyMs: audio.latencyMs,
    },
    context: ctx,
    tone(at: number, duration: number) {
      const when = (at - offset) / 1000
      if (when < ctx.currentTime + 0.008) throw Error('声音调度时间不足，请重试。')
      const osc = ctx.createOscillator(),
        amp = ctx.createGain()
      osc.frequency.value = 700
      osc.connect(amp)
      amp.connect(ctx.destination)
      amp.gain.setValueAtTime(0, when)
      amp.gain.linearRampToValueAtTime(0.12, when + 0.004)
      amp.gain.linearRampToValueAtTime(0, when + duration / 1000)
      osc.onended = () => {
        osc.disconnect()
        amp.disconnect()
      }
      osc.start(when)
      osc.stop(when + duration / 1000 + 0.002)
      nodes.push(osc)
      return when * 1000 + offset
    },
    stop() {
      for (const node of nodes) {
        try {
          node.stop()
        } catch {
          /* already ended */
        }
      }
      nodes.length = 0
    },
  }
}
export type SoundClock = Awaited<ReturnType<typeof openClock>>
