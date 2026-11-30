import { useEffect } from 'react'
import { isMathMonitorView, type MathLearningStudyCard } from './math-monitor-types'
import { useMathSupportLearning, type MathSupportLearningProps } from './useMathSupportLearning'

export function MathSupportStudyCard({ card }: { card: MathLearningStudyCard }) {
  return <article className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
    <h3 className="text-lg font-semibold">{card.title}</h3>
    <p>{card.instruction}</p>
    <p className="font-medium">{card.rule}</p>
    <ul className="space-y-1" aria-label="运算示例">
      {card.examples.map(example => <li key={example.input}>输入 {example.input}，得到 {example.output}</li>)}
    </ul>
  </article>
}

export function MathSupportMonitorTask(props: MathSupportLearningProps) {
  const { view, waiting, failed, choice, setChoice, send, commit } = useMathSupportLearning(props, isMathMonitorView)
  const studying = view?.phase === 'mathMonitorStudy'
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
      <p>进度暂未读回。系统会保留已确认的作答。</p>
      <button type="button" className="btn-secondary min-h-11" onClick={() => void send({ type: 'start' })}>恢复任务</button>
    </div>}
    {!view && !failed && <>
      <p>你会学习几条新规则。先估计自己答对下一题的把握，然后看题作答。</p>
      <button type="button" className="btn-primary min-h-11" onClick={() => void send({ type: 'start' })}>进入活动</button>
    </>}
    {view?.phase === 'mathMonitorStudy' && !failed && !waiting && <>
      <p role="status">学习卡 {view.index} / {view.count}</p>
      <MathSupportStudyCard card={view.card} />
    </>}
    {view?.phase === 'mathMonitorRest' && <p role="status">{view.interrupted ? '学习卡已结束。稍等片刻，再继续答题。'
      : '请安静休息片刻，接下来进入答题。'}</p>}
    {view?.phase === 'mathMonitorJudgment' && <>
      <p className="text-sm text-slate-600">第 {view.index} / {view.count} 题 · 规则 {view.ruleId}</p>
      <p className="text-lg font-medium">{view.prompt}</p>
      <div role="group" aria-label="把握程度" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {view.options.map(value => <button key={value} type="button" className="btn-secondary min-h-11 px-2"
          onClick={() => commit({ kind: 'judge', itemId: view.itemId, value })}>{value}%</button>)}
      </div>
      <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'skipJudgment', itemId: view.itemId })}>跳过把握判断</button>
    </>}
    {view?.phase === 'mathMonitorAnswer' && <>
      <p className="text-sm text-slate-600">{view.practice ? '把握程度练习' : '规则应用'} {view.index} / {view.count}</p>
      <p className="text-lg font-medium">{view.item.prompt}</p>
      <div role="group" aria-label="本题选项" className="grid gap-2">
        {view.item.choices.map(option => <button key={option.key} type="button" className="btn-secondary min-h-11 w-full text-left aria-pressed:bg-teal-50"
          aria-pressed={choice === option.key} onClick={() => setChoice(option.key)}>{option.text}</button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!choice} className="btn-primary min-h-11"
          onClick={() => choice && commit({ kind: 'answer', itemId: view.item.itemId, optionKey: choice })}>确认答案</button>
        {!view.practice && <button type="button" className="btn-secondary min-h-11"
          onClick={() => commit({ kind: 'skipAnswer', itemId: view.item.itemId })}>跳过答题</button>}
      </div>
    </>}
    {view?.phase === 'mathMonitorControl' && <>
      {view.step === 'instructions' && <button type="button" className="btn-primary min-h-11"
        onClick={() => commit({ kind: 'practice' })}>练习使用把握程度</button>}
      {view.step === 'practiceFeedback' && <>
        <p role="status">{view.correct ? '这道练习答对了。' : '这道练习没有答对。'}</p>
        <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'next' })}>继续</button>
      </>}
      {view.step === 'practiceReview' && <>
        <p>{view.ready ? '准备好了吗？学习卡会依次出现。' : '你可以再练习一次，或者先结束活动。'}</p>
        {view.ready ? <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'beginStudy' })}>开始看学习卡</button>
          : view.canRetry ? <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'repeatPractice' })}>再练习一次</button>
            : <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'cannotContinue' })}>结束练习</button>}
      </>}
      {view.step === 'paused' && <button type="button" className="btn-primary min-h-11"
        onClick={() => commit({ kind: 'resume' })}>继续作答</button>}
    </>}
    {view && !failed && <div className="flex flex-wrap gap-2">
      {(view.phase !== 'mathMonitorControl' || view.step !== 'paused') && view.phase !== 'mathMonitorRest' && !studying &&
        <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'pause' })}>休息一下</button>}
      <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'stop' })}>结束本活动</button>
    </div>}
  </fieldset>
}
