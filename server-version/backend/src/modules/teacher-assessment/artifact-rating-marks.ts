import type { Prisma, TeacherArtifactRating } from '@prisma/client'
import { z } from 'zod'
import { decryptField, encryptField } from '../../utils/encryption'
import { teacherRatingMark, teacherRatingSpan, validateTeacherMark, type TeacherMark, type TeacherRatingSeat, type bindTeacherRatingWork } from './rating'
import { StudyCommandError } from './study-service'

const key=z.string().min(1)
const digest=z.string().regex(/^[a-f0-9]{64}$/)
const marks=z.object({dimensions:z.record(key,teacherRatingMark),evidenceSummary:z.string().max(2000)}).strict()
type Marks=z.infer<typeof marks>
type Work=ReturnType<typeof bindTeacherRatingWork>
export const ratingDraft=z.object({
  dimensionScores:z.record(key,z.number().int().min(0).max(3).nullable()),
  evidenceSpans:z.array(teacherRatingSpan),comment:z.string().max(2000),responseSnapshotHash:digest,revision:z.number().int().positive(),
  dimensionNullReasons:z.record(key,z.enum(['NO_RESPONSE','TECHNICAL_FAILURE','NO_OPPORTUNITY','INSUFFICIENT_EVIDENCE'])).optional(),
}).strict()
const box=marks.extend({ratingId:z.uuid(),assignmentId:z.uuid(),responseSnapshotHash:digest}).strict()
const invalid=():never=>{throw new StudyCommandError(422,'INVALID_INPUT','请核对本次量规、原文证据范围和各维缺失原因')}

export function readRatingMarks(row:TeacherArtifactRating|null,responseSnapshotHash:string):Marks {
  if (!row) return {dimensions:{},evidenceSummary:''}
  const data=box.parse(decryptField(row.marksCipher))
  if (data.ratingId!==row.id || data.assignmentId!==row.assignmentId || row.responseSnapshotHash!==responseSnapshotHash ||
      data.responseSnapshotHash!==responseSnapshotHash) throw new StudyCommandError(409,'EVIDENCE_CONFLICT','评分草稿未对应本次冻结作品')
  return {dimensions:data.dimensions,evidenceSummary:data.evidenceSummary}
}

export async function submittedArtifactRatings(tx:Prisma.TransactionClient,artifactId:string) {
  return tx.teacherArtifactRating.findMany({where:{assignment:{artifactId},state:'SUBMITTED',successor:null},
    include:{assignment:{select:{seat:true,actorUserId:true}}},orderBy:{id:'asc'}})
}

export function submittedSeat(row:Awaited<ReturnType<typeof submittedArtifactRatings>>[number]):TeacherRatingSeat {
  return {raterId:row.assignmentId,role:z.enum(['FIRST','SECOND','ADJUDICATOR']).parse(row.assignment.seat),state:'SUBMITTED',
    responseSnapshotHash:row.responseSnapshotHash,rubricVersion:z.literal('1.0.0').parse(row.rubricVersion),...readRatingMarks(row,row.responseSnapshotHash)}
}

export function protectRatingMarks(ratingId:string,assignmentId:string,responseSnapshotHash:string,value:Marks) {
  return encryptField(box.parse({ratingId,assignmentId,responseSnapshotHash,...value}))
}

export function reviseRatingMarks(work:Work,current:Marks,input:z.infer<typeof ratingDraft>):Marks {
  if (input.responseSnapshotHash!==work.responseSnapshotHash) throw new StudyCommandError(409,'SNAPSHOT_CONFLICT','作品版本已更新')
  const entries=Object.entries(input.dimensionScores)
  if ((!entries.length && input.evidenceSpans.length) || Object.keys(input.dimensionNullReasons??{}).some(
    id=>!Object.prototype.hasOwnProperty.call(input.dimensionScores,id) || input.dimensionScores[id]!==null)) return invalid()
  const dimensions:Record<string,TeacherMark>={...current.dimensions}
  const absent=/^ABSENT_EVIDENCE\s*[:：]\s*(.+)$/su.exec(input.comment.trim())?.[1]
  // Fields in a single draft update are the reviewer's explicit markings against the submitted set of quotes.
  // A client saves dimensions separately when their evidence or reasons differ. Other dimensions keep their original quotes.
  for(const [id,score] of entries){
    if (!work.dimensions.some(d=>d.dimensionId===id)) return invalid()
    try {
      dimensions[id]=validateTeacherMark(work,id,{score,nullReason:input.dimensionNullReasons?.[id]??null,
        evidenceSpans:input.evidenceSpans,comment:input.comment,...(absent?{absentEvidenceReason:absent}:{})})
    } catch {return invalid()}
  }
  return {dimensions,evidenceSummary:input.comment}
}
