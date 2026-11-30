import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { LearningStepRequest, LearningStepResponse } from './LearningExperimentTask'
import type { SpecialtyAction, SpecialtyChoice, SpecialtyTask, SpecialtyView } from './specialty-types'

const names = { H01: '校园情绪理解与情境证据', G04: '新规则习得与结构迁移', G05: '数学结构发现与证明',
  G06: '科学假设与证据推理', G07: '创造性问题解决' } as const
const stageLabels = { PRE: '初始推断', DEMO: '规则讲解', GUIDED: '引导练习', NEAR: '单步应用',
  FAR: '连续两步应用', DELAY: '延迟回访' } as const
type Send = (action: SpecialtyAction) => void
type WithItem = Extract<SpecialtyView, { item: unknown }>

function Action({ children, run, disabled, secondary }: {
  children: ReactNode; run: () => void; disabled?: boolean; secondary?: boolean
}) {
  return <button type="button" className={(secondary ? 'btn-secondary' : 'btn-primary') + ' min-h-11'}
    disabled={disabled} onClick={run}>{children}</button>
}

function Choices({ options, submit, disabled, retry }: {
  options: { id: SpecialtyChoice; label: ReactNode }[]; submit: (id: SpecialtyChoice) => void; disabled: boolean; retry?: number
}) {
  const [selected, select] = useState<SpecialtyChoice | null>(null)
  useEffect(() => select(null), [retry])
  return <fieldset className="space-y-2" disabled={disabled}>
    <legend className="mb-2 font-medium">选择一个选项</legend>
    {options.map(({ id, label }) => <label key={id}
      className="flex min-h-11 cursor-pointer items-center gap-3 rounded border border-slate-400 bg-white p-2 has-[:checked]:bg-blue-50">
      <input type="radio" name="specialty-choice" checked={selected === id} onChange={() => select(id)} />
      <b>{id}</b>{label}
    </label>)}
    <Action disabled={!selected} run={() => selected && submit(selected)}>确认选项</Action>
  </fieldset>
}

function Timed({ view, busy, send, children }: { view: WithItem; busy: boolean; send: Send; children: (locked: boolean, elapsed: number) => ReactNode }) {
  const [hidden, setHidden] = useState(document.hidden)
  const [elapsed, setElapsed] = useState(0)
  const current = useRef(send)
  current.current = send
  const onTimeout = view.kind !== 'dynamicGuided'
  useEffect(() => {
    const start = performance.now()
    const ticks = setInterval(() => setElapsed(performance.now() - start), 200)
    const timer = onTimeout ? setTimeout(() => current.current({ kind: 'timeout' }), Math.max(0, view.timeLeftMs + 100)) : null
    const blur = () => { setHidden(true); current.current({ kind: 'focusLoss' }) }
    const change = () => { if (document.hidden) blur() }
    document.addEventListener('visibilitychange', change)
    window.addEventListener('blur', blur)
    if (document.hidden) blur()
    return () => {
      clearInterval(ticks)
      if (timer !== null) clearTimeout(timer)
      document.removeEventListener('visibilitychange', change)
      window.removeEventListener('blur', blur)
    }
  }, [view.timeLeftMs, view.item.id, onTimeout])
  if (hidden) return <p role="status">已隐藏作答内容，正在记录中断。</p>
  return <section className="space-y-4">
    <div className="flex flex-wrap justify-between gap-2 text-sm text-slate-700">
      <p>{'stage' in view && 'domain' in view ? stageLabels[view.stage] : view.kind === 'emotionItem' && view.practice ? '练习' : '正式作答'} {view.index} / {view.total}</p>
      <p role="timer" aria-label="本题剩余秒数">剩余 {Math.ceil(Math.max(0, view.timeLeftMs - elapsed) / 1000)} 秒</p>
    </div>
    <h3 className="text-lg font-semibold">{view.kind === 'emotionItem' ? view.item.question : view.item.stem}</h3>
    {children(busy || elapsed >= view.timeLeftMs, elapsed)}
    <Action disabled={busy} run={() => send({ kind: 'stop' })} secondary>结束本任务</Action>
  </section>
}

