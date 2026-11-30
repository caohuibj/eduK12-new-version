import {ClipboardList,Compass,NotebookPen} from 'lucide-react'
import {SchoolTaskHelp as PracticeHelp} from '../school/SchoolTaskHelp'
import {TeacherAssessmentPage} from './TeacherAssessmentPage'
import { useCallback,useEffect,useRef,useState } from 'react'
import {HuiteacherFieldQuestionnaire,type FieldQuestionnaireTask,type FieldQuestionnaireProgress} from './HuiteacherFieldQuestionnaire'
type Api=<T>(path:string,method?:string,payload?:unknown)=>Promise<T>
type Invite={invitationId:string;organizationId:string;eventId:string;title:string;
  kind:string;role:'EXPERT'|'PEER';peerQuestionnaire?:boolean;expiresAt:string;status:'INVITED'|'ACCEPTED';eventStatus?:'DRAFT'|'OPEN'|'CLOSED'}
type Note={id:string;eventId:string;kind:'FACT'|'FORMAL_FEEDBACK'|'PRIVATE_REFLECTION';
  status:'DRAFT'|'SUBMITTED';revision:number;content:string;createdAt:string;submittedAt:string|null}
type Kind=Note['kind']
type FieldForm=FieldQuestionnaireTask
const labels:Record<Kind,string>={
  FACT:'事实观察依据',FORMAL_FEEDBACK:'正式专业反馈',PRIVATE_REFLECTION:'私人反思日志',
}
type Props={api:Api;actorKey?:string;onDraftStateChange?:(state:{dirty:boolean;writing:boolean})=>void}
export function HuiteacherFieldWorkspace(props:Props){
  const scope=useRef({api:props.api,actorKey:props.actorKey,epoch:0})
  if(scope.current.api!==props.api||scope.current.actorKey!==props.actorKey)scope.current={api:props.api,actorKey:props.actorKey,epoch:scope.current.epoch+1}
  return <FieldWorkspaceSession key={scope.current.epoch} {...props}/>
}
function FieldWorkspaceSession({api,onDraftStateChange}:Props){
  const [invitations,setInvitations]=useState<Invite[]>([])
  const [notes,setNotes]=useState<Note[]>([])
  const [text,setText]=useState<Record<string,string>>({})
  const [formState,setFormState]=useState<{api:Api;forms:Record<string,FieldForm|null>;errors:Record<string,string>}>({api,forms:{},errors:{}})
  const [loadedSource,setLoadedSource]=useState<{api:Api}|null>(null)
  const [canonical,setCanonical]=useState<Record<string,FieldQuestionnaireProgress>>({})
  const [newEvent,setNewEvent]=useState('')
  const [expertInviteCode,setExpertInviteCode]=useState('')
  const [kind,setKind]=useState<Kind>('FACT')
  const [opened,setOpened]=useState(false)
  const [activeNoteId,setActiveNoteId]=useState('')
  const [formReload,setFormReload]=useState(0)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const pending=useRef(false)
  const dirty=Object.entries(text).some(([key,value])=>key.startsWith('new:')?!!value.trim():notes.some(note=>note.id===key&&note.status==='DRAFT'&&value!==note.content))
    ||Object.values(canonical).some(value=>!!value.attemptId&&!value.completed)
  const writing=busy||Object.values(canonical).some(value=>value.writing)
  useEffect(()=>{onDraftStateChange?.({dirty,writing})},[dirty,writing,onDraftStateChange])
  useEffect(()=>()=>onDraftStateChange?.({dirty:false,writing:false}),[onDraftStateChange])
  useEffect(()=>{
    if(!dirty&&!writing)return
    const protect=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',protect)
    return()=>window.removeEventListener('beforeunload',protect)
  },[dirty,writing])
  const refresh=useCallback(async()=>{
    const [inv,note]=await Promise.all([
      api<{list:Invite[]}>('/my-field-invitations'),
      api<{list:Note[]}>('/my-field-notes'),
    ])
    setInvitations(inv.list);setNotes(note.list);setLoadedSource({api})
    setText(old=>{
      const merged={...old}
      for(const row of note.list)if(!(row.id in merged))merged[row.id]=row.content
      return merged
    })
  },[api])
  useEffect(()=>{
    let mounted=true
    void Promise.all([
      api<{list:Invite[]}>('/my-field-invitations'),
      api<{list:Note[]}>('/my-field-notes'),
    ]).then(([inv,note])=>{
      if(!mounted)return
      setInvitations(inv.list);setNotes(note.list);setLoadedSource({api})
      setText(Object.fromEntries(note.list.map(x=>[x.id,x.content])))
    }).catch(e=>{if(mounted)setNotice(e instanceof Error?e.message:'受邀观察记录读取失败')})
    return()=>{mounted=false}
  },[api])
  const currentNote=notes.find(note=>note.id===activeNoteId)
  const currentInvite=invitations.find(invite=>currentNote?invite.eventId===currentNote.eventId:invite.invitationId===newEvent)
  const currentKind=currentNote?.kind??kind
  const recordKey=currentNote?.id??('new:'+newEvent+':'+kind)
  const content=text[recordKey]??currentNote?.content??''
  const eventId=currentNote?.eventId??currentInvite?.eventId??''
  const fieldForms=formState.api===api?formState.forms:{}
  const bound=fieldForms[eventId]
  const progress=currentInvite?canonical[currentInvite.invitationId]:undefined
  const formError=formState.api===api?formState.errors[eventId]:undefined
  const formLoaded=Object.prototype.hasOwnProperty.call(fieldForms,eventId)
  const submittedFeedback=(event:string)=>notes.find(note=>note.eventId===event&&note.kind==='FORMAL_FEEDBACK'&&note.status==='SUBMITTED')
  const formal=currentKind==='FORMAL_FEEDBACK'
  const alreadySubmitted=formal&&!!submittedFeedback(eventId)
  const closed=currentInvite?.eventStatus==='CLOSED'
  const editable=currentNote?.status!=='SUBMITTED'&&currentInvite?.status==='ACCEPTED'&&currentInvite.eventStatus!=='DRAFT'&&!closed&&!alreadySubmitted
  const ready=editable&&(!formal||!!bound)
  // Read only the selected editable record's frozen event binding. Returning to
  // a previously visited activity reuses that definition and its local answers;
  // unrelated list refreshes must not replace a draft's definition underneath it.
  const formInvitation=opened&&formal&&currentNote?.status!=='SUBMITTED'
    &&currentInvite?.status==='ACCEPTED'&&!closed&&loadedSource?.api===api?currentInvite.invitationId:''
  useEffect(()=>{
    if(!formInvitation||formLoaded)return
    let current=true
    setFormState(old=>({api,forms:old.api===api?old.forms:{},errors:{
      ...(old.api===api?old.errors:{}),[eventId]:'',
    }}))
    void api<FieldForm|null>('/field-invitations/'+formInvitation+'/form')
      .then(form=>{
        if(current)setFormState(old=>({api,forms:{...(old.api===api?old.forms:{}),[eventId]:form},errors:old.api===api?old.errors:{}}))
      })
      .catch(error=>{
        if(current)setFormState(old=>({api,forms:old.api===api?old.forms:{},errors:{
          ...(old.api===api?old.errors:{}),[eventId]:error instanceof Error?error.message:'实践表单读取失败',
        }}))
      })
    // Back/another activity/API scope invalidates this reader, not the drafts.
    return()=>{current=false}
  },[api,eventId,formInvitation,formLoaded,formReload])
  const openActivity=(invite:Invite)=>{
    const existing=submittedFeedback(invite.eventId)??notes.find(note=>note.eventId===invite.eventId&&note.kind==='FORMAL_FEEDBACK'&&note.status==='DRAFT')
    if(invite.eventStatus==='DRAFT')return
    if(invite.eventStatus==='CLOSED'&&!submittedFeedback(invite.eventId)){setNotice('活动已关闭，仅可查看既有正式记录；当前记录列表未读取到原稿，请重新加载后核对。');return}
    const notesOnly=invite.role==='PEER'&&!invite.peerQuestionnaire
    const selected=invite.eventStatus==='CLOSED'?submittedFeedback(invite.eventId):notesOnly?notes.find(note=>note.eventId===invite.eventId&&note.kind==='FACT'&&note.status==='DRAFT'):existing
    setNewEvent(invite.invitationId);setKind(notesOnly?'FACT':'FORMAL_FEEDBACK');setActiveNoteId(selected?.id??'');setOpened(true);setNotice('')
  }
  const openNote=(note:Note)=>{setActiveNoteId(note.id);setOpened(true);setNotice('')}
  const action=(fn:()=>Promise<void>)=>{
    if(pending.current)return
    pending.current=true;setBusy(true);setNotice('')
    void fn().catch(e=>setNotice(e instanceof Error?e.message:'现场观察操作失败'))
      .finally(()=>{pending.current=false;setBusy(false)})
  }
  const joinExpert=()=>action(async()=>{
    await api('/education/join-expert','POST',{inviteCode:expertInviteCode.trim()})
    setExpertInviteCode('');await refresh()
    setNotice('已使用当前统一教育账号领取外部专家活动授权；未增加学校成员或心理业务权限。')
  })
  const accept=(inv:Invite)=>action(async()=>{
    if(inv.role==='EXPERT'&&!window.confirm(inv.eventStatus==='CLOSED'?'接受本次协商确认续期授权？活动已关闭，接受后仅可查看既有正式记录并参与协商确认，不会重新开放观察或修改原稿。':'接受本次专家观察邀请？请确认观察目标和任务范围。正式提交的问卷证据与专业意见供获权管理员经 MFA 和审计读取；私人反思仍仅本人可见，被评教师仅能读取另行释放的正式意见。'))return
    await api('/field-invitations/'+inv.invitationId+'/accept','POST',{})
    await refresh()
    setNotice(inv.eventStatus==='CLOSED'?'已接受协商确认续期授权。活动已关闭，仅可查看既有记录并参与协商确认。':'已领取本次任务。只能在活动开放期间保存观察记录。')
  })
  const create=()=>action(async()=>{
    const inv=invitations.find(x=>x.invitationId===newEvent)
    if(!inv||inv.status!=='ACCEPTED'||inv.eventStatus==='DRAFT'||inv.eventStatus==='CLOSED'||!content.trim())
      throw new Error('请选择已领取的实践活动，并填写专业意见或记录内容')
    if(kind==='FORMAL_FEEDBACK'&&submittedFeedback(inv.eventId))throw new Error('本活动的正式反馈已提交，不能再次填写或提交。')
    if(kind==='FORMAL_FEEDBACK'&&!fieldForms[inv.eventId])throw new Error('本活动尚无可填写的预制表单，请联系组织者配置。')
    const created=await api<Pick<Note,'id'>>('/organizations/'+inv.organizationId+'/evaluation-events/'+inv.eventId+
      '/field-notes','POST',{kind,content:content.trim()})
    setText(old=>{const next={...old,[created.id]:content.trim()};delete next[recordKey];return next})
    await refresh();setActiveNoteId(created.id)
    setNotice(kind==='PRIVATE_REFLECTION'?
      '私人反思草稿已加密保存，仅你本人可以读取。':
      '专业意见草稿已加密保存；请完成固定问卷后正式提交意见。')
  })
  const save=(note:Note)=>action(async()=>{
    const current=text[note.id]??note.content
    if(!current.trim())throw new Error('记录内容不能为空')
    await api('/field-notes/'+note.id,'PUT',{
      expectedRevision:note.revision,content:current.trim(),
    })
    setText(old=>({...old,[note.id]:current.trim()}))
    await refresh();setNotice('意见正文已加密保存。固定问卷沿原作答进度保存与恢复。')
  })
  const submit=(note:Note)=>action(async()=>{
    if(note.kind==='FORMAL_FEEDBACK'&&submittedFeedback(note.eventId))throw new Error('本活动的正式反馈已提交，不能再次提交。')
    if(!window.confirm(note.kind==='PRIVATE_REFLECTION'
      ?'确认归档此私人反思吗？归档后不可修改，仍仅你本人可见。'
      :'确认将本记录作为正式观察材料提交吗？提交后不可修改。'))return
    if((text[note.id]??note.content)!==note.content)
      throw new Error('请先保存当前修改，再正式提交。')
    const bound=fieldForms[note.eventId]
    if(note.kind==='FORMAL_FEEDBACK'&&!bound)throw new Error('本活动尚无可填写的预制表单，请联系组织者配置。')
    const input:Record<string,unknown>={expectedRevision:note.revision}
    if(note.kind==='FORMAL_FEEDBACK'&&bound){
      if(!progress?.completed||!progress.attemptId)throw Error('请先完成本次邀请的固定观察问卷')
      input.assessmentAttemptId=progress.attemptId
    }
    await api('/field-notes/'+note.id+'/submit','POST',input)
    await refresh();setNotice(note.kind==='PRIVATE_REFLECTION'?
      '私人反思已归档，未向学校披露。':'正式观察记录已提交，原稿将保持不可改写。')
  })
  const active=invitations.filter(i=>i.status==='ACCEPTED'&&i.eventStatus!=='DRAFT'&&i.eventStatus!=='CLOSED')
  const canonicalReady=!formal||!!progress?.completed
  return <section className="ht-panel ht-practice-workbench" aria-label="我的专业实践">
    <header className="ht-section-heading"><h2>我的专业实践</h2><PracticeHelp label="专业实践与记录说明" buttonText=""><p>从受邀活动进入，填写组织者配置的实践表单。私人反思仅本人可见，与提交给学校的专业意见分别保存。</p></PracticeHelp></header>
    <p className="ht-muted">参与受邀活动，留下观察与专业反馈。</p>
    {notice&&!opened&&<p className="ht-notice" role="status">{notice}</p>}
    <h3 className="ht-practice-section-title">实践活动</h3>
    {!invitations.length?<p className="ht-empty">尚未收到实践活动邀请。</p>:<div className="ht-event-list">{invitations.map(inv=><article key={inv.invitationId} className="ht-event ht-practice-card">
      <span className="ht-practice-card-icon" aria-hidden="true"><Compass size={20}/></span>
      <div className="ht-practice-card-copy"><h4>{inv.title}</h4><div className="ht-practice-card-meta"><span>{inv.role==='EXPERT'?'外部专家':'同行观察者'}</span><span className="ht-tag">{inv.status==='INVITED'?(inv.eventStatus==='CLOSED'?'待接受续期':'待接受'):submittedFeedback(inv.eventId)?'已提交':'已领取'}</span><span>{inv.eventStatus==='CLOSED'?'活动已关闭':inv.eventStatus==='DRAFT'?'活动尚未开放':'活动已开放'}</span><span>到期：{new Date(inv.expiresAt).toLocaleString('zh-CN')}</span></div></div>
      {inv.eventStatus==='CLOSED'&&<p className="ht-muted">本次仅续期协商确认授权；接受后可查看既有正式记录并参与协商，不能新建或修改观察内容。</p>}
      {inv.status==='INVITED'?<button disabled={busy} onClick={()=>accept(inv)}>接受本次邀请</button>:submittedFeedback(inv.eventId)||inv.eventStatus==='CLOSED'?<button disabled={busy||inv.eventStatus==='CLOSED'&&!submittedFeedback(inv.eventId)} onClick={()=>openActivity(inv)}>查看已提交记录</button>:<button disabled={busy||inv.eventStatus==='DRAFT'} onClick={()=>openActivity(inv)}>{inv.eventStatus==='DRAFT'?'等待活动开放':inv.role==='PEER'?(inv.peerQuestionnaire?'填写同行评教问卷':'填写同行观察记录'):'填写实践表单'}</button>}
    </article>)}</div>}
    <p className="ht-muted">学校为本次活动配置同行评教问卷后，受邀的本校教师可填写问卷并提交反馈。</p>
    <h3 className="ht-practice-section-title">我的记录</h3>
    {!notes.length?<p className="ht-empty">尚未创建实践记录。</p>:<div className="ht-event-list">{notes.map(note=><article key={note.id} className="ht-event ht-practice-card">
      <span className="ht-practice-card-icon" aria-hidden="true">{note.kind==='PRIVATE_REFLECTION'?<NotebookPen size={20}/>:<ClipboardList size={20}/>}</span>
      <div className="ht-practice-card-copy"><h4>{invitations.find(inv=>inv.eventId===note.eventId)?.title??labels[note.kind]}</h4><div className="ht-practice-card-meta"><span>{labels[note.kind]}</span><span className="ht-tag">{note.status==='SUBMITTED'?'已提交':'草稿'}</span></div>
      <p className="ht-muted">{note.kind==='PRIVATE_REFLECTION'?'仅本人可见':note.status==='SUBMITTED'?'已提交的原稿不可改写':'尚未正式提交给学校'}</p></div>
      <button disabled={busy} onClick={()=>openNote(note)}>{note.status==='SUBMITTED'||invitations.some(inv=>inv.eventId===note.eventId&&inv.eventStatus==='CLOSED')?'查看记录':'继续填写'}</button>
    </article>)}</div>}
    {active.length>0&&<details className="ht-practice-disclosure"><summary>新建辅助记录或私人反思</summary>
      <div className="ht-inline"><label className="ht-field"><span>本次活动</span><select value={newEvent} onChange={e=>setNewEvent(e.target.value)}>
        <option value="">请选择已领取的实践活动</option>{active.map(inv=><option key={inv.invitationId} value={inv.invitationId}>{inv.title}</option>)}
      </select></label><label className="ht-field"><span>记录类型</span><select value={kind==='FORMAL_FEEDBACK'?'FACT':kind} onChange={e=>setKind(e.target.value as Kind)}>
        <option value="FACT">事实观察依据</option><option value="PRIVATE_REFLECTION">私人反思日志</option>
      </select></label></div>
      <button disabled={busy||!newEvent} onClick={()=>{if(kind==='FORMAL_FEEDBACK')setKind('FACT');setActiveNoteId('');setOpened(true);setNotice('')}}>打开辅助记录页面</button>
    </details>}
    <details className="ht-practice-disclosure"><summary>使用活动邀请码</summary>
      <div className="ht-inline"><label className="ht-field"><span>外部专家活动邀请码（已有教育账号）</span>
        <input value={expertInviteCode} maxLength={60} onChange={e=>setExpertInviteCode(e.target.value)} placeholder="受控邀请码，勿公开分享" autoComplete="off"/>
      </label><button disabled={busy||!/^[A-Za-z0-9_-]{43}$/.test(expertInviteCode.trim())} onClick={joinExpert}>使用当前账号领取专家任务</button></div>
    </details>
    {opened&&<TeacherAssessmentPage kind="practice" scope="ht-professional-practice" title={currentInvite?.title??labels[currentKind]} busy={writing} onBack={()=>setOpened(false)}>
      <div className="ht-practice-page">
        {notice&&<p className="ht-notice" role="status">{notice}</p>}
        {currentNote?.status==='SUBMITTED'||closed?<>
          <p className="ht-tag">{labels[currentKind]} · {currentNote?.status==='SUBMITTED'?'已提交':'活动已关闭 · 只读'}</p>
          <p className="ht-muted">{closed?'活动已关闭；续期授权仅用于查看既有记录和参与协商确认，不能新建或修改观察内容。':currentKind==='PRIVATE_REFLECTION'?'私人反思仅本人可见，未向学校披露。':'原稿已冻结。本页展示获准读取的专业意见正文。'}</p>
          <p className="ht-field-content">{currentNote?.content}</p>
        </>:<>
          {!editable&&<p role="alert" className="ht-notice">{alreadySubmitted?'本活动的正式反馈已提交，不能再次填写或提交。请返回查看已提交记录。':'当前活动授权不可用，不能保存或提交新内容。'}</p>}
          {formal&&<section className="ht-task ht-practice-form ht-form-surface" aria-label="活动预制表单">
            {!currentInvite?<p className="ht-empty">无法读取此活动的预制表单，请联系组织者核实活动授权。</p>:formError?<div role="alert" className="ht-notice"><p>实践表单暂时无法读取：{formError}</p><button disabled={busy} onClick={()=>setFormReload(value=>value+1)}>重试实践表单</button></div>:!formLoaded?<p role="status">正在读取本活动的预制表单…</p>:!bound?<p className="ht-empty">本活动尚未配置预制表单，请联系组织者绑定已发布的实践表单。</p>:<>
              <HuiteacherFieldQuestionnaire key={currentInvite.invitationId+':'+bound.assessmentRef.origin.versionId} api={api} invitationId={currentInvite.invitationId} task={{...bound,attemptId:progress?.attemptId??bound.attemptId}}
                onProgress={value=>setCanonical(old=>({...old,[currentInvite.invitationId]:value}))} onExit={()=>setOpened(false)}/>
            </>}
          </section>}
          {(!formal||bound)&&<>
            <label className="ht-field"><span>{formal?'专业意见与补充说明（必填）':labels[currentKind]}</span><textarea aria-label={formal?'专业意见与补充说明':'记录正文'} disabled={busy||!editable} maxLength={12000} rows={4} value={content} onChange={e=>setText(old=>({...old,[recordKey]:e.target.value}))}/></label>
            <p className="ht-muted">{formal?'专业意见草稿与固定问卷独立保存。问卷按原进度提交、恢复；正式提交意见时将关联同一次问卷的完成证据。':currentKind==='PRIVATE_REFLECTION'?'私人反思加密保存，仅本人可见；归档后不可修改。':'事实观察依据单独保存，不替代活动的正式实践问卷。'}</p>
            <div className="ht-inline"><button disabled={busy||!ready||!content.trim()} onClick={()=>currentNote?save(currentNote):create()}>{formal?'保存专业意见草稿':'保存加密草稿'}</button>
              <button disabled={writing||!ready||!currentNote||!canonicalReady||content!==currentNote.content} onClick={()=>currentNote&&submit(currentNote)}>{currentKind==='PRIVATE_REFLECTION'?'归档私人反思':'正式提交'}</button>
            </div>
            {!currentNote&&<p className="ht-muted">请先保存正文草稿，再确认正式提交。</p>}
          </>}
        </>}
      </div>
    </TeacherAssessmentPage>}
  </section>
}
