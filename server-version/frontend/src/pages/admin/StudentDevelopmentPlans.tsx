import { useState } from 'react'
import apiClient from '../../api/client'
import { ProductButton } from '../../components/product-ui'
import { apiErrorMessage } from '../../utils/apiErrorMessage'
import StudentDevelopmentStandardIntake from './StudentDevelopmentStandardIntake'

const endpoint = '/admin/permissions/student-development'
const roleNames: Record<string, string> = {
  student: '学生', parent: '家长', teacher: '教师', school_proctor: '学校主试',
  psychologist_or_authorized_reviewer: '心理教师或授权审核人员',
}
const subjectNames: Record<string, string> = {
  general: '通用', mathematics: '数学', chinese: '语文', english: '英语', physics: '物理', chemistry: '化学',
  biology: '生物', science: '科学', technology: '技术',
}
const bandNames: Record<string, string> = { G46: '小学四至六年级', G79: '初中', G1012: '高中' }
const blockerNames: Record<string, string> = {
  PILOT_ONLY: '仅供试测准备',
  WHO5_SCHOOL_NOT_APPROVED: 'WHO-5 尚未获 School 入口批准',
  SDQ_ELECTRONIC_LICENSE_REQUIRED: '需要 SDQ 电子版授权',
  AGE_VALIDATION_REQUIRED: '需要适龄性验证',
  PROFESSIONAL_APPROVAL_REQUIRED: '需要专业审批',
  PROFESSIONAL_MANUAL_WORKFLOW_ONLY: '仅限专业人员的线下安全工作流',
  LICENSE_AND_LOCAL_PROTOCOL_REQUIRED: '需要许可和学校本地流程审批',
}
const familyNames: Record<string, string> = { FORM_SECTION: '表单', SCALE: '问卷', COGNITIVE: '认知测验', SITUATIONAL: '情境判断测验' }
const reviewChecks: Record<string, string> = {
  TECHNICAL: '技术材料', RIGHTS: '题本与数字使用权', SCIENCE: '目标人群的科学证据',
  AGE_DEVICE: '适用年段、设备与便利措施', POLICY_ETHICS: '校方流程与伦理审批',
  DISCLOSURE: '报告披露范围', SUPPORT_RESPONSE: '支持响应流程',
}
interface Plan {
  planKey: string
  version: string
  title: string
  maturity: 'DRAFT_PILOT' | 'HOLD'
  band: string[]
  subjects: string[]
  roles: string[]
  annualLimit: number | null
  blockers: string[]
}
const planVersionKey = (plan: Plan) => `${plan.planKey}:${plan.version}`
type PreviewMaterial =
  | { releaseState: 'HOLD'; itemCount: number;
      identity: { contentVersion: string; parameterVersion?: string; reportVersion: string } }
  | { releaseState: 'DRAFT_PILOT'; identity: { testType: string; engineVersion: string; scoringVersion: string; reportVersion: string };
      configurations: Array<{ form: 'A' | 'B'; configVersion: string }> }

interface Preview {
  visits?: Array<{ visit: number; slotKeys: string[]; plannedSec: number; ceilingSec: number }>
  releaseReview: { formalState: 'HOLD'; scopeDigest: string; checks: Array<{ check: string; status: string }> }
  slots: Array<{ slotKey: string; logicalTool: string; family: string; requiredForReport: boolean;
    material?: PreviewMaterial }>
}

