import { useEffect, useRef, useState } from 'react'

type TaskState = 'not_available' | 'pending_rating' | 'incomplete' | 'descriptive'
type ReportMeasure =
  | { label: string; unit: 'items'; numerator: number; denominator: number }
  | { label: string; unit: 'perSecond' | 'perMinute'; value: number }

export interface CognitiveAbilityReportData {
  schemaVersion: 1
  title: string
  productId: 'ECAB' | 'ENMR'
  audience: 'participant' | 'parent' | 'professional'
  referenceMode: 'none'
  complete: boolean
  interpretation: string
  activities?: string[]
  tasks: {
    taskId: string
    label: string
    state: TaskState
    numerator?: number | null
    denominator?: number | null
    validTrials?: number | null
    plannedTrials?: number
    limited?: boolean
    protocolVersion?: string
    formVersion?: string
    bankVersion?: string
    assessorMode?: string
    deviceMode?: string
    responseTimeMedianMs?: number | null
    measures?: ReportMeasure[]
  }[]
}

const statusNames: Record<TaskState, string> = {
  not_available: '本项结果暂不可查看',
  pending_rating: '评分正在复核',
  incomplete: '有效作答不足',
  descriptive: '已获得本次作答结果',
}
const deviceName = { DESKTOP: '电脑', TABLET: '平板', PHONE: '手机', PHYSICAL: '实物材料' }
const assessorName = { SELF: '自主作答', EXAMINER: '主试施测', DEMONSTRATION: '演示' }
const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })

function assessmentMethod(task: CognitiveAbilityReportData['tasks'][number]) {
  return [
    task.assessorMode && assessorName[task.assessorMode as keyof typeof assessorName],
    task.deviceMode && deviceName[task.deviceMode as keyof typeof deviceName],
  ].filter(Boolean).join(' · ')
}

export function CognitiveAbilityFinalReport({ report }: { report: CognitiveAbilityReportData }) {
  const isProfessional = report.audience === 'professional'
  return <section className="report-core" aria-label="认知任务报告">
    <h3>{report.title}</h3>
    <p>{report.interpretation}</p>
    {!report.complete && <p>部分结果待确认或受作答条件影响。</p>}
    <div className="report-section">
      {report.tasks.map(task => <section className="report-detail" key={task.taskId} aria-label={task.label}>
        <h4>{task.label}</h4>
        <p>{statusNames[task.state]}{task.state === 'descriptive' && task.limited ? '，解读范围有限' : ''}。</p>
        <dl>
          {task.state === 'descriptive' && task.numerator != null && task.denominator != null && <>
            <dt>本次得分</dt><dd>{number.format(task.numerator)} / {number.format(task.denominator)}</dd>
          </>}
          {task.validTrials != null && task.plannedTrials != null && <>
            <dt>有效作答</dt><dd>{task.validTrials} / {task.plannedTrials} 项</dd>
          </>}
          {task.state === 'descriptive' && task.measures?.map(measure => <div key={measure.label}>
            <dt>{measure.label}</dt>
            <dd>{measure.unit === 'items'
              ? `${number.format(measure.numerator)} / ${number.format(measure.denominator)}`
              : `${number.format(measure.value)} 项／${measure.unit === 'perSecond' ? '秒' : '分'}`}</dd>
          </div>)}
          {isProfessional && task.responseTimeMedianMs != null && <>
            <dt>反应时间中位数</dt><dd>{number.format(task.responseTimeMedianMs)} 毫秒</dd>
          </>}
        </dl>
        {isProfessional && (task.protocolVersion || task.formVersion || task.bankVersion) && <details>
          <summary>施测条件与版本</summary>
          <dl>
            {assessmentMethod(task) && <><dt>施测方式</dt><dd>{assessmentMethod(task)}</dd></>}
            {task.protocolVersion && <><dt>施测协议</dt><dd>{task.protocolVersion}</dd></>}
            {task.formVersion && <><dt>表单</dt><dd>{task.formVersion}</dd></>}
            {task.bankVersion && <><dt>题库</dt><dd>{task.bankVersion}</dd></>}
          </dl>
        </details>}
      </section>)}
    </div>
    {!!report.activities?.length && <section className="report-section">
      <h4>可尝试的活动</h4>
      <ul>{report.activities.map(activity => <li key={activity}>{activity}</li>)}</ul>
    </section>}
  </section>
}

type ReportState =
  | { status: 'idle' | 'loading' | 'unavailable' }
  | { status: 'ready'; report: CognitiveAbilityReportData }

/** On-demand authorized read. The caller keys this panel to its actor and
 * attempt, and pending responses are ignored after it leaves that context. */
export function CognitiveAbilityFinalReportPanel({ load }: { load: () => Promise<CognitiveAbilityReportData> }) {
  const [entry, setEntry] = useState<{ source: typeof load; state: ReportState } | null>(null)
  const state = entry?.source === load ? entry.state : { status: 'idle' as const }
  const setState = (next: ReportState) => setEntry({ source: load, state: next })
  const generation = useRef(0)
  useEffect(() => () => { generation.current++ }, [load])
  const read = async () => {
    const current = ++generation.current
    setState({ status: 'loading' })
    try {
      const report = await load()
      if (current !== generation.current) return
      if (report?.schemaVersion !== 1 || !['ECAB', 'ENMR'].includes(report.productId) || report.referenceMode !== 'none'
        || !Array.isArray(report.tasks) || !report.tasks.length) {
        setState({ status: 'unavailable' })
        return
      }
      setState({ status: 'ready', report })
    } catch {
      if (current === generation.current) setState({ status: 'unavailable' })
    }
  }
  if (state.status === 'ready') return <CognitiveAbilityFinalReport report={state.report} />
  return <div>
    <button type="button" onClick={() => void read()} disabled={state.status === 'loading'}>
      {state.status === 'loading' ? '正在读取认知任务报告…' : state.status === 'unavailable' ? '重新读取认知任务报告' : '查看认知任务报告'}
    </button>
    {state.status === 'unavailable' && <p role="status">当前没有可查看的认知任务报告。</p>}
  </div>
}
