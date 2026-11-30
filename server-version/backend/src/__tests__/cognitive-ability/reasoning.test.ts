import { describe, expect, it } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { freezeCognitiveAbilityBinding, cognitiveAbilityFormDigest } from '../../modules/cognitive-ability/contract/freeze'
import { bindReasoningForm, compileReasoningBank, reasoningBlueprint } from '../../modules/cognitive-ability/reasoning/form'
import { projectReasoningItem, validateReasoningItem } from '../../modules/cognitive-ability/reasoning/items'
import { classifySetConclusion, findVisualAssemblies, uniqueBalanceOption } from '../../modules/cognitive-ability/reasoning/material-math'
import { reasoningReviewArtifact, scoreReasoningItems } from '../../modules/cognitive-ability/reasoning/scoring'
import { controlledReasoningForm, type ControlledReasoningMaterial } from '../../modules/cognitive-ability/reasoning/material'
import { advanceControlledReasoningState, scoreControlledReasoningTranscript, type ReasoningStepCommand } from '../../modules/cognitive-ability/reasoning/checkpoint'

const rubric = { rubricVersion: '1.0.0', anchors: ['无共同点', '具体共同点', '抽象共同点'] }
const abstraction = { itemId: 'fixture-concept', taskId: 'T01', prompt: '这两个事物有哪些共同之处？', category: 'function', rubric } as const
const vocabulary = { itemId: 'fixture-vocab', taskId: 'T02', prompt: '什么是预订？', category: 'verb', rubric } as const
const facts = {
  itemId: 'fixture-fact', taskId: 'T03', prompt: '测量室内温度通常用什么仪器？', category: 'tools-culture',
  acceptedAnswers: ['温度计'], incorrectAnswers: ['秒表'], rubricVersion: '1.0.0',
} as const
const practical = {
  itemId: 'fixture-practical', taskId: 'T04', prompt: '闭馆前清点借出的设备有什么作用？', category: 'goal', rubric,
} as const
const tile = (tileId: string, turns: number) => ({ tileId, turns })
const construction = {
  itemId: 'fixture-construct', taskId: 'T05', prompt: '拼出示图', size: 2, targetAssetId: 'example-target',
  tiles: [{ id: 'triangle', assetId: 'triangle', distinctTurns: 4 }, { id: 'stripe', assetId: 'stripe', distinctTurns: 2 }],
  target: [tile('triangle', 0), tile('stripe', 1), tile('triangle', 2), tile('triangle', 3)],
} as const
const assembly = {
  itemId: 'fixture-assembly', taskId: 'T06', prompt: '选择恰好两片', target: [[0, 0], [1, 0], [0, 1], [1, 1]],
  parts: [
    { id: 'a', cells: [[0, 0], [1, 0]] }, { id: 'c', cells: [[0, 0], [0, 1]] },
    { id: 'b', cells: [[0, 0], [0, 1], [0, 2]] }, { id: 'd', cells: [[0, 0], [1, 0], [2, 0]] },
  ],
  selectCount: 2, correctIds: ['a', 'c'],
} as const
const matrix = {
  itemId: 'fixture-matrix', taskId: 'T07', prompt: '找出缺失的图形', matrixItemId: 'example-matrix',
  matrixAssetId: 'example-grid', ruleFamily: 'sequence',
  options: ['A', 'B', 'C'].map(id => ({ id, assetId: 'example-' + id })), correctId: 'C',
} as const
const balance = {
  itemId: 'fixture-balance', taskId: 'T08', prompt: '选择等重的一组',
  relations: [{ left: { circle: 2 }, right: { square: 1 } }],
  target: { square: 1, circle: 1 },
  options: [1, 2, 3, 4].map(count => ({ id: 'count-' + count, expression: { circle: count } })), correctId: 'count-3',
} as const
const figural = {
  itemId: 'fixture-figural', taskId: 'T09', prompt: '每行选一个',
  category: 'function',
  rows: [
    [{ id: 'lamp', assetId: 'lamp', conceptIds: ['light'] }, { id: 'apple', assetId: 'apple', conceptIds: ['eat'] }, { id: 'key', assetId: 'key', conceptIds: ['unlock'] }],
    [{ id: 'torch', assetId: 'torch', conceptIds: ['light'] }, { id: 'shoe', assetId: 'shoe', conceptIds: ['wear'] }, { id: 'cup', assetId: 'cup', conceptIds: ['drink'] }],
  ],
  correctIds: ['lamp', 'torch'],
} as const
const arithmetic = {
  itemId: 'fixture-arithmetic', taskId: 'T10', prompt: '隐藏的听觉题干', softTimeSeconds: 45, audioAssetId: 'example-audio',
  category: 'application', value: '1/2', unit: { accepted: ['张'], required: false },
} as const
const deduction = {
  itemId: 'fixture-deduction', taskId: 'T11', prompt: '判断命题', category: 'set',
  premises: [{ kind: 'SUBSET', left: 'A', right: 'B' }, { kind: 'INTERSECTS', left: 'B', right: 'C' }],
  question: { kind: 'CLASSIFY', proposition: { kind: 'INTERSECTS', left: 'A', right: 'C' }, correct: 'UNDETERMINED' },
} as const

