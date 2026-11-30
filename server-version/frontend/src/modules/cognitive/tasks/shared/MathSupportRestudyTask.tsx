import { useEffect, useRef, useState } from 'react'
import type { LearningStepRequest } from './LearningExperimentTask'
import { MathSupportStudyCard } from './MathSupportMonitorTask'
import { isMathRestudyView, type MathRestudyFeedbackDetail, type MathRestudyView } from './math-restudy-types'
import { useMathSupportLearning, type MathSupportLearningProps } from './useMathSupportLearning'

type StepAction = LearningStepRequest['action']
type FeedbackView = Extract<MathRestudyView, { phase: 'mathRestudyFeedback' }>
const statusText = { ANSWERED: '已作答', SKIPPED: '已跳过', TIMEOUT: '到时', INTERRUPTED: '已中断',
  SEGMENT_TIME_LIMIT: '本段到时', NOT_REACHED: '未施测' }

function timedAction(view: MathRestudyView, visibleMs: number): StepAction {
  if (view.phase !== 'mathRestudyStudy') return { type: 'refresh' }
  return { type: 'commit', command: document.visibilityState === 'hidden' ? { kind: 'interrupt' }
    : { kind: 'completeCard', cardToken: view.cardToken, visibleMs: Math.min(view.duration, Math.floor(visibleMs)) } }
}

function RestudyFeedback({ view, detail, send }: { view: FeedbackView; detail: MathRestudyFeedbackDetail | null; send: (action: StepAction) => void }) {
  const [selected, setSelected] = useState<number[]>([])
  const self = view.condition === 'self'
  function move(index: number, direction: -1 | 1) {
    const updated = [...selected]
    const other = index + direction
    if (other < 0 || other >= updated.length) return
    const value = updated[index]
    updated[index] = updated[other]
    updated[other] = value
    setSelected(updated)
  }
  return <div className="space-y-4">
    <section aria-label="前测答案回看" className="space-y-2">
      <p>你可以自愿逐题查看前测答案。开始重学后，回看会关闭。</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {view.rows.map(row => <button type="button" key={row.itemId} className="btn-secondary min-h-11 text-left"
          onClick={() => send({ type: 'commit', command: { kind: 'viewFeedback', round: view.round, itemId: row.itemId } })}>
          {row.ruleId} · {statusText[row.status]}
        </button>)}
      </div>
      {detail && detail.round === view.round && <section aria-live="polite" className="rounded-lg bg-slate-100 p-3">
        <p>规则 {detail.ruleId}</p>
        <p>我的前测答案 · {detail.selectedText ?? statusText[detail.status]}</p>
        <p>正确选项 · {detail.correctText}</p>
      </section>}
    </section>
    {self ? <section aria-label="选择重学卡" className="space-y-2">
      <p>选择 {view.count} 张要重学的卡，已选 {selected.length} 张。</p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {view.rows.map(row => {
          const chosen = selected.includes(row.index)
          return <button type="button" key={row.itemId} aria-pressed={chosen} disabled={!chosen && selected.length === view.count}
            className="btn-secondary min-h-11 aria-pressed:bg-teal-50"
            onClick={() => setSelected(items => chosen ? items.filter(item => item !== row.index) : [...items, row.index])}>
            选择 {row.ruleId}
          </button>
        })}
      </div>
      {selected.length > 0 && <ol aria-label="重学顺序" className="space-y-2">
        {selected.map((index, position) => <li key={index} className="flex flex-wrap items-center gap-2">
          <span>{position + 1}. {view.rows[index].ruleId}</span>
          <button type="button" className="btn-secondary min-h-11" aria-label={'上移 ' + view.rows[index].ruleId}
            disabled={position === 0} onClick={() => move(position, -1)}>上移</button>
          <button type="button" className="btn-secondary min-h-11" aria-label={'下移 ' + view.rows[index].ruleId}
            disabled={position === selected.length - 1} onClick={() => move(position, 1)}>下移</button>
        </li>)}
      </ol>}
    </section> : <p>本轮重学卡已安排好。你可以查看前测答案，再开始重学。</p>}
    <button type="button" className="btn-primary min-h-11" disabled={self && selected.length !== view.count}
      onClick={() => send({ type: 'commit', command: { kind: 'startRestudy', round: view.round, ...(self ? { indices: selected } : {}) } })}>
      开始重学
    </button>
  </div>
}

