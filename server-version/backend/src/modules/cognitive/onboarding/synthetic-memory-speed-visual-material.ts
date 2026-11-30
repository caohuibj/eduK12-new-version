import { createHash } from 'node:crypto'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { type CompileMemorySpeedFormInput } from '../../cognitive-ability/memory-speed/materials'
import { createMemorySpeedProtocol, type MemorySpeedTaskId } from '../../cognitive-ability/memory-speed/protocol'

type VisualTask = Exclude<MemorySpeedTaskId, 'T12' | 'T13' | 'T14' | 'T15' | 'T16'>
type SyntheticTextAsset = { id: string; kind: 'text'; contents: string; sha256: string }

const modes = {
  T17: 'symbol', T18: 'spatial-grid', T19: 'digit-to-symbol', T20: 'keyboard-search',
  T21: 'touch-cancellation', T22: 'quantity-paper', T23: 'hanzi-naming', T24: 'word-choice',
} as const satisfies Record<VisualTask, string>

/** Synthetic material for onboarding only. No user stimuli, approvals, or signs of an authorized release. */
export function syntheticVisualMemorySpeedMaterial(task: VisualTask): {
  formInput: CompileMemorySpeedFormInput
  assets: SyntheticTextAsset[]
} {
  const protocol = {
    taskId: task, mode: modes[task], ageBand: 'A2', protocolVersion: '1.0.0', scoringVersion: '1.0.0',
    deviceProfile: 'synthetic-onboarding-device',
  } as const
  const baseForm = { protocol, bankVersion: 'synthetic-onboarding-memory-bank', formVersion: 'synthetic-onboarding-' + task }
  const { design } = createMemorySpeedProtocol(protocol)
  const assets = new Map<string, SyntheticTextAsset>()
  const cue = (id: string) => {
    if (!assets.has(id)) {
      const contents = 'Synthetic cue ' + id
      assets.set(id, { id, kind: 'text', contents, sha256: createHash('sha256').update(contents, 'utf8').digest('hex') })
    }
    return id
  }
  const instances = (stage: 'f' | 'p', count: number) => Array.from({ length: count }, (_, index) => {
    const itemId = ['synthetic', task, stage, index].join('-')
    return { itemId, familyId: itemId, stimulusHash: canonicalHash(itemId) }
  })
  const formal = (count: number) => instances('f', count)
  const practice = (count: number) => instances('p', count)
  type Instance = ReturnType<typeof instances>[number]

  let input: Pick<CompileMemorySpeedFormInput, 'items' | 'practice' | 'codingMapping'>
  switch (task) {
    case 'T17': {
      const sequenceItem = (item: Instance, size: number) => {
        const sequence = Array.from({ length: size }, (_, index) => cue(item.itemId + '-target-' + index))
        const foils = sequence.map((_target, index) => cue(item.itemId + '-foil-' + index))
        return { ...item, kind: 'visual-sequence', sequence, responsePool: [...foils, ...sequence] }
      }
      const lengths = design.fixedLengths.flatMap(length => Array<number>(design.trialsPerLength!).fill(length))
      input = { practice: practice(2).map(item => sequenceItem(item, lengths[0])),
        items: formal(lengths.length).map((item, index) => sequenceItem(item, lengths[index])) }
      break
    }
    case 'T18': {
      const gridItem = (item: Instance, rule: 'intersection' | 'union') => ({
        ...item, kind: 'spatial-grid', rule, gridSize: 3, first: [0, 4, 8], second: [4, 5, 8],
      })
      input = { practice: practice(2).map(item => gridItem(item, 'intersection')),
        items: formal(16).map((item, index) => gridItem(item, index < 8 ? 'intersection' : 'union')) }
      break
    }
    case 'T19': {
      const codingMapping = Array.from({ length: 6 }, (_, digit) => ({ digit, symbol: cue('symbol-' + digit) }))
      input = { codingMapping, practice: practice(2).map((item, index) => ({ ...item, kind: 'coding', cue: String(index + 3) })),
        items: formal(120).map((item, index) => ({ ...item, kind: 'coding', cue: String(index % 6) })) }
      break
    }
    case 'T20': {
      const row = (item: Instance, index: number) => {
        const target = cue(item.itemId + '-target')
        const symbols = [cue('search-a'), cue('search-b'), index % 2 === 0 ? target : cue('search-c'), cue('search-d')]
        return { ...item, kind: 'search', targets: [target], row: symbols }
      }
      input = { practice: practice(6).map(row), items: formal(100).map(row) }
      break
    }
    case 'T21': {
      const sheet = (item: Instance, index: number, count: number) => {
        const target = cue(item.itemId + '-target')
        const foil = cue(item.itemId + '-foil')
        return { ...item, kind: 'cancellation', layout: index === 0 ? 'regular' : 'random', columns: 5,
          targets: [target], cells: Array.from({ length: count }, (_, position) =>
            (index === 0 ? position : (position + 17) % count) < count * 0.4 ? target : foil) }
      }
      input = { practice: practice(2).map((item, index) => sheet(item, index, 10)),
        items: formal(2).map((item, index) => sheet(item, index, 50)) }
      break
    }
    case 'T22':
    case 'T23': {
      const sheet = (item: Instance, index: number, count: number, prefix: string) => ({
        ...item, kind: 'naming', cells: Array.from({ length: count }, (_, position) => {
          const number = (position + index) % 5 + 1
          return task === 'T22'
            ? { cueId: cue(item.itemId + '-dots-' + position), quantity: number }
            : { cueId: cue(prefix + '-glyph-' + number) }
        }),
      })
      const count = task === 'T22' ? 30 : 50
      input = { practice: practice(2).map((item, index) => sheet(item, index, 20, 'practice')),
        items: formal(2).map((item, index) => sheet(item, index, count, 'formal')) }
      break
    }
    case 'T24': {
      const pair = (item: Instance) => {
        const meaningId = item.itemId + '-meaning'
        const meaningAssetId = cue(item.itemId + '-asset')
        const choices = [0, 1, 2].map(index => ({
          meaningId: item.itemId + '-wrong-' + index, assetId: cue(item.itemId + '-wrong-asset-' + index),
        })).concat({ meaningId, assetId: meaningAssetId })
        return { ...item, kind: 'association', cue: cue(item.itemId + '-cue'), meaningId, meaningAssetId,
          recognitionChoices: choices, recallChoices: choices }
      }
      input = { practice: practice(2).map(pair), items: formal(8).map(pair) }
      break
    }
  }
  return { formInput: { ...baseForm, ...input }, assets: [...assets.values()] }
}
