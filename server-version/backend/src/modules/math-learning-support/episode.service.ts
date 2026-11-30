import { randomBytes, randomUUID } from 'node:crypto'
import type { Prisma, MathSupportEpisode } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { resolveOrganizationAccessContext } from '../organization/access'
import { currentClassDeliverySql } from '../organization/deliveryPolicy'
import { appendAudit, executeCommand } from '../organization/service'
import { bandSchema, kitVersion, mathSupportBandForGrade } from './catalog'
import { assignMathSupportForm, freezeMathSupportSelection, planMathSupportSlots } from './compile'
import { compileRequestSchema, curriculumConfirmationSchema, purposeSchema } from './contracts'
import { minimumMathSupportRetestDays, readMathSupportRetestOrigin } from './retest-origin'
import { discoverMathSupportCognitivePins } from './reuse-cognitive'
import { discoverMathSupportScalePins } from './reuse-measurements'
import { mathSupportToolLabel } from './planning-materials'
import { resolveMathSupportSchoolSettings } from './school-settings'

const id = z.string().guid()
export const createEpisodeSchema = z.object({
  subjectStudentId: id, classId: id, periodId: id, band: bandSchema, purpose: purposeSchema,
  responsibleActorId: id, retentionPolicyId: id,
  previousAttemptId: id.optional(), retestUse: z.enum(['MEASUREMENT', 'PRACTICE']).optional(),
}).strict().refine(request => Boolean(request.previousAttemptId) === Boolean(request.retestUse))
export const commandKeySchema = z.string().min(16).max(128).regex(/^[a-zA-Z0-9_-]+$/)
export const episodeRevisionSchema = z.string().regex(/^[1-9]\d{0,9}$/)
  .transform(Number).pipe(z.number().int().max(2_147_483_647))

export class MathSupportEpisodeError extends Error {
  constructor(readonly statusCode: number, readonly code: string) { super(code) }
}

type Tx = Prisma.TransactionClient
type Person = Pick<AuthenticatedPrincipal, 'userId' | 'platformRole'>
type Scope = { schoolId: string; subjectStudentId: string; classId: string }
const denied = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_EPISODE_UNAVAILABLE')
const conflict = () => new MathSupportEpisodeError(409, 'MATH_SUPPORT_REVISION_CONFLICT')

const numberedGrades = new Map<string, number>(
  ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'].map((label, i) => [label, i + 1]),
)
export function gradeBandFromRosterLabel(label: string) {
  const value = label.trim().normalize('NFKC')
  if (/^(?:学前|学前班|幼儿园|小班|中班|大班)$/.test(value)) return mathSupportBandForGrade('PRESCHOOL')
  const secondary = /^(初|高)(?:中)?([1-3一二三])(?:年级)?$/.exec(value)
  if (secondary) {
    const level = numberedGrades.get(secondary[2]) ?? Number(secondary[2])
    return mathSupportBandForGrade((secondary[1] === '初' ? 6 : 9) + level)
  }
  const grade = /^(G|小学|初中|高中)?(\d{1,2}|[一二三四五六七八九十]{1,2})(?:年级)?$/i.exec(value)
  if (!grade) return null
  const number = numberedGrades.get(grade[2]) ?? Number(grade[2])
  if (grade[1] === '小学' && !(number >= 1 && number <= 6)
    || grade[1] === '初中' && !(number >= 7 && number <= 9)
    || grade[1] === '高中' && !(number >= 10 && number <= 12)) return null
  return mathSupportBandForGrade(number)
}

