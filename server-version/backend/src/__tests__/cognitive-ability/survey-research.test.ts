import type { Request } from 'express'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { cognitiveAbilityFormDigest, freezeCognitiveAbilityBinding } from '../../modules/cognitive-ability/contract/freeze'
import { freezeCognitiveAbilityTaskFacts } from '../../modules/cognitive-ability/report/facts'
import { readCognitiveAbilitySurveyResearchPage } from '../../modules/cognitive-ability/report/survey-research'

const mock = vi.hoisted(() => ({
  tx: { $queryRaw: vi.fn(), surveyEvent: { create: vi.fn() } },
  mfa: vi.fn(),
  child: vi.fn(),
  decode: vi.fn(),
  proof: vi.fn(),
}))
vi.mock('../../config/database', () => ({ prisma: { $transaction: (fn: (tx: typeof mock.tx) => unknown) => fn(mock.tx) } }))
vi.mock('../../modules/survey/analytics.export.service', () => ({ assertRecentSurveyMfa: mock.mfa }))
vi.mock('../../modules/survey/cognitive-matrix-research', () => ({
  projectSurveyMatrixResearchLedger: mock.proof,
  readSurveyMatrixResearchRights: (unit: { sourceProvenance: typeof provenance }) => unit.sourceProvenance?.cognitiveAbilityResearchExport,
}))
vi.mock('../../modules/survey/cognitive.definition', () => ({ parseFrozenSurveyCognitive: (value: unknown) => value }))
vi.mock('../../modules/survey/cognitive.results', () => ({ loadSurveyCognitiveResults: mock.child }))
vi.mock('../../modules/assessment-runtime/security', () => ({ decryptUnifiedRuntimePayload: mock.decode }))

const source = { projectId: 'project', waveId: 'wave', finalId: 'final' }
const req = { user: { userId: 'owner', accountDomain: 'SURVEY', tokenVersion: 2 } } as unknown as Request
const version = '1.0.0'
const hash = (value: string) => canonicalHash(value)
const ref = { key: 'original', version, sha256: hash('right') }
const form = { bankVersion: ref, itemIds: ['item-1', 'item-2'], practiceItemIds: [], permutation: [0, 1],
  optionsPermutation: [{ itemId: 'item-1', optionIds: ['a', 'b'], permutation: [0, 1] }] }
const identity = { configId: 'config', testType: 'enmr_choice', configVersion: version, engineVersion: version,
  scoringVersion: version, reportVersion: version, profile: 'research' as const }
const binding = freezeCognitiveAbilityBinding({
  ...form, productId: 'ENMR', taskId: 'R01', batteryVersion: version, ageBand: 'A5', ageMonths: 240,
  entryType: 'SURVEY', assignedConfigIdentity: identity,
  formVersion: { ...ref, sha256: cognitiveAbilityFormDigest(form) }, protocolVersion: ref, rightsVersion: ref,
  rubricVersion: null, calibrationVersion: null, normVersion: null, compositeVersion: null, reportVersion: ref,
  deviceMode: 'DESKTOP', assessorMode: 'SELF', locale: 'zh-CN', consentVersion: '7', permissionHash: hash('permission'),
})
const childReference = { resultHash: hash('child'), slotKey: 'matrix-slot', measurementDigest: hash('measure') }
const finalUnit = {
  kind: 'COGNITIVE', instrumentKey: childReference.slotKey, sourceDigest: hash('source'),
  scoringDigest: childReference.measurementDigest,
}
const provenance = {
  cognitiveAbilityResearchExport: { schemaVersion: 1, rightsVersion: ref, allowedItemIds: ['item-1', 'item-2'],
    responseItemIds: ['item-1'] },
}
const compiledDefinition = { measurementDigest: childReference.measurementDigest, sessionSnapshot: {
  cognitiveAbilityBinding: binding, configHash: hash('config'), protocolSignature: ref.sha256,
} }
const facts = freezeCognitiveAbilityTaskFacts({
  attemptId: 'private-attempt', sourceResultHash: childReference.resultHash, bindingHash: binding.bindingHash,
  taskId: 'R01', activeDurationMs: null, metricDirection: 'higher', unit: 'correct_trials',
  trials: [
    { itemId: 'item-1', familyId: 'family-1', phase: 'formal', sequenceIndex: 0, stimulusHash: hash('stimulus1'),
      itemStatus: 'VALID', presentedAtMonotonic: 70, validityReason: null, responseMs: 500,
      exposureMs: null, rawPoints: 0, maxPoints: 1, qualityFlags: [] },
    { itemId: 'item-2', familyId: 'family-2', phase: 'formal', sequenceIndex: 1, stimulusHash: hash('stimulus2'),
      itemStatus: 'SKIPPED', presentedAtMonotonic: null, validityReason: 'PARTICIPANT_SKIPPED', responseMs: null,
      exposureMs: null, rawPoints: null, maxPoints: 1, qualityFlags: [] },
  ],
})
const defaultEvidence = { schemaVersion: 1, taskFacts: facts, responseOrdinals: [{ sequenceIndex: 0, ordinal: 1 }] }

