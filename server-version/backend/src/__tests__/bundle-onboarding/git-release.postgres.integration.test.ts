import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { hashDeclarativePackage, type DeclarativePackage } from '../../modules/assessment-bundle/onboarding/contract'
import { packageEntry } from '../../modules/assessment-bundle/onboarding/catalog'
import { writePackage } from '../../modules/assessment-bundle/onboarding/loader'
import { scaffoldPackage } from '../../modules/assessment-bundle/onboarding/template'
import { applyBundleGitReleases, prepareBundleGitReleases } from '../../modules/bundle-product/git-release'
import { assertPackageAdmission, changePackageStatus, installPackage, publishPackage } from '../../modules/bundle-product/package-release'
import { BundleDefinitionProvider } from '../../modules/bundle-product/definition-provider'
import { createBundleProductService } from '../../modules/bundle-product/service'
import { grantTrainingStandardCombinationUse } from '../../modules/measurement-content/standard-combination-use'
import { loadDeclaredScaleReleases } from '../../modules/scale/declarative/load'
import { applyGitScaleReleases, lockGitReleaseSnapshot, prepareGitScaleReleases } from '../../modules/scale/onboarding/git-release-publication'
import { ensureGitScalePublisher } from '../../modules/scale/onboarding/git-release-actor'
import { publishStaticMeasurementFixture } from '../fixtures/published-measurement'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('BUNDLE_GIT_TEST_DATABASE_URL', 'RELEASE_INTEGRATION_DATABASE_URL')
const suite = url ? describe : describe.skip
const commit = 'a'.repeat(40)
suite('declared Bundle releases in an isolated PostgreSQL transaction', () => {
  let db: PrismaClient, actor: string, systemAdmin: string, root: string
  const suffix = randomUUID().replaceAll('-', '')
  const key = 'bundle_git_' + suffix
  const manual = 'bundle_manual_' + suffix
  const packageKeys = [key, manual]
  const releaseWhere = (bundleKey: string, bundleVersion = '1.0.0') => ({ bundleKey_bundleVersion: { bundleKey, bundleVersion } })
  const manifest = (bundleKey: string, releases: unknown[]) =>
    fs.writeFileSync(path.join(root, bundleKey, 'releases.json'), JSON.stringify({ schemaVersion: 1, toolKey: bundleKey, releases }))
  const declaration = (pack: DeclarativePackage, state: 'ONLINE' | 'HOLD' | 'WITHDRAWN' | 'RETIRED', replaces?: string) => {
    const contentHash = hashDeclarativePackage(pack)
    return { releaseKey: pack.manifest.definition.bundleVersion, contentHash, state, allowedEntries: ['SURVEY'],
      ...(state === 'ONLINE' ? { review: { contentHash, claims: ['independent_summary'] } } : {}),
      ...(replaces ? { replaces } : {}) }
  }
  const sync = async (who = actor) => {
    const prepared = await prepareBundleGitReleases(root)
    return db.$transaction(tx => applyBundleGitReleases(prepared, tx, who, commit), { timeout: 30_000 })
  }
  const read = (bundleKey: string, version?: string) => db.bundlePackageRelease.findUniqueOrThrow({ where: releaseWhere(bundleKey, version) })
  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    db = new PrismaClient({ datasources: { db: { url } } })
    actor = await ensureGitScalePublisher(db)
    systemAdmin = (await db.user.create({ data: { username: 'bundle-git-fixture-' + suffix,
      passwordHash: 'unusable-fixture', platformRole: 'SYSTEM_ADMIN', role: 'TEACHER', accountDomain: 'TRAINING' } })).id
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-git-lifecycle-'))
  })
  afterAll(async () => {
    if (db) {
      await db.surveyEvent.deleteMany({ where: { action: 'GIT_BUNDLE_RELEASE_SYNCED', OR: packageKeys.map(key => ({ metadata: { path: ['bundleKey'], equals: key } })) } })
      await db.bundlePackageRelease.deleteMany({ where: { bundleKey: { in: packageKeys } } })
      if (systemAdmin) await db.user.deleteMany({ where: { id: systemAdmin } })
      await db.$disconnect()
    }
    if (root) fs.rmSync(root, { force: true, recursive: true })
  })

  it('applies explicit state, replays without writes, preserves manual holds and rolls back failed replacement', async () => {
    const original = scaffoldPackage(key)
    writePackage(path.join(root, key, '1.0.0'), original)
    expect(await sync()).toEqual([])
    manifest(key, [{ ...declaration(original, 'ONLINE'), allowedEntries: ['TRAINING', 'SCHOOL', 'TEACHER', 'SURVEY'] }])
    await expect(sync(systemAdmin)).rejects.toThrow('BUNDLE_GIT_AUTHORITY_REQUIRED')
    const slot = original.manifest.definition.slots[0]
    await publishStaticMeasurementFixture(db, { instrumentKey: slot.instrumentKey, instrumentVersion: slot.instrumentVersion })
    expect(await sync()).toMatchObject([{ key, action: 'PUBLISHED' }])
    const first = await read(key)
    expect(first).toMatchObject({ installedBy: actor, publishedBy: actor, status: 'PUBLISHED',
      review: { source: 'SYSTEM_GIT_RELEASE', gitCommitSha: commit, claims: ['independent_summary'] } })
    expect(first.review).not.toHaveProperty('reviewerId')
    expect(first.review).not.toHaveProperty('signature')
    expect((await db.surveyToolPolicy.findMany({where:{resourceKey:`bundle-release:${first.id}`,fingerprint:first.contentHash,decision:'APPROVED'},
      orderBy:{product:'asc'},select:{product:true}})).map(row=>row.product)).toEqual(['SCHOOL','SURVEY','TEACHER','TRAINING'])
    expect(await sync()).toMatchObject([{ action: 'UNCHANGED', releaseId: first.id }])
    expect(await read(key)).toEqual(first)
    const receipts = await db.surveyEvent.findMany({ where: {
      action: 'GIT_BUNDLE_RELEASE_SYNCED', metadata: { path: ['releaseId'], equals: first.id },
    } })
    expect(receipts).toMatchObject([{ metadata: {
      toolKey: key, releaseKey: '1.0.0', state: 'ONLINE', effectiveState: 'ONLINE', allowedEntries: ['SCHOOL','SURVEY','TEACHER','TRAINING'],
    } }])

    const changedReview = declaration(original, 'ONLINE')
    manifest(key, [{ ...changedReview, review: { ...changedReview.review, claims: ['independent_summary', 'joint_conclusion'] } }])
    await expect(sync()).rejects.toThrow('BUNDLE_GIT_REVIEW_IMMUTABLE')
    expect(await read(key)).toEqual(first)

    const next = structuredClone(original)
    next.manifest.definition.bundleVersion = '2.0.0'
    next.manifest.definition.slots[0] = { ...slot, unitType: 'SCALE', instrumentKey: 'sci8_zh_cn_research',
      valueSelectors: ['sleep_condition'] }
    next.evidence[0].selector = 'sleep_condition'
    writePackage(path.join(root, key, '2.0.0'), next)
    manifest(key, [declaration(original, 'ONLINE'), declaration(next, 'ONLINE', '1.0.0')])
    await expect(sync()).rejects.toThrow('BUNDLE_GIT_SCALE_NOT_ONLINE')
    expect(await db.bundlePackageRelease.findUnique({ where: releaseWhere(key, '2.0.0') })).toBeNull()
    expect(await read(key)).toEqual(first)

    manifest(key, [declaration(original, 'HOLD')])
    expect(await sync()).toMatchObject([{ state: 'HOLD', action: 'UNCHANGED' }])
    expect(await read(key)).toEqual(first)

    const replacement = structuredClone(original)
    replacement.manifest.definition.bundleVersion = '2.1.0'
    writePackage(path.join(root, key, '2.1.0'), replacement)
    manifest(key, [declaration(original, 'ONLINE'), declaration(replacement, 'ONLINE', '1.0.0')])
    expect(await sync()).toMatchObject([
      { releaseKey: '1.0.0', state: 'ONLINE', effectiveState: 'WITHDRAWN', action: 'WITHDRAWN', releaseId: first.id },
      { releaseKey: '2.1.0', state: 'ONLINE', action: 'PUBLISHED' },
    ])
    expect(await read(key)).toMatchObject({ content: first.content, review: first.review, status: 'HOLD' })
    expect((await read(key, '2.1.0')).status).toBe('PUBLISHED')

    manifest(key, [declaration(original, 'ONLINE'), declaration(replacement, 'WITHDRAWN')])
    expect(await sync()).toMatchObject([{ action: 'WITHDRAWN' }, { action: 'RESTORED', releaseId: first.id }])
    expect(await read(key)).toMatchObject({ content: first.content, status: 'PUBLISHED' })
    expect((await read(key, '2.1.0')).status).toBe('HOLD')

    await changePackageStatus(db, systemAdmin, key, '2.1.0', 'HOLD')
    const operatorHold = await read(key, '2.1.0')
    manifest(key, [declaration(original, 'ONLINE'), declaration(replacement, 'ONLINE', '1.0.0')])
    expect(await sync()).toMatchObject([{ action: 'WITHDRAWN' }, { action: 'MANUAL_HOLD' }])
    expect((await read(key)).status).toBe('HOLD')
    expect(await read(key, '2.1.0')).toEqual(operatorHold)

    manifest(key, [declaration(original, 'ONLINE')])
    expect(await sync()).toMatchObject([{ action: 'RESTORED', releaseId: first.id }])
    await changePackageStatus(db, systemAdmin, key, '1.0.0', 'HOLD')
    expect(await sync()).toMatchObject([{ action: 'MANUAL_HOLD', releaseId: first.id }])
    const predecessorHold = await read(key)
    expect(predecessorHold.status).toBe('HOLD')
    manifest(key, [declaration(original, 'WITHDRAWN'), declaration(replacement, 'ONLINE', '1.0.0')])
    await expect(sync()).rejects.toThrow('BUNDLE_GIT_REPLACEMENT_PREDECESSOR_CHANGED')
    expect(await read(key)).toEqual(predecessorHold)
  }, 45_000)

  it('keeps a release published by a person outside Git lifecycle control', async () => {
    fs.rmSync(path.join(root, key, 'releases.json'), { force: true })
    const pack = scaffoldPackage(manual)
    writePackage(path.join(root, manual, '1.0.0'), pack)
    await installPackage(db, systemAdmin, pack)
    const first = await publishPackage(db, systemAdmin, manual, '1.0.0', declaration(pack, 'ONLINE').review)
    manifest(manual, [declaration(pack, 'ONLINE')])
    expect(await sync()).toMatchObject([{ key: manual, action: 'MANUAL' }])
    manifest(manual, [declaration(pack, 'WITHDRAWN')])
    await expect(sync()).rejects.toThrow('BUNDLE_GIT_MANUAL_RELEASE_CONFLICT')
    expect(await read(manual)).toEqual(first)
  })

  it('publishes the exact Wave 1 dependencies and requires exact use to create a Training Bundle', async () => {
    vi.stubEnv('BUNDLE_PRODUCTS_ENABLED', 'true')
    vi.stubEnv('DATA_ENCRYPTION_KEY', process.env.DATA_ENCRYPTION_KEY || 'a'.repeat(64))
    try {
      const wave = await prepareBundleGitReleases(path.resolve('src/modules/assessment-bundle/packages'))
      const plan = wave.filter(tool => ['learning_motivation_math_support', 'learning_habits_resilience_zh_cn',
        'selfie4t_2022tk_full_profile_zh_cn'].includes(tool.key))
      const releases = plan.flatMap(tool => tool.releases)
      const math = releases.find(release => release.pack.manifest.definition.bundleKey === 'learning_motivation_math_support')!
      const slots = math.pack.manifest.definition.slots.filter(slot => slot.unitType === 'SCALE')
      const scaleKeys = [...new Set(releases.flatMap(release => release.pack.manifest.definition.slots
        .filter(slot => slot.unitType === 'SCALE').map(slot => slot.instrumentKey)))].sort()
      const scales = prepareGitScaleReleases(loadDeclaredScaleReleases(path.resolve('src/modules/scale/instruments'), scaleKeys))
      await db.$transaction(async tx => {
        await lockGitReleaseSnapshot(tx, actor)
        await applyGitScaleReleases(scales, tx, actor, commit)
        await applyBundleGitReleases(plan, tx, actor, commit)
      }, { timeout: 90_000 })
      for (const release of releases) {
        for (const product of ['TRAINING', 'SCHOOL', 'TEACHER', 'SURVEY'] as const) {
          const admit = db.$transaction(tx => assertPackageAdmission(tx, release.pack, product))
          if (release.allowedEntries.includes(product)) await expect(admit).resolves.toMatchObject({ status: 'PUBLISHED' })
          else await expect(admit).rejects.toThrow()
        }
      }
      const teacher = await db.user.create({ data: { username: 'wave1-teacher-' + suffix, passwordHash: 'fixture-only',
        role: 'TEACHER', platformRole: 'STANDARD', teacherApproved: true, accountDomain: 'TRAINING' } })
      const issuer = await db.user.create({ data: { username: 'wave1-issuer-' + suffix, passwordHash: 'fixture-only',
        role: 'ADMIN', platformRole: 'SYSTEM_ADMIN', accountDomain: 'TRAINING' } })
      await db.adminEntryGrant.create({ data: { id: randomUUID(), userId: teacher.id, entry: 'TRAINING', grantedBy: issuer.id } })
      const course = await db.course.create({ data: { creatorId: teacher.id, title: 'Synthetic class',
        courseCode: 'wave1-' + suffix, courseType: 'TRAINING_COURSE', status: 'PUBLISHED' } })
      const service = createBundleProductService(new BundleDefinitionProvider([packageEntry(math.pack)]))
      const teacherActor = { userId: teacher.id, role: 'ADMIN' as const }
      const input = { requestId: randomUUID(), bundleKey: 'learning_motivation_math_support', bundleVersion: '0.2.0',
        name: 'Synthetic Training delivery', courseId: course.id, bindings: slots.map(({slotKey}) => ({slotKey})) }
      await expect(service.create(teacherActor, input)).rejects.toThrow('Training 使用授权不可用')
      for (const slot of slots) {
        const [row] = await db.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM survey_standard_releases WHERE combination_hash = ${slot.standardCombinationHash} AND state = 'ONLINE'
        `
        await grantTrainingStandardCombinationUse(teacher.id, row.id, { requestId: randomUUID(), userId: teacher.id,
          combinationHash: slot.standardCombinationHash }, { tokenVersion: 0, adminSessionId: randomUUID(),
          adminVerifiedAt: Math.floor(Date.now()/1000), adminAuthenticationMethod: 'TOTP' })
      }
      const created = await service.create(teacherActor, input)
      const placed = await service.publish(teacherActor, created.id, created.revision)
      expect(placed.status).toBe('PUBLISHED')
      expect(placed.items.filter(item => item.type === 'SCALE').map(item => item.standardCombinationSource))
        .toEqual(slots.map(slot => expect.objectContaining({ reference: expect.objectContaining({
          combination: expect.objectContaining({ combinationHash: slot.standardCombinationHash }),
        }) })))
    } finally {
      await prisma.$disconnect()
      vi.unstubAllEnvs()
    }
  }, 90_000)
})
