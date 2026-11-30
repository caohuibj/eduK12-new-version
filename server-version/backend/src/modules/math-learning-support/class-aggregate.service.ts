import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { canonicalHash } from '../assessment-runtime/canonical'
import { decodeCompositeFinalFacts } from '../assessment-runtime/composite-final.codec'
import { withCampusReportReleaseLock } from '../campus/report-release-lock'
import { getMathSupportTool, bandSchema, listMathSupportProfiles, type MathSupportBand } from './catalog'
import { hasMathSupportClassSharing } from './class-sharing.service'
import { projectMathSupportClassMetrics, type ClassMetricInput } from './class-aggregate'
import { classReportQuerySchema } from './contracts'
import { describeMathCoreFacets, readMathCoreFacetCounts } from './core-facets'
import { loadMathCoreBank, type MathCoreTask } from './core-materials'
import { mathCoreMaterialSha256 } from './core-identity'
import { classAuthority, gradeBandFromRosterLabel, MathSupportEpisodeError } from './episode.service'
import { assertStudentEnrollment, verifyMathSupportRoleConsent } from './role-assignment.service'
import { readMathSupportFrozenEpisode } from './role-publication'

type Query = z.output<typeof classReportQuerySchema>
const unavailable = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_CLASS_REPORT_UNAVAILABLE')
const invalid = () => new MathSupportEpisodeError(409, 'MATH_SUPPORT_CLASS_REPORT_INTEGRITY')
const storedManifests = z.record(z.string().min(1), z.array(z.string().regex(/^[a-f0-9]{64}$/))
  .min(10).refine(references => new Set(references).size === references.length))
const metricId = 'accuracy'
const courseLabel: Record<string, string> = {
  ml_number_relations: '数与关系', ml_representation_model: '表征与建模', ml_reasoning_evidence: '推理与证据',
}
const allCoreTools = [...new Set(listMathSupportProfiles().flatMap(profile => [...profile.studentSegments.flat(), ...profile.optionalStudentTools]))]
  .map(getMathSupportTool).filter(tool => tool.kind === 'COGNITIVE' && tool.origin === 'NEW')
const inputModes = ['SELF', 'POINT_AND_RECORDER'] as const

function classOptions(band: MathSupportBand) {
  const bands = bandSchema.options.slice(0, bandSchema.options.indexOf(band) + 1)
  return allCoreTools.filter(tool => tool.band && bands.includes(tool.band)).flatMap(tool =>
    inputModes.flatMap(inputMode => [false, true].map(neutralReadAloud => {
      const identity = {
        band, toolId: tool.id, materialBand: tool.band!, form: tool.form!, toolKey: tool.testType!,
        engineVersion: tool.engineVersion!, scoringVersion: tool.scoringVersion!, reportVersion: tool.reportVersion!,
        configVersion: tool.configVersion!, materialHash: mathCoreMaterialSha256, inputMode, neutralReadAloud,
      }
      return { ...identity, toolIdentity: canonicalHash(identity), label: courseLabel[identity.toolKey] }
    })))
}
type ClassOption = ReturnType<typeof classOptions>[number]

async function readScope(actor: AuthenticatedPrincipal, classId: string, band: MathSupportBand) {
  if (actor.accountDomain !== 'SCHOOL' || (actor.role !== 'TEACHER' && actor.role !== 'ADMIN')) throw unavailable()
  const [room] = await prisma.$queryRaw<{ schoolId: string; name: string; grade: string }[]>`
    SELECT room.organization_id AS "schoolId", room.name, grade.name AS grade
    FROM organization_units room
    JOIN organization_units grade ON grade.organization_id = room.organization_id
      AND grade.id = room.parent_unit_id AND grade.unit_kind = 'GRADE'
    JOIN campus_class_admissions admission ON admission.organization_id = room.organization_id
      AND admission.class_unit_id = room.id AND admission.status = 'APPROVED'
    JOIN education_product_entitlements entitlement ON entitlement.organization_id = room.organization_id
      AND entitlement.product = 'HUISCHOOL' AND entitlement.status = 'ACTIVE'
    WHERE room.id = ${classId} AND room.unit_kind = 'CLASS'
  `
  if (!room) throw unavailable()
  const rosterBand = gradeBandFromRosterLabel(room.grade)
  if (rosterBand && rosterBand !== band) throw unavailable()
  const scope = { classId, schoolId: room.schoolId }
  const access = await classAuthority(prisma, actor, scope, true)
  if (access.explicitDenies.some(flag => ['EDUCATION_ACCESS', 'HUISCHOOL_ACCESS', 'REPORT_READ', 'ORG_GROUP_REPORT_V1'].includes(flag)))
    throw unavailable()
  return { ...scope, className: room.name }
}