type Dynamic = Extract<SpecialtyView, { kind: 'dynamicObjective' | 'dynamicDemo' | 'dynamicGuided' }>
const symbols = ['○', '△', '□', '☆', '◇']
function DynamicContent({ view, locked, elapsed, send }: { view: Dynamic; locked: boolean; elapsed: number; send: Send }) {
  const { item } = view
  const renderValue = (value: number | number[]) => {
    const values = Array.isArray(value) ? value : [value]
    return <span className="inline-flex flex-wrap gap-2 font-semibold">
      {values.map((n, i) => <span className="rounded border border-slate-400 px-2 py-1" key={i}>
        {item.domain === 'S' && item.representation === 'tokens' ? symbols[n] : n}</span>)}
    </span>
  }
  return <>
    {item.mapping ? <ul aria-label="符号图例" className="flex flex-wrap gap-2">
      {item.mapping.map((label, i) => <li key={label} className="rounded bg-slate-100 px-2 py-1">{symbols[i]} {label} · {i}</li>)}
    </ul> : <p aria-label="数字钟">数字钟 0 → 1 → 2 → 3 → 4 → 5 → 6 → 0</p>}
    {item.examples && <ul aria-label="已知示例" className="space-y-2">{item.examples.map((example, i) =>
      <li key={i}>{renderValue(example.input)} <span aria-hidden>→</span> {renderValue(example.output)}</li>)}</ul>}
    <p>输入 {renderValue(item.input)}</p>
    {item.applications === 2 && <p>先运行一次，再依题意把第一次输出用于第二次运行。</p>}
    {view.kind === 'dynamicDemo' ? <>
      <p>{view.instruction}</p>
      <p>示例输出 {renderValue(view.solution)}</p>
      <Action disabled={locked || elapsed < view.notBeforeMs} run={() => send({ kind: 'next' })}>继续</Action>
    </> : <>
      {view.kind === 'dynamicGuided' && <>
        {view.lastWasCorrect !== null && <p role="status">{view.lastWasCorrect ? '这次答对了。' : '这次答案与规则不匹配。'}</p>}
        {view.hints.length > 0 && <ol className="list-decimal space-y-1 pl-5">{view.hints.map((hint, i) => <li key={i}>{hint}</li>)}</ol>}
      </>}
      {view.kind === 'dynamicGuided' && view.reviewing ? <>
        {view.solution !== null && <p>示例解答 {renderValue(view.solution)}</p>}
        <Action disabled={locked} run={() => send({ kind: 'next' })}>继续</Action>
      </> : <>
        <Choices options={item.options.map(option => ({ id: option.id, label: renderValue(option.value) }))}
          retry={view.kind === 'dynamicGuided' ? view.tries : undefined} disabled={locked}
          submit={choice => send({ kind: 'answer', itemId: item.id, choice })} />
        <div className="flex flex-wrap gap-2">
          {view.kind === 'dynamicGuided' && <Action disabled={locked || view.hints.length >= 3} secondary run={() => send({ kind: 'hint' })}>
            看下一条提示
          </Action>}
          <Action disabled={locked} secondary run={() => send({ kind: 'skip' })}>不知道，跳过</Action>
        </div>
      </>}
    </>}
  </>
}

function ScienceContent({ view, locked, send }: { view: Extract<SpecialtyView, { kind: 'scienceItem' }>; locked: boolean; send: Send }) {
  const { item } = view
  const options = item.stage === 'DESIGN' ? item.options.map(({ id, value }) => ({ id, label:
    <table className="w-full border-collapse text-left text-sm">
      <caption className="sr-only">选项 {id} 的两组实验条件</caption>
      <thead><tr><th scope="col">组别</th>{item.stimulus.factors.map(factor => <th className="px-2" key={factor} scope="col">{factor}</th>)}</tr></thead>
      <tbody>{value.map((row, i) => <tr key={i}>
        <th scope="row">{i === 0 ? '第一组' : '第二组'}</th>
        {row.map((level, j) => <td className="px-2" key={j}>{item.stimulus.levels[level]}</td>)}
      </tr>)}</tbody>
    </table>,
  })) : item.options.map(({ id, value }) => ({ id, label: <span>{value}</span> }))
  return <>
    {item.stage === 'EVIDENCE' && <table className="text-left">
      <caption>本次实验数据</caption>
      <thead><tr><th scope="col">组别</th><th scope="col" className="px-3">平均数</th><th scope="col">样本数</th></tr></thead>
      <tbody>{item.stimulus.means.map((value, index) => <tr key={index}>
        <th scope="row">{index === 0 ? '低水平组' : '高水平组'}</th>
        <td className="px-3">{value}</td><td>{item.stimulus.n[index]}</td>
      </tr>)}</tbody>
    </table>}
    <Choices options={options} disabled={locked} submit={choice => send({ kind: 'answer', itemId: item.id, choice })} />
    <Action disabled={locked} run={() => send({ kind: 'skip' })} secondary>跳过</Action>
  </>
}

function EmotionContent({ view, locked, send }: { view: Extract<SpecialtyView, { kind: 'emotionItem' }>; locked: boolean; send: Send }) {
  const { item } = view
  return <>
    <p className="rounded-lg border border-slate-300 bg-white p-3">{item.scene}</p>
    <Choices options={item.options.map(option => ({ id: option.id, label: option.value }))} disabled={locked}
      submit={choice => send({ kind: 'answer', itemId: item.id, choice })} />
    <div className="flex flex-wrap gap-2">
      <Action disabled={locked} run={() => send({ kind: 'skip' })} secondary>不确定，跳过</Action>
      <Action disabled={locked} run={() => send({ kind: 'ambiguous' })} secondary>情境不清楚，跳过</Action>
    </div>
  </>
}