export default function StudentDevelopmentPlans() {
  const [plans, setPlans] = useState<Plan[]>([])
  const [plan, setPlan] = useState<Plan>()
  const [band, setBand] = useState('')
  const [subject, setSubject] = useState('')
  const [role, setRole] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function select(next: Plan | undefined) {
    setPlan(next)
    setBand(next?.band[0] ?? '')
    setSubject(next?.subjects[0] ?? '')
    setRole(next?.roles[0] ?? '')
    setPreview(undefined)
    setError('')
  }

  async function loadPlans() {
    setBusy(true)
    setError('')
    try {
      const result = await apiClient.get<{ plans: Plan[] }>(endpoint)
      if (result.code !== 0 || !result.data) throw new Error(result.message)
      setPlans(result.data.plans)
      select(result.data.plans[0])
    } catch (cause) { setError(apiErrorMessage(cause)) }
    finally { setBusy(false) }
  }

  async function loadPreview() {
    if (!plan || !role) return
    setBusy(true)
    setError('')
    setPreview(undefined)
    try {
      const params = new URLSearchParams({ planKey: plan.planKey, version: plan.version, band, subject, role })
      const result = await apiClient.get<Preview>(`${endpoint}/preview?${params}`)
      if (result.code !== 0 || !result.data) throw new Error(result.message)
      setPreview(result.data)
    } catch (cause) { setError(apiErrorMessage(cause)) }
    finally { setBusy(false) }
  }

  return <details className="sys-panel sys-guide">
    <summary>学生发展三场景</summary>
    {!plans.length && <ProductButton disabled={busy} onClick={() => void loadPlans()}>读取方案目录</ProductButton>}
    {busy && <p role="status">正在读取方案…</p>}
    {error && <p role="alert">{error}</p>}
    {plans.length > 0 && <div className="sys-form">
      <label>方案<select disabled={busy} value={plan ? planVersionKey(plan) : ''}
        onChange={event => select(plans.find(item => planVersionKey(item) === event.target.value))}>
        {plans.map(item => <option key={planVersionKey(item)} value={planVersionKey(item)}>
          {item.planKey} · {item.title} · {item.version}
        </option>)}
      </select></label>
      {plan && <>
        <p>版本 {plan.version} · {plan.maturity === 'HOLD' ? '暂缓（HOLD）' : '试测草稿（DRAFT / PILOT）'}</p>
        <ul>{plan.blockers.map(code => <li key={code}>{blockerNames[code] ?? code}</li>)}</ul>
        {plan.annualLimit && <p>每名学生每学年限 {plan.annualLimit} 次普遍性测评。</p>}
        {plan.roles.length > 0 && <>
          <label>年段<select disabled={busy} value={band} onChange={event => { setBand(event.target.value); setPreview(undefined) }}>
            {plan.band.map(value => <option key={value} value={value}>{bandNames[value]}</option>)}
          </select></label>
          <label>学科<select disabled={busy} value={subject} onChange={event => { setSubject(event.target.value); setPreview(undefined) }}>
            {plan.subjects.map(value => <option key={value} value={value}>{subjectNames[value]}</option>)}
          </select></label>
          <label>施测角色<select disabled={busy} value={role} onChange={event => { setRole(event.target.value); setPreview(undefined) }}>
            {plan.roles.map(value => <option key={value} value={value}>{roleNames[value]}</option>)}
          </select></label>
          <ProductButton disabled={busy} onClick={() => void loadPreview()}>查看本角色的测评环节</ProductButton>
          {preview?.visits && <ul aria-label="分次施测安排">
            {preview.visits.map(visit => <li key={visit.visit}>
              第 {visit.visit} 次 · 环节预算 {visit.plannedSec / 60} 分钟 · 安排上限 {visit.ceilingSec / 60} 分钟
            </li>)}
          </ul>}
          {preview && <table aria-label="本角色测评环节">
            <thead><tr><th scope="col">工具编号</th><th scope="col">类别</th><th scope="col">报告要求</th><th scope="col">已准备的材料</th></tr></thead>
            <tbody>{preview.slots.map(slot => <tr key={slot.slotKey}>
              <td>{slot.logicalTool}
                {preview.visits?.map(visit => visit.slotKeys.includes(slot.slotKey) && <span key={visit.visit}> · 第 {visit.visit} 次</span>)}
              </td><td>{familyNames[slot.family]}</td><td>{slot.requiredForReport ? '必需' : '可选'}</td>
              <td>{slot.material?.releaseState === 'DRAFT_PILOT' ? <>
                <span>{slot.material.identity.testType} · DRAFT / PILOT</span><br />
                <span>引擎 {slot.material.identity.engineVersion} · 计分 {slot.material.identity.scoringVersion} · 报告 {slot.material.identity.reportVersion}</span>
                <ul>{slot.material.configurations.map(config =>
                  <li key={config.form}>{config.form} 卷 · 配置 {config.configVersion}</li>)}</ul>
              </> : slot.material ? <>
                <span>{slot.material.itemCount} 项 · HOLD</span><br />
                <span>题本 {slot.material.identity.contentVersion}
                  {slot.material.identity.parameterVersion && ` · 参数 ${slot.material.identity.parameterVersion}`}
                  {' · 报告 '}{slot.material.identity.reportVersion}</span>
              </> : '待接入'}</td>
            </tr>)}</tbody>
          </table>}
          {preview?.releaseReview && <details>
            <summary>正式施测门禁（{preview.releaseReview.formalState}）</summary>
            <ul aria-label="待审事项">{preview.releaseReview.checks.map(({ check, status }) =>
              <li key={check}>{reviewChecks[check]} · {
                status === 'REHEARSAL_ONLY' ? '仅供隔离演练' : status === 'HOLD' ? '暂缓' : '待独立签发'
              }</li>)}</ul>
            <p>审核范围摘要 <code style={{ overflowWrap: 'anywhere' }}>{preview.releaseReview.scopeDigest}</code></p>
          </details>}
        </>}
      </>}
    </div>}
    <StudentDevelopmentStandardIntake />
  </details>
}
