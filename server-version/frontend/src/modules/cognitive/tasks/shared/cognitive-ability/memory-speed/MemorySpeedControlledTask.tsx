import { useEffect, useRef, useState } from 'react'
import { MemorySpeedStep, memorySpeedSpatialRuleGuide, type MemorySpeedAsset, type MemorySpeedStepAction, type MemorySpeedStepView } from './MemorySpeedStep'
import { prepareMemorySpeedAudioPlayer, type MemorySpeedAudioPlayer } from './audio-player'

export type MemorySpeedControlledAction =
  | { type: 'prepare' | 'present' | 'refresh' }
  | { type: 'start'; checkToken: string; selfCheck: { assetsReady: boolean; visualReady: boolean; audioAnswer?: number } }
  | { type: 'commit'; command: Exclude<MemorySpeedStepAction, { type: 'oral-record' }> }

type Prepared = {
  checkToken: string
  audio: readonly { assetId: string; url: string }[]
  checkClipAssetId: string | null
  requireVisualCheck: boolean
}
type Active = {
  taskId: string
  step: MemorySpeedStepView | null
  stepKey: string
  sectionChanged: boolean
  beforeItem?: boolean
  delayedWait?: boolean
  savedSelection?: readonly number[] | null
  practiceFeedback: 'correct' | 'incorrect' | 'retry' | null
  endReason: 'COMPLETED' | 'WITHDRAWN' | 'INSTRUCTION_NOT_MET' | 'RESTART_REQUIRED' | null
  readyInMs: number | null
  remainingMs: number | null
  assets: Readonly<Record<string, MemorySpeedAsset | { kind: 'audio'; url: string }>>
}
export type MemorySpeedControlledResponse =
  | { revision: number; status: 'PRECHECK'; view: Prepared }
  | { revision: number; status: 'LOCKED' | 'ACTIVE'; view: Active | null }

const instructions: Record<string, string> = {
  T12: '听完后按原顺序输入数字。', T13: '听完后从最后一个数字开始，倒序输入。',
  T14: '按从小到大的顺序输入数字，保留重复数字。', T15: '先排数字，再按字母表顺序排字母。',
  T16: '按提示回忆最后播放的几个数字。', T17: '看完后按出现顺序选择图形。',
  T18: '观察先后出现的位置图，然后按提示选择位置。',
  T19: '对照图例，按顺序选择每个数字或符号所对应的内容。',
  T20: '找出右边是否有任何一个给定的目标符号。', T21: '标记所有和目标一样的图形。',
  T22: '按顺序准确读出每组点的数量。', T23: '按从左到右的顺序准确说出材料的名称。',
  T24: '学习符号配对，然后按提示回忆。',
}
const feedback = { correct: '本题练习通过。', incorrect: '请按任务要求回答。', retry: '请再听一次说明，然后重新练习。' }

type Instruction = { key: string; text: string; action: string }
function instructionFor(view: Active): Instruction | null {
  if (view.endReason || view.delayedWait || (!view.sectionChanged && !view.beforeItem)) return null
  const action = view.sectionChanged || view.step?.lane === 'formal' ? '继续下一段' : '开始练习'
  const step = view.step
  if (step?.stage === 'wait') {
    if (step.span !== undefined) return { key: 'T16/' + step.span,
      text: '请按原顺序回忆每串最后的 ' + step.span + ' 个数字。', action }
    if (step.rule) return { key: 'T18/' + step.rule, text: memorySpeedSpatialRuleGuide[step.rule] + '。', action }
  }
  const text = instructions[view.taskId]
  return text ? { key: view.taskId, text, action } : null
}


