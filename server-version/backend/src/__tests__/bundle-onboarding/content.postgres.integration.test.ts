import {publishTrainingSourcesFixture,publishStaticMeasurementFixture} from '../fixtures/published-measurement'
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest'
const isolated = await vi.hoisted(async () => {
  vi.resetModules()
  const { isolatedTestDatabase } = await import('../fixtures/isolated-test-database')
  return isolatedTestDatabase(['BUNDLE_PRODUCT_TEST_DATABASE_URL'], 'bundle_content')
})
import { PrismaClient, UserRole } from '@prisma/client'
import crypto, { createHmac, randomUUID, randomBytes } from 'node:crypto'
import path from 'node:path'
import { scaffoldPackage } from '../../modules/assessment-bundle/onboarding/template'
import { gonogoSequence } from '../../modules/cognitive/randomization'
import { createTrialEnvelope } from '../../modules/cognitive/v2/trial-envelope'
import { INTEGRATED_ADULT_AGE_CONTEXT_DEFINITION_V1 } from '../../modules/assessment-bundle/bundles/integrated-adult-age-context-v1'
import { readSmoke } from '../../../scripts/bundle-content-check'
import { discoverPackages } from '../../modules/assessment-bundle/onboarding/loader'
import { publicDeclarationDependencies } from '../../modules/assessment-bundle/onboarding/public-check'
import { verifyPackageFixtures } from '../../modules/assessment-bundle/onboarding/fixtures'
import { dependencyBlockers } from '../../modules/assessment-bundle/onboarding/dependencies'
import { hashDeclarativePackage } from '../../modules/assessment-bundle/onboarding/contract'
import { packageEntry } from '../../modules/assessment-bundle/onboarding/catalog'
import { canonicalJsonString, canonicalHash } from '../../modules/assessment-runtime/canonical'
import { compositeItemSlotKey } from '../../modules/assessment-runtime/slot-set'
import { installPackage, publishPackage, changePackageStatus } from '../../modules/bundle-product/package-release'
import { BundleDefinitionProvider } from '../../modules/bundle-product/definition-provider'
import { getExecutableScalePackage } from '../../modules/scale/onboarding/executable-registry'
import { scoreScale } from '../../modules/scale/scale-scoring'
import { hashScaleDefinition } from '../../modules/scale/scale-definition'
import { getScaleInstrumentRuntimePolicy, getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { getLegacyScaleCompatibilityProfile } from '../../modules/scale/policy/legacy-profile'
import { activateScaleDeploymentRevision, readActiveScaleDeployment } from '../../modules/scale/deployment/repository'
import { cognitiveSeeds } from '../../modules/cognitive/generated/seeds'
import { requireCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { freezeAssignmentProfile, freezeDataForWrite } from '../../modules/cognitive/profile-freeze'
import { decryptCognitivePayload } from '../../modules/cognitive/cognitive.security'
import { hashRecoveryToken } from '../../services/anonymousAccess'

vi.mock('node:crypto', async importOriginal => {
  const actual = await importOriginal<typeof import('node:crypto')>()
  return { ...actual, randomBytes: vi.fn(actual.randomBytes) }
})

const packages = discoverPackages(path.resolve(__dirname, '../../modules/assessment-bundle/packages'))
const declarations = packages.map(pack => {
  const dependencies = publicDeclarationDependencies(pack)
  // Only the existing exact public-DRAFT exception can defer a lifecycle.
  // Unknown identities and other dependency failures still fail collection.
  if (dependencies.blockers.length) throw new Error(dependencies.blockers.join('; '))
  return { name: pack.manifest.definition.bundleKey + '@' + pack.manifest.definition.bundleVersion, pack, ...dependencies }
})
const runnable = declarations.filter(p => p.unavailablePrivateSources.length === 0)
const publicDrafts = declarations.filter(p => p.unavailablePrivateSources.length > 0)
describe('public DRAFT declarations without private source text (not lifecycle evidence)', () => {
  it.each(publicDrafts.map(p => [p.name, p] as const))('%s: declaration fixtures valid; private lifecycle unavailable', (_name, { pack, unavailablePrivateSources }) => {
    expect(() => verifyPackageFixtures(pack)).not.toThrow()
    expect(pack.manifest.definition.status).toBe('DRAFT')
    expect(pack.publication.requestedStatus).toBe('DRAFT')
    expect(dependencyBlockers(pack)).toEqual(unavailablePrivateSources)
  })
})
// Exercise every generic driver branch without publishing another product.
function mixedDriverCase() {
  const pack = scaffoldPackage('c4_driver_' + randomUUID().replace(/-/g, ''))
  pack.context = structuredClone(INTEGRATED_ADULT_AGE_CONTEXT_DEFINITION_V1)
  pack.manifest.files.context = 'context.json'
  pack.manifest.definition.contextDefinitionKey = pack.context.contextDefinitionKey
  pack.manifest.definition.contextDefinitionVersion = pack.context.contextDefinitionVersion
  pack.manifest.definition.slots.push(
    {slotKey:'scale',unitType:'SCALE',position:1,required:true,instrumentKey:'who5',instrumentVersion:'1.0.0',respondentType:'SELF',valueSelectors:['raw_total']},
    {slotKey:'cognitive',unitType:'COGNITIVE',position:2,required:true,instrumentKey:'gonogo',instrumentVersion:'1.0.0',respondentType:'SELF',valueSelectors:['commissionRate']},
    {slotKey:'context',unitType:'FORM',position:3,required:true,instrumentKey:pack.context.contextDefinitionKey,instrumentVersion:pack.context.contextDefinitionVersion,respondentType:'SELF'},
  )
  pack.manifest.cognitiveDependencies = [{slotKey:'cognitive',configVersion:'1.0.0',engineVersion:'1.0.0',scoringVersion:'1.0.0',profile:'standard'}]
  pack.evidence.push(
    {evidenceKey:'scale.observation',slotKey:'scale',selector:'raw_total',valueType:'number',unit:'points',construct:'wellbeing',role:'SUPPORTING',direction:'neutral',qualityPolicy:'allow_limited'},
    {evidenceKey:'cognitive.observation',slotKey:'cognitive',selector:'commissionRate',valueType:'number',unit:'ratio',construct:'inhibition',role:'SUPPORTING',direction:'neutral',qualityPolicy:'allow_limited'},
    {evidenceKey:'context.age',slotKey:'context',selector:'subject_age_years',valueType:'number',unit:'context',construct:'age',role:'CONTEXT',direction:'neutral',qualityPolicy:'interpretable_only'},
  )
  const fixture = readSmoke('example_descriptive_v1', '1.0.0')
  fixture.context = {subject_age_years:25}
  const scale = getExecutableScalePackage('who5','1.0.0')!
  fixture.slots.scale = {type:'SCALE',answers:scale.definition.items.map(item=>({itemCode:item.itemCode,responseValue:scale.definition.responseSets.find(r=>r.key===item.responseSetKey)!.options[0].value}))}
  fixture.slots.cognitive = {type:'COGNITIVE',trials:gonogoSequence(fixture.randomSeed,120,0.25).map((trialType,trialIndex)=>createTrialEnvelope({trialIndex,phase:'test',startedAtPerfMs:trialIndex*1300,endedAtPerfMs:trialIndex*1300+300,payload:{trialType,responded:trialType==='go',rtMs:trialType==='go'?300:null,interrupted:false}}))}
  return {name:'synthetic four-type driver',pack,fixture}
}
// Exact immutable DRAFTs have undeclared age context or an unpublished Scale
// dependency. Retain these artifacts and prove the actual refusal, never
// readiness; newer adult versions with complete context keep their lifecycle.
const blockedDraftIdentities = new Set([
  'emotion_beliefs_strategies_adult_zh_cn@0.1.0',
  'adult_interests_exploration_zh_cn@0.1.0',
  'cognitive_self_regulation_adolescent_en_v1@1.0.0',
  'online_learning_regulation_procrastination_zh_cn@0.1.0',
  'online_learning_regulation_procrastination_zh_cn@0.2.0',
])
const hasStandardCombination = (pack: (typeof packages)[number]) =>
  pack.manifest.definition.slots.some(slot => slot.unitType === 'SCALE' && Boolean(slot.standardCombinationHash))
const cases = [...runnable.filter(p => !hasStandardCombination(p.pack)).map(({ name, pack }) => ({name: blockedDraftIdentities.has(name) ? 'blocked DRAFT candidate: ' + name : name,pack,fixture:readSmoke(pack.manifest.definition.bundleKey,pack.manifest.definition.bundleVersion)})), mixedDriverCase()]
const wave1Cases = runnable.filter(p => hasStandardCombination(p.pack)).map(({ name, pack }) => ({
  name,
  pack,
  fixture: readSmoke(pack.manifest.definition.bundleKey, pack.manifest.definition.bundleVersion),
}))
const url = isolated.url
const suite = url ? describe : describe.skip
suite('actual content packages: install, FINAL, canonical report and audiences', () => {
  const suffix = randomUUID(), actor = { userId: 'c4-admin-' + suffix, role: UserRole.ADMIN }
  const reviewer = 'c4-reviewer-' + suffix, student = 'c4-student-' + suffix
  const secret = 'isolated-c4-review-key-' + suffix, oldKey = process.env.BUNDLE_REVIEW_SIGNING_KEY
  let db: PrismaClient, courseId: string
  const scaleStatuses = new Map<string, any>(), configIds: string[] = [], deploymentIds: string[] = []
  const cognitiveStatuses = new Map<string, any>()
  beforeAll(async () => {
    process.env.DATABASE_URL = url!; process.env.BUNDLE_PRODUCTS_ENABLED = 'true'; process.env.BUNDLE_REVIEW_SIGNING_KEY = secret
    db = new PrismaClient({ datasources: { db: { url } } })
    for (const [id, role] of [[actor.userId, 'ADMIN'], [reviewer, 'ADMIN'], [student, 'STUDENT']] as const) {
      await db.user.create({ data: { id, username: id, passwordHash: 'synthetic-only', role, ...(role === 'ADMIN' ? { platformRole: 'SYSTEM_ADMIN' as const } : {}) } })
    }
    courseId = (await db.course.create({ data: { creatorId: actor.userId, title: 'C4 synthetic content smoke', courseCode: 'C4-' + suffix, courseType:'TRAINING_COURSE', status: 'PUBLISHED' } })).id
    await db.courseStudent.create({ data: { courseId, studentId: student, status: 'ACTIVE' } })
  }, 60000)
  afterAll(async () => {
    if (db) {
      const ids = (await db.compositeAssessment.findMany({ where: { createdBy: actor.userId }, select: { id: true } })).map(r => r.id)
      const attempts = (await db.compositeAssessmentAttempt.findMany({ where: { compositeAssessmentId: { in: ids } }, select: { id: true } })).map(r => r.id)
      await db.assessmentUnitSnapshot.deleteMany({ where: { compositeAttemptId: { in: attempts } } })
      await db.situationalRawSubmission.deleteMany({ where: { attempt: { compositeAttemptId: { in: attempts } } } })
      await db.situationalAttempt.deleteMany({ where: { compositeAttemptId: { in: attempts } } })
      await db.cognitiveRawSubmission.deleteMany({ where: { session: { compositeAttemptId: { in: attempts } } } })
      await db.cognitiveSession.deleteMany({ where: { compositeAttemptId: { in: attempts } } })
      await db.assessment.deleteMany({ where: { compositeAttemptId: { in: attempts } } })
      await db.compositeAssessment.deleteMany({ where: { id: { in: ids } } })
      await db.cognitiveAssignment.deleteMany({ where: { createdBy: actor.userId } })
      for (const [id, status] of cognitiveStatuses) await db.cognitiveTestConfig.update({ where: { id }, data: { status } })
      await db.cognitiveTestConfig.deleteMany({ where: { id: { in: configIds } } })
      for (const id of deploymentIds) await db.$executeRaw`DELETE FROM scale_deployment_policies WHERE id=${id}::uuid`
      for (const [id, status] of scaleStatuses) await db.scale.update({ where: { id }, data: { status } })
      await db.scale.deleteMany({ where: { creatorId: actor.userId } })
      await db.course.deleteMany({ where: { creatorId: actor.userId } })
      await db.bundlePackageRelease.deleteMany({ where: { installedBy: actor.userId } })
      await db.$executeRaw`DELETE FROM survey_tool_policies WHERE reviewed_by IN (${actor.userId},${reviewer},${student})`
      await db.user.deleteMany({ where: { id: { in: [actor.userId, reviewer, student] } } })
      await db.$disconnect()
    }
    await isolated.restore()
    if (oldKey === undefined) delete process.env.BUNDLE_REVIEW_SIGNING_KEY; else process.env.BUNDLE_REVIEW_SIGNING_KEY = oldKey
  }, 60000)
  it('has at least one runnable package; no empty-green lifecycle suite', () => expect(runnable.some(p => !blockedDraftIdentities.has(p.name))).toBe(true))
  // %s preserves the exact identity; object interpolation truncates long keys
  // and makes adjacent immutable versions indistinguishable in test reports.
  it.each(cases.map(c => [c.name, c] as const))('%s', async (_name, { pack, fixture }) => {
    const d = pack.manifest.definition
    const installed = await installPackage(db, actor.userId, pack)
    // A shared/non-isolated database must never have an existing release overwritten.
    expect(installed.installedBy).toBe(actor.userId)
    expect(installed.status).toBe('DRAFT')
    const bindings: Array<{ slotKey: string; resourceId?: string }> = []
    for (const slot of d.slots) {
      if (slot.unitType === 'FORM') continue
      const binding: { slotKey: string; resourceId?: string } = { slotKey: slot.slotKey }
      if (slot.unitType === 'SCALE') {
        const p = getExecutableScalePackage(slot.instrumentKey, slot.instrumentVersion)!
        for (const reference of p.references) {
          const where = { instrumentType_instrumentKey_referenceVersion: { instrumentType: 'SCALE' as const, instrumentKey: slot.instrumentKey, referenceVersion: reference.referenceVersion } }
          const existing = await db.assessmentReferenceSet.findUnique({ where })
          if (existing) expect(canonicalHash(existing.definition)).toBe(canonicalHash(reference))
          else await db.assessmentReferenceSet.create({ data: { ...where.instrumentType_instrumentKey_referenceVersion, status: reference.status, definition: reference as any } })
        }
        let row = await db.scale.findUnique({ where: { code: slot.instrumentKey } })
        if (row) { if (!scaleStatuses.has(row.id)) scaleStatuses.set(row.id, row.status); row = await db.scale.update({ where: { id: row.id }, data: { status: 'PUBLISHED' } }) }
        else row = await db.scale.create({ data: { code: slot.instrumentKey, name: slot.instrumentKey, creatorId: actor.userId, status: 'PUBLISHED', visibility: 'HIDDEN', instrumentClass: 'STANDARD', instrumentVersion: slot.instrumentVersion, definition: p.definition as any, definitionHash: hashScaleDefinition(p.definition), itemCount: p.definition.items.length, dimensionCount: p.definition.scoring.scores.length } })
        // Declared measurement contexts also require managed admission, even
        // when the source retains a legacy compatibility profile.
        if ((!getLegacyScaleCompatibilityProfile(slot.instrumentKey, slot.instrumentVersion) || slot.admissionContext) && !await readActiveScaleDeployment(db, row.id)) {
          const runtimePolicy = getScaleInstrumentRuntimePolicy(slot.instrumentKey, slot.instrumentVersion)!
          const id = randomUUID()
          await db.$transaction(tx => activateScaleDeploymentRevision({ db: tx, id, scaleId: row!.id, createdByUserId: actor.userId,
            policy: { schemaVersion: 2, revision: 1, locale: runtimePolicy.contentLocale, territory: 'CN', deploymentModes: ['STANDALONE', 'COMPOSITE'],
              runtimePolicyHash: runtimePolicy.runtimePolicyHash, localizationVersion: getScaleInstrumentSource(slot.instrumentKey, slot.instrumentVersion)?.localization?.localizationVersion,
              inFlightCompletion: 'FROZEN_DEADLINE', completionWindowMs: 86400000 } }))
          deploymentIds.push(id)
        }
        binding.resourceId = row.id
      } else if (slot.unitType === 'COGNITIVE') {
        const dep = pack.manifest.cognitiveDependencies.find(v => v.slotKey === slot.slotKey)!
        const seed = cognitiveSeeds.find(v => v.testType === slot.instrumentKey && v.configVersion === dep.configVersion)!
        let cfg = await db.cognitiveTestConfig.findUnique({ where: { testType_configVersion: { testType: slot.instrumentKey, configVersion: dep.configVersion } } })
        // Synthetic publication setup in the explicitly isolated DB, matching
        // the scale setup above. Registry/seed release status stays unchanged.
        if (!cfg) { cfg = await db.cognitiveTestConfig.create({ data: { ...seed, status: 'PUBLISHED', config: seed.config as any, accessPolicy: 'OPEN' } }); configIds.push(cfg.id) }
        else if (cfg.status !== 'PUBLISHED') {
          if (!cognitiveStatuses.has(cfg.id)) cognitiveStatuses.set(cfg.id, cfg.status)
          cfg = await db.cognitiveTestConfig.update({ where: { id: cfg.id }, data: { status: 'PUBLISHED' } })
        }
        const entry = requireCognitiveRegistryEntry(slot.instrumentKey, dep.engineVersion, dep.scoringVersion)
        const frozen = freezeAssignmentProfile({ entry, profile: dep.profile, baseConfig: cfg.config as any })
        binding.resourceId = (await db.cognitiveAssignment.create({ data: { configId: cfg.id, courseId, createdBy: actor.userId, title: slot.slotKey, status: 'PUBLISHED', listedStandalone: true, ...freezeDataForWrite(frozen) } })).id
      }
      if(slot.unitType==='SCALE')await publishTrainingSourcesFixture(db,actor.userId,{scaleIds:[binding.resourceId!]})
      else if(slot.unitType==='COGNITIVE')await publishTrainingSourcesFixture(db,actor.userId,{assignmentIds:[binding.resourceId!]})
      else if(slot.unitType==='SITUATIONAL')await publishStaticMeasurementFixture(db,{instrumentKey:slot.instrumentKey,instrumentVersion:slot.instrumentVersion})
      bindings.push(binding)
    }
    const material = { contentHash: hashDeclarativePackage(pack), reviewerId: reviewer, expiresAt: new Date(Date.now() + 3600000).toISOString(), claims: ['independent_summary', 'cross_source_condition', 'joint_conclusion'], scientific: true, rights: true, language: true, report: true }
    const review = { ...material, signature: createHmac('sha256', secret).update(canonicalJsonString(material)).digest('hex') }
    const provider = new BundleDefinitionProvider([packageEntry(pack)])
    const adolescentDraft = d.bundleKey === 'cognitive_self_regulation_adolescent_en_v1' && d.bundleVersion === '1.0.0'
    const onlineLearningDraft = d.bundleKey === 'online_learning_regulation_procrastination_zh_cn' && ['0.1.0', '0.2.0'].includes(d.bundleVersion)
    if (adolescentDraft || onlineLearningDraft) {
      expect(d.status).toBe('DRAFT')
      expect(pack.publication.requestedStatus).toBe('DRAFT')
      expect(getExecutableScalePackage(adolescentDraft ? 'texi_self_en' : 'srlo44_zh_cn_research', '1.0.0')!.releaseStatus).toBe('DRAFT')
      // The source-release gate is reached before runtime creation. The age
      // blocker is a separate static assertion, not a claimed dynamic result.
      if (adolescentDraft) expect(provider.publicationBlockers(d.bundleKey, d.bundleVersion)).toContain('AGE_POPULATION_REQUIRES_DECLARED_CONTEXT')
      await expect(publishPackage(db, actor.userId, d.bundleKey, d.bundleVersion, review)).rejects.toThrow('BUNDLE_SCALE_DEPENDENCY_UNAVAILABLE')
      const saved = await db.bundlePackageRelease.findUniqueOrThrow({ where: { bundleKey_bundleVersion: { bundleKey: d.bundleKey, bundleVersion: d.bundleVersion } } })
      expect(saved.status).toBe('DRAFT')
      expect(saved.publishedBy).toBeNull()
      expect(await db.bundleInstance.count({ where: { bundleKey: d.bundleKey, bundleVersion: d.bundleVersion, composite: { createdBy: actor.userId } } })).toBe(0)
      return
    }
    await publishPackage(db, actor.userId, d.bundleKey, d.bundleVersion, review)
    const { createBundleProductService, readInstance } = await import('../../modules/bundle-product/service')
    const product = createBundleProductService(provider), runtime = await import('../../modules/composite/composite.service')
    const anonymous = !d.initiationModes.includes('TEACHER_ASSIGNMENT') && d.initiationModes.includes('ANONYMOUS_SELF')
    const createInput = { requestId: randomUUID(), bundleKey: d.bundleKey, bundleVersion: d.bundleVersion, name: d.name,
      courseId: anonymous ? null : courseId, bindings,
      ...(anonymous ? { publicEnabled: true, expiresAt: new Date(Date.now() + 3600000).toISOString() } : {}) }
    if (blockedDraftIdentities.has(d.bundleKey + '@' + d.bundleVersion)) {
      expect(d.status).toBe('DRAFT')
      expect(pack.publication.requestedStatus).toBe('DRAFT')
      expect(provider.publicationBlockers(d.bundleKey, d.bundleVersion)).toContain('AGE_POPULATION_REQUIRES_DECLARED_CONTEXT')
      // Synthetic package publication above succeeded; runtime creation still
      // must fail before any composite or frozen Bundle instance is persisted.
      const where = { bundleKey_bundleVersion: { bundleKey: d.bundleKey, bundleVersion: d.bundleVersion } }
      expect((await db.bundlePackageRelease.findUniqueOrThrow({ where })).status).toBe('PUBLISHED')
      await expect(product.create(actor, createInput)).rejects.toMatchObject({ statusCode: 409, message: 'AGE_POPULATION_REQUIRES_DECLARED_CONTEXT' })
      expect(await db.compositeAssessment.findUnique({ where: { creationKey: 'bundle:' + actor.userId + ':' + createInput.requestId } })).toBeNull()
      expect(await db.bundleInstance.count({ where: { bundleKey: d.bundleKey, bundleVersion: d.bundleVersion, composite: { createdBy: actor.userId } } })).toBe(0)
      return
    }
    let row = await product.create(actor, createInput)
    row = await product.publish(actor, row.id, row.revision)
    // Fix only test admission entropy, then restore it before submission. The
    // authoritative scorer still validates trials against the real frozen seed.
    vi.mocked(randomBytes).mockImplementation(((size: number) => size === 16 ? Buffer.from(fixture.randomSeed, 'hex') : crypto.randomBytes(size)) as any)
    let started: Awaited<ReturnType<typeof runtime.startUserAttempt>>
    let principal: { userId?: string; recoveryTokenHash?: string } = { userId: student }
    try {
      if (anonymous) {
        // The public-only parenting package uses its real token/recovery path.
        // Its measurement children are all Scales; no student impersonation.
        expect(d.slots.filter(s => s.unitType !== 'FORM').every(s => s.unitType === 'SCALE')).toBe(true)
        const token = await runtime.createAccessTokenForComposite(actor.userId, actor.role, row.id, createInput.expiresAt!, 1)
        const admitted = await runtime.startPublicAttempt(token.token!)
        expect(admitted.recoveryToken).toBeTruthy()
        started = admitted
        principal = { recoveryTokenHash: hashRecoveryToken(admitted.recoveryToken!) }
      } else started = await runtime.startUserAttempt(student, row.id)
    } finally { vi.mocked(randomBytes).mockImplementation(crypto.randomBytes) }
    const attemptId = started.attempt.id
    if (anonymous) {
      expect((await db.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })).userId).toBeNull()
      await expect(runtime.getAttemptState(attemptId, { recoveryTokenHash: hashRecoveryToken('synthetic-invalid-recovery') })).rejects.toBeDefined()
    }
    const instance = await db.bundleInstance.findUniqueOrThrow({ where: { compositeId: row.id } })
    const frozen = readInstance(instance)
    if (frozen.bindings.context.length) {
      const section = await db.compositeFormSection.findFirstOrThrow({ where: { compositeAssessmentId: row.id }, include: { items: true } })
      await (await import('../../modules/composite/final-submit.service')).submitCompositeFormSectionFinal({ attemptId, sectionId: section.id, ...principal, submissionId: randomUUID(), attemptEpoch: 1, definitionHash: (started.attempt.currentItem as any).definitionHash,
        answers: section.items.map(i => { const key = frozen.bindings.context.find(c => c.itemId === i.id)!.contextKey; return { formItemId: i.id, value: fixture.context[key] == null ? null : String(fixture.context[key]) } }) })
    }
    const contextSnapshotHash = (await runtime.getAttemptState(attemptId, principal)).contextSnapshotHash
    for (const slot of d.slots.filter(s => s.unitType !== 'FORM')) {
      const sample = fixture.slots[slot.slotKey], itemId = frozen.bindings.slots.find(b => b.slotKey === slot.slotKey)!.itemId
      if (sample.type === 'SCALE') {
        const child = await db.assessment.findFirstOrThrow({ where: { compositeAttemptId: attemptId, compositeItemId: itemId } })
        const submit = await import('../../modules/scale/scale-final-submit.service')
        const input = { submissionId: randomUUID(), attemptEpoch: 1, definitionHash: hashScaleDefinition(getExecutableScalePackage(slot.instrumentKey, slot.instrumentVersion)!.definition), contextSnapshotHash, answers: sample.answers as any }
        if (anonymous) await submit.submitCompositeScaleFinal(attemptId, itemId, input, principal)
        else await submit.submitScaleAssessmentFinal({ assessmentId: child.id, ...principal, ...input })
      } else if (sample.type === 'COGNITIVE') {
        const child = await db.cognitiveSession.findFirstOrThrow({ where: { compositeAttemptId: attemptId, compositeItemId: itemId }, include: { assignment: true } })
        expect(child.randomSeed).toBe(fixture.randomSeed)
        await (await import('../../modules/cognitive/final-submit.service')).submitCognitiveSessionFinal(student, { sessionId: child.id, submissionId: randomUUID(), attemptEpoch: 1, definitionHash: child.assignment!.resolvedConfigHash!, contextSnapshotHash, trials: sample.trials as any })
      } else {
        const child = await db.situationalAttempt.findFirstOrThrow({ where: { compositeAttemptId: attemptId, compositeItemId: itemId } })
        await (await import('../../modules/situational/situational-final-submit.service')).submitSituationalAttemptFinal({ attemptId: child.id, userId: student, submissionId: randomUUID(), attemptEpoch: 1, definitionHash: child.definitionHash, instrumentVersion: child.instrumentVersion, compiledRuntimeHash: child.compiledRuntimeHash, scoringVersion: child.scoringVersion, responses: sample.responses as any, embedded: { compositeAttemptId: attemptId, compositeItemId: itemId, compositeSlotKey: compositeItemSlotKey(itemId, 'SITUATIONAL'), userId: student } })
      }
    }
    await runtime.finalizeCompositeAttemptIfReady(attemptId)
    expect((await db.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })).status).toBe('COMPLETED')
    const analysis = await import('../../modules/bundle-product/analysis')
    const report = await analysis.readReport(attemptId, 'admin')
    expect(['READY', 'UNAVAILABLE']).toContain(report.status)
    const stored = await db.bundleAnalysis.findUniqueOrThrow({ where: { id: report.analysisId } })
    const facts = decryptCognitivePayload<any>(stored.payloadEncrypted!)
    expect(canonicalHash(facts)).toBe(report.factsHash)
    expect(facts.enginePayload.kind).toBe(fixture.expectedKind)
    expect((facts.enginePayload.payload?.conclusions ?? []).map((c: any) => c.ruleId).sort()).toEqual([...fixture.expectedRuleIds].sort())
    for (const audience of ['student', 'parent', 'teacher', 'admin'] as const) {
      const view = (await analysis.readReport(attemptId, audience)).view as any
      expect(view).toBeTruthy()
      for (const e of view.evidence.filter((e: any) => e.sourceKind === 'CONTEXT_FACT')) expect(e.value).toEqual({state:'redacted'})
      for (const block of view.blocks ?? []) {
        expect(pack.report.blocks.find(b => b.blockId === block.blockId)?.audience).toContain(audience)
        expect(block.evidence.every((e: any) => e.sourceKind !== 'CONTEXT_FACT')).toBe(true)
      }
    }
    await changePackageStatus(db, actor.userId, d.bundleKey, d.bundleVersion, 'RETIRED')
    expect((await analysis.readReport(attemptId, 'admin')).factsHash).toBe(report.factsHash)
  }, 90000)
})

