import {act,fireEvent,render,screen,waitFor,cleanup} from '@testing-library/react'
import {afterEach,describe,it,expect,vi} from 'vitest'
import type {EducationReportApi} from '../components/education-tools/EducationScalePersonalReport'
import type {CompositeAttemptState,CompositeCurrentItem} from '../modules/composite/types'
import {HuiteacherMyAssessmentTasks} from './HuiteacherMyAssessmentTasks'
import type {TeacherAssessmentTask} from './assessmentRuntime.client'
import {clearWholeQuestionnaireTemplateCacheForTest} from '../modules/composite/whole-definition-source'

vi.mock('./TeacherAssessmentPage',()=>({TeacherAssessmentPage:({children}:{children:React.ReactNode})=><>{children}</>}))
vi.mock('../components/FinalCompositeAssessment',()=>({default:(props:{state:CompositeAttemptState;onEnterCognitive:(item:CompositeCurrentItem)=>void;
 onEnterSituational:(item:CompositeCurrentItem)=>void;onCompleted:()=>void;onReload:()=>Promise<void>;
 submitScale:(id:string,itemId:string,payload:unknown)=>Promise<unknown>;submitFormSection:(id:string,sectionId:string,payload:unknown)=>Promise<unknown>})=>
 <div><p>共享单元：{props.state.currentItem?.type??'无当前单元'}</p>
  <button onClick={()=>props.onEnterCognitive(props.state.currentItem!)}>进入认知子项</button>
  <button onClick={()=>props.onEnterSituational(props.state.currentItem!)}>进入情境子项</button>
  <button onClick={()=>props.onCompleted()}>子组件完成提示</button>
  <button onClick={()=>void props.onReload()}>刷新单元</button>
  <button onClick={()=>void props.submitScale(props.state.id,props.state.currentItem!.id,{fixture:'scale'}).then(()=>props.onReload())}>提交量表子项</button>
  <button onClick={()=>void props.submitFormSection(props.state.id,props.state.currentItem!.formSectionId!,{fixture:'form'}).then(()=>props.onReload())}>提交表单子项</button>
 </div>}))
vi.mock('../modules/cognitive/pages/CognitiveRunner',()=>({CognitiveRunner:({embedded}:{embedded:{onCompleted:()=>void;onExit:()=>void}})=><div>
 <p>Teacher认知宿主</p><button onClick={embedded.onCompleted}>认知提交已确认</button><button onClick={embedded.onExit}>返回整份任务</button></div>}))
vi.mock('../modules/situational/pages/SituationalRunner',()=>({default:({host}:{host:{onCompleted:()=>void}})=><div>
 <p>Teacher情境宿主</p><button onClick={host.onCompleted}>情境提交已确认</button></div>}))
afterEach(cleanup)
const task:TeacherAssessmentTask={executionId:'execution',organizationId:'org',runId:'run',eventId:'event',eventTitle:'合成正式活动',title:'合成混合任务',
 family:'BUNDLE',status:'STARTED',runStatus:'PUBLISHED',runtimeBindingRef:'parent',consentRequired:false,consentPurpose:null,consentVisibility:null}
const item=(type:CompositeCurrentItem['type']):CompositeCurrentItem=>({id:type.toLowerCase(),type,required:true,position:0,
 ...(type==='COGNITIVE'?{cognitiveSession:{sessionId:'session'} as CompositeCurrentItem['cognitiveSession']}:{}),
 ...(type==='SITUATIONAL'?{situationalAttemptId:'sjt'}:{}),...(type==='FORM_SECTION'?{formSectionId:'section'}:{})})
const state=(type:CompositeCurrentItem['type']|null,status:CompositeAttemptState['status']='IN_PROGRESS'):CompositeAttemptState=>({id:'parent',assessmentId:'runtime',name:task.title,
 instruction:null,status,deliveryMode:'FINAL_ONLY',currentItem:type?item(type):null,items:[],completedItems:0,totalItems:4,progress:0,currentIndex:0,
 startedAt:'2026-10-27T00:00:00Z',lastSavedAt:'2026-10-27T00:00:00Z',completedAt:status==='COMPLETED'?'2026-10-27T00:01:00Z':null,anonymousCode:null})
