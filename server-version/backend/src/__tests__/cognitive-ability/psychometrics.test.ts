import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { seededRandom } from '../../modules/cognitive/randomization-primitives'
import {
  cognitiveAbilityFormDigest, freezeCognitiveAbilityBinding, type CognitiveAbilityVersionRef,
} from '../../modules/cognitive-ability/contract/freeze'
import { cognitiveAbilityDomains, type CognitiveAbilityTaskId } from '../../modules/cognitive-ability/contract/manifest'
import { scoreApprovedComposite, scoreApprovedIndicator } from '../../modules/cognitive-ability/psychometrics/approved-scoring'
import {
  describeCtt, fitCalibrationCandidate, type CalibrationStudy,
} from '../../modules/cognitive-ability/psychometrics/calibration-study'
import { describeParallelFormAgreement, estimateStockingLordLink } from '../../modules/cognitive-ability/psychometrics/equating'
import { estimateGradedResponseEap } from '../../modules/cognitive-ability/psychometrics/graded-response'
import { estimate2plEap, probability2pl, type TwoPlItem } from '../../modules/cognitive-ability/psychometrics/irt'
import {
  cognitiveAbilityNormSource, scientificReviewSigningBytes, verifyCalibrationRelease, verifyCompositeRelease, verifyNormRelease,
  type NormIndicatorId, type TrustedScientificReviewer,
} from '../../modules/cognitive-ability/psychometrics/releases'
import { runShadowCat, shadowParameterDigest, simulateShadowCat } from '../../modules/cognitive-ability/psychometrics/shadow-cat'
import { runCognitiveAbilityScience } from '../../scripts/cognitive-ability-science'

const calibrationItems = (count: number, b = 0, a = 1): TwoPlItem[] => Array.from({ length: count }, (_, index) => ({
  itemId: `item-${index}`, familyId: `family-${index}`, contentGroup: `F${index % 4}`, a, b,
}))

