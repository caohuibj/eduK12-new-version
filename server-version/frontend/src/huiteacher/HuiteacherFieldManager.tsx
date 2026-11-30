import { useRef,useState } from 'react'
import { HuiteacherConsensusManager } from './HuiteacherConsensus'
import {EducationPrivateVersionChooser,type PrivateVersionChoice} from '../components/education-tools/EducationPrivateVersionChooser'
import {compositionAdministrationForEntry} from '../components/education-tools/educationCompositionAdministration'
type Api=<T>(path:string,method?:string,payload?:unknown)=>Promise<T>
type Role='EXPERT'|'PEER'
type Grant={id:string;observerUserId:string;role:Role;status:'INVITED'|'ACCEPTED'|'REVOKED';
  revision:number;expiresAt:string;acceptedAt:string|null;loginName?:string}
type FormalNote={id:string;eventId:string;kind:'FACT'|'FORMAL_FEEDBACK';
  status:'SUBMITTED';submittedAt:string;content:string}
type Binding={title:string;assessmentRef:{observerRole?:'PEER';origin:{versionId:string;contentHash:string;targetKind:string}}}
type Evidence={attemptId:string;attemptEpoch:number;finalHash:string;units:Array<
 {kind:'FORM';unitId:string;items:Array<{prompt:string;state:string;value:unknown;displayValue?:string;rowStates?:unknown;otherText?:unknown}>}|
 {kind:'SCALE';unitId:string;state:'WITHHELD'|'DESCRIPTIVE';metrics:Array<{key:string;label:string;value:number|null}>}>}