function fixture(states:CompositeAttemptState[],tasks:TeacherAssessmentTask[]=[task]){
 let position=0
 const api=vi.fn(async(path:string,..._rest:unknown[])=>{
  if(path.startsWith('/my-assessment-tasks'))return {list:tasks,nextCursor:null}
  if(path==='/assessment-composite-attempts/parent?view=current-unit')return states[Math.min(position++,states.length-1)]
  if(path.endsWith('/start-assessment'))return {state:'STARTED',runtimeBindingKind:'COMPOSITE',runtimeBindingRef:'parent'}
  if(path.endsWith('/assessment-consent/accept')||path.includes('/submit'))return {completed:true}
  throw new Error('unexpected synthetic path '+path)
 })
 return api
}
async function open(){await screen.findByText(task.title);fireEvent.click(screen.getByRole('button',{name:'继续测评'}))}
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(yes=>{resolve=yes});return {promise,resolve}}

describe('Teacher participant host with synthetic runtime DTOs',()=>{
  it('returns an all-at-once whole unit to the existing stepped runner',async()=>{
    const current={...item('SCALE'),presentationMode:'ALL_AT_ONCE' as const}
    const whole={...state('SCALE'),executionMode:'WHOLE_LOCAL' as const,currentItem:current}
    render(<HuiteacherMyAssessmentTasks api={fixture([whole]) as EducationReportApi} actorKey="teacher"/>)
    await open()
    expect(await screen.findByText('共享单元：SCALE',{}, {timeout:5000})).toBeTruthy()
  })

 it('runs Cognitive, SJT, Scale and Form transports and completes only after a fresh parent COMPLETED',async()=>{
  const api=fixture([state('COGNITIVE'),state('SITUATIONAL'),state('SCALE'),state('FORM_SECTION'),state(null,'COMPLETED')]),onCompleted=vi.fn()
  render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher" onCompleted={onCompleted} renderFeedback={completion=><p>授权反馈入口：{completion.executionId}</p>}/>)
  await open();fireEvent.click(await screen.findByRole('button',{name:'进入认知子项'}))
  fireEvent.click(await screen.findByRole('button',{name:'认知提交已确认'}));await screen.findByText('共享单元：SITUATIONAL')
  expect(onCompleted).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'进入情境子项'}));fireEvent.click(await screen.findByRole('button',{name:'情境提交已确认'}))
  await screen.findByText('共享单元：SCALE');expect(onCompleted).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'提交量表子项'}));await screen.findByText('共享单元：FORM_SECTION')
  fireEvent.click(screen.getByRole('button',{name:'提交表单子项'}));await screen.findByText('本次测评已完成')
  expect(onCompleted).toHaveBeenCalledExactlyOnceWith({executionId:'execution',attemptId:'parent'})
  expect(screen.getByText('授权反馈入口：execution')).toBeTruthy()
  expect(api).toHaveBeenCalledWith('/assessment-composite-attempts/parent/items/scale/scale/submit?response=receipt','POST',{fixture:'scale'})
  expect(api).toHaveBeenCalledWith('/assessment-composite-attempts/parent/form-sections/section/submit','POST',{fixture:'form'})
  expect(api.mock.calls.every(call=>!call[0].includes('start-assessment'))).toBe(true)
 })
 it('does not treat a child completion hint or missing current item as parent completion',async()=>{
  const api=fixture([state(null),state(null)]),onCompleted=vi.fn()
  render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher" onCompleted={onCompleted}/>)
  await open();fireEvent.click(await screen.findByRole('button',{name:'子组件完成提示'}))
  await waitFor(()=>expect(api.mock.calls.filter(call=>call[0].includes('view=current-unit'))).toHaveLength(2))
  expect(onCompleted).not.toHaveBeenCalled();expect(screen.queryByText('本次测评已完成')).toBeNull()
 })
 it('preserves durable completion when list refresh fails and emits each completion once',async()=>{
  const underlying=fixture([state(null,'COMPLETED')]),onCompleted=vi.fn();let listReads=0
  const api=vi.fn(async(path:string,...rest:unknown[])=>{
   if(path==='/my-assessment-tasks'&&++listReads>1)throw new Error('合成列表刷新失败')
   return underlying(path,...rest)
  })
  render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher" onCompleted={onCompleted}/>)
  await open();await screen.findByText('本次测评已完成');await screen.findByText('合成列表刷新失败')
  expect(onCompleted).toHaveBeenCalledTimes(1)
  expect(screen.getByText('已完成')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'返回任务列表'}));fireEvent.click(screen.getByRole('button',{name:'查看完成状态'}))
  await screen.findByText('本次测评已完成');expect(onCompleted).toHaveBeenCalledTimes(1)
 })
 it('renders directly from inline currentUnit without a secondary GET current-unit request',async()=>{
  const api=vi.fn(async(path:string,_method='GET',payload?:unknown)=>{
   if(path.startsWith('/my-assessment-tasks'))return {list:[{...task,status:'ASSIGNED',runtimeBindingRef:null,consentRequired:false}],nextCursor:null}
   if(path.endsWith('/start-assessment')){
    expect(payload).toEqual({delivery:'inline'})
    return {state:'STARTED',runtimeBindingKind:'COMPOSITE',runtimeBindingRef:'parent',currentUnit:state('SCALE')}
   }
   throw new Error('unexpected secondary path '+path)
  })
  render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher"/>)
  fireEvent.click(await screen.findByRole('button',{name:'开始测评'}))
  fireEvent.click(screen.getByRole('button',{name:'开始或继续测评'}))
  await screen.findByText('共享单元：SCALE')
  expect(api.mock.calls.some(call=>String(call[0]).includes('view=current-unit'))).toBe(false)
 })
 it('still GETs current-unit when inline currentUnit is missing or does not match',async()=>{
  const api=vi.fn(async(path:string,_method='GET',payload?:unknown)=>{
   if(path.startsWith('/my-assessment-tasks'))return {list:[{...task,status:'ASSIGNED',runtimeBindingRef:null,consentRequired:false}],nextCursor:null}
   if(path.endsWith('/start-assessment')){
    expect(payload).toEqual({delivery:'inline'})
    return {state:'STARTED',runtimeBindingKind:'COMPOSITE',runtimeBindingRef:'parent',currentUnit:{...state('SCALE'),id:'other-parent'}}
   }
   if(path==='/assessment-composite-attempts/parent?view=current-unit')return state('COGNITIVE')
   throw new Error('unexpected synthetic path '+path)
  })
  render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher"/>)
  fireEvent.click(await screen.findByRole('button',{name:'开始测评'}))
  fireEvent.click(screen.getByRole('button',{name:'开始或继续测评'}))
  await screen.findByText('共享单元：COGNITIVE')
  expect(api).toHaveBeenCalledWith('/assessment-composite-attempts/parent?view=current-unit')
 })
 it('collects the actual assigned consent before first canonical START',async()=>{
  const api=fixture([state('COGNITIVE')],[{...task,status:'ASSIGNED',runtimeBindingRef:null,consentRequired:true,consentPurpose:'合成用途',consentVisibility:'仅授权范围'}])
  render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher"/>)
  await screen.findByText(task.title);fireEvent.click(screen.getByRole('button',{name:'开始测评'}))
  const launch=screen.getByRole('button',{name:'开始或继续测评'})
  expect(launch.hasAttribute('disabled')).toBe(true);expect(api.mock.calls.some(call=>call[0].includes('start-assessment'))).toBe(false)
  fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(launch);await screen.findByText('共享单元：COGNITIVE')
  expect(api.mock.calls.slice(1).map(call=>call[0])).toEqual([
   '/run-executions/execution/assessment-consent/accept','/run-executions/execution/start-assessment','/assessment-composite-attempts/parent?view=current-unit',
  ])
 })
 it.each([false,true])('retains a durable first START across exit without repeating consent (initial read fails: %s)',async(failFirstRead)=>{
  const underlying=fixture([state('SCALE')],[{...task,status:'ASSIGNED',runtimeBindingRef:null,consentRequired:true}])
  let reads=0
  const api=vi.fn(async(path:string,...rest:unknown[])=>{
   if(path.includes('view=current-unit')&&++reads===1&&failFirstRead)throw new Error('合成首次读取失败')
   return underlying(path,...rest)
  })
  render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher"/>)
  fireEvent.click(await screen.findByRole('button',{name:'开始测评'}))
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button',{name:'开始或继续测评'}))
  await screen.findByText(failFirstRead?'合成首次读取失败':'共享单元：SCALE')
  fireEvent.click(screen.getByRole('button',{name:'返回任务列表'}))
  fireEvent.click(screen.getByRole('button',{name:'继续测评'}))
  await screen.findByText('共享单元：SCALE')
  expect(reads).toBe(2)
  expect(api.mock.calls.filter(call=>call[0].endsWith('/assessment-consent/accept'))).toHaveLength(1)
  expect(api.mock.calls.filter(call=>call[0].endsWith('/start-assessment'))).toHaveLength(1)
  expect(api.mock.calls.filter(call=>call[0].startsWith('/my-assessment-tasks'))).toHaveLength(1)
  expect(screen.queryByRole('checkbox')).toBeNull()
 })
 it('rejects a late completed response after exit and after account replacement',async()=>{
  const pending=deferred<CompositeAttemptState>(),onCompleted=vi.fn()
  const api=vi.fn(async(path:string)=>path==='/my-assessment-tasks'?{list:[task],nextCursor:null}:pending.promise)
  const view=render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="first" onCompleted={onCompleted}/>)
  await open();fireEvent.click(await screen.findByRole('button',{name:'返回任务列表'}))
  view.rerender(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="second" onCompleted={onCompleted}/>)
  await act(async()=>pending.resolve(state(null,'COMPLETED')))
  expect(onCompleted).not.toHaveBeenCalled();expect(screen.queryByText('本次测评已完成')).toBeNull()
 })
 it('does not revive an old task on a new API identity',async()=>{
  const oldApi=fixture([state('COGNITIVE')]),newApi=vi.fn(async()=>({list:[],nextCursor:null}))
  const view=render(<HuiteacherMyAssessmentTasks api={oldApi as EducationReportApi} actorKey="teacher"/>)
  await open();await screen.findByText('共享单元：COGNITIVE')
  view.rerender(<HuiteacherMyAssessmentTasks api={newApi as EducationReportApi} actorKey="teacher"/>)
  expect(screen.queryByText('共享单元：COGNITIVE')).toBeNull()
  await screen.findByText('暂无分配给你的测评任务。')
 })
 it('keeps a recoverable error when child progress cannot be read; it never re-submits FINAL',async()=>{
  const underlying=fixture([state('COGNITIVE')]);let parentReads=0
  const api=vi.fn(async(path:string,...rest:unknown[])=>{
   if(path.includes('view=current-unit')&&++parentReads===2)throw new Error('合成进度读取失败')
   return underlying(path,...rest)
  })
  const onCompleted=vi.fn()
  render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher" onCompleted={onCompleted}/>)
  await open();fireEvent.click(await screen.findByRole('button',{name:'进入认知子项'}));fireEvent.click(await screen.findByRole('button',{name:'认知提交已确认'}))
  await screen.findByText('合成进度读取失败');expect(onCompleted).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'重新核对任务进度'}));await screen.findByText('共享单元：COGNITIVE')
  expect(api.mock.calls.some(call=>call[0].includes('/submit'))).toBe(false)
 })
 it('renders WHOLE_LOCAL fresh start-assessment from inline wholeDefinition without /whole or /whole/progress and advertises knownTemplateHash',async()=>{
  clearWholeQuestionnaireTemplateCacheForTest()
  const templateHash='a'.repeat(64)
  const slotSetHash='b'.repeat(64)
  const assigned:TeacherAssessmentTask={...task,status:'ASSIGNED',runtimeBindingRef:null,consentRequired:false}
  const wholeDef={
   attemptId:'parent',attemptEpoch:1,slotSetHash,contextSnapshotHash:null,templateHash,
   units:[{itemId:'unit-1',scaleAssessmentId:'scale-1',definitionHash:'d'.repeat(64),scale:{id:'s-1',name:'教师整卷量表',
    definition:{schemaVersion:2,respondentType:'participant_self_report',display:{randomizeItems:false},
     items:[{itemCode:'q1',content:'教师整卷第一题',type:'single',required:true,sortOrder:0,responseSetKey:'r',randomizeOptions:false,options:[{value:1,label:'同意'}]}]}}}],
  }
  const api=vi.fn(async(path:string)=>{
   if(path.startsWith('/my-assessment-tasks'))return {list:[assigned],nextCursor:null}
   if(path.includes('/start-assessment'))return {
    state:'STARTED',runtimeBindingKind:'COMPOSITE',runtimeBindingRef:'parent',replayed:false,freshlyCreated:true,
    currentUnit:{...state('SCALE'),attemptEpoch:1,contextSnapshotHash:null,executionMode:'WHOLE_LOCAL'},
    wholeDefinition:wholeDef,
   }
   throw new Error('unexpected GET after inline teacher whole START: '+path)
  })
  try{
   render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher"/>)
   fireEvent.click(await screen.findByRole('button',{name:'开始测评'}))
   fireEvent.click(screen.getByRole('button',{name:'开始或继续测评'}))
   expect(await screen.findByText('教师整卷第一题')).toBeInTheDocument()
   expect(api.mock.calls.map(c=>c[0])).toEqual(['/my-assessment-tasks','/run-executions/execution/start-assessment'])

   cleanup()
   render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher"/>)
   fireEvent.click(await screen.findByRole('button',{name:'开始测评'}))
   fireEvent.click(screen.getByRole('button',{name:'开始或继续测评'}))
   await screen.findByText('教师整卷第一题')
   expect(api.mock.calls[api.mock.calls.length - 1]?.[0]).toBe(`/run-executions/execution/start-assessment?knownTemplateHash=${templateHash}`)
  }finally{
   clearWholeQuestionnaireTemplateCacheForTest()
  }
 })
 it('marks a receipt-only WHOLE_LOCAL task completed immediately on submit and exit without reverting to in-progress',async()=>{
  clearWholeQuestionnaireTemplateCacheForTest()
  const templateHash='c'.repeat(64)
  const slotSetHash='d'.repeat(64)
  const assigned:TeacherAssessmentTask={...task,status:'ASSIGNED',runtimeBindingRef:null,consentRequired:false}
  const wholeDef={
   attemptId:'parent-ro',attemptEpoch:1,slotSetHash,contextSnapshotHash:null,templateHash,
   units:[{itemId:'unit-1',scaleAssessmentId:'scale-1',definitionHash:'e'.repeat(64),scale:{id:'s-1',name:'教师仅回执量表',
    definition:{schemaVersion:2,respondentType:'participant_self_report',display:{randomizeItems:false},
     items:[{itemCode:'q1',content:'教师仅回执题目一',type:'single',required:true,sortOrder:0,responseSetKey:'r',randomizeOptions:false,options:[{value:1,label:'同意'}]}]}}}],
  }
  let listReads=0
  const onCompleted=vi.fn()
  const api=vi.fn(async(path:string,method='GET',payload?:any)=>{
   if(path.startsWith('/my-assessment-tasks')){
    listReads++
    return {list:[listReads===1?assigned:{...assigned,status:'STARTED',runtimeBindingRef:'parent-ro'}],nextCursor:null}
   }
   if(path.includes('/start-assessment'))return {
    state:'STARTED',runtimeBindingKind:'COMPOSITE',runtimeBindingRef:'parent-ro',replayed:false,freshlyCreated:true,
    currentUnit:{...state('SCALE'),id:'parent-ro',attemptEpoch:1,contextSnapshotHash:null,executionMode:'WHOLE_LOCAL',receiptOnly:true},
    wholeDefinition:wholeDef,
   }
   if(path.endsWith('/whole/submit')&&method==='POST')return {
    status:'ACCEPTED',attemptId:'parent-ro',submissionId:payload.submissionId,payloadHash:'f'.repeat(64),
    acceptedAt:'2026-11-21T12:00:00.000Z',committedAt:'2026-11-21T12:00:00.000Z',replayed:false,receiptOnly:true,
   }
   throw new Error('unexpected request: '+method+' '+path)
  })
  try{
   render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher" onCompleted={onCompleted}/>)
   fireEvent.click(await screen.findByRole('button',{name:'开始测评'}))
   fireEvent.click(screen.getByRole('button',{name:'开始或继续测评'}))
   fireEvent.click(await screen.findByText('同意'))
   fireEvent.click(screen.getByRole('button',{name:'提交整份问卷'}))
   expect(await screen.findByText(/本次问卷仅提供交卷回执/)).toBeInTheDocument()
   fireEvent.click(screen.getByRole('button',{name:'返回'}))
   await waitFor(()=>expect(listReads).toBeGreaterThanOrEqual(2))
   expect(screen.getByText('已完成')).toBeInTheDocument()
   expect(screen.getByRole('button',{name:'查看完成状态'})).toBeInTheDocument()
   expect(onCompleted).not.toHaveBeenCalled()
  }finally{
   clearWholeQuestionnaireTemplateCacheForTest()
  }
 })
})


