import { describe, expect, it } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { cognitiveAbilityFormDigest, freezeCognitiveAbilityBinding } from '../../modules/cognitive-ability/contract/freeze'
import { compileMatrixFixedForms } from '../../modules/cognitive-ability/matrix/forms'
import { generateMatrixCandidateBanks } from '../../modules/cognitive-ability/matrix/generator'
import { readCognitiveAbilityTaskFacts } from '../../modules/cognitive-ability/report/facts'
import { advanceControlledMatrixState, controlledMatrixTranscriptSchema,
  type MatrixStepCommand } from '../../modules/cognitive-ability/runtime/matrix-checkpoint'
import {
  buildSurveyMatrixResearchLedger, projectSurveyMatrixResearchLedger, readSurveyMatrixResearchRights,
} from '../../modules/survey/cognitive-matrix-research'
import type { FrozenSurveyCognitive } from '../../modules/survey/cognitive.definition'
import type { LoadedSurveyCognitiveResult } from '../../modules/survey/cognitive.results'
import type { ResearchFrozenUnit } from '../../modules/survey/publication.service'

const version = (key: string) => ({ key, sha256: canonicalHash(key), version: '1.0.0' })

function scenario(includePolicy: boolean) {
  const bank = generateMatrixCandidateBanks('eduK12-enmr-v1.0.0').choice
  const items = new Map(bank.items.map(item => [item.itemId, item]))
  const [form] = compileMatrixFixedForms({
    bankVersion: bank.bankVersion, items: bank.items, protocol: { kind: 'ENMR_FIXED', band: 'A5' },
    seed: 'survey-research-authorization', use: 'CANDIDATE', generatedAt: '2026-11-30T00:00:00.000Z',
  })
  const bankVersion = { ...version(bank.bankVersion), sha256: bank.bankHash }
  const material = { form, bankVersion, items }
  const frozenForm = {
    bankVersion, itemIds: [...form.orderedItemIds], practiceItemIds: [...form.practiceItemIds],
    permutation: form.orderedItemIds.map((_, index) => index),
    optionsPermutation: Object.entries(form.optionsPermutation).map(([itemId, options]) => ({
      itemId, optionIds: [...options], permutation: options.map((_, index) => index),
    })),
  }
  const configId = 'research_config', reportVersion = version('pilot_report')
  const binding = freezeCognitiveAbilityBinding({
    productId: 'ENMR', batteryVersion: '1.0.0', taskId: 'R01', entryType: 'SURVEY', ageBand: 'A5', ageMonths: null,
    deviceMode: 'DESKTOP', assessorMode: 'SELF', locale: 'zh-CN', consentVersion: '1', permissionHash: canonicalHash('consent'),
    assignedConfigIdentity: { configId, testType: 'enmr_choice', configVersion: '1.0.0',
      engineVersion: '1.0.0', scoringVersion: '1.0.0', reportVersion: '1.0.0', profile: 'research' },
    ...frozenForm, formVersion: { ...version(form.formId), sha256: cognitiveAbilityFormDigest(frozenForm) },
    rightsVersion: version('research_rights'), reportVersion, protocolVersion: version('enmr_choice/1.0.0/1.0.0'),
    calibrationVersion: null, rubricVersion: null, normVersion: null, compositeVersion: null,
  })
  const [disallowed, answered, skipped, withdrawn, unreached] = form.orderedItemIds
  const policy = {
    schemaVersion: 1, rightsVersion: binding.rightsVersion, allowedItemIds: [unreached, answered, skipped, withdrawn],
    responseItemIds: [answered, withdrawn],
  }
  const unit = {
    kind: 'COGNITIVE', ...(includePolicy ? { sourceProvenance: { cognitiveAbilityResearchExport: policy } } : {}),
  } satisfies Pick<ResearchFrozenUnit, 'kind' | 'sourceProvenance'>
  const rights = readSurveyMatrixResearchRights(unit, binding)
  const researchTimingItemIds = rights ? new Set(rights.allowedItemIds) : undefined
  let now = 1000
  let { state } = advanceControlledMatrixState(material, undefined, { type: 'start' }, now, researchTimingItemIds)
  const commit = (command: Extract<MatrixStepCommand, { type: 'commit' }>['command']) => {
    now += 100
    state = advanceControlledMatrixState(material, state, { type: 'commit', command }, now, researchTimingItemIds).state
  }
  function answer(itemId: string, correct: boolean) {
    const item = items.get(itemId)
    if (item?.mode !== 'choice') throw new Error('Expected a choice item')
    const optionId = correct ? item.key : form.optionsPermutation[itemId].find(optionId => optionId !== item.key)!
    commit({ type: 'answer', answer: { itemId, optionId }, elapsedMs: 70 })
    return optionId
  }
  for (const itemId of form.practiceItemIds) answer(itemId, true)
  answer(disallowed, true)
  const presentationTime = state.lastAt - state.startsAt
  const recovered = advanceControlledMatrixState(material, state, { type: 'refresh' }, now + 5, researchTimingItemIds)
  expect(recovered.state.lastAt).toBe(state.lastAt)
  const selected = answer(answered, false)
  commit({ type: 'skip', itemId: skipped })
  commit({ type: 'withdraw' })
  const transcript = controlledMatrixTranscriptSchema.parse({ kind: 'COGNITIVE_ABILITY_MATRIX_V1', bindingHash: binding.bindingHash, state })
  const ledger = buildSurveyMatrixResearchLedger({ rights, binding, material, transcript })
  return { unit, binding, policy, form, transcript, ledger, presentationTime, selected, disallowed, answered, skipped, withdrawn, unreached }
}

