import { useEffect, useRef, useState } from 'react'
import type { LearningStepRequest, LearningStepResponse } from './LearningExperimentTask'
import {
  ActorOrder, LogicStimulus, MatrixGrid, ReasoningOptionArt, RotationAxis, RotationDemo,
  RotationDirections, VoxelView,
} from './reasoning-stimuli'
import type { ReasoningAction, ReasoningChoice, ReasoningItem, ReasoningTask, ReasoningView } from './reasoning-types'

const titles = { G01: '补全图形矩阵', G02: '按条件排列角色', G03: '辨认旋转后的图形' } as const
const practiceFeedback = { correct: '答对了。', incorrect: '这次选项不符合题意。', skipped: '已跳过此题。', timed: '此题作答时间结束。' }
const controlLabels = {
  practiceFeedback: '继续练习',
  retryPractice: '再练习一次',
  ready: '开始正式作答',
  between: '下一题',
  paused: '继续正式作答',
  practiceInterruption: '继续练习',
} as const

const matrixExample: Extract<ReasoningItem, { task: 'G01' }>['cells'] = [
  [[0, 0, 1, 0], [0, 1, 1, 0], [0, 2, 1, 0]],
  [[1, 0, 1, 0], [1, 1, 1, 0], [1, 2, 1, 0]],
  [[2, 0, 1, 0], [2, 1, 1, 0], null],
]
function Instructions({ task, disabled, start }: { task: ReasoningTask; disabled: boolean; start: () => void }) {
  return <section className="space-y-4" aria-label="测验说明与示范">
    <h3 className="text-lg font-semibold">{titles[task]}</h3>
    {task === 'G01' ? <>
      <p>观察横行和竖列里的形状、数量、整体位置和标记。选出适合问号位置的图。</p>
      <MatrixGrid cells={matrixExample} />
      <p>这个示范每行形状相同，向右多一个图形。问号处应是三个空心方形。</p>
    </> : task === 'G02' ? <>
      <p>角色从左到右各出现一次。阅读所有条件，再选择能同时满足它们的完整排列。</p>
      <p>示范条件是“小青紧挨着小禾且在左边”和“小禾在小林左边”。</p>
      <ActorOrder actors={['小青', '小禾', '小林']} />
    </> : <>
      <p>按题目指定的轴和方向想象旋转。转完后可以整体平移。请保持图形的朝向和左右关系。</p>
      <RotationDemo />
    </>}
    <p>有 4 道练习，答对至少 3 道后进入正式作答。先选再确认，确认前可以改选。每题可跳过，随时可以结束。用时不计入分数。</p>
    <p>正式每题最多 {task === 'G01' ? 60 : 90} 秒。可在两题之间暂停。</p>
    <button type="button" className="btn-primary min-h-11" disabled={disabled} onClick={start}>开始练习</button>
  </section>
}

