import { shuffled } from '../shared/block-activities/protocol'
export const material = 'reaching-rotation-washout-v1'
export const signFor = (seed: string) => shuffled([-1, 1], seed, material)[0]
export function movements(seed: string, block: number, practice = false) {
  const sets = practice ? 1 : 5
  return Array.from({ length: sets }, (_, set) =>
    shuffled([0, 90, 180, 270], seed, material + '/' + block + '/' + set).map((angle) => ({
      angle,
      phase: (set === 0 ? 'baseline' : set === 4 ? 'washout' : 'rotation') as
        | 'baseline'
        | 'rotation'
        | 'washout',
      rotation: set > 0 && set < 4 ? signFor(seed) * 30 : 0,
    })),
  ).flat()
}
export const degrees = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI
export const wrap = (angle: number) => ((angle + 540) % 360) - 180
