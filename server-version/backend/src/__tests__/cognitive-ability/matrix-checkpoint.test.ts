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
const bank = generateMatrixCandidateBanks(seed).choice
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
})
