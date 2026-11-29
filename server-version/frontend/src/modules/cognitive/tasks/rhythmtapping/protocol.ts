import { shuffled } from '../shared/block-activities/protocol'
export const material = 'rhythm-sync-continuation-v1'
export const periodFor = (seed: string, block: number) => shuffled([450, 500, 550], seed, material)[block]
export const paced = 8,
  silent = 8