export async function classAuthority(tx: Tx, actor: Person, scope: Pick<Scope, 'schoolId' | 'classId'>, requireTeacher = false) {
  const context = await resolveOrganizationAccessContext({ principal: actor, organizationId: scope.schoolId }, tx)
  if (!context?.membershipId || context.organizationStatus !== 'ACTIVE' || context.productDomain !== 'SCHOOL'
    || context.explicitDenies.some(value => ['*', 'ORGANIZATION_GOVERNANCE', 'ASSESSMENT_DELIVERY', 'ASSESSMENT_RUN_PUBLISH', 'RUN_PUBLISH'].includes(value)))
    throw denied()
  if (context.orgRole === 'ORG_ADMIN' && !requireTeacher) return context
  if (!context.personas.includes('TEACHER')) throw denied()
  const [permitted] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM "organization_staff_class_assignments" sa
      JOIN "users" u ON u."id" = ${actor.userId} AND u."is_active" AND NOT u."is_frozen"
      WHERE sa."organization_id" = ${scope.schoolId} AND sa."membership_id" = ${context.membershipId}
        AND sa."class_unit_id" = ${scope.classId} AND ${currentClassDeliverySql}
    ) AS "allowed"
  `
  if (!permitted?.allowed) throw denied()
  return context
}

async function currentStudentGrade(tx: Tx, scope: Scope) {
  const [grade] = await tx.$queryRaw<{ name: string }[]>`
    SELECT grade."name"
    FROM "campus_student_enrollments" enrollment
    JOIN "users" student ON student."id" = enrollment."user_id" AND student."is_active" AND NOT student."is_frozen"
    JOIN "organization_units" room ON room."organization_id" = enrollment."organization_id" AND room."id" = enrollment."class_unit_id"
    JOIN "organization_units" grade ON grade."organization_id" = room."organization_id"
      AND grade."id" = room."parent_unit_id" AND grade."unit_kind" = 'GRADE'
    WHERE enrollment."user_id" = ${scope.subjectStudentId} AND enrollment."organization_id" = ${scope.schoolId}
      AND enrollment."class_unit_id" = ${scope.classId} AND enrollment."status" = 'APPROVED'
  `
  if (!grade) throw denied()
  return grade.name
}

const metadata = (row: MathSupportEpisode) => ({
  id: row.id, revision: row.revision, status: row.status,
  actualBand: row.band, form: row.form, formAlgorithm: row.formAlgorithm, snapshotHash: row.snapshotHash,
  ...(row.previousAttemptId && row.retestUse ? { previousAttemptId: row.previousAttemptId, retestUse: row.retestUse } : {}),
  ...(row.classContextId ? { classContextId: row.classContextId } : {}),
})

export async function assertEditor(tx: Tx, actor: Person, row: MathSupportEpisode) {
  const access = await classAuthority(tx, actor, row)
  await currentStudentGrade(tx, row)
  return access
}

export async function createMathSupportEpisode(
  actor: Person, raw: z.input<typeof createEpisodeSchema>, commandKey: string,
) {
  const request = createEpisodeSchema.parse(raw)
  const enrollment = await prisma.campusStudentEnrollment.findUnique({
    where: { userId: request.subjectStudentId }, select: { organizationId: true, classUnitId: true },
  })
  if (!enrollment || enrollment.classUnitId !== request.classId) throw denied()
  const scope = { schoolId: enrollment.organizationId, subjectStudentId: request.subjectStudentId, classId: request.classId }
  await classAuthority(prisma, actor, scope)
  return executeCommand({
    organizationId: scope.schoolId, meta: { actorUserId: actor.userId, commandKey },
    payload: { operation: 'MATH_SUPPORT_CREATE', request },
    work: async (tx, domainEventId) => {
      const authority = await classAuthority(tx, actor, scope)
      await classAuthority(tx, { userId: request.responsibleActorId, platformRole: 'STANDARD' }, scope, true)
      const gradeLabel = await currentStudentGrade(tx, scope)
      const band = gradeBandFromRosterLabel(gradeLabel)
      if (!band && authority.orgRole !== 'ORG_ADMIN') throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_ROSTER_BAND_CONFIRMATION_REQUIRED')
      if (band && band !== request.band) throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_ROSTER_BAND_MISMATCH')
      await resolveMathSupportSchoolSettings(tx, scope.schoolId, request)
      const id = randomUUID()
      const retest = request.previousAttemptId ? await readMathSupportRetestOrigin(tx, {
        ...scope, band: request.band, previousAttemptId: request.previousAttemptId,
      }) : null
      if (retest && request.retestUse === 'MEASUREMENT'
        && Date.now() - retest.completedAt.getTime() < minimumMathSupportRetestDays * 86_400_000)
        throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_RETEST_INTERVAL_INSUFFICIENT')
      const selected = assignMathSupportForm(id, randomBytes(32).toString('base64url'), retest?.form)
      const episode = await tx.mathSupportEpisode.create({ data: {
        id, ...request, schoolId: scope.schoolId, gradeLabel, kitVersion, form: selected.form, formAlgorithm: selected.algorithm,
      } })
      await appendAudit(tx, { organizationId: scope.schoolId, actorUserId: actor.userId, domainEventId,
        action: 'MATH_SUPPORT_EPISODE_CREATED', targetType: 'MATH_SUPPORT_EPISODE', targetId: id, payload: { band: episode.band } })
      return metadata(episode)
    },
  })
}

export async function readMathSupportEpisode(actor: Person, episodeId: string) {
  const episode = await prisma.mathSupportEpisode.findUnique({ where: { id: episodeId } })
  if (!episode) throw denied()
  await assertEditor(prisma, actor, episode)
  return metadata(episode)
}


async function authorizeCurriculumConfirmation(
  tx: Tx, row: MathSupportEpisode, actor: Person, knowledgeStates: z.infer<typeof compileRequestSchema>['knowledgeStates'],
) {
  if (actor.userId === row.responsibleActorId) {
    await classAuthority(tx, actor, row, true)
    return { teacherId: actor.userId, knowledgeStates }
  }
  const snapshot = row.snapshot
  const prior = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
    ? curriculumConfirmationSchema.safeParse(snapshot.curriculumConfirmation) : null
  const confirmation = prior?.success && prior.data.teacherId === row.responsibleActorId ? prior.data : null
  const taught = Object.keys(knowledgeStates).filter(key => knowledgeStates[key] === 'TAUGHT')
  if (taught.some(key => confirmation?.knowledgeStates[key] !== 'TAUGHT')) {
    throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_RESPONSIBLE_TEACHER_CONFIRMATION_REQUIRED')
  }
  if (confirmation) await classAuthority(tx, { userId: confirmation.teacherId, platformRole: 'STANDARD' }, row, true)
  return confirmation
}

export async function compileMathSupportEpisode(input: {
  episodeId: string; actor: Person; revision: number; commandKey: string; selection: z.input<typeof compileRequestSchema>
}) {
  const episode = await prisma.mathSupportEpisode.findUnique({ where: { id: input.episodeId } })
  if (!episode) throw denied()
  await assertEditor(prisma, input.actor, episode)
  const selection = compileRequestSchema.parse(input.selection)
  return executeCommand({
    organizationId: episode.schoolId, meta: { actorUserId: input.actor.userId, commandKey: input.commandKey },
    payload: { operation: 'MATH_SUPPORT_COMPILE', revision: input.revision, episodeId: input.episodeId, selection },
    work: async (tx, domainEventId) => {
      const row = await tx.mathSupportEpisode.findUnique({ where: { id: input.episodeId } })
      if (!row) throw denied()
      await assertEditor(tx, input.actor, row)
      if (row.revision !== input.revision || row.status !== 'DRAFT' || row.kitVersion !== kitVersion) throw conflict()
      if (row.form !== selection.form) throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_FROZEN_FORM_MISMATCH')
      const curriculumConfirmation = await authorizeCurriculumConfirmation(tx, row, input.actor, selection.knowledgeStates)
      const settings = await resolveMathSupportSchoolSettings(tx, row.schoolId, row)
      const { roles } = planMathSupportSlots(bandSchema.parse(row.band), { ...selection, skipUnavailableSources: [] })
      const discovery = { schoolId: row.schoolId, holderId: row.responsibleActorId, slots: roles.STUDENT, choices: selection.reuseSourceChoices }
      const scales = await discoverMathSupportScalePins(tx, discovery)
      const cognitive = await discoverMathSupportCognitivePins(tx, discovery)
      const reuseScalePins = scales.pins
      const reuseCognitivePins = cognitive.pins
      const knownPins = { ...reuseScalePins, ...reuseCognitivePins }
      const sourceChoices = { ...scales.available, ...cognitive.available }
      if (Object.entries(selection.reuseSourceChoices ?? {}).some(([slotKey, choice]) => knownPins[slotKey]?.sourceKey !== choice))
        throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_EXACT_SCHOOL_SOURCE_CHOICE_INVALID')
      const unresolved = roles.STUDENT.filter(slot => slot.state === 'READY_TO_RESOLVE' && slot.tool.origin === 'REUSE' && !knownPins[slot.slotKey])
      const unresolvedIds = new Set(unresolved.map(slot => slot.slotKey))
      if (selection.skipUnavailableSources.some(slotKey => !unresolvedIds.has(slotKey)))
        throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_EXACT_SCHOOL_SOURCE_CHOICE_INVALID')
      const snapshot = freezeMathSupportSelection({
        schoolId: row.schoolId, episodeId: row.id, confirmedBy: input.actor.userId, frozenAt: new Date(),
        ...settings, actualBand: bandSchema.parse(row.band), selection, curriculumConfirmation, reuseScalePins, reuseCognitivePins,
      })
      const updated = await tx.mathSupportEpisode.updateMany({
        where: { id: row.id, revision: input.revision, status: 'DRAFT' },
        data: { revision: { increment: 1 }, snapshotHash: snapshot.snapshotHash, snapshot: snapshot as Prisma.InputJsonValue },
      })
      if (!updated.count) throw conflict()
      await appendAudit(tx, { organizationId: row.schoolId, actorUserId: input.actor.userId, domainEventId,
        action: 'MATH_SUPPORT_PLAN_FROZEN', targetType: 'MATH_SUPPORT_EPISODE', targetId: row.id, payload: { snapshotHash: snapshot.snapshotHash } })
      return { ...metadata({ ...row, revision: row.revision + 1, snapshotHash: snapshot.snapshotHash }),
        coverageIncomplete: snapshot.definition.coverageIncomplete || unresolved.length > 0,
        ...(Object.keys(sourceChoices).length ? { sourceChoices } : {}),
        roleSlots: Object.fromEntries(Object.entries(snapshot.definition.roles).map(([role, slots]) => [role, slots.map(slot => ({
          id: slot.tool.id, slotKey: slot.slotKey, label: mathSupportToolLabel(slot.tool, slot.materialBand),
          state: slot.state === 'READY_TO_RESOLVE' && unresolvedIds.has(slot.slotKey) ? 'SOURCE_ADMISSION_PENDING' : slot.state,
          materialBand: slot.materialBand, skippable: !slot.tool.defaultDependency && slot.tool.origin === 'REUSE',
          ...(slot.reason ? { reason: slot.reason } : unresolvedIds.has(slot.slotKey) ? { reason: 'EXACT_SCHOOL_SOURCE_REQUIRED' } : {}),
        }))])),
      }
    },
  })
}
