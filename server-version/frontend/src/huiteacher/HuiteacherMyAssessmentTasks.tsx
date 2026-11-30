import {EducationPersonalChanges} from '../modules/reporting/EducationPersonalTracking'
import {deferredPage} from '../components/page-loading/deferredPage'
import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {MemoryRouter} from 'react-router-dom'
const FinalCompositeAssessment=deferredPage(()=>import('../components/FinalCompositeAssessment'))
const WholeCompositeQuestionnaire=deferredPage(()=>import('../components/WholeCompositeQuestionnaire'))
const CognitiveRunner=deferredPage(async()=>({default:(await import('../modules/cognitive/pages/CognitiveRunner')).CognitiveRunner}))
const SituationalRunner=deferredPage(()=>import('../modules/situational/pages/SituationalRunner'))
import type {CompositeAttemptState,CompositeCurrentItem,CompositeReportStatus,WholeQuestionnaireDefinition,WholeQuestionnaireInput,WholeQuestionnaireReceipt} from '../modules/composite/types'
import type {WholeReceiptLookup} from '../modules/composite/receipt-recovery'
import type {WholeQuestionnaireApi} from '../components/WholeCompositeQuestionnaire'
import {CognitiveAbilityFinalReportPanel,type CognitiveAbilityReportData} from '../modules/reporting/CognitiveAbilityFinalReport'
import {ReceiptOnlyConfirmation} from '../components/ReceiptOnlyConfirmation'
import type {AssessmentVideoCapabilitySources} from '../modules/assessment-media/types'
import type {EducationReportApi} from '../components/education-tools/EducationScalePersonalReport'
import {TeacherAssessmentPage} from './TeacherAssessmentPage'
import {assessmentStatus,type AssessmentListPresentation} from './assessmentTaskPresentation'
import {createTeacherCognitiveClient,createTeacherSituationalClient,createTeacherAssessmentMediaTransport,
 teacherAssessmentParentPath,type TeacherAssessmentTask,type TeacherAssessmentCompletion} from './assessmentRuntime.client'
import {createEducationWholeV2Client} from '../modules/composite/whole-v2.client'
import {captureEducationInlineWhole,educationAttemptIdentity,fetchEducationWholeDefinition,
 withKnownWholeTemplateQuery,type EducationInlineWholePayload} from '../modules/composite/education-whole-client'
import type {InlineWholeDefinitionIdentity} from '../modules/composite/whole-definition-source'
import {isTrainingBusy,runTrainingRetry,TrainingRetryCancelledError} from '../services/trainingBusyRetry'
import {normalizeApiError} from '../utils/normalizeApiError'

export type TeacherAssessmentRuntimeProps={
 api:EducationReportApi;actorKey:string;student?:boolean;
 onCompleted?:(completion:TeacherAssessmentCompletion)=>void;
 renderFeedback?:(completion:TeacherAssessmentCompletion)=>ReactNode
}&AssessmentListPresentation
type Session={task:TeacherAssessmentTask;attempt:CompositeAttemptState|null;child:CompositeCurrentItem|null;completion:TeacherAssessmentCompletion|null}
/** A change of account replaces the complete host, including pending requests,
 * consent state, local completion identity and any injected feedback component. */