describe('Survey R01 frozen research evidence', () => {
  it('records only authorized dispatch times, retains sparse positions and keeps incorrect points separate from missing', () => {
    const { form, transcript, ledger, presentationTime, selected, disallowed, answered, skipped, withdrawn, unreached } = scenario(true)
    expect(transcript.state.observations[0]).not.toHaveProperty('presentedAtMs')
    expect(transcript.state.observations[1]).toHaveProperty('presentedAtMs', presentationTime)
    expect(ledger?.trials).toMatchObject([
      { itemId: answered, sequenceIndex: 1, itemStatus: 'VALID', rawPoints: 0, responseMs: 70,
        presentedAtMonotonic: presentationTime, exposureMs: null },
      { itemId: skipped, sequenceIndex: 2, itemStatus: 'SKIPPED', validityReason: 'PARTICIPANT_SKIPPED',
        rawPoints: null, presentedAtMonotonic: presentationTime + 100, responseMs: null },
      { itemId: withdrawn, sequenceIndex: 3, itemStatus: 'WITHDRAWN', validityReason: 'PARTICIPANT_WITHDREW',
        rawPoints: null, presentedAtMonotonic: presentationTime + 200, responseMs: null },
      { itemId: unreached, sequenceIndex: 4, itemStatus: 'NOT_PRESENTED', validityReason: 'NOT_REACHED', rawPoints: null,
        presentedAtMonotonic: null, exposureMs: null, responseMs: null },
    ])
    expect(ledger?.responseOrdinals).toEqual([{ sequenceIndex: 1, ordinal: form.optionsPermutation[answered].indexOf(selected) + 1 }])
    const serialized = JSON.stringify(ledger)
    for (const id of [...form.practiceItemIds, disallowed, selected, ...form.optionsPermutation[answered]]) {
      expect(serialized).not.toContain(id)
    }
  })

  it('keeps unsigned ledgers absent and rejects source rights mismatches', () => {
    const { unit, transcript, ledger, binding, policy, disallowed } = scenario(false)
    expect(readSurveyMatrixResearchRights(unit, binding)).toBeNull()
    expect(ledger).toBeUndefined()
    expect(transcript.state.observations.every(observation => !('presentedAtMs' in observation))).toBe(true)
    for (const invalid of [
      { ...policy, rightsVersion: version('different') },
      { ...policy, responseItemIds: [disallowed] },
      { ...policy, allowedItemIds: [...policy.allowedItemIds, disallowed, disallowed] },
      { ...policy, allowedItemIds: [...policy.allowedItemIds, 'different_form'] },
    ]) {
      expect(() => readSurveyMatrixResearchRights(
        { ...unit, sourceProvenance: { cognitiveAbilityResearchExport: invalid } }, binding,
      )).toThrow('SURVEY_MATRIX_RESEARCH_EVIDENCE_MISMATCH')
    }
  })

  it('seals the child receipt and rejects a mismatched ordinal, frozen rights or missing authorized ledger', () => {
    const { unit, ledger, binding } = scenario(true)
    // Only the already verified source fields consumed by this projection are needed.
    const frozen = {
      schemaVersion: 2, controlledMatrixScope: { schemaVersion: 1 },
      sessionSnapshot: { cognitiveAbilityBinding: binding, ...binding.assignedConfigIdentity },
      artifact: {
        identity: { ...binding.assignedConfigIdentity, reportHash: binding.reportVersion.sha256 },
        execution: { referenceDefinitions: [], compiledRuntime: { referenceBindingDefinition: { selections: [] } } },
      },
    } as unknown as FrozenSurveyCognitive
    const resultHash = canonicalHash('synthetic child receipt')
    const loaded = {
      result: { attemptId: 'parent-attempt', cognitiveAbilityResearch: ledger, referenceMode: 'none' },
      reference: { resultHash },
    } as unknown as LoadedSurveyCognitiveResult
    const evidence = projectSurveyMatrixResearchLedger(unit as ResearchFrozenUnit, frozen, loaded)!
    expect(readCognitiveAbilityTaskFacts(evidence.taskFacts).facts).toMatchObject({
      attemptId: 'parent-attempt', taskId: 'R01', sourceResultHash: resultHash, bindingHash: binding.bindingHash,
      sequenceMode: 'AUTHORIZED_SUBSET',
    })
    expect(evidence.responseOrdinals).toEqual(ledger?.responseOrdinals)
    for (const invalid of [
      undefined,
      { ...ledger!, rightsHash: canonicalHash('different') },
      { ...ledger!, responseOrdinals: [{ sequenceIndex: 0, ordinal: 1 }] },
      { ...ledger!, trials: ledger!.trials.map(trial => ({ ...trial, sequenceIndex: trial.sequenceIndex + 1 })) },
    ]) {
      expect(() => projectSurveyMatrixResearchLedger(unit as ResearchFrozenUnit, frozen, {
        ...loaded, result: { ...loaded.result, cognitiveAbilityResearch: invalid },
      })).toThrow('SURVEY_MATRIX_RESEARCH_EVIDENCE_MISMATCH')
    }
  })
})
