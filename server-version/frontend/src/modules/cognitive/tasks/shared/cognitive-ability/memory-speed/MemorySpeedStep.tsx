import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { MemorySpeedAudioPlayer } from './audio-player'
import './memory-speed-step.css'

type Timing = {
  presentationMs: number | null
  isiMs: number | null
  maskMs: number | null
  pacingMs: number | null
  fixedDurationMs: number | null
  delayWindowMs: readonly [number, number] | null
}
type Rule = 'intersection' | 'union' | 'xor'
type Mark = 'correct' | 'corrected' | 'error' | 'omitted' | 'uncertain'
type Base = {
  itemId: string
  taskId: string
  mode: string
  lane: 'practice' | 'formal'
  timing: Timing
}
type SpotView = { gridSize: number; rule: Rule; targets: readonly number[]; distractors: readonly number[] }

export type MemorySpeedStepView = Base & (
  | { stage: 'wait'; span?: number; rule?: Rule; visualPause?: 'blank' | 'mask' }
  | ({ stage: 'present' } & (
    | { media: 'audio'; assetId: string; durationMs: number; span?: number | null }
    | { media: 'image'; assetId: string; maskAfterExposure?: boolean }
    | SpotView
    | { cue: string; sampleAsset: string; phase: string }
  ))
  | ({ stage: 'respond' } & (
    | { kind: 'digit-sequence' | 'letter-number-sequence'; responseLimit: number }
    | { kind: 'visual-sequence'; responseLimit: number; responsePool: readonly string[] }
    | { kind: 'spatial-grid'; gridSize: number; rule: Rule }
    | { kind: 'coding'; cue: string; legend: ReadonlyArray<Readonly<{ digit: number; symbol: string }>> }
    | { kind: 'search'; targets: readonly string[]; row: readonly string[] }
    | { kind: 'cancellation'; columns: number; targets: readonly string[]; cells: readonly string[] }
    | { kind: 'naming'; cues: readonly string[] }
    | { kind: 'association'; cue: string; choices: ReadonlyArray<{ responseId: string; assetId: string }> | null; phase: string }
  ))
)
export type MemorySpeedResponseValue =
  | { kind: 'digit-sequence'; values: number[] }
  | { kind: 'letter-number-sequence'; values: (string | number)[] }
  | { kind: 'visual-sequence'; values: string[] }
  | { kind: 'spatial-grid'; positions: number[] }
  | { kind: 'coding'; answer: string }
  | { kind: 'search'; present: boolean }
  | { kind: 'cancellation'; selected: number[] }
  | { kind: 'naming'; marks: Mark[] }
  | { kind: 'association'; responseId: string }

export type MemorySpeedStepAction =
  | { type: 'exposed'; itemId: string; observedMs: number }
  | { type: 'interrupted'; itemId: string; reason: 'focus' | 'asset' | 'playback' }
  | { type: 'response'; itemId: string; response: MemorySpeedResponseValue }
  | { type: 'oral-record'; itemId: string; transcription: string }
  | { type: 'skip'; itemId: string }
  | { type: 'withdraw'; itemId: string }
  | { type: 'deadline'; itemId: string }
  | { type: 'begin-delayed'; itemId: string }

export type MemorySpeedAsset = { kind: 'text'; text: string } | { kind: 'image'; url: string; label?: string }
type StepProps = {
  checkpointKey: string
  view: MemorySpeedStepView
  resolveAsset: (id: string) => MemorySpeedAsset | undefined
  onAction: (action: MemorySpeedStepAction) => void
  audioPlayer?: MemorySpeedAudioPlayer | null
  busy?: boolean
  canRecordExaminer?: boolean
  savedSelection?: readonly number[] | null
  /** Derived by the host from the frozen server window. The server still enforces the deadline. */
  remainingAtRenderMs?: number | null
}

export const memorySpeedSpatialRuleGuide: Record<Rule, string> = {
  intersection: '选择两张图里都出现的目标位置',
  union: '选择至少在一张图里出现的目标位置',
  xor: '选择只在一张图里出现的目标位置',
}
const seriesGuide: Record<string, string> = {
  T12: '按听到的顺序输入数字',
  T13: '按相反顺序输入数字',
  T14: '从小到大输入数字，保留重复的数字',
  T15: '先输入从小到大的数字，再按字母表顺序输入字母',
  T16: '按顺序输入最后听到的几个数字',
}
const marks: Record<Mark, string> = {
  correct: '正确', corrected: '自纠正确', error: '错误', omitted: '遗漏', uncertain: '待核实',
}

