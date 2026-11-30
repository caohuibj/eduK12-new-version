import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Prisma } from '@prisma/client'
import { buildCompositePublicationPlan } from '../../modules/assessment-runtime/composite-publication-plan'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { scoreScale } from '../../modules/scale/scale-scoring'
import { developmentReleaseReview } from '../../modules/student-development/governance/release-review'
import { developmentStandardDeclarations } from '../../modules/student-development/governance/standard-declarations'
import { selectStudentDevelopmentPlan, studentDevelopmentManifestHash } from '../../modules/student-development/plans'
import { assertStudentDevelopmentStart } from '../../modules/student-development/support/admission.service'

const selection = { planKey: 'M_A', version: '1.0.0', band: 'G46', role: 'student', subject: 'mathematics' } as const

describe('S7 release scope and existing standard instruments', () => {
  it('matches the exact native release declarations and scores the WHO-5 golden with the original scorer', () => {
    const { candidates } = loadDeclaredScaleAssets(join(__dirname, '../../modules/scale/instruments'), Object.keys(developmentStandardDeclarations))
    for (const [toolKey, pin] of Object.entries(developmentStandardDeclarations)) {
      const triplet = candidates.find(row => row.toolKey === toolKey && row.combinationHash === pin.combinationHash)
      expect(triplet).toMatchObject({
        instrumentVersion: pin.versions.content, parts: {
          CONTENT: { hash: pin.contentHash }, PARAMETERS: { version: pin.versions.parameters }, REPORT: { version: pin.versions.report },
        },
      })
    }
    const who = developmentStandardDeclarations.who5
    expect(who.declaredEntries).toEqual(['TRAINING'])
    const { definition } = candidates.find(row => row.combinationHash === who.combinationHash)!
    const answers = definition.items.map((item, index) => ({
      itemCode: item.itemCode,
      responseValue: definition.responseSets.find(set => set.key === item.responseSetKey)!
        .options.find(option => option.score === 5 - index)!.value,
    }))
    const output = scoreScale(definition, answers)
    expect(output.scores).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'raw_total', value: 15, range: { min: 0, max: 25 } }),
      expect.objectContaining({ key: 'percentage', value: 60, range: { min: 0, max: 100 } }),
    ]))
  })

  it('keeps technical rehearsal, each human review, and formal admission separate and version-bound', () => {
    const { plan } = selectStudentDevelopmentPlan(selection)
    const input = { plan, selection, slots: [{ slotKey: 'slot_1', material: { identity: { contentVersion: '1.0.0' } } }] }
    const review = developmentReleaseReview(input)
    expect(review).toMatchObject({ formalState: 'HOLD', entry: 'SCHOOL', scopeDigest: expect.stringMatching(/^[a-f0-9]{64}$/) })
    expect(review.checks.map(row => [row.check, row.status])).toEqual([
      ['TECHNICAL', 'REHEARSAL_ONLY'], ['RIGHTS', 'REVIEW_REQUIRED'], ['SCIENCE', 'REVIEW_REQUIRED'],
      ['AGE_DEVICE', 'REVIEW_REQUIRED'], ['POLICY_ETHICS', 'REVIEW_REQUIRED'],
      ['DISCLOSURE', 'REVIEW_REQUIRED'], ['SUPPORT_RESPONSE', 'REVIEW_REQUIRED'],
    ])
    expect(developmentReleaseReview({ ...input, selection: { ...selection, subject: 'english' } }).scopeDigest).not.toBe(review.scopeDigest)
    expect(developmentReleaseReview({ ...input, slots: [{ slotKey: 'slot_1', material: { identity: { contentVersion: '1.0.1' } } }] }).scopeDigest)
      .not.toBe(review.scopeDigest)
    expect(developmentReleaseReview({ ...input, slots: [{ slotKey: 'slot_1' }] }).checks[0].status).toBe('HOLD')
  })

  it('rejects new G/M/H draft starts outside isolated School rehearsal and never opens HOLD plans', async () => {
    const tx = {} as Prisma.TransactionClient
    const publication = (identity?: typeof selection | { planKey: 'H_B' | 'H_D'; version: string; role: 'student'; band: 'G79'; subject: 'general' }) =>
      buildCompositePublicationPlan({
        compositeId: 'fixture', title: 'Synthetic fixture', slots: [],
        ...(identity ? { studentDevelopment: { ...identity, declarationHash: studentDevelopmentManifestHash } } : {}),
      })
    const input = { plan: publication(selection), episodeId: 'fixture', subjectId: 'fixture', entry: 'SCHOOL' }
    try {
      vi.stubEnv('STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL', 'false')
      await expect(assertStudentDevelopmentStart(tx, input)).rejects.toThrow('PILOT_ONLY')
      // Ordinary Bundles keep the fast path outside the rehearsal environment.
      await expect(assertStudentDevelopmentStart(tx, { ...input, plan: publication() })).resolves.toBeUndefined()
      vi.stubEnv('STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL', 'true')
      vi.stubEnv('DATABASE_URL', 'postgresql://localhost/student_development_test')
      // An isolated environment cannot authorize an incomplete project publication.
      await expect(assertStudentDevelopmentStart(tx, input)).rejects.toThrow('REFERENCE_MISMATCH')
      await expect(assertStudentDevelopmentStart(tx, { ...input, entry: 'TRAINING' })).rejects.toThrow('PILOT_ONLY')
      await expect(assertStudentDevelopmentStart(tx, { ...input,
        plan: { ...input.plan, studentDevelopment: { ...input.plan.studentDevelopment!, declarationHash: 'stale' } },
      })).rejects.toThrow('REFERENCE_MISMATCH')
      for (const planKey of ['H_B', 'H_D'] as const) {
        await expect(assertStudentDevelopmentStart(tx, { ...input,
          plan: publication({ planKey, version: '1.0.0', band: 'G79', subject: 'general', role: 'student' }),
        })).rejects.toThrow('PILOT_ONLY')
      }
      vi.stubEnv('NODE_ENV', 'production')
      await expect(assertStudentDevelopmentStart(tx, input)).rejects.toThrow('PILOT_ONLY')
    } finally { vi.unstubAllEnvs() }
  })
})