function setupRow(options: {
  sourceProvenance?: unknown; slotDefinition?: unknown; consentVersion?: number; evidence?: unknown; corruptHash?: boolean
} = {}) {
  const compiledSnapshot = { units: [{
    ...finalUnit, compiledDefinition: options.slotDefinition ?? compiledDefinition,
    sourceProvenance: options.sourceProvenance === undefined ? provenance : options.sourceProvenance,
  }] }
  const definitionDigest = canonicalHash(compiledSnapshot)
  const final = {
    schemaVersion: 1, definitionDigest, units: [{
      ...finalUnit, childReference, privateScoring: { cognitiveAbilityResearch: options.evidence ?? defaultEvidence },
    }],
  }
  mock.tx.$queryRaw.mockResolvedValueOnce([{ revision: 3 }]).mockResolvedValueOnce([{
    attemptId: 'private-attempt', participantId: 'private-participant', publicationId: 'publication',
    resultsCipher: 'opaque encrypted', definitionDigest, publicationDigest: definitionDigest,
    resultsHash: options.corruptHash ? hash('altered') : canonicalHash(final), compiledSnapshot,
    consentVersion: options.consentVersion ?? 7,
  }])
  mock.decode.mockReturnValue(final)
  mock.proof.mockReturnValue(options.evidence ?? defaultEvidence)
}

beforeEach(() => {
  vi.clearAllMocks()
  mock.tx.$queryRaw.mockReset()
  mock.mfa.mockReset()
  vi.stubEnv('ASSET_SIGNING_SECRET', 'synthetic-test-project-secret-0000')
  mock.child.mockResolvedValue([{
    reference: childReference,
    result: { ...identity, configHash: hash('config'), protocolSignature: ref.sha256, referenceMode: 'none' },
  }])
})
afterEach(() => vi.unstubAllEnvs())

it('reads a scoped authorized immutable final and audits a pseudonymous two-row page', async () => {
  setupRow()
  const page = await readCognitiveAbilitySurveyResearchPage(req, source)
  expect(page.rows).toMatchObject([
    { itemId: 'item-1', rawPoints: 0, responseOrdinal: 1, itemStatus: 'VALID' },
    { itemId: 'item-2', rawPoints: null, responseOrdinal: null, itemStatus: 'SKIPPED' },
  ])
  expect(page.rows[0].pseudonymId).toMatch(/^[a-f0-9]{32}$/)
  expect(JSON.stringify(page)).not.toMatch(/private-attempt|private-participant|stimulusHash|optionIds/)
  const calls = mock.tx.$queryRaw.mock.calls
  expect(String(calls[0][0])).toContain('grant_row.status=\'ACTIVE\'')
  expect(String(calls[0][0])).toContain('FOR SHARE OF project')
  expect(String(calls[1][0])).toContain('attempt.excluded_at IS NULL')
  expect(String(calls[1][0])).toContain("participant.status IN ('ACTIVE','REVOKED')")
  expect(String(calls[1][0])).toContain('consent.accepted AND consent.consent_version=publication.consent_version')
  expect(mock.child).toHaveBeenCalledWith(mock.tx, expect.objectContaining({
    projectId: 'project', waveId: 'wave', attemptId: 'private-attempt', publicationId: 'publication',
    references: [childReference],
  }))
  expect(mock.tx.surveyEvent.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ action: 'RESEARCH_EXPORT_DOWNLOADED',
      metadata: expect.objectContaining({ exportHash: page.exportHash, rowCount: 2 }) }),
  })
})

