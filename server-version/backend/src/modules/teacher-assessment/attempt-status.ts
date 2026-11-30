import type { PrismaClient } from '@prisma/client'
import { checkDevelopmentSources } from './development-appointment'
import { resumeWindowOpen } from './attempt-start'
import { teacherModuleStates } from './native-host'
import { attemptManifest, participantManifest } from './attempt-plan'
import { denyAttempt, participantAttemptAccess, verifyAttemptExpiry, type ActorProof } from './attempt-access'
import { assertStudyScopeUnexpired, studyProjectScope } from './study-service'

export async function readTeacherAttemptStatus(db:PrismaClient,attemptId:string,actor:{proof:ActorProof}|{coordinatorId:string}) {
  return db.$transaction(async tx=>{
    const ref=await tx.teacherAttempt.findUnique({where:{id:attemptId},select:{enrollmentId:true,enrollment:{select:{projectId:true}}}})
    if (!ref) return denyAttempt()
    if ('proof' in actor) {
      const access=await participantAttemptAccess(tx,ref.enrollmentId,actor.proof)
      const row=await tx.teacherAttempt.findUniqueOrThrow({where:{id:attemptId}})
      if (row.manifestId!==access.manifest.id) return denyAttempt()
      await checkDevelopmentSources(tx,row)
      const visible=participantManifest(attemptManifest.parse(access.manifest.payload),row.moduleOrder)
      const allowLaunch=row.state==='IN_PROGRESS' && !row.submittedAt && await resumeWindowOpen(tx,access,row)
      const modules=await teacherModuleStates(tx,row,access.enrollment.participantPseudonym,visible,allowLaunch)
      await verifyAttemptExpiry(tx,access)
      return {revision:row.revision,data:{attemptId,state:row.state,revision:row.revision,modules,reportState:row.reportState}}
    }
    const scope=await studyProjectScope(tx,actor.coordinatorId,'validate',ref.enrollment.projectId)
    const [row]=await tx.$queryRaw<{state:string;revision:number;reportState:string}[]>`SELECT a.state,a.revision,a.report_state AS "reportState"
      FROM teacher_attempts a JOIN teacher_enrollments n ON n.id=a.enrollment_id JOIN teacher_studies st ON st.id=a.study_id
      WHERE a.id=${attemptId}::uuid AND n.withdrawn_at IS NULL AND st.project_id=${scope.projectId}
      AND st.organization_id=${scope.organizationId} AND st.owner_id=${actor.coordinatorId} FOR SHARE OF a,n,st`
    if (!row) return denyAttempt()
    await assertStudyScopeUnexpired(tx,scope,actor.coordinatorId,null)
    return {revision:row.revision,data:{attemptId,...row,modules:[]}}
  })
}
