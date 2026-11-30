import { describe, expect, it, vi } from 'vitest'
import { randomBytes, randomUUID } from 'node:crypto'
import { revisableChoiceFormFinal } from '../../modules/teacher-assessment/revisable-choice-final'
import { lockedChoiceFormFinal } from '../../modules/teacher-assessment/fixed-form-final'
import { deriveSituationalFinalFacts, prepareSituationalFinalSubmission } from '../../modules/situational/situational-final-submit.service'
import { situationalLegacyFinalSubmitSchema } from '../../modules/situational/situational-final-submit.schema'
import { teacherSituationalRawSubmissionPayloadSchema } from '../../modules/situational/situational-raw-submission'
import { decryptUnifiedRuntimePayload } from '../../modules/assessment-runtime/security'
import { compileFixedChoiceModule, projectChoiceItem } from '../../modules/teacher-assessment/bank.compiler'
import { advanceFixedDraft, assertRevisableDraftCapacity, fixedFormalItem } from '../../modules/teacher-assessment/native-fixed-draft'
import { nativeDraftSchema, type TeacherNativeDraft } from '../../modules/teacher-assessment/native-host'
import { parseChoiceItem } from '../../modules/teacher-assessment/bank.schema'
import { aggregateGroup, deriveChoiceFacts } from '../../modules/teacher-assessment/derived-scoring'
import { factsFromNativeChoices } from '../../modules/teacher-assessment/native-choice-facts'
import type { FixedChoiceModule } from '../../modules/teacher-assessment/release.manifest'
import { confidenceFacts } from '../../modules/teacher-assessment/confidence'
import { compileDynamicCase, projectDynamicCase, scoreDynamicCase } from '../../modules/teacher-assessment/dynamic-case'
import { runnerSituationRuntimeDefinition, validateSituationRuntimeDefinition } from '../../modules/situational/situation-runtime-definition'

import { freezeSituationalRuntimeAtAttemptStart } from '../../modules/assessment-runtime/situational-runtime-snapshot'
import { deriveAuthoritativeSituationalTrajectory, projectReachableSituationDefinitionForScoring } from '../../modules/situational/situation-trajectory'
import { scoreSituationalModel } from '../../modules/situational/situation-model-resolver'

const source = {
  itemId: 'TEST-1', moduleId: 'TEST-MODULE', type: 'SINGLE_CHOICE', construct: 'demo', stem: 'Synthetic prompt',
  stimulus: 'Synthetic material', targetSeconds: 15, maxScore: 1, key: 'a', confidencePrompt: 'Confidence?',
  confidenceValues: [25, 50, 75, 95], options: ['a', 'b', 'c', 'd'].map((optionId, i) => ({
    optionId, text: 'Option ' + optionId, score: i === 0 ? 1 : 0, feedback: 'private answer explanation',
  })),
}
const item = parseChoiceItem(source)
const module: FixedChoiceModule = { scenario: 'A', moduleId: 'A-REASONING', contentVersion: '1.0.0',
  scoringVersion: '1.0.0', reportVersion: '1.0.0', title: 'Synthetic', items: [{ ...item, moduleId: 'A-REASONING' }] }
const entry = { sceneKey: 'A-REASONING-ENTRY', channelKey: 'instruction_confirm', responseValue: 'ACKNOWLEDGED' }
const answer = { sceneKey: item.itemId, channelKey: 'answer', responseValue: 'a' }
const native = (responses: typeof entry[]) => factsFromNativeChoices(module, { schemaVersion: 1, attemptEpoch: 1, responses,
  researchCapture: { captureVersion: 'situational-capture-v1', definitionHash: '0'.repeat(64), assignmentIdentity: '0'.repeat(64), events: [] } })

