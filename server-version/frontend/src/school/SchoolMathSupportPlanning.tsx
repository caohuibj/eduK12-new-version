import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SchoolApi } from './SchoolRecovery'
import { SchoolMathSupportImplementation } from './SchoolMathSupportImplementation'

type Band = 'K' | 'P1' | 'P2' | 'P3' | 'J' | 'H'
type Option = { id: string; label: string }
type Room = Option & { band: Band | null }
type Exposure = { toolId: string; key: string; label: string }
type Profile = {
  band: Band; form: 'A' | 'B'; protocolKey: string; exposure: Exposure[]; defaultToolIds: string[]
  optionalTools: Array<{ id: string; kind: string; label: string }>
  explicitAlternatives: Array<{ when: string; materialBand: Band; with: string[] }>
}
type ClassSettings = {
  band: Band | null; canConfirmBand: boolean; supportedBands: Band[]; students: Option[]; teachers: Option[]
  periods: Array<Option & { startsOn: string; endsOn: string }>; policies: Array<Option & { retentionDays: number }>; profiles: Profile[]
}
type Episode = {
  id: string; actualBand: Band; band?: Band; form: 'A' | 'B'; revision: number; status: string; snapshotHash: string | null
  responsibleActorId?: string; previousCandidateId?: string
}
type StudentSettings = { guardians: Option[]; episodes: Episode[] }
type SavedSelection = {
  ageMonths?: number; accommodations: { neutralReadAloud: boolean; inputMode: 'SELF' | 'POINT_AND_RECORDER'; administrationTimeZone?: string }
  materialBandOverride?: Band; overrideReason?: string; knowledgeStates: Record<string, Knowledge>
  optionalStudentTools: string[]; skipUnavailableSources?: string[]; reuseSourceChoices: Record<string, string>; fullOriginal: boolean
  includeParentSituations: boolean; includeTeacherSituations: boolean
}
type Frozen = {
  id: string; revision: number; snapshotHash: string; coverageIncomplete: boolean
  roleSlots: Record<string, Array<{ id: string; state: string; materialBand: Band; label?: string; slotKey?: string; skippable?: boolean; reason?: string }>>
  configuration?: SavedSelection
  sourceChoices?: Record<string, Array<{ sourceKey: string; title: string }>>
}
type Knowledge = 'TAUGHT' | 'NOT_TAUGHT' | 'UNSURE'

const bands: Record<Band, string> = { K: '学前', P1: '小学一至二年级', P2: '小学三至四年级', P3: '小学五至六年级', J: '初中', H: '高中' }
const statuses: Record<string, string> = { DRAFT: '待分配', ASSIGNED: '已分配', IN_PROGRESS: '施测中', REPORT_READY: '首报可查看',
  FOLLOW_UP: '回看中', CLOSED: '已结束', CANCELLED: '已取消' }
