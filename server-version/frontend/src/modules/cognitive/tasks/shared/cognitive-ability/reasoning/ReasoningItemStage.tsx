import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import type { AppliedTile, ReasoningAssetResolver, ReasoningItemView, ReasoningObservation } from './types'
import { BalanceSide, ConstructionEditor, GridShape, ReasoningImage, propositionLabel } from './visuals'

const titles: Record<ReasoningItemView['taskId'], string> = {
  T01: '概念概括', T02: '表达性词汇', T03: '一般事实知识', T04: '实际情境解释', T05: '空间构造',
  T06: '视觉组合', T07: '矩阵规则推理', T08: '图形平衡', T09: '图形概念归类', T10: '听觉心算', T11: '集合关系推理',
}

const logicChoices = [
  { id: 'TRUE', label: '必然成立' }, { id: 'FALSE', label: '必然不成立' }, { id: 'UNDETERMINED', label: '无法确定' },
]

function ChoiceGroup({ label, choices, chosen, choose }: {
  label: string
  choices: readonly { id: string; label: string; content?: ReactNode }[]
  chosen: string
  choose: (id: string) => void
}) {
  const name = useId()
  return <fieldset className="min-w-0">
    <legend className="mb-2 font-medium">{label}</legend>
    <div className="grid gap-2 sm:grid-cols-2">
      {choices.map(choice => <label key={choice.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded border border-slate-300 p-3 focus-within:ring-2">
        <input type="radio" name={name} checked={chosen === choice.id} onChange={() => choose(choice.id)} value={choice.id} />
        <span className="flex min-w-0 flex-wrap items-center gap-2">{choice.label}{choice.content}</span>
      </label>)}
    </div>
  </fieldset>
}

function requiredAssets(item: ReasoningItemView) {
  switch (item.taskId) {
    case 'T02':
    case 'T04': return item.imageAssetId ? [item.imageAssetId] : []
    case 'T05': return [item.targetAssetId, ...item.tiles.map(tile => tile.assetId)]
    case 'T07': return [item.matrixAssetId, ...item.options.map(option => option.assetId)]
    case 'T09': return item.rows.flat().map(option => option.assetId)
    case 'T10': return [item.audioAssetId]
    default: return []
  }
}

type Props = {
  item: ReasoningItemView
  assessorMode: 'SELF' | 'EXAMINER' | 'DEMONSTRATION'
  resolveAsset: ReasoningAssetResolver
  practice?: boolean
  onAudioEvent?: (type: 'audio-start' | 'audio-end', itemId: string) => Promise<boolean>
  onObserve: (observation: ReasoningObservation, demonstratedUnderstanding?: boolean) => Promise<boolean | void>
}

type Answer = Extract<ReasoningObservation, { status: 'ANSWER' }>['answer']
type Omission = Extract<ReasoningObservation, { status: 'MISSING' }>['reason']

function Item({ item, assessorMode, resolveAsset, practice, onAudioEvent, onObserve }: Props) {
  const heading = useId()
  const responseInput = useId()
  const presentedAt = useRef(performance.now())
  const inFlight = useRef(false)
  const audio = useRef<HTMLAudioElement>(null)
  const played = useRef(0)
  const audioPlaying = useRef(false)
  const pendingAudioStart = useRef<Promise<boolean>>(Promise.resolve(true))
  const audioReceiptAt = useRef(0)
  const [response, setResponse] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [grid, setGrid] = useState<(AppliedTile | null)[]>(() =>
    item.taskId === 'T05' ? Array.from({ length: item.size ** 2 }, () => null) : [],
  )
  const [construction, setConstruction] = useState({ moves: 0, undos: 0 })
  const [repeated, setRepeated] = useState(false)
  const [soundState, setSoundState] = useState<'ready' | 'playing' | 'played'>('ready')
  const [softTimeReached, setSoftTimeReached] = useState(false)
  const [interrupted, markInterrupted] = useState(false)
  const [understood, setUnderstood] = useState<boolean>()
  const [pending, setPending] = useState<{ observation: ReasoningObservation; understanding?: boolean } | null>(null)
  const [saving, setSaving] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const technical = interrupted || requiredAssets(item).some(asset => !resolveAsset(asset)?.src)
  const assets = { resolveAsset, onUnavailable: () => markInterrupted(true) }

  useEffect(() => {
    function hide() {
      if (!document.hidden) return
      audioPlaying.current = false
      audio.current?.pause()
      markInterrupted(true)
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      audioPlaying.current = false
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])

  const softTimeSeconds = item.taskId === 'T10' ? item.softTimeSeconds : null
  useEffect(() => {
    if (softTimeSeconds === null || soundState !== 'played' || submitted || technical) return
    const timer = window.setTimeout(() => setSoftTimeReached(true), softTimeSeconds * 1000)
    return () => window.clearTimeout(timer)
  }, [softTimeSeconds, soundState, submitted, technical])

  async function completeAudio() {
    if (!audioPlaying.current) return
    // Keep the controls disabled until the same item's playback ends in the checkpoint.
    if (!await pendingAudioStart.current || !audioPlaying.current) return
    if (onAudioEvent) {
      const clipMs = Math.ceil((audio.current?.duration ?? 0) * 1000)
      // Waiting from the start acknowledgement avoids rejecting a genuine ended event when network latency changes.
      const wait = audioReceiptAt.current + clipMs - performance.now()
      if (Number.isFinite(wait) && wait > 0) await new Promise<void>(resolve => window.setTimeout(resolve, Math.ceil(wait)))
      if (!audioPlaying.current) return
      if (!await onAudioEvent('audio-end', item.itemId)) {
        audioPlaying.current = false
        markInterrupted(true)
        return
      }
    }
    if (!audioPlaying.current) return
    audioPlaying.current = false
    presentedAt.current = performance.now()
    setSoundState('played')
  }

  async function play() {
    const player = audio.current
    if (!player || played.current >= 2 || audioPlaying.current || technical) return
    audioPlaying.current = true
    played.current++
    setRepeated(played.current > 1)
    setSoundState('playing')
    setSoftTimeReached(false)
    try {
      player.currentTime = 0
      // Start browser playback within the click gesture for Mobile Safari.
      pendingAudioStart.current = onAudioEvent ? onAudioEvent('audio-start', item.itemId).then(accepted => {
        audioReceiptAt.current = performance.now()
        return accepted
      }).catch(() => false) : Promise.resolve(true)
      const [, accepted] = await Promise.all([player.play(), pendingAudioStart.current])
      if (!accepted) throw new Error('启动播放未确认')
    } catch {
      player.pause()
      audioPlaying.current = false
      markInterrupted(true)
    }
  }

  const observation = () => ({
    itemId: item.itemId, durationMs: Math.max(0, Math.round(performance.now() - presentedAt.current)), repeated,
    ...(item.taskId === 'T05' && { construction }),
  })

  async function save(next: ReasoningObservation, understanding?: boolean) {
    if (inFlight.current || submitted) return
    inFlight.current = true
    setPending({ observation: next, understanding })
    setSaving(true)
    try {
      const accepted = understanding === undefined ? await onObserve(next) : await onObserve(next, understanding)
      if (accepted !== false) {
        setSubmitted(true)
        setPending(null)
      }
    } catch {
      // Keep the same observation, including its original timestamp, for the retry.
    } finally {
      setSaving(false)
      inFlight.current = false
    }
  }

  function omit(reason: Omission) {
    void save({ ...observation(), status: 'MISSING', reason })
  }

  const examiner = assessorMode !== 'SELF'
  const recordPracticeUnderstanding = practice && examiner && ['T01', 'T02', 'T03', 'T04'].includes(item.taskId)
  let content: ReactNode
  let answer: Answer | null
  switch (item.taskId) {
    case 'T01':
    case 'T02':
    case 'T03':
    case 'T04': {
      const image = 'imageAssetId' in item ? item.imageAssetId : undefined
      content = <>
        {image && <ReasoningImage {...assets} assetId={image} label="题目图示" className="mx-auto max-h-48 w-auto" />}
        {examiner && <>
          <label className="block" htmlFor={responseInput}>原样记录口头回答</label>
          <textarea id={responseInput} className="w-full rounded border border-slate-400 p-2" rows={4} maxLength={2000}
            value={response} onChange={event => setResponse(event.target.value)} />
          {item.taskId !== 'T04' && <button type="button" className="btn-secondary min-h-11" disabled={repeated}
            onClick={() => setRepeated(true)}>{repeated ? '已记录一次中性提示' : '记录一次中性提示'}</button>}
        </>}
      </>
      answer = examiner && response.trim() ? response : null
      break
    }
    case 'T05':
      content = <ConstructionEditor {...assets} item={item} value={grid} onChange={(next, action) => {
        setGrid(next)
        if (action !== 'EDIT') setConstruction(previous => ({
          moves: previous.moves + Number(action === 'MOVE'), undos: previous.undos + Number(action === 'UNDO'),
        }))
      }} />
      answer = grid.some(Boolean) ? grid : null
      break
    case 'T06':
      content = <>
        <GridShape cells={item.target} label="目标形状" />
        <fieldset className="min-w-0">
          <legend>选择 {item.selectCount} 个图形</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {item.parts.map((part, index) => <label key={part.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded border p-2">
              <input type="checkbox" checked={chosen.includes(part.id)} disabled={!chosen.includes(part.id) && chosen.length >= item.selectCount}
                onChange={() => setChosen(current => current.includes(part.id) ? current.filter(id => id !== part.id) : [...current, part.id])} />
              <span className="min-w-0"><span>图形 {index + 1}</span><GridShape cells={part.cells} label={'图形 ' + (index + 1)} /></span>
            </label>)}
          </div>
        </fieldset>
      </>
      answer = chosen.length === item.selectCount ? chosen : null
      break
    case 'T07':
      content = <>
        <ReasoningImage {...assets} assetId={item.matrixAssetId} label="矩阵题图" className="mx-auto max-h-64 w-auto" />
        <ChoiceGroup label="选择缺失的图形" choices={item.options.map((option, index) => ({
          id: option.id, label: '选项 ' + (index + 1),
          content: <ReasoningImage {...assets} assetId={option.assetId} label="" className="h-14 w-14 object-contain" />,
        }))} chosen={chosen[0] ?? ''} choose={id => setChosen([id])} />
      </>
      answer = chosen[0] ?? null
      break
    case 'T08': {
      const expressions = [...item.relations.flatMap(relation => [relation.left, relation.right]), item.target,
        ...item.options.map(option => option.expression)]
      const symbols = [...new Set(expressions.flatMap(expression => Object.keys(expression)))]
      content = <>
        <ul className="space-y-2" aria-label="已知的等重关系">
          {item.relations.map((relation, index) => <li key={index} className="flex flex-wrap items-center gap-2 rounded border p-2">
            <BalanceSide value={relation.left} symbols={symbols} /><span>等重</span><BalanceSide value={relation.right} symbols={symbols} />
          </li>)}
        </ul>
        <p>目标</p><BalanceSide value={item.target} symbols={symbols} />
        <ChoiceGroup label="选择与目标等重的一组" choices={item.options.map((option, index) => ({
          id: option.id, label: '选项 ' + (index + 1), content: <BalanceSide value={option.expression} symbols={symbols} />,
        }))} chosen={chosen[0] ?? ''} choose={id => setChosen([id])} />
      </>
      answer = chosen[0] ?? null
      break
    }
    case 'T09':
      content = item.rows.map((row, index) => <ChoiceGroup key={index} label={'第 ' + (index + 1) + ' 行'} choices={row.map((option, position) => ({
        id: option.id, label: '图形 ' + (position + 1),
        content: <ReasoningImage {...assets} assetId={option.assetId} label="" className="h-14 w-14 object-contain" />,
      }))} chosen={chosen[index] ?? ''} choose={id => setChosen(current =>
        item.rows.map((_, rowIndex) => rowIndex === index ? id : current[rowIndex] ?? ''),
      )} />)
      answer = chosen.length === item.rows.length && chosen.every(Boolean) ? chosen : null
      break
    case 'T10':
      content = <>
        <audio ref={audio} src={resolveAsset(item.audioAssetId)?.src} preload="auto" onError={assets.onUnavailable}
          onEnded={() => void completeAudio().catch(() => {
            audioPlaying.current = false
            markInterrupted(true)
          })} />
        <button type="button" className="btn-secondary min-h-11" disabled={soundState === 'playing' || played.current >= 2 || (soundState === 'played' && !examiner)}
          onClick={() => void play()}>{soundState === 'ready' ? '播放听觉题' : soundState === 'playing' ? '播放中' : '完整复述一次'}</button>
        {soundState === 'played' && <>
          <label htmlFor={responseInput}>口头作答记录</label>
          <input id={responseInput} className="w-full rounded border border-slate-400 p-2" value={response} maxLength={100}
            onChange={event => setResponse(event.target.value)} />
          {softTimeReached && <p role="status">已到建议作答时间，仍可继续作答。</p>}
        </>}
      </>
      answer = soundState === 'played' && response.trim() ? response : null
      break
    case 'T11': {
      const question = item.question
      content = <>
        <ul className="list-disc pl-5" aria-label="前提">
          {item.premises.map((premise, index) => <li key={index}>{propositionLabel(premise)}</li>)}
        </ul>
        {question.kind === 'CLASSIFY' && <p>{propositionLabel(question.proposition)}</p>}
        <ChoiceGroup label={question.kind === 'CLASSIFY' ? '判断命题' : '选择必然成立的命题'}
          choices={question.kind === 'CLASSIFY' ? logicChoices : question.options.map(({ id, proposition }) => ({
            id, label: propositionLabel(proposition),
          }))} chosen={chosen[0] ?? ''} choose={id => setChosen([id])} />
      </>
      answer = chosen[0] ?? null
      break
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (answer !== null && !technical && !pending && (!recordPracticeUnderstanding || understood !== undefined)) {
      void save({ ...observation(), status: 'ANSWER', answer }, recordPracticeUnderstanding ? understood : undefined)
    }
  }

  return <section aria-labelledby={heading} className="mx-auto w-full max-w-3xl space-y-4 p-4 text-slate-900 sm:p-6">
    <h2 id={heading} className="text-xl font-semibold">{titles[item.taskId]}</h2>
    {'prompt' in item && <p>{item.prompt}</p>}
    {submitted ? <p role="status">已记录</p> : <>
      <form onSubmit={submit}>
        <fieldset className="min-w-0 space-y-4" disabled={Boolean(pending) || technical}>
          <legend className="sr-only">当前题目</legend>
          {content}
          {recordPracticeUnderstanding && <ChoiceGroup label="主试记录练习理解情况" choices={[
            { id: 'understood', label: '已理解作答要求' }, { id: 'unconfirmed', label: '需要重新说明' },
          ]} chosen={understood === undefined ? '' : understood ? 'understood' : 'unconfirmed'}
            choose={id => setUnderstood(id === 'understood')} />}
          <button type="submit" className="btn-primary min-h-11"
            disabled={answer === null || (recordPracticeUnderstanding && understood === undefined)}>记录答案</button>
        </fieldset>
      </form>
      {technical && !pending && <p role="alert">当前题目的呈现中断。</p>}
      {!pending && <div className="flex flex-wrap gap-2">
        {technical ? <button type="button" className="btn-secondary min-h-11" onClick={() => omit('TECHNICAL_INTERRUPTION')}>记录技术中断</button> : <>
          {(item.taskId !== 'T10' || soundState === 'played') && <button type="button" className="btn-secondary min-h-11"
            onClick={() => void save({ ...observation(), status: 'UNKNOWN' })}>不知道</button>}
          {item.taskId === 'T10' && soundState === 'played' && examiner && <button type="button" className="btn-secondary min-h-11"
            onClick={() => omit('DID_NOT_HEAR')}>记录没听清</button>}
          <button type="button" className="btn-secondary min-h-11" onClick={() => omit('REFUSED')}>记录不作答</button>
        </>}
      </div>}
      {pending && <button type="button" disabled={saving} className="btn-secondary min-h-11" onClick={() => void save(pending.observation, pending.understanding)}>
        {saving ? '记录中' : '重试记录'}
      </button>}
    </>}
  </section>
}

export function ReasoningItemStage(props: Props) {
  return <Item key={props.item.itemId} {...props} />
}