describe('binary IRT and shadow CAT', () => {
  it('uses the specified normal-prior grid and returns posterior standard deviation', () => {
    const items = calibrationItems(2)
    const single = estimate2plEap(items, [{ itemId: 'item-0', response: 1 }, { itemId: 'item-1', response: null }])
    expect(single.theta).toBeCloseTo(0.41303056, 7)
    expect(single.se).toBeCloseTo(0.91018269, 7)
    expect(single.answered).toBe(1)
    const symmetric = estimate2plEap(items, [{ itemId: 'item-0', response: 1 }, { itemId: 'item-1', response: 0 }])
    expect(symmetric.theta).toBeCloseTo(0, 12)
    expect(symmetric.se).toBeLessThan(1)
  })

  it('keeps true incorrect outcomes, missingness and a bounded posterior distinct', () => {
    const items = calibrationItems(24, 3.9, 4)
    expect(estimate2plEap(items, [{ itemId: 'item-0', response: null }])).toEqual({
      answered: 0, theta: null, se: null, outsideRange: false,
    })
    expect(estimate2plEap(items, [{ itemId: 'item-0', response: 0 }]).answered).toBe(1)
    expect(estimate2plEap(items, items.map(item => ({ itemId: item.itemId, response: 1 })))).toMatchObject({
      answered: 24, outsideRange: true,
    })
    expect(() => estimate2plEap(items, [{ itemId: 'foreign', response: 1 }])).toThrow('UNKNOWN_CALIBRATED_ITEM')
    expect(() => estimate2plEap(items, [{ itemId: 'item-0', response: 1 }, { itemId: 'item-0', response: null }]))
      .toThrow('DUPLICATE_TRIAL_ITEM')
  })

  it('rejects nonpositive and nonfinite item parameters and duplicate item IDs', () => {
    const [item] = calibrationItems(1)
    expect(() => estimate2plEap([{ ...item, a: 0 }], [])).toThrow('INVALID_ITEM_PARAMETER')
    expect(() => estimate2plEap([{ ...item, b: Infinity }], [])).toThrow('INVALID_ITEM_PARAMETER')
    expect(() => estimate2plEap([item, item], [])).toThrow('DUPLICATE_CALIBRATION_ITEM')
  })

  it('scores ordered rubric categories and rejects reversed thresholds or illegal categories', () => {
    const item = { itemId: 'rubric-1', familyId: 'family-1', contentGroup: 'rubric', a: 1.4, thresholds: [-0.5, 0.5] }
    const middle = estimateGradedResponseEap([item], [{ itemId: item.itemId, category: 1 }])
    const low = estimateGradedResponseEap([item], [{ itemId: item.itemId, category: 0 }])
    const high = estimateGradedResponseEap([item], [{ itemId: item.itemId, category: 2 }])
    expect(middle.theta).toBeCloseTo(0, 12)
    expect(low.theta).toBeLessThan(0)
    expect(high.theta).toBeCloseTo(-low.theta!, 12)
    expect(() => estimateGradedResponseEap([{ ...item, thresholds: [0.5, -0.5] }], []))
      .toThrow('INVALID_ORDERED_THRESHOLDS')
    expect(() => estimateGradedResponseEap([item], [{ itemId: item.itemId, category: 3 }]))
      .toThrow('INVALID_RUBRIC_CATEGORY')
  })

  const frozenIdentity = {
    bankVersion: { key: 'bank', version: '1.0.0', sha256: '1'.repeat(64) },
    calibrationVersion: { key: 'calibration', version: '1.0.0', sha256: '2'.repeat(64) },
    mode: 'choice' as const,
  }
  const bank = { ...frozenIdentity, items: calibrationItems(60, 0, 2.4) }
  const expectedIdentity = { ...frozenIdentity, parameterSha256: shadowParameterDigest(bank.items) }
  const policy = { ageBand: 'A1' as const, minimumByGroup: { F0: 2, F1: 2, F2: 2, F3: 2 } }

  it('replays deterministically and honors minimum answers, family exclusion, and required content', () => {
    const replay = () => {
      let position = 0
      return runShadowCat({ bank, expectedIdentity, policy, seed: 'replay', responseFor: () => position++ % 2 === 0 ? 1 : 0 })
    }
    const result = replay()
    expect(result).toEqual(replay())
    expect(result).toMatchObject({ stopReason: 'PRECISION', blueprintMet: true })
    expect(result.estimate.answered).toBeGreaterThanOrEqual(18)
    expect(result.estimate.se).toBeLessThanOrEqual(0.35)
    expect(new Set(result.administeredIds).size).toBe(result.administeredIds.length)
    expect(result.administeredIds.filter(id => Number(id.split('-')[1]) % 4 === 3).length).toBeGreaterThanOrEqual(2)
  })

  it('stops on changed version, missing fixed-form history, exhausted candidates or outside range', () => {
    const pick = () => { throw new Error('Replay must not request a response') }
    const base = { bank, expectedIdentity, policy, seed: 'replay' }
    expect(runShadowCat({ ...base, expectedIdentity: { ...expectedIdentity,
      bankVersion: { ...expectedIdentity.bankVersion, sha256: '3'.repeat(64) } }, responseFor: pick }).stopReason)
      .toBe('BANK_MISMATCH')
    expect(runShadowCat({ ...base, expectedIdentity: { ...expectedIdentity,
      calibrationVersion: { ...expectedIdentity.calibrationVersion, sha256: '4'.repeat(64) } }, responseFor: pick }).stopReason)
      .toBe('BANK_MISMATCH')
    expect(runShadowCat({ ...base, responseFor: () => undefined }).stopReason).toBe('MISSING_SHADOW_RESPONSE')
    const tampered = [{ ...bank.items[0], b: 1 }, ...bank.items.slice(1)]
    expect(runShadowCat({ ...base, bank: { ...bank, items: tampered }, responseFor: pick }).stopReason).toBe('BANK_MISMATCH')
    const truncated = bank.items.slice(0, 5), tail = calibrationItems(40, 3.9, 4)
    expect(runShadowCat({ ...base, bank: { ...bank, items: truncated },
      expectedIdentity: { ...expectedIdentity, parameterSha256: shadowParameterDigest(truncated) }, responseFor: pick }).stopReason)
      .toBe('INSUFFICIENT_CANDIDATES')
    expect(runShadowCat({ ...base, bank: { ...bank, items: tail },
      expectedIdentity: { ...expectedIdentity, parameterSha256: shadowParameterDigest(tail) }, responseFor: () => 1 }).stopReason)
      .toBe('OUTSIDE_RANGE')
  })

  it('uses the preschool stopping envelope and tags synthetic metrics as simulation only', () => {
    const preschoolPolicy = { ...policy, ageBand: 'A0' as const }
    const run = () => simulateShadowCat({ bank, policy: preschoolPolicy, seed: 'simulation', abilityGrid: [-2, 0, 2], replicationsPerCell: 6 })
    const result = run()
    expect(result).toEqual(run())
    expect(result.purpose).toBe('SHADOW_CAT_SIMULATION_ONLY')
    expect(result.identity).toEqual(expectedIdentity)
    for (const value of result.cells) {
      expect(value).toMatchObject({ cases: 6, scored: 6, contentCompliance: 1 })
      expect(value.meanItems).toBeGreaterThanOrEqual(12)
      expect(value.meanItems).toBeLessThanOrEqual(20)
      expect(value.coverage95).toBeGreaterThanOrEqual(0)
    }
    expect(result.itemExposure.every(value => value.target === 0.20)).toBe(true)
    expect(result.familyExposure.every(value => value.target === 0.25)).toBe(true)
  })
})

