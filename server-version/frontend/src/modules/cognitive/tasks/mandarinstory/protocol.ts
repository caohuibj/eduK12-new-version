import { seededRandom } from '../shared/prng'
export const material = 'mandarin-oral-story-a-b-v1'
export function formFor(seed: string): 'A' | 'B' {
  if (!seed) throw new Error('缺少分配故事所需的种子')
  return seededRandom(seed, material)() < 0.5 ? 'A' : 'B'
}

export function audioUrl(id: string) {
  return new URL(`./audio/${id}.mp3`, import.meta.url).href
}
