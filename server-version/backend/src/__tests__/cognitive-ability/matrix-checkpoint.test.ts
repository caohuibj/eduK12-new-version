import { describe, expect, it } from 'vitest'
import { buildControlledMatrixExecution } from '../../modules/cognitive-ability/runtime/matrix-definition'
import {
  advanceControlledMatrixState, controlledMatrixTranscriptSchema, matrixStepCommandSchema, scoreControlledMatrixTranscript,
  type MatrixStepCommand,
} from '../../modules/cognitive-ability/runtime/matrix-checkpoint'
import type { ControlledMatrixMaterial } from '../../modules/cognitive-ability/runtime/matrix-material'
import { compileMatrixFixedForms } from '../../modules/cognitive-ability/matrix/forms'
import { generateMatrixCandidateBanks } from '../../modules/cognitive-ability/matrix/generator'

const seed = 'matrix-checkpoint-synthetic'
const banks = generateMatrixCandidateBanks(seed)
const bank = banks.choice
const [form] = compileMatrixFixedForms({
  bankVersion: bank.bankVersion, items: bank.items, protocol: { kind: 'ENMR_FIXED', band: 'A1' },
  seed, use: 'CANDIDATE', generatedAt: '2026-11-30T00:00:00.000Z',
})
const material: ControlledMatrixMaterial = {
  bankVersion: { key: bank.bankVersion, version: '1.0.0', sha256: 'a'.repeat(64) },
  form, items: new Map(bank.items.map(item => [item.itemId, item])),
}
type State = ReturnType<typeof advanceControlledMatrixState>['state']

function step(state: State | undefined, action: MatrixStepCommand) {
  return advanceControlledMatrixState(material, state, action, (state?.lastAt ?? 0) + 900)
}

function choice(itemId: string, correct = true): MatrixStepCommand {
  const item = material.items.get(itemId)!
  if (item.mode !== 'choice') throw new Error('Expected a choice item')
  const optionId = correct ? item.key : form.optionsPermutation[itemId].find(key => key !== item.key)!
  return { type: 'commit', command: { type: 'answer', answer: { itemId, optionId }, elapsedMs: 800 } }
}

function passPractice() {
  let { state } = step(undefined, { type: 'start' })
  for (const itemId of form.practiceItemIds) ({ state } = step(state, choice(itemId)))
  return state
}

function score(state: State) {
  return scoreControlledMatrixTranscript(material, controlledMatrixTranscriptSchema.parse({
    kind: 'COGNITIVE_ABILITY_MATRIX_V1', bindingHash: 'a'.repeat(64), state,
  }))
}