it('opens the Teacher self report from the exact completed Cognitive attempt', async () => {
 const reportPath='/assessment-composite-attempts/parent/v2/cognitive-ability/report'
 const original=fixture([{...state(null,'COMPLETED'),executionMode:'WHOLE_V2',items:[
  {id:'matrix-item',type:'COGNITIVE',position:0,label:'图形矩阵选择',completed:true,index:0},
 ]}])
 const api=vi.fn(async(path:string,...args:unknown[])=>path===reportPath?{
  schemaVersion:1,title:'本次认知任务表现',productId:'ENMR',referenceMode:'none',audience:'participant',
  complete:true,interpretation:'本次图形推理表现',tasks:[
    {taskId:'R01',label:'图形矩阵选择',state:'descriptive',numerator:3,denominator:12},
  ],
 }:original(path,...args))
 render(<HuiteacherMyAssessmentTasks api={api as EducationReportApi} actorKey="teacher"/>)
 await open()
 const trigger=await screen.findByRole('button',{name:'查看认知任务报告'})
 expect(api.mock.calls.some(([path])=>path===reportPath)).toBe(false)
 fireEvent.click(trigger)
 expect(await screen.findByText('3 / 12')).toBeVisible()
 expect(api).toHaveBeenCalledWith(reportPath)
})
