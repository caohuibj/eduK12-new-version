import { useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import { CognitiveTaskIntro, CognitiveTaskTransition, CognitivePracticeResult } from '../shared/CognitiveTaskPresentation'
import { CognitivePracticeReview, type PracticeReview } from '../shared/CognitivePracticeReview'
import { ChoiceTrial, Shape, type Observation } from './ChoiceTrial'
import { formalPlan, practicePlan, minimumRtMs, icons, responseKeys } from './protocol'

type View = 'intro'|'practice'|'feedback'|'result'|'formal'|'saving'|'retry'|'submitting'|'retry-final'|'paused'
export function ChoiceTask({taskContext, trialIndex, onTrialComplete, onTaskComplete}: CognitiveTaskProps) {
  const total = Number(taskContext.config.totalTrials)
  const keyboardOnly = taskContext.requiredInput === 'KEYBOARD'
  const plan = useMemo(() => formalPlan(taskContext.randomSeed,total), [taskContext.randomSeed,total])
  const [view,setView] = useState<View>('intro')
  const [round,setRound] = useState(0), [practiceIndex,setPracticeIndex] = useState(0)
  const [hits,setHits] = useState(0), [feedback,setFeedback] = useState<PracticeReview | null>(null)
  const [block,setBlock] = useState(-1)
  const practice = useMemo(() => practicePlan(taskContext.randomSeed,round), [taskContext.randomSeed,round])
  const pending = useRef<{index:number; observation:Observation} | null>(null)
  const saving = useRef(false), accepted = useRef(-1)
  async function finalize() {
    setView('submitting')
    try { await onTaskComplete?.() } catch { setView('retry-final') }
  }
  async function save() {
    const row = pending.current
    if (!row || saving.current) return
    saving.current = true
    setView('saving')
    try {
      if (await onTrialComplete({...row.observation}) === false) { setView('retry'); return }
      accepted.current = row.index
      pending.current = null
      if (row.index + 1 === total) await finalize()
      else setView(row.observation.interrupted ? 'paused' : 'formal')
    } catch { setView('retry') } finally { saving.current = false }
  }
  if (view === 'intro') return <CognitiveTaskIntro title="二选／四选反应时"
    description="等中央十字变成图形，再选择与它对应的位置。二选只出现圆形或菱形；四选还会出现三角形和正方形。请尽量又准又快。"
    hint={<>{keyboardOnly ? '本次请用键盘 D、F、J、K 回答。' : '按对应字母键或轻触图形按钮。整次请保持同一种输入方式。'} 二选使用两端的D和K。练习共8题，至少答对7题；练习每题4秒。正式共{total}题，分4组，每组前可以休息，图形出现后2秒内作答，漏答将自动继续。</>}
    example={<div><div className="choice-rt-legend">{responseKeys.map(key => <span key={key}><Shape code={key}/> {icons[key]} → {key}</span>)}</div>
      <p>例如，中央出现菱形就选择最右侧的 K。在十字出现时先等待。</p></div>}
    onAction={() => { setPracticeIndex(0); setHits(0); setView('practice') }}/>
  if (view === 'feedback' && feedback) return <CognitivePracticeReview feedback={feedback} completed={practiceIndex + 1} total={practice.length}
    onContinue={() => { if (practiceIndex + 1 === practice.length) setView('result'); else { setPracticeIndex(i => i + 1); setView('practice') } }}/>
  if (view === 'result') {
    if (round === 2 && hits < 7) return <section aria-label="练习结束"><h2>本次停在练习阶段</h2><p>请与组织者确认是否看清四种形状、了解键位，然后另行尝试。</p></section>
    return <CognitivePracticeResult correct={hits} total={practice.length} passed={hits >= 7}
      detail={hits >= 7 ? '正式组开始前会提示可选图形。正式作答没有逐题反馈。' : '再看看形状与按键的图例，从二选练起。'}
      onContinue={() => setView('formal')} onRetry={() => { setRound(r => r + 1); setView('intro') }}/>
  }
  if (view === 'retry') return <CognitiveTaskTransition title="本题尚未保存" description="本次选择和用时已保留。" actionLabel="重试保存" onAction={() => { void save() }}/>
  if (view === 'retry-final') return <CognitiveTaskTransition title="提交尚未确认" description="正式记录已保存。" actionLabel="重试提交" onAction={() => { void finalize() }}/>
  if (view === 'paused') return <CognitiveTaskTransition title="上一题受到中断" description="该题已记录。回到当前窗口、准备好后继续。" actionLabel="继续测验" onAction={() => setView('formal')}/>
  if (view === 'saving' || view === 'submitting' || (view === 'formal' && (trialIndex >= total || trialIndex <= accepted.current))) {
    return <p role="status">{view === 'submitting' ? '正在提交正式记录…' : '正在保存作答…'}</p>
  }
  const isPractice = view === 'practice'
  const index = isPractice ? practiceIndex : trialIndex
  const stimulus = isPractice ? practice[index] : plan[index]
  const currentBlock = Math.floor(index / (total / 4))
  if (!isPractice && block < currentBlock) return <CognitiveTaskTransition title={'第' + (currentBlock + 1) + '组 · ' + stimulus.condition + '选'}
    description={stimulus.condition === 2 ? '本组只会出现圆形D、菱形K。准备好后开始。' : '本组可能出现圆形D、三角形F、正方形J和菱形K。准备好后开始。'}
    actionLabel="开始本组" onAction={() => setBlock(currentBlock)}/>
  const finish = (row: Observation) => {
    if (!isPractice) { pending.current = {index, observation:row}; void save(); return }
    const early = row.premature || (row.answer !== null && row.answer.atMs - row.targetAtMs < minimumRtMs)
    const correct = !early && !row.interrupted && row.answer?.key === row.target
    setHits(n => n + Number(correct))
    setFeedback({correct, expected:icons[row.target] + ' → ' + row.target,
      actual:row.answer ? icons[row.answer.key] + ' ' + row.answer.key : '没有选择',
      explanation:row.interrupted ? '这一题遇到了窗口中断。请保持页面可见。' : early ? '十字出现时请等待，等目标亮起再选。' :
        !row.answer ? '请在图形出现后、规定时间内选择。' : '刚才的图形是' + icons[row.target] + '，对应 ' + row.target + '。'})
    setView('feedback')
  }
  return <CognitiveFocusStage ariaLabel={isPractice ? '形状选择练习' : '形状选择正式作答'} progress={{completed:index,total:isPractice ? practice.length : total}}>
    <ChoiceTrial key={(isPractice ? 'p' : 'f') + index} stimulus={stimulus} practice={isPractice} keyboardOnly={keyboardOnly} onFinish={finish}/>
  </CognitiveFocusStage>
}
