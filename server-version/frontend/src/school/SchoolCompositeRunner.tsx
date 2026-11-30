import {deferredPage} from '../components/page-loading/deferredPage'
import { useCallback,useEffect,useMemo,useRef,useState } from 'react'
import {ArrowLeft,CircleCheck} from 'lucide-react'
import {SchoolTaskHelp} from './SchoolTaskHelp'
import { MemoryRouter } from 'react-router-dom'
import FinalCompositeAssessment from '../components/FinalCompositeAssessment'
import WholeCompositeQuestionnaire from '../components/WholeCompositeQuestionnaire'
import { createEducationWholeV2Client } from '../modules/composite/whole-v2.client'
import { CognitiveAbilityFinalReportPanel, type CognitiveAbilityReportData } from '../modules/reporting/CognitiveAbilityFinalReport'
import { ReceiptOnlyConfirmation } from '../components/ReceiptOnlyConfirmation'
import type { CompositeReportStatus, WholeQuestionnaireInput, WholeQuestionnaireReceipt, WholeQuestionnaireDefinition } from '../modules/composite/types'
import type { WholeReceiptLookup } from '../modules/composite/receipt-recovery'
import type { WholeQuestionnaireApi } from '../components/WholeCompositeQuestionnaire'
import {
  captureEducationInlineWhole,
  educationAttemptIdentity,
  fetchEducationWholeDefinition,
  withKnownWholeTemplateQuery,
  type EducationInlineWholePayload,
} from '../modules/composite/education-whole-client'
import type { InlineWholeDefinitionIdentity } from '../modules/composite/whole-definition-source'
const CognitiveRunner=deferredPage(async()=>({default:(await import('../modules/cognitive/pages/CognitiveRunner')).CognitiveRunner}))
import type { CognitiveSessionApi } from '../modules/cognitive/api'
import type { CognitiveSession } from '../modules/cognitive/types'
const SituationalRunner=deferredPage(()=>import('../modules/situational/pages/SituationalRunner'))
import type { SituationalRunnerClient, SituationalFinalSubmitPayload } from '../modules/situational/api'
import type { SituationalAttemptResponse } from '../modules/situational/types'
import type { AssessmentVideoCapabilitySources } from '../modules/assessment-media/types'
import type { CompositeAttemptState,CompositeCurrentItem } from '../modules/composite/types'
import type { ApiResponse } from '../types'
import type { SchoolApi } from './SchoolRecovery'
import { isTrainingBusy, runTrainingRetry, TrainingRetryCancelledError } from '../services/trainingBusyRetry'
import { normalizeApiError } from '../utils/normalizeApiError'
import './school-assessment.css'

