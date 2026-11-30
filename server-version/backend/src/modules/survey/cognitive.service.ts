import {prepareSurveyNativeAdmissions,requiresSurveyNativeAdmission} from '../bundle-product/survey-native-admission'
import {freezeSurveyTaskPrefix} from './task-prefix'
export {prepareSurveyCognitivePriorAnswers} from './task-prefix'
import { randomBytes,randomUUID } from 'node:crypto'
import type { Prisma,SurveyCognitiveSession } from '@prisma/client'
import { prisma } from '../../config/database'
import { withFinalOnlyCompletionTransaction } from '../../services/questionnaireProgressService'
import { prepareCanonicalSubmission,assertCanonicalSubmissionPayloadSize,validateSubmissionId } from '../../services/instrumentFinalSubmit'
import { canonicalHash } from '../assessment-runtime/canonical'
import { encryptUnifiedRuntimePayload,decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import { buildSurveyCognitiveReportSnapshot,assertSurveyCognitiveTrialBudget } from './cognitive-bundle-report'
import { administrationProvenanceV1Schema,type AdministrationProvenanceV1 } from '../cognitive/administration-provenance'
import { validateAndNormalizeTrials } from '../cognitive/v2/trial-normalizer'
import { prepareAuthoritativeScorerContext,runPreparedAuthoritativeScorer } from '../cognitive/v2/authoritative-scorer'
import type { PatterncompareConfig } from '../cognitive/schemas/patterncompare.config'
import { createUnifiedCognitiveRawSubmissionPayload } from '../cognitive/unified-raw-submission'
import { getAssessmentOperationalHold } from '../assessment-governance/operational-hold'
import { createTrialEnvelope } from '../cognitive/v2/trial-envelope'
import { matrixStepCommandSchema } from '../cognitive-ability/runtime/matrix-checkpoint'
import { loadControlledMatrixMaterial } from '../cognitive-ability/runtime/matrix-material'
import { readCognitiveAbilitySurveyGrant } from '../cognitive-ability/runtime/entry-admission-grants'
import { assertSurveyControlledMatrixScope, includesSurveyControlledMatrix, readSurveyControlledMatrixBinding, requiresSurveyControlledCognitiveTransport } from './cognitive-matrix-control.definition'
import { advanceSurveyCognitiveAbilityMatrixCheckpoint, clearSurveyCognitiveAbilityMatrixCheckpoint } from './cognitive-ability-matrix-checkpoint'
import { buildSurveyMatrixResearchLedger, readSurveyMatrixResearchRights } from './cognitive-matrix-research'
import { verifiedSurveyAttempt } from './admission.service'
import { lockSurveyTaskAccess } from './task-authority'
import { ensureSurveyFlowAssignment } from './flow.assignment'
import type { ResearchFrozenPublication } from './publication.service'
import { parseFrozenSurveyCognitive,surveyCognitiveTaskDefinition,type FrozenSurveyCognitive } from './cognitive.definition'
import { cognitiveFail,assertSurveyCognitiveLockedAnswers,surveyCognitiveResultReference,
  listSurveyCognitiveSessions,readSurveyCognitiveLockedAnswers,surveyCognitiveReceiptSelect,
  type SurveyCognitiveReceipt,type SurveyCognitiveStoredResult } from './cognitive.results'
export { SurveyCognitiveError } from './cognitive.results'
export type SurveyCognitiveProof={publicId:string;attemptId:string;accessCredential:string;researchCode?:string}
type Known=Awaited<ReturnType<typeof verifiedSurveyAttempt>>
type Tx=Prisma.TransactionClient
const MAX_RAW_BYTES=512*1024
const assertDevice=(input:unknown):AdministrationProvenanceV1=>{
  const value=administrationProvenanceV1Schema.parse(input)
  if(value.deviceClass!=='DESKTOP_LAPTOP'||value.administrationMode!=='KEYBOARD_MOUSE')
    cognitiveFail(400,'本试点只支持桌面或笔记本电脑键盘作答')
  return value
}
const lockAccess=(tx:Tx,proof:SurveyCognitiveProof,known:Known,allowCompleted=false,requireLatestConsent=false)=>
  lockSurveyTaskAccess(tx,proof,known,{kind:'COGNITIVE',allowCompleted,requireLatestConsent,fail:cognitiveFail})

function assertNativeAdmission(snapshot:ResearchFrozenPublication,slotKey:string,session:SurveyCognitiveSession,startedAt:Date){
  if(!snapshot.governedPackages?.some(requiresSurveyNativeAdmission))return
  try{prepareSurveyNativeAdmissions(snapshot.governedPackages,decryptUnifiedRuntimePayload<Record<string,unknown>>(session.lockedAnswersCipher),startedAt,slotKey)}
  catch(error){cognitiveFail(400,error instanceof Error?error.message:'SURVEY_NATIVE_ADMISSION_REQUIRED')}
}

function frozenUnit(snapshot:ResearchFrozenPublication,slotKey:string):FrozenSurveyCognitive{
  const unit=snapshot.units.find(u=>u.instrumentKey===slotKey&&u.kind==='COGNITIVE')
  if(!unit)cognitiveFail(404,'当前冻结研究中没有这个认知工具')
  try{return parseFrozenSurveyCognitive(unit!.compiledDefinition)}
  catch{ return cognitiveFail(409,'认知任务冻结测量定义校验失败') }
}
const scope=(known:Known,slotKey:string)=>({projectId:known.projectId,waveId:known.waveId,
  attemptId:known.attemptId,publicationId:known.publicationId,slotKey})
async function latest(tx:Tx,known:Known,slotKey:string){
  return tx.surveyCognitiveSession.findFirst({where:scope(known,slotKey),orderBy:{epoch:'desc'},
    include:{result:{select:surveyCognitiveReceiptSelect}}})
}
function assertBoundSession(current:Awaited<ReturnType<typeof latest>>,sessionId:string,epoch?:number){
  if(!current||current.id!==sessionId||(epoch!==undefined&&current.epoch!==epoch)||current.status==='ABANDONED')
    cognitiveFail(409,'认知会话已被替换或不属于此作答槽位，请读取当前任务')
  return current!
}
async function boundSession(tx:Tx,known:Known,slotKey:string,sessionId:string,epoch?:number){
  return assertBoundSession(await latest(tx,known,slotKey),sessionId,epoch)
}
async function sessionView(tx:Tx,known:Known,slotKey:string,
  session:SurveyCognitiveSession&{result:SurveyCognitiveReceipt|null},frozen:FrozenSurveyCognitive){
  const result=session.result
  const snapshot=frozen.sessionSnapshot
  const controlledMatrix=Boolean(frozen.schemaVersion===2&&frozen.controlledMatrixScope)
  const lockedPriorAnswers=await readSurveyCognitiveLockedAnswers(tx,{projectId:known.projectId,waveId:known.waveId,
    attemptId:known.attemptId,publicationId:known.publicationId})
  return {sessionId:session.id,assignmentId:null,testType:snapshot.testType,attemptNo:session.epoch,
    attemptEpoch:session.epoch,deliveryMode:'FINAL_ONLY' as const,definitionHash:snapshot.configHash,
    contextSnapshotHash:null,status:session.status==='INTERRUPTED'?'IN_PROGRESS':session.status,
    interrupted:session.status==='INTERRUPTED',restartAvailable:session.status==='INTERRUPTED'&&session.epoch===1,
    configVersion:snapshot.configVersion,engineVersion:snapshot.engineVersion,scoringVersion:snapshot.scoringVersion,
    protocolSignature:snapshot.protocolSignature,protocol:snapshot.protocol,presentation:snapshot.presentation,
    config:controlledMatrix?{}:snapshot.config,randomSeed:controlledMatrix?'':decryptUnifiedRuntimePayload<string>(session.randomSeedCipher),
    ...(controlledMatrix?{controlledMatrix:true as const}:{}),
    profile:frozen.schemaVersion===2?frozen.artifact.identity.profile:null,feedbackDeferred:true,freshAdmission:false,lockedPriorAnswers,nextTrialIndex:0,finishedAt:session.finishedAt,result:null,
    resultReference:result?surveyCognitiveResultReference(result):null,
    surveyBinding:{projectId:known.projectId,waveId:known.waveId,attemptId:known.attemptId,slotKey,
      measurementDigest:frozen.measurementDigest},
  }
}
export async function startSurveyCognitive(proof:SurveyCognitiveProof,slotKey:string,input:{priorAnswers:unknown;administrationProvenance:unknown}){
  const known=await verifiedSurveyAttempt(proof)
  const provenance=assertDevice(input.administrationProvenance)
  return prisma.$transaction(async tx=>{
    const {attempt,snapshot}=await lockAccess(tx,proof,known,false,includesSurveyControlledMatrix(known.compiledSnapshot.units,slotKey))
    const frozen=frozenUnit(snapshot,slotKey)
    const existing=await latest(tx,known,slotKey)
    if(existing){assertNativeAdmission(snapshot,slotKey,existing,attempt.startedAt);return sessionView(tx,known,slotKey,existing,frozen)}
    const hold=getAssessmentOperationalHold({family:'COGNITIVE',key:frozen.sessionSnapshot.testType,version:frozen.sessionSnapshot.engineVersion,scoringVersion:frozen.sessionSnapshot.scoringVersion})
    if(hold)cognitiveFail(409,'该认知协议暂停新任务，请联系研究者')
    const assignment=snapshot.flow?await ensureSurveyFlowAssignment(tx,{...scope(known,slotKey),participantId:known.participantId,
      researchCode:proof.researchCode,accessCredential:proof.accessCredential,snapshot}):null
    const locked=await freezeSurveyTaskPrefix(tx,known,snapshot,slotKey,input.priorAnswers,assignment,attempt.startedAt)
    if(requiresSurveyControlledCognitiveTransport(frozen.sessionSnapshot.testType)){
      if(frozen.schemaVersion!==2||!frozen.controlledMatrixScope)cognitiveFail(409,'此受控认知任务尚无获准研究版本')
      const controlled=frozen as Extract<FrozenSurveyCognitive,{schemaVersion:2}>
      const review=controlled.controlledMatrixScope!
      const unit=snapshot.units.find(unit=>unit.kind==='COGNITIVE'&&unit.instrumentKey===slotKey)
      try{
        readSurveyControlledMatrixBinding(controlled.sessionSnapshot,controlled.artifact)
        if(!unit)throw Error('CONTROLLED_SLOT_MISSING')
        const { assertSurveyMatrixReviewCurrent } = await import('./cognitive-matrix-release')
        await assertSurveyMatrixReviewCurrent({projectId:known.projectId,waveId:known.waveId,draftId:unit.draftId,reviewedReleaseHash:review.reviewedReleaseHash,now:new Date()})
        if(!unit.sourceProvenance)throw Error('CONTROLLED_GRANT_MISSING')
        const grant=await readCognitiveAbilitySurveyGrant(tx,{projectId:known.projectId,sourceProvenance:unit.sourceProvenance,
          collection:{waveId:known.waveId,publicationId:known.publicationId}})
        if(grant.selectedBinding.bindingHash!==review.grantHash)throw Error('GRANT_MISMATCH')
        await assertSurveyControlledMatrixScope({scope:review,projectId:known.projectId,waveId:known.waveId,
          consentVersion:attempt.wave.consentVersion,locked,snapshot})
      }catch{cognitiveFail(403,'受控矩阵未通过本波次版本、成年分组或研究同意检查')}
    }
    const now=new Date()
    const session=await tx.surveyCognitiveSession.create({data:{id:randomUUID(),...scope(known,slotKey),epoch:1,
      measurementDigest:frozen.measurementDigest,status:'IN_PROGRESS',
      randomSeedCipher:encryptUnifiedRuntimePayload(randomBytes(32).toString('hex')),
      lockedAnswersCipher:encryptUnifiedRuntimePayload(locked),lockedAnswersHash:canonicalHash(locked),
      admissionCipher:encryptUnifiedRuntimePayload(provenance),
      retentionReviewAt:new Date(now.getTime()+frozen.partialRetentionDays*86400000),
    }})
    return {...await sessionView(tx,known,slotKey,{...session,result:null},frozen),freshAdmission:true}
  })
}
export async function readSurveyCognitive(proof:SurveyCognitiveProof,slotKey:string,sessionId:string){
  const known=await verifiedSurveyAttempt(proof)
  return prisma.$transaction(async tx=>{
    const {attempt,snapshot}=await lockAccess(tx,proof,known,true,includesSurveyControlledMatrix(known.compiledSnapshot.units,slotKey))
    const frozen=frozenUnit(snapshot,slotKey),current=await boundSession(tx,known,slotKey,sessionId)
    assertNativeAdmission(snapshot,slotKey,current,attempt.startedAt)
    if(current.measurementDigest!==frozen.measurementDigest)cognitiveFail(409,'认知会话测量身份不匹配')
    return sessionView(tx,known,slotKey,current,frozen)
  })
}
export async function interruptSurveyCognitive(proof:SurveyCognitiveProof,slotKey:string,sessionId:string,epoch:number){
  const known=await verifiedSurveyAttempt(proof)
  return prisma.$transaction(async tx=>{
    const {snapshot}=await lockAccess(tx,proof,known)
    const frozen=frozenUnit(snapshot,slotKey),current=await boundSession(tx,known,slotKey,sessionId,epoch)
    if(current.status==='COMPLETED'||(frozen.schemaVersion===2&&frozen.controlledMatrixScope))return sessionView(tx,known,slotKey,current,frozen)
    if(current.status!=='IN_PROGRESS'&&current.status!=='INTERRUPTED')cognitiveFail(409,'当前认知任务不能标记中断')
    if(current.status==='IN_PROGRESS'){
      await tx.surveyCognitiveSession.update({where:{id:current.id},data:{status:'INTERRUPTED',interruptedAt:new Date()}})
      current.status='INTERRUPTED'
    }
    return sessionView(tx,known,slotKey,current,frozen)
  })
}
export async function restartSurveyCognitive(proof:SurveyCognitiveProof,slotKey:string,sessionId:string,epoch:number){
  const known=await verifiedSurveyAttempt(proof)
  return prisma.$transaction(async tx=>{
    const {attempt,snapshot}=await lockAccess(tx,proof,known)
    const frozen=frozenUnit(snapshot,slotKey)
    if(frozen.schemaVersion===2&&frozen.controlledMatrixScope)cognitiveFail(409,'受控矩阵按原冻结作答进度恢复')
    const replacement=await latest(tx,known,slotKey)
    if(replacement)assertNativeAdmission(snapshot,slotKey,replacement,attempt.startedAt)
    if(epoch===1&&replacement?.epoch===2){
      const old=await tx.surveyCognitiveSession.findFirst({where:{...scope(known,slotKey),id:sessionId,epoch:1,status:'ABANDONED'}})
      if(old&&old.measurementDigest===frozen.measurementDigest&&replacement.measurementDigest===frozen.measurementDigest)
        return sessionView(tx,known,slotKey,replacement,frozen)
    }
    const current=assertBoundSession(replacement,sessionId,epoch)
    if(current.result||current.status!=='INTERRUPTED'||current.epoch!==1)
      cognitiveFail(409,'只允许对尚未提交且明确中断的认知任务整单元重做一次')
    if(current.measurementDigest!==frozen.measurementDigest)cognitiveFail(409,'认知会话冻结身份不匹配')
    await tx.surveyCognitiveSession.update({where:{id:current.id},data:{status:'ABANDONED',finishedAt:new Date()}})
    const session=await tx.surveyCognitiveSession.create({data:{id:randomUUID(),...scope(known,slotKey),epoch:2,
      status:'IN_PROGRESS',measurementDigest:current.measurementDigest,
      randomSeedCipher:encryptUnifiedRuntimePayload(randomBytes(32).toString('hex')),
      lockedAnswersCipher:current.lockedAnswersCipher,lockedAnswersHash:current.lockedAnswersHash,
      admissionCipher:current.admissionCipher,retentionReviewAt:current.retentionReviewAt,
    }})
    return {...await sessionView(tx,known,slotKey,{...session,result:null},frozen),freshAdmission:true}
  })
}
export type SurveyCognitiveFinalInput={submissionId:string;attemptEpoch:number;definitionHash:string;
  contextSnapshotHash?:string|null;trials:unknown[];administrationProvenance?:AdministrationProvenanceV1}
export async function submitSurveyCognitiveFinal(proof:SurveyCognitiveProof,slotKey:string,sessionId:string,input:SurveyCognitiveFinalInput){
  const submissionId=validateSubmissionId(input.submissionId)
  const known=await verifiedSurveyAttempt(proof)
  const frozen=frozenUnit(known.compiledSnapshot,slotKey)
  const snapshot=frozen.sessionSnapshot
  if(snapshot.cognitiveAbilityBinding||requiresSurveyControlledCognitiveTransport(snapshot.testType))
    cognitiveFail(409,'当前认知任务只接受服务端受控作答记录')
  const definition=surveyCognitiveTaskDefinition(frozen)
  if(input.definitionHash!==snapshot.configHash||(input.contextSnapshotHash??null)!==null)
    cognitiveFail(409,'认知提交配置身份不匹配')
  const provenance=assertDevice(input.administrationProvenance)
  try{assertSurveyCognitiveTrialBudget(frozen,input.trials.length)}catch{cognitiveFail(400,'认知试次数与原冻结配置不一致')}
  let trials
  try{trials=validateAndNormalizeTrials({definition,values:input.trials,maxTrials:frozen.schemaVersion===2?frozen.maxTrials:120})}
  catch{ return cognitiveFail(400,'认知试次结构或试次数不合法') }
  const raw=createUnifiedCognitiveRawSubmissionPayload({attemptEpoch:input.attemptEpoch,trials,administrationProvenance:provenance})
  const canonical=prepareCanonicalSubmission({sessionId,slotKey,measurementDigest:frozen.measurementDigest,
    definitionHash:input.definitionHash,raw})
  assertCanonicalSubmissionPayloadSize(canonical,MAX_RAW_BYTES,'研究认知 FINAL')
  // Scoring under the original exact frozen trial budget occurs under the same current parent authority lock.
  // Replays return before invoking the scorer or constructing another encrypted raw record.
  return withFinalOnlyCompletionTransaction(async tx=>{
    const {attempt,snapshot:publication}=await lockAccess(tx,proof,known,true)
    const liveFrozen=frozenUnit(publication,slotKey)
    const current=await boundSession(tx,known,slotKey,sessionId,input.attemptEpoch)
    assertNativeAdmission(publication,slotKey,current,attempt.startedAt)
    if(current.measurementDigest!==frozen.measurementDigest||liveFrozen.measurementDigest!==frozen.measurementDigest)
      cognitiveFail(409,'认知测量定义发生变化')
    const admitted=decryptUnifiedRuntimePayload<AdministrationProvenanceV1>(current.admissionCipher)
    if(canonicalHash(admitted)!==canonicalHash(provenance))cognitiveFail(409,'认知输入设备记录与准入不一致')
    const response=(result:{id:string;slotKey:string;epoch:number;resultHash:string;measurementDigest:string;completedAt:Date},replayed:boolean)=>({
      submissionId,payloadHash:canonical.hash,replayed,completed:true,feedbackDeferred:true,
      response:{sessionId,status:'COMPLETED' as const,finishedAt:result.completedAt,completed:true,feedbackDeferred:true},
      resultReference:surveyCognitiveResultReference(result),
    })
    if(current.result){
      if(current.result.submissionId!==submissionId||current.result.payloadHash!==canonical.hash)
        cognitiveFail(409,'这个认知任务已有不同的权威提交，不能覆盖')
      return response(current.result,true)
    }
    if(attempt.status!=='STARTED'||!['IN_PROGRESS','INTERRUPTED'].includes(current.status))
      cognitiveFail(409,'父级研究或认知任务已经结束')
    if(frozen.schemaVersion===2&&snapshot.testType==='patterncompare'){
      const {durationSec,isiMs,validRtFloorMs}=snapshot.config as PatterncompareConfig
      // The native runner stops opening trials when there is too little time for the next stimulus.
      const earliestFinishMs=durationSec*1000-isiMs-validRtFloorMs
      if(Date.now()-current.startedAt.getTime()<earliestFinishMs)cognitiveFail(400,'图形比较计时尚未结束')
    }
    const receipt=await storeSurveyCognitiveFinal(tx,{current,known,slotKey,frozen,trials,raw,provenance,submissionId,payloadHash:canonical.hash})
    return response(receipt,false)
  })
}

/** Persist native FINAL only after the caller holds the canonical Survey access
 * locks and has authenticated, normalized and scoped its source trials. */
async function storeSurveyCognitiveFinal(tx:Tx,input:{
  current:Awaited<ReturnType<typeof boundSession>>;known:Known;slotKey:string;frozen:FrozenSurveyCognitive
  trials:ReturnType<typeof validateAndNormalizeTrials>;raw:ReturnType<typeof createUnifiedCognitiveRawSubmissionPayload>
  provenance:AdministrationProvenanceV1;submissionId:string;payloadHash:string
  cognitiveAbilityResearch?:SurveyCognitiveStoredResult['cognitiveAbilityResearch']
}){
  const {current,known,slotKey,frozen,trials,raw,provenance,submissionId,payloadHash}=input
  const definition=surveyCognitiveTaskDefinition(frozen),snapshot=frozen.sessionSnapshot
  let scored
  try{scored=runPreparedAuthoritativeScorer(prepareAuthoritativeScorerContext({definition,session:snapshot,
    config:definition.configSchema.parse(snapshot.config),trials,
    randomSeed:decryptUnifiedRuntimePayload<string>(current.randomSeedCipher)}))}
  catch{ return cognitiveFail(400,'认知试次缺失、重复、顺序或刺激序列与冻结任务不一致') }
  const completedAt=new Date(),rawHash=canonicalHash(raw)
  const reportSnapshot=frozen.schemaVersion===2?buildSurveyCognitiveReportSnapshot(frozen,scored,completedAt,trials):undefined
  const result:SurveyCognitiveStoredResult={schemaVersion:1,sessionId:current.id,...scope(known,slotKey),
    epoch:current.epoch,measurementDigest:frozen.measurementDigest,configHash:snapshot.configHash,
    protocolSignature:snapshot.protocolSignature,testType:snapshot.testType,configVersion:snapshot.configVersion,engineVersion:snapshot.engineVersion,scoringVersion:snapshot.scoringVersion,
    ...(frozen.schemaVersion===2?{profileArtifactHash:frozen.artifactHash,profile:frozen.artifact.identity.profile,maxTrials:frozen.maxTrials}:{}),
    ...(reportSnapshot?{reportSnapshot}:{}),
    ...(input.cognitiveAbilityResearch?{cognitiveAbilityResearch:input.cognitiveAbilityResearch}:{}),
    timingPolicy:frozen.timingPolicy,maturity:frozen.maturity,referenceMode:snapshot.cognitiveAbilityBinding?'none':frozen.referenceMode,metrics:scored.metrics,
    quality:scored.quality,audit:scored.audit,administrationProvenance:provenance,restartCount:current.epoch-1,
    rawHash,completedAt:completedAt.toISOString(),
  }
  const receipt=await tx.surveyCognitiveResult.create({data:{id:randomUUID(),sessionId:current.id,...scope(known,slotKey),
    epoch:current.epoch,measurementDigest:frozen.measurementDigest,submissionId,payloadHash,
    rawHash,rawCipher:encryptUnifiedRuntimePayload(raw),resultHash:canonicalHash(result),
    resultCipher:encryptUnifiedRuntimePayload(result),trialCount:trials.length,completedAt,
  },select:surveyCognitiveReceiptSelect})
  const updated=await tx.surveyCognitiveSession.updateMany({where:{id:current.id,epoch:current.epoch,
    status:{in:['IN_PROGRESS','INTERRUPTED']}},data:{status:'COMPLETED',finishedAt:completedAt}})
  if(updated.count!==1)cognitiveFail(409,'认知会话状态发生并发变化')
  return receipt
}

export async function advanceSurveyControlledMatrix(proof:SurveyCognitiveProof,slotKey:string,sessionId:string,input:{
  attemptEpoch:number;expectedRevision:number;action:unknown
}){
  const known=await verifiedSurveyAttempt(proof)
  const action=matrixStepCommandSchema.parse(input.action)
  return withFinalOnlyCompletionTransaction(async tx=>{
    const {attempt,snapshot:publication}=await lockAccess(tx,proof,known,true,includesSurveyControlledMatrix(known.compiledSnapshot.units,slotKey))
    const found=frozenUnit(publication,slotKey)
    if(found.schemaVersion!==2||!found.controlledMatrixScope)return cognitiveFail(404,'当前研究认知任务没有受控作答协议')
    const frozen=found
    const current=await boundSession(tx,known,slotKey,sessionId,input.attemptEpoch)
    if(current.measurementDigest!==frozen.measurementDigest)return cognitiveFail(409,'认知会话冻结身份不匹配')
    assertNativeAdmission(publication,slotKey,current,attempt.startedAt)
    const binding=readSurveyControlledMatrixBinding(frozen.sessionSnapshot,frozen.artifact)
    if(binding.consentVersion!==String(attempt.wave.consentVersion))
      return cognitiveFail(403,'当前研究同意版本与受控作答不匹配')
    if(current.result){
      if(action.type==='commit')return cognitiveFail(409,'认知作答已封存，请重新读取结果回执')
      return {revision:input.expectedRevision,status:'LOCKED' as const,view:null,
        resultReference:surveyCognitiveResultReference(current.result)}
    }
    if(attempt.status!=='STARTED'||current.status!=='IN_PROGRESS')return cognitiveFail(409,'当前认知作答已停止')
    const now=new Date(),expiresAt=attempt.wave.finishUntil??attempt.wave.closesAt
    if(!expiresAt)return cognitiveFail(409,'认知作答窗口不可用')
    const material=loadControlledMatrixMaterial('R01',frozen.sessionSnapshot.config)
    const unit=publication.units.find(unit=>unit.kind==='COGNITIVE'&&unit.instrumentKey===slotKey)
    if(!unit)return cognitiveFail(409,'受控矩阵原冻结来源不可用')
    const rights=readSurveyMatrixResearchRights(unit,binding)
    const result=await advanceSurveyCognitiveAbilityMatrixCheckpoint(tx,{
      session:current,binding,material,action,expectedRevision:input.expectedRevision,now,expiresAt,
      ...(rights?{researchTimingItemIds:new Set(rights.allowedItemIds)}:{}),
    })
    if(!result.transcript)return {revision:result.revision,status:'ACTIVE' as const,view:result.view,resultReference:null}
    const state=result.transcript.state
    const trial=createTrialEnvelope({
      trialIndex:0,phase:'test',startedAtPerfMs:0,endedAtPerfMs:state.lastAt-state.startsAt,qualityEvents:[],payload:result.transcript,
    })
    const definition=surveyCognitiveTaskDefinition(frozen)
    assertSurveyCognitiveTrialBudget(frozen,1)
    const trials=validateAndNormalizeTrials({definition,values:[trial],maxTrials:frozen.maxTrials})
    const provenance=assertDevice(decryptUnifiedRuntimePayload<unknown>(current.admissionCipher))
    const raw=createUnifiedCognitiveRawSubmissionPayload({attemptEpoch:current.epoch,trials,administrationProvenance:provenance})
    const canonical=prepareCanonicalSubmission({sessionId,slotKey,measurementDigest:frozen.measurementDigest,
      definitionHash:frozen.sessionSnapshot.configHash,raw})
    assertCanonicalSubmissionPayloadSize(canonical,MAX_RAW_BYTES,'研究认知 FINAL')
    const cognitiveAbilityResearch=buildSurveyMatrixResearchLedger({rights,binding,material,transcript:result.transcript})
    const receipt=await storeSurveyCognitiveFinal(tx,{current,known,slotKey,frozen,trials,raw,provenance,cognitiveAbilityResearch,
      submissionId:canonicalHash(['survey-controlled-matrix-v1',sessionId,canonical.hash]),payloadHash:canonical.hash})
    await clearSurveyCognitiveAbilityMatrixCheckpoint(tx,current,input.expectedRevision)
    return {revision:result.revision,status:'LOCKED' as const,view:null,resultReference:surveyCognitiveResultReference(receipt)}
  })
}

/** Participant recovery projection, independently authorized; never returns trials or private scores. */
export async function readSurveyCognitiveProgress(proof:SurveyCognitiveProof){
  const known=await verifiedSurveyAttempt(proof)
  return readSurveyCognitiveProgressFromVerifiedAttempt(proof,known)
}
/** Internal task projection only. The caller must obtain this locator from
 * verifiedSurveyAttempt for this exact proof, including its publicId/project binding.
 * No route accepts it from clients; current authority is always rechecked below. */
export async function readSurveyCognitiveProgressFromVerifiedAttempt(proof:SurveyCognitiveProof,known:Known){
  if(known.attemptId!==proof.attemptId)cognitiveFail(403,'研究作答不属于当前入口')
  return prisma.$transaction(async tx=>{
    const {snapshot}=await lockAccess(tx,proof,known,true,includesSurveyControlledMatrix(known.compiledSnapshot.units))
    const cognitiveSessions=await listSurveyCognitiveSessions(tx,known.attemptId)
    const lockedPriorAnswers=await readSurveyCognitiveLockedAnswers(tx,{projectId:known.projectId,waveId:known.waveId,
      attemptId:known.attemptId,publicationId:known.publicationId})
    if(snapshot.flow?.experiment?.mode==='QUESTIONNAIRE_VARIANTS'){
      const keys=new Set(snapshot.units.map(u=>u.instrumentKey))
      if(cognitiveSessions.some(s=>!keys.has(s.slotKey))||Object.keys(lockedPriorAnswers).some(key=>!keys.has(key)))
        cognitiveFail(409,'认知进度不属于当前问卷子版本')
    }
    return {cognitiveSessions,lockedPriorAnswers}
  })
}