describe('teacher fixed choices', () => {
  it('restores previous B choices and clears confidence on edits until module submission',()=>{
    const at='2026-01-01T00:00:00.000Z', nodeKey=item.itemId, revision=1
    const draft:TeacherNativeDraft={version:1,childId:'00000000-0000-4000-8000-000000000001',moduleId:module.moduleId,
      definitionHash:'0'.repeat(64),epoch:1,acknowledgedAt:at,entryResponse:'ACKNOWLEDGED',index:0,history:[],items:{}}
    const fixed={...module,scenario:'B' as const}
    const save=(input:Parameters<typeof advanceFixedDraft>[2])=>advanceFixedDraft(fixed,draft,input,at)
    save({action:'PRESENTED',revision,nodeKey})
    save({action:'SELECT',revision,nodeKey,optionId:'a'})
    save({action:'CONFIDENCE',revision,nodeKey,value:75})
    save({action:'CONTINUE',revision,nodeKey})
    save({action:'BACK',revision,nodeKey:fixedFormalItem(fixed,draft).itemId})
    expect(draft.items[nodeKey].confidence).toBe(75)
    save({action:'SELECT',revision,nodeKey,optionId:'DONT_KNOW'})
    expect(draft.items[nodeKey].confidence).toBeNull()
    expect(fixedFormalItem(fixed,draft).confidenceOptions).toEqual([25,50,75,95])
  })

  it('reserves B journal capacity for completing every remaining question, including legacy full drafts', () => {
    const at = '2026-01-01T00:00:00.000Z', nodeKey = item.itemId
    const fixed = { ...module, scenario: 'B' as const, moduleId: 'B-EVID' }
    const draft: TeacherNativeDraft = { version: 1, childId: randomUUID(), moduleId: fixed.moduleId, definitionHash: '0'.repeat(64),
      epoch: 1, acknowledgedAt: at, entryResponse: 'ACKNOWLEDGED', index: 0, items: {}, history: [] }
    const presented = { action: 'PRESENTED' as const, nodeKey, at }
    advanceFixedDraft(fixed, draft, { action: 'PRESENTED', revision: 1, nodeKey }, at)
    draft.history = Array(4096).fill(presented)
    expect(() => assertRevisableDraftCapacity(fixed, draft, 'PRESENTED')).toThrow()
    expect(() => assertRevisableDraftCapacity(fixed, draft, 'BACK')).toThrow()
    for (const action of [{ action: 'SELECT', optionId: 'a' }, { action: 'CONFIDENCE', value: 75 }, { action: 'CONTINUE' }] as const) {
      assertRevisableDraftCapacity(fixed, draft, action.action)
      advanceFixedDraft(fixed, draft, { ...action, nodeKey, revision: 1 }, at)
      draft.history.push({ ...action, at, nodeKey })
    }
    expect(draft.index).toBe(1)
    expect(nativeDraftSchema.parse(draft).history).toHaveLength(4099)
    expect(nativeDraftSchema.safeParse({ ...draft, moduleId: 'A-REASONING' }).success).toBe(false)
  })

  it('locks a confirmed A judgment and counts explicit uncertainty separately from substantive choices',()=>{
    const at='2026-01-01T00:00:00.000Z',nodeKey=item.itemId,revision=1
    const fixed={...module,items:[{...module.items[0],binary:false,confidencePrompt:undefined}]}
    const draft:TeacherNativeDraft={version:1,childId:'00000000-0000-4000-8000-000000000002',moduleId:module.moduleId,
      definitionHash:'0'.repeat(64),epoch:1,acknowledgedAt:at,entryResponse:'ACKNOWLEDGED',index:0,history:[],items:{}}
    const save=(input:Parameters<typeof advanceFixedDraft>[2])=>advanceFixedDraft(fixed,draft,input,at)
    save({action:'PRESENTED',revision,nodeKey})
    expect(()=>save({action:'SELECT',revision,nodeKey,optionId:'DONT_KNOW'})).toThrow()
    save({action:'SELECT',revision,nodeKey,optionId:'UNABLE_TO_JUDGE'})
    save({action:'CONTINUE',revision,nodeKey})
    expect(fixedFormalItem(fixed,draft).stem).toBe('本模块有0题形成选择记录，1题未形成选择记录。')
    expect(()=>save({action:'BACK',revision,nodeKey:fixedFormalItem(fixed,draft).itemId})).toThrow()
  })

  it('prepares a long revisable B journal while other hosts keep their canonical byte limit', () => {
    const fixed = { ...module, moduleId: 'B-EVID', scenario: 'B' as const, items: [{...item, moduleId: 'B-EVID'}] }
    const { definition } = compileFixedChoiceModule(fixed), start = new Date()
    const snapshot = freezeSituationalRuntimeAtAttemptStart({ instrumentKey: fixed.moduleId, instrumentVersion: fixed.contentVersion, definition, frozenAt: start })
    const id = randomUUID(), nodeKey = item.itemId
    const draft: TeacherNativeDraft = { version: 1, childId: id, moduleId: fixed.moduleId, definitionHash: snapshot.definitionHash,
      epoch: 1, acknowledgedAt: start.toISOString(), entryResponse: 'ACKNOWLEDGED', index: 0, history: [], items: {} }
    const save = (action: Parameters<typeof advanceFixedDraft>[2]) => {
      const at = new Date(start.getTime() + draft.history.length + 1).toISOString()
      assertRevisableDraftCapacity(fixed, draft, action.action)
      advanceFixedDraft(fixed, draft, action, at)
      const { revision, ...event } = action
      draft.history.push({ ...event, at })
    }
    const revision = 1
    save({ action: 'PRESENTED', revision, nodeKey })
    for (let visit = 0; visit <= 900; visit++) {
      if (visit) save({ action: 'BACK', revision, nodeKey: 'B-EVID-END' })
      save({ action: 'SELECT', revision, nodeKey, optionId: visit % 2 ? 'DONT_KNOW' : 'a' })
      save({ action: 'CONFIDENCE', revision, nodeKey, value: 75 })
      save({ action: 'CONTINUE', revision, nodeKey })
    }
    const responses = [{ ...entry, sceneKey: 'B-EVID-ENTRY' }, { ...answer }, { sceneKey: nodeKey, channelKey: 'confidence', responseValue: 'c75' }]
    const native = revisableChoiceFormFinal(fixed, draft, snapshot, { submissionId: randomUUID(), attemptEpoch: 1, definitionHash: snapshot.definitionHash, responses })
    expect(Buffer.byteLength(JSON.stringify(native.researchCapture))).toBeGreaterThan(512 * 1024)
    const row = { id, teacherAttemptId: randomUUID(), teacherModuleId: fixed.moduleId, status: 'IN_PROGRESS', deliveryMode: 'FINAL_ONLY', attemptEpoch: 1,
      startedAt: start, definitionHash: snapshot.definitionHash, compiledRuntimeHash: snapshot.compiledRuntimeHash, scoringVersion: snapshot.scoringVersion, instrumentVersion: snapshot.instrumentVersion }
    const runtime = { row, snapshot } as Parameters<typeof prepareSituationalFinalSubmission>[1]
    const prepared = prepareSituationalFinalSubmission({ ...native, attemptId: id }, runtime)
    expect(prepared.responses.find(r => r.channelKey === 'confidence')?.responseRevision).toBe(901)

    // A valid large standard capture uses repeat exposures, which need no teacher revision semantics.
    const events = native.researchCapture.events.slice(0, 5)
    events.push(...Array(4096 - events.length).fill(events[2]).map(e => ({ ...e, relativeTimeMs: events.at(-1)!.relativeTimeMs })))
    const original = { ...native, researchCapture: { ...native.researchCapture, events }, responses: native.responses.map(r => ({ ...r, responseRevision: 1 })) }
    for (const binding of [{ teacherAttemptId: null, teacherModuleId: null }, { teacherAttemptId: randomUUID(), teacherModuleId: 'B-GPK' }]) {
      expect(() => prepareSituationalFinalSubmission({ ...original, attemptId: id }, { ...runtime, row: { ...runtime.row, ...binding } }))
        .toThrow(expect.objectContaining({ code: 'SUBMISSION_PAYLOAD_TOO_LARGE' }))
    }
  })

  it('preserves a 35-day pause through teacher native validation, scoring and encrypted raw storage',()=>{
    vi.stubEnv('DATA_ENCRYPTION_KEY',randomBytes(32).toString('hex'))
    try {
      const fixed={...module,scenario:'C' as const}
      const {definition}=compileFixedChoiceModule(fixed)
      const gap=35*86400000, now=new Date(),start=new Date(now.getTime()-gap)
      const snapshot=freezeSituationalRuntimeAtAttemptStart({instrumentKey:fixed.moduleId,instrumentVersion:fixed.contentVersion,definition,frozenAt:start})
      const id=randomUUID(),ackAt=start.toISOString(),at=now.toISOString()
      const draft:TeacherNativeDraft={version:1,childId:id,moduleId:fixed.moduleId,definitionHash:snapshot.definitionHash,epoch:1,
        acknowledgedAt:ackAt,entryResponse:'ACKNOWLEDGED',index:1,history:[],items:{[item.itemId]:{presentedAt:at,updatedAt:at,
          answerConfirmedAt:at,optionId:null,confidence:null,skipped:true}}}
      const native=lockedChoiceFormFinal(fixed,draft,snapshot,{submissionId:randomUUID(),attemptEpoch:1,definitionHash:snapshot.definitionHash,
        responses:[{sceneKey:fixed.moduleId+'-ENTRY',channelKey:'instruction_confirm',responseValue:'ACKNOWLEDGED'}]})
      expect(situationalLegacyFinalSubmitSchema.safeParse(native).success).toBe(false)
      const row={id,teacherAttemptId:randomUUID(),status:'IN_PROGRESS',deliveryMode:'FINAL_ONLY',attemptEpoch:1,startedAt:start,
        definitionHash:snapshot.definitionHash,compiledRuntimeHash:snapshot.compiledRuntimeHash,scoringVersion:snapshot.scoringVersion,instrumentVersion:snapshot.instrumentVersion}
      const runtime={row,snapshot} as Parameters<typeof prepareSituationalFinalSubmission>[1]
      const prepared=prepareSituationalFinalSubmission({...native,attemptId:id},runtime)
      const derived=deriveSituationalFinalFacts(prepared,'SITUATIONAL_ATTEMPT')
      const raw=teacherSituationalRawSubmissionPayloadSchema.parse(decryptUnifiedRuntimePayload(derived.encryptedRawPayload))
      expect(raw.researchCapture?.events.at(-1)?.relativeTimeMs).toBe(gap)
      expect(derived.totalTime).toBeNull()
      expect(derived.completedAt.getTime()-row.startedAt.getTime()).toBeGreaterThanOrEqual(gap)
    } finally {vi.unstubAllEnvs()}
  })

  it('rejects inconsistent server keys and never projects author fields', () => {
    expect(() => parseChoiceItem({ ...source, key: 'b' })).toThrow()
    expect(() => parseChoiceItem({ ...source, options: [...source.options.slice(0, 3), source.options[0]] })).toThrow()
    expect(projectChoiceItem(item).options[0]).toEqual({ optionId: 'a', text: 'Option a' })
    const { definition, runtime } = compileFixedChoiceModule(module)
    expect(runtime.sourceDefinitionHash).toMatch(/^[a-f0-9]{64}$/)
    expect(definition.scoring.model?.expertKey).toHaveLength(5)
    const delivery = JSON.stringify(runnerSituationRuntimeDefinition(definition))
    expect(delivery).not.toMatch(/expertKey|contribution|private answer explanation/)
  })
  it('freezes the bank scoring version and runs its registered native engine', () => {
    const { definition, runtime } = compileFixedChoiceModule(module)
    const snapshot = freezeSituationalRuntimeAtAttemptStart({ instrumentKey: module.moduleId, instrumentVersion: module.contentVersion, definition })
    const invalid = structuredClone(definition)
    invalid.flow.confirmationOrder = 'SEQUENTIAL'
    expect(validateSituationRuntimeDefinition(invalid).issues).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'flow.confirmationOrder', severity: 'error' })]))
    expect(() => freezeSituationalRuntimeAtAttemptStart({ instrumentKey: module.moduleId, instrumentVersion: module.contentVersion, definition: invalid })).toThrow()
    expect(snapshot.scoringVersion).toBe(module.scoringVersion)
    expect(snapshot.compiledRuntimeHash).toBe(runtime.compiledRuntimeHash)
    const projected = projectReachableSituationDefinitionForScoring(definition, deriveAuthoritativeSituationalTrajectory(definition, [entry, answer]))
    expect(scoreSituationalModel(projected, [answer]).metrics[0]).toMatchObject({ key: item.itemId, value: 1 })
  })
  it('counts an actual acknowledgement separately and rejects a missing or declined one', () => {
    expect(native([entry]).groups[0]).toMatchObject({ assignedCount: 1, validCount: 0, earned: null })
    expect(native([entry, answer]).groups[0]).toMatchObject({ assignedCount: 1, earned: 1 })
    expect(() => factsFromNativeChoices(module, { schemaVersion: 1, attemptEpoch: 1, responses: [entry] })).toThrow('MISSING_EXPOSURE_EVIDENCE')
    expect(() => native([answer])).toThrow('CONFIRMATION_REQUIRED')
    expect(() => native([{ ...entry, responseValue: 'DECLINED' }])).toThrow('INVALID_INSTRUCTION')
    expect(() => native([entry, answer, answer])).toThrow('INVALID_NATIVE_CHANNEL')
  })
  it('separates explicit unknown from absence and preserves the scenario confidence policy', () => {
    const unknown = { itemId: item.itemId, status: 'DONT_KNOW', confidence: 95 }
    for (const scenario of ['B', 'C'] as const) {
      const facts = deriveChoiceFacts({ ...module, scenario }, [unknown])
      expect(facts.groups[0]).toMatchObject({ validCount: 1, earned: 0 })
      expect(facts.confidence.pairedCount).toBe(scenario === 'B' ? 1 : 0)
    }
    expect(() => deriveChoiceFacts(module, [unknown])).toThrow('UNEXPECTED_CONFIDENCE')
    expect(native([entry]).results[0]).toMatchObject({ status: 'NOT_REACHED', score: null })
    expect(() => deriveChoiceFacts(module, [{ itemId: item.itemId, status: 'TIMEOUT' }])).toThrow()
    expect(deriveChoiceFacts(module, [{ itemId: item.itemId, status: 'TIMEOUT', origin: 'IMPORT',
      sourceDigest: 'a'.repeat(64) }]).results[0]).toMatchObject({ status: 'TIMEOUT', score: null })
    expect(() => deriveChoiceFacts(module, [{ itemId: item.itemId, status: 'ANSWERED', optionId: 'a', score: 1 }])).toThrow()
  })
  it('keeps missingness and insufficient coverage out of displayed aggregates', () => {
    expect(aggregateGroup([...Array(9).fill(1), null, null, null], 1).displayPercent).toBeNull()
    expect(aggregateGroup([...Array(10).fill(1), null, null], 1).displayPercent).toBe(100)
    expect(aggregateGroup([3, 2, 1, 2], 3)).toMatchObject({ earned: 8, validMax: 12, displayPercent: null })
    const pair = { probability: 0.75, outcome: 1 }
    expect(confidenceFacts(Array(7).fill(pair)).brierDisplayable).toBe(false)
    expect(confidenceFacts(Array(8).fill(pair))).toMatchObject({ brierDisplayable: true, discrimination: null })
  })
})

