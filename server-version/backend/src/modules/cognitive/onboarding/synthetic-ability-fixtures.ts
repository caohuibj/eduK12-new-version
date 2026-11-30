import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { resolveControlledReasoningTask, type ControlledReasoningTask } from '../../cognitive-ability/reasoning/material'
import { executableFixtureSchema } from './fixtures'

type Identity = { testType: string; engineVersion: string; scoringVersion: string }
const provenance = 'Synthetic engineering fixture. Material is isolated for onboarding validation and grants no participant or publication access.'
const randomSeed = 'synthetic-cognitive-ability-onboarding-v1'
const bindingHash = 'd'.repeat(64)
const report = { reportVersion: '1.0.0', referenceMode: 'none' }
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

const rubric = { rubricVersion: 'fixture-rubric', anchors: ['无关', '具体相关', '概括完整'] }
const placements = [
  { tileId: 'fixture-triangle', turns: 0 }, { tileId: 'fixture-triangle', turns: 1 },
  { tileId: 'fixture-triangle', turns: 2 }, { tileId: 'fixture-triangle', turns: 3 },
]
const visualPart = (id: string, cells: number[][]) => ({ id, cells })
const symbol = (id: string, concept: string) => ({ id, assetId: 'fixture-' + id, conceptIds: [concept] })

const reasoningExamples: Record<ControlledReasoningTask, {
  item: Record<string, unknown>; answer: unknown; imageIds?: string[]; audio?: true; pending?: true
}> = {
  T01: { item: { category: 'function', rubric }, answer: '两种工具都可用来夹住物品。', pending: true },
  T02: { item: { category: 'verb', rubric }, answer: '事先保留需要的名额。', pending: true },
  T03: { item: {
    category: 'life', rubricVersion: 'fixture-fact-key', acceptedAnswers: ['三角形'], incorrectAnswers: ['圆形'],
  }, answer: '三角形' },
  T04: { item: { category: 'cause', rubric }, answer: '方便下一位使用者找到用具。', pending: true },
  T05: {
    item: {
      size: 2, targetAssetId: 'fixture-target', tiles: [{ id: 'fixture-triangle', assetId: 'fixture-piece', distinctTurns: 4 }],
      target: placements,
    },
    answer: placements, imageIds: ['fixture-target', 'fixture-piece'],
  },
  T06: {
    item: {
      target: [[0, 0], [1, 0], [0, 1], [1, 1]],
      parts: [
        visualPart('left', [[0, 0], [1, 0]]), visualPart('right', [[0, 0], [0, 1]]),
        visualPart('third', [[0, 0], [0, 1], [0, 2]]), visualPart('fourth', [[0, 0], [1, 0], [2, 0]]),
      ],
      selectCount: 2, correctIds: ['left', 'right'],
    },
    answer: ['right', 'left'],
  },
  T08: {
    item: {
      relations: [{ left: { circle: 2 }, right: { square: 1 } }], target: { square: 1, circle: 1 },
      options: [2, 3, 4].map(count => ({ id: 'choice-' + count, expression: { circle: count } })), correctId: 'choice-3',
    },
    answer: 'choice-3',
  },
  T09: {
    item: {
      category: 'function', rows: [
        [symbol('a', 'shared'), symbol('b', 'alone-b'), symbol('c', 'alone-c')],
        [symbol('d', 'shared'), symbol('e', 'alone-e'), symbol('f', 'alone-f')],
      ],
      correctIds: ['a', 'd'],
    },
    answer: ['a', 'd'], imageIds: ['a', 'b', 'c', 'd', 'e', 'f'].map(id => 'fixture-' + id),
  },
  T10: {
    item: { audioAssetId: 'fixture-audio', softTimeSeconds: 45, category: 'facts', value: '1/2' },
    answer: '0.5', audio: true,
  },
  T11: {
    item: {
      category: 'set',
      premises: [{ kind: 'SUBSET', left: 'A', right: 'B' }, { kind: 'SUBSET', left: 'B', right: 'C' }],
      question: { kind: 'CLASSIFY', proposition: { kind: 'SUBSET', left: 'A', right: 'C' }, correct: 'TRUE' },
    },
    answer: 'TRUE',
  },
}

function makeAsset(id: string, mimeType: string, data: Buffer) {
  return { id, mimeType, bytes: data.toString('base64'), sha256: hash(data) }
}

