import { prepareAudioContext, type CognitiveAudio } from '../../audio'

export type MemorySpeedAudioPlayer = {
  play: (assetId: string, onEnded: () => void) => () => void
}

/** Call from the hearing-check interaction so the browser may unlock audio. */
export async function prepareMemorySpeedAudioPlayer(
  assets: readonly { assetId: string; url: string }[],
  signal: AbortSignal,
): Promise<MemorySpeedAudioPlayer> {
  const audio = await prepareAudioContext()
  if (!audio || audio.context.state !== 'running') throw new Error('无法启动音频设备')
  if (assets.length === 0 || assets.length > 36 || new Set(assets.map(asset => asset.assetId)).size !== assets.length) {
    throw new Error('音频资料不完整')
  }
  const samples = new Map<string, AudioBuffer>()
  await Promise.all(assets.map(async ({ assetId, url }) => {
    const response = await fetch(url, { signal, credentials: 'same-origin' })
    if (!response.ok) throw new Error('音频资料下载失败')
    const clip = await audio.context.decodeAudioData(await response.arrayBuffer())
    if (clip.duration < .49 || clip.duration > .71) throw new Error('音频资料长度不符合施测协议')
    samples.set(assetId, clip)
  }))
  return { play: (assetId, onEnded) => playApprovedClip(audio, samples.get(assetId), onEnded) }
}

function playApprovedClip(audio: CognitiveAudio, clip: AudioBuffer | undefined, onEnded: () => void) {
  if (!clip || audio.context.state !== 'running') throw new Error('施测音频不可用')
  const source = audio.context.createBufferSource()
  source.buffer = clip
  source.connect(audio.context.destination)
  source.onended = () => {
    source.disconnect()
    onEnded()
  }
  source.start()
  return () => {
    source.onended = null
    source.stop()
    source.disconnect()
  }
}