export type CampusExecutionRef={
  organizationId:string;courseId:string;runId:string;executionId:string
  resumeExisting?:boolean
  consentRequired?:boolean;consentPurpose?:string|null;consentVisibility?:string|null
}
export function SchoolCompositeRunner({api,execution,onExit,onFinished,onParentCompleted,title,observer=false,observerTaskTitle,observerRole='teacher'}:{
  api:SchoolApi;execution:CampusExecutionRef;title?:string;observer?:boolean;observerTaskTitle?:string;observerRole?:'teacher'|'parent'
  onExit:()=>void;onFinished:()=>void;onParentCompleted?:()=>void
}){
  const identity=useMemo(()=>({api,executionId:execution.executionId,organizationId:execution.organizationId,courseId:execution.courseId,runId:execution.runId}),[api,execution.executionId,execution.organizationId,execution.courseId,execution.runId])
  const currentIdentity=useRef<typeof identity|null>(identity);currentIdentity.current=identity
  const completion=useRef<string|null>(null),onParentCompletedRef=useRef(onParentCompleted)
  onParentCompletedRef.current=onParentCompleted
  const inlineWholeRef=useRef<{attemptId:string;definition:WholeQuestionnaireDefinition}|null>(null)
  const activeIdentityRef=useRef<InlineWholeDefinitionIdentity|null>(null)
  const [freshStart,setFreshStart]=useState(false)
  useEffect(()=>{
    currentIdentity.current=identity;completion.current=null;inlineWholeRef.current=null;activeIdentityRef.current=null;setFreshStart(false)
    return()=>{currentIdentity.current=null}
  },[identity])
  const panelRef=useRef<HTMLElement>(null)
  useEffect(()=>{
    panelRef.current?.focus({preventScroll:true})
    panelRef.current?.scrollIntoView?.({block:'start'})
  },[execution.executionId])
  const [state,setState]=useState<CompositeAttemptState|null>(null)
  const [child,setChild]=useState<CompositeCurrentItem|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [done,setDone]=useState(false)
  const [consentAccepted,setConsentAccepted]=useState(false)
  // This hint only skips signing a new admission consent. Protected START replay
  // and attempt reads keep their existing identity/population checks; FINAL
  // independently revalidates the frozen accepted consent.
  const needsAdmissionConsent=!!execution.consentRequired&&!execution.resumeExisting
  const prefix=`/organizations/${execution.organizationId}/activities/${execution.courseId}/runs/${execution.runId}/executions/${execution.executionId}`
  const wrapped=<T,>(data:T):ApiResponse<T>=>({code:0,message:'成功',data})
  const markCompleted=useCallback((attemptId:string)=>{
    setDone(true)
    if(!observer&&completion.current!==attemptId){completion.current=attemptId;onParentCompletedRef.current?.()}
  },[observer])
  const load=useCallback(async(id:string)=>{
    inlineWholeRef.current=null
    setFreshStart(false)
    const result=await api<CompositeAttemptState>('/composite-attempts/'+encodeURIComponent(id)+'?view=current-unit')
    if(currentIdentity.current!==identity)return
    if(result.id!==id)throw new Error('测评记录与当前任务不一致，请重新读取。')
    if(result.deliveryMode!=='FINAL_ONLY')throw new Error('不支持通过校园入口重启历史旧版测评')
    activeIdentityRef.current=educationAttemptIdentity(result)
    setState(result)
    if(result.status==='COMPLETED'&&!result.receiptOnly)markCompleted(result.id)
  },[api,identity,markCompleted])
  const start=async()=>{
    setBusy(true);setError('');inlineWholeRef.current=null;setFreshStart(false)
    try{
      // Only the respondent may accept a frozen observer Run consent; a
      // student's/guardian's activity association never implies consent.
      if(needsAdmissionConsent&&!consentAccepted)
        throw new Error('请先阅读并明确同意本次观察测评使用范围')
      if(needsAdmissionConsent){
        await api(prefix+'/consent/accept','POST',{})
      }
      if(currentIdentity.current!==identity)return
      const result=await runTrainingRetry(
        ()=>api<{
          state:'STARTED'|'IN_PROGRESS';runtimeBindingKind?:string;runtimeBindingRef?:string;currentUnit?:CompositeAttemptState
        } & EducationInlineWholePayload>(withKnownWholeTemplateQuery(prefix+'/start'),'POST',{delivery:'inline'}),
        (cause)=>isTrainingBusy(cause,['INSTRUMENT_NOT_AVAILABLE','ASSESSMENT_START_BUSY'])
          ? {kind:'retry',retryAfterMs:normalizeApiError(cause).retryAfterMs}
          : {kind:'stop'},
        {isCurrent:()=>currentIdentity.current===identity},
      )
      if(result.state==='IN_PROGRESS'){
        setError('启动请求正在确认中，请重新核对；请勿重复开启另一份测评。')
        return
      }
      if(result.state!=='STARTED'||result.runtimeBindingKind!=='COMPOSITE'
        ||!result.runtimeBindingRef)throw new Error('正式测评尚未提供安全的 Composite 执行实例')
      if(result.currentUnit&&result.currentUnit.id===result.runtimeBindingRef&&result.currentUnit.deliveryMode==='FINAL_ONLY'){
        if(currentIdentity.current!==identity)return
        activeIdentityRef.current=educationAttemptIdentity(result.currentUnit)
        const inline=captureEducationInlineWhole(result)
        inlineWholeRef.current=inline?{attemptId:result.currentUnit.id,definition:inline}:null
        setFreshStart(Boolean(result.freshlyCreated))
        setState(result.currentUnit)
        if(result.currentUnit.status==='COMPLETED'&&!result.currentUnit.receiptOnly)markCompleted(result.currentUnit.id)
      }else{
        await load(result.runtimeBindingRef)
      }
    }catch(e){if(!(e instanceof TrainingRetryCancelledError))setError(e instanceof Error?e.message:'测评暂时不能开始')}
    finally{setBusy(false)}
  }
  const videoLoader=useCallback(async(url:string)=>{
    if(!url.startsWith('/api/campus/'))throw new Error('不允许使用培训版测评媒体')
    return api<AssessmentVideoCapabilitySources>(url.slice('/api/campus'.length),'POST',{})
  },[api])
  const situationalClient=useMemo<SituationalRunnerClient|null>(()=>{
    if(!child?.situationalAttemptId||!state)return null
    const attemptId=state.id,itemId=child.id
    const prefix='/composite-attempts/'+encodeURIComponent(attemptId)+'/items/'
      +encodeURIComponent(itemId)+'/situational/'
    const startPath=(id:string)=>prefix+encodeURIComponent(id)
    const blob=async(path:string)=>{
      const resp=await fetch('/api/campus'+path,{credentials:'same-origin'})
      if(!resp.ok)throw new Error('校园测评视觉内容无法访问')
      return resp.blob()
    }
    const execute=async<T,>(path:string,method:'GET'|'POST'='GET',payload?:unknown):Promise<ApiResponse<T>>=>
      wrapped(await api<T>(path,method,payload))
    return {
      start:async()=>{throw new Error('嵌入测评实例必须由官方 Run 启动')},
      resume:(id:string)=>execute<SituationalAttemptResponse>(startPath(id)),
      result:(id:string)=>execute<SituationalAttemptResponse>(startPath(id)),
      submit:(id:string,payload:SituationalFinalSubmitPayload)=>
        execute<SituationalAttemptResponse>(startPath(id)+'/submit','POST',payload),
      loadAsset:(id:string,assetId:string)=>blob(startPath(id)+'/assets/'+encodeURIComponent(assetId)+'/content'),
      loadVideoSources:(id:string,sceneKey:string)=>
        execute<AssessmentVideoCapabilitySources>(
          startPath(id)+'/scenes/'+encodeURIComponent(sceneKey)+'/video-sources'),
    }
  },[api,child?.id,child?.situationalAttemptId,state?.id])
  // Only the existing frozen Composite child session is eligible. No
  // /api/cognitive training credential, standalone start or raw score endpoint.
  const cognitiveClient=useMemo<CognitiveSessionApi|null>(()=>{
    if(!state||!child?.cognitiveSession?.sessionId||child.type!=='COGNITIVE')return null
    const attemptId=state.id,itemId=child.id
    const location=(sessionId:string)=>'/composite-attempts/'+encodeURIComponent(attemptId)
      +'/items/'+encodeURIComponent(itemId)+'/cognitive/'+encodeURIComponent(sessionId)
    const loadBlob=async(path:string)=>{
      const response=await fetch('/api/campus'+path,{credentials:'same-origin'})
      if(!response.ok)throw new Error('校园认知测评素材不可访问')
      return response.blob()
    }
    return {
      getSession:async(sessionId)=>wrapped(await api<CognitiveSession>(location(sessionId))),
      submitFinal:async(sessionId,payload)=>wrapped(await api<{
        completed:boolean;feedbackDeferred:boolean;replayed:boolean
      }>(location(sessionId)+'/submit','POST',payload)),
      loadAsset:(sessionId,assetId)=>loadBlob(location(sessionId)+'/assets/'+encodeURIComponent(assetId)+'/content'),
      issueVideoCapabilities:async(sessionId,videoKey)=>wrapped(await api<AssessmentVideoCapabilitySources>(
        location(sessionId)+'/video-capabilities','POST',{videoKey})),
      appendTrial:async()=>{throw new Error('校园认知测评只支持一次性 FINAL 提交')},
      completeSession:async()=>{throw new Error('校园认知测评只支持一次性 FINAL 提交')},
    }
  },[api,child?.id,child?.type,child?.cognitiveSession?.sessionId,state?.id])
  const childFinished=async()=>{
    setChild(null)
    if(state)try{await load(state.id)}catch(e){setError(e instanceof Error?e.message:'测评进度刷新失败')}
  }
  const ordinaryAnswer=Boolean((title||observer)&&state&&!done&&!child&&['FORM_SECTION','SCALE'].includes(state.currentItem?.type??''))
  const compactNotes=ordinaryAnswer||Boolean(title&&child)
  const observerReady=observer&&!state&&!done
  const observerAnswer=observer&&ordinaryAnswer
  const observerComplete=observer&&done
  const consentPurpose=observer&&execution.consentPurpose?.startsWith('organization_run:FORM:')
    ?'填写本次学校安排的观察问卷。'
    :observer&&execution.consentPurpose?.startsWith('organization_run:SCALE:')
      ?'完成本次学校安排的观察量表。'
      :execution.consentPurpose||'学校正式授权的教育观察'
  const observerVisibility:Record<string,string>={
    PRIVATE_RESPONDENT:'本次同意不额外授权向其他人员共享结果。',
    ASSIGNING_TEACHER:'本次同意包含向任务布置方共享结果的授权。',
    SHARED_COURSE_LEAD:'本次同意包含向课程负责人共享结果的授权。',
  }
  const consentVisibility=observer&&execution.consentVisibility&&observerVisibility[execution.consentVisibility]
    ||execution.consentVisibility||'仅限经授权人员'
  const reportAttemptId=state?.id
  const readCognitiveAbilityReport=useCallback(()=>{
    if(!reportAttemptId)throw new Error('测评记录尚未建立')
    return api<CognitiveAbilityReportData>('/composite-attempts/'+encodeURIComponent(reportAttemptId)+'/v2/cognitive-ability/report')
  },[api,reportAttemptId])
  const completedCognitiveWhole=state?.status==='COMPLETED'&&state.executionMode==='WHOLE_V2'
    && (state.items?.some(item=>item.type==='COGNITIVE')||state.units?.some(unit=>unit.type==='COGNITIVE'))
  const v2Client=useMemo(
    ()=>state?createEducationWholeV2Client(api,'/composite-attempts/'+encodeURIComponent(state.id), { schoolLearningSteps: true }):undefined,
    [api,state?.id],
  )
  const wholeApi=useMemo(():WholeQuestionnaireApi=>({
    wholeDefinition:(id:string)=>fetchEducationWholeDefinition({
      attemptId:id,
      attemptBasePath:'/composite-attempts/'+encodeURIComponent(id),
      consumeInline:(attemptId)=>{
        const pending=inlineWholeRef.current
        inlineWholeRef.current=null
        return {
          inline:pending&&pending.attemptId===attemptId?pending.definition:null,
          identity:activeIdentityRef.current,
        }
      },
      get:<T,>(path:string)=>api<T>(path),
    }),
    submitWhole:async(id:string,input:WholeQuestionnaireInput)=>wrapped(await api<WholeQuestionnaireReceipt>('/composite-attempts/'+encodeURIComponent(id)+'/whole/submit','POST',input)),
    wholeReceipt:async(id:string,submissionId:string,attemptEpoch:number)=>wrapped(await api<WholeReceiptLookup>('/composite-attempts/'+encodeURIComponent(id)+'/whole/receipt?submissionId='+encodeURIComponent(submissionId)+'&attemptEpoch='+attemptEpoch)),
    reportStatus:async(id:string,waitMs?:number)=>wrapped(await api<CompositeReportStatus>('/composite-attempts/'+encodeURIComponent(id)+'/whole/progress'+(waitMs&&waitMs>0?'?waitMs='+Math.round(waitMs):''))),
  }),[api])
  const educationMedia=useMemo(()=>{
    const root='/composite-attempts/'+encodeURIComponent(state?.id||'')
    return {
      loadScaleImage:(itemId:string,assetId:string)=>api<Blob>(root+'/items/'+encodeURIComponent(itemId)+'/scale/assets/'+encodeURIComponent(assetId)+'/content','GET',undefined,{responseType:'blob'}),
      loadScaleVideo:(itemId:string,itemCode:string)=>api<AssessmentVideoCapabilitySources>(root+'/items/'+encodeURIComponent(itemId)+'/scale/items/'+encodeURIComponent(itemCode)+'/video-capability','POST',{}),
      loadFormImage:(sectionId:string,assetId:string)=>api<Blob>(root+'/form-sections/'+encodeURIComponent(sectionId)+'/assets/'+encodeURIComponent(assetId)+'/content','GET',undefined,{responseType:'blob'}),
      loadFormVideo:(sectionId:string,itemId:string,optionIndex:number)=>api<AssessmentVideoCapabilitySources>(root+'/form-sections/'+encodeURIComponent(sectionId)+'/items/'+encodeURIComponent(itemId)+'/options/'+optionIndex+'/video-capability','POST',{}),
    }
  },[api,state?.id])
  const stepped=state?<FinalCompositeAssessment
      state={state}
      campusMode
      instructionsSummary={ordinaryAnswer?'作答说明':undefined}
      instructionsAppendix={observerAnswer?<><p>返回任务不会提交当前作答。已提交的结果保留；尚未提交的内容可能无法保留。</p><p>完成测评不会自动向家长或普通教师开放学生个人心理报告。</p></>:undefined}
      campusVideoLoader={videoLoader}
      submitFormSection={async(_id,sectionId,input)=>{
        return wrapped(await api('/composite-attempts/'+encodeURIComponent(state.id)+'/form-sections/'+encodeURIComponent(sectionId)+'/submit','POST',input))
      }}
      submitScale={async(_id,itemId,input)=>{
        return wrapped(await api('/composite-attempts/'+encodeURIComponent(state.id)+'/items/'+encodeURIComponent(itemId)+'/scale/submit?response=receipt','POST',input))
      }}
      onReload={()=>load(state.id)}
      onExit={onExit}
      onCompleted={()=>{if(state.status==='COMPLETED')setDone(true)}}
      onEnterCognitive={item=>{
        if(!item.cognitiveSession?.sessionId){
          setError('认知子测评缺少经过冻结的会话，请联系学校')
          return
        }
        setChild(item)
      }}
      onEnterSituational={item=>{
        if(!item.situationalAttemptId){
          setError('嵌入情境测评缺少冻结实例，请联系学校')
          return
        }
        setChild(item)
      }}
    />:null

  const receiptAccepted=Boolean(state?.receiptOnly&&(state.status==='COMPLETED'||state.wholeAcceptedAt))
  const exitRunner=receiptAccepted?onFinished:onExit

  return <section data-school-child={title?child?.type:undefined} className={"hs-panel hs-runner"+(observerReady?' hs-observer-runner--ready':'')+(observerComplete?' hs-observer-runner--done':'')+(title&&child?' hs-school-task-runner--child':'')+(ordinaryAnswer?' hs-school-task-runner--answer':'')+(observerAnswer?' hs-observer-runner--answer':'')+(title?" hs-school-task-runner"+(!state&&!done?" hs-school-task-runner--ready":""):"")} ref={panelRef} tabIndex={-1} aria-label="校园任务作答"
    onMouseOut={observerAnswer?event=>{const details=(event.target as Element).closest<HTMLDetailsElement>('details.assessment-instructions');if(details&&!details.contains(event.relatedTarget as Node|null))details.open=false}:undefined}
    onPointerDownCapture={observerAnswer?event=>{const details=panelRef.current?.querySelector<HTMLDetailsElement>('details.assessment-instructions');if(details&&!details.contains(event.target as Node))details.open=false}:undefined}
    onBlurCapture={observerAnswer?event=>{const details=(event.target as Element).closest<HTMLDetailsElement>('details.assessment-instructions');if(details&&!details.contains(event.relatedTarget as Node|null))details.open=false}:undefined}
    onKeyDown={observerAnswer?event=>{const details=panelRef.current?.querySelector<HTMLDetailsElement>('details.assessment-instructions');if(event.key==='Escape'&&details?.open){details.open=false;details.querySelector<HTMLElement>('summary')?.focus()}}:undefined}>
    {observerComplete?null:observerReady||observerAnswer?<>
      <div className={'hs-observer-ready-toolbar'+(observerAnswer?' hs-observer-answer-toolbar':'')}><button className="hs-runner-back" disabled={busy} onClick={exitRunner}><ArrowLeft size={17} aria-hidden="true"/>返回任务</button>
        {!observerAnswer&&<SchoolTaskHelp label="作答与隐私说明" buttonText="作答说明"><p><strong>离开与提交</strong><br/>返回不会提交当前作答。已成功提交的结果会保留；尚未提交的内容可能无法保留。</p><p><strong>结果可见性</strong><br/>完成测评不会自动向家长或普通教师开放学生个人心理报告。</p></SchoolTaskHelp>}
      </div>
      {observerReady&&<header className="hs-observer-ready-heading"><p>{observerRole==='parent'?'家长观察测评':'教师观察测评'}</p><h2>{observerTaskTitle||'校园正式测评'}</h2></header>}
    </>:<>
    <div className="hs-actions"><button className="hs-runner-back" disabled={busy} onClick={exitRunner}><ArrowLeft size={17} aria-hidden="true"/>返回活动</button></div>
    {!compactNotes&&<p className="hs-runner-note">返回不会提交当前作答。已成功提交的结果会保留；尚未提交的内容可能无法保留。</p>}
    {title?<h1 hidden={Boolean(state)&&!done}>{title}</h1>:<h2 hidden={Boolean(state)}>校园正式测评</h2>}
    {compactNotes?<details className="hs-school-runner-help"><summary>任务与隐私说明</summary><p>返回不会提交当前作答。已成功提交的结果会保留；尚未提交的内容可能无法保留。</p><p>答案在官方评估引擎中结算，不会因为你完成测评就自动公开给家长或普通教师。</p></details>:<p className="hs-runner-note">答案在官方评估引擎中结算，不会因为你完成测评就自动公开给家长或普通教师。</p>}
    </>}
    {error&&<p className="hs-alert" role="alert">{error}</p>}
    {receiptAccepted?<ReceiptOnlyConfirmation acceptedAt={state?.wholeAcceptedAt??state?.completedAt} onExit={exitRunner}/>:done?<div role="status" className="hs-message">
      {observer?<><CircleCheck className="hs-observer-complete-icon" size={36} aria-hidden="true"/><h1>本次测评已完成</h1></>:<h3>本次测评已完成</h3>}
      <p>{observer?'作答已提交。报告会按学校的授权与隐私规则开放。':'已收到正式完成确认。报告是否可查看由独立披露政策决定。'}</p>
      {!observer&&completedCognitiveWhole&&<CognitiveAbilityFinalReportPanel key={execution.executionId+':'+reportAttemptId} load={readCognitiveAbilityReport}/>}
      <button onClick={()=>{if(state?.status==='COMPLETED')onFinished();else onExit()}}>{observer?'返回任务列表':'返回我的校园活动'}</button>
    </div>:
    child?.type==='COGNITIVE'&&child.cognitiveSession?.sessionId&&state&&cognitiveClient?
      <MemoryRouter key={child.cognitiveSession.sessionId}
        initialEntries={['/campus/cognitive/sessions/'+encodeURIComponent(child.cognitiveSession.sessionId)]}>
        <CognitiveRunner campus={{
          sessionId:child.cognitiveSession.sessionId,
          api:cognitiveClient,
          onCompleted:()=>{void childFinished()},
          onExit:()=>{setChild(null)},
        }}/>
      </MemoryRouter>:
    child?.type==='SITUATIONAL'&&child.situationalAttemptId&&state&&situationalClient?
      <MemoryRouter initialEntries={['/relational/situational/attempts/'+child.situationalAttemptId]}>
        <SituationalRunner campus={{
          attemptId:child.situationalAttemptId,
          parentAttemptId:state.id,compositeItemId:child.id,
          instructionsSummary:title?'作答说明':undefined,
          client:situationalClient,onCompleted:()=>{void childFinished()},
        }}/>
      </MemoryRouter>:
    (state?.executionMode==='WHOLE_V2'||state?.executionMode==='WHOLE_LOCAL')&&!child?<WholeCompositeQuestionnaire state={state} isFreshStart={freshStart} fallback={stepped} api={wholeApi} v2Client={v2Client} educationMedia={educationMedia} onExit={exitRunner}
      onReceiptAccepted={acceptedAt=>{
        if(currentIdentity.current!==identity)return
        setState(prev=>prev?{...prev,receiptOnly:true,wholeAcceptedAt:acceptedAt??prev.wholeAcceptedAt??new Date().toISOString()}:prev)
      }}
      acceptedNotice="答案已保存，正在处理。完成状态以服务器确认的测评记录为准，交卷回执不会开放个人报告。"
      acceptedAction="查看完成状态"
      committedMessage="答案已保存，正在处理。请勿重复交卷。"
      onCompleted={progress=>{
        if(currentIdentity.current!==identity)return
        if(progress?.runCompleted&&progress.attemptId===state.id&&progress.attemptEpoch===state.attemptEpoch){
          setState({...state,status:'COMPLETED',progress:100,currentItem:null,allUnitsSubmitted:true})
          markCompleted(state.id)
        }else void load(state.id)
      }}
    />:stepped??<div className="hs-school-task-launch">
      {observerReady&&<p className="hs-observer-ready-prompt">确认任务后，开始或继续本次测评。</p>}
      {needsAdmissionConsent&&<div className="hs-panel hs-runner-consent">
        <h3>{observer?'测评知情同意':'本次受控观察测评的知情同意'}</h3>
        <p>用途：{consentPurpose}</p>
        <p>{observer?'共享范围：':'可见性政策：'}{consentVisibility}</p>
        <p className="hs-consent-report-note">{observer?'完成作答不会自动开放学生个人心理报告；不同意则不会开始测评。':'是否可披露任何个人心理报告仍由独立的报告政策决定，拒绝同意不会触发作答。'}</p>
        <label className="hs-consent"><input type="checkbox"
          checked={consentAccepted} onChange={e=>setConsentAccepted(e.target.checked)}/>
          <span>我已阅读本次测评的用途与可见性说明，自愿同意作答。</span>
        </label>
      </div>}
      <button className="hs-primary" aria-label={observerReady&&!busy?'开始或继续正式测评':undefined} disabled={busy||(needsAdmissionConsent&&!consentAccepted)}
        onClick={()=>void start()}>
        {busy?'正在核对正式测评…':observerReady?'开始／继续测评':'开始或继续正式测评'}
      </button>
    </div>}
  </section>
}
