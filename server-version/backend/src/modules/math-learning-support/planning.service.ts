import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { resolveOrganizationAccessContext } from '../organization/access'
import { currentClassDeliverySql } from '../organization/deliveryPolicy'
import { bandSchema, getMathSupportProfile, getMathSupportExposure, getMathSupportTool, listMathSupportProfiles, type MathSupportBand } from './catalog'
import { classAuthority, gradeBandFromRosterLabel, MathSupportEpisodeError } from './episode.service'
import { readMathSupportFrozenEpisode } from './role-publication'
import { mathSupportToolLabel } from './planning-materials'
import { projectSchoolPeriod } from './school-settings'

const unavailable = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_PLANNING_SCOPE_UNAVAILABLE')
const visibilityDenies = ['*', 'EDUCATION_ACCESS', 'HUISCHOOL_ACCESS', 'ORGANIZATION_GOVERNANCE',
  'ASSESSMENT_DELIVERY', 'ASSESSMENT_RUN_PUBLISH', 'RUN_PUBLISH']
type PersonOption = { id: string; label: string }

function checkActor(actor: AuthenticatedPrincipal) {
  if (actor.accountDomain !== 'SCHOOL' || !['TEACHER', 'ADMIN'].includes(actor.role)) throw unavailable()
}

export async function listMathSupportPlanningClasses(actor: AuthenticatedPrincipal, schoolId: string) {
  checkActor(actor)
  const context = await resolveOrganizationAccessContext({ principal: actor, organizationId: schoolId }, prisma)
  if (!context?.membershipId || context.productDomain !== 'SCHOOL' || context.organizationStatus !== 'ACTIVE'
    || context.explicitDenies.some(denied => visibilityDenies.includes(denied))
    || (context.orgRole !== 'ORG_ADMIN' && !context.personas.includes('TEACHER'))) throw unavailable()
  const rows = await prisma.$queryRaw<Array<{ id: string; name: string; grade: string }>>(Prisma.sql`
    SELECT room.id, room.name, grade.name AS grade
    FROM campus_class_admissions admission
    JOIN organization_units room ON room.id = admission.class_unit_id AND room.organization_id = admission.organization_id AND room.unit_kind = 'CLASS'
    JOIN organization_units grade ON grade.id = room.parent_unit_id AND grade.organization_id = room.organization_id AND grade.unit_kind = 'GRADE'
    WHERE admission.organization_id = ${schoolId} AND admission.status = 'APPROVED'
      ${context.orgRole === 'ORG_ADMIN' ? Prisma.empty : Prisma.sql`AND EXISTS (
        SELECT 1 FROM organization_staff_class_assignments sa
        WHERE sa.organization_id = room.organization_id AND sa.class_unit_id = room.id
          AND sa.membership_id = ${context.membershipId} AND ${currentClassDeliverySql}
      )`}
    ORDER BY grade.name, room.name, room.id
  `)
  return { classes: rows.map(row => ({ id: row.id, label: row.grade + ' · ' + row.name, band: gradeBandFromRosterLabel(row.grade) })) }
}

async function classPlanningScope(actor: AuthenticatedPrincipal, classId: string) {
  checkActor(actor)
  const [room] = await prisma.$queryRaw<{ schoolId: string; grade: string }[]>`
    SELECT room.organization_id AS "schoolId", grade.name AS grade
    FROM campus_class_admissions admission
    JOIN organization_units room ON room.id = admission.class_unit_id AND room.organization_id = admission.organization_id AND room.unit_kind = 'CLASS'
    JOIN organization_units grade ON grade.id = room.parent_unit_id AND grade.organization_id = room.organization_id AND grade.unit_kind = 'GRADE'
    WHERE room.id = ${classId} AND admission.status = 'APPROVED'
  `
  if (!room) throw unavailable()
  const context = await classAuthority(prisma, actor, { classId, schoolId: room.schoolId })
  if (context.explicitDenies.some(denied => visibilityDenies.includes(denied))) throw unavailable()
  return { classId, schoolId: room.schoolId, band: gradeBandFromRosterLabel(room.grade), admin: context.orgRole === 'ORG_ADMIN' }
}