describe('teacher dynamic case delivery', () => {
  const rounds = ['one', 'two', 'three'].map((nodeId, i, ids) => {
    const next = ids[i + 1] ?? 'end'
    return { nodeId, round: i + 1, title: nodeId, prompt: 'choose', commonEvidence: 'evidence-' + nodeId,
      actions: ['a', 'b'].map((optionId, score) => ({ optionId, text: optionId, score, nextNodeId: next,
        consequence: nodeId + '-' + optionId + '-consequence' })), allowSkip: true, allowStopCase: true, maxScore: 3, skipNextNodeId: next }
  })
  const source = { itemId: 'B-example', moduleId: 'B-DYN', type: 'DYNAMIC_THREE_ROUND', title: 'demo', stem: 'demo',
    stimulus: { entryNodeId: 'one', terminalNodeId: 'end', rounds } }
  const item = compileDynamicCase(source)
  it('releases only evidence for the current round and the last confirmed action', () => {
    expect(JSON.stringify(projectDynamicCase(item, []))).not.toMatch(/one-a-consequence|one-b-consequence|evidence-two|evidence-three|"score"/)
    const history = [{ nodeId: 'one', status: 'ANSWERED' as const, optionId: 'b' }]
    const view = projectDynamicCase(item, history)
    expect(view.consequence).toBe('one-b-consequence')
    expect(JSON.stringify(view)).not.toMatch(/one-a-consequence|evidence-three/)
    expect(scoreDynamicCase(item, history).roundScores).toEqual([1, null, null])
    expect(() => projectDynamicCase(item, [{ nodeId: 'two', status: 'SKIPPED' }])).toThrow('INVALID_DYNAMIC_HISTORY')
  })
  it('rejects cycles and a decision after early stop', () => {
    expect(() => compileDynamicCase({ ...source, stimulus: { ...source.stimulus, rounds: [
      { ...rounds[0], skipNextNodeId: 'one' }, ...rounds.slice(1),
    ] } })).toThrow('INVALID_DYNAMIC_EDGE')
    expect(() => projectDynamicCase(item, [{ nodeId: 'one', status: 'STOPPED' }, { nodeId: 'two', status: 'SKIPPED' }])).toThrow()
  })
})