export async function listMathSupportClassReportOptions(actor: AuthenticatedPrincipal, classId: string, band: MathSupportBand) {
  const scope = await readScope(actor, classId, band)
  return { className: scope.className, band, options: classOptions(band).map(option => ({
    toolIdentity: option.toolIdentity, label: option.label, materialBand: option.materialBand, form: option.form,
    inputMode: option.inputMode, neutralReadAloud: option.neutralReadAloud,
  })) }
}

async function reportFacts(scope: { schoolId: string; classId: string }, option: ClassOption, window: Query['dateWindow'], task: MathCoreTask) {
  const from = new Date(window.from + 'T00:00:00+08:00')
  const through = new Date(new Date(window.to + 'T00:00:00+08:00').getTime() + 86_400_000)
  const references = await prisma.$queryRaw<{ id: string }[]>`
    SELECT link.id
    FROM math_support_role_links link
    JOIN math_support_episodes episode ON episode.id = link.episode_id
    JOIN composite_attempt_finals final ON final.attempt_id = link.attempt_id
      AND final.attempt_epoch = link.source_final_epoch AND final.organization_id = episode.school_id
    WHERE episode.school_id = ${scope.schoolId} AND episode.class_id = ${scope.classId} AND episode.band = ${option.band}
      AND episode.status IN ('REPORT_READY', 'FOLLOW_UP', 'CLOSED') AND episode.retest_use IS DISTINCT FROM 'PRACTICE' AND link.role = 'STUDENT' AND link.status = 'FINAL'
      AND final.completed_at >= ${from} AND final.completed_at < ${through}
    ORDER BY final.completed_at DESC, link.id DESC
  `
  const rows: Record<string, ClassMetricInput['rows'][number][]> = {
    [metricId]: [], ...Object.fromEntries(describeMathCoreFacets(task).map(facet => ['facet:' + facet.facet, []])),
  }
  const observed = new Set<string>()
  for (const { id } of references) {
    const link = await prisma.mathSupportRoleLink.findUnique({ where: { id }, include: { episode: true } })
    if (!link?.attemptId || !link.sourceFinalEpoch || !link.sourceHash || link.status !== 'FINAL') continue
    const { episode } = link
    if (episode.retestUse === 'PRACTICE' || observed.has(episode.subjectStudentId) || link.respondentId !== episode.subjectStudentId
      || !['REPORT_READY', 'FOLLOW_UP', 'CLOSED'].includes(episode.status)) continue
    const snapshot = readMathSupportFrozenEpisode(episode)
    const binding = snapshot.materialBindings.STUDENT.find(item =>
      item.family === 'COGNITIVE' && item.sourceId === option.toolId && item.materialBand === option.materialBand
      && item.form === option.form && item.toolKey === option.toolKey && item.configVersion === option.configVersion
      && item.engineVersion === option.engineVersion && item.scoringVersion === option.scoringVersion
      && item.reportVersion === option.reportVersion && item.materialHash === option.materialHash
      && item.admission !== 'NOT_ADMINISTERED')
    if (!binding || snapshot.definition.accommodations.inputMode !== option.inputMode
      || snapshot.definition.accommodations.neutralReadAloud !== option.neutralReadAloud) continue
    if (!await hasMathSupportClassSharing(prisma, episode)) continue
    const [attempt, final] = await Promise.all([
      prisma.compositeAssessmentAttempt.findUnique({ where: { id: link.attemptId }, select: {
        consentId: true, userId: true, subjectUserId: true, respondentUserId: true, status: true,
        attemptEpoch: true, publicationHash: true, compositeAssessmentId: true,
      } }),
      prisma.compositeAttemptFinal.findUnique({ where: { attemptId_attemptEpoch: {
        attemptId: link.attemptId, attemptEpoch: link.sourceFinalEpoch,
      } }, select: { organizationId: true, factsCipher: true, factsHash: true, completedAt: true } }),
    ])
    if (final?.organizationId !== scope.schoolId || final.factsHash !== link.sourceHash || final.completedAt < from || final.completedAt >= through
      || final.completedAt.getTime() + snapshot.retentionPolicy.retentionDays * 86_400_000 <= Date.now()) continue
    if (!attempt?.consentId || attempt.subjectUserId !== episode.subjectStudentId || attempt.userId !== episode.subjectStudentId
      || attempt.respondentUserId !== episode.subjectStudentId || attempt.status !== 'COMPLETED' || attempt.attemptEpoch !== link.sourceFinalEpoch
      || attempt.publicationHash !== link.publicationHash || attempt.compositeAssessmentId !== link.compositeId) throw invalid()
    try {
      await assertStudentEnrollment(prisma, episode)
      await verifyMathSupportRoleConsent(prisma, episode, link, attempt.consentId)
    } catch (error) {
      if (error instanceof MathSupportEpisodeError && [404, 409].includes(error.statusCode)) continue
      throw error
    }
    const payload = decodeCompositeFinalFacts(final.factsCipher, final.factsHash)
    if (payload.publicationHash !== link.publicationHash || payload.attemptId !== link.attemptId
      || payload.attemptEpoch !== link.sourceFinalEpoch || payload.compositeId !== link.compositeId) throw invalid()
    const metric = payload.units[binding.slotKey]
    if (!metric) continue
    if (metric.unitType !== 'COGNITIVE' || metric.testType !== option.toolKey || metric.engineVersion !== option.engineVersion
      || metric.scoringVersion !== option.scoringVersion || metric.configVersion !== option.configVersion) throw invalid()
    observed.add(episode.subjectStudentId)
    const { accuracy, valid, correct } = metric.metrics
    if (accuracy === null) continue
    if (typeof valid !== 'number' || valid < 6 || valid > 8 || typeof correct !== 'number'
      || !Number.isInteger(valid) || !Number.isInteger(correct) || correct < 0 || correct > valid || accuracy !== correct / valid) throw invalid()
    const observation = { studentId: episode.subjectStudentId, sourceResultHash: metric.sourceResultHash }
    rows[metricId].push({ ...observation, value: accuracy })
    for (const facet of readMathCoreFacetCounts(task, metric.metrics)) {
      if (facet.valid > 0) rows['facet:' + facet.facet].push({ ...observation, value: facet.correct / facet.valid })
    }
  }
  return rows
}