describe('controlled matrix pure checkpoint', () => {
  it('keeps the same visually projected question and frozen order on recovery', () => {
    const first = step(undefined, { type: 'refresh' })
    expect(first.view.item?.itemId).toBe(form.practiceItemIds[0])
    expect(first.view.item?.mode === 'choice' && first.view.item.options.map(option => option.optionId))
      .toEqual(form.optionsPermutation[form.practiceItemIds[0]])
    expect(first.view.item).not.toHaveProperty('key')
    expect(first.view.item).not.toHaveProperty('sourceRule')
    expect(first.view.item).not.toHaveProperty('validationTrace')
    const recovered = step(first.state, { type: 'refresh' })
    expect(recovered.view.item).toEqual(first.view.item)
    expect(recovered.state.formHash).toBe(form.formHash)
    expect(() => step({ ...first.state, formHash: 'f'.repeat(64) }, { type: 'refresh' })).toThrow('REFERENCE_MISMATCH')
  })

  it('requires all first practice answers and stops after one unsuccessful reteach', () => {
    let { state } = step(undefined, { type: 'start' })
    expect(() => step(state, choice(form.orderedItemIds[0]))).toThrow('PROTOCOL_DEVIATION')
    for (const [index, itemId] of form.practiceItemIds.entries()) {
      const result = step(state, choice(itemId, index !== 1))
      state = result.state
      if (index === 2) expect(result.view.practiceFeedback).toBe('repeat')
    }
    expect(state.phase).toBe('practice')
    expect(state.practiceRound).toBe(1)
    expect(state.position).toBe(0)
    for (const itemId of form.practiceItemIds) ({ state } = step(state, choice(itemId, false)))
    expect(state.endReason).toBe('INSTRUCTION_NOT_MET')
    expect(state.observations).toHaveLength(0)
    expect(score(state).research.qualityFlags).toContain('PRACTICE_INCOMPLETE')
    expect(() => step(state, choice(form.orderedItemIds[0]))).toThrow('PROTOCOL_DEVIATION')
  })

  it('locks one ordered raw observation per answered or skipped question and scores on the server', () => {
    let state = passPractice()
    const [first, second, third] = form.orderedItemIds
    expect(state.phase).toBe('formal')
    expect(() => step(state, choice(second))).toThrow('PROTOCOL_DEVIATION')
    expect(state.observations).toHaveLength(0)
    expect(matrixStepCommandSchema.safeParse({
      type: 'commit', command: { type: 'answer', answer: { itemId: first, optionId: 'O-1', score: 1 }, elapsedMs: 100 },
    }).success).toBe(false)
    let response = step(state, choice(first))
    state = response.state
    expect(response.view.practiceFeedback).toBeNull()
    expect(response.view.item?.itemId).toBe(second)
    expect(() => step(state, choice(first))).toThrow('PROTOCOL_DEVIATION')
    response = step(state, { type: 'commit', command: { type: 'skip', itemId: second } })
    state = response.state
    response = step(state, { type: 'commit', command: { type: 'technical_failure', itemId: third } })
    state = response.state
    for (const itemId of form.orderedItemIds.slice(3)) ({ state } = step(state, choice(itemId, false)))
    expect(state.endReason).toBe('COMPLETED')
    expect(score(state).participant).toMatchObject({
      presented: form.orderedItemIds.length, answered: form.orderedItemIds.length - 2,
      skipped: 1, technicalFailure: 1, notPresented: 0, correct: 1, medianRtMs: 800,
    })
    const swapped = [...state.observations]
    ;[swapped[0], swapped[1]] = [swapped[1], swapped[0]]
    expect(() => score({ ...state, observations: swapped })).toThrow('REFERENCE_MISMATCH')
    expect(buildControlledMatrixExecution('R01').finalSubmission?.maxTrials({
      materialSha256: 'a'.repeat(64), originalFormHash: form.formHash,
      plannedCount: form.orderedItemIds.length, report: { reportVersion: '1.0.0', referenceMode: 'none' },
    })).toBe(1)
  })

  it('retains valid untimed answers but excludes refresh and unavailable stopwatches from aggregates', () => {
    const [first, second, third] = form.orderedItemIds
    let state = passPractice()
    state = step(state, { type: 'refresh' }).state
    state = step(state, choice(first)).state
    const timed = choice(second)
    if (timed.type !== 'commit' || timed.command.type !== 'answer') throw new Error('Expected timed answer')
    state = step(state, { ...timed, command: { ...timed.command, elapsedMs: 400 } }).state
    const unavailable = choice(third, false)
    if (unavailable.type !== 'commit' || unavailable.command.type !== 'answer') throw new Error('Expected untimed answer')
    state = step(state, { ...unavailable, command: { ...unavailable.command, elapsedMs: null } }).state
    state = step(state, { type: 'commit', command: { type: 'withdraw' } }).state
    expect(state.observations).toMatchObject([
      { itemId: first, elapsedMs: null, rtSource: 'UNAVAILABLE_AFTER_REFRESH' },
      { itemId: second, elapsedMs: 400, rtSource: 'CLIENT_ELAPSED' },
      { itemId: third, elapsedMs: null, rtSource: 'UNAVAILABLE_TO_CLIENT' },
      { status: 'WITHDRAWN' },
    ])
    expect(score(state).participant).toMatchObject({
      answered: 3, valid: 3, correct: 2, accuracy: 2 / 3, medianRtMs: 400, lowerQuartileRtMs: 400, upperQuartileRtMs: 400,
    })
  })

  it('replays a bounded construction trace and retains only a trace matching the confirmed geometry', () => {
    const bank = banks.construction
    const [form] = compileMatrixFixedForms({
      bankVersion: bank.bankVersion, items: bank.items, protocol: { kind: 'ENMR_CONSTRUCTION', band: 'A1' },
      seed, use: 'CANDIDATE', generatedAt: '2026-11-30T00:00:00.000Z',
    })
    const construction: ControlledMatrixMaterial = {
      bankVersion: { key: bank.bankVersion, version: '1.0.0', sha256: bank.bankHash },
      form, items: new Map(bank.items.map(item => [item.itemId, item])),
    }
    const advance = (previous: State | undefined, action: MatrixStepCommand) =>
      advanceControlledMatrixState(construction, previous, action, (previous?.lastAt ?? 0) + 900)
    let { state } = advance(undefined, { type: 'start' })
    for (const itemId of form.practiceItemIds) {
      const practice = construction.items.get(itemId)!
      if (practice.mode !== 'construction') throw new Error('Expected construction practice')
      state = advance(state, { type: 'commit', command: {
        type: 'answer', elapsedMs: 800, answer: { itemId, finalComponents: [...practice.target] },
      } }).state
    }
    const itemId = form.orderedItemIds[0]
    const component = { shapeId: 'arrow', position: 4, size: 2, orientation: 0, texture: 'outline' }
    const finalComponents = [{ ...component, orientation: 90 }]
    const events = [
      { operation: 'ADD' as const, itemId, sequence: 1, component },
      { operation: 'ROTATE' as const, itemId, sequence: 2, position: 4 },
      { operation: 'DELETE' as const, itemId, sequence: 3, position: 4 },
      { operation: 'UNDO' as const, itemId, sequence: 4 },
    ]
    const action = { type: 'commit', command: {
      type: 'answer', elapsedMs: 800, answer: { itemId, finalComponents }, constructionEvents: events,
    } } satisfies MatrixStepCommand
    expect(advance(state, action).state.observations[0]).toMatchObject({ constructionEvents: events })
    expect(() => advance(state, { ...action, command: { ...action.command, constructionEvents: events.slice(0, 1) } }))
      .toThrow('PROTOCOL_DEVIATION')
    expect(() => advance(state, { ...action, command: { ...action.command, constructionEvents: [{ ...events[1], sequence: 1 }] } }))
      .toThrow('PROTOCOL_DEVIATION')
    expect(advance(state, { ...action, command: { ...action.command, constructionEvents: undefined } })
      .state.observations[0]).not.toHaveProperty('constructionEvents')
    expect(matrixStepCommandSchema.safeParse({ ...action, command: { ...action.command,
      constructionEvents: Array.from({ length: 257 }, (_, index) => ({ ...events[0], sequence: index + 1 })),
    } }).success).toBe(false)
    expect(state.observations).toEqual([])
  })
})
