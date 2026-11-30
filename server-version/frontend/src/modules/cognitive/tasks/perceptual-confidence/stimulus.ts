import { random, type Item, type Side } from './protocol'

// Integer millionths of gray: 127.5 × (1 + cos(2πx / 16)). Frozen upstream signal.
const wave = [255000000,245294640,217656115,176292138,127500000,78707862,37343885,9705360,
  0,9705360,37343885,78707862,127500000,176292138,217656115,245294640]
export const patchSize = 128
export function drawPatch(item: Item, side: Side): Uint8ClampedArray {
  const rng = random('pc-gray-uniform-fixed-sinusoid-micro-v1:' + item.stimulusId + ':' + side)
  const weight = side === item.target ? item.strength : 0
  const pixels = new Uint8ClampedArray(patchSize * patchSize * 4)
  for (let i = 0; i < patchSize * patchSize; i++) {
    const noise = Math.floor(rng() * 256)
    const value = Math.floor((noise * (100 - weight) * 1000000 + weight * wave[i % 16] + 50000000) / 100000000)
    pixels.fill(value, i * 4, i * 4 + 3)
    pixels[i * 4 + 3] = 255
  }
  return pixels
}