type Props={
  organizationId:string;eventId:string;eventStatus:string;api:Api
}
export function HuiteacherFieldManager(props:Props){
  const scope=useRef({api:props.api,organizationId:props.organizationId,eventId:props.eventId,epoch:0})
  if(scope.current.api!==props.api||scope.current.organizationId!==props.organizationId||scope.current.eventId!==props.eventId)
    scope.current={api:props.api,organizationId:props.organizationId,eventId:props.eventId,epoch:scope.current.epoch+1}
  return <FieldManagerSession key={scope.current.epoch} {...props}/>
}
function FieldManagerSession({organizationId,eventId,eventStatus,api}:Props){
  const base='/organizations/'+organizationId+'/evaluation-events/'+eventId
  const [observerId,setObserverId]=useState('')
  const [observerQuery,setObserverQuery]=useState('')
  const [observers,setObservers]=useState<Array<{userId:string;loginName:string;role:string}>>([])
  const loadObservers=()=>run(async()=>{
    const result=await api<{list:Array<{userId:string;loginName:string;role:string}>;truncated:boolean}>('/organizations/'+organizationId+'/members?q='+encodeURIComponent(observerQuery.trim()))
    setObservers(result.list.filter(row=>['ADMIN','TEACHER'].includes(row.role)));setObserverId('')
    setNotice(result.truncated?'匹配账号较多，请输入更完整的登录名后重新查询。':'已读取本校当前成员，请核对登录名并选择受邀者。')
  })
  const [expertInviteCode,setExpertInviteCode]=useState('')
  const [role,setRole]=useState<Role>('EXPERT')
  const [expiresAt,setExpiresAt]=useState('')
  const [choice,setChoice]=useState<PrivateVersionChoice|null>(null)
  const [boundForm,setBoundForm]=useState<Binding|null>(null)
  const [bindingLoaded,setBindingLoaded]=useState(false)
  const [grants,setGrants]=useState<Grant[]>([])
  const [formal,setFormal]=useState<FormalNote[]>([])
  const [evidence,setEvidence]=useState<Record<string,Evidence>>({})
  const [showGrants,setShowGrants]=useState(false)
  const [showFormal,setShowFormal]=useState(false)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const run=(job:()=>Promise<void>)=>{
    setBusy(true);setNotice('')
    void job().catch(e=>setNotice(e instanceof Error?e.message:'活动协作操作失败'))
      .finally(()=>setBusy(false))
  }
  const loadFormBinding=()=>run(async()=>{
    const binding=await api<Binding|null>(base+'/field-form')
    setBoundForm(binding);setBindingLoaded(true)
  })
  const bindForm=()=>run(async()=>{
    const administration=compositionAdministrationForEntry(choice?.administration,'TEACHER')
    if(eventStatus!=='DRAFT'||!choice||administration?.responseMode!=='EXPERT_REPORT')throw Error('请选择明确声明专家观察及目标类型的固定普通问卷')
    const binding=await api<Binding>(base+'/field-form','POST',{
      privateComposition:{versionId:choice.id,contentHash:choice.contentHash},
    })
    setBoundForm(binding)
    setNotice('已固定本次现场观察问卷。提交正式反馈时，系统将关联该问卷的完成记录。')
  })
  const readGrants=async()=>{
    const result=await api<{list:Grant[]}>(base+'/observer-grants')
    setGrants(result.list);setShowGrants(true)
  }
  const observerChoices=[...new Map([...observers,...grants.filter(row=>row.status!=='REVOKED').map(row=>({userId:row.observerUserId,loginName:row.loginName??'已邀请账号',role:'TEACHER'}))].map(row=>[row.userId,row])).values()]
  const invite=()=>run(async()=>{
    if(!observerChoices.some(row=>row.userId===observerId))throw new Error('请先查询并选择已核对的本校账号')
    const timestamp=new Date(expiresAt)
    if(!expiresAt||Number.isNaN(timestamp.getTime()))
      throw new Error('请先设置明确的邀请到期时间')
    await api(base+'/observer-grants','POST',{
      observerUserId:observerId.trim(),role,expiresAt:timestamp.toISOString(),
    })
    setObserverId('');await readGrants()
    setNotice('观察者已收到限定活动的邀请。不授予任何心理健康或全校报告权限。')
  })
  const inviteNewExpert=()=>run(async()=>{
    if(!['DRAFT','OPEN'].includes(eventStatus))
      throw Error('已结束活动不接受新的专家注册')
    const token=await api<{inviteCode:string}>(
      base+'/expert-registration-invites','POST',{})
    setExpertInviteCode(token.inviteCode)
    setNotice('受限专家邀请码已生成。只通过可信渠道交付；邀请码不赋予学校或心理健康管理权限。')
  })
  const revoke=(grant:Grant)=>run(async()=>{
    if(!window.confirm('确认撤销该观察者在本次活动中的参与资格？'))return
    await api(base+'/observer-grants/'+grant.observerUserId+'/revoke','POST',{})
    await readGrants();setNotice('活动参与资格已撤销，不删除历史正式记录。')
  })
  const readFormal=()=>run(async()=>{
    const result=await api<{list:FormalNote[]}>(base+'/formal-notes')
    setFormal(result.list);setShowFormal(true)
  })
  const readFieldEvidence=(note:FormalNote)=>run(async()=>{
    if(note.kind!=='FORMAL_FEEDBACK')return
    const source=await api<Evidence>(
      base+'/field-notes/'+note.id+'/form-evidence')
    setEvidence(prev=>({...prev,[note.id]:source}))
    setNotice('已核验正式反馈关联的固定问卷证据。此次读取受 MFA 和审计保护。')
  })
  return <section className="ht-field-manager" aria-label="受控现场观察管理">
    <h4>现场观察 · 专家／同行授权</h4>
    <p className="ht-muted">仅适用于这一次活动。邀请、撤销及查看正式反馈需要近期 Teacher MFA；私人反思永不在此显示。</p>
    {notice&&<p role="status" className="ht-notice">{notice}</p>}
    <div className="ht-admin">
      <h5>现场观察问卷 · 专家评教与同行互评</h5>
      <button disabled={busy} type="button" onClick={loadFormBinding}>
        查看本次固定问卷绑定
      </button>
      {boundForm?<p className="ht-tag">已绑定：{boundForm.title}（{boundForm.assessmentRef.observerRole==='PEER'?'本校同行填写':'受邀专家填写'}）</p>
        :bindingLoaded&&eventStatus==='DRAFT'?<>
          <EducationPrivateVersionChooser api={api} organizationId={organizationId} kind="COMPOSITION" disabled={busy} selectLabel="选作现场观察问卷" onSelect={value=>{
            const administration=compositionAdministrationForEntry(value.administration,'TEACHER')
            if(administration?.responseMode!=='EXPERT_REPORT'){setNotice('该固定版本没有专家观察声明，请在普通问卷编制页选择现场观察并固定新版本。');return}
            setChoice(value);setNotice('')
          }}/>
          {choice&&<p>{choice.title} · 修订 {choice.sourceRevision} · {choice.contentHash.slice(0,12)}…</p>}
          <button disabled={busy||!choice} type="button" onClick={bindForm}>固定本活动的观察问卷</button>
          <p className="ht-muted">同行互评活动请选择仅包含同行评教表单的固定问卷，并邀请本校教师担任同行观察者。专家评教活动请使用专家适用的固定版本。</p>
        </>:bindingLoaded?<p className="ht-muted">本活动尚未配置现场观察问卷，请联系组织者。</p>:null}
    </div>
    {['DRAFT','OPEN'].includes(eventStatus)&&<div className="ht-inline">
      <button type="button" onClick={inviteNewExpert} disabled={busy}>
        生成外部专家活动邀请码
      </button>
      {expertInviteCode&&<p className="ht-secret">
        一次性专家邀请码（请安全交付）：<code className="ht-wrap">{expertInviteCode}</code>
      </p>}
    </div>}
    {['DRAFT','OPEN','CLOSED'].includes(eventStatus)&&<div className="ht-inline">
      <label className="ht-field"><span>检索本校观察者账号</span><input maxLength={100} value={observerQuery} onChange={e=>setObserverQuery(e.target.value)} placeholder="输入教育账号登录名"/></label>
      <button type="button" disabled={busy} onClick={loadObservers}>查询本校可邀请账号</button>
      <label className="ht-field"><span>受邀观察者账号</span><select value={observerId} onChange={e=>setObserverId(e.target.value)}><option value="">请选择已核对的账号</option>{observerChoices.map(row=><option key={row.userId} value={row.userId}>{row.loginName}</option>)}</select></label>
      <label className="ht-field"><span>本次角色</span>
        <select value={role} onChange={e=>setRole(e.target.value as Role)}>
          <option value="EXPERT">外部专家</option><option value="PEER">同行观察者</option>
        </select></label>
      <label className="ht-field"><span>授权到期</span>
        <input type="datetime-local" value={expiresAt} onChange={e=>setExpiresAt(e.target.value)}/></label>
      <button type="button" disabled={busy||!observerId||!expiresAt} onClick={invite}>
        {eventStatus==='CLOSED'?'续期协商确认授权':'发送任务邀请'}
      </button>
      {eventStatus==='CLOSED'&&<p className="ht-muted">
        活动已关闭，仅允许延长既有专家的共识确认资格；不可新建现场观察或修改已提交的原稿。
      </p>}
    </div>}
    <p className="ht-muted">外部专家无须提供内部账号编号：已有教育账号可在“专业实践 → 使用活动邀请码”领取；没有账号可使用该码注册外部专家。</p>
    <div className="ht-inline">
      {['DRAFT','OPEN','CLOSED'].includes(eventStatus)&&
        <button type="button" disabled={busy} onClick={()=>run(readGrants)}>查看／管理邀请名单</button>}
      <button type="button" disabled={busy} onClick={readFormal}>查看已提交的正式观察反馈</button>
    </div>
    {showGrants&&<div className="ht-event-list">{grants.length?grants.map(grant=>
      <article className="ht-event" key={grant.id}>
        <p>账号：{grant.loginName??'已邀请账号'} · {grant.role==='EXPERT'?'专家':'同行'}
          · {{INVITED:'待接受',ACCEPTED:'已领取',REVOKED:'已撤销'}[grant.status]} · 到期 {new Date(grant.expiresAt).toLocaleString()}</p>
        {grant.status!=='REVOKED'&&
          <button type="button" disabled={busy} onClick={()=>revoke(grant)}>撤销本次授权</button>}
      </article>):<p>本次活动没有观察者邀请。</p>}</div>}
    {showFormal&&<div className="ht-event-list">{formal.length?formal.map(note=>
      <article key={note.id} className="ht-event">
        <strong>{note.kind==='FACT'?'事实观察记录':'正式专业反馈'}</strong>
        <span className="ht-tag">已提交 · {new Date(note.submittedAt).toLocaleString()}</span>
        <p className="ht-field-content">{note.content}</p>
        {note.kind==='FORMAL_FEEDBACK'&&<button type="button" disabled={busy}
          onClick={()=>readFieldEvidence(note)}>按授权核验结构化观察证据</button>}
        {evidence[note.id]&&<div className="ht-field-evidence">
          <strong>已提交的固定问卷证据</strong>
          {evidence[note.id].units.map(unit=><section key={unit.unitId}>{unit.kind==='FORM'?<><h5>表单观察记录（不计分）</h5><dl>{unit.items.map((item,index)=><div key={index}><dt>{item.prompt}</dt><dd>{item.displayValue??(item.state==='ANSWERED'?'已作答':item.state==='REFUSED'?'已明确拒答':item.state==='NOT_SHOWN'?'未显示':'未作答')}<details><summary>原始记录详情</summary><pre>{JSON.stringify({state:item.state,value:item.value,rowStates:item.rowStates,otherText:item.otherText},null,2)}</pre></details></dd></div>)}</dl></>:<><h5>量表描述结果</h5>{unit.state==='WITHHELD'?<p>此量表的固定报告设置未授权在正式证据中展示结果。</p>:<dl>{unit.metrics.map(metric=><div key={metric.key}><dt>{metric.label}</dt><dd>{metric.value===null?'无法计算':metric.value}</dd></div>)}</dl>}</>}</section>)}
        </div>}
      </article>):<p>尚无正式提交的观察反馈。私人反思不进入学校反馈。</p>}</div>}
    {eventStatus==='CLOSED'&&<HuiteacherConsensusManager
      organizationId={organizationId} eventId={eventId} api={api}/>}
  </section>
}
