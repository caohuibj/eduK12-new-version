import { randomBytes, randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { publicTemplatesForDatabase } from '../../modules/assessment-runtime/public-templates'
import { preparePublishedCognitiveProfile, cognitiveProfilePolicyIdentity } from '../../modules/assessment-authorization/cognitive-profile-source'
import { saveCognitiveProfileArtifact } from '../../modules/assessment-authorization/cognitive-profile-artifact'
import { approveCognitiveProfileEntryPolicies } from '../../modules/assessment-governance/tool-entry-policy'
import { seeds as goNoGo } from '../../modules/cognitive/tasks/gonogo/seeds'
import { seeds as trailMaking } from '../../modules/cognitive/tasks/trailmaking/seeds'
import { seeds as embeddedFigures } from '../../modules/cognitive/tasks/embeddedfigures/seeds'
import { createToolLicense, readToolLicense } from '../../modules/tool-licensing/management'
import { seeds as stopSignal } from '../../modules/cognitive/tasks/sst/seeds'
import type { CognitiveSeed } from '../../modules/cognitive/task-seed.types'
import { cognitiveMeasurementRelease } from '../../modules/measurement-content/cognitive'
import { publishContentRelease } from '../../modules/measurement-content/repository'
import type { ToolLicenseProduct } from '../../modules/tool-licensing/contracts'
import {
  getLicenseToolDetails, listCurrentLicenseSet, listLicenseTaxonomy, listLicenseTools, requireLicenseTools,
} from '../../modules/tool-licensing/directory'
import { loadPackage } from '../../modules/assessment-bundle/onboarding/loader'

const database = new URL(process.env.DATABASE_URL ?? 'postgresql://localhost/no_database')
const enabled = ['localhost','127.0.0.1'].includes(database.hostname)
  && database.pathname === '/tool_licensing_test' && process.env.TOOL_LICENSING_TEST_DB === '1'
const products: ToolLicenseProduct[] = ['SCHOOL', 'TEACHER', 'TRAINING', 'SURVEY']

// Keep each published identity local to this test so the suite can run again on
// the same migrated database, including for immutable publication artifacts.
async function isolated(run: (tx: Prisma.TransactionClient, actorId: string) => Promise<void>) {
  const complete = new Error('rollback catalog test')
  try {
    await prisma.$transaction(async tx => {
      const actor = await tx.user.create({data:{
        username: 'taxonomy-' + randomUUID(), passwordHash: '-', role: 'ADMIN', platformRole: 'SYSTEM_ADMIN',
      }})
      await run(tx, actor.id)
      throw complete
    }, {timeout: 30_000})
  } catch (error) {
    if (error !== complete) throw error
  }
}

async function profile(tx: Prisma.TransactionClient, actorId: string, seed: CognitiveSeed, allowed: ToolLicenseProduct[],
  profiles: Array<'experience' | 'standard' | 'research'> = ['experience']) {
  const release = await publishContentRelease(tx, cognitiveMeasurementRelease({
    ...seed, localId:seed.testType, version:seed.configVersion, scope:{kind:'PLATFORM'},
  }), actorId)
  const config = await tx.cognitiveTestConfig.create({data:{
    ...seed, config:seed.config as Prisma.InputJsonObject, status:'PUBLISHED', measurementReleaseId:release.releaseId,
  }})
  for (const selected of profiles) {
    const {artifact} = await preparePublishedCognitiveProfile(tx, config.id, selected)
    const {identity, artifactHash} = await saveCognitiveProfileArtifact(artifact, publicTemplatesForDatabase(tx))
    await approveCognitiveProfileEntryPolicies(tx, cognitiveProfilePolicyIdentity(config.id, selected, artifactHash),
      allowed, actorId, 'Synthetic taxonomy lookup')
    await tx.assessmentManagementEvent.create({data:{actorId,resourceId:config.id,action:'COGNITIVE_PROFILE_APPROVED',metadata:{
      artifactHash, artifactFormatVersion:2, configuration:identity, executionRequirements:{
        hasPresentation:artifact.execution?.presentation != null, referenceCount:artifact.execution?.referenceDefinitions.length ?? 0,
      },
    }}})
  }
  return config
}

describe.skipIf(!enabled)('cognitive taxonomy on the eligible licensing directory', () => {
  beforeEach(() => {
    vi.stubEnv('BUNDLE_PRODUCTS_ENABLED','true')
    vi.stubEnv('DATA_ENCRYPTION_KEY',randomBytes(32).toString('hex'))
  })
  afterEach(() => vi.unstubAllEnvs())
  afterAll(async () => {await prisma.$disconnect()})

  it('counts a license once across eligible versions and honors each product approval on every search path', async () => {
    await isolated(async (tx, actorId) => {
      const first = await profile(tx,actorId,goNoGo[0],products)
      await profile(tx,actorId,{...goNoGo[0],configVersion:'1.0.0-school-fixture',name:'School-only Go/No-Go'},['SCHOOL'])
      await profile(tx,actorId,stopSignal[0],['SCHOOL'])
      const goKey = 'COGNITIVE:gonogo'
      const stopKey = 'COGNITIVE:sst'
      for (const product of products) {
        const {domains} = await listLicenseTaxonomy(tx,product)
        const execution = domains.find(term => term.key === '07')
        expect(execution?.constructs.find(term => term.key === '07.01')?.count).toBe(1)
        expect(execution?.constructs.find(term => term.key === '07.02')?.count).toBe(product === 'SCHOOL' ? 1 : 0)
        const exact = await listLicenseTools(tx,product,{q:'反应抑制', domains:'07', constructs:'07.01'})
        expect(exact.list.map(row => row.key)).toEqual([goKey])
        const {versions} = await getLicenseToolDetails(tx,product,{key:goKey})
        expect(versions).toHaveLength(product === 'SCHOOL' ? 2 : 1)
        expect(versions.every(v => v.metrics.length && v.rationale && v.primaryPath.includes('优势反应克制'))).toBe(true)
        expect((await listCurrentLicenseSet(tx,product,{domains:'07',q:'反应抑制'})).list.map(row => row.key).sort())
          .toEqual(product === 'SCHOOL' ? [goKey,stopKey] : [goKey])
      }
      await tx.surveyToolPolicy.updateMany({where:{product:'SURVEY',resourceKey:'cognitive-profile:'+first.id+':experience'},data:{paused:true}})
      expect((await listCurrentLicenseSet(tx,'SURVEY',{key:goKey})).list).toEqual([])
      expect((await getLicenseToolDetails(tx,'SURVEY',{key:goKey})).versions).toEqual([])
      await expect(requireLicenseTools(tx,'SURVEY',[goKey])).rejects.toMatchObject({statusCode:403})
    })
  }, 35_000)

  it('uses the eligible construct for each version of the same native tool', async () => {
    await isolated(async (tx,actorId) => {
      const key='COGNITIVE:embeddedfigures'
      const legacy=embeddedFigures.find(seed => seed.engineVersion==='1.0.0')!
      const current=embeddedFigures.find(seed => seed.engineVersion==='1.1.0')!
      await profile(tx,actorId,legacy,['TRAINING','SCHOOL'])
      await profile(tx,actorId,current,['TRAINING'])
      const results=await listLicenseTools(tx,'TRAINING',{key})
      expect(results.list[0]?.taxonomy?.primaryPath).toContain('图形分解与空间构造')
      expect(results.list[0]?.taxonomy?.scope).toContain('多个配置')
      expect((await listLicenseTools(tx,'SCHOOL',{key})).list[0]?.taxonomy?.primaryPath).toContain('视觉辨别与物体识别')
      const byLegacy=await getLicenseToolDetails(tx,'TRAINING',{key,constructs:'01.01'})
      expect(byLegacy.versions.filter(v=>v.matched).map(v=>v.primaryPath)).toEqual(['感觉与知觉 → 视觉辨别与物体识别'])
      expect((await listLicenseTools(tx,'SCHOOL',{key,constructs:'02.02'})).list).toEqual([])
    })
  }, 35_000)

  it('binds trail-making flexibility to reviewed alternating profiles, including under a shared license', async () => {
    await isolated(async (tx,actorId) => {
      const source=await profile(tx,actorId,trailMaking[0],['TEACHER','SCHOOL'],['experience','standard'])
      await profile(tx,actorId,{...trailMaking[0],configVersion:'unreviewed-ab'},['TEACHER','SCHOOL'],['standard'])
      await tx.surveyToolPolicy.updateMany({where:{product:'TEACHER',resourceKey:'cognitive-profile:'+source.id+':standard'},data:{paused:true}})
      const key='COGNITIVE:trailmaking'
      const selector={key,constructs:'07.04'}
      const school=await getLicenseToolDetails(tx,'SCHOOL',selector)
      expect(school.versions.filter(v=>v.matched).map(v=>v.version)).toEqual([expect.stringContaining('1.0.0 · standard')])
      expect(school.versions.filter(v=>!v.matched)).toHaveLength(2)
      expect((await listCurrentLicenseSet(tx,'SCHOOL',selector)).list.map(row=>row.key)).toEqual([key])
      expect((await listCurrentLicenseSet(tx,'TEACHER',selector)).list).toEqual([])
      expect((await listLicenseTools(tx,'TEACHER',{key,constructs:'03.03'})).list.map(row=>row.key)).toEqual([key])
      const count=async(product: ToolLicenseProduct)=>(await listLicenseTaxonomy(tx,product)).domains
        .find(domain=>domain.key==='07')?.constructs.find(child=>child.key==='07.04')?.count
      expect(await count('SCHOOL')).toBe(1)
      expect(await count('TEACHER')).toBe(0)
    })
  },35_000)

  it('signs a classified selection, reads back its commercial scope, and rejects signing a stale selection', async()=>{
    const id=randomUUID()
    const actorUserId=randomUUID()
    const actor={actorUserId,actorSession:{adminSessionId:randomUUID(),adminVerifiedAt:Math.floor(Date.now()/1000),
      adminAuthenticationMethod:'TOTP' as const,tokenVersion:0}}
    const product='SCHOOL'
    const subjectId=randomUUID()
    const config=await prisma.$transaction(async tx=>{
      await tx.user.create({data:{id:actorUserId,username:'taxonomy-signer-'+id,passwordHash:'-',role:'ADMIN',platformRole:'SYSTEM_ADMIN'}})
      await tx.organization.create({data:{id:subjectId,name:'taxonomy-school-'+id,productDomain:'SCHOOL',createdByUserId:actorUserId}})
      await tx.$executeRaw`INSERT INTO education_product_entitlements(organization_id,product,granted_by_user_id)
        VALUES (${subjectId},'HUISCHOOL',${actorUserId})`
      return profile(tx,actorUserId,{...stopSignal[0],configVersion:'directory-'+id},[product])
    })
    const key='COGNITIVE:sst'
    const query={q:'反应抑制',constructs:'07.02',key}
    const policy={product,resourceKey:'cognitive-profile:'+config.id+':experience'}
    try {
      const matches=await listCurrentLicenseSet(prisma,product,query)
      expect(matches.list.map(v=>v.key)).toEqual([key])
      const request={
        product, subjectId, requestId:randomUUID(),tools:matches.list.map(v=>({key:v.key,limit:10})),reason:'Synthetic taxonomy selection',
        startsAt:new Date(Date.now()-60_000).toISOString(), expiresAt:new Date(Date.now()+60_000).toISOString(),
      }
      await createToolLicense(actor,request)
      expect((await readToolLicense(request.requestId)).tools).toMatchObject([{key,limit:10}])
      await prisma.surveyToolPolicy.updateMany({where:policy,data:{paused:true}})
      expect((await listCurrentLicenseSet(prisma,product,query)).list).toEqual([])
      const nextPeriod={...request,requestId:randomUUID(),startsAt:request.expiresAt,
        expiresAt:new Date(Date.parse(request.expiresAt)+60_000).toISOString()}
      await expect(createToolLicense(actor,nextPeriod)).rejects.toMatchObject({statusCode:403})
      expect((await readToolLicense(request.requestId)).tools).toMatchObject([{key,limit:10}])
    } finally {
      await prisma.surveyToolPolicy.updateMany({where:policy,data:{paused:true}})
    }
  }, 35_000)

  it('keeps reviewed suite versions and unclassified older versions distinguishable under the same commercial key', async () => {
    await isolated(async (tx,actorId) => {
      const key = 'integrated_gonogo_adexi_adult_zh_cn_v1'
      const content = loadPackage('src/modules/assessment-bundle/packages/'+key+'/1.1.0')
      for (const version of ['1.1.0','0.9.9']) {
        const fixture = {...content, manifest:{...content.manifest,definition:{...content.manifest.definition,bundleVersion:version}}}
        await tx.bundlePackageRelease.create({data:{bundleKey:key,bundleVersion:version,contentHash:canonicalHash(fixture),
          content:fixture as unknown as Prisma.InputJsonObject,status:'PUBLISHED',installedBy:actorId}})
      }
      const query = {key:'BUNDLE:'+key,suite:'all',domains:'07'}
      const matches = await listCurrentLicenseSet(tx,'TRAINING',query)
      expect(matches.list.map(tool => tool.key)).toEqual([query.key])
      expect((await listCurrentLicenseSet(tx,'TRAINING',{...query,suite:'neuropsychological-battery'})).list).toEqual([])
      const {versions} = await getLicenseToolDetails(tx,'TRAINING',query)
      expect(versions.filter(v => v.matched)).toHaveLength(1)
      expect(versions.find(v => v.matched)?.version).toContain('1.1.0')
      expect(versions.find(v => !v.matched)?.version).toContain('0.9.9')
      // Survey also admits standalone governed packages whose commercial keys can
      // coincide with native bundles. Only a verified frozen source supplies taxonomy.
      const id=randomUUID(),trial=randomUUID(),fingerprint=canonicalHash({id})
      await tx.$executeRaw`INSERT INTO survey_governed_tools
        (id,family,tool_key,tool_version,title,snapshot,snapshot_hash,reference,submitted_by)
        VALUES (${id},'BUNDLE',${key},'1.1.0','Synthetic unrelated package','{}',${fingerprint},'{}',${actorId})`
      await tx.$executeRaw`INSERT INTO survey_governed_trials(id,tool_id,run_id,case_index,result,result_hash)
        SELECT ${trial}||i,${id},${trial},i,'{}',${fingerprint} FROM generate_series(0,2) i`
      await tx.$executeRaw`UPDATE survey_governed_tools SET state='ONLINE',approved_by=${actorId},latest_trial=${trial} WHERE id=${id}`
      await tx.surveyToolPolicy.create({data:{product:'SURVEY',resourceKey:'governed-release:'+id,fingerprint,
        decision:'APPROVED',reason:'Synthetic unclassified governed package',reviewedBy:actorId}})
      expect((await listLicenseTools(tx,'SURVEY',{key:query.key})).list.map(row=>row.key)).toEqual([query.key])
      expect((await listLicenseTools(tx,'SURVEY',query)).list).toEqual([])
    })
  })

  it('joins tags with text before pagination and selects precisely the matching keys across pages', async () => {
    await isolated(async (tx,actorId) => {
      const prefix = 'paging-'+randomUUID()
      const keys = Array.from({length:30},(_,i) => prefix+'-'+String(i).padStart(2,'0'))
      await tx.bundlePackageRelease.createMany({data:keys.map((key,i) => ({
        bundleKey:key,bundleVersion:'1.0.0',contentHash:canonicalHash(key),status:'PUBLISHED',installedBy:actorId,
        content:{manifest:{definition:{name:i<28?'target '+key:'control '+key,respondentTypes:['SELF'],initiationModes:['TEACHER_ASSIGNMENT']}}},
      }))})
      await tx.toolCatalogTagSet.createMany({data:keys.slice(1).map(key => ({
        product:'SCHOOL',toolKey:'BUNDLE:'+key,labels:[{key:'taxonomy-fixture',label:'taxonomy-fixture'}],updatedBy:actorId,
      }))})
      const filter={q:'target '+prefix,tag:'taxonomy-fixture'}
      const first=await listLicenseTools(tx,'SCHOOL',filter)
      const next=await listLicenseTools(tx,'SCHOOL',{...filter,page:2})
      expect(first.hasMore).toBe(true)
      expect(next.hasMore).toBe(false)
      const pageKeys=[...first.list,...next.list].map(row=>row.key)
      expect(pageKeys).toEqual(keys.slice(1,28).map(key=>'BUNDLE:'+key))
      expect((await listCurrentLicenseSet(tx,'SCHOOL',filter)).list.map(row=>row.key)).toEqual(pageKeys)
      expect((await listCurrentLicenseSet(tx,'TEACHER',filter)).list).toEqual([])
    })
  })
})