export function MemorySpeedControlledTask({ initialRevision, advance, onLocked, canRecordExaminer = false }: {
  initialRevision: number
  advance: (action: MemorySpeedControlledAction, revision: number) => Promise<MemorySpeedControlledResponse>
  onLocked: () => Promise<void>
  canRecordExaminer?: boolean
}) {
  const revision = useRef(initialRevision)
  const inFlight = useRef(false)
  const api = useRef({ advance, onLocked })
  useEffect(() => { api.current = { advance, onLocked } }, [advance, onLocked])
  const player = useRef<MemorySpeedAudioPlayer | null>(null)
  const readyAt = useRef<number | null>(null)
  const confirmedInstruction = useRef<string | null>(null)
  const sample = useRef<(() => void) | null>(null)
  const loadingAudio = useRef<AbortController | null>(null)
  const deferredEvent = useRef<MemorySpeedStepAction | null>(null)
  const [prepared, setPrepared] = useState<Prepared | null>(null)
  const [view, setView] = useState<Active | null>(null)
  const [startReady, setStartReady] = useState(false)
  const [visualReady, setVisualReady] = useState(false)
  const [heard, setHeard] = useState('')
  const [saving, setSaving] = useState(false)
  const [auditioning, setAuditioning] = useState(false)
  const [failed, setFailed] = useState(false)
  const [sectionPaused, setSectionPaused] = useState<Instruction | null>(null)
  const [canBeginDelay, setCanBeginDelay] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)
  useEffect(() => () => {
    sample.current?.()
    loadingAudio.current?.abort()
  }, [])

  const request = async (action: MemorySpeedControlledAction) => {
    if (inFlight.current) return
    inFlight.current = true
    setSaving(true)
    setFailed(false)
    try {
      const response = await api.current.advance(action, revision.current)
      revision.current = response.revision
      if (response.status === 'PRECHECK') {
        setPrepared(response.view)
        setStartReady(false)
        setVisualReady(false)
        setHeard('')
        player.current = null
      } else {
        setPrepared(null)
        const nextView = response.view
        readyAt.current = nextView?.readyInMs == null ? null : performance.now() + nextView.readyInMs
        setView(nextView)
        if (nextView) {
          const instruction = instructionFor(nextView)
          if (instruction && confirmedInstruction.current !== instruction.key) setSectionPaused(instruction)
        }
        if (response.status === 'LOCKED') await api.current.onLocked()
      }
    } catch {
      deferredEvent.current = null
      setFailed(true)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }
  const send = useRef(request)
  useEffect(() => { send.current = request })
  useEffect(() => {
    if (!view || failed || saving || sectionPaused || confirmStop || view.readyInMs === null || view.endReason) return
    if (view.delayedWait || readyAt.current === null) return
    const timer = window.setTimeout(() => void send.current({ type: 'present' }), Math.max(0, readyAt.current - performance.now()))
    return () => window.clearTimeout(timer)
  }, [view, failed, saving, sectionPaused, confirmStop])
  useEffect(() => {
    setCanBeginDelay(false)
    if (!view?.delayedWait || readyAt.current === null) return
    const timer = window.setTimeout(() => setCanBeginDelay(true), Math.max(0, readyAt.current - performance.now()))
    return () => window.clearTimeout(timer)
  }, [view])

  function respond(command: MemorySpeedStepAction) {
    if (command.type === 'oral-record') return
    if (inFlight.current && (command.type === 'deadline' || command.type === 'interrupted')) {
      if (command.type === 'interrupted' || deferredEvent.current?.type !== 'interrupted') deferredEvent.current = command
      return
    }
    void request({ type: 'commit', command })
  }
  useEffect(() => {
    const next = deferredEvent.current
    if (!saving && (next?.type === 'deadline' || next?.type === 'interrupted')) {
      deferredEvent.current = null
      void send.current({ type: 'commit', command: next })
    }
  }, [saving])

  async function audition(preflight: Prepared) {
    if (!preflight.checkClipAssetId || auditioning) return
    const controller = new AbortController()
    loadingAudio.current = controller
    setFailed(false)
    setAuditioning(true)
    try {
      const activePlayer = player.current ?? await prepareMemorySpeedAudioPlayer(preflight.audio, controller.signal)
      if (controller.signal.aborted) return
      player.current = activePlayer
      sample.current = activePlayer.play(preflight.checkClipAssetId, () => {
        sample.current = null
        setStartReady(true)
        setAuditioning(false)
      })
    } catch {
      if (!controller.signal.aborted) { setAuditioning(false); setFailed(true) }
    }
  }

  return <div className="space-y-3" aria-busy={saving}>
    {failed && <div className="space-y-2">
      <p role="alert">当前条件或作答进度未能确认。</p>
      {view && <button type="button" className="btn-secondary" disabled={saving}
        onClick={() => void request({ type: 'refresh' })}>读取服务器进度</button>}
      {!view && <button type="button" className="btn-secondary" disabled={saving}
        onClick={() => void request({ type: 'prepare' })}>重新预检</button>}
    </div>}
    {!view && !prepared && !failed && <button type="button" className="btn-primary" disabled={saving}
      onClick={() => void request({ type: 'prepare' })}>开始或继续作答</button>}
    {prepared && <fieldset className="memory-speed__controls" disabled={saving}>
      <legend>施测预检</legend>
      {prepared.checkClipAssetId && <>
        <button type="button" className="btn-secondary" disabled={auditioning}
          onClick={() => void audition(prepared)}>试听数字</button>
        <label>输入刚才听到的数字<input value={heard} inputMode="numeric" maxLength={1}
          onChange={event => setHeard(event.target.value.replace(/[^0-9]/g, '').slice(0, 1))} /></label>
      </>}
      {prepared.requireVisualCheck && <label><input type="checkbox" checked={visualReady}
        onChange={event => setVisualReady(event.target.checked)} /> 已确认屏幕内容清楚可辨</label>}
      <button type="button" className="btn-primary"
        disabled={auditioning || Boolean(prepared.checkClipAssetId && (!startReady || heard.length !== 1))
          || (prepared.requireVisualCheck && !visualReady)}
        onClick={() => void request({ type: 'start', checkToken: prepared.checkToken, selfCheck: {
          assetsReady: prepared.checkClipAssetId === null || startReady, visualReady,
          ...(prepared.checkClipAssetId ? { audioAnswer: Number(heard) } : {}),
        } })}>进入练习</button>
    </fieldset>}
    {sectionPaused && <div className="space-y-2">
      <p role="status">{sectionPaused.text}</p>
      <button type="button" className="btn-primary" disabled={saving} onClick={() => {
        confirmedInstruction.current = sectionPaused.key
        setSectionPaused(null)
      }}>{sectionPaused.action}</button>
    </div>}
    {view?.delayedWait && <div className="space-y-2">
      <p role="status">{canBeginDelay ? '可以开始延迟回忆。' : '回忆间隔由系统计时。可以稍后返回当前作答。'}</p>
      <button type="button" className="btn-primary" disabled={!canBeginDelay || saving || failed || confirmStop}
        onClick={() => {
          if (view.step && !document.hidden) respond({ type: 'begin-delayed', itemId: view.step.itemId })
        }}>开始延迟回忆</button>
    </div>}
    {view?.practiceFeedback && <p role="status">{feedback[view.practiceFeedback]}</p>}
    {view?.step && !sectionPaused && !failed && <>
      {!view.delayedWait && <MemorySpeedStep checkpointKey={view.taskId + '/' + view.stepKey} view={view.step}
        resolveAsset={assetId => {
          const asset = view.assets[assetId]
          return asset && asset.kind !== 'audio' ? asset : undefined
        }} onAction={respond} audioPlayer={player.current} busy={saving} canRecordExaminer={canRecordExaminer}
        savedSelection={view.savedSelection} remainingAtRenderMs={view.remainingMs} />}
      {!confirmStop && <button type="button" className="btn-secondary" disabled={saving}
        onClick={() => setConfirmStop(true)}>结束作答</button>}
      {confirmStop && <div role="group" aria-label="确认结束" className="space-x-2">
        <p>结束后保留已记录的作答。</p>
        <button type="button" className="btn-secondary" disabled={saving} onClick={() => setConfirmStop(false)}>继续作答</button>
        <button type="button" className="btn-primary" disabled={saving} onClick={() => {
          setConfirmStop(false)
          if (view.step) respond({ type: 'withdraw', itemId: view.step.itemId })
        }}>确认结束</button>
      </div>}
    </>}
    {view?.endReason === 'INSTRUCTION_NOT_MET' && <p role="status">练习未通过，正式作答未开始。</p>}
    {view?.endReason === 'RESTART_REQUIRED' && <p role="status">呈现或计时中断，已保留本次可记录的进度。</p>}
  </div>
}
