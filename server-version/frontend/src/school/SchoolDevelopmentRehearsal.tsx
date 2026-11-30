import { useRef, useState, type FormEvent } from 'react'
import { bandNames, planVersionKey, roleNames, subjectNames, type StudentDevelopmentPlan } from '../modules/assessment-core/student-development-plan'
import type { SchoolApi } from './SchoolRecovery'

type Props = {
  api: SchoolApi
  endpoint: string
  expectedVersion: number
  disabled: boolean
  onPrepared: () => Promise<void>
}
const roleNeedsMember = (role: string) =>
  ['teacher', 'school_proctor', 'psychologist_or_authorized_reviewer'].includes(role)

export function SchoolDevelopmentRehearsal({ api, endpoint, expectedVersion, disabled, onPrepared }: Props) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [plans, setPlans] = useState<StudentDevelopmentPlan[]>([])
  const [plan, setPlan] = useState<StudentDevelopmentPlan>()
  const [band, setBand] = useState(''), [subject, setSubject] = useState(''), [role, setRole] = useState('')
  const [student, setStudent] = useState(''), [observer, setObserver] = useState('')
  const [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const running = useRef(false)
  const lastRequest = useRef<{ payload: string; id: string }>()

  function select(next?: StudentDevelopmentPlan) {
    setPlan(next)
    setBand(next?.band[0] ?? '')
    setSubject(next?.subjects[0] ?? '')
    setRole(next?.roles[0] ?? '')
    setObserver('')
  }

  async function load() {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      const { plans: directory } = await api<{ plans: StudentDevelopmentPlan[] }>(endpoint)
      const eligible = directory.filter(row => row.maturity === 'DRAFT_PILOT')
      setPlans(eligible)
      select(eligible[0])
      setOpen(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '隔离演练方案加载失败。')
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  async function refresh() {
    await onPrepared()
    lastRequest.current = undefined
    setNeedsRefresh(false)
    setOpen(false)
    setStudent('')
    setObserver('')
    setNotice('演练方案已加入本批次草稿。')
  }

  async function prepare(event: FormEvent) {
    event.preventDefault()
    if (disabled || running.current || !plan) return
    running.current = true
    setBusy(true)
    setError('')
    setNotice('')
    let prepared = needsRefresh
    try {
      if (!prepared) {
        const payload = {
          selection: { planKey: plan.planKey, version: plan.version, band, subject, role },
          subjectMembershipId: student.trim(),
          ...(roleNeedsMember(role) ? { respondentMembershipId: observer.trim() } : {}),
        }
        const serialized = JSON.stringify(payload)
        if (lastRequest.current?.payload !== serialized)
          lastRequest.current = { payload: serialized, id: crypto.randomUUID() }
        await api(endpoint, 'POST', { ...payload, expectedVersion, requestId: lastRequest.current.id })
        prepared = true
        setNeedsRefresh(true)
      }
      await refresh()
    } catch (cause) {
      setError(prepared ? '演练方案已准备，批次详情读取失败。请刷新批次。'
        : cause instanceof Error ? cause.message : '演练方案准备失败。')
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return <section aria-label="学生发展隔离演练">
    {!open && <button type="button" onClick={() => { setNotice(''); void load() }} disabled={disabled || busy}>准备学生发展隔离演练</button>}
    {open && <form onSubmit={prepare}>
      <fieldset disabled={disabled || busy || needsRefresh}>
        <legend>学生发展隔离演练</legend>
        {plans.length ? <>
          <label>测评方案 <select value={plan && planVersionKey(plan)} onChange={e => select(plans.find(row => planVersionKey(row) === e.target.value))}>
            {plans.map(row => <option key={planVersionKey(row)} value={planVersionKey(row)}>{row.title} · {row.version}</option>)}
          </select></label>
          {plan && <>
            <label>年段 <select value={band} onChange={e => setBand(e.target.value)}>
              {plan.band.map(value => <option key={value} value={value}>{bandNames[value] ?? value}</option>)}</select></label>
            <label>学科 <select value={subject} onChange={e => setSubject(e.target.value)}>
              {plan.subjects.map(value => <option key={value} value={value}>{subjectNames[value] ?? value}</option>)}</select></label>
            <label>施测角色 <select value={role} onChange={e => { setRole(e.target.value); setObserver('') }}>
              {plan.roles.map(value => <option key={value} value={value}>{roleNames[value] ?? value}</option>)}</select></label>
            <label>演练学生的学校成员 ID <input required value={student} onChange={e => setStudent(e.target.value)} /></label>
            {roleNeedsMember(role) && <label>演练作答人的学校成员 ID <input required value={observer} onChange={e => setObserver(e.target.value)} /></label>}
          </>}
        </> : <p>当前没有可准备的隔离方案。</p>}
      </fieldset>
      <button type="submit" disabled={disabled || busy || !plan}>{needsRefresh ? '刷新批次' : '加入演练草稿'}</button>
      {!needsRefresh && <button type="button" disabled={busy} onClick={() => { setOpen(false); setError('') }}>取消</button>}
    </form>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </section>
}
