import { CognitiveTaskPanel, CognitivePracticeFeedback } from '../shared/CognitiveTaskPresentation'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import { CognitiveTaskIntro } from '../shared/CognitiveTaskPresentation'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { trailmakingSequence, type TrailmakingItemSpec } from '../shared/prng'

type Phase = 'instruction' | 'practice' | 'practice-feedback' | 'practice-result' | 'formal'
type PointerType = 'mouse' | 'touch' | 'pen' | 'keyboard' | 'unknown'
type DeviceClass = 'desktop' | 'tablet' | 'phone' | 'unknown'

const practiceA = trailmakingSequence('trailmaking-practice-v1.0.0', 'A', 4, 0)
const practiceAB = trailmakingSequence('unguided-practice', 'AB', 4, 4)

const deviceClassOf = (): DeviceClass => {
  if (typeof window === 'undefined') return 'unknown'
  if (window.innerWidth < 600) return 'phone'
  if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) return 'tablet'
  return 'desktop'
}

const pointerTypeOf = (value: string): PointerType =>
  value === 'mouse' || value === 'touch' || value === 'pen' ? value : 'unknown'

const Board: React.FC<{
  items: TrailmakingItemSpec[]
  onAttempt?: (item: TrailmakingItemSpec, pointerType: PointerType) => void
  disabled?: boolean
}> = ({ items, onAttempt, disabled = false }) => (
  <div className="relative mx-auto h-[25rem] max-w-xl rounded-2xl border border-slate-200 bg-slate-50 p-3">
    {items.map((item) => (
      <button
        key={item.targetId}
        type="button"
        aria-label={`目标 ${item.label}`}
        disabled={disabled || !onAttempt}
        onPointerDown={(event) => {
          if (event.isPrimary === false || event.button > 0) return
          event.preventDefault()
          onAttempt?.(item, pointerTypeOf(event.pointerType))
        }}
        onKeyDown={(event) => {
          if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            onAttempt?.(item, 'keyboard')
          }
        }}
        className="absolute flex h-7 w-7 sm:h-12 sm:w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-sky-300 bg-white text-xs sm:text-base font-semibold text-sky-800 shadow-sm hover:bg-sky-50 focus:outline-hidden focus:ring-2 focus:ring-sky-500 disabled:cursor-default"
        style={{ left: `${8 + (item.x / 7) * 84}%`, top: `${8 + (item.y / 5) * 84}%` }}
      >
        {item.label}
      </button>
    ))}
  </div>
)