describe('offline CTT and 2PL study', () => {
  const known = calibrationItems(5).map((item, index) => ({ ...item, b: index - 2, a: 1.4 }))
  const random = seededRandom('synthetic-calibration', 'psychometrics-test')
  const study: CalibrationStudy = {
    studyId: 'synthetic', bankVersion: '1.0.0', mode: 'choice',
    items: known.map(({ itemId, familyId, contentGroup }) => ({ itemId, familyId, contentGroup })),
    attempts: Array.from({ length: 240 }, (_, subject) => {
      const theta = (subject % 21 - 10) / 5
      return {
        subjectId: `test-${subject}`, siteId: `site-${subject % 5}`, formId: 'A',
        trials: known.map(item => ({ itemId: item.itemId, response: random() < probability2pl(item, theta) ? 1 : 0 })),
      }
    }),
  }

  it('counts misses separately and computes corrected item-total correlation only on comparable forms', () => {
    const [first, second] = study.items
    const observations: CalibrationStudy = {
      ...study, items: [first, second],
      attempts: [[0, 0], [0, 0], [1, 1], [1, 1], [null, 1]].map(([a, b], index) => ({
        subjectId: `test-${index}`, siteId: 'synthetic', formId: 'A',
        trials: [{ itemId: first.itemId, response: a as 0 | 1 | null }, { itemId: second.itemId, response: b as 0 | 1 }],
      })),
    }
    const out = describeCtt(observations)
    expect(out.forms[0].items).toMatchObject([
      { correct: 2, answered: 4, administered: 5, p: 0.5, missingRate: 0.2, correctedItemTotal: 1, itemTotalN: 4 },
      { correct: 3, answered: 5, administered: 5, p: 0.6, missingRate: 0, correctedItemTotal: 1, itemTotalN: 4 },
    ])
    expect(() => describeCtt({ ...observations, attempts: [...observations.attempts, observations.attempts[0]] }))
      .toThrow('CALIBRATION_REQUIRES_DISTINCT_SUBJECTS')
  })

  it('fits offline candidate parameters and splits sites before any estimation', () => {
    const out = fitCalibrationCandidate({
      study, model: '2PL', calibrationVersion: '1.0.0', splitSeed: 'preregistered-test-seed', maxIterations: 20,
    })
    expect(out.purpose).toBe('UNAPPROVED_CALIBRATION_CANDIDATE')
    expect(out.cohorts.calibration.sites).toBe(3)
    expect(out.cohorts.tune.sites).toBe(1)
    expect(out.cohorts.holdout.sites).toBe(1)
    expect(out.cohorts.holdout.marginalLogLikelihood).toBeLessThan(0)
    expect(out.items[0].b).toBeLessThan(out.items[4].b)
    expect(out.items.every(item => Number.isFinite(item.a) && item.a > 0 && Number.isFinite(item.b))).toBe(true)
    expect(out.itemSupport.every(item => item.validResponses === 240 && !item.meets250Target)).toBe(true)
    expect(out.itemSupport[0]).toMatchObject({ calibrationResponses: 144, tuningResponses: 48, heldOutResponses: 48 })
    expect(verifyCalibrationRelease(out, new Map())).toBeNull()
  })
})

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const trustedReviewers = new Map<string, TrustedScientificReviewer>([
  ['test-reviewer', { publicKey, allowedKinds: ['CALIBRATION', 'NORM', 'COMPOSITE'] }],
])
const signArtifact = (payload: unknown) => ({
  reviewerKeyId: 'test-reviewer',
  signature: sign(null, scientificReviewSigningBytes(payload), privateKey).toString('base64url'),
  payload,
})
const digest = (value: string) => canonicalHash(value)
const ref = (key: string): CognitiveAbilityVersionRef => ({ key, version: '1.0.0', sha256: digest(key) })
const provenance = {
  source: 'LOCAL_OBSERVED',
  preregistrationHash: digest('test preregistration'),
  datasetHash: digest('test dataset'),
  studyApprovalHash: digest('test study'),
  independentValidationHash: digest('test independent validation'),
  rightsEvidenceHash: digest('test rights'),
  methodReviewHash: digest('test method'),
  sampleN: 500,
  minimumSampleN: 400,
  reviewedAt: '2026-11-01T00:00:00.000Z',
}
const scope = {
  productId: 'ECAB', batteryVersion: '1.0.0', ageBand: 'A1',
  minAgeMonthsInclusive: 72, maxAgeMonthsExclusive: 108, deviceMode: 'DESKTOP', assessorMode: 'EXAMINER',
  setting: 'INDIVIDUAL', locale: 'zh-CN', entryType: 'SCHOOL',
}
const versions = (kind: string) => ({ key: kind, version: '1.0.0', schemaVersion: 1, provenance })
const aggregateInputHash = digest('canonical-report-authority-fixture')

