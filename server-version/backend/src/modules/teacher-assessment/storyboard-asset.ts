import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { projectStoryboard } from './storyboard'

const manifestSchema = z.object({ files: z.array(z.object({ path: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })) })
const identity = z.object({ studyId: z.string().min(1), attemptId: z.string().min(1), attemptEpoch: z.number().int().positive(),
  moduleId: z.literal('B-OBS'), compiledRuntimeHash: z.string().regex(/^[a-f0-9]{64}$/), itemId: z.string().min(1) }).strict()
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

export class FrozenFrameReadError extends Error {
  constructor(readonly causeCode:'READ_ERROR'|'DIGEST_MISMATCH') {super('Frozen frame unavailable')}
}

export function compileStoryboardAssets(root: string, boards: ReturnType<typeof projectStoryboard>[], runtimeHash: string) {
  const bytes = readFileSync(join(root, 'manifest.json'))
  if (sha(bytes) !== '7561ed4ccea5b8dfe01276bb07f8735663932a6b5125cd4ee7fd6755274879f0') throw new Error('Teacher asset manifest mismatch')
  const files = new Map(manifestSchema.parse(JSON.parse(bytes.toString('utf8'))).files.map(f => [f.path, f.sha256]))
  const frames = new Map(boards.flatMap(b => b.stimulus.frames.map(f => {
    const digest = files.get(f.asset)
    if (!digest || f.asset !== 'assets/' + f.frameId + '.svg') throw new Error('Unknown frozen frame')
    return [f.frameId, { itemId: b.itemId, path: f.asset, digest }] as const
  })))
  // PR2 resolves this current slot for the authenticated viewer after enrollment/access checks.
  function readFrame(actorId: string, activeSlot: z.infer<typeof identity> & { subjectUserId: string }, requested: z.infer<typeof identity>, frameId: string) {
    const { subjectUserId, ...stored } = activeSlot
    const request = identity.parse(requested), slot = identity.parse(stored)
    const frame = frames.get(frameId)
    if (!subjectUserId || actorId !== subjectUserId || slot.compiledRuntimeHash !== runtimeHash || !frame ||
        frame.itemId !== slot.itemId || (Object.keys(slot) as (keyof typeof slot)[]).some(k => slot[k] !== request[k])) throw new Error('Frame unavailable')
    let data:Buffer
    try {data=readFileSync(join(root,frame.path))} catch {throw new FrozenFrameReadError('READ_ERROR')}
    if (sha(data)!==frame.digest) throw new FrozenFrameReadError('DIGEST_MISMATCH')
    return { contentType: 'image/svg+xml' as const, sha256: frame.digest, data }
  }
  return { readFrame }
}