type ReportRows = Awaited<ReturnType<typeof reportFacts>>
async function assertReportUnchanged(read: () => Promise<ReportRows>, first: ReportRows) {
  const current = await read()
  if (canonicalHash(current) !== canonicalHash(first)) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_CLASS_REPORT_CHANGED')
}

export async function readMathSupportClassAggregate(actor: AuthenticatedPrincipal, classId: string, query: Query) {
  const scope = await readScope(actor, classId, query.band)
  const option = classOptions(query.band).find(item => item.toolIdentity === query.toolIdentity)
  if (!option) throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_CLASS_REPORT_TOOL_UNAVAILABLE')
  const task = loadMathCoreBank().get(option.toolId)
  if (!task) throw invalid()
  const facets = describeMathCoreFacets(task)
  return withCampusReportReleaseLock(scope.schoolId, async () => {
    await readScope(actor, classId, query.band)
    const rows = await reportFacts(scope, option, query.dateWindow, task)
    const inputs: ClassMetricInput[] = [
      { id: metricId, label: '同一条件下的正确比例', unit: 'ratio', rows: rows[metricId] },
      ...facets.map(facet => ({ id: 'facet:' + facet.facet, label: facet.label, unit: 'ratio', rows: rows['facet:' + facet.facet] })),
    ]
    const prior = await prisma.mathSupportClassPublication.findMany({
      where: { schoolId: scope.schoolId, toolIdentity: option.toolIdentity },
      select: { contributors: true },
    })
    const { metrics, contributors } = projectMathSupportClassMetrics(inputs, prior.map(row => storedManifests.parse(row.contributors)))
    const publicContext = { className: scope.className, band: query.band, tool: option,
      dateWindow: query.dateWindow, ruleVersion: 'class-privacy-v1' }
    if (!metrics.some(metric => metric.state === 'READY')) {
      return { status: 'SUPPRESSED' as const, ...publicContext, message: '当前条件下暂不展示班级汇总。' }
    }
    await assertReportUnchanged(() => reportFacts(scope, option, query.dateWindow, task), rows)
    await readScope(actor, classId, query.band)
    const releaseHash = canonicalHash({ classId, toolIdentity: option.toolIdentity, contributors })
    const key = { schoolId: scope.schoolId, toolIdentity: option.toolIdentity, releaseHash }
    await prisma.mathSupportClassPublication.upsert({
      where: { schoolId_toolIdentity_releaseHash: key }, create: { ...key, classId, contributors }, update: {},
    })
    const published = metrics.map(metric => {
      if (metric.state !== 'READY' || metric.mean === 1) return metric
      const practice = facets.find(facet => 'facet:' + facet.facet === metric.id)?.practice
      return practice ? { ...metric, practice } : metric
    })
    return { status: 'READY' as const, ...publicContext, metrics: published, releaseHash,
      message: '汇总仅反映本次同类材料中的观察，可结合课堂例子安排复习。' }
  })
}
