import { describe, expect, it, afterEach, vi } from 'vitest'
import { prepareAudioContext } from '../../shared/audio'
import { playScheduledPair } from '../../shared/scheduled-tone-pair'

vi.mock('../../shared/audio', () => ({ prepareAudioContext: vi.fn() }))
const stimulus = { firstHz: 480, secondHz: 600, toneMs: 300, gapMs: 1500 }
function audioDevice() {
  const tones: ReturnType<typeof oscillator>[] = []
  function oscillator() {
    return {
      type: '',
      frequency: { setValueAtTime: vi.fn() },
      start: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
      connect: vi.fn(),
      onended: null as null | (() => void),
    }
  }
  const gains: ReturnType<typeof gain>[] = []
  function gain() {
    return {
      gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
    }
  }
  const context = Object.assign(new EventTarget(), {
    state: 'running',
    currentTime: 10,
    destination: {},
    createOscillator() {
      const o = oscillator()
      tones.push(o)
      return o
    },
    createGain() {
      const g = gain()
      gains.push(g)
      return g
    },
  })
  vi.mocked(prepareAudioContext).mockResolvedValue({ context: context as unknown as AudioContext, latencyMs: null })
  return { context, tones, gains }
}
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})
describe('audio clock scheduling', () => {
  it('schedules both envelopes on a single clock and waits for both Web Audio completion events', async () => {
    const { context, tones, gains } = audioDevice()
    const promise = playScheduledPair(stimulus, new AbortController().signal)
    let complete = false
    void promise.then(() => {
      complete = true
    })
    await Promise.resolve()
    expect(tones).toHaveLength(2)
    for (const [i, time] of [10.05, 11.85].entries()) {
      expect(tones[i].start.mock.calls[0][0]).toBeCloseTo(time)
      expect(tones[i].stop.mock.calls[0][0]).toBeCloseTo(time + 0.3)
      expect(tones[i].frequency.setValueAtTime.mock.calls[0][0]).toBe(i ? 600 : 480)
      expect(gains[i].gain.linearRampToValueAtTime.mock.calls.map((c) => c[0])).toEqual([0.1, 0])
    }
    context.currentTime = 10.36
    tones[0].onended?.()
    await Promise.resolve()
    expect(complete).toBe(false)
    context.currentTime = 12.16
    tones[1].onended?.()
    expect(await promise).toBe('completed')
    expect(tones.every((o) => o.disconnect.mock.calls.length === 1)).toBe(true)
  })
  it('stops both scheduled tones after a device interruption or a user abort', async () => {
    for (const deviceSuspends of [true, false]) {
      const { context, tones } = audioDevice(),
        c = new AbortController()
      const promise = playScheduledPair(stimulus, c.signal)
      await Promise.resolve()
      if (deviceSuspends) {
        context.state = 'suspended'
        context.dispatchEvent(new Event('statechange'))
      } else c.abort()
      expect(await promise).toBe('interrupted')
      expect(tones.every((o) => o.stop.mock.calls.length === 2 && o.onended === null)).toBe(true)
    }
  })
  it('treats an unavailable context or stalled rendering as missing', async () => {
    vi.mocked(prepareAudioContext).mockResolvedValueOnce(null)
    expect(await playScheduledPair(stimulus, new AbortController().signal)).toBe('unavailable')
    vi.useFakeTimers()
    audioDevice()
    const promise = playScheduledPair(stimulus, new AbortController().signal)
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(10000)
    expect(await promise).toBe('unavailable')
  })
})
