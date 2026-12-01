import { changeSurveyToolPolicy } from '../../modules/survey/library-admin.service'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { prisma as db } from '../../config/database'
import { syncFormGitReleases } from '../../modules/form/git-release'
import { ensureGitScalePublisher } from '../../modules/scale/onboarding/git-release-actor'
import { issueAdminContentRoot, revokeAdminContentGrant } from '../../modules/measurement-content/admin-authority.service'
import { listEducationPublicSources } from '../../modules/education-tools/public-source.catalog'
import { createPrivateTool, updatePrivateTool, freezePrivateTool } from '../../modules/education-tools/private-tool.service'
import { listTeachingEvaluationForms } from '../../modules/teaching-evaluation/bank'
import { candidateArtifact } from '../../modules/teaching-evaluation/declaration'
import { registerTeachingEvaluationCandidate, approveGovernedTool, governedCatalog, approvedComponent, assertGovernedEntryAllowed } from '../../modules/survey/governed-tool.service'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { requireLicenseTools } from '../../modules/tool-licensing/directory'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from './integration-env'

const url = integrationDatabaseUrl('RELEASE_INTEGRATION_DATABASE_URL')
const forms = [
  ['ctqi_s_g05_mat_ab', 'STUDENT_REPORT'], ['ctqi_t_g05_mat_full', 'SELF'],
  ['ctqi_p_g05_mat_full', 'EXPERT_REPORT'], ['ctqi_e_g05_mat_full', 'EXPERT_REPORT'],
] as const
const templateRoot = resolve(__dirname, '../../modules/form/templates')

