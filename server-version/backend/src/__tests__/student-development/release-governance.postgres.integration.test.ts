import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '../../config/database'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { assertToolEntryPolicy, readToolPolicy } from '../../modules/assessment-governance/tool-entry-policy'
import type { AssessmentReferenceSetDefinition } from '../../modules/assessment-reference/reference'
import { selectedStandardReport } from '../../modules/measurement-content/standard-combination'
import { readCurrentStandardCombination } from '../../modules/measurement-content/standard-combination-source'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { ensureGitScalePublisher } from '../../modules/scale/onboarding/git-release-actor'
import type { ScaleDefinitionV2 } from '../../modules/scale/scale-definition'
import { listDevelopmentStandardIntake } from '../../modules/student-development/governance/standard-intake'
import { developmentStandardDeclarations } from '../../modules/student-development/governance/standard-declarations'
import { composeTriplet, type Triplet } from '../../modules/survey/standard-triplet.model'
import { publishScaleRelease } from '../../modules/survey/standard-triplet.service'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip

suite('S7 exact standard intake on isolated PostgreSQL (E21/E25)', () => {
  beforeAll(() => requireIsolatedReleaseDatabase(url!))

  it('keeps unavailable candidates and old/new C/P/R combinations distinct through withdrawal', async () => {
    const actor = await ensureGitScalePublisher(prisma)
    const declarations = developmentStandardDeclarations
    const { candidates } = loadDeclaredScaleAssets(join(__dirname, '../../modules/scale/instruments'), Object.keys(declarations))
    const who = candidates.find(row => row.combinationHash === declarations.who5.combinationHash)!
    const academics = candidates.find(row => row.combinationHash === declarations.academic_self_concept_chinese_zh_cn.combinationHash)!
    const rollback = new Error('rollback synthetic release fixtures')
    await prisma.$transaction(async tx => {
      const publish = (releaseKey: string, triplet: Triplet, allowedProducts: readonly string[]) => publishScaleRelease(tx, {
        toolKey: triplet.toolKey, requestId: randomUUID(), expectedCombinationHash: triplet.combinationHash,
        CONTENT: triplet.parts.CONTENT.hash, PARAMETERS: triplet.parts.PARAMETERS.hash, REPORT: triplet.parts.REPORT.hash,
        reason: 'S7 isolated regression', allowedProducts,
      }, triplet, { source: 'SYSTEM_GIT_RELEASE', actor, gitCommitSha: '7'.repeat(40), releaseKey })

      const original = await publish(declarations.who5.releaseKey, who, declarations.who5.declaredEntries)
      const academicPin = declarations.academic_self_concept_chinese_zh_cn
      const schoolExample = await publish(academicPin.releaseKey, academics, academicPin.declaredEntries)
      expect(schoolExample.state).toBe('ONLINE')
      expect(original.state).toBe('ONLINE')
      const tools = await listDevelopmentStandardIntake(tx)
      expect(tools).toHaveLength(98)
      expect(tools.every(tool => tool.projectState === 'HOLD')).toBe(true)
      expect(tools.find(tool => tool.toolKey === who.toolKey)).toMatchObject({
        currentEntries: ['TRAINING'], blockers: ['PROJECT_BINDING_NOT_APPROVED', 'ENTRY_NOT_APPROVED'],
      })
      expect(tools.find(tool => tool.toolKey === academics.toolKey)).toMatchObject({
        currentEntries: ['TRAINING', 'SURVEY', 'SCHOOL'], blockers: ['PROJECT_BINDING_NOT_APPROVED'],
      })
      for (const toolKey of ['sdq_s11_17_core25_zh_cn_research', 'sdq_parent_zh_cn', 'rcads25_youth_ucla2024_zh_cn', 'srq_a32_zh_cn_research']) {
        expect(tools.find(tool => tool.toolKey === toolKey)).toMatchObject({
          declared: null, currentEntries: [], blockers: expect.arrayContaining(['NEEDS_LICENSE', 'EXACT_RELEASE_UNAVAILABLE', 'ENTRY_NOT_APPROVED']),
        })
      }
      expect(JSON.stringify(tools)).not.toMatch(/itemCode|referencePolicy|scoreRules|answerMapping/)
      const nativePolicy = { resourceKey: 'standard-release:' + original.id, fingerprint: original.combinationHash }
      expect((await readToolPolicy(tx, nativePolicy, false, 'TRAINING')).decision).toBe('APPROVED')
      expect((await readToolPolicy(tx, nativePolicy, false, 'SCHOOL')).decision).toBe('PENDING')
      await expect(assertToolEntryPolicy(tx, nativePolicy, 'SCHOOL')).rejects.toMatchObject({ statusCode: 409 })

      const oldPointer = { releaseId: original.id, combinationHash: original.combinationHash }
      const frozen = await readCurrentStandardCombination(tx, oldPointer)
      const old = who.parts
      // Rename the reference in the rollback-only fixture. Its values, population and interpretation stay identical.
      const referenceVersion = 's7-fixture-ref'
      const former = old.PARAMETERS.payload as { references: AssessmentReferenceSetDefinition[]; referencePolicy: ScaleDefinitionV2['referencePolicy'] }
      if (former.referencePolicy.type !== 'declared') throw new Error('Expected the exact WHO-5 reference')
      const parameterPayload = {
        references: former.references.map(reference => ({ ...reference, referenceVersion })),
        referencePolicy: { ...former.referencePolicy,
          selections: former.referencePolicy.selections.map(selection => ({ ...selection, referenceVersion })) },
      }
      const parameters = { ...old.PARAMETERS, version: 's7-fixture-p', payload: parameterPayload, hash: canonicalHash(parameterPayload) }
      const oldReport = selectedStandardReport(old.REPORT.payload)
      if (!oldReport.definition) throw new Error('Expected the original report')
      const reportPayload = { ...old.REPORT.payload as object, parameterVersion: parameters.version,
        definition: { ...oldReport.definition, reportVersion: 's7-fixture-r',
          interpretations: oldReport.definition.interpretations.map(row => row.source.type === 'reference'
            ? { ...row, source: { ...row.source, referenceVersion } } : row) } }
      const report = { ...old.REPORT, version: 's7-fixture-r', payload: reportPayload, hash: canonicalHash(reportPayload) }
      const alternate = composeTriplet(who.toolKey, { ...old, PARAMETERS: parameters, REPORT: report })
      const replacement = await publish('s7-alternate', alternate, ['TRAINING'])
      expect(replacement.state).toBe('ONLINE')
      expect((await readCurrentStandardCombination(tx, {
        releaseId: replacement.id, combinationHash: replacement.combinationHash,
      })).row.snapshot.parts.REPORT.version).toBe(report.version)

      const withdraw = (id: string) => tx.$executeRaw`UPDATE survey_standard_releases
        SET state = 'WITHDRAWN', version = version + 1 WHERE id = ${id}`
      await withdraw(original.id)
      expect((await listDevelopmentStandardIntake(tx)).find(tool => tool.toolKey === who.toolKey)).toMatchObject({
        declared: { combinationHash: original.combinationHash }, registeredState: 'WITHDRAWN', currentEntries: [],
        blockers: expect.arrayContaining(['RELEASE_WITHDRAWN', 'ENTRY_NOT_APPROVED']),
      })
      await withdraw(replacement.id)
      await expect(readCurrentStandardCombination(tx, oldPointer)).rejects.toThrow('STANDARD_COMBINATION_NOT_CURRENT')
      await expect(readCurrentStandardCombination(tx, {
        releaseId: replacement.id, combinationHash: replacement.combinationHash,
      })).rejects.toThrow('STANDARD_COMBINATION_NOT_CURRENT')
      const history = await readCurrentStandardCombination(tx, oldPointer, 'HISTORY')
      expect(history.row.snapshot.parts).toEqual(frozen.row.snapshot.parts)
      expect(history.row.snapshot.template).toEqual(frozen.row.snapshot.template)
      expect(history.measurement.contentHash).toBe(frozen.measurement.contentHash)
      throw rollback
    }, { timeout: 30_000 }).catch(cause => {
      if (cause !== rollback) throw cause
    })
  }, 45_000)
})