export function HuiteacherMyAssessmentTasks(props:TeacherAssessmentRuntimeProps){
 const context=useRef({api:props.api,actorKey:props.actorKey,version:0})
 if(context.current.api!==props.api||context.current.actorKey!==props.actorKey)
  context.current={api:props.api,actorKey:props.actorKey,version:context.current.version+1}
 return <TeacherAssessmentTasksSession key={context.current.version} {...props}/>
}
function TeacherAssessmentTasksSession({api,actorKey,unified=false,student=false,onListStateChange,onCompleted,renderFeedback}:TeacherAssessmentRuntimeProps){
 const [rows,setRows]=useState<TeacherAssessmentTask[]>([]),[cursor,setCursor]=useState<string|null>(null)
 const [list,setList]=useState({pending:true,error:'',loaded:false})
 const [session,setSession]=useState<Session|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [accepted,setAccepted]=useState(false)
 const [freshStart,setFreshStart]=useState(false)
 const generation=useRef(0),listGeneration=useRef(0),active=useRef(session),apiRef=useRef(api)
 const inlineWholeRef=useRef<{attemptId:string;definition:WholeQuestionnaireDefinition}|null>(null)
 const activeIdentityRef=useRef<InlineWholeDefinitionIdentity|null>(null)
 const completed=useRef(new Set<string>()),receiptCompleted=useRef(new Set<string>()),completionCallback=useRef(onCompleted)
 active.current=session;apiRef.current=api;completionCallback.current=onCompleted
 const panel=useRef<HTMLDivElement>(null)
 const mounted=useRef(true)
 const invalidateRequests=useCallback(()=>{generation.current++;listGeneration.current++},[])
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;invalidateRequests()}},[invalidateRequests])
 const refresh=useCallback(async(appendCursor?:string)=>{
  const token=++listGeneration.current
  const valid=()=>mounted.current&&apiRef.current===api&&token===listGeneration.current
  setList(old=>({...old,pending:true,error:''}))
  try{
   const data=await api<{list:TeacherAssessmentTask[];nextCursor:string|null}>('/my-assessment-tasks'+(appendCursor?'?cursor='+encodeURIComponent(appendCursor):''))
   if(!valid())return
   const nextList=data.list.map(row=>{
    if(row.status==='COMPLETED'){receiptCompleted.current.delete(row.executionId);return row}
    if(receiptCompleted.current.has(row.executionId)&&(row.status==='STARTED'||row.status==='ASSIGNED'))return {...row,status:'COMPLETED' as const}
    return row
   })
   setRows(old=>appendCursor?[...old,...nextList.filter(row=>!old.some(value=>value.executionId===row.executionId))]:nextList)
   setCursor(data.nextCursor);setList({pending:false,error:'',loaded:true})
  }catch(reason){if(valid())setList(old=>({...old,pending:false,error:reason instanceof Error?reason.message:'任务列表暂不可读取'}))}
 },[api])
 const markReceiptCompleted=useCallback((executionId:string)=>{
  receiptCompleted.current.add(executionId)
  setRows(old=>old.map(row=>row.executionId===executionId?{...row,status:'COMPLETED' as const}:row))
  void refresh()
 },[refresh])
 useEffect(()=>{
  generation.current++;setSession(null);setBusy(false);setError('');setAccepted(false);completed.current.clear();receiptCompleted.current.clear()
  setRows([]);setCursor(null);setList({pending:true,error:'',loaded:false});void refresh()
  return invalidateRequests
 },[api,refresh,invalidateRequests])
 useEffect(()=>onListStateChange?.({pending:list.pending,error:!!list.error,count:rows.length}),[onListStateChange,list.pending,list.error,rows.length])
 const activeExecutionId=session?.task.executionId
 useEffect(()=>{if(activeExecutionId){panel.current?.focus({preventScroll:true});panel.current?.scrollIntoView?.({block:'start'})}},[activeExecutionId])
 const leave=()=>{
  generation.current++;active.current=null;inlineWholeRef.current=null;activeIdentityRef.current=null;setFreshStart(false);setSession(null);setBusy(false);setError('');setAccepted(false)
 }
 const execute=async(work:(valid:()=>boolean)=>Promise<void>)=>{
  if(!mounted.current||apiRef.current!==api)return
  const token=++generation.current
  const valid=()=>mounted.current&&apiRef.current===api&&generation.current===token
  setBusy(true);setError('')
  try{await work(valid)}catch(reason){if(valid())setError(reason instanceof Error?reason.message:'测评暂不可读取，请重试')}
  finally{if(valid())setBusy(false)}
 }
 const accept=(task:TeacherAssessmentTask,attemptId:string,state:CompositeAttemptState,valid:()=>boolean,inline?:{definition:WholeQuestionnaireDefinition|null;freshlyCreated:boolean})=>{
  if(!valid())return
  if(state.id!==attemptId||state.deliveryMode!=='FINAL_ONLY')throw new Error('测评记录与当前冻结任务不一致')
  if(state.status==='COMPLETED'&&!state.receiptOnly){
   inlineWholeRef.current=null;activeIdentityRef.current=null;setFreshStart(false)
   const completion={executionId:task.executionId,attemptId:state.id,...(task.mode?{mode:task.mode}:{})},key=completion.executionId+':'+completion.attemptId
   setSession({task,attempt:state,child:null,completion})
   setRows(old=>old.map(row=>row.executionId===task.executionId?{...row,status:'COMPLETED' as const}:row))
   // Completion is durable even when list refresh or report reading fails.
   void refresh()
   if(!completed.current.has(key)){completed.current.add(key);completionCallback.current?.(completion)}
  }else{
   if(state.status!=='IN_PROGRESS'&&state.status!=='COMPLETED')throw new Error('当前测评已结束，不能继续作答')
   activeIdentityRef.current=educationAttemptIdentity(state)
   inlineWholeRef.current=inline?.definition?{attemptId:state.id,definition:inline.definition}:null
   setFreshStart(Boolean(inline?.freshlyCreated))
   setSession({task,attempt:state,child:null,completion:null})
   if(state.receiptOnly&&(state.status==='COMPLETED'||state.wholeAcceptedAt))markReceiptCompleted(task.executionId)
  }
 }
 const load=async(task:TeacherAssessmentTask,attemptId:string,valid:()=>boolean)=>{
  inlineWholeRef.current=null;setFreshStart(false)
  const state=await api<CompositeAttemptState>(teacherAssessmentParentPath(attemptId)+'?view=current-unit')
  accept(task,attemptId,state,valid)
 }
 const open=(task:TeacherAssessmentTask)=>{
  if(active.current||busy)return
  generation.current++;inlineWholeRef.current=null;activeIdentityRef.current=null;setFreshStart(false);setAccepted(false);setError('')
  const next={task,attempt:null,child:null,completion:null};active.current=next;setSession(next)
  if(task.runtimeBindingRef)void execute(valid=>load(task,task.runtimeBindingRef!,valid))
 }
 const launch=()=>{
  const source=active.current
  if(!source||busy)return
  void execute(async valid=>{
   const task=source.task
   if(task.runtimeBindingRef){await load(task,task.runtimeBindingRef,valid);return}
   if(task.consentRequired){
    if(!accepted)throw new Error('请先阅读并明确同意本次测评用途与可见性说明')
    await api('/run-executions/'+encodeURIComponent(task.executionId)+'/assessment-consent/accept','POST',{})
    if(!valid())return
   }
   let result:{state:string;runtimeBindingKind?:string;runtimeBindingRef?:string;currentUnit?:CompositeAttemptState} & EducationInlineWholePayload
   try{
    result=await runTrainingRetry(
     ()=>api<{state:string;runtimeBindingKind?:string;runtimeBindingRef?:string;currentUnit?:CompositeAttemptState} & EducationInlineWholePayload>(
      withKnownWholeTemplateQuery('/run-executions/'+encodeURIComponent(task.executionId)+'/start-assessment'),'POST',{delivery:'inline'}),
     (cause)=>isTrainingBusy(cause,['INSTRUMENT_NOT_AVAILABLE','ASSESSMENT_START_BUSY'])
      ? {kind:'retry',retryAfterMs:normalizeApiError(cause).retryAfterMs}
      : {kind:'stop'},
     {isCurrent:valid},
    )
   }catch(cause){if(cause instanceof TrainingRetryCancelledError)return;throw cause}
   if(!valid())return
   if(result.state==='IN_PROGRESS')throw new Error('测评正在建立，请稍后重新核对同一任务')
   if(result.state!=='STARTED'||result.runtimeBindingKind!=='COMPOSITE'||!result.runtimeBindingRef)throw new Error('当前任务尚无获授权的正式运行记录')
   // START is already durable. Preserve its binding even if the first read fails
   // or the participant leaves, so resume never repeats consent or START.
   const startedTask:TeacherAssessmentTask={...task,status:'STARTED',runtimeBindingRef:result.runtimeBindingRef}
   listGeneration.current++
   setList(old=>({...old,pending:false}))
   setRows(old=>old.map(row=>row.executionId===task.executionId?{...row,status:'STARTED',runtimeBindingRef:result.runtimeBindingRef!}:row))
   const startedSession={...source,task:startedTask}
   active.current=startedSession;setSession(startedSession)
   const inline=result.currentUnit
   if(inline&&inline.id===result.runtimeBindingRef&&inline.deliveryMode==='FINAL_ONLY'){
    accept(startedTask,result.runtimeBindingRef,inline,valid,{
     definition:captureEducationInlineWhole(result),
     freshlyCreated:Boolean(result.freshlyCreated),
    })
   }else{
    await load(startedTask,result.runtimeBindingRef,valid)
   }
  })
 }
 const reload=async(progress?:CompositeReportStatus)=>{
  const source=active.current,token=generation.current
  if(!source?.attempt)return
  const valid=()=>mounted.current&&apiRef.current===api&&generation.current===token&&active.current===source
  const attempt=source.attempt
  if(progress?.runCompleted&&progress.attemptId===attempt.id&&progress.attemptEpoch===attempt.attemptEpoch){
   accept(source.task,attempt.id,{...attempt,status:'COMPLETED' as const,progress:100,currentItem:null,allUnitsSubmitted:true},valid)
   return
  }
  await load(source.task,attempt.id,valid)
 }
 const childFinished=()=>{void execute(async valid=>{
  const source=active.current
  if(source?.attempt)await load(source.task,source.attempt.id,valid)
 })}
 const attempt=session?.attempt,child=session?.child
 const parentId=attempt?.id
 const cognitive=useMemo(()=>parentId&&child?.type==='COGNITIVE'&&child.cognitiveSession?.sessionId
  ?createTeacherCognitiveClient(api,parentId,child.id,child.cognitiveSession.sessionId):null,[api,parentId,child])
 const situational=useMemo(()=>parentId&&child?.type==='SITUATIONAL'&&child.situationalAttemptId
  ?createTeacherSituationalClient(api,parentId,child.id,child.situationalAttemptId):null,[api,parentId,child])
 const media=useMemo(()=>attempt?.currentItem?createTeacherAssessmentMediaTransport(api,attempt.id,attempt.currentItem):undefined,[api,attempt])
 const readCognitiveAbilityReport=useCallback(()=>{
  if(!parentId)throw new Error('测评记录尚未建立')
  return api<CognitiveAbilityReportData>(teacherAssessmentParentPath(parentId)+'/v2/cognitive-ability/report')
 },[api,parentId])
 const completedCognitiveWhole=attempt?.status==='COMPLETED'&&attempt.executionMode==='WHOLE_V2'
  && (attempt.items?.some(item=>item.type==='COGNITIVE')||attempt.units?.some(unit=>unit.type==='COGNITIVE'))
 const v2Client=useMemo(
  ()=>attempt?createEducationWholeV2Client(api,teacherAssessmentParentPath(attempt.id)):undefined,
  [api,attempt?.id],
 )
 const wholeApi=useMemo(():WholeQuestionnaireApi|null=>attempt?{
  wholeDefinition:(id:string)=>fetchEducationWholeDefinition({
   attemptId:id,
   attemptBasePath:teacherAssessmentParentPath(id),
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
  submitWhole:async(id:string,input:WholeQuestionnaireInput)=>({code:0,message:'成功',data:await api<WholeQuestionnaireReceipt>(teacherAssessmentParentPath(id)+'/whole/submit','POST',input)}),
  wholeReceipt:async(id:string,submissionId:string,attemptEpoch:number)=>({code:0,message:'成功',data:await api<WholeReceiptLookup>(teacherAssessmentParentPath(id)+'/whole/receipt?submissionId='+encodeURIComponent(submissionId)+'&attemptEpoch='+attemptEpoch)}),
  reportStatus:async(id:string,waitMs?:number)=>({code:0,message:'成功',data:await api<CompositeReportStatus>(teacherAssessmentParentPath(id)+'/whole/progress'+(waitMs&&waitMs>0?'?waitMs='+Math.round(waitMs):''))}),
 }:null,[api,attempt?.id])
 const educationMedia=useMemo(()=>{
  if(!attempt)return undefined
  const root=teacherAssessmentParentPath(attempt.id)
  return {
   loadScaleImage:(itemId:string,assetId:string)=>api<Blob>(root+'/items/'+encodeURIComponent(itemId)+'/scale/assets/'+encodeURIComponent(assetId)+'/content','GET',undefined,{responseType:'blob'}),
   loadScaleVideo:(itemId:string,itemCode:string)=>api<AssessmentVideoCapabilitySources>(root+'/items/'+encodeURIComponent(itemId)+'/scale/items/'+encodeURIComponent(itemCode)+'/video-capability','POST',{}),
   loadFormImage:(sectionId:string,assetId:string)=>api<Blob>(root+'/form-sections/'+encodeURIComponent(sectionId)+'/assets/'+encodeURIComponent(assetId)+'/content','GET',undefined,{responseType:'blob'}),
   loadFormVideo:(sectionId:string,itemId:string,optionIndex:number)=>api<AssessmentVideoCapabilitySources>(root+'/form-sections/'+encodeURIComponent(sectionId)+'/items/'+encodeURIComponent(itemId)+'/options/'+optionIndex+'/video-capability','POST',{}),
  }
 },[api,attempt])
 const submit=async(id:string,unitId:string,type:'scale'|'form',payload:unknown)=>{
  const source=active.current,token=generation.current
  if(!source?.attempt||source.attempt.id!==id||source.completion||source.child
   ||(type==='scale'?source.attempt.currentItem?.id:source.attempt.currentItem?.formSectionId??source.attempt.currentItem?.id)!==unitId)
   throw new Error('作答单元已切换，请重新读取任务')
  const suffix=type==='scale'?'/items/'+encodeURIComponent(unitId)+'/scale/submit?response=receipt':'/form-sections/'+encodeURIComponent(unitId)+'/submit'
  const data=await api<unknown>(teacherAssessmentParentPath(id)+suffix,'POST',payload)
  if(!mounted.current||apiRef.current!==api||generation.current!==token||active.current!==source)throw new Error('任务已切换，请重新读取提交状态')
  return {code:0,message:'本次提交已确认',data}
 }
 const enterChild=(item:CompositeCurrentItem)=>{
  if(student){setError('学生评教仅支持量表与表单。');return}
  const source=active.current
  if(!source?.attempt||source.attempt.currentItem?.id!==item.id)return
  if(item.type==='COGNITIVE'&&!item.cognitiveSession?.sessionId||item.type==='SITUATIONAL'&&!item.situationalAttemptId){setError('当前子测评缺少冻结运行记录');return}
  setSession({...source,child:item})
 }
 const stepped=attempt?<FinalCompositeAssessment key={attempt.id+':'+(attempt.currentItem?.id??'')} state={attempt} campusMode mediaTransport={media}
  submitScale={(id,itemId,input)=>submit(id,itemId,'scale',input)}
  submitFormSection={(id,sectionId,input)=>submit(id,sectionId,'form',input)}
  onReload={reload} onCompleted={()=>{void execute(valid=>load(session.task,attempt.id,valid))}} onExit={leave}
  onEnterCognitive={enterChild} onEnterSituational={enterChild}/>:null
 return <section className={unified?'ht-assessment-source':'ht-panel'} aria-label={unified?undefined:student?'学生评教普通问卷':'教师认知情境与组合测评'}>
  {!unified&&<h2>我的测评任务</h2>}
  {!unified&&list.pending&&<p role="status">正在读取任务…</p>}
  {list.error&&<div role="alert"><p>{list.error}</p><button disabled={list.pending} onClick={()=>void refresh()}>重试读取任务</button></div>}
  {list.loaded&&!rows.length&&!unified&&!list.pending&&!list.error&&<p>暂无分配给你的测评任务。</p>}
  <div className="ht-event-list">{rows.map(task=><article className="ht-event" key={task.executionId}>
   <strong>{task.title}</strong>
   <div className="ht-assessment-task-tags">
    <span className="ht-tag">{assessmentStatus(task.status)}</span>
    {task.mode==='COMPOSITION'&&<span className="ht-tag">普通问卷</span>}
    {task.mode==='PACKAGE_REFERENCE'&&<span className="ht-tag">正式整包</span>}
   </div>
   <div className="ht-assessment-task-context"><p>{task.eventTitle}</p>
    {student&&task.teacherName&&<p>被评价教师：{task.teacherName}</p>}
   </div>
   <button disabled={!!session||busy} onClick={()=>open(task)}>{task.status==='COMPLETED'?'查看完成状态':task.runtimeBindingRef?(student?'继续评价':'继续测评'):(student?'开始评价':'开始测评')}</button>
  </article>)}</div>
  {cursor&&<button disabled={list.pending} onClick={()=>void refresh(cursor)}>加载更多测评任务</button>}
  {session&&<TeacherAssessmentPage kind="answer" title={session.task.title} showTitle={false}>
   <div ref={panel} tabIndex={-1} role="region" aria-label={student?'当前学生评教作答':'当前教师测评作答'}>
    <button onClick={leave}>返回任务列表</button>
    {student&&session.task.teacherName&&<p>被评价教师：{session.task.teacherName}</p>}
    {error&&<p role="alert">{error}</p>}
    {busy&&<p role="status">正在核对测评状态…</p>}
    {attempt?.receiptOnly&&(attempt.status==='COMPLETED'||attempt.wholeAcceptedAt)?
     <ReceiptOnlyConfirmation acceptedAt={attempt.wholeAcceptedAt??attempt.completedAt} onExit={leave}/>:
     session.completion?<div role="status"><h3>{student?'本次评价已完成':'本次测评已完成'}</h3><p>正式作答已提交并确认，反馈按独立授权规则开放。</p>
      {renderFeedback?.(session.completion)}
      {!student&&completedCognitiveWhole&&<CognitiveAbilityFinalReportPanel key={actorKey+':'+parentId} load={readCognitiveAbilityReport}/>}
      {!student&&<EducationPersonalChanges key={'changes:'+session.completion.executionId} api={api} executionId={session.completion.executionId} path={'/run-executions/'+encodeURIComponent(session.completion.executionId)+'/changes'}/>}
     </div>:
     child?.type==='COGNITIVE'&&child.cognitiveSession?.sessionId&&cognitive?
      <MemoryRouter key={actorKey+':'+child.cognitiveSession.sessionId}><CognitiveRunner embedded={{sessionId:child.cognitiveSession.sessionId,api:cognitive,
       completionTitle:'本项认知测评已完成',completionAction:'继续本次测评',completionNotice:'正式提交已确认；继续核对整份任务进度。',
       onCompleted:childFinished,onExit:()=>setSession(old=>old?{...old,child:null}:null)}}/></MemoryRouter>:
     child?.type==='SITUATIONAL'&&child.situationalAttemptId&&attempt&&situational?
      <MemoryRouter key={actorKey+':'+child.situationalAttemptId}><SituationalRunner host={{attemptId:child.situationalAttemptId,parentAttemptId:attempt.id,
       compositeItemId:child.id,instructionsSummary:'作答说明',client:situational,onCompleted:childFinished}}/></MemoryRouter>:
     (attempt?.executionMode==='WHOLE_V2'||attempt?.executionMode==='WHOLE_LOCAL')&&!child&&wholeApi&&educationMedia?<WholeCompositeQuestionnaire state={attempt} isFreshStart={freshStart} fallback={stepped} api={wholeApi} v2Client={v2Client} educationMedia={educationMedia} onExit={leave}
      onReceiptAccepted={acceptedAt=>{
       const current=active.current
       if(!current?.attempt||current.attempt.id!==attempt.id)return
       const nextAttempt:CompositeAttemptState={...current.attempt,receiptOnly:true,wholeAcceptedAt:acceptedAt??current.attempt.wholeAcceptedAt??new Date().toISOString()}
       const nextSession={...current,attempt:nextAttempt}
       active.current=nextSession;setSession(nextSession)
       markReceiptCompleted(current.task.executionId)
      }}
      acceptedNotice="答案已保存，正在处理。完成状态以服务器确认的测评记录为准，交卷回执不会开放个人报告。"
      acceptedAction="查看完成状态"
      committedMessage="答案已保存，正在处理。请勿重复交卷。"
      onCompleted={progress=>{void reload(progress)}}
    />:stepped??
     <div><h3>{session.task.title}</h3>
      {session.task.consentRequired&&!session.task.runtimeBindingRef&&<div>
       {session.task.consentPurpose?.startsWith('cognitive_ability_teacher_self_v1:BUNDLE:education-composition:TEACHER:') ? <>
        <p>作答记录用于本次受控认知能力试测和本人反馈。你可以拒绝同意或在施测时退出。</p>
        <p>个人反馈仅向你本人开放。</p>
       </> : <>
        <p>用途：{session.task.consentPurpose??'本次正式测评'}</p><p>可见性：{session.task.consentVisibility??'按任务授权范围'}</p>
       </>}
       <label><input type="checkbox" checked={accepted} onChange={event=>setAccepted(event.target.checked)}/>我已阅读用途与可见性说明，自愿同意作答。</label>
      </div>}
      <button disabled={busy||session.task.consentRequired&&!session.task.runtimeBindingRef&&!accepted} onClick={launch}>{student?'开始或继续评价':'开始或继续测评'}</button>
     </div>}
    {attempt&&!session.completion&&error&&<button disabled={busy} onClick={childFinished}>重新核对任务进度</button>}
   </div>
  </TeacherAssessmentPage>}
 </section>
}
