import {computeSurveyNativeReports} from '../bundle-product/survey-native'
import {loadSurveyTaskReceipts,assertSurveyReachedTaskReceipts} from './task-receipts'
import { SURVEY_NATIVE_SJT_PROTOCOL,type SurveySituationalReceiptReference } from './situational-native.contract'
import {persistGovernedPackageReports} from './governed-package.reports'
import {mayShowSurveyFormCompletion,projectSurveyParticipantFeedback,type SurveyParticipantFeedbackProjection} from './participant-feedback-response'
import {attachSurveyParticipantDeclaredReports,resolveSurveyDeclaredReportAsset} from './participant-declared-report'
import {interpretSurveyFinal} from './final-interpretation.service'
import type { SurveyCognitiveReference } from './cognitive.definition'
import type { SurveyComputedFinal } from './final.compute'
import { randomUUID } from 'node:crypto'
import { prisma } from '../../config/database'
import { prepareCanonicalSubmission, assertCanonicalSubmissionPayloadSize, validateSubmissionId } from '../../services/instrumentFinalSubmit'
import { withFinalOnlyCompletionTransaction } from '../../services/questionnaireProgressService'
import { encryptUnifiedRuntimePayload,decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import { canonicalHash } from '../assessment-runtime/canonical'
import {
  verifySurveyFinalPublication,
  getVerifiedDbSurveyFinalPublication,
  rememberVerifiedDbSurveyFinalPublication,
  SurveyFinalValidationError,
} from './final.compute'
import { SurveyScaleTimingError } from './timing.definition'
import { ensureSurveyFlowAssignment,assignedSurveySnapshot } from './flow.assignment'
import { hashResearchCredential } from './identity.service'
import { verifiedSurveyAttempt,verifiedSurveyFinalLocator } from './admission.service'
import { SurveyWaveError } from './waves.service'
import { includesSurveyControlledMatrix } from './cognitive-matrix-control.definition'
import { hasSurveyAttemptConsent } from './task-authority'
import type { ResearchFrozenPublication, ResearchFrozenUnit } from './publication.service'

export class SurveyFinalError extends Error {
  constructor(readonly statusCode:number,message:string){super(message)}
}
function blocked(message:string): never {throw new SurveyFinalError(403,message)}
function invalid(message:string): never {throw new SurveyFinalError(409,message)}
const proofShape=/^[A-Za-z0-9_-]{43}$/
const defaultGeneralText='感谢参与研究。研究结果将按研究说明进行汇总分析，不构成个人心理诊断。'
// Explicit participant allowlist shared by first-commit and independently
// authorized GENERAL reads. Never pass FINAL results or authority through it.
function generalReceipt(text:string|null|undefined,completedAt:Date){
  return {text:text||defaultGeneralText,
    disclaimer:'本研究反馈仅作一般说明，不提供未经验证的常模、诊断或个体能力等级。',completedAt}
}
export interface FinalInput {
  publicId:string
  attemptId:string
  accessCredential:string
  researchCode?:string
  submissionId:string
  answers:Record<string,unknown>
  itemTimings?:unknown
  cognitiveReferences?:SurveyCognitiveReference[]
  situationalReferences?:SurveySituationalReceiptReference[]
  presentation?:{shownBlocks:string[]}
}
/** No per-item network scoring or database writes; a complete attempt makes
 * one atomic encrypted FINAL with the same canonical submit utilities used
 * by formal Scale/SJT/Composite execution paths.
 */
export async function submitResearchFinal(input:FinalInput){
  if(process.env.SURVEY_PUBLICATION_ENABLED!=='true')
    blocked('Survey 研究提交尚未启用')
  if(!proofShape.test(input.accessCredential))blocked('作答凭证无效')
  validateSubmissionId(input.submissionId)
  // Zero business identity authority is inferred from a Study Code.
  const known=await verifiedSurveyFinalLocator({
    publicId:input.publicId,attemptId:input.attemptId,
    researchCode:input.researchCode,accessCredential:input.accessCredential,
  })
  const canonical=prepareCanonicalSubmission({
    publicationId:known.publicationId,definitionDigest:known.definitionDigest,
    answers:input.answers,
    ...(input.situationalReferences!==undefined?{situationalReferences:input.situationalReferences}:{}),
    ...(input.cognitiveReferences!==undefined?{cognitiveReferences:input.cognitiveReferences}:{}),
    ...(input.itemTimings!==undefined?{itemTimings:input.itemTimings}:{}),
  })
  assertCanonicalSubmissionPayloadSize(canonical,1024*1024,'研究 FINAL 作答')
  const warmState:{target:{publicationId:string;definitionDigest:string;verified:NonNullable<ReturnType<typeof verifySurveyFinalPublication>>}|null}={target:null}
  const postCommitDeclaredState:{value:{units:ResearchFrozenUnit[];calculated:SurveyComputedFinal;projected:SurveyParticipantFeedbackProjection;general:ReturnType<typeof generalReceipt>}|null}={value:null}
  const committed=await withFinalOnlyCompletionTransaction(async tx=>{
      // Decision D-6 (2026-11-06, product-confirmed): PAUSE / CLOSE blocks new
    // intake (START), not an already-admitted FINAL. This path intentionally
    // does NOT check wave.status; the submission window (finishUntil /
    // closesAt), consent, credential revocation and attempt status are the
    // gates. Do not add a wave.status check here without a new product
    // decision.
    // Match Project -> Wave -> Attempt ordering used by pause/close/hard-stop.
    // The Wave SHARE lock stabilizes the original completion window. A current
    // recruitment stop blocks new STARTs, not this already-admitted FINAL.
    await tx.$queryRaw`SELECT id FROM survey_projects
      WHERE id=${known.projectId} FOR SHARE`
    await tx.$queryRaw`SELECT id FROM survey_waves
      WHERE id=${known.waveId} AND project_id=${known.projectId} FOR KEY SHARE`
    await tx.$queryRaw`SELECT id FROM survey_wave_attempts
      WHERE id=${input.attemptId} AND project_id=${known.projectId}
        AND wave_id=${known.waveId} FOR UPDATE`
    const cachedDbPub=getVerifiedDbSurveyFinalPublication(known.publicationId,known.definitionDigest)
    const attempt=await tx.surveyWaveAttempt.findFirst({where:{
      id:input.attemptId,projectId:known.projectId,waveId:known.waveId,
    },select:{id:true,participantId:true,status:true,excludedAt:true,sessionHash:true,startedAt:true,
      wave:{select:{id:true,consentVersion:true,generalText:true,finishUntil:true,closesAt:true,hardStopAt:true,
        publication:{select:{id:true,definitionDigest:true,...(cachedDbPub?{}:{compiledSnapshot:true})}}}}}})
    if(!attempt||!attempt.wave.publication||attempt.participantId!==known.participantId)
      blocked('作答记录不属于此研究入口')
    const wave=attempt.wave
    const publication=wave.publication
    if(!publication)blocked('冻结研究版本已失效')
    if(publication.id!==known.publicationId||
      publication.definitionDigest!==known.definitionDigest)
      invalid('提交时研究冻结版本已经发生变化')
    const pubRecord=publication as {id:string;definitionDigest:string;compiledSnapshot?:unknown}
    let verified:ReturnType<typeof verifySurveyFinalPublication>=null
    if(cachedDbPub&&pubRecord.compiledSnapshot===undefined){
      const shaRows=await tx.$queryRaw<Array<{snapshotSha256?:unknown}>>`
        SELECT encode(sha256(convert_to(compiled_snapshot::text,'UTF8')),'hex') AS "snapshotSha256"
        FROM survey_publications WHERE id=${pubRecord.id}`
      const liveSha256=shaRows[0]?.snapshotSha256
      if(typeof liveSha256==='string'&&liveSha256===cachedDbPub.pgSnapshotSha256){
        verified=cachedDbPub.verified
      }
    }
    if(!verified){
      let rawSnapshot=pubRecord.compiledSnapshot
      if(rawSnapshot===undefined){
        const reloaded=await tx.surveyWaveAttempt.findFirst({where:{
          id:input.attemptId,projectId:known.projectId,waveId:known.waveId,
        },select:{wave:{select:{publication:{select:{compiledSnapshot:true}}}}}})
        rawSnapshot=reloaded?.wave.publication?.compiledSnapshot
      }
      if((rawSnapshot as ResearchFrozenPublication|undefined)?.runtimeStatus!=='SURVEY_FINAL_V1')
        blocked('冻结研究定义校验失败')
      verified=verifySurveyFinalPublication(
        rawSnapshot as ResearchFrozenPublication,pubRecord.definitionDigest)
      if(!verified)
        blocked('冻结研究定义校验失败')
      warmState.target={publicationId:pubRecord.id,definitionDigest:pubRecord.definitionDigest,verified}
    }
    const snapshot=verified.snapshot
    // Flow assignment is fixed to this Attempt while serialized with the
    // Wave/Attempt and participant's current credential and revocation locks.
    const assignment=snapshot.flow?await ensureSurveyFlowAssignment(tx,{
      projectId:known.projectId,waveId:known.waveId,attemptId:input.attemptId,
      participantId:known.participantId,researchCode:input.researchCode,
      accessCredential:input.accessCredential,snapshot,
    }):null
    if(!snapshot.flow&&attempt.participantId){
      if(!input.researchCode)blocked('需再次提供本人研究编号与私密凭证')
      // Serialize this committed FINAL decision against REVOKE_ACCESS and
      // WITHDRAW_DATA. A cached pre-transaction credential check is insufficient.
      const lockedPeople=await tx.$queryRaw<Array<{
        id:string
        researchCode?:string
        status?:string
        credentialHash?:string|null
        credentialRevokedAt?:Date|null
      }>>`SELECT id, research_code AS "researchCode", status, credential_hash AS "credentialHash", credential_revoked_at AS "credentialRevokedAt"
        FROM survey_participants
        WHERE id=${attempt.participantId} AND project_id=${known.projectId} FOR SHARE`
      const lockedPerson=lockedPeople[0]
      const expectedHash=hashResearchCredential(input.accessCredential)
      const person=lockedPerson&&typeof lockedPerson.status==='string'
        ?(lockedPerson.status==='ACTIVE'&&lockedPerson.researchCode===input.researchCode&&lockedPerson.credentialHash===expectedHash&&lockedPerson.credentialRevokedAt===null?lockedPerson:null)
        :await tx.surveyParticipant.findFirst({where:{
          id:attempt.participantId,projectId:known.projectId,
          researchCode:input.researchCode,status:'ACTIVE',
          credentialHash:expectedHash,credentialRevokedAt:null,
        },select:{id:true}})
      if(!person)blocked('研究身份已失效')
    }else if(!snapshot.flow&&attempt.sessionHash!==hashResearchCredential(input.accessCredential))
      blocked('单次研究作答凭证已失效')
    // Withdrawal retains immutable FINAL data for audit, but its old bearer
    // must not recover a successful receipt after the Attempt is excluded.
    if(!['STARTED','COMPLETED'].includes(attempt.status)||attempt.excludedAt!==null)
      invalid('这份作答已经关闭或撤回')
    const hasCognitive=snapshot.units.some(unit=>unit.kind==='COGNITIVE'||unit.executionProtocol===SURVEY_NATIVE_SJT_PROTOCOL)
    // New cognitive parents recheck current consent/window even for receipt
    // replay. Historical noncognitive replay behavior remains unchanged.
    if(hasCognitive){
      const end=wave.finishUntil??wave.closesAt
      if(!end||end<=new Date())blocked('研究作答提交窗口已结束')
      const liveConsent=await hasSurveyAttemptConsent(tx,{projectId:known.projectId,waveId:wave.id,
        attemptId:attempt.id,participantId:attempt.participantId,consentVersion:wave.consentVersion},
      includesSurveyControlledMatrix(snapshot.units))
      if(!liveConsent)blocked('当前研究缺少有效的知情同意记录')
    }
    const existing=await tx.surveyWaveFinal.findUnique({where:{attemptId:attempt.id},
      select:{id:true,completedAt:true,payloadHash:true,submissionId:true}})
    if(existing){
      if(existing.payloadHash!==canonical.hash||existing.submissionId!==input.submissionId)
        invalid('此波次已有不同的正式 FINAL，不能再次覆盖')
      return {attemptId:attempt.id,receiptId:existing.id,completedAt:existing.completedAt,
        status:'COMPLETED' as const,idempotent:true,
        generalText:wave.generalText||defaultGeneralText}
    }
    // Reuse only this transaction's selected immutable definition. Current
    // authority was checked above; computation still consumes the frozen union.
    const selectedSnapshot=assignedSurveySnapshot(snapshot,assignment)
    if(attempt.status!=='STARTED')invalid('这份作答已经关闭或终止')
    const now=new Date()
    const finishUntil=wave.finishUntil||wave.closesAt
    if(!finishUntil||finishUntil<=now)
      blocked('研究作答提交窗口已结束')
    const consent=hasCognitive||await tx.surveyConsent.findFirst({where:{
      projectId:known.projectId,waveId:wave.id,attemptId:attempt.id,
      accepted:true,consentVersion:wave.consentVersion,
    },select:{id:true}})
    if(!consent)blocked('当前研究缺少有效的知情同意记录')
    const taskReceipts=await loadSurveyTaskReceipts(tx,{projectId:known.projectId,waveId:wave.id,
      attemptId:attempt.id,publicationId:publication.id,snapshot:selectedSnapshot},input)
    const {cognitiveResults,nativeSituationalResults}=taskReceipts
    let calculated
    try{
      calculated=verified.compute(input.answers,assignment,
        input.presentation?.shownBlocks,'FINAL',input.itemTimings,cognitiveResults,nativeSituationalResults,attempt.startedAt)
    }catch(e){
      if(e instanceof SurveyFinalValidationError||e instanceof SurveyScaleTimingError)
        throw new SurveyFinalError(400,e.path+'：'+e.message)
      throw e
    }
    assertSurveyReachedTaskReceipts(calculated,taskReceipts,invalid)
    if(calculated.definitionDigest!==publication.definitionDigest)
      blocked('所提交作答与冻结内容不一致')
    const interpretation=await interpretSurveyFinal(tx,{projectId:known.projectId,waveId:wave.id,attemptId:attempt.id,
      publicationId:publication.id,definitionDigest:publication.definitionDigest,selectedSnapshot,calculated})
    if(interpretation)calculated.interpretation=interpretation
    if(selectedSnapshot.governedPackages?.some(p=>p.nativeBundle))calculated.nativeBundleReports=computeSurveyNativeReports(selectedSnapshot,calculated)
    // Reuse the existing JSON normalization for hashing and first feedback so
    // the in-memory view matches what an independent saved-result read sees.
    calculated=JSON.parse(JSON.stringify(calculated)) as SurveyComputedFinal
    const resultsHash=canonicalHash(calculated)
    const resultsCipher=encryptUnifiedRuntimePayload(calculated)
    const receipt=await tx.surveyWaveFinal.create({data:{
      id:randomUUID(),attemptId:attempt.id,projectId:known.projectId,waveId:wave.id,
      publicationId:publication.id,submissionId:input.submissionId,
      definitionDigest:publication.definitionDigest,payloadHash:canonical.hash,
      resultsCipher,resultsHash,
    },select:{id:true,completedAt:true}})
    await persistGovernedPackageReports(tx,{projectId:known.projectId,waveId:wave.id,finalId:receipt.id,sourceFinalHash:resultsHash,snapshot:selectedSnapshot,calculated})
    const updated=await tx.surveyWaveAttempt.updateMany({
      where:{id:attempt.id,projectId:known.projectId,status:'STARTED'},
      data:{status:'COMPLETED',completedAt:receipt.completedAt},
    })
    if(updated.count!==1)invalid('作答状态变更发生冲突')
    await tx.surveyAttemptCheckpoint.deleteMany({where:{attemptId:attempt.id}})
    // This is the validated submission-time receipt, returned only after the
    // enclosing transaction commits. Replays and independent reads must still
    // use current authorization; no receipt or participant authority is cached.
    const general=generalReceipt(wave.generalText,receipt.completedAt)
    // First non-flow FINAL already holds the same project/wave/attempt/person
    // locks and current consent/credential checks required for disclosure.
    // Project only the existing authorized allowlist, never the private result.
    // Optional projection failure must not turn a durable answer into a retry;
    // the independent reader remains the recovery path. Flow/replay keep it too.
    let participantFeedbackReceipt
    if(selectedSnapshot.units.some(unit=>unit.kind==='COGNITIVE'||unit.participantFeedback?.mode==='DESCRIPTIVE'||mayShowSurveyFormCompletion(unit))){
      try{
        const end=wave.finishUntil??wave.closesAt
        const projected=projectSurveyParticipantFeedback(selectedSnapshot.units,calculated,
          wave.hardStopAt!==null||(end!==null&&end<=new Date()),selectedSnapshot.governedPackages)
        if(projected){
          participantFeedbackReceipt={...general,...projected}
          if(projected.kind==='DESCRIPTIVE'&&selectedSnapshot.units.some(unit=>unit.contentSelection?.reportRelease)){
            postCommitDeclaredState.value={units:selectedSnapshot.units,calculated,projected,general}
          }
        }
      }catch{ /* Accepted FINAL remains authoritative; the GET path reports unavailable feedback. */ }
    }
    return {attemptId:attempt.id,receiptId:receipt.id,completedAt:receipt.completedAt,
      status:'COMPLETED' as const,idempotent:false,
      generalText:general.text,generalReceipt:general,...(participantFeedbackReceipt?{participantFeedbackReceipt}:{})}
  })
  const postCommitDeclared=postCommitDeclaredState.value
  if(postCommitDeclared&&'participantFeedbackReceipt' in committed&&committed.participantFeedbackReceipt){
    try{
      const enriched=await attachSurveyParticipantDeclaredReports(postCommitDeclared.units,postCommitDeclared.calculated,postCommitDeclared.projected,prisma)
      committed.participantFeedbackReceipt={...postCommitDeclared.general,...enriched}
    }catch{ /* Accepted FINAL remains authoritative; the GENERAL path can re-project declared reports. */ }
  }
  const warmTarget=warmState.target
  if(warmTarget&&typeof (prisma as unknown as {$queryRaw?:unknown}).$queryRaw==='function'){
    try{
      const shaRows=await prisma.$queryRaw<Array<{snapshotSha256?:unknown}>>`
        SELECT encode(sha256(convert_to(compiled_snapshot::text,'UTF8')),'hex') AS "snapshotSha256"
        FROM survey_publications WHERE id=${warmTarget.publicationId} AND definition_digest=${warmTarget.definitionDigest}`
      const liveSha256=shaRows[0]?.snapshotSha256
      if(typeof liveSha256==='string'&&/^[a-f0-9]{64}$/.test(liveSha256)){
        rememberVerifiedDbSurveyFinalPublication({
          publicationId:warmTarget.publicationId,
          definitionDigest:warmTarget.definitionDigest,
          pgSnapshotSha256:liveSha256,
          verified:warmTarget.verified,
        })
      }
    }catch{ /* Best-effort warm of immutable publication sha256; never fail a committed FINAL. */ }
  }
  return committed
}
type SurveyReadInput={
  publicId:string;attemptId:string;researchCode?:string;accessCredential:string
}

async function readGeneralForVerifiedAttempt(
  input:SurveyReadInput,
  valid:Awaited<ReturnType<typeof verifiedSurveyAttempt>>,
){
  const hasFeedback=valid.compiledSnapshot.units.some(unit=>unit.kind==='COGNITIVE'||unit.participantFeedback?.mode==='DESCRIPTIVE'||mayShowSurveyFormCompletion(unit))
  if(hasFeedback){
    // Read-start authorization contract (same pattern as Education ordinary feedback):
    // hold row locks ONLY while verifying live withdrawal, credential, consent,
    // collection window, and final digest. Decryption, canonicalHash verification,
    // and immutable content-release report projection run after commit so
    // concurrent reads never pin DB connections.
    const verifiedRow=await prisma.$transaction(async tx=>{
      // Serialize disclosure check with current withdrawal/credential/window governance.
      await tx.$queryRaw`SELECT id FROM survey_projects WHERE id=${valid.projectId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM survey_waves WHERE id=${valid.waveId}
        AND project_id=${valid.projectId} FOR KEY SHARE`
      await tx.$queryRaw`SELECT id FROM survey_wave_attempts WHERE id=${valid.attemptId}
        AND project_id=${valid.projectId} FOR SHARE`
      const attempt=await tx.surveyWaveAttempt.findFirst({where:{id:valid.attemptId,projectId:valid.projectId,
        waveId:valid.waveId},select:{status:true,excludedAt:true,participantId:true,sessionHash:true,
          wave:{select:{consentVersion:true,generalText:true,finishUntil:true,closesAt:true,hardStopAt:true}}}})
      if(!attempt||attempt.status!=='COMPLETED'||attempt.excludedAt!==null||
        attempt.participantId!==valid.participantId)blocked('研究反馈不可访问')
      if(attempt.participantId){
        await tx.$queryRaw`SELECT id FROM survey_participants WHERE id=${attempt.participantId}
          AND project_id=${valid.projectId} FOR SHARE`
        const person=await tx.surveyParticipant.findFirst({where:{id:attempt.participantId,
          projectId:valid.projectId,researchCode:input.researchCode,status:'ACTIVE',credentialRevokedAt:null,
          credentialHash:hashResearchCredential(input.accessCredential)},select:{id:true}})
        if(!person)blocked('研究身份已失效')
      }else if(attempt.sessionHash!==hashResearchCredential(input.accessCredential))blocked('研究凭证已失效')
      const consent=await hasSurveyAttemptConsent(tx,{projectId:valid.projectId,waveId:valid.waveId,
        attemptId:valid.attemptId,participantId:attempt.participantId,consentVersion:attempt.wave.consentVersion},
      includesSurveyControlledMatrix(valid.compiledSnapshot.units))
      if(!consent)blocked('当前研究缺少有效的知情同意记录')
      const final=await tx.surveyWaveFinal.findUnique({where:{attemptId:valid.attemptId},
        select:{definitionDigest:true,resultsCipher:true,resultsHash:true,completedAt:true}})
      if(!final||final.definitionDigest!==valid.definitionDigest)blocked('研究反馈来源校验失败')
      return {wave:attempt.wave,final}
    })
    const {wave,final}=verifiedRow
    const result=decryptUnifiedRuntimePayload<SurveyComputedFinal>(final.resultsCipher)
    if(canonicalHash(result)!==final.resultsHash||result.definitionDigest!==valid.definitionDigest)
      blocked('研究反馈结果摘要校验失败')
    const collectionEnd=wave.finishUntil??wave.closesAt
    const collectionClosed=wave.hardStopAt!==null||
      (collectionEnd!==null&&collectionEnd<=new Date())
    const projected=projectSurveyParticipantFeedback(valid.compiledSnapshot.units,result,collectionClosed,valid.compiledSnapshot.governedPackages)
    if(!projected)blocked('研究反馈工具来源缺失')
    const enriched=await attachSurveyParticipantDeclaredReports(valid.compiledSnapshot.units,result,projected,prisma)
    return {...generalReceipt(wave.generalText,final.completedAt),...enriched}
  }
  const final=await prisma.surveyWaveFinal.findFirst({where:{
    attemptId:valid.attemptId,projectId:valid.projectId,waveId:valid.waveId,
  },select:{completedAt:true,id:true,definitionDigest:true}})
  if(!final||valid.status!=='COMPLETED')invalid('本波次尚未完成正式提交')
  if(final.definitionDigest!==valid.definitionDigest)blocked('冻结研究报告来源校验失败')
  // ALLOWLIST: no scoring, raw answers, canonical SJT weights, or longitudinal
  // psychological interpretation may be exposed via participant General.
  return {kind:'GENERAL_ONLY' as const,...generalReceipt(valid.generalText,final.completedAt)}
}

export async function readGeneralForOwnAttempt(input:SurveyReadInput){
  const valid=await verifiedSurveyAttempt(input)
  return readGeneralForVerifiedAttempt(input,valid)
}

/** Authorize a static report image referenced by either rawScoreFeedback or a
 * participant-authorized declaredReport ASSET block. */
export async function authorizeSurveyReportImageAsset(input:SurveyReadInput,assetId:string){
  const valid=await verifiedSurveyAttempt(input)
  const report=await readGeneralForVerifiedAttempt(input,valid)
  if(report.kind!=='DESCRIPTIVE')return null
  const rawImage=report.measurements.flatMap(measurement=>
    'rawScoreFeedback' in measurement?(measurement.rawScoreFeedback??[]).flatMap(feedback=>feedback.images??[]):[])
    .find(image=>image.asset.assetId===assetId)?.asset
  if(rawImage)return rawImage
  return resolveSurveyDeclaredReportAsset(valid.compiledSnapshot.units,report,assetId,prisma)
}