function WorkContent({ view, locked, send }: { view: Extract<SpecialtyView, { kind: 'workItem' }>; locked: boolean; send: Send }) {
  const [text, setText] = useState('')
  const [ideas, setIdeas] = useState([''])
  const item = view.item
  const content = item.stage === 'DIVERGE' ? { ideas: ideas.filter(idea => idea.trim()) } : { text }
  return <>
    <p>请勿填写姓名、学号、联系方式或其他可识别的信息。</p>
    {item.stage === 'DIVERGE' ? <fieldset disabled={locked} className="space-y-2">
      <legend>逐条填写你的想法</legend>
      {ideas.map((value, i) => <label className="block" key={i}>想法 {i + 1}
        <input className="block w-full rounded border border-slate-400 p-2" value={value} maxLength={item.stimulus.maxCharsPerIdea}
          onChange={event => setIdeas(current => current.map((idea, j) => j === i ? event.target.value : idea))} />
      </label>)}
      <Action disabled={ideas.length >= item.stimulus.maxIdeas} run={() => setIdeas([...ideas, ''])} secondary>增加一条</Action>
    </fieldset> : <label className="block">作答文本
      <textarea className="block min-h-36 w-full rounded border border-slate-400 p-2" maxLength={item.stimulus.maxChars}
        value={text} disabled={locked} onChange={event => setText(event.target.value)} />
      <span className="text-sm text-slate-600">{text.length} / {item.stimulus.maxChars} 字符</span>
    </label>}
    <div className="flex flex-wrap gap-2">
      <Action disabled={locked || (item.stage === 'DIVERGE' ? !ideas.some(idea => idea.trim()) : !text.trim())}
        run={() => send({ kind: 'submitWork', itemId: item.id, response: content })}>确认并锁定作品</Action>
      <Action disabled={locked} run={() => send({ kind: 'skip' })} secondary>跳过</Action>
    </div>
  </>
}