function binding(
  taskId: CognitiveAbilityTaskId, normVersion: CognitiveAbilityVersionRef | null, compositeVersion: CognitiveAbilityVersionRef | null,
  calibrationVersion: CognitiveAbilityVersionRef | null = null, overrides: Record<string, unknown> = {},
) {
  const form = {
    bankVersion: ref(`${taskId}-bank`),
    practiceItemIds: ['practice'],
    itemIds: calibrationItems(5).map(item => item.itemId),
    permutation: [0, 1, 2, 3, 4],
    optionsPermutation: [],
  }
  return freezeCognitiveAbilityBinding({
    ...form,
    productId: taskId.startsWith('R') ? 'ENMR' : 'ECAB',
    batteryVersion: '1.0.0', taskId, ageBand: 'A1', ageMonths: 84, entryType: 'SCHOOL',
    assignedConfigIdentity: {
      configId: taskId, testType: taskId === 'T12' ? 'ecab_auditorydigitpair' : taskId, configVersion: '1.0.0', engineVersion: '1.0.0', scoringVersion: '1.0.0',
      reportVersion: '1.0.0', profile: 'research',
    },
    formVersion: { ...ref(`${taskId}-form`), sha256: cognitiveAbilityFormDigest(form) },
    protocolVersion: ref(`cognitive/${taskId}/protocol`), rightsVersion: ref(`${taskId}-rights`),
    rubricVersion: null, calibrationVersion, normVersion, compositeVersion, reportVersion: ref('report'),
    deviceMode: 'DESKTOP', assessorMode: 'EXAMINER', locale: 'zh-CN', consentVersion: 'test', permissionHash: digest('permissions'),
    ...overrides,
  })
}