function Stimulus({ id, resolve, onLoad, onError, decorative = false }: {
  id: string; resolve: StepProps['resolveAsset']; onLoad?: () => void; onError?: () => void; decorative?: boolean
}) {
  const asset = resolve(id)
  useEffect(() => {
    if (!asset) onError?.()
    else if (asset.kind === 'text') onLoad?.()
  }, [asset, onLoad, onError])
  if (!asset) return <span aria-label="材料不可用">—</span>
  return asset.kind === 'text'
    ? <span className="memory-speed__text">{asset.text}</span>
    : <img className="memory-speed__image" src={asset.url} alt={decorative ? '' : asset.label ?? ''} onLoad={onLoad} onError={onError} />
}

function VisualPause({ kind }: { kind: 'blank' | 'mask' }) {
  return <div aria-hidden="true" className="memory-speed__visual-pause" data-pause={kind} />
}

function Grid({ columns, children, label }: { columns: number; children: ReactNode; label: string }) {
  return <div className="memory-speed__grid" role="group" aria-label={label}
    style={{ '--memory-speed-columns': columns } as CSSProperties}>{children}</div>
}

function Exposure({ view, resolveAsset, audioPlayer, onAction }: {
  view: Extract<MemorySpeedStepView, { stage: 'present' }>; resolveAsset: StepProps['resolveAsset']
  audioPlayer?: MemorySpeedAudioPlayer | null; onAction: StepProps['onAction']
}) {
  const issued = useRef(false)
  const next = useRef(onAction)
  useEffect(() => { next.current = onAction }, [onAction])
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [curtain, setCurtain] = useState<'blank' | 'mask' | null>(null)
  const canceled = useRef(false)
  const loadingClock = useRef(performance.now())
  const emit = (action: MemorySpeedStepAction) => {
    if (issued.current || canceled.current) return
    issued.current = true
    setCurtain(action.type === 'exposed' && 'maskAfterExposure' in view && view.maskAfterExposure ? 'mask' : 'blank')
    next.current(action)
  }
  const itemId = view.itemId
  useEffect(() => {
    canceled.current = false
    let stopPlayback: (() => void) | undefined
    const complete = (observedMs: number) => emit({ type: 'exposed', itemId, observedMs })
    const failed = (reason: 'focus' | 'asset' | 'playback') => emit({ type: 'interrupted', itemId, reason })
    const focus = () => { if (document.hidden) failed('focus') }
    const blur = () => failed('focus')
    document.addEventListener('visibilitychange', focus)
    window.addEventListener('blur', blur)
    const audio = 'media' in view && view.media === 'audio'
    const begin = audio ? window.setTimeout(() => {
      if (issued.current || canceled.current) return
      const start = performance.now()
      try {
        if (!audioPlayer) throw new Error('音频预检未完成')
        stopPlayback = audioPlayer.play(view.assetId, () => complete(Math.round(performance.now() - start)))
      } catch { failed('playback') }
    }, 0) : null
    const maxWait = startedAt === null ? 8_000 : view.timing.presentationMs ?? 0
    const timeout = window.setTimeout(() => {
      if (audio) failed('playback')
      else if (startedAt === null) failed('asset')
      else complete(Math.round(performance.now() - startedAt))
    }, audio ? 3_000 : Math.max(0, maxWait - (performance.now() - (startedAt ?? loadingClock.current))))
    return () => {
      canceled.current = true
      if (begin !== null) window.clearTimeout(begin)
      window.clearTimeout(timeout)
      stopPlayback?.()
      document.removeEventListener('visibilitychange', focus)
      window.removeEventListener('blur', blur)
    }
  // A changed checkpoint remounts this component and ends any prior presentation.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startedAt, audioPlayer])
  const imageReady = () => setStartedAt(current => current ?? performance.now())
  const pairAssets = useRef({ cue: false, meaning: false })
  const pairAssetReady = (side: 'cue' | 'meaning') => {
    pairAssets.current[side] = true
    if (pairAssets.current.cue && pairAssets.current.meaning) imageReady()
  }
  const assetFailed = () => emit({ type: 'interrupted', itemId, reason: 'asset' })
  useEffect(() => {
    if ('gridSize' in view) setStartedAt(current => current ?? performance.now())
  }, [view])
  if (curtain) return <VisualPause kind={curtain} />
  if ('media' in view && view.media === 'audio') return <p role="status">{view.span
    ? '请听声音，记住最后 ' + view.span + ' 个数字' : '请听播放的声音'}</p>
  if ('media' in view) return <Stimulus id={view.assetId} resolve={resolveAsset} onLoad={imageReady} onError={assetFailed} decorative />
  if ('gridSize' in view) return <Grid columns={view.gridSize} label="位置图">
    {Array.from({ length: view.gridSize ** 2 }, (_, index) => <span key={index} className="memory-speed__cell"
      data-stimulus={view.targets.includes(index) ? 'target' : view.distractors.includes(index) ? 'distractor' : 'empty'} />)}
  </Grid>
  return <div className="memory-speed__pair" aria-hidden={startedAt === null}
    style={startedAt === null ? { visibility: 'hidden' } : undefined}>
    <Stimulus id={view.cue} resolve={resolveAsset} onLoad={() => pairAssetReady('cue')} onError={assetFailed} />
    <Stimulus id={view.sampleAsset} resolve={resolveAsset} onLoad={() => pairAssetReady('meaning')} onError={assetFailed} />
  </div>
}

function Confirm({ children, onSubmit, disabled }: { children?: ReactNode; onSubmit: () => void; disabled?: boolean }) {
  return <button type="button" className="btn-primary" onClick={onSubmit} disabled={disabled}>{children ?? '确认'}</button>
}

function SequenceControls({ view, resolveAsset, submit, skip, disabled }: {
  view: Extract<MemorySpeedStepView, { stage: 'respond' }> & { responseLimit: number };
  resolveAsset: StepProps['resolveAsset']; submit: (value: MemorySpeedResponseValue) => void;
  skip: () => void; disabled?: boolean
}) {
  const [values, setValues] = useState<(number | string)[]>([])
  const kind = view.kind
  const limit = view.responseLimit
  const visual = kind === 'visual-sequence'
  const mixed = kind === 'letter-number-sequence'
  const keys: readonly (string | number)[] = visual ? view.responsePool
    : [...Array.from({ length: 10 }, (_, index) => index), ...(mixed ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] : [])]
  const append = (value: number | string) => setValues(previous => previous.length >= limit || (visual && previous.includes(value))
    ? previous : [...previous, value])
  const finish = () => {
    if (kind === 'digit-sequence') submit({ kind, values: values as number[] })
    else if (kind === 'letter-number-sequence') submit({ kind, values })
    else if (kind === 'visual-sequence') submit({ kind, values: values as string[] })
  }
  const back = () => setValues(previous => previous.slice(0, -1))
  return <fieldset className="memory-speed__controls" disabled={disabled} onKeyDown={event => {
    if (visual || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
    if (event.key === 'Backspace') { event.preventDefault(); back() }
    else if (/^[0-9]$/.test(event.key)) { event.preventDefault(); append(Number(event.key)) }
    else if (mixed && /^[a-z]$/i.test(event.key)) { event.preventDefault(); append(event.key.toUpperCase()) }
  }}>
    <legend>{visual ? '按出现顺序选择图形' : view.taskId === 'T16'
      ? '按原顺序输入最后听到的 ' + limit + ' 个数字' : seriesGuide[view.taskId]}</legend>
    <ol className="memory-speed__response" aria-label="已输入答案">
      {values.map((value, index) => <li key={index}>{visual ? <Stimulus id={String(value)} resolve={resolveAsset} /> : value}</li>)}
    </ol>
    <div className="memory-speed__options">
      {keys.map((value, index) => <button key={value} type="button" aria-label={visual ? '候选图形 ' + (index + 1) : undefined}
        onClick={() => append(value)} disabled={values.length >= limit || (visual && values.includes(value))}>
        {visual ? <Stimulus id={String(value)} resolve={resolveAsset} /> : value}
      </button>)}
    </div>
    <div className="memory-speed__options">
      <button type="button" onClick={back} disabled={!values.length}>退格</button>
      <Confirm onSubmit={finish}>提交答案</Confirm>
      <button type="button" onClick={skip}>跳过</button>
    </div>
  </fieldset>
}

function OralControls({ onRecord, busy }: { onRecord: (value: string) => void; busy?: boolean }) {
  const [value, setValue] = useState('')
  return <fieldset className="memory-speed__controls" disabled={busy}>
    <legend>记录口头回答</legend>
    <label>作答原文<textarea value={value} onChange={event => setValue(event.target.value)} maxLength={1000} /></label>
    <Confirm disabled={!value.trim()} onSubmit={() => onRecord(value)}>保存原答</Confirm>
  </fieldset>
}

function NamingControls({ cues, disabled, resolveAsset, submit }: {
  cues: readonly string[]; disabled?: boolean; resolveAsset: StepProps['resolveAsset']; submit: (value: MemorySpeedResponseValue) => void
}) {
  const [observed, setObserved] = useState<Mark[]>([])
  return <fieldset className="memory-speed__controls" disabled={disabled}>
    <legend>逐项记录命名</legend>
    <Grid columns={5} label="命名材料">{cues.map((id, index) => <span key={index} className="memory-speed__cell"
      aria-current={index === observed.length}><Stimulus id={id} resolve={resolveAsset} /></span>)}</Grid>
    <p role="status">已记录 {observed.length} / {cues.length} 项</p>
    <div className="memory-speed__options">
      {(Object.keys(marks) as Mark[]).map(mark => <button type="button" key={mark} disabled={observed.length === cues.length}
        onClick={() => setObserved(current => current.length < cues.length ? [...current, mark] : current)}>{marks[mark]}</button>)}
      <button type="button" disabled={observed.length === 0} onClick={() => setObserved(current => current.slice(0, -1))}>撤销上一项</button>
    </div>
    <Confirm disabled={observed.length !== cues.length} onSubmit={() => submit({ kind: 'naming', marks: observed })}>结束记录</Confirm>
  </fieldset>
}

function Response({ view, resolveAsset, busy, canRecordExaminer, savedSelection, remainingAtRenderMs, onAction }: StepProps & {
  view: Extract<MemorySpeedStepView, { stage: 'respond' }>
}) {
  const [selected, setSelected] = useState<number[]>(() => [...(savedSelection ?? [])])
  const selectedRef = useRef(selected)
  useEffect(() => { selectedRef.current = selected }, [selected])
  const sent = useRef(false)
  const [locked, setLocked] = useState(false)
  const actionRef = useRef(onAction)
  useEffect(() => { actionRef.current = onAction }, [onAction])
  const id = view.itemId
  function emit(action: MemorySpeedStepAction) {
    if (sent.current) return
    sent.current = true
    setLocked(true)
    actionRef.current(action)
  }
  const fixedTimed = view.timing.fixedDurationMs !== null && view.lane === 'formal'
  const cancellation = view.kind === 'cancellation'
  const deadline = () => emit({ type: 'deadline', itemId: id })
  const saveSelection = () => {
    if (!sent.current) actionRef.current({ type: 'response', itemId: id,
      response: { kind: 'cancellation', selected: selectedRef.current } })
  }
  const savedOnDeadlineTimer = useRef(false)
  const latestSaveSelection = useRef(saveSelection)
  useEffect(() => { latestSaveSelection.current = saveSelection })
  const latestDeadline = useRef(deadline)
  useEffect(() => { latestDeadline.current = deadline })
  useEffect(() => {
    if (!fixedTimed || remainingAtRenderMs === null || remainingAtRenderMs === undefined) return
    const timeout = window.setTimeout(() => latestDeadline.current(), Math.max(0, remainingAtRenderMs))
    const save = cancellation && !savedOnDeadlineTimer.current && remainingAtRenderMs > 0
      ? window.setTimeout(() => {
        savedOnDeadlineTimer.current = true
        latestSaveSelection.current()
      }, Math.max(0, remainingAtRenderMs - 350)) : null
    const interrupt = () => emit({ type: 'interrupted', itemId: id, reason: 'focus' })
    const visibility = () => { if (document.hidden) interrupt() }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('blur', interrupt)
    return () => {
      window.clearTimeout(timeout)
      if (save !== null) window.clearTimeout(save)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('blur', interrupt)
    }
  // The host changes the step key on an accepted checkpoint revision.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixedTimed, cancellation, remainingAtRenderMs])
  const disabled = Boolean(busy || locked)
  const submit = (response: MemorySpeedResponseValue) => emit({ type: 'response', itemId: id, response })
  const skip = () => emit({ type: 'skip', itemId: id })
  const oral = (transcription: string) => emit({ type: 'oral-record', itemId: id, transcription })
  const toggle = (index: number) => setSelected(current => current.includes(index) ? current.filter(value => value !== index) : [...current, index])
  const oralRequired = view.mode === 'auditory-examiner' || (view.kind === 'association' && view.choices === null)
  if (oralRequired) return canRecordExaminer ? <OralControls onRecord={oral} busy={disabled} /> : <p role="status">等待主试记录</p>
  switch (view.kind) {
    case 'digit-sequence':
    case 'letter-number-sequence':
    case 'visual-sequence': return <SequenceControls view={view} resolveAsset={resolveAsset} disabled={disabled} submit={submit} skip={skip} />
    case 'spatial-grid': return <fieldset className="memory-speed__controls" disabled={disabled}>
      <legend>{memorySpeedSpatialRuleGuide[view.rule]}</legend>
      <Grid columns={view.gridSize} label="选择位置">{Array.from({ length: view.gridSize ** 2 }, (_, index) =>
        <button className="memory-speed__cell" type="button" key={index} aria-pressed={selected.includes(index)}
          aria-label='选择位置' onClick={() => toggle(index)} />)}</Grid>
      <Confirm onSubmit={() => submit({ kind: 'spatial-grid', positions: selected })} />
      <button type="button" onClick={skip}>跳过</button>
    </fieldset>
    case 'coding': {
      const reversed = view.mode === 'symbol-to-digit'
      return <fieldset className="memory-speed__controls" disabled={disabled}>
        <legend>按图例选择对应内容</legend>
        <div className="memory-speed__options" aria-label="数字与符号图例">
          {view.legend.map(pair => <span key={pair.digit}>{pair.digit} = <Stimulus id={pair.symbol} resolve={resolveAsset} /></span>)}
        </div>
        <div className="memory-speed__cue">{reversed ? <Stimulus id={view.cue} resolve={resolveAsset} /> : view.cue}</div>
        <div className="memory-speed__options">
          {view.legend.map(pair => <button type="button" key={pair.digit} aria-label={reversed ? String(pair.digit) : '符号 ' + (pair.digit + 1)}
            onClick={() => submit({ kind: 'coding', answer: reversed ? String(pair.digit) : pair.symbol })}>
            {reversed ? pair.digit : <Stimulus id={pair.symbol} resolve={resolveAsset} />}
          </button>)}
        </div>
      </fieldset>
    }
    case 'search': return <fieldset className="memory-speed__controls" disabled={disabled}>
      <legend>右边有没有出现左边任一个目标？</legend>
      <div className="memory-speed__search">
        <div className="memory-speed__options" aria-label="目标符号">{view.targets.map(value => <Stimulus key={value} id={value} resolve={resolveAsset} />)}</div>
        <div className="memory-speed__options" aria-label="搜索符号">{view.row.map(value => <Stimulus key={value} id={value} resolve={resolveAsset} />)}</div>
      </div>
      <div className="memory-speed__options">
        <button type="button" onClick={() => submit({ kind: 'search', present: true })}>有</button>
        <button type="button" onClick={() => submit({ kind: 'search', present: false })}>没有</button>
        <button type="button" onClick={skip}>跳过</button>
      </div>
    </fieldset>
    case 'cancellation': return <fieldset className="memory-speed__controls" disabled={disabled}>
      <legend>标记与目标相同的图形</legend>
      <div className="memory-speed__options" aria-label="目标图形">{view.targets.map(value => <Stimulus key={value} id={value} resolve={resolveAsset} />)}</div>
      <Grid columns={view.columns} label="划消图版">{view.cells.map((value, index) => <button type="button" key={index}
        className="memory-speed__cell" aria-pressed={selected.includes(index)} aria-label={'第 ' + (index + 1) + ' 格'}
        onClick={() => toggle(index)}><Stimulus id={value} resolve={resolveAsset} /></button>)}</Grid>
      <Confirm onSubmit={() => fixedTimed ? saveSelection() : submit({ kind: 'cancellation', selected })}>
        {fixedTimed ? '保存当前标记' : '确认'}
      </Confirm>
    </fieldset>
    case 'naming': return canRecordExaminer ? <NamingControls cues={view.cues} disabled={disabled} resolveAsset={resolveAsset} submit={submit} />
      : <Grid columns={5} label="命名材料">{view.cues.map((value, index) => <span key={index}><Stimulus id={value} resolve={resolveAsset} /></span>)}</Grid>
    case 'association': return <fieldset className="memory-speed__controls" disabled={disabled}>
      <legend>选择这个符号原来对应的内容</legend>
      <Stimulus id={view.cue} resolve={resolveAsset} />
      <div className="memory-speed__options">{view.choices?.map((choice, index) => <button type="button" key={choice.responseId}
        aria-label={'候选 ' + (index + 1)} onClick={() => submit({ kind: 'association', responseId: choice.responseId })}>
        <Stimulus id={choice.assetId} resolve={resolveAsset} />
      </button>)}</div>
      <button type="button" onClick={skip}>跳过</button>
    </fieldset>
  }
}

/** A checkpoint key identifies one exposure or response and prevents local replay. */
export function MemorySpeedStep(props: StepProps) {
  const { view, checkpointKey } = props
  return <section className="memory-speed" aria-label="记忆与加工速度任务" key={checkpointKey}>
    {view.stage === 'wait' ? view.visualPause ? <VisualPause kind={view.visualPause} /> : <p role="status">请等待下一步</p>
      : view.stage === 'present' ? <Exposure {...props} view={view} />
      : <Response {...props} view={view} />}
  </section>
}
