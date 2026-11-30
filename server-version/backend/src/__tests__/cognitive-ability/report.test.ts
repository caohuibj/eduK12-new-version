import { describe, expect, it, vi } from 'vitest'
import { freezeCognitiveAbilityTaskFacts, applyCognitiveAbilityRatings } from '../../modules/cognitive-ability/report/facts'
import { exportCognitiveAbilityResearchPage } from '../../modules/cognitive-ability/report/research-export'
import { projectCognitiveAbilityGroup, projectCognitiveAbilityReport } from '../../modules/cognitive-ability/report/projection'

const bindingHash = 'a'.repeat(64)
const original = freezeCognitiveAbilityTaskFacts({
  taskId: 'T01', attemptId: 'A-1', bindingHash, sourceResultHash: 'b'.repeat(64), metricDirection: 'higher',
  unit: 'points', activeDurationMs: null,
  trials: [
    { itemId: 'I1', familyId: 'F1', stimulusHash: 'a'.repeat(64), phase: 'formal', sequenceIndex: 0,
      presentedAtMonotonic: 1, exposureMs: null, responseMs: 9, itemStatus: 'VALID',
      validityReason: null, rawPoints: 0, maxPoints: 2, qualityFlags: [] },
    { itemId: 'I2', familyId: 'F2', stimulusHash: 'b'.repeat(64), phase: 'formal', sequenceIndex: 1,
      presentedAtMonotonic: 11, exposureMs: null, responseMs: 9, itemStatus: 'PENDING_RATING',
      validityReason: 'RATING_PENDING', rawPoints: null, maxPoints: 2, qualityFlags: [] },
    { itemId: 'I3', familyId: 'F3', stimulusHash: 'c'.repeat(64), phase: 'formal', sequenceIndex: 2,
      presentedAtMonotonic: null, exposureMs: null, responseMs: null, itemStatus: 'NOT_PRESENTED',
      validityReason: 'NOT_REACHED', rawPoints: null, maxPoints: 2, qualityFlags: [] },
  ],
})
const context = {
  productId: 'ECAB' as const, ageBand: 'A1' as const, reportVersion: '1.0.0', protocolVersion: '1.0.0',
  mode: 'EXAMINER', expectedTaskIds: ['T01', 'T02'] as const,
}
const access = {
  audience: 'parent' as const, attemptId: 'A-1', authorizedAttemptId: 'A-1', allowedBindingHashes: new Set([bindingHash]),
}

describe('ECAB descriptive reports', () => {
  it('withholds pending scores, leaves missing tasks visible, and carries no private trial data', () => {
    const report = projectCognitiveAbilityReport({ context, access, evidence: [original] })
    expect(report).toMatchObject({ complete: false, referenceMode: 'none', iq: null, composite: null, percentile: null })
    expect(report.tasks[0]).toMatchObject({ state: 'pending_rating', numerator: null, denominator: null, limited: true })
    expect(report.tasks[1]).toMatchObject({ state: 'not_available' })
    expect(JSON.stringify(report)).not.toMatch(/stimulusHash|protocolVersion|responseTime|bindingHash/)
  })

  it('preserves a valid zero and derives review without editing original facts', () => {
    const reviewed = applyCognitiveAbilityRatings(original, {
      schemaVersion: 1, originalFactsHash: original.factsHash, reviewedResultHash: 'c'.repeat(64),
      ratings: [{ sequenceIndex: 1, points: 0 }],
    })
    const report = projectCognitiveAbilityReport({ context, access, evidence: [reviewed] })
    expect(report.tasks[0]).toMatchObject({ numerator: 0, denominator: 4, accuracy: 0, validTrials: 2, limited: true })
    expect(original.facts.trials[1]).toMatchObject({ itemStatus: 'PENDING_RATING', rawPoints: null })
  })

  it('rejects replay onto a different report or ratings artifact', () => {
    expect(() => projectCognitiveAbilityReport({ context, access: { ...access, authorizedAttemptId: 'A-2' },
      evidence: [original] })).toThrow('REPORT_NOT_FOUND')
    expect(() => projectCognitiveAbilityReport({ context, access, evidence: [original, original] }))
      .toThrow('REPORT_TASK_IDENTITY_MISMATCH')
    expect(() => applyCognitiveAbilityRatings(original, {
      schemaVersion: 1, originalFactsHash: 'd'.repeat(64), reviewedResultHash: 'c'.repeat(64),
      ratings: [{ sequenceIndex: 1, points: 1 }],
    })).toThrow('RATING_SOURCE_MISMATCH')
  })

  it('suppresses small groups and rejects duplicated subjects', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({
      subjectKey: String(i), taskId: 'T07' as const, numerator: i % 2, denominator: 2,
    }))
    expect(projectCognitiveAbilityGroup(rows.slice(1))).toEqual([])
    expect(projectCognitiveAbilityGroup(rows)).toEqual([{ taskId: 'T07', count: 10, meanProportion: 0.25 }])
    expect(() => projectCognitiveAbilityGroup([...rows, rows[0]])).toThrow('GROUP_DUPLICATE_SUBJECT')
  })
})

it('exports only consented and permitted evidence and acknowledges its audit before disclosure', async () => {
  const recordAudit = vi.fn(async () => {})
  const evidence = {
    projectId: 'P-1', subjectKey: 'private-subject', attemptKey: 'A-1', productId: 'ECAB' as const,
    ageBand: 'A1' as const, batteryVersion: '1.0.0', bankVersion: '1.1.0', formVersion: '1.0.1',
    protocolVersion: '1.0.0', consentVersion: 'v1', consentState: 'AUTHORIZED' as const, frozenFacts: original,
    permittedItemIds: new Set(['I1', 'I2']), permittedResponseItemIds: new Set(['I1']), choiceOrdinals: new Map([[0, 3]]),
  }
  const params = { access: { projectId: 'P-1', actorId: 'authorized', canExport: true },
    projectSecret: Buffer.alloc(32, 10), recordAudit, evidence: [evidence, { ...evidence,
      attemptKey: 'cannot-export', consentState: 'WITHDRAWN' as const }] }
  const page = await exportCognitiveAbilityResearchPage(params)
  expect(page.rows.map(row => [row.itemId, row.responseOrdinal, row.rawPoints])).toEqual([['I1', 3, 0], ['I2', null, null]])
  expect(JSON.stringify(page)).not.toMatch(/private-subject|private-attempt|cannot-export|stimulusHash/)
  expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ exportHash: page.exportHash, attemptCount: 1, rowCount: 2 }))
  await expect(exportCognitiveAbilityResearchPage({ ...params, recordAudit: async () => { throw Error('AUDIT_FAILED') } }))
    .rejects.toThrow('AUDIT_FAILED')
})