describe('scope-bound scientific approvals and composite scores', () => {
  const indicators: Record<string, CognitiveAbilityTaskId[]> = {
    T01: ['T01'], T02: ['T02'], T05: ['T05'], T06: ['T06'], T07: ['T07'], T08: ['T08'],
    T12_T13: ['T12'], T17: ['T17'], T19: ['T19'], T20: ['T20'],
  }
  const normPayload = {
    ...versions('ecab-norm'), scope, kind: 'NORM',
    indicators: Object.entries(indicators).map(([indicatorId, tasks]) => ({
      indicatorId, sources: tasks.map(task => cognitiveAbilityNormSource(binding(task, null, null))),
      calibrationVersion: null, interpolation: 'none', reliability: 0.84,
      ...(indicatorId === 'T12_T13' ? {
        scoreType: 'paired_raw', formTrialCounts: { forward: 2, backward: 3 },
        mapping: [{ forwardScore: 0, backwardScore: 0, z: 0.4, percentile: { lower: 50, upper: 52 } },
          { forwardScore: 2, backwardScore: 3, z: 0.8, percentile: { lower: 70, upper: 72 } }],
      } : {
        scoreType: 'raw', mapping: [{ sourceScore: 0, z: 0.4, percentile: { lower: 50, upper: 52 } },
          { sourceScore: 8, z: 0.8, percentile: { lower: 70, upper: 72 } }],
      }),
    })),
  }
  const norm = verifyNormRelease(signArtifact(normPayload), trustedReviewers)!
  const normalization = { mean: 0.1, sd: 0.5, reliability: 0.84, percentileTable: [] }
  const compositePayload = {
    ...versions('ecab-composite'), scope, kind: 'COMPOSITE', normVersion: norm.ref,
    domains: Object.fromEntries(cognitiveAbilityDomains.map(domain => [domain, normalization])),
    general: { ...normalization, mean: 0, sd: 1 },
  }
  const composite = verifyCompositeRelease(signArtifact(compositePayload), trustedReviewers)!

  function score(indicatorId: NormIndicatorId, n: number | null, overrides = {}) {
    const bindings = indicators[indicatorId].map(task => binding(task, norm.ref, composite.ref))
    return scoreApprovedIndicator({
      indicatorId, bindings, setting: 'INDIVIDUAL', quality: 'VALID', aggregateInputHash,
      measurement: indicatorId === 'T12_T13' ? {
        type: 'paired_raw', forward: { score: n === 8 ? 2 : n, validItems: 2 }, backward: { score: n === 8 ? 3 : n, validItems: 3 },
      } : { type: 'raw', score: n, validItems: 5 }, norm, ...overrides,
    })
  }

  it('requires an authorized signature and rejects tampered, synthetic or malformed evidence', () => {
    expect(norm).not.toBeNull()
    expect(composite).not.toBeNull()
    expect(verifyNormRelease(signArtifact(normPayload), new Map())).toBeNull()
    const original = signArtifact(normPayload)
    expect(verifyNormRelease({ ...original, payload: { ...normPayload, key: 'tampered' } }, trustedReviewers)).toBeNull()
    expect(verifyNormRelease(signArtifact({
      ...normPayload, provenance: { ...provenance, source: 'SIMULATED' },
    }), trustedReviewers)).toBeNull()
    expect(verifyNormRelease(signArtifact({
      ...normPayload, scope: { ...scope, minAgeMonthsInclusive: 48 },
    }), trustedReviewers)).toBeNull()
    expect(verifyNormRelease(signArtifact({
      ...normPayload, provenance: { ...provenance, sampleN: 10 },
    }), trustedReviewers)).toBeNull()
    expect(verifyNormRelease(signArtifact({
      ...normPayload, indicators: [{ ...normPayload.indicators[0], sources: [] }],
    }), trustedReviewers)).toBeNull()
    expect(Object.isFrozen(norm.payload.indicators[0].mapping)).toBe(true)
  })

  it('preserves raw zero, suppresses unapproved or incompatible references, and never fills missing scores', () => {
    expect(score('T01', 0)).toMatchObject({ status: 'AVAILABLE', z: 0.4, standardScore: 106, percentile: { lower: 50, upper: 52 } })
    expect(score('T01', 0).interval95?.lower).toBeCloseTo(94.24)
    expect(score('T01', 9)).toMatchObject({ status: 'OUTSIDE_RANGE', standardScore: null })
    for (const result of [
      score('T01', null),
      score('T01', 0, { measurement: { type: 'raw', score: 0, validItems: 3 } }),
      score('T01', 0, { measurement: { type: 'raw', score: 0, validItems: 6 } }),
      score('T01', 0, { measurement: { type: 'raw', score: 0, validItems: 4.5 } }),
      score('T01', 0, { norm: null }), score('T01', 0, { norm: { ...norm } }),
      score('T01', 0, { quality: 'PENDING_RATING' }), score('T01', 0, { setting: 'GROUP' }),
      score('T01', 0, { bindings: [binding('T01', norm.ref, composite.ref, null, { deviceMode: 'TABLET' })] }),
      score('T01', 0, { bindings: [binding('T01', { ...norm.ref, sha256: digest('other norm') }, composite.ref)] }),
    ]) {
      expect(result).toMatchObject({ status: 'REFERENCE_UNAVAILABLE', referenceMode: 'none', z: null, standardScore: null, percentile: null })
    }
  })

  it('requires the exact paired auditory form and independently sufficient valid forward/backward trials', () => {
    const paired = normPayload.indicators.find(indicator => indicator.indicatorId === 'T12_T13')!
    const incompatible = { ...normPayload, indicators: [{
      ...paired, sources: [cognitiveAbilityNormSource(binding('T12', null, null)),
        cognitiveAbilityNormSource(binding('T13', null, null))],
    }] }
    expect(verifyNormRelease(signArtifact(incompatible), trustedReviewers)).toBeNull()
    expect(score('T12_T13', 0).z).toBe(0.4)
    expect(score('T12_T13', 8).z).toBe(0.8)
    expect(score('T12_T13', 0, {
      measurement: { type: 'paired_raw', forward: { score: 0, validItems: 1 }, backward: { score: 0, validItems: 3 } },
    }).referenceMode).toBe('none')
    expect(score('T12_T13', 0, {
      measurement: { type: 'raw', score: 0, validItems: 5 },
    }).referenceMode).toBe('none')
  })

  it('matches the composite golden and requires both matching indicators and every approved domain for g', () => {
    const rows = Object.keys(indicators).map((id, index) => score(id as NormIndicatorId, index % 2 === 0 ? 0 : 8))
    const supplied = { aggregateInputHash, batteryForm: 'CORE' as const, indicators: rows, composite }
    const full = scoreApprovedComposite(supplied)
    expect(full.domains.Gc.z).toBeCloseTo(1)
    expect(full.domains.Gwm.z).toBeCloseTo(1)
    expect(full.general.standardScore).toBeCloseTo(115)
    expect(scoreApprovedComposite({ ...supplied, indicators: rows.slice(1) }).domains.Gc.status).toBe('INCOMPLETE_DOMAIN')
    expect(scoreApprovedComposite({ ...supplied, indicators: [rows[0], ...rows] }).general.z).toBeNull()
    expect(scoreApprovedComposite({ ...supplied, indicators: [{ ...rows[0] }, ...rows.slice(1)] }).general.z).toBeNull()
    expect(scoreApprovedComposite({ ...supplied, batteryForm: 'SHORT' }).general.referenceMode).toBe('none')
    expect(scoreApprovedComposite({ ...supplied, aggregateInputHash: digest('other authority') }).general.z).toBeNull()
  })

  it('binds ENMR posterior scoring to its exact bank, form, response mode, and calibration version', () => {
    const base = binding('R01', null, null)
    const enmrScope = { ...scope, productId: 'ENMR' }
    const calibrationPayload = {
      ...versions('enmr-calibration'), scope: enmrScope, kind: 'CALIBRATION', taskId: 'R01', mode: 'choice', model: '2PL',
      bankVersion: base.bankVersion, protocolVersion: base.protocolVersion, rightsVersion: base.rightsVersion,
      items: calibrationItems(5).map(item => ({ ...item, support: {
        minimumDistinctResponses: 250, minimumHoldoutResponses: 25,
        calibrationResponses: 200, tuningResponses: 50, heldOutResponses: 80,
      } })),
    }
    const calibration = verifyCalibrationRelease(signArtifact(calibrationPayload), trustedReviewers)!
    expect(verifyCalibrationRelease(signArtifact({ ...calibrationPayload, mode: 'constructed' }), trustedReviewers)).toBeNull()
    for (const sampleChange of [{ heldOutResponses: 2 }, { calibrationResponses: 480 }, { minimumDistinctResponses: 400 }]) {
      expect(verifyCalibrationRelease(signArtifact({ ...calibrationPayload, items: calibrationPayload.items.map(item =>
        ({ ...item, support: { ...item.support, ...sampleChange } })) }), trustedReviewers)).toBeNull()
    }
    const thetaNorm = verifyNormRelease(signArtifact({
      ...versions('enmr-norm'), scope: enmrScope, kind: 'NORM', indicators: [
        {
          indicatorId: 'R01', scoreType: 'theta', interpolation: 'linear', sources: [cognitiveAbilityNormSource(base)],
          calibrationVersion: calibration.ref, reliability: null,
          mapping: [{ sourceScore: -4, z: -4, percentile: null }, { sourceScore: 4, z: 4, percentile: null }],
        },
      ],
    }), trustedReviewers)!
    const trials = calibrationItems(5).map((item, index) => ({ itemId: item.itemId, response: (index % 2) as 0 | 1 }))
    const input = {
      indicatorId: 'R01' as const, aggregateInputHash, bindings: [binding('R01', thetaNorm.ref, null, calibration.ref)],
      setting: 'INDIVIDUAL' as const, quality: 'VALID' as const,
      measurement: { type: 'binary_trials' as const, trials }, norm: thetaNorm, calibration,
    }
    expect(scoreApprovedIndicator(input)).toMatchObject({ status: 'AVAILABLE', referenceMode: 'approved_local_norm', interval95: null })
    expect(scoreApprovedIndicator(input).posteriorSE).toBeGreaterThan(0)
    expect(scoreApprovedIndicator({ ...input, calibration: null }).referenceMode).toBe('none')
    expect(scoreApprovedIndicator({
      ...input, measurement: { type: 'binary_trials', trials: trials.map((row, index) => ({ ...row, response: index < 3 ? null : row.response })) },
    }).referenceMode).toBe('none')
  })
})