function answered<T extends { itemId: string }>(item: T, answer: unknown) {
  return { itemId: item.itemId, status: 'ANSWER', answer }
}

describe('ECAB reasoning task goldens', () => {
  it.each([abstraction, vocabulary, practical])('awaits two independent ratings for $taskId and resolves disagreement', item => {
    const answer = '这两个事物都帮助组织信息。'
    const observation = answered(item, answer)
    const { rubricVersion, artifactHash } = reasoningReviewArtifact(validateReasoningItem(item), answer)
    const first = { raterId: 'rater-1', points: 2 }
    const second = { raterId: 'rater-2', points: 1 }
    const rating = { itemId: item.itemId, kind: 'BLIND', rubricVersion, artifactHash, first, second }
    const input = { taskId: item.taskId, items: [item], observations: [observation] }
    expect(scoreReasoningItems(input).quality.status).toBe('PENDING_REVIEW')
    expect(scoreReasoningItems({ ...input, reviews: [rating] }).raw.ratio).toBeNull()
    expect(scoreReasoningItems({
      ...input, reviews: [{ ...rating, third: { raterId: 'rater-3', points: 2 } }],
    })).toMatchObject({ raw: { numerator: 2, denominator: 2, ratio: 1 }, scaled: null, quality: { status: 'VALID' } })
    expect(() => scoreReasoningItems({
      ...input, reviews: [{ ...rating, third: { raterId: first.raterId, points: 2 } }],
    })).toThrow(/distinct/)
    expect(() => scoreReasoningItems({ ...input, reviews: [{ ...rating, artifactHash: '1'.repeat(64) }] })).toThrow(/frozen/)
  })

  it('separates a valid zero, a pending answer, and a missing response', () => {
    const items = [abstraction, { ...abstraction, itemId: 'pending' }, { ...abstraction, itemId: 'missing' }]
    const scored = scoreReasoningItems({ taskId: 'T01', items, observations: [
      { itemId: abstraction.itemId, status: 'UNKNOWN' },
      { itemId: 'missing', status: 'MISSING', reason: 'REFUSED' },
      answered(items[1], '自行表达，等待人工评价'),
    ] })
    expect(scored).toMatchObject({
      raw: { numerator: 0, denominator: 2 }, quality: { missingReasons: { REFUSED: 1 }, validItems: 1, pendingItems: 1, missingItems: 1 },
    })
  })

  it('reviews unknown T03 synonyms instead of decrementing the score', () => {
    const input = { taskId: facts.taskId, items: [facts], observations: [answered(facts, '气温计')] }
    const { rubricVersion, artifactHash } = reasoningReviewArtifact(validateReasoningItem(facts), '气温计')
    expect(scoreReasoningItems(input).quality.status).toBe('PENDING_REVIEW')
    expect(scoreReasoningItems({
      ...input, reviews: [{ itemId: facts.itemId, rubricVersion, artifactHash, kind: 'FACT', raterId: 'reviewer', points: 1 }],
    }).raw.ratio).toBe(1)
    expect(scoreReasoningItems({ ...input, observations: [answered(facts, '秒表')] }).raw.ratio).toBe(0)
  })

  it('counts T05 partial positions separately and normalizes equivalent rotations', () => {
    const input = { taskId: construction.taskId, items: [construction] }
    const partlyRight = [tile('triangle', 0), tile('stripe', 3), null, tile('triangle', 3)]
    const submit = (answer: unknown) => scoreReasoningItems({ ...input, observations: [answered(construction, answer)] })
    expect(submit(partlyRight).raw).toMatchObject({ ratio: 0, constructionCells: { ratio: 0.75 } })
    expect(submit(construction.target).raw.ratio).toBe(1)
    expect(() => submit(partlyRight.slice(0, 3))).toThrow()
  })

  it('uses exact T06 cover, permits order-independent selection, and rejects repeated choices', () => {
    const input = { taskId: assembly.taskId, items: [assembly] }
    expect(scoreReasoningItems({ ...input, observations: [answered(assembly, ['c', 'a'])] }).raw.ratio).toBe(1)
    expect(scoreReasoningItems({ ...input, observations: [answered(assembly, ['a', 'b'])] }).raw.ratio).toBe(0)
    expect(() => scoreReasoningItems({ ...input, observations: [answered(assembly, ['a', 'a'])] })).toThrow()
    expect(() => validateReasoningItem({ ...assembly, parts: [...assembly.parts, { id: 'e', cells: [[0, 0], [1, 0]] }] })).toThrow()
  })

  it('covers T06 diagonal quarter-cells without allowing reflection', () => {
    expect(findVisualAssemblies([[0, 0, 'N'], [0, 0, 'E'], [1, 0, 'S'], [1, 0, 'W']], [
      { id: 'part-a', cells: [[0, 0, 'N'], [0, 0, 'E']] },
      { id: 'part-b', cells: [[0, 0, 'N'], [0, 0, 'E']] },
      { id: 'distractor', cells: [[0, 0, 'N'], [0, 0, 'S']] },
    ], 2)).toEqual([['part-a', 'part-b']])
  })

  it('counts T07 only on the frozen matrix option and rejects duplicate observations', () => {
    const input = { taskId: matrix.taskId, items: [matrix] }
    const observation = answered(matrix, 'C')
    expect(scoreReasoningItems({ ...input, observations: [observation] }).raw.ratio).toBe(1)
    expect(() => scoreReasoningItems({ ...input, observations: [observation, observation] })).toThrow(/Duplicate/)
    expect(() => scoreReasoningItems({ ...input, observations: [answered(matrix, 'outside')] })).toThrow(/Unknown/)
  })

  it('derives an exact T08 balance and rejects a possible ambiguous key', () => {
    expect(scoreReasoningItems({ taskId: balance.taskId, items: [balance], observations: [answered(balance, 'count-3')] }).raw.ratio).toBe(1)
    const relations = [{ left: { A: 2 }, right: { B: 1 } }]
    const options = [{ id: 'fixed', expression: { A: 2 } }, { id: 'indeterminate', expression: { C: 1 } }]
    expect(uniqueBalanceOption(relations, { B: 1 }, options)).toBeNull()
    expect(uniqueBalanceOption([{ left: { A: 1 }, right: { A: 2 } }], { A: 1 }, options)).toBeNull()
  })

  it('requires T09 picks from every row and only the unique semantic key', () => {
    const input = { taskId: figural.taskId, items: [figural] }
    expect(scoreReasoningItems({ ...input, observations: [answered(figural, ['lamp', 'torch'])] }).raw.ratio).toBe(1)
    expect(() => scoreReasoningItems({ ...input, observations: [answered(figural, ['lamp', 'apple'])] })).toThrow(/each row/)
    expect(() => validateReasoningItem({
      ...figural, rows: [figural.rows[0], [figural.rows[1][0], { id: 'shoe', assetId: 'shoe', conceptIds: ['light'] }, figural.rows[1][2]]],
    })).toThrow()
  })

  it('compares T10 rationals exactly and retains non-punitive time records', () => {
    const score = (answer: string) => scoreReasoningItems({
      taskId: arithmetic.taskId, items: [arithmetic], observations: [{ ...answered(arithmetic, answer), durationMs: 60_000, repeated: true }],
    })
    expect(score('0.5 张').raw).toMatchObject({ ratio: 1, medianMs: 60_000, repeats: 1 })
    expect(score('½张').raw.ratio).toBe(1)
    expect(score('.5').raw.ratio).toBe(1)
    expect(score('0.5个').raw.ratio).toBe(0)
    expect(score('1/0').raw.ratio).toBe(0)
    expect(score('0.500000000001').raw.ratio).toBe(0)
  })

  it('classifies T11 necessity, impossibility and uncertainty with finite models', () => {
    const input = { taskId: deduction.taskId, items: [deduction] }
    expect(scoreReasoningItems({ ...input, observations: [answered(deduction, 'UNDETERMINED')] }).raw.ratio).toBe(1)
    expect(classifySetConclusion([
      { kind: 'SUBSET', left: 'A', right: 'B' }, { kind: 'SUBSET', left: 'B', right: 'C' },
    ], { kind: 'SUBSET', left: 'A', right: 'C' })).toBe('TRUE')
    expect(classifySetConclusion([{ kind: 'DISJOINT', left: 'A', right: 'C' }],
      { kind: 'INTERSECTS', left: 'A', right: 'C' })).toBe('FALSE')
    expect(classifySetConclusion([
      { kind: 'SUBSET', left: 'A', right: 'C' }, { kind: 'NOT_SUBSET', left: 'A', right: 'C' },
    ], { kind: 'INTERSECTS', left: 'A', right: 'C' })).toBeNull()
  })

  it('projects only the current item contract without answer keys, rubric anchors, or audio question text', () => {
    const views = [abstraction, facts, construction, assembly, matrix, balance, figural, arithmetic, deduction]
      .map(item => projectReasoningItem(validateReasoningItem(item)))
    expect(views[0]).not.toHaveProperty('rubric')
    expect(views[1]).not.toHaveProperty('acceptedAnswers')
    expect(views[2]).not.toHaveProperty('target')
    expect(views[3]).not.toHaveProperty('correctIds')
    expect(views[4]).not.toHaveProperty('correctId')
    expect(views[5]).not.toHaveProperty('correctId')
    expect(views[6]).not.toHaveProperty('rows.0.0.conceptIds')
    expect(views[7]).not.toHaveProperty('prompt')
    expect(views[7]).not.toHaveProperty('value')
    expect(views[8]).not.toHaveProperty('question.correct')
  })

  it('checks frozen form order, age, material digest and practice isolation', () => {
    const entry = (itemId: string, use: 'PRACTICE' | 'FORMAL') => ({
      item: { ...construction, itemId }, approvedAges: ['A0'], use, templateId: 'template-' + itemId,
    })
    const formal = Array.from({ length: 6 }, (_, i) => entry('fixture-form-' + i, 'FORMAL'))
    const practice = [entry('fixture-practice-a', 'PRACTICE'), entry('fixture-practice-b', 'PRACTICE')]
    const bank = compileReasoningBank([...formal, ...practice])
    const ref = { key: 'example', version: '1.0.0', sha256: canonicalHash('example') }
    const fields = {
      bankVersion: { ...ref, sha256: bank.bankHash }, itemIds: formal.map(row => row.item.itemId),
      practiceItemIds: practice.map(row => row.item.itemId), permutation: [5, 4, 3, 2, 1, 0], optionsPermutation: [],
    }
    const binding = freezeCognitiveAbilityBinding({
      ...fields, formVersion: { ...ref, sha256: cognitiveAbilityFormDigest(fields) },
      productId: 'ECAB', batteryVersion: '1.0.0', taskId: 'T05', ageBand: 'A0', ageMonths: 55,
      entryType: 'SCHOOL',
      assignedConfigIdentity: { configId: 'fixture', testType: 'ecab_patternconstruction', configVersion: '1.0.0',
        engineVersion: '1.0.0', scoringVersion: '1.0.0', reportVersion: '1.0.0', profile: 'experience' },
      protocolVersion: ref, rightsVersion: ref, reportVersion: ref, rubricVersion: null, calibrationVersion: null,
      normVersion: null, compositeVersion: null, deviceMode: 'DESKTOP', assessorMode: 'DEMONSTRATION',
      locale: 'zh-CN', consentVersion: '1.0.0', permissionHash: ref.sha256,
    })
    expect(bindReasoningForm(binding, bank).formalViews[0].itemId).toBe('fixture-form-5')
    expect(() => bindReasoningForm(binding, compileReasoningBank(formal))).toThrow(/frozen binding/)
    expect(reasoningBlueprint('T05', 'A7')?.formal).toBe(16)
    expect(reasoningBlueprint('T04', 'A0')).toBeNull()

    const material: ControlledReasoningMaterial = {
      config: { materialSha256: ref.sha256, formSha256: binding.formVersion.sha256, plannedCount: 6,
        report: { reportVersion: '1.0.0', referenceMode: 'none' } },
      bank, formalItemIds: [...fields.itemIds].reverse(), practiceItemIds: fields.practiceItemIds,
      assets: { 'example-target': { src: 'target' }, triangle: { src: 'triangle' }, stripe: { src: 'stripe' }, secret: { src: 'private' } },
    }
    const form = controlledReasoningForm('T05', material, binding)
    const start = advanceControlledReasoningState(form, undefined, { type: 'start' }, 100, false)
    expect(start.view).toMatchObject({ phase: 'practice', item: { itemId: 'fixture-practice-a' } })
    expect(start.view.assets).not.toHaveProperty('secret')
    function observe(state: typeof start.state, id: string, now: number) {
      return advanceControlledReasoningState(form, state, { type: 'commit', command: {
        type: 'observe', observation: { status: 'ANSWER', itemId: id, answer: construction.target },
      } }, now, false)
    }
    expect(() => observe(start.state, 'fixture-form-5', 150)).toThrow()
    const practiceA = observe(start.state, 'fixture-practice-a', 200)
    const practiceB = observe(practiceA.state, 'fixture-practice-b', 300)
    expect(practiceB.view).toMatchObject({ phase: 'formal', item: { itemId: 'fixture-form-5' }, practiceFeedback: 'correct' })
    expect(practiceB.state.observations).toHaveLength(0)
    const firstFormal = observe(practiceB.state, 'fixture-form-5', 400)
    expect(firstFormal.view).toMatchObject({ item: { itemId: 'fixture-form-4' }, practiceFeedback: null })
    const withdrawn = advanceControlledReasoningState(form, firstFormal.state, { type: 'commit', command: { type: 'withdraw' } }, 500, false)
    expect(withdrawn.view).toMatchObject({ phase: 'finished', item: null, endReason: 'WITHDRAWN' })
    const result = scoreControlledReasoningTranscript('T05', material, {
      kind: 'COGNITIVE_ABILITY_REASONING_V1', bindingHash: binding.bindingHash, state: withdrawn.state,
    }, binding.bindingHash)
    expect(result).toMatchObject({ raw: { numerator: 1, denominator: 1 }, quality: { validItems: 1, missingItems: 5 } })
  })

  it('uses the exact T10 playback receipts and server response clock without a hard timeout', () => {
    const entry = (itemId: string, use: 'PRACTICE' | 'FORMAL') => ({
      item: { ...arithmetic, itemId }, approvedAges: ['A1'], use, templateId: 'template-' + itemId,
    })
    const practice = ['audio-practice-a', 'audio-practice-b'].map(id => entry(id, 'PRACTICE'))
    const formal = Array.from({ length: 18 }, (_, i) => entry('audio-formal-' + i, 'FORMAL'))
    const bank = compileReasoningBank([...formal, ...practice])
    const ref = { key: 'example', version: '1.0.0', sha256: canonicalHash('example') }
    const fields = {
      bankVersion: { ...ref, sha256: bank.bankHash }, itemIds: formal.map(row => row.item.itemId),
      practiceItemIds: practice.map(row => row.item.itemId), permutation: formal.map((_, i) => i), optionsPermutation: [],
    }
    const binding = freezeCognitiveAbilityBinding({
      ...fields, formVersion: { ...ref, sha256: cognitiveAbilityFormDigest(fields) },
      productId: 'ECAB', batteryVersion: '1.0.0', taskId: 'T10', ageBand: 'A1', ageMonths: 80,
      entryType: 'SCHOOL', assessorMode: 'EXAMINER',
      assignedConfigIdentity: { configId: 'fixture', testType: 'ecab_oralarithmetic', configVersion: '1.0.0',
        engineVersion: '1.0.0', scoringVersion: '1.0.0', reportVersion: '1.0.0', profile: 'research' },
      protocolVersion: ref, rightsVersion: ref, reportVersion: ref, rubricVersion: null, calibrationVersion: null,
      normVersion: null, compositeVersion: null, deviceMode: 'DESKTOP',
      locale: 'zh-CN', consentVersion: '1.0.0', permissionHash: ref.sha256,
    })
    const material: ControlledReasoningMaterial = {
      config: { materialSha256: ref.sha256, formSha256: binding.formVersion.sha256, plannedCount: 18,
        report: { reportVersion: '1.0.0', referenceMode: 'none' } },
      bank, formalItemIds: fields.itemIds, practiceItemIds: fields.practiceItemIds,
      assets: { 'example-audio': { src: 'fixture-audio', durationMs: 500 } },
    }
    const form = controlledReasoningForm('T10', material, binding)
    expect(() => advanceControlledReasoningState(form, undefined, { type: 'start' }, 100, false)).toThrow()
    const first = advanceControlledReasoningState(form, undefined, { type: 'start' }, 100, true)
    expect(first.view.assets['example-audio']).toEqual({ src: 'fixture-audio' })
    const send = (state: typeof first.state, command: Extract<ReasoningStepCommand, { type: 'commit' }>['command'], now: number) =>
      advanceControlledReasoningState(form, state, { type: 'commit', command }, now, true)
    const begin = (state: typeof first.state, itemId: string, now: number) => send(state, { type: 'audio-start', itemId }, now)
    const complete = (state: typeof first.state, itemId: string, now: number) => send(state, { type: 'audio-end', itemId }, now)
    const respond = (state: typeof first.state, itemId: string, now: number) => send(state, {
      type: 'observe', observation: { status: 'ANSWER', itemId, answer: '0.5', durationMs: 15, repeated: false },
    }, now)
    const firstId = practice[0].item.itemId
    expect(() => respond(first.state, firstId, 1000)).toThrow()
    expect(() => begin(first.state, fields.itemIds[0], 200)).toThrow()
    const playing = begin(first.state, firstId, 200)
    expect(() => complete(playing.state, firstId, 699)).toThrow()
    expect(() => begin(playing.state, firstId, 701)).toThrow()
    const ended = complete(playing.state, firstId, 700)
    const second = respond(ended.state, firstId, 710)
    const secondId = practice[1].item.itemId
    const secondPlaying = begin(second.state, secondId, 720)
    const secondEnded = complete(secondPlaying.state, secondId, 1220)
    const ready = respond(secondEnded.state, secondId, 1230)
    expect(ready.view).toMatchObject({ phase: 'formal', item: { itemId: fields.itemIds[0] } })

    const formalId = fields.itemIds[0]
    const normalPlay = begin(ready.state, formalId, 1300)
    const normalEnd = complete(normalPlay.state, formalId, 1800)
    const repeat = begin(normalEnd.state, formalId, 1900)
    const repeatEnd = complete(repeat.state, formalId, 2400)
    expect(() => begin(repeatEnd.state, formalId, 2500)).toThrow()
    const response = respond(repeatEnd.state, formalId, 62_400)
    expect(response.state.observations[0]).toMatchObject({
      observation: { durationMs: 60_000, repeated: true }, audio: { playCount: 2, startedAt: 1900, endedAt: 2400, clipMs: 500 },
    })
    const nextId = fields.itemIds[1]
    const refresh = advanceControlledReasoningState(form, response.state, { type: 'refresh' }, 64_000, true)
    expect(refresh.view.assets).toEqual({})
    expect(() => begin(refresh.state, nextId, 64_100)).toThrow()
    const unavailable = send(refresh.state, { type: 'observe', observation: {
      itemId: nextId, status: 'MISSING', reason: 'TECHNICAL_INTERRUPTION',
    } }, 64_200)
    const finished = send(unavailable.state, { type: 'withdraw' }, 65_000)
    const transcript = { kind: 'COGNITIVE_ABILITY_REASONING_V1', bindingHash: binding.bindingHash, state: finished.state }
    expect(scoreControlledReasoningTranscript('T10', material, transcript)).toMatchObject({
      raw: { ratio: 1, medianMs: 60_000, repeats: 1 }, quality: { validItems: 1, missingItems: 17 },
    })
    const records = finished.state.observations.map((capture, index) => index === 0 ? {
      ...capture, observation: { ...capture.observation, durationMs: 5 },
    } : capture)
    expect(() => scoreControlledReasoningTranscript('T10', material, {
      ...transcript, state: { ...finished.state, observations: records },
    })).toThrow()
    const { audioProtocolFrom: _marker, ...legacyState } = finished.state
    expect(scoreControlledReasoningTranscript('T10', material, {
      ...transcript, state: { ...legacyState, observations: records.map(({ audio: _proof, ...capture }) => capture) },
    })).toMatchObject({ raw: { ratio: 1, medianMs: 5 } })
  })
})
