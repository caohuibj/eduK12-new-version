import { createHmac } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { decryptField } from '../../utils/encryption'
import { StudyCommandError } from './study-service'
import { cohortPlanSchema, longitudinalPolicy } from './wave-plan'

const keyEnvelope = z.object({studyId:z.uuid(),key:z.string().regex(/^[0-9a-f]{64}$/)}).strict()
const allocationTerms = z.object({specVersion:z.literal('1.0.0'),wavePlan:z.object({
  cohortPlan:cohortPlanSchema,rules:z.object({scenario:z.literal('C'),rules:longitudinalPolicy}),
})})
const groups = ['G0','G1','G2','G3'] as const
const waves = ['T0','T1','T2','T3'] as const

// Counts are cumulative assignments, including people who later withdrew.
export function allocateTeacherGroup(counts:number[], secret:Buffer, participantUuid:string) {
  if (counts.length !== groups.length || counts.some(n => !Number.isSafeInteger(n) || n < 0))
    throw new Error('Invalid teacher cohort counts')
  const minimum = Math.min(...counts)
  const candidates = groups.map((_,index) => index).filter(index => counts[index] === minimum)
  const digest = createHmac('sha256',secret).update(participantUuid).digest()
  return {groupIndex:candidates[digest[0] % candidates.length],seedDigest:digest.toString('hex')}
}

export function teacherGroupSchedule(policy:z.infer<typeof longitudinalPolicy>,groupIndex:number) {
  const formsByWave = Object.fromEntries(waves.map((wave,i) => [wave,policy.latinSquare[groupIndex][i]]))
  return {formsByWave,learningCondition:policy.learningConditions[groups[groupIndex]]}
}

export async function assignTeacherForms(tx:Prisma.TransactionClient, enrollment:{id:string;studyId:string;participantPseudonym:string},
  cohortCode:string|null, terms:unknown, cipher:string) {
  const {id:enrollmentId,studyId,participantPseudonym} = enrollment
  const frozen = allocationTerms.parse(terms)
  if (!frozen.wavePlan.cohortPlan.some(row => row.cohortCode === cohortCode))
    throw new StudyCommandError(403,'COHORT_REQUIRED','当前资格记录缺少本研究已批准的培训队列')
  const [cohort] = await tx.$queryRaw<{counts:number[];code:string}[]>`
    SELECT group_counts AS counts, cohort_code AS code FROM teacher_allocation_cohorts
    WHERE study_id=${studyId}::uuid AND cohort_code=${cohortCode} FOR UPDATE`
  if (!cohort) throw new StudyCommandError(409,'ALLOCATION_UNAVAILABLE','冻结队列的分派记录不可用，请联系研究负责人')
  const envelope = keyEnvelope.parse(decryptField(cipher))
  if (envelope.studyId !== studyId) throw new Error('Allocation key belongs to a different study')
  const {groupIndex,seedDigest} = allocateTeacherGroup(cohort.counts,Buffer.from(envelope.key,'hex'),participantPseudonym)
  const schedule = teacherGroupSchedule(frozen.wavePlan.rules.rules,groupIndex)
  await tx.teacherFormAssignment.create({data:{enrollmentId,studyId,cohortCode:cohort.code,allocationVersion:frozen.specVersion,
    groupIndex,...schedule,seedDigest}})
  cohort.counts[groupIndex]++
  await tx.teacherAllocationCohort.update({where:{studyId_cohortCode:{studyId,cohortCode:cohort.code}},data:{groupCounts:cohort.counts}})
}