describe('linked-form research diagnostics', () => {
  it('recovers a fixed 2PL scale link across independent anchor families and rejects mixed modes', () => {
    const reference = calibrationItems(4).map((item, index) => ({ ...item, a: 0.5 + index * 0.4, b: -1.5 + index }))
    const anchors = reference.map(item => ({
      anchorId: item.itemId, stimulusHash: digest(item.itemId), reference: item,
      candidate: { ...item, a: 1.5 * item.a, b: (item.b - 0.5) / 1.5 },
    }))
    const options = { anchors, studyHash: digest('test linking data'), referenceMode: 'choice' as const }
    const out = estimateStockingLordLink({ ...options, candidateMode: 'choice' })
    expect(out).toMatchObject({ purpose: 'UNAPPROVED_EQUATING_CANDIDATE', anchorCount: 4, atSearchBoundary: false })
    expect(out.transform.slope).toBeCloseTo(1.5)
    expect(out.transform.intercept).toBeCloseTo(0.5)
    expect(out.tccRmse).toBeLessThan(0.001)
    expect(out.beforeLinkRmse).toBeGreaterThan(0.1)
    expect(() => estimateStockingLordLink({ ...options, candidateMode: 'constructed' })).toThrow('INVALID_LINK_STUDY')
  })

  it('reports paired agreement and excludes missing response pairs without changing them to zero', () => {
    const result = describeParallelFormAgreement([
      { subjectKey: 'a', formA: 0, formB: 1 }, { subjectKey: 'b', formA: 1, formB: 2 },
      { subjectKey: 'c', formA: 2, formB: 3 }, { subjectKey: 'd', formA: null, formB: 1 },
    ])
    expect(result).toEqual({
      n: 3, excluded: 1, correlation: 1, meanDifference: 1,
      blandAltman95: { lower: 1, upper: 1 }, withinPersonSem: 0,
    })
  })
})

