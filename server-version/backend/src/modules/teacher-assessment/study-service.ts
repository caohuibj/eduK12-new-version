import { randomBytes, randomUUID } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { encryptField } from '../../utils/encryption'
import { cohortPlanSchema, frozenWavePlan } from './wave-plan'
import { canonicalHash } from '../assessment-runtime/canonical'
import { authorizedProject, SurveyBuilderError } from '../survey/builder.service'
import { activateStudySchema, previewStudyPublication, studyCreateSchema, type PublicationCatalog } from './study-publication'

type Tx = Prisma.TransactionClient
type Operation = 'create' | 'validate' | 'activate'
export class StudyCommandError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fieldErrors?: readonly object[]) { super(message) }
}
function fail(status: number, code: string, message: string): never { throw new StudyCommandError(status, code, message) }
const deny = (): never => fail(403, 'SCOPE_DENIED', '当前项目或操作未获授权')
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value))
const uuid = z.uuid().transform(value => value.toLowerCase())
const context = z.object({
  actorId: z.string().min(1), operation: z.enum(['create','validate','activate']), key: uuid,
  projectId: z.string().min(1).optional(), studyId: uuid.optional(), revision: z.number().int().positive().optional(),
}).strict()
type Command = z.infer<typeof context>
type Scope = { projectId: string; organizationId: string; audiencePolicyHash: string; wavePlanRef: string; authorityRef: string; collectionMode:string; allowsDeclaredAdult:boolean; cohortPlan:unknown }

// The optional project selector only disambiguates an authenticated owner's current scopes.
export async function studyProjectScope(tx: Tx, actor: string, operation: Operation, projectId?: string): Promise<Scope> {
  const permission = operation === 'activate' ? Prisma.sql`s.can_publish` : Prisma.sql`s.can_administer`
  const rows = await tx.$queryRaw<Scope[]>`
    SELECT p.collection_mode AS "collectionMode", s.project_id AS "projectId", s.organization_id AS "organizationId",
      s.audience_policy_hash AS "audiencePolicyHash", s.wave_plan_ref AS "wavePlanRef", s.cohort_plan AS "cohortPlan", s.authority_ref AS "authorityRef", s.allows_declared_adult AS "allowsDeclaredAdult"
    FROM teacher_project_scopes s JOIN survey_projects p ON p.id=s.project_id
    JOIN organizations o ON o.id=s.organization_id
    WHERE p.owner_user_id=${actor} AND s.authorized_owner_id=${actor} AND o.status='ACTIVE'
      AND s.revoked_at IS NULL AND (s.valid_until IS NULL OR s.valid_until>clock_timestamp()) AND ${permission}
      ${projectId ? Prisma.sql`AND p.id=${projectId}` : Prisma.empty}
    AND public.teacher_lock_authority_row(s.tableoid,s.ctid,s.xmin)
    ORDER BY s.project_id LIMIT 2 FOR SHARE OF p,o`
  if (!rows.length) return deny()
  if (rows.length > 1) fail(409,'PROJECT_CONTEXT_REQUIRED','请选择当前 Survey 项目')
  try { await authorizedProject(tx, actor, rows[0].projectId, true) }
  catch (error) { if (error instanceof SurveyBuilderError) return deny(); throw error }
  return rows[0]
}

// Row locks preserve grants against changes. Natural expiry can still occur while another lock is awaited.
export async function assertStudyScopeUnexpired(tx: Tx, scope: Scope, actorId: string, approvalId: string | null) {
  const [row] = await tx.$queryRaw<{scopeOk:boolean; approvalOk:boolean}[]>`
    SELECT (s.valid_until IS NULL OR s.valid_until>clock_timestamp()) AND (u.expires_at IS NULL OR u.expires_at>clock_timestamp()) AS "scopeOk",
      (${approvalId}::uuid IS NULL OR EXISTS (SELECT 1 FROM teacher_study_approvals a WHERE a.id=${approvalId}::uuid AND (a.valid_until IS NULL OR a.valid_until>clock_timestamp()))) AS "approvalOk"
    FROM teacher_project_scopes s JOIN users u ON u.id=${actorId} WHERE s.project_id=${scope.projectId}`
  if (!row?.scopeOk) return deny()
  if (!row.approvalOk) throw new StudyCommandError(422,'PUBLICATION_NOT_READY','批准记录已到期',[{path:'approvalRecordRef',code:'APPROVAL_EXPIRED'}])
}