type Send = (command: ReasoningAction) => void
function ItemScreen({ view, busy, send }: { view: Extract<ReasoningView, { phase: 'reasoningItem' }>; busy: boolean; send: Send }) {
  const { item } = view
  const [selected, select] = useState<ReasoningChoice | null>(null)
  const [auxiliary, setAuxiliary] = useState<'iso' | 'front' | 'top' | 'side'>('iso')
  const [hidden, setHidden] = useState(document.hidden)
  const [left, setLeft] = useState(view.timeLeftMs)
  const command = useRef(send)
  command.current = send

  useEffect(() => {
    const start = performance.now()
    const deadline = setTimeout(() => command.current({ kind: 'timeout' }), Math.max(0, view.timeLeftMs + 100))
    const countdown = setInterval(() => setLeft(Math.max(0, view.timeLeftMs - (performance.now() - start))), 250)
    const hide = () => {
      setHidden(true)
      command.current({ kind: 'focusLoss' })
    }
    const onVisibility = () => { if (document.hidden) hide() }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', hide)
    if (document.hidden) hide()
    return () => {
      clearTimeout(deadline)
      clearInterval(countdown)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', hide)
    }
  }, [view.timeLeftMs])

  if (hidden) return <p role="status">作答画面已暂停。正在锁定本题的中断记录。</p>
  return <section className="space-y-4">
    <div className="flex flex-wrap justify-between gap-2 text-sm text-slate-700">
      <p>{view.practice ? '练习' : '正式'} {view.index} / {view.total}</p>
      <p role="timer" aria-label="本题剩余秒数">剩余 {Math.ceil(left / 1000)} 秒</p>
    </div>
    <h3 className="text-lg font-semibold">{item.title}</h3>
    {item.task === 'G01' ? <MatrixGrid cells={item.cells} /> : item.task === 'G02' ? <LogicStimulus item={item} /> : <>
      <RotationAxis axis={item.axis} turns={item.quarterTurnsCCWRightHand} />
      <RotationDirections direction={auxiliary} change={setAuxiliary} />
      <div className="flex flex-wrap gap-2">
        <VoxelView voxels={item.voxels} direction="iso" label="原图" />
        {auxiliary !== 'iso' && <VoxelView voxels={item.voxels} direction={auxiliary} label="原图" />}
      </div>
    </>}
    <fieldset className="space-y-2" disabled={busy || left <= 0}>
      <legend className="mb-2 font-medium">选择一个选项</legend>
      <div className={item.task === 'G01' ? 'grid w-fit grid-cols-2 gap-2 sm:grid-cols-4' : 'grid gap-2 lg:grid-cols-2'}>
        {item.options.map(({ id }) =>
          <label key={id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-400 bg-white p-2 has-[:checked]:border-blue-800 has-[:checked]:bg-blue-50">
            <input type="radio" name="reasoning-choice" aria-label={'选项 ' + id} checked={selected === id} onChange={() => select(id)} />
            <span className="font-semibold">{id}</span>
            <ReasoningOptionArt item={item} id={id} auxiliary={auxiliary} />
          </label>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary min-h-11" disabled={!selected} onClick={() => selected
          && send({ kind: 'answer', itemId: item.id, choice: selected })}>确认选项</button>
        <button type="button" className="btn-secondary min-h-11" onClick={() => send({ kind: 'skip' })}>跳过</button>
        <button type="button" className="btn-secondary min-h-11" onClick={() => send({ kind: 'stop' })}>结束本任务</button>
      </div>
    </fieldset>
  </section>
}

function ControlScreen({ view, busy, send }: { view: Extract<ReasoningView, { phase: 'reasoningControl' }>; busy: boolean; send: Send }) {
  const { step } = view
  const descriptions = {
    practiceFeedback: view.practiceFeedback ? practiceFeedback[view.practiceFeedback] : '',
    retryPractice: '这轮练习未达到 3 道正确。可以再完整练习一次。',
    ready: `练习已通过。正式共有 ${view.total} 道题，作答上限为 ${view.total} 分钟。正式题提交后不会显示正误。`,
    between: `已锁定 ${view.answered} / ${view.total} 道题的记录。`,
    paused: '当前已暂停。准备好后可以继续。',
    practiceInterruption: '练习因离开作答画面暂停。准备好后可以继续。',
  }
  return <section className="space-y-3">
    <p role="status">{descriptions[step]}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-primary min-h-11" disabled={busy}
        onClick={() => send({ kind: step === 'ready' ? 'beginFormal' : 'continue' })}>{controlLabels[step]}</button>
      {step === 'between' && <button type="button" className="btn-secondary min-h-11" disabled={busy}
        onClick={() => send({ kind: 'pause' })}>暂停</button>}
      <button type="button" className="btn-secondary min-h-11" disabled={busy} onClick={() => send({ kind: 'stop' })}>结束本任务</button>
    </div>
  </section>
}

export function ReasoningPilotTask({ task, initialRevision, advance, onLocked }: {
  task: ReasoningTask
  initialRevision: number
  advance: (action: LearningStepRequest['action'], revision: number) => Promise<LearningStepResponse>
  onLocked: () => Promise<void>
}) {
  const revision = useRef(initialRevision)
  const inFlight = useRef(false)
  const [view, setView] = useState<ReasoningView | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function call(action: LearningStepRequest['action']) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      const result = await advance(action, revision.current)
      revision.current = result.revision
      if (result.status === 'LOCKED') {
        setView(null)
        await onLocked()
      } else if (result.view && 'phase' in result.view && (result.view.phase === 'reasoningItem' || result.view.phase === 'reasoningControl')) setView(result.view)
      else throw new Error('缺少推理任务步骤')
    } catch {
      setView(null)
      setFailed(true)
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }
  const send: Send = command => void call({ type: 'commit', command })
  if (failed) return <p role="alert">步骤未确认。请刷新本页，系统会保留已记录的作答并锁定中断状态。</p>
  if (!view) return <Instructions task={task} disabled={busy} start={() => void call({ type: 'start' })} />
  if (view.phase === 'reasoningControl') return <ControlScreen view={view} busy={busy} send={send} />
  return <ItemScreen key={view.item.id} view={view} busy={busy} send={send} />
}