describe('offline science commands', () => {
  it('requires dataset authorization, writes audited CTT privately and rejects overwriting output', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'cognitive-ability-science-'))
    try {
      const dataset = {
        studyId: 'synthetic-cli', bankVersion: '1.0.0', mode: 'choice',
        items: [{ itemId: 't0', familyId: 'f0', contentGroup: 'F1' }],
        attempts: [{ subjectId: 'test-1', siteId: 'site-1', formId: 'A', trials: [{ itemId: 't0', response: 0 }] }],
      }
      const actor = { keyId: 'test-reviewer', allowedKinds: ['STUDY_INPUT'], publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }) }
      const approved = {
        schemaVersion: 1, kind: 'STUDY_INPUT', datasetHash: canonicalHash(dataset),
        ethicsApprovalHash: digest('ethics'), permissionReviewHash: digest('permission'),
        preregistrationHash: digest('design'), reviewedAt: '2026-11-01T00:00:00Z',
      }
      const fitDesign = { calibrationVersion: '1.0.0', splitSeed: 'split', model: '2PL', maxIterations: 20 }
      const signature = sign(null, scientificReviewSigningBytes({ studyApproval: approved, fitDesign }), privateKey).toString('base64url')
      const input = { study: dataset, fitDesign, studyApproval: approved, signature, reviewerKeyId: 'test-reviewer' }
      const source = join(directory, 'source.json'), reviewers = join(directory, 'reviewers.json'), output = join(directory, 'ctt.json')
      await writeFile(reviewers, JSON.stringify([actor]))
      await writeFile(source, JSON.stringify({ ...input, study: { ...dataset, studyId: 'tampered' } }))
      await expect(runCognitiveAbilityScience(['ctt', source, reviewers, output])).rejects.toThrow('STUDY_CONTENT_MISMATCH')
      await writeFile(source, JSON.stringify(input))
      await runCognitiveAbilityScience(['ctt', source, reviewers, output])
      const readback = JSON.parse(await readFile(output, 'utf8'))
      expect(readback).toMatchObject({
        operation: 'ctt', artifactHash: canonicalHash(readback.artifact), artifact: { purpose: 'CTT_DESCRIPTIVE_REVIEW' },
      })
      expect(JSON.stringify(readback)).not.toContain('test-1')
      expect((await stat(output)).mode & 0o777).toBe(0o600)
      await expect(runCognitiveAbilityScience(['ctt', source, reviewers, output])).rejects.toMatchObject({ code: 'EEXIST' })
      expect(JSON.parse(await readFile(output, 'utf8'))).toEqual(readback)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