const roles: Record<string, string> = { STUDENT: '学生', PARENT: '家长', TEACHER_CLASS: '教师班级自评', TEACHER_OBSERVER: '教师个案观察' }
const intakeDate = () => new Intl.DateTimeFormat('sv', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const path = '/math-support'
const episodePath = (id: string) => path + '/episodes/' + encodeURIComponent(id)
const checkbox = (values: string[], item: string) => values.includes(item) ? values.filter(value => value !== item) : [...values, item]

function OptionList({ items }: { items: Option[] }) {
  return <><option value="">请选择</option>{items.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</>
}

export function SchoolMathSupportPlanning({ api, schoolId, actorId }: { api: SchoolApi; schoolId: string; actorId: string }) {
  const [rooms, setRooms] = useState<Room[]>()
  const [classId, setClassId] = useState('')
  const [settings, setSettings] = useState<ClassSettings>()
  const [studentId, setStudentId] = useState('')
  const [student, setStudent] = useState<StudentSettings>()
  const [draft, setDraft] = useState<Episode>()
  const [viewId, setViewId] = useState<string>()
  const [frozen, setFrozen] = useState<Frozen>()
  const [actualBand, setActualBand] = useState<Band>('K')
  const [responsible, setResponsible] = useState('')
  const [period, setPeriod] = useState('')
  const [policy, setPolicy] = useState('')
  const [purpose, setPurpose] = useState('COMPREHENSIVE')
  const [prior, setPrior] = useState('')
  const [practice, setPractice] = useState(false)
  const [monthAge, setMonthAge] = useState('')
  const [readAloud, setReadAloud] = useState(false)
  const [recorded, setRecorded] = useState(false)
  const [administrationTimeZone, setAdministrationTimeZone] = useState('')
  const [alternative, setAlternative] = useState(false)
  const [materialBand, setMaterialBand] = useState<Band | ''>('')
  const [overrideReason, setOverrideReason] = useState('')
  const [knowledge, setKnowledge] = useState<Record<string, Knowledge>>({})
  const [optional, setOptional] = useState<string[]>([])
  const [skipSources, setSkipSources] = useState<string[]>([])
  const [sourceDirty, setSourceDirty] = useState(false)
  const [sourceChoice, setSourceChoice] = useState<Record<string, string>>({})
  const [guardianIds, setGuardianIds] = useState<string[]>([])
  const [observer, setObserver] = useState('')
  const [classTeacher, setClassTeacher] = useState('')
  const [parentSituations, setParentSituations] = useState(false)
  const [teacherSituations, setTeacherSituations] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const keys = useRef(new Map<string, string>())
  const classPath = path + '/planning/classes/' + encodeURIComponent(classId)
  const studentPath = classPath + '/students/' + encodeURIComponent(studentId)
  const profile = draft && settings?.profiles.find(item => item.band === draft.actualBand && item.form === draft.form)
  const allowedPeriods = settings?.periods.filter(item => item.startsOn <= intakeDate() && item.endsOn >= intakeDate()) ?? []

  useEffect(() => {
    let current = true
    void api<{ classes: Room[] }>(path + '/planning/schools/' + encodeURIComponent(schoolId) + '/classes')
      .then(result => { if (current) setRooms(result.classes) })
      .catch(cause => { if (current) setError(cause instanceof Error ? cause.message : '暂时无法读取班级。') })
    return () => { current = false }
  }, [api, schoolId])

  useEffect(() => {
    if (!classId) return
    let current = true
    void api<ClassSettings>(classPath).then(result => {
      if (!current) return
      setSettings(result)
      setActualBand(result.band ?? 'K')
      setResponsible(result.teachers.find(teacher => teacher.id === actorId)?.id ?? '')
      setPeriod(result.periods.find(item => item.startsOn <= intakeDate() && item.endsOn >= intakeDate())?.id ?? '')
      setPolicy(result.policies[0]?.id ?? '')
    }).catch(cause => { if (current) setError(cause instanceof Error ? cause.message : '暂时无法读取班级配置。') })
    return () => { current = false }
  }, [actorId, api, classId, classPath])

  useEffect(() => {
    if (!studentId) return
    let current = true
    void api<StudentSettings>(studentPath).then(result => { if (current) setStudent(result) })
      .catch(cause => { if (current) setError(cause instanceof Error ? cause.message : '暂时无法读取学生档案。') })
    return () => { current = false }
  }, [api, studentId, studentPath])

  function clearDraft() {
    setDraft(undefined); setFrozen(undefined); setViewId(undefined); setPrior(''); setPractice(false)
    setMonthAge('')
    setReadAloud(false)
    setRecorded(false)
    setAdministrationTimeZone('')
    setAlternative(false)
    setMaterialBand('')
    setOverrideReason('')
    setKnowledge({}); setOptional([]); setSourceChoice({}); setSkipSources([]); setSourceDirty(false); setGuardianIds([]); setObserver(''); setClassTeacher('')
    setParentSituations(false); setTeacherSituations(false); setNotice(''); setError('')
  }

  function onClass(id: string) {
    clearDraft()
    setClassId(id)
    setStudentId('')
    setStudent(undefined)
    setSettings(undefined)
  }

  function onStudent(id: string) {
    clearDraft()
    setStudentId(id)
    setStudent(undefined)
  }

  async function run(operation: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await operation()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作暂未完成。')
    } finally {
      setBusy(false)
    }
  }

  async function write<T>(endpoint: string, payload: object, revision?: number) {
    const intent = JSON.stringify([endpoint, revision, payload])
    const key = keys.current.get(intent) ?? crypto.randomUUID()
    keys.current.set(intent, key)
    const result = await api<T>(endpoint, 'POST', payload, {
      headers: { 'Idempotency-Key': key, ...(revision ? { 'If-Match': String(revision) } : {}) },
    })
    keys.current.delete(intent)
    return result
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      const result = await write<Episode>(path + '/episodes', { subjectStudentId: studentId, classId, periodId: period, band: actualBand,
        purpose, responsibleActorId: responsible, retentionPolicyId: policy,
        ...(prior ? { previousAttemptId: prior, retestUse: practice ? 'PRACTICE' : 'MEASUREMENT' } : {}),
      })
      setDraft({ ...result, responsibleActorId: responsible })
      setViewId(undefined)
      setStudent(await api<StudentSettings>(studentPath))
      setNotice('已建立草稿。现在可以复核课程先备和材料。')
    })
  }

  function freeze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || !profile) return
    void run(async () => {
      const result = await write<Frozen>(episodePath(draft.id) + '/compile', {
        protocolKey: profile.protocolKey, form: draft.form,
        ...(draft.actualBand === 'K' ? { ageMonths: Number(monthAge) } : {}),
        accommodations: {
          neutralReadAloud: readAloud, inputMode: recorded ? 'POINT_AND_RECORDER' : 'SELF',
          ...(administrationTimeZone.trim() ? { administrationTimeZone: administrationTimeZone.trim() } : {}),
        },
        knowledgeStates: knowledge, optionalStudentTools: optional,
        skipUnavailableSources: skipSources,
        reuseSourceChoices: Object.fromEntries(Object.entries(sourceChoice).filter(([slot, value]) => value && !skipSources.includes(slot)
          && (!alternative || !slot.endsWith('@1.0.0')))),
        ...(alternative ? { explicitAlternative: 'FULL_ORIGINAL_EXPERIENCE' } : {}),
        ...(materialBand ? { materialBandOverride: materialBand, overrideReason } : {}),
        includeParentSituations: parentSituations, includeTeacherSituations: teacherSituations,
      }, draft.revision)
      setDraft({ ...draft, revision: result.revision, snapshotHash: result.snapshotHash })
      setFrozen(result)
      setSourceDirty(false)
      setNotice('方案已冻结，可以核对各角色的材料。')
    })
  }

  function distribute() {
    if (!draft) return
    const snapshotHash = frozen?.snapshotHash ?? draft.snapshotHash
    if (!snapshotHash || sourceDirty) return
    void run(async () => {
      await write(episodePath(draft.id) + '/assign', { snapshotHash, permittedRespondents: {
        parentIds: guardianIds, ...(observer ? { teacherObserverId: observer } : {}), ...(classTeacher ? { teacherClassId: classTeacher } : {}),
      } }, draft.revision)
      setViewId(draft.id)
      setDraft(undefined)
      setFrozen(undefined)
      setStudent(await api<StudentSettings>(studentPath))
      setNotice('已分配任务。每位参与者先阅读并确认自己的参与说明。')
    })
  }

  function changeMaterial(apply: () => void) {
    apply()
    setFrozen(undefined)
    setDraft(current => current ? { ...current, snapshotHash: null } : current)
  }

  function openEpisode(episode: Episode) {
    clearDraft()
    if (episode.status !== 'DRAFT') {
      setViewId(episode.id)
      return
    }
    if (!episode.snapshotHash) {
      setDraft({ ...episode, actualBand: episode.band ?? episode.actualBand })
      return
    }
    void run(async () => {
      const saved = await api<Frozen>(episodePath(episode.id) + '/planning-view')
      setDraft({ ...episode, actualBand: episode.band ?? episode.actualBand, revision: saved.revision, snapshotHash: saved.snapshotHash })
      setFrozen(saved)
      const config = saved.configuration
      if (!config) return
      setMonthAge(config.ageMonths === undefined ? '' : String(config.ageMonths))
      setReadAloud(config.accommodations.neutralReadAloud)
      setRecorded(config.accommodations.inputMode === 'POINT_AND_RECORDER')
      setAdministrationTimeZone(config.accommodations.administrationTimeZone ?? '')
      setAlternative(config.fullOriginal)
      setMaterialBand(config.materialBandOverride ?? '')
      setOverrideReason(config.overrideReason ?? '')
      setKnowledge(config.knowledgeStates)
      setOptional(config.optionalStudentTools)
      setSourceChoice(config.reuseSourceChoices)
      setSkipSources(config.skipUnavailableSources ?? [])
      setParentSituations(config.includeParentSituations)
      setTeacherSituations(config.includeTeacherSituations)
    })
  }

  const activeExposure = profile?.exposure.filter(item =>
    profile.defaultToolIds.includes(item.toolId) || optional.includes(item.toolId)
    || profile.explicitAlternatives.some(choice => choice.materialBand === materialBand && choice.with.includes(item.toolId))) ?? []
  const missingSource = frozen?.roleSlots.STUDENT.some(slot => slot.state === 'SOURCE_ADMISSION_PENDING')
  const portfolio = student?.episodes ?? []
  const canPreview = prior ? portfolio.some(item => item.previousCandidateId === prior) : true
  return <section className="hs-panel hs-math-support hs-math-planner" aria-label="数学学习支持档案">
    <h2>数学学习支持档案</h2>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!rooms && !error && <p role="status">正在读取可管理的班级…</p>}
    {rooms && <div className="hs-math-planner-grid">
      <label>班级<select value={classId} onChange={event => onClass(event.target.value)} disabled={busy}><OptionList items={rooms} /></select></label>
      <label>学生<select value={studentId} onChange={event => onStudent(event.target.value)} disabled={busy || !settings}>
        <OptionList items={settings?.students ?? []} />
      </select></label>
    </div>}
    {rooms?.length === 0 && <p>当前学校暂无可管理的已审批班级。</p>}
    {student && portfolio.length > 0 && <details>
      <summary>该学生的档案</summary>
      <ul>{portfolio.map(item => <li key={item.id}>
        <button type="button" disabled={busy} onClick={() => openEpisode(item)}>
          {item.form} 卷 · {statuses[item.status] ?? item.status}
          {item.status === 'DRAFT' && item.snapshotHash ? ' · 已冻结' : ''}
        </button>
      </li>)}</ul>
    </details>}
    {(draft || viewId) && <button type="button" disabled={busy} onClick={clearDraft}>返回该学生的档案列表</button>}
    {viewId && <SchoolMathSupportImplementation key={viewId} api={api} episodeId={viewId} />}
    {settings && studentId && student && !draft && !viewId && <form onSubmit={create} className="hs-math-planner-pane">
      <h3>建立档案</h3>
      <div className="hs-math-planner-grid">
        <label>学生年段<select required value={actualBand} disabled={busy || settings.band !== null || !settings.canConfirmBand}
          onChange={event => setActualBand(event.target.value as Band)}>
          {settings.supportedBands.map(band => <option key={band} value={band}>{bands[band]}</option>)}
        </select></label>
        <label>负责教师<select required value={responsible} onChange={event => setResponsible(event.target.value)} disabled={busy}>
          <OptionList items={settings.teachers} />
        </select></label>
        <label>学校周期<select required value={period} onChange={event => setPeriod(event.target.value)} disabled={busy}>
          <OptionList items={allowedPeriods} />
        </select></label>
        <label>资料保留政策<select required value={policy} onChange={event => setPolicy(event.target.value)} disabled={busy}>
          <OptionList items={settings.policies.map(item => ({ ...item, label: item.label + ' · ' + item.retentionDays + ' 天' }))} />
        </select></label>
        <label>实施目的<select value={purpose} onChange={event => setPurpose(event.target.value)} disabled={busy}>
          <option value="COMPREHENSIVE">综合学习支持</option><option value="TARGETED">针对一个学习问题</option><option value="CLASS_SUPPORT">班级教学支持</option>
        </select></label>
        <label>关联前次正式作答<select value={prior} onChange={event => setPrior(event.target.value)} disabled={busy}>
          <option value="">首次施测</option>
          {portfolio.flatMap(item => item.previousCandidateId && item.status !== 'CANCELLED' ?
            [<option key={item.id} value={item.previousCandidateId}>{item.form} 卷 · {statuses[item.status]}</option>] : [])}
        </select></label>
      </div>
      {settings.band === null && !settings.canConfirmBand && <p>请由学校管理员确认这班学生的年段。</p>}
      {prior && <label><input type="checkbox" checked={practice} onChange={event => setPractice(event.target.checked)} /> 本次仅用于教学复看</label>}
      <button type="submit" className="hs-primary" disabled={busy || !canPreview || !studentId || !responsible || !period || !policy || (settings.band === null && !settings.canConfirmBand)}>建立草稿</button>
    </form>}
    {draft && profile && <>
      <form onSubmit={freeze} className="hs-math-planner-pane">
        <h3>核对材料与先备</h3>
        <fieldset disabled={busy}>
        <p>{bands[draft.actualBand]} · {draft.form} 卷</p>
        {draft.actualBand === 'K' && <label>实际月龄<input required min={48} max={1440} type="number" value={monthAge}
          onChange={event => changeMaterial(() => setMonthAge(event.target.value))} /></label>}
        <div className="hs-math-planner-grid">
          <label><input type="checkbox" checked={readAloud} onChange={event => changeMaterial(() => setReadAloud(event.target.checked))} /> 按原稿朗读题面</label>
          <label><input type="checkbox" checked={recorded} onChange={event => changeMaterial(() => setRecorded(event.target.checked))} /> 参与者指选，由施测员记录</label>
          <label><input type="checkbox" checked={parentSituations} onChange={event => changeMaterial(() => setParentSituations(event.target.checked))} /> 加入家长情境题</label>
          <label><input type="checkbox" checked={teacherSituations} onChange={event => changeMaterial(() => setTeacherSituations(event.target.checked))} /> 加入教师情境题</label>
        </div>
        {optional.some(id => id.endsWith('_restudy')) && <label>施测地点时区
          <input maxLength={100} placeholder="Asia/Shanghai" value={administrationTimeZone}
            onChange={event => changeMaterial(() => setAdministrationTimeZone(event.target.value))} />
          <small>留空将使用学校的默认时区。</small>
        </label>}
        {profile.explicitAlternatives.some(choice => choice.when === 'EXPLICIT_FULL_ORIGINAL_SELECTION') &&
          <label><input type="checkbox" checked={alternative} onChange={event => changeMaterial(() => setAlternative(event.target.checked))} /> 选择完整原创学生体验</label>}
        {profile.explicitAlternatives.some(choice => choice.when === 'PREREQUISITE_NOT_CONFIRMED_AND_LOWER_FIXED_MATERIAL_EXPLICITLY_CHOSEN') &&
          <div className="hs-math-planner-grid">
            <label>较低材料层<select value={materialBand} onChange={event => changeMaterial(() => setMaterialBand(event.target.value as Band | ''))}>
              <option value="">按实际年段</option>
              {profile.explicitAlternatives.filter(choice => choice.when === 'PREREQUISITE_NOT_CONFIRMED_AND_LOWER_FIXED_MATERIAL_EXPLICITLY_CHOSEN')
                .map(choice => <option key={choice.materialBand} value={choice.materialBand}>{bands[choice.materialBand]}</option>)}
            </select></label>
            {materialBand && <label>调整原因<input required maxLength={300} value={overrideReason}
              onChange={event => changeMaterial(() => setOverrideReason(event.target.value))} /></label>}
          </div>}
        {profile.optionalTools.length > 0 && <details>
          <summary>添加选测工具</summary>
          {profile.optionalTools.map(tool => <label key={tool.id}>
            <input type="checkbox" checked={optional.includes(tool.id)} disabled={!optional.includes(tool.id)
              && (optional.length >= 8 || tool.kind === 'COGNITIVE_LEARNING' && profile.optionalTools.some(candidate =>
                candidate.kind === tool.kind && optional.includes(candidate.id)))}
              onChange={() => changeMaterial(() => setOptional(items => checkbox(items, tool.id)))} />
            {tool.label}
          </label>)}
        </details>}
        {activeExposure.length > 0 && <details open>
          <summary>课程先备</summary>
          {activeExposure.map(item => <label key={item.key}>
            <span>{item.label}</span>
            <select value={knowledge[item.key] ?? 'UNSURE'} onChange={event =>
              changeMaterial(() => setKnowledge(current => ({ ...current, [item.key]: event.target.value as Knowledge })))}>
              <option value="UNSURE">不确定</option><option value="TAUGHT">已学过</option><option value="NOT_TAUGHT">尚未学过</option>
            </select>
          </label>)}
        </details>}
        <button type="submit" className="hs-primary" disabled={busy}>冻结方案</button>
        </fieldset>
      </form>
      {frozen && <section className="hs-math-planner-pane" aria-label="冻结的角色材料">
        <h3>核对各角色材料</h3>
        {frozen.coverageIncomplete && <p>本次有材料暂不可用，请查看各角色清单。</p>}
        {Object.entries(frozen.roleSlots).map(([role, slots]) => <details key={role} open={role === 'STUDENT'}>
          <summary>{roles[role] ?? role} · {slots.filter(slot => slot.state === 'READY_TO_RESOLVE').length} 项计划施测</summary>
          <ul>{slots.map(slot => <li key={slot.id}>
            {slot.label ?? slot.id} · {slot.reason === 'SOURCE_ADMISSION_UNAVAILABLE' ? '授权未就绪，本次暂不施测'
              : slot.state === 'NOT_ADMINISTERED' ? '先备未确认'
                : slot.state === 'SOURCE_ADMISSION_PENDING' ? '现有来源待确认' : '材料已选定'}
            {role === 'STUDENT' && slot.slotKey && slot.skippable && (slot.state === 'SOURCE_ADMISSION_PENDING' || slot.reason === 'SOURCE_ADMISSION_UNAVAILABLE') && <label>
              <input type="checkbox" checked={skipSources.includes(slot.slotKey)} disabled={busy} onChange={() => {
                setSkipSources(current => checkbox(current, slot.slotKey!))
                setSourceDirty(true)
              }} /> 本次暂不施测
            </label>}
          </li>)}</ul>
        </details>)}
        {Object.entries(frozen.sourceChoices ?? {}).filter(([, choices]) => choices.length > 1).map(([slot, choices]) => <label key={slot}>
          {frozen.roleSlots.STUDENT.find(item => item.id === slot)?.label ?? '选择现有工具配置'}
          <select value={sourceChoice[slot] ?? ''} disabled={busy} onChange={event => {
            setSourceChoice(current => ({ ...current, [slot]: event.target.value }))
            setSourceDirty(true)
          }}>
            <OptionList items={choices.map(choice => ({ id: choice.sourceKey, label: choice.title }))} />
          </select>
        </label>)}
      </section>}
      {draft.snapshotHash && <section className="hs-math-planner-pane" aria-label="分配各角色任务">
        <h3>分配任务</h3>
        <p>学生任务随档案分配。可以另选两位照料者及当前任课教师。</p>
        {(student?.guardians ?? []).map(guardian => <label key={guardian.id}>
          <input type="checkbox" checked={guardianIds.includes(guardian.id)} disabled={guardianIds.length >= 2 && !guardianIds.includes(guardian.id)}
            onChange={() => setGuardianIds(current => checkbox(current, guardian.id))} />{guardian.label}
        </label>)}
        <div className="hs-math-planner-grid">
          <label>教师个案观察<select value={observer} onChange={event => setObserver(event.target.value)}>
            <OptionList items={settings?.teachers ?? []} /></select></label>
          <label>教师课堂自评<select value={classTeacher} onChange={event => setClassTeacher(event.target.value)}>
            <OptionList items={settings?.teachers ?? []} /></select></label>
        </div>
        {sourceDirty && <p>来源已调整，请重新冻结方案。</p>}
        {missingSource && <p>请确认现有工具来源。可按各工具提示调整材料并重新冻结。</p>}
        <button type="button" className="hs-primary" disabled={busy || missingSource || sourceDirty} onClick={distribute}>分配已冻结方案</button>
      </section>}
    </>}
  </section>
}