type Result = { data: Prisma.InputJsonValue; revision: number }
export async function runStudyCommand(db: PrismaClient, rawContext: Command, body: unknown,
  catalogFor: (scenario: 'A'|'B'|'C') => PublicationCatalog): Promise<Result> {
  const cmd = context.parse(rawContext)
  if ((cmd.operation === 'create') !== (cmd.studyId === undefined)) fail(422,'INVALID_INPUT','项目标识不合法')
  const payload = cmd.operation === 'create' ? studyCreateSchema.parse(body)
    : cmd.operation === 'activate' ? activateStudySchema.parse(body) : z.object({}).strict().parse(body ?? {})
  const createDraft = 'selectedModules' in payload ? payload : null
  const storedIdentity = cmd.studyId ? await db.teacherStudy.findFirst({where:{id:cmd.studyId, ownerId:cmd.actorId},select:{projectId:true}}) : null
  if (cmd.studyId && (!storedIdentity || (cmd.projectId && storedIdentity.projectId !== cmd.projectId))) return deny()
  return db.$transaction(async tx => {
    const scope = await studyProjectScope(tx,cmd.actorId,cmd.operation,storedIdentity?.projectId ?? cmd.projectId)
    // PostgreSQL serializes two workers processing the same actor/key, including the first insert.
    const lock = canonicalHash([cmd.actorId, cmd.key])
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${lock},0))`
    const requestHash = canonicalHash({ operation:cmd.operation, projectId:scope.projectId, studyId:cmd.studyId ?? null, revision:cmd.revision ?? null, payload })
    const receipt = await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:{actorId:cmd.actorId,idempotencyKey:cmd.key}}})
    if (receipt) {
      if (receipt.requestHash !== requestHash) fail(409,'IDEMPOTENCY_CONFLICT','同一请求键已用于不同操作')
      await assertStudyScopeUnexpired(tx,scope,cmd.actorId,null)
      return receipt.result as Result
    }
    if (cmd.studyId) await tx.$queryRaw`SELECT id FROM teacher_studies WHERE id=${cmd.studyId}::uuid FOR UPDATE`
    const existing = cmd.studyId ? await tx.teacherStudy.findUnique({where:{id:cmd.studyId}}) : null
    if (cmd.studyId && (!existing || existing.ownerId !== cmd.actorId || existing.organizationId !== scope.organizationId || existing.projectId !== scope.projectId)) return deny()
    if (existing && cmd.revision !== undefined && existing.revision !== cmd.revision) throw new StudyCommandError(409,'REVISION_CONFLICT','项目版本已变化',[{path:'revision',currentRevision:existing.revision}])
    if (existing && existing.status !== 'DRAFT') fail(409,'STATE_CONFLICT','项目已结束草稿阶段')
    const draft = createDraft ?? studyCreateSchema.parse(existing!.draft)
    // The route caches at most one pinned catalog per scenario and private root.
    const catalog = catalogFor(draft.scenario)
    const studyId = existing?.id ?? randomUUID(), manifestId = existing?.reservedManifestId ?? randomUUID()
    const policyHash = canonicalHash({ projectId:scope.projectId, ownerId:cmd.actorId, authorityRef:scope.authorityRef, policy:scope.audiencePolicyHash, ...(scope.allowsDeclaredAdult ? {allowsDeclaredAdult:true} : {}) })
    const schedules = draft.scenario === 'C' ? cohortPlanSchema.safeParse(scope.cohortPlan).data : undefined
    const preview = previewStudyPublication(draft,catalog,{ manifestId, organizationId:scope.organizationId,
      audiencePolicyHash:policyHash, wavePlanRef:scope.wavePlanRef, cohortPlan:schedules, scaleReceipts:[] })
    if (scope.collectionMode !== 'LINKED_WAVES') preview.blockingErrors.push({code:'SURVEY_LINKED_IDENTITY_REQUIRED',path:'projectId',message:'请使用支持本人研究凭据的 Survey 关联项目'})
    let result: Result
    let approvalId: string | null = null
    if (cmd.operation === 'create') {
      await tx.teacherStudy.create({data:{id:studyId,code:'TA-'+studyId,projectId:scope.projectId,
        organizationId:scope.organizationId,ownerId:cmd.actorId,reservedManifestId:manifestId,draft:json(draft)}})
      result = {revision:1,data:{studyId,status:'DRAFT',preflight:{blockingErrors:preview.blockingErrors,warnings:preview.warnings}}}
    } else if ('expectedManifestHash' in payload) {
      if (preview.blockingErrors.length) throw new StudyCommandError(422,'PUBLICATION_NOT_READY','当前项目未通过发布预检',preview.blockingErrors)
      if (payload.expectedManifestHash !== preview.manifestHash) fail(409,'MANIFEST_CONFLICT','清单已变化，请重新预检')
      const approval = await tx.$queryRaw<{id:string}[]>`
        SELECT id FROM teacher_study_approvals a WHERE study_id=${studyId}::uuid AND record_ref=${payload.approvalRecordRef}
          AND contact_ref=${payload.participantContactRef} AND manifest_hash=${preview.manifestHash}
          AND revoked_at IS NULL AND (valid_until IS NULL OR valid_until>clock_timestamp())
          AND public.teacher_lock_authority_row(a.tableoid,a.ctid,a.xmin)`
      if (!approval.length) throw new StudyCommandError(422,'PUBLICATION_NOT_READY','批准记录或参与者联系入口不适用于本次发布',[{code:'APPROVAL_UNAVAILABLE',path:'approvalRecordRef',message:'需要与本次清单、联系入口匹配的有效批准记录'}])
      approvalId = approval[0].id
      await tx.teacherManifest.create({data:{id:manifestId,studyId,manifestHash:preview.manifestHash,payload:json(preview.frozenManifestPreview),publicationTerms:json({specVersion:catalog.specVersion,draft,organizationId:scope.organizationId,ownerId:cmd.actorId,audiencePolicyHash:scope.audiencePolicyHash,authorityRef:scope.authorityRef,allowsDeclaredAdult:scope.allowsDeclaredAdult,wavePlan:frozenWavePlan(scope.wavePlanRef,catalog.wavePlan,schedules,catalog.practiceHash).payload}),createdBy:cmd.actorId}})
      if (schedules) await tx.teacherAllocationCohort.createMany({data:schedules.map(({cohortCode}) => ({studyId,cohortCode}))})
      const updated = await tx.teacherStudy.update({where:{id:studyId},data:{status:'ACTIVE',studyEnabled:true,revision:{increment:1},
        approvalRecordRef:payload.approvalRecordRef,participantContactRef:payload.participantContactRef,capabilitySnapshotHash:policyHash,
        ...(schedules ? {allocationKeyCipher:encryptField({studyId,key:randomBytes(32).toString('hex')})} : {})}})
      result = {revision:updated.revision,data:{studyId,status:'ACTIVE',manifestId,manifestHash:preview.manifestHash}}
    } else {
      result = {revision:existing!.revision,data:json(preview)}
    }
    await tx.teacherStudyCommand.create({data:{id:randomUUID(),actorId:cmd.actorId,idempotencyKey:cmd.key,studyId,requestHash,result:json(result)}})
    await assertStudyScopeUnexpired(tx,scope,cmd.actorId,approvalId)
    return result
  })
}