function profileChoices(band: MathSupportBand | null) {
  return listMathSupportProfiles().filter(profile => !band || profile.band === band).map(profile => {
    const exposure = [...new Set([...profile.studentSegments.flat(), ...profile.optionalStudentTools,
      ...profile.explicitAlternatives.flatMap(alternative => alternative.with)])]
      .flatMap(toolId => {
        const info = getMathSupportExposure(toolId)
        return info ? [{ toolId, key: info.confirmationKey, label: info.label }] : []
      })
    return {
      band: profile.band, form: profile.form, protocolKey: profile.protocolKey, exposure,
      defaultToolIds: profile.studentSegments.flat(),
      optionalTools: profile.optionalStudentTools.flatMap(id => {
        const tool = getMathSupportTool(id)
        return tool.assignmentEnabled === false ? [] : [{ id, kind: tool.kind, label: mathSupportToolLabel(tool, profile.band) }]
      }),
      explicitAlternatives: profile.explicitAlternatives,
    }
  })
}

export async function readMathSupportPlanningClass(actor: AuthenticatedPrincipal, classId: string) {
  const { schoolId, band, admin } = await classPlanningScope(actor, classId)
  const [students, teachers, periods, policies] = await Promise.all([
    prisma.$queryRaw<PersonOption[]>`
      SELECT u.id, u.username AS label FROM campus_student_enrollments e
      JOIN users u ON u.id = e.user_id AND u.account_domain = 'SCHOOL' AND u.role = 'STUDENT'
      WHERE e.organization_id = ${schoolId} AND e.class_unit_id = ${classId} AND e.status = 'APPROVED'
        AND u.is_active AND NOT u.is_frozen AND NOT u.must_change_password AND (u.expires_at IS NULL OR u.expires_at > clock_timestamp())
      ORDER BY lower(u.username), u.id
    `,
    prisma.$queryRaw<PersonOption[]>`
      SELECT DISTINCT u.id, u.username AS label FROM organization_staff_class_assignments sa
      JOIN organization_memberships m ON m.id = sa.membership_id AND m.organization_id = sa.organization_id
      JOIN users u ON u.id = m.user_id AND u.account_domain = 'SCHOOL' AND u.role IN ('TEACHER', 'ADMIN')
      WHERE sa.organization_id = ${schoolId} AND sa.class_unit_id = ${classId} AND ${currentClassDeliverySql}
        AND m.valid_from <= clock_timestamp() AND (m.valid_until IS NULL OR m.valid_until > clock_timestamp())
        AND u.is_active AND NOT u.is_frozen AND NOT u.must_change_password AND (u.expires_at IS NULL OR u.expires_at > clock_timestamp())
        AND EXISTS (SELECT 1 FROM organization_persona_grants p WHERE p.organization_id = m.organization_id
          AND p.membership_id = m.id AND p.persona = 'TEACHER' AND p.revoked_at IS NULL)
      ORDER BY u.username, u.id
    `,
    prisma.mathSupportPeriod.findMany({ where: { schoolId }, orderBy: [{ startsOn: 'desc' }, { id: 'asc' }] }),
    prisma.mathSupportRetentionPolicy.findMany({ where: { schoolId, active: true },
      select: { id: true, label: true, retentionDays: true }, orderBy: [{ version: 'desc' }, { id: 'asc' }] }),
  ])
  return { band, canConfirmBand: admin, students, teachers, periods: periods.map(projectSchoolPeriod), policies, profiles: profileChoices(band), supportedBands: bandSchema.options }
}

