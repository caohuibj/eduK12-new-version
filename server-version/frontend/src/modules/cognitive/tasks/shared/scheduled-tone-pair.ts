import { prepareAudioContext } from './audio'

export interface TonePair {
  firstHz: number
  secondHz: number
  toneMs: number
  gapMs: number
}
export type SoundPlayback = 'completed' | 'interrupted' | 'unavailable'

// Sound timing is scheduled on the audio clock. The wall-clock timer only detects a failed device.
export function playScheduledPair(pair: TonePair, signal: AbortSignal): Promise<SoundPlayback> {
  return new Promise((resolve) => {
    const oscillators: OscillatorNode[] = [],
      gains: GainNode[] = []
    let context: AudioContext | undefined
    let ended = false
    let timer: number
    const stateChanged = () => {
      if (context?.state !== 'running') finish('interrupted')
    }
    const abort = () => finish('interrupted')
    function finish(value: SoundPlayback) {
      if (ended) return
      ended = true
      window.clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      context?.removeEventListener('statechange', stateChanged)
      for (const o of oscillators) {
        o.onended = null
        if (value !== 'completed') {
          try {
            o.stop()
          } catch {
            /* never started or already stopped */
          }
        }
        o.disconnect()
      }
      for (const gain of gains) gain.disconnect()
      resolve(value)
    }
    if (signal.aborted) {
      finish('interrupted')
      return
    }
    signal.addEventListener('abort', abort, { once: true })
    timer = window.setTimeout(() => finish('unavailable'), 4000)
    void prepareAudioContext()
      .then((audio) => {
        if (ended) return
        if (!audio || audio.context.state !== 'running') {
          finish('unavailable')
          return
        }
        context = audio.context
        context.addEventListener('statechange', stateChanged)
        window.clearTimeout(timer)
        timer = window.setTimeout(() => finish('unavailable'), 2 * pair.toneMs + pair.gapMs + 2500)
        const duration = pair.toneMs / 1000
        const first = context.currentTime + 0.05
        const second = first + duration + pair.gapMs / 1000
        let completed = 0
        for (const [hz, at] of [
          [pair.firstHz, first],
          [pair.secondHz, second],
        ]) {
          const o = context.createOscillator(),
            gain = context.createGain()
          oscillators.push(o)
          gains.push(gain)
          o.type = 'sine'
          o.frequency.setValueAtTime(hz, at)
          gain.gain.setValueAtTime(0, at)
          gain.gain.linearRampToValueAtTime(0.1, at + 0.015)
          gain.gain.setValueAtTime(0.1, at + duration - 0.015)
          gain.gain.linearRampToValueAtTime(0, at + duration)
          o.connect(gain)
          gain.connect(context.destination)
          o.onended = () => {
            completed++
            if (completed === 2)
              finish(
                context!.state === 'running' && context!.currentTime >= second + duration - 0.005
                  ? 'completed'
                  : 'interrupted',
              )
          }
          o.start(at)
          o.stop(at + duration)
        }
      })
      .catch(() => finish('unavailable'))
  })
}