function blankWave() {
  const data = Buffer.alloc(46)
  data.write('RIFF', 0)
  data.writeUInt32LE(38, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(8000, 24)
  data.writeUInt32LE(16000, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(2, 40)
  return data
}

function reasoningPayload(task: ControlledReasoningTask) {
  const example = reasoningExamples[task]
  const prefix = 'fixture-' + task.toLowerCase()
  const ids = (stage: string) => [prefix + '-' + stage + '-1', prefix + '-' + stage + '-2']
  const formalItemIds = ids('formal')
  const practiceItemIds = ids('practice')
  const makeEntries = (use: 'FORMAL' | 'PRACTICE', items: string[]) => items.map(itemId => ({
    templateId: itemId, use, approvedAges: ['A1'],
    item: { ...example.item, itemId, taskId: task, prompt: '合成测试题 ' + itemId },
  }))
  const assets = (example.imageIds ?? []).map((id, index) => makeAsset(
    id, 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="' + (1 + index % 4) + '"/></svg>'),
  ))
  if (example.audio) assets.push(makeAsset('fixture-audio', 'audio/wav', blankWave()))
  const archive = {
    schemaVersion: 1, formalItemIds, practiceItemIds, assets,
    entries: [...makeEntries('FORMAL', formalItemIds), ...makeEntries('PRACTICE', practiceItemIds)],
  }
  const bytes = Buffer.from(JSON.stringify(archive))
  const config = {
    materialSha256: hash(bytes), formSha256: canonicalHash([task, formalItemIds, practiceItemIds]),
    plannedCount: 2, report,
  }
  const observations = formalItemIds.map((itemId, index) => ({
    presentedAt: 1000 * index, answeredAt: 1000 * (index + 1),
    observation: { itemId, status: 'ANSWER', answer: example.answer, durationMs: 800, repeated: false },
  }))
  const payload = (complete: boolean) => ({
    kind: 'COGNITIVE_ABILITY_REASONING_V1', bindingHash,
    state: {
      formHash: config.formSha256, phase: 'finished', startsAt: 0, lastAt: 2500, presentedAt: null,
      position: complete ? 2 : 1, practiceRound: 0, passed: 2,
      observations: complete ? observations : [{
        presentedAt: 0, answeredAt: 1000, observation: {
          itemId: formalItemIds[0], status: 'MISSING', reason: 'TECHNICAL_INTERRUPTION', repeated: false,
        },
      }],
      endReason: complete ? 'COMPLETED' : 'WITHDRAWN',
    },
  })
  const expected = (complete: boolean) => ({
    score: 0, showProductIndex: false,
    metrics: {
      numerator: complete && !example.pending ? 2 : null, denominator: complete && !example.pending ? 2 : null,
      validItems: complete && !example.pending ? 2 : 0, pendingItems: complete && example.pending ? 2 : 0,
      missingItems: complete ? 0 : 2, medianMs: complete && !example.pending ? 800 : null,
    },
    qualityFlags: { missing: !complete, pending: complete && Boolean(example.pending) },
  })
  return { bytes, config, payload, expected, environmentKey: 'COGNITIVE_ABILITY_PRIVATE_REASONING_DIR' }
}

export function createSyntheticCognitiveAbilityFixture(identity: Identity) {
  const { testType, engineVersion, scoringVersion } = identity
  const reasoning = resolveControlledReasoningTask(testType, engineVersion, scoringVersion)
  if (!reasoning) return undefined
  const { bytes, config, payload, expected, environmentKey } = reasoningPayload(reasoning)
  const fixture = {
    schemaVersion: 1, identity, provenance,
    cases: [
      { name: 'golden', input: { config, randomSeed, trials: [{ trialIndex: 0, payload: payload(true) }] }, expected: expected(true) },
      { name: 'empty', input: { config, randomSeed, trials: [] }, expectedError: 'PROTOCOL_DEVIATION' },
      { name: 'insufficient', input: { config, randomSeed, trials: [{ trialIndex: 0, payload: payload(false) }] }, expected: expected(false) },
    ],
  }
  return { fixture, config, bytes, environmentKey }
}

export type SyntheticCognitiveAbilityFixture = NonNullable<ReturnType<typeof createSyntheticCognitiveAbilityFixture>>

/** The CLI and repository tests opt in explicitly. No runtime or release verifier imports this resolver. */
export function withSyntheticCognitiveAbilityFixture<T>(
  synthetic: SyntheticCognitiveAbilityFixture | undefined, raw: unknown, validate: () => T,
): T {
  if (!synthetic) return validate()
  const parsed = executableFixtureSchema.parse(raw)
  if (parsed.provenance !== provenance || canonicalHash(parsed.identity) !== canonicalHash(synthetic.fixture.identity)
    || parsed.cases.some(entry => canonicalHash(entry.input.config) !== canonicalHash(synthetic.config))) {
    throw new Error('Synthetic onboarding archive does not match the committed exact fixture')
  }
  const root = mkdtempSync(join(tmpdir(), 'cognitive-onboarding-synthetic-'))
  const previous = process.env[synthetic.environmentKey]
  try {
    writeFileSync(join(root, synthetic.config.materialSha256 + '.json'), synthetic.bytes, { flag: 'wx', mode: 0o600 })
    process.env[synthetic.environmentKey] = root
    return validate()
  } finally {
    if (previous === undefined) delete process.env[synthetic.environmentKey]
    else process.env[synthetic.environmentKey] = previous
    rmSync(root, { recursive: true, force: true })
  }
}