suite('Wave-1 Git-released content packages: install, FINAL, canonical report and audiences', () => {
  const suffix = randomUUID(), actor = { userId: randomUUID(), role: UserRole.ADMIN }
  const reviewer = randomUUID(), student = randomUUID()
  const oldKey = process.env.BUNDLE_REVIEW_SIGNING_KEY
  let db: PrismaClient, courseId: string
  let isolatedWave1: Awaited<ReturnType<(typeof import('../fixtures/isolated-test-database'))['isolatedTestDatabase']>>
  let createBundleProductService: typeof import('../../modules/bundle-product/service').createBundleProductService
  let readInstance: typeof import('../../modules/bundle-product/service').readInstance
  let runtime: typeof import('../../modules/composite/composite.service')
  let analysis: typeof import('../../modules/bundle-product/analysis')
  let submitCompositeFormSectionFinal: typeof import('../../modules/composite/final-submit.service').submitCompositeFormSectionFinal
  let submitScaleAssessmentFinal: typeof import('../../modules/scale/scale-final-submit.service').submitScaleAssessmentFinal
  let grantTrainingStandardCombinationUse: typeof import('../../modules/measurement-content/standard-combination-use').grantTrainingStandardCombinationUse
  let changeWave1Status: typeof import('../../modules/bundle-product/package-release').changePackageStatus

  beforeAll(async () => {
    vi.resetModules()
    const { isolatedTestDatabase } = await import('../fixtures/isolated-test-database')
    isolatedWave1 = await isolatedTestDatabase(['BUNDLE_PRODUCT_TEST_DATABASE_URL'], 'bundle_wave_one')
    process.env.DATABASE_URL = isolatedWave1.url!
    process.env.BUNDLE_PRODUCTS_ENABLED = 'true'
    db = new PrismaClient({ datasources: { db: { url: isolatedWave1.url } } })
    await db.user.create({ data: { id: actor.userId, username: 'c4-w1-admin-' + suffix, passwordHash: 'synthetic-only',
      role: 'TEACHER', platformRole: 'STANDARD', accountDomain: 'TRAINING', teacherApproved: true } })
    await db.user.create({ data: { id: reviewer, username: 'c4-w1-reviewer-' + suffix, passwordHash: 'synthetic-only',
      role: 'ADMIN', platformRole: 'SYSTEM_ADMIN', accountDomain: 'TRAINING' } })
    await db.user.create({ data: { id: student, username: 'c4-w1-student-' + suffix, passwordHash: 'synthetic-only', role: 'STUDENT' } })
    await db.adminEntryGrant.create({ data: { id: randomUUID(), userId: actor.userId, entry: 'TRAINING', grantedBy: reviewer } })
    courseId = (await db.course.create({ data: { creatorId: actor.userId, title: 'C4 Wave-1 synthetic smoke',
      courseCode: 'C4W1-' + suffix, courseType: 'TRAINING_COURSE', status: 'PUBLISHED' } })).id
    await db.courseStudent.create({ data: { courseId, studentId: student, status: 'ACTIVE' } })

    const { ensureGitScalePublisher } = await import('../../modules/scale/onboarding/git-release-actor')
    const { loadDeclaredScaleReleases } = await import('../../modules/scale/declarative/load')
    const { applyGitScaleReleases, lockGitReleaseSnapshot, prepareGitScaleReleases } = await import('../../modules/scale/onboarding/git-release-publication')
    const { applyBundleGitReleases, prepareBundleGitReleases } = await import('../../modules/bundle-product/git-release')
    const gitActor = await ensureGitScalePublisher(db)
    const commit = 'a'.repeat(40)
    const scaleKeys = [...new Set(wave1Cases.flatMap(({ pack }) => pack.manifest.definition.slots
      .filter(slot => slot.unitType === 'SCALE').map(slot => slot.instrumentKey)))].sort()
    const scalePlan = prepareGitScaleReleases(loadDeclaredScaleReleases(path.resolve(__dirname, '../../modules/scale/instruments'), scaleKeys))
    const bundleKeys = new Set(wave1Cases.map(({ pack }) => pack.manifest.definition.bundleKey))
    const bundlePlan = (await prepareBundleGitReleases(path.resolve(__dirname, '../../modules/assessment-bundle/packages')))
      .filter(tool => bundleKeys.has(tool.key))
    await db.$transaction(async tx => {
      await lockGitReleaseSnapshot(tx, gitActor)
      await applyGitScaleReleases(scalePlan, tx, gitActor, commit)
      await applyBundleGitReleases(bundlePlan, tx, gitActor, commit)
    }, { timeout: 90_000 })

    ;({ createBundleProductService, readInstance } = await import('../../modules/bundle-product/service'))
    runtime = await import('../../modules/composite/composite.service')
    analysis = await import('../../modules/bundle-product/analysis')
    ;({ submitCompositeFormSectionFinal } = await import('../../modules/composite/final-submit.service'))
    ;({ submitScaleAssessmentFinal } = await import('../../modules/scale/scale-final-submit.service'))
    ;({ grantTrainingStandardCombinationUse } = await import('../../modules/measurement-content/standard-combination-use'))
    ;({ changePackageStatus: changeWave1Status } = await import('../../modules/bundle-product/package-release'))
  }, 90_000)

  afterAll(async () => {
    if (db) await db.$disconnect()
    await isolatedWave1?.restore()
    if (oldKey === undefined) delete process.env.BUNDLE_REVIEW_SIGNING_KEY; else process.env.BUNDLE_REVIEW_SIGNING_KEY = oldKey
  }, 60_000)

  it.each(wave1Cases.map(c => [c.name, c] as const))('%s', async (_name, { pack, fixture }) => {
    const d = pack.manifest.definition
    const slots = d.slots.filter(s => s.unitType === 'SCALE')
    const provider = new BundleDefinitionProvider([packageEntry(pack)])
    const product = createBundleProductService(provider)
    const createInput = { requestId: randomUUID(), bundleKey: d.bundleKey, bundleVersion: d.bundleVersion,
      name: d.name, courseId, bindings: slots.map(({ slotKey }) => ({ slotKey })) }

    if (d.bundleKey === 'selfie4t_2022tk_full_profile_zh_cn') {
      await expect(product.create(actor, createInput)).rejects.toMatchObject({
        statusCode: 409, message: 'Bundle 内容尚未发布、已停用或审批失效',
      })
      const values: Record<string, any> = Object.fromEntries(
        Object.entries(fixture.context).map(([k, v]) => [k, { state: 'present', value: v }]),
      )
      for (const slot of slots) {
        const sample = fixture.slots[slot.slotKey]
        if (sample.type !== 'SCALE') throw new Error('Expected SCALE fixture')
        const scored = scoreScale(getExecutableScalePackage(slot.instrumentKey, slot.instrumentVersion)!.definition, sample.answers as any)
        expect(scored.quality.status).toBe('interpretable')
        const metrics = Object.fromEntries(scored.scores.map(score => [score.key, score.value]))
        for (const ev of pack.evidence.filter(e => e.slotKey === slot.slotKey)) {
          values[ev.evidenceKey] = { state: 'present', value: metrics[ev.selector] }
        }
      }
      const cloned = structuredClone(pack)
      cloned.fixtures.valid = { ...cloned.fixtures.valid, values }
      expect(() => verifyPackageFixtures(cloned)).not.toThrow()
      await changeWave1Status(db, reviewer, d.bundleKey, d.bundleVersion, 'RETIRED')
      return
    }

    for (const slot of slots) {
      const [releaseRow] = await db.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM survey_standard_releases WHERE combination_hash = ${slot.standardCombinationHash} AND state = 'ONLINE'
      `
      await grantTrainingStandardCombinationUse(actor.userId, releaseRow.id, {
        requestId: randomUUID(), userId: actor.userId, combinationHash: slot.standardCombinationHash!,
      }, {
        tokenVersion: 0, adminSessionId: randomUUID(),
        adminVerifiedAt: Math.floor(Date.now() / 1000), adminAuthenticationMethod: 'TOTP',
      })
    }

    let row = await product.create(actor, createInput)
    row = await product.publish(actor, row.id, row.revision)
    const started = await runtime.startUserAttempt(student, row.id)
    const attemptId = started.attempt.id
    const principal = { userId: student }
    const instance = await db.bundleInstance.findUniqueOrThrow({ where: { compositeId: row.id } })
    const frozen = readInstance(instance)
    if (frozen.bindings.context.length) {
      const section = await db.compositeFormSection.findFirstOrThrow({ where: { compositeAssessmentId: row.id }, include: { items: true } })
      await submitCompositeFormSectionFinal({
        attemptId, sectionId: section.id, ...principal, submissionId: randomUUID(), attemptEpoch: 1,
        definitionHash: (started.attempt.currentItem as any).definitionHash,
        answers: section.items.map(i => {
          const key = frozen.bindings.context.find(c => c.itemId === i.id)!.contextKey
          return { formItemId: i.id, value: fixture.context[key] == null ? null : String(fixture.context[key]) }
        }),
      })
    }
    const contextSnapshotHash = (await runtime.getAttemptState(attemptId, principal)).contextSnapshotHash
    for (const slot of slots) {
      const sample = fixture.slots[slot.slotKey], itemId = frozen.bindings.slots.find(b => b.slotKey === slot.slotKey)!.itemId
      if (sample.type !== 'SCALE') throw new Error('Expected SCALE fixture')
      const child = await db.assessment.findFirstOrThrow({ where: { compositeAttemptId: attemptId, compositeItemId: itemId } })
      await submitScaleAssessmentFinal({
        assessmentId: child.id, ...principal, submissionId: randomUUID(), attemptEpoch: 1,
        definitionHash: hashScaleDefinition(getExecutableScalePackage(slot.instrumentKey, slot.instrumentVersion)!.definition),
        contextSnapshotHash, answers: sample.answers as any,
      })
    }
    await runtime.finalizeCompositeAttemptIfReady(attemptId)
    expect((await db.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })).status).toBe('COMPLETED')
    const report = await analysis.readReport(attemptId, 'admin')
    expect(['READY', 'UNAVAILABLE']).toContain(report.status)
    const stored = await db.bundleAnalysis.findUniqueOrThrow({ where: { id: report.analysisId } })
    const facts = decryptCognitivePayload<any>(stored.payloadEncrypted!)
    expect(canonicalHash(facts)).toBe(report.factsHash)
    expect(facts.enginePayload.kind).toBe(fixture.expectedKind)
    expect((facts.enginePayload.payload?.conclusions ?? []).map((c: any) => c.ruleId).sort()).toEqual([...fixture.expectedRuleIds].sort())
    for (const audience of ['student', 'parent', 'teacher', 'admin'] as const) {
      const view = (await analysis.readReport(attemptId, audience)).view as any
      expect(view).toBeTruthy()
      for (const e of view.evidence.filter((e: any) => e.sourceKind === 'CONTEXT_FACT')) expect(e.value).toEqual({ state: 'redacted' })
      for (const block of view.blocks ?? []) {
        expect(pack.report.blocks.find(b => b.blockId === block.blockId)?.audience).toContain(audience)
        expect(block.evidence.every((e: any) => e.sourceKind !== 'CONTEXT_FACT')).toBe(true)
      }
    }
    await changeWave1Status(db, reviewer, d.bundleKey, d.bundleVersion, 'RETIRED')
    expect((await analysis.readReport(attemptId, 'admin')).factsHash).toBe(report.factsHash)
  }, 90000)
})