export const TrailmakingTask: React.FC<CognitiveTaskProps> = ({
  taskContext,
  trialIndex,
  onTrialComplete,
  onTaskComplete,
}) => {
  const config = taskContext.config as {
    form?: 'A' | 'AB'
    partAItemCount?: number
    partBItemCount?: number
    stepTimeoutMs?: number
  }
  const form = config.form ?? 'AB'
  const unguided = taskContext.engineVersion === '1.1.0'
  const practice = unguided && form === 'AB' ? practiceAB : practiceA
  const partAItemCount = config.partAItemCount ?? 12
  const partBItemCount = form === 'AB' ? (config.partBItemCount ?? 12) : 0
  const stepTimeoutMs = config.stepTimeoutMs ?? 15000
  const sequence = useMemo(
    () => trailmakingSequence(taskContext.randomSeed, form, partAItemCount, partBItemCount),
    [taskContext.randomSeed, form, partAItemCount, partBItemCount],
  )
  const [phase, setPhase] = useState<Phase>('instruction')
  const [practiceIndex, setPracticeIndex] = useState(0)
  const [practiceCorrect, setPracticeCorrect] = useState(0)
  const [practiceB, setPracticeB] = useState(0)
  const [feedback, setFeedback] = useState('')
  const [interrupted, setInterrupted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [completionPending, setCompletionPending] = useState(false)
  const attemptsRef = useRef<Array<{ targetId: string; atMs: number; pointerType: PointerType }>>([])
  const startedAtRef = useRef(0)
  const busy = useRef(false)
  const lostFocus = useRef(false)
  const pending = useRef<{ attempts: typeof attemptsRef.current; deviceClass: DeviceClass; interrupted: boolean; timedOut?: boolean } | null>(null)
  const [retry, setRetry] = useState(false)
  const completionRequestedRef = useRef(false)
  const currentFormalItem = sequence[trialIndex] ?? sequence[sequence.length - 1]
  const currentPracticeItem = practice[practiceIndex]
  const items = phase === 'practice' ? practice.filter(item => item.part === currentPracticeItem.part) : sequence.filter(item => item.part === currentFormalItem.part)
  if (unguided) items.sort((a, b) => a.y - b.y || a.x - b.x)
  const deviceClass = useMemo(deviceClassOf, [])

  useEffect(() => {
    if (phase !== 'formal') return
    attemptsRef.current = []
    pending.current = null
    busy.current = false
    lostFocus.current = document.hidden
    setInterrupted(document.hidden)
    setRetry(false)
    startedAtRef.current = performance.now()
    setFeedback('')
    setSubmitting(false)
  }, [phase, trialIndex])

  useEffect(() => {
    if (phase !== 'formal') return
    const mark = () => { lostFocus.current = true; setInterrupted(true) }
    const onVisibilityChange = () => { if (document.hidden) mark() }
    if (unguided) window.addEventListener('blur', mark)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('blur', mark)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [phase, unguided])

  const submitFormal = useCallback(async (attempts: typeof attemptsRef.current, timedOut = false) => {
    if (phase !== 'formal' || busy.current || completionRequestedRef.current) return
    busy.current = true
    setSubmitting(true)
    try {
      const payload = pending.current ?? {
        attempts,
        deviceClass,
        interrupted: lostFocus.current || (!unguided && timedOut),
        ...(unguided ? { timedOut } : {}),
      }
      pending.current = payload
      const accepted = await onTrialComplete(payload)
      if (accepted === false) {
        setFeedback('保存未确认，请重试这份记录。')
        busy.current = false
        setRetry(true)
        setSubmitting(false)
        return
      }
      if (trialIndex + 1 >= sequence.length) {
        completionRequestedRef.current = true
        setCompletionPending(true)
        await onTaskComplete?.()
      } else {
        setInterrupted(false)
      }
    } catch {
      setFeedback('保存未确认，请重试。')
      busy.current = false
      setRetry(true)
      setSubmitting(false)
    }
  }, [deviceClass, unguided, onTaskComplete, onTrialComplete, phase, sequence.length, trialIndex])

  useEffect(() => {
    if (phase !== 'formal' || retry) return
    const timer = window.setTimeout(() => {
      void submitFormal(attemptsRef.current, true)
    }, Math.max(0, startedAtRef.current + stepTimeoutMs - performance.now()))
    return () => window.clearTimeout(timer)
  }, [phase, retry, stepTimeoutMs, submitFormal, trialIndex])

  const handlePracticeAttempt = (item: TrailmakingItemSpec) => {
    if (item.targetId !== currentPracticeItem.targetId) {
      setFeedback('请按顺序寻找下一个目标。')
      return
    }
    setPracticeCorrect((value) => value + 1)
    if (item.part === 'B') setPracticeB(value => value + 1)
    setFeedback('本题完成')
    setPhase('practice-feedback')
  }

  const handleFormalAttempt = (item: TrailmakingItemSpec, pointerType: PointerType) => {
    if (busy.current || retry || !currentFormalItem) return
    const elapsed = performance.now() - startedAtRef.current
    if (unguided && elapsed > stepTimeoutMs) {
      void submitFormal(attemptsRef.current, true)
      return
    }
    const attempt = {
      targetId: item.targetId,
      atMs: Math.max(0, Math.round(elapsed)),
      pointerType,
    }
    const attempts = [...attemptsRef.current, attempt]
    attemptsRef.current = attempts
    if (item.targetId === currentFormalItem.targetId) void submitFormal(attempts)
    else setFeedback('目标顺序不正确，请继续寻找当前目标。')
  }

  const startPractice = () => {
    setPracticeIndex(0)
    setPracticeCorrect(0)
    setPracticeB(0)
    setFeedback('')
    setPhase('practice')
  }

  const startFormal = () => {
    completionRequestedRef.current = false
    setCompletionPending(false)
    setInterrupted(false)
    setFeedback('')
    setPhase('formal')
  }

  const retryCompletion = () => {
    if (onTaskComplete) void onTaskComplete()
  }

  const nextPractice = () => {
    if (practiceIndex + 1 >= practice.length) {
      setPhase('practice-result')
      return
    }
    setPracticeIndex((value) => value + 1)
    setFeedback('')
    setPhase('practice')
  }

  if (phase === 'instruction') {
    return (
      <CognitiveTaskIntro title="Trail Making 视觉搜索与切换" description={(taskContext.config.report as { reportVersion?: string } | undefined)?.reportVersion === '3.0.0' ? (<p>先找出队伍里的下一位：A 部分按 1 → 2 → 3 的顺序选择数字；B 部分按 1 → A → 2 → B 的顺序交替选择数字和字母。可点击目标，或用 Tab 定位后按 Enter / 空格选择。</p>) : (<p>A 部分按 1 → 2 → 3 的顺序选择数字；B 部分按 1 → A → 2 → B 的顺序交替选择数字和字母。可点击目标，或用 Tab 定位后按 Enter / 空格选择。</p>)} hint={<><p>本次包含 A 部分 {partAItemCount} 个目标{form === 'AB' ? `、B 部分 ${partBItemCount} 个目标` : '，不包含 B 部分'}。每一步有 {stepTimeoutMs / 1000} 秒作答时间。</p><p>{practice === practiceAB ? 'A、B 两部分各练习 4 步，每部分至少完成 3 步。' : '先练习 4 步，至少完成 3 步。'}{unguided ? '正式作答请自行确定顺序，超时后进入下一步。' : ''}练习不计入正式结果。动作速度、设备和指针方式可能影响完成时间。</p></>} onAction={startPractice} />
    )
  }

  if (phase === 'practice-result') {
    const passed = practiceCorrect - practiceB >= 3 && (practice !== practiceAB || practiceB >= 3)
    return (
      <CognitiveTaskPanel ariaLabel="练习结果" className="cognitive-task-panel--result"><h2 className="cognitive-task-title">练习结果</h2>
        <p className="mb-4 text-gray-700">练习完成 {practiceCorrect} / {practice.length}</p>
        <button type="button" onClick={passed ? startFormal : startPractice} className={passed ? 'btn-primary' : 'btn-secondary'}>
          {passed ? '开始正式测验' : '重新练习'}
        </button>
      </CognitiveTaskPanel>
    )
  }

  if (phase === 'practice-feedback') {
    return (
      <CognitivePracticeFeedback title="练习解析">
        <p className="mb-5 text-gray-700">{feedback}</p>
        <button type="button" onClick={nextPractice} className="btn-primary">
          {practiceIndex + 1 >= practice.length ? '查看练习结果' : '下一题'}
        </button>
      </CognitivePracticeFeedback>
    )
  }

  const content = (
    <div className="card p-5 text-center">
      <p className="mb-4 text-sm text-gray-500">
        {phase === 'practice' ? `练习 ${practiceIndex + 1} / ${practice.length}` : `正式步骤 ${trialIndex + 1} / ${sequence.length}`}
        {phase === 'practice' ? (' · ' + currentPracticeItem.part + ' 部分练习不计分') : ` · ${currentFormalItem.part} 部分`}
      </p>
      {phase === 'formal' && !unguided && <p className="mb-3 text-sm text-gray-600">下一目标：{currentFormalItem.label}</p>}
      <div className="pb-3" role="region" aria-label="目标区域"><Board items={items} onAttempt={phase === 'practice' ? (item) => handlePracticeAttempt(item) : handleFormalAttempt} disabled={submitting || retry} /></div>
      {phase === 'formal' && retry && !completionPending && <button onClick={() => void submitFormal(attemptsRef.current)}>重试保存本步</button>}
      {feedback && <p className="mt-3 text-sm text-amber-700">{feedback}</p>}
      {phase === 'practice' && <button type="button" onClick={() => { setFeedback('本题未完成'); setPhase('practice-feedback') }} className="btn-secondary mt-5">本题无法完成</button>}
      {phase === 'formal' && interrupted && <p className="mt-3 text-xs text-amber-700">检测到页面切换，中断状态会随正式试次提交。</p>}
      {phase === 'formal' && completionPending && onTaskComplete && <button type="button" onClick={retryCompletion} className="btn-secondary mt-5">重试完成测评</button>}
    </div>
  )
  return phase === 'formal' ? <CognitiveFocusStage ariaLabel="连线测验正式测验" progress={{ completed: trialIndex, total: sequence.length }}>{content}</CognitiveFocusStage> : content

}