it('enforces the requested safe offset without losing the raw zero-versus-null distinction', async () => {
  setupRow()
  const page = await readCognitiveAbilitySurveyResearchPage(req, { ...source, offset: 1 })
  expect(page.rows).toMatchObject([{ itemId: 'item-2', rawPoints: null }])
  expect(page.nextOffset).toBeNull()
  expect(mock.tx.surveyEvent.create).toHaveBeenCalledTimes(1)
})

it('returns a client error past the last authorized row without recording a download', async () => {
  setupRow()
  await expect(readCognitiveAbilitySurveyResearchPage(req, { ...source, offset: 3 })).rejects.toMatchObject({ statusCode: 400 })
  expect(mock.tx.surveyEvent.create).not.toHaveBeenCalled()
})

it.each(['missing grant', 'different tenant', 'withdrawn final'])('denies %s without accessing decrypted evidence', async (reason) => {
  if (reason !== 'missing grant') mock.tx.$queryRaw.mockResolvedValueOnce([{ revision: 3 }])
  mock.tx.$queryRaw.mockResolvedValueOnce([])
  await expect(readCognitiveAbilitySurveyResearchPage(req, source)).rejects.toMatchObject({ statusCode: 404 })
  expect(mock.decode).not.toHaveBeenCalled()
  expect(mock.child).not.toHaveBeenCalled()
  expect(mock.tx.surveyEvent.create).not.toHaveBeenCalled()
})

it('requires positive MFA before any project read', async () => {
  mock.mfa.mockImplementation(() => { throw Error('MFA_REQUIRED') })
  await expect(readCognitiveAbilitySurveyResearchPage(req, source)).rejects.toThrow('MFA_REQUIRED')
  expect(mock.tx.$queryRaw).not.toHaveBeenCalled()
})

it.each([
  { sourceProvenance: null },
  { consentVersion: 8 },
  { corruptHash: true },
  { slotDefinition: { ...compiledDefinition, sessionSnapshot: { ...compiledDefinition.sessionSnapshot, cognitiveAbilityBinding: null } } },
  { evidence: { ...defaultEvidence, responseOrdinals: [{ sequenceIndex: 0, ordinal: 3 }] } },
])('fails closed on absent, conflicting, or tampered frozen evidence %#', async options => {
  setupRow(options)
  await expect(readCognitiveAbilitySurveyResearchPage(req, source)).rejects.toMatchObject({ statusCode: 404 })
  expect(mock.tx.surveyEvent.create).not.toHaveBeenCalled()
})


it('retains the original formal index for a signed strict item subset',async()=>{
  const subset = freezeCognitiveAbilityTaskFacts({
    ...facts.facts, sequenceMode:'AUTHORIZED_SUBSET', trials:[facts.facts.trials[1]],
  })
  setupRow({
    sourceProvenance:{cognitiveAbilityResearchExport:{
      ...provenance.cognitiveAbilityResearchExport,allowedItemIds:['item-2'],responseItemIds:[],
    }},
    evidence:{schemaVersion:1,taskFacts:subset,responseOrdinals:[]},
  })
  const page = await readCognitiveAbilitySurveyResearchPage(req,source)
  expect(page.rows).toMatchObject([{itemId:'item-2',sequenceIndex:1,responseOrdinal:null,rawPoints:null}])
})

it('rejects a parent research copy that disagrees with the verified native child ledger', async()=>{
  setupRow()
  mock.proof.mockReturnValue({...defaultEvidence,responseOrdinals:[]})
  await expect(readCognitiveAbilitySurveyResearchPage(req,source)).rejects.toMatchObject({statusCode:404})
  expect(mock.tx.surveyEvent.create).not.toHaveBeenCalled()
})