export async function readMathSupportPlanningStudent(actor: AuthenticatedPrincipal, classId: string, studentId: string) {
  const { schoolId, admin } = await classPlanningScope(actor, classId)
  const enrollment = await prisma.campusStudentEnrollment.findFirst({
    where: { userId: studentId, organizationId: schoolId, classUnitId: classId, status: 'APPROVED' }, select: { userId: true },
  })
  if (!enrollment) throw unavailable()
  const [guardians, episodes] = await Promise.all([
    prisma.$queryRaw<PersonOption[]>`
      SELECT DISTINCT u.id, u.username AS label FROM parent_student_relationships rel
      JOIN users u ON u.id = rel.parent_user_id AND u.account_domain = 'SCHOOL' AND u.role = 'PARENT'
      WHERE rel.student_user_id = ${studentId} AND rel.status = 'ACTIVE' AND rel.revoked_at IS NULL AND rel.approved_at <= clock_timestamp()
        AND u.is_active AND NOT u.is_frozen AND NOT u.must_change_password AND (u.expires_at IS NULL OR u.expires_at > clock_timestamp())
      ORDER BY u.username, u.id
    `,
    prisma.mathSupportEpisode.findMany({ where: { schoolId, classId, subjectStudentId: studentId,
      ...(admin ? {} : { responsibleActorId: actor.userId }) }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: 30,
      select: { id: true, form: true, band: true, purpose: true, revision: true, status: true, updatedAt: true,
        responsibleActorId: true, periodId: true, retentionPolicyId: true, snapshotHash: true,
        roleLinks: { where: { role: 'STUDENT', status: 'FINAL' }, select: { attemptId: true }, take: 1 } } }),
  ])
  return { guardians, episodes: episodes.map(({ updatedAt, roleLinks, ...episode }) => ({
    ...episode, updatedAt: updatedAt.toISOString(),
    ...(roleLinks[0]?.attemptId ? { previousCandidateId: roleLinks[0].attemptId } : {}),
  })) }
}

export async function readMathSupportPlanningDraft(actor: AuthenticatedPrincipal, episodeId: string) {
  checkActor(actor)
  const episode = await prisma.mathSupportEpisode.findUnique({ where: { id: episodeId } })
  if (!episode || episode.status !== 'DRAFT' || !episode.snapshotHash) throw unavailable()
  const scope = await classPlanningScope(actor, episode.classId)
  if (scope.schoolId !== episode.schoolId || (!scope.admin && episode.responsibleActorId !== actor.userId)) throw unavailable()
  const snapshot = readMathSupportFrozenEpisode(episode)
  const unresolved = snapshot.definition.roles.STUDENT.filter(slot => slot.state === 'READY_TO_RESOLVE' && slot.tool.origin === 'REUSE'
    && !snapshot.reuseScalePins?.[slot.slotKey] && !snapshot.reuseCognitivePins?.[slot.slotKey])
  const unresolvedIds = new Set(unresolved.map(slot => slot.slotKey))
  const profile = getMathSupportProfile(snapshot.definition.protocolKey)
  const original = profile?.explicitAlternatives.find(choice => choice.when === 'EXPLICIT_FULL_ORIGINAL_SELECTION')
  const learnerTools = snapshot.definition.roles.STUDENT.map(slot => slot.tool.id)
  return {
    id: episodeId, revision: episode.revision, snapshotHash: snapshot.snapshotHash,
    coverageIncomplete: snapshot.definition.coverageIncomplete || unresolved.length > 0,
    roleSlots: Object.fromEntries(Object.entries(snapshot.definition.roles).map(([role, slots]) => [role, slots.map(slot => ({
      id: slot.tool.id, slotKey: slot.slotKey, label: mathSupportToolLabel(slot.tool, slot.materialBand), materialBand: slot.materialBand,
      skippable: slot.tool.origin === 'REUSE' && !slot.tool.defaultDependency, reason: slot.reason,
      state: unresolvedIds.has(slot.slotKey) ? 'SOURCE_ADMISSION_PENDING' : slot.state,
    }))])),
    configuration: {
      ageMonths: snapshot.ageMonths, accommodations: snapshot.definition.accommodations,
      materialBandOverride: snapshot.definition.materialBandOverride, overrideReason: snapshot.definition.overrideReason,
      knowledgeStates: snapshot.curriculumConfirmation?.knowledgeStates ?? {},
      optionalStudentTools: learnerTools.filter(id => profile?.optionalStudentTools.includes(id)),
      fullOriginal: original?.with.some(id => learnerTools.includes(id)) ?? false,
      includeParentSituations: snapshot.definition.roles.PARENT.some(slot => slot.tool.kind === 'SITUATIONAL'),
      includeTeacherSituations: snapshot.definition.roles.TEACHER_CLASS.some(slot => slot.tool.kind === 'SITUATIONAL'),
      skipUnavailableSources: snapshot.definition.roles.STUDENT.filter(slot => slot.reason === 'SOURCE_ADMISSION_UNAVAILABLE').map(slot => slot.slotKey),
      reuseSourceChoices: Object.fromEntries(Object.entries({ ...snapshot.reuseScalePins, ...snapshot.reuseCognitivePins })
        .map(([key, pin]) => [key, pin.sourceKey])),
    },
  }
}