;(url ? describe : describe.skip)('fixed teaching evaluation releases', () => {
  afterAll(() => db.$disconnect())
  it('registers a reviewable candidate once and requires separate administrator approval before use', async () => {
    requireIsolatedReleaseDatabase(url!)
    await ensureGitScalePublisher(db)
    const source = [...listTeachingEvaluationForms()].find(form => form.toolKey === 'ctqi_t_g03_mat_full')!
    const unique = 'ctqi_review_' + randomUUID().replaceAll('-', '')
    const form = {...source, toolKey: unique, title: unique}
    const artifact = candidateArtifact(form), hash = canonicalHash(artifact)
    const register = () => db.$transaction(tx => registerTeachingEvaluationCandidate(tx, artifact))
    const results = await Promise.all([register(), register()])
    expect(results.filter(result => result.created)).toHaveLength(1)
    const [{id}] = results
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({id, state:'SUBMITTED'}), expect.objectContaining({id, created:false})]))
    const system = await db.user.create({data:{username:'ctqi-reviewer-'+randomUUID(),passwordHash:'synthetic',accountDomain:'TRAINING',platformRole:'SYSTEM_ADMIN'}})
    expect((await governedCatalog(system.id,{family:'FORM',page:1,query:unique})).list).toEqual([expect.objectContaining({id,state:'SUBMITTED'})])
    await expect(requireLicenseTools(db,'TEACHER',[artifact.toolKey])).rejects.toMatchObject({statusCode:403})
    const approve = (product:string) => approveGovernedTool(system.id,id,{expectedVersion:1,hash,reason:'Synthetic review',decision:'APPROVE',allowedProducts:[product]},
      {tokenVersion:0,adminVerifiedAt:Math.floor(Date.now()/1000),adminSessionId:'ctqi-synthetic-review'})
    await expect(approve('SURVEY')).rejects.toMatchObject({statusCode:400})
    expect(await approve('TEACHER')).toMatchObject({state:'ONLINE'})
    const catalog = () => governedCatalog(system.id, {family:'FORM',page:1,query:unique})
    const [online] = (await catalog()).list
    expect(online).toMatchObject({policyProduct:'TEACHER',policy:{decision:'APPROVED',paused:false}})
    const change = (paused:boolean, expectedVersion:number) => changeSurveyToolPolicy(system.id, {
      ...online.policyIdentity, product:'TEACHER', decision:'APPROVED', paused, expectedVersion, reason:'Synthetic pause test',
    })
    const paused = await change(true, online.policy.version)
    expect(paused).toMatchObject({decision:'APPROVED',paused:true})
    await expect(requireLicenseTools(db,'TEACHER',[artifact.toolKey])).rejects.toMatchObject({statusCode:403})
    expect((await catalog()).list[0]).toMatchObject({policy:{paused:true},states:{assignment:{ready:false}}})
    await expect(change(false, online.policy.version)).rejects.toMatchObject({statusCode:409})
    await expect(change(false, paused.version)).resolves.toMatchObject({paused:false})
    await expect(requireLicenseTools(db,'TEACHER',[artifact.toolKey])).resolves.toHaveLength(1)
    expect(await register()).toMatchObject({id,state:'ONLINE',created:false})
    await expect(db.$transaction(tx => registerTeachingEvaluationCandidate(tx,{...artifact,title:'Different snapshot'}))).rejects.toMatchObject({statusCode:409})
    await expect(approvedComponent(db,{type:'GOVERNED',id,hash})).rejects.toMatchObject({statusCode:403})
    await expect(assertGovernedEntryAllowed(db,id,hash)).rejects.toMatchObject({statusCode:403})
    await expect(db.$executeRaw`INSERT INTO survey_tool_policies(product,resource_key,fingerprint,decision,paused,reason,reviewed_by)
      VALUES ('SURVEY',${'governed-release:'+id},${hash},'APPROVED',false,'fixture',${system.id})`).rejects.toThrow()
  }, 90000)
  it('keeps HOLD inert, admits each exact Teacher release, and freezes only explicitly assigned school tools', async () => {
    requireIsolatedReleaseDatabase(url!)
    const actor = await ensureGitScalePublisher(db)
    const root = mkdtempSync(join(tmpdir(), 'teaching-evaluation-test-'))
    const sync = () => db.$transaction(tx => syncFormGitReleases(root, tx, actor, 'a'.repeat(40)), {timeout: 30000})
    try {
      for (const [key] of forms) cpSync(join(templateRoot, key), join(root, key), {recursive: true})
      expect(await sync()).toEqual([])
      for (const [key] of forms) {
        const path = join(root, key, 'releases.json')
        const index = JSON.parse(readFileSync(path, 'utf8'))
        index.releases[0].state = 'ONLINE'
        writeFileSync(path, JSON.stringify(index))
      }
      await sync()
      expect((await sync()).map(value => value.action)).toEqual(Array(4).fill('UNCHANGED'))
      const keys = forms.map(([key]) => 'FORM:original:' + key)
      expect(await requireLicenseTools(db, 'TEACHER', keys)).toHaveLength(4)
      for (const product of ['SCHOOL', 'SURVEY', 'TRAINING'])
        await expect(requireLicenseTools(db, product, keys)).rejects.toMatchObject({statusCode: 403})

      const system = await db.user.create({data: {username: 'ctqi-system-' + randomUUID(), passwordHash: 'synthetic',
        accountDomain: 'TRAINING', platformRole: 'SYSTEM_ADMIN'}})
      async function school() {
        const user = await db.user.create({data: {username: 'ctqi-author-' + randomUUID(), passwordHash: 'synthetic',
          accountDomain: 'SCHOOL', role: 'TEACHER', teacherApproved: true}})
        const org = await db.organization.create({data: {id: randomUUID(), name: 'Synthetic school', productDomain: 'SCHOOL', createdByUserId: user.id}})
        const member = await db.organizationMembership.create({data: {id: randomUUID(), organizationId: org.id, userId: user.id}})
        await db.educationProductEntitlement.create({data: {organizationId: org.id, product: 'HUITEACHER', grantedByUserId: system.id}})
        await db.educationProductRoleGrant.create({data: {id: randomUUID(), organizationId: org.id, membershipId: member.id,
          product: 'HUITEACHER', role: 'PRODUCT_ADMIN', grantedByUserId: system.id}})
        return {entry: 'TEACHER' as const, organizationId: org.id, principal: {accountDomain: 'SCHOOL' as const, userId: user.id}}
      }
      const context = await school(), other = await school()
      const query = {kind: 'FORM', responseMode: 'STUDENT_REPORT', q: '课堂评教'}
      expect((await listEducationPublicSources(context, query)).list).toEqual([])
      const versions = await db.$queryRaw<Array<{id: string; hash: string; key: string}>>`
        SELECT id,snapshot_hash AS hash,tool_key AS key FROM survey_governed_tools
        WHERE tool_key=ANY(${keys}::text[]) AND state='ONLINE' AND tool_version='0.2.0'`
      expect(versions).toHaveLength(4)
      const proof = {tokenVersion: 0, adminVerifiedAt: Math.floor(Date.now()/1000), adminSessionId: 'ctqi-synthetic-strong'}
      const grant = await issueAdminContentRoot(system.id, proof, {requestId: randomUUID(), expectedVersion: 0, reason: 'Isolated school pilot',
        grant: {subjectId: context.principal.userId, scope: {product: 'TEACHER', scopeKind: 'ORGANIZATION', scopeId: context.organizationId,
          resourceKind: 'material', resourceKeys: versions.map(v => 'education-source:FORM:' + v.id + ':' + v.hash)},
        capabilities: ['material.use'], delegableCapabilities: [], remainingDelegationDepth: 0,
        validFrom: new Date(Date.now()-60000).toISOString(), expiresAt: new Date(Date.now()+3600000).toISOString()}})
      for (const [key, responseMode] of forms) {
        const v = versions.find(row => row.key === 'FORM:original:' + key)!
        const expert = responseMode === 'EXPERT_REPORT'
        const target = expert ? {targetKind: 'PERSON'} : {}
        const {list} = await listEducationPublicSources(context, {...query, responseMode, ...target})
        expect(list.find(row => row.sourceId === v.id)).toMatchObject({allowedActions: ['REFERENCE_FIXED_VERSION']})
        const draft = await createPrivateTool(context, {kind: 'COMPOSITION', title: key})
        const saved = await updatePrivateTool(context, draft.id, {expectedRevision: 1, title: key, definition: {
          schemaVersion: expert ? 2 : 1, adapterVersion: expert ? '2.0.0' : '1.0.0',
          administration: {population: 'TEACHER', responseMode, ...target}, instruction: '',
          blocks: [{blockId: randomUUID(), instruction: '', source: {provider: 'PUBLIC_FORM', kind: 'FORM', versionId: v.id, contentHash: v.hash}}],
        }})
        const frozen = await freezePrivateTool(context, saved.id, {expectedRevision: saved.revision, expectedContentHash: saved.contentHash})
        expect(frozen.id).toBeTruthy()
      }
      expect((await listEducationPublicSources(other, query)).list).toEqual([])
      await revokeAdminContentGrant(system.id, proof, grant.grantId, {expectedVersion: 1, reason: 'End synthetic pilot'})
      expect((await listEducationPublicSources(context, query)).list).toEqual([])
    } finally {
      rmSync(root, {recursive: true, force: true})
    }
  }, 90000)
})