type Control = Extract<SpecialtyView, { kind: 'dynamicControl' | 'scienceControl' | 'workControl' | 'emotionControl' }>
function ControlScreen({ view, busy, send }: { view: Control; busy: boolean; send: Send }) {
  if (view.kind === 'emotionControl') {
    const message = view.phase === 'ready' ? '两道练习都已通过。请根据每个情境里的文字证据选择。'
      : view.phase === 'retry' ? '请完整再练习一次。' : view.phase === 'paused' ? '已暂停，可以继续。'
        : view.correct ? '这次选择符合题意。' : '我们只能根据题目给出的信息判断；有时无法知道别人真正的感受。'
    return <section className="space-y-3">
      <p role="status">{message}</p>
      <div className="flex flex-wrap gap-2">
        <Action disabled={busy} run={() => send({ kind: 'next' })}>{view.phase === 'ready' ? '开始正式作答' : '继续'}</Action>
        <Action disabled={busy} run={() => send({ kind: 'stop' })} secondary>结束本任务</Action>
      </div>
    </section>
  }
  if (view.kind === 'dynamicControl') {
    const practice = view.screen === 'practice'
    return <section className="space-y-3">
      <h3 className="font-semibold">{view.screen === 'transition' ? stageLabels[view.stage] : '独立示范'}</h3>
      {practice ? <p>另一台机器中，1 → 2、2 → 3。请想一想，如果输入是 3，输出会是 2、3、4、还是 5？</p>
        : view.screen === 'practiceReview' ? <p>这台示范机器按加 1 运行，所以 3 → 4。接下来的正式机器遵循另一套规则。</p>
          : <p>{view.stage === 'FAR' ? '同一规则连续运行两次。每题可选择不知道。'
            : '按当前页面的说明作答。你可以随时结束任务。'}</p>}
      <div className="flex flex-wrap gap-2">
        <Action disabled={busy} run={() => send({ kind: practice ? 'practiceDone' : 'next' })}>
          {practice ? '查看示范答案' : '继续'}
        </Action>
        <Action disabled={busy} run={() => send({ kind: 'stop' })} secondary>结束本任务</Action>
      </div>
    </section>
  }
  if (view.kind === 'scienceControl' && view.phase === 'practice') {
    const first = view.practiceIndex === 0
    const options = first ? ['光', '水', '土'] : ['任何环境都有效', '本次后组均值较大']
    return <section className="space-y-3">
      <h3 className="font-semibold">独立练习 {view.practiceIndex + 1} / 2</h3>
      <p>{first ? '按光、水、土排列，第一组为 [0, 0, 0]，第二组为 [1, 0, 0]。只改变了哪个条件？'
        : '两组均值分别为 10 和 14。只根据这两组数据，可以怎样描述本次证据？'}</p>
      <Choices options={options.map((label, i) => ({ id: (['A', 'B', 'C'] as const)[i], label }))} disabled={busy}
        submit={option => { if (option !== 'D') send({ kind: 'practice', option }) }} />
      <Action disabled={busy} run={() => send({ kind: 'stop' })} secondary>结束本任务</Action>
    </section>
  }
  if (view.kind === 'workControl' && view.phase === 'guide') {
    return <section className="space-y-3">
      <h3 className="font-semibold">与主试确认操作</h3>
      {view.task === 'G05' ? <>
        <p>例一：2 + 3 = 5。请写出为什么 5 大于 3。</p>
        <p>例二：要反驳“任意正整数都是偶数”，可以举 1，并说明 1 是正整数但不是偶数。</p>
        <p>请写出推理过程。可以输入文字，也可由主试转录已去标识的手写作答。</p>
      </> : <>
        <p>生成练习：纸片可以折成标签。 “写字纸”和“写纸条”在这个例子里只保留一条。</p>
        <p>修订练习：可以把通知变成按次序发放的标记，并试行记录等待时间。</p>
        <p>设计练习：可以用文字说明原本想用图呈现的两种设计。</p>
      </>}
      <div className="flex flex-wrap gap-2">
        <Action disabled={busy} run={() => send({ kind: 'confirmUnderstanding' })}>主试确认已理解，开始</Action>
        <Action disabled={busy} run={() => send({ kind: 'stop' })} secondary>结束本任务</Action>
      </div>
    </section>
  }
  const review = view.kind === 'scienceControl' && view.phase === 'practiceReview'
  const paused = view.phase === 'paused'
  const ready = view.phase === 'ready'
  const message = review ? view.practicedCorrect ? '练习已答对。' : view.retry
    ? '本轮练习未通过，可以结束。' : '这次未通过，可以再练习一次。'
    : paused ? '已暂停，可以继续作答。'
      : ready ? '两个练习都已通过。正式题先选再确认，可跳过。'
        : '已经锁定 ' + view.recorded + ' / ' + view.total + ' 道题的记录。'
  return <section className="space-y-3">
    <p role="status">{message}</p>
    <div className="flex flex-wrap gap-2">
      <Action disabled={busy} run={() => send({ kind: 'next' })}>
        {ready ? '开始正式作答' : paused || review ? '继续' : '下一题'}
      </Action>
      {view.phase === 'between' && <Action disabled={busy} run={() => send({ kind: 'pause' })} secondary>暂停</Action>}
      <Action disabled={busy} run={() => send({ kind: 'stop' })} secondary>结束本任务</Action>
    </div>
  </section>
}

export function SpecialtyPilotTask({ task, initialRevision, advance, onLocked }: {
  task: SpecialtyTask
  initialRevision: number
  advance: (action: LearningStepRequest['action'], revision: number) => Promise<LearningStepResponse>
  onLocked: () => Promise<void>
}) {
  const revision = useRef(initialRevision)
  const inFlight = useRef(false)
  const [view, setView] = useState<SpecialtyView | null>(null)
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
      } else if (result.view && 'kind' in result.view) setView(result.view)
      else throw new Error('缺少专项测验步骤')
    } catch {
      setView(null)
      setFailed(true)
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  if (failed) return <p role="alert">{task === 'G04'
    ? '当前步骤未确认。若这是回访，请与学校核对原访次和 20–36 小时时间窗。' : '当前步骤未确认，请核对分配并刷新页面。'}</p>
  if (!view) return <section className="space-y-3">
    <h3 className="font-semibold">{names[task]}</h3>
    <p>{task === 'H01'
      ? '先完成两道练习。读完校园短情境，根据文字选择。你可以跳过或随时结束，无需填写自己的经历。'
      : '按页面说明完成指定环节。你可以跳过题目或随时结束。'}</p>
    <Action disabled={busy} run={() => void call({ type: 'start' })}>查看本次环节</Action>
  </section>
  const send: Send = command => void call({ type: 'commit', command })
  if (!('item' in view)) return <ControlScreen view={view} busy={busy} send={send} />
  return <Timed key={view.item.id} view={view} busy={busy} send={send}>
    {(locked, elapsed) => view.kind === 'emotionItem'
      ? <EmotionContent view={view} locked={locked} send={send} />
      : view.kind === 'workItem' ? <WorkContent view={view} locked={locked} send={send} />
      : view.kind === 'scienceItem' ? <ScienceContent view={view} locked={locked} send={send} />
        : <DynamicContent view={view} locked={locked} elapsed={elapsed} send={send} />}
  </Timed>
}