export function MathSupportRestudyTask(props: MathSupportLearningProps) {
  const feedback = useRef<{ view: FeedbackView; deadline: number } | null>(null)
  const [detail, setDetail] = useState<MathRestudyFeedbackDetail | null>(null)
  const adapted: MathSupportLearningProps = { ...props, advance: async (action, revision) => {
    if (action.type !== 'commit' || action.command.kind !== 'viewFeedback') setDetail(null)
    const result = await props.advance(action, revision)
    const current = feedback.current
    if (result.view?.phase === 'mathRestudyFeedbackDetail' && current?.view.round === result.view.round) {
      setDetail(result.view)
      return { ...result, view: { ...current.view, remainingMs: Math.max(0, current.deadline - performance.now()) } }
    }
    feedback.current = result.view?.phase === 'mathRestudyFeedback'
      ? { view: result.view, deadline: performance.now() + result.view.remainingMs } : null
    return result
  } }
  const { view, waiting, failed, choice, setChoice, send, commit } = useMathSupportLearning(adapted, isMathRestudyView, timedAction)
  const studying = view?.phase === 'mathRestudyStudy'
  useEffect(() => {
    if (!studying || waiting || failed) return
    const onHidden = () => {
      if (document.visibilityState === 'hidden') void send({ type: 'commit', command: { kind: 'interrupt' } })
    }
    onHidden()
    document.addEventListener('visibilitychange', onHidden)
    return () => document.removeEventListener('visibilitychange', onHidden)
  }, [studying, waiting, failed, send])

  return <fieldset className="space-y-4" disabled={waiting}>
    {failed && <div role="alert" className="space-y-2">
      <p>进度暂未读回，已经提交的答案会保留。</p>
      <button type="button" className="btn-secondary min-h-11" onClick={() => void send({ type: 'start' })}>恢复任务</button>
    </div>}
    {!view && !failed && <>
      <p>先看规则卡，再做题。重学几张卡后，用新题试一试。两轮之间可以休息。</p>
      <button type="button" className="btn-primary min-h-11" onClick={() => void send({ type: 'start' })}>进入活动</button>
    </>}
    {view?.phase === 'mathRestudyControl' && <>
      {view.step === 'instructions' && <button type="button" className="btn-primary min-h-11"
        onClick={() => commit({ kind: 'startPractice' })}>先熟悉活动</button>}
      {view.step === 'round_ready' && <button type="button" className="btn-primary min-h-11"
        onClick={() => commit({ kind: 'beginRound' })}>开始第一轮</button>}
      {view.step === 'round_break' && <>
        <p role="status">这一轮完成了，可以休息。准备好后再开始下一轮。</p>
        <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'resumeRound' })}>开始第二轮</button>
      </>}
    </>}
    {view?.phase === 'mathRestudyPracticeFeedback' && <>
      <p role="status">{view.correct ? '答对了。' : '正确选项是 ' + view.correctText + '。'}</p>
      <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'nextPractice' })}>继续</button>
    </>}
    {view?.phase === 'mathRestudyStudy' && !failed && !waiting && <>
      <p role="status">第 {view.round} 轮 · {view.initial ? '学习卡' : '重学卡'} {view.index} / {view.count}</p>
      <MathSupportStudyCard card={view.card} />
    </>}
    {(view?.phase === 'mathRestudyQuestion' || view?.phase === 'mathRestudyPractice') && <>
      <p className="text-sm text-slate-600">{view.phase === 'mathRestudyPractice' ? '活动练习'
        : '第 ' + view.round + ' 轮 · ' + (view.step === 'pretest' ? '前测' : '后测')} {view.index} / {view.count}</p>
      <p className="text-lg font-medium">{view.item.prompt}</p>
      <div role="group" aria-label="本题选项" className="grid gap-2">
        {view.item.choices.map(option => <button key={option.key} type="button" className="btn-secondary min-h-11 w-full text-left aria-pressed:bg-teal-50"
          aria-pressed={choice === option.key} onClick={() => setChoice(option.key)}>{option.text}</button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!choice} className="btn-primary min-h-11"
          onClick={() => choice && commit({ kind: 'answer', itemId: view.item.itemId, optionKey: choice })}>确认答案</button>
        {view.phase === 'mathRestudyQuestion' && <button type="button" className="btn-secondary min-h-11"
          onClick={() => commit({ kind: 'skip', itemId: view.item.itemId })}>跳过本题</button>}
      </div>
    </>}
    {view?.phase === 'mathRestudyFeedback' && !failed && <RestudyFeedback key={view.round}
      view={view} detail={detail} send={action => void send(action)} />}
    {view && !failed && <button type="button" className="btn-secondary min-h-11"
      onClick={() => commit({ kind: 'stop' })}>结束本活动</button>}
  </fieldset>
}
