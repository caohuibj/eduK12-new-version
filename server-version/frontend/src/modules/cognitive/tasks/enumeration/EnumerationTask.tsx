import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CognitiveTaskStartContext, useCognitiveTaskInitialAction } from '../shared/CognitiveTaskPresentation'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { EnumerationCalibration } from './EnumerationCalibration'
import { EnumerationCapture, drawEnumerationFrame, type EnumerationRecord, type EnumerationStage } from './capture'
import { enumerationArtifact, enumerationDigest, enumerationGeometry, enumerationStartBlock, readEnumerationViewport,
  type EnumerationCalibration as Calibration, type EnumerationContext } from './display'
import { calibrationFacts, enumerationConfig, enumerationPlan, enumerationValuesEqual, type EnumerationInput, type EnumerationConfig } from './protocol'
import './enumeration.css'

type Screen = 'intro' | 'setup' | 'ready' | 'running' | 'practice-feedback' | 'saving' | 'save-error' | 'final-error' | 'complete'
function Instructions({ config, keyboardOnly }: { config: EnumerationConfig; keyboardOnly: boolean }) {
  return <><h1>短时点数判断</h1><p>请看中央的十字。灰色方块里会闪过白色圆点，接着会出现黑白花纹。等花纹消失，报出你刚才看到的点数。</p>
    <p>用方向键调整滑杆，在1到15之间选一个整数，再按 Tab 移到「确认点数」后按回车。{keyboardOnly ? '本次作答只使用键盘。' : '也可以拖动滑杆，再点确认按钮。'}滑杆每轮的初值都不同。</p>
    <p>例如，你觉得有4个点，就把滑杆调到4再确认。先做3轮显示较慢的练习，每轮都能核对答案。正式作答共{config.totalTrials}轮，圆点闪得更快，完成后统一查看报告。</p>
    <figure className="enum-example" aria-label="操作示例：先看十字，短暂看到4个白点，等待黑白纹理消失，选择4并确认。">
      <figcaption>示例 · 如果刚才看到了4个点</figcaption>
      <div aria-hidden="true"><span><b>＋</b>看中央</span><span><b className="enum-four">● ●<br/>● ●</b>看白点</span><span><b className="enum-pattern"/>等花纹消失</span><span><b>4</b>确认点数</span></div>
    </figure>
    <p>准备好一把实体尺，用来测量屏幕上的线段和眼睛到屏幕的距离。</p></>
}

function EnumerationSession({ taskContext, trialIndex, onTrialComplete, onTaskComplete, config }: CognitiveTaskProps & { config: EnumerationConfig }) {
  const { disabled: hostDisabled } = React.useContext(CognitiveTaskStartContext)
  const keyboardOnly = taskContext.requiredInput === 'KEYBOARD'
  const [screen, setScreen] = useState<Screen>('intro')
  const begin = useCognitiveTaskInitialAction(() => setScreen('setup'))
  const [calibration, setCalibration] = useState<Calibration | null>(null)
  const [practice, setPractice] = useState<number | null>(0)
  const [attempt, setAttempt] = useState(0)
  const [stage, setStage] = useState<EnumerationStage>('pending')
  const [slider, setSlider] = useState(1)
  const [lastPractice, setLastPractice] = useState<EnumerationRecord | null>(null)
  const [lastAck, setLastAck] = useState(-1)
  const [issue, setIssue] = useState('')
  const [initialIndex] = useState(trialIndex)
  const root = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), range = useRef<HTMLInputElement>(null)
  const capture = useRef<EnumerationCapture | null>(null), pending = useRef<Record<string, unknown> | null>(null)
  const input = useRef<EnumerationInput>('keyboard'), wasInterrupted = useRef(false), busy = useRef(false), mounted = useRef(true)
  const context = useMemo<EnumerationContext>(() => ({ contextId: taskContext.sessionId, attemptId: String(taskContext.attemptNo),
    randomSeed: taskContext.randomSeed, language: 'zh', config, calibration, recipe: config.stimulusRecipe }),
    [taskContext.sessionId, taskContext.attemptNo, taskContext.randomSeed, config, calibration])
  const artifact = useMemo(() => calibration ? enumerationArtifact(context) : null, [context, calibration])
  const geometry = calibration ? enumerationGeometry(calibration, config.stimulusRecipe) : null
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  function displayIssue() {
    const width = Math.min(root.current?.clientWidth || window.innerWidth, window.innerWidth) - 40
    return enumerationStartBlock(context, readEnumerationViewport(), width, window.innerHeight - 220)
  }
  async function complete() {
    setScreen('saving')
    try {
      await onTaskComplete?.()
      if (mounted.current) setScreen('complete')
    } catch { if (mounted.current) setScreen('final-error') }
  }
  async function submit() {
    if (!pending.current || busy.current) return
    const payload = pending.current
    const index = (payload.plan as { trialIndex: number }).trialIndex
    busy.current = true
    setScreen('saving')
    try {
      if (await onTrialComplete(structuredClone(payload)) === false) throw Error('unconfirmed')
      if (!mounted.current) return
      pending.current = null
      setLastAck(index)
      if (index + 1 === config.totalTrials) await complete()
      else setScreen('ready')
    } catch { if (mounted.current) setScreen('save-error') }
    finally { busy.current = false }
  }
  function finish(value: EnumerationCapture) {
    if (capture.current !== value || !calibration) return
    capture.current = null
    const record = value.record()
    if (practice !== null) { setLastPractice(record); setScreen('practice-feedback'); return }
    const { id, source: _source, ...settings } = calibration
    pending.current = { ...record.core, calibrationReference: id, display: { ...settings, stimulusSeed: record.stimulus.seed } }
    wasInterrupted.current = record.raw.completion !== 'confirmed'
    void submit()
  }
  const finishRef = useRef(finish)
  finishRef.current = finish
  function start() {
    if (capture.current || !artifact || !geometry || !calibration || pending.current || busy.current) return
    if (displayIssue()) { setIssue('显示区域或缩放已改变。请恢复校准时的窗口尺寸、方向和缩放后重试。'); return }
    const phase = practice === null ? 'test' : 'practice'
    const index = practice ?? trialIndex
    const plan = enumerationPlan(config, taskContext.randomSeed, index, phase)
    const id = phase === 'test' ? 'test-' + index : 'practice-' + index + '-' + attempt
    capture.current = new EnumerationCapture(context, plan, id, artifact.artifactHash, phase === 'test' ? 0 : attempt)
    setIssue(''); setStage('pending'); setSlider(plan.sliderInitialValue); setScreen('running')
  }
  useEffect(() => {
    if (screen !== 'running' || !artifact || !calibration || !capture.current || !geometry) return
    const active = capture.current
    const ctx = canvas.current?.getContext('2d')
    let token = 0
    function interrupt(reason: 'window_blur' | 'visibility_lost' | 'viewport_changed' | 'runner_restart') {
      if (capture.current !== active || active.stage === 'complete') return
      active.interrupt(reason, performance.now()); finishRef.current(active)
    }
    if (!ctx || document.hidden) { interrupt(document.hidden ? 'visibility_lost' : 'runner_restart'); return }
    const paint = () => {
      if (capture.current !== active) return
      const previous = active.stage
      const next = active.frame(performance.now())
      if (next === 'complete') { finishRef.current(active); return }
      // Static pixels persist between draws. Observe every frame and draw at each phase transition.
      if (next !== previous) { drawEnumerationFrame(ctx, active, artifact, geometry.fieldCssPx, calibration.devicePixelRatio); setStage(next) }
      if (next !== 'response') token = requestAnimationFrame(paint)
    }
    const blur = () => interrupt('window_blur')
    const hide = () => { if (document.hidden) interrupt('visibility_lost') }
    const resize = () => { if (displayIssue()) interrupt('viewport_changed') }
    window.addEventListener('blur', blur); window.addEventListener('resize', resize); window.visualViewport?.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', hide)
    token = requestAnimationFrame(paint)
    return () => { cancelAnimationFrame(token); window.removeEventListener('blur', blur); window.removeEventListener('resize', resize)
      window.visualViewport?.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', hide) }
  }, [screen, artifact])
  useEffect(() => { if (stage === 'response' && screen === 'running') range.current?.focus({preventScroll:true}) }, [stage, screen])
  function premature(source: EnumerationInput) {
    const active = capture.current
    if (!active || active.stage === 'response' || active.stage === 'complete') return
    active.premature(source, performance.now())
    if (active.core.timingFacts.overflow) finish(active)
  }

  if (initialIndex !== 0) return <p role="alert">正式作答已开始。请由施测者通过恢复流程重新安排本次作答。</p>
  return <section ref={root} className="enumeration-candidate" data-stage={stage} data-cognitive-task-root="true"
    onKeyDownCapture={e => { if (['Enter',' ','Home','End','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) premature('keyboard') }}
    onClickCapture={e => { if (keyboardOnly && screen === 'running' && e.detail > 0) { e.preventDefault(); e.stopPropagation() } }}
    onPointerDownCapture={e => { if (keyboardOnly && screen === 'running') { e.preventDefault(); e.stopPropagation(); return }
      if (e.button === 0) premature(e.pointerType === 'touch' ? 'touch' : 'pointer') }}>
    {screen === 'intro' && <><Instructions config={config} keyboardOnly={keyboardOnly}/><button disabled={hostDisabled} onClick={begin}>查看屏幕设置</button></>}
    {screen === 'setup' && <EnumerationCalibration recipe={config.stimulusRecipe} onConfirm={v => {
      setCalibration({ ...v, id: enumerationDigest(calibrationFacts(v)) }); setScreen('ready')
    }}/>}
    {screen === 'ready' && <>
      <h2>{practice === null ? '正式作答' : '点数练习'}</h2><p>{practice === null ? '第' + (trialIndex + 1) + '轮，共' + config.totalTrials + '轮' : '练习第' + (practice + 1) + '轮，共3轮'}</p>
      {practice === null && trialIndex > 0 && trialIndex % 25 === 0 && <p>上一组已完成。可以休息一下，准备好后再继续。</p>}
      {wasInterrupted.current && <p>上轮中断，已保留原记录。此轮使用新的点阵。</p>}
      <p>保持刚才测量的观看距离，目光看向中央。</p>
      {issue && <p role="alert">{issue}</p>}
      <button disabled={practice === null && trialIndex <= lastAck} onClick={start}>{practice === null ? '开始本轮作答' : '开始本轮练习'}</button>
    </>}
    {screen === 'running' && geometry && calibration && <><p>{practice === null ? '正式作答' : '练习'} · 第{(practice ?? trialIndex) + 1}轮</p>
      <div className="enum-field-space"><canvas ref={canvas} aria-hidden="true" width={Math.ceil(geometry.fieldCssPx * calibration.devicePixelRatio)} height={Math.ceil(geometry.fieldCssPx * calibration.devicePixelRatio)} style={{width:geometry.fieldCssPx,height:geometry.fieldCssPx}}/></div>
      <div className="enum-response" aria-hidden={stage !== 'response'}>
      <label htmlFor="enum-value">刚才有几个点？</label><output htmlFor="enum-value">{slider}</output>
      <input id="enum-value" ref={range} type="range" min={1} max={15} step={1} value={slider} disabled={stage !== 'response'}
        onPointerDown={e => { input.current = e.pointerType === 'touch' ? 'touch' : 'pointer' }} onKeyDown={() => { input.current = 'keyboard' }}
        onChange={e => { const active = capture.current; if (!active) return
          if (active.change(Number(e.currentTarget.value), input.current, performance.now())) setSlider(active.sliderValue)
          if (active.stage === 'complete') finish(active)
        }}/>
      <button disabled={stage !== 'response'} onPointerDown={e => { input.current = e.pointerType === 'touch' ? 'touch' : 'pointer' }}
        onKeyDown={() => { input.current = 'keyboard' }} onClick={() => { const active = capture.current; if (active?.confirm(input.current, performance.now())) finish(active) }}>确认点数</button></div>
    </>}
    {screen === 'practice-feedback' && lastPractice && <><h2>练习记录</h2>
      {lastPractice.core.responseValue === null ? <><p>本轮练习中断，请保持屏幕设置，准备好后再做一遍。</p><button onClick={() => { setAttempt(n => n + 1); setScreen('ready') }}>重做本轮练习</button></>
      : <><p>刚才有{lastPractice.core.plan.targetValue}个点，你报告了{lastPractice.core.responseValue}个。</p>
      {lastPractice.core.responseValue !== lastPractice.core.plan.targetValue && <p>以刚才看到的点数为准，先调整滑杆，再确认。</p>}
      <button onClick={() => { setPractice(practice === 2 ? null : (practice ?? 0) + 1); setAttempt(0); setScreen('ready') }}>{practice === 2 ? '进入正式作答' : '下一轮练习'}</button></>}
    </>}
    {screen === 'saving' && <p role="status">正在保存，请保持页面打开。</p>}
    {screen === 'save-error' && <><p role="alert">这轮作答尚未确认，请重试保存原记录。</p><button onClick={() => void submit()}>重试保存</button></>}
    {screen === 'final-error' && <><p role="alert">提交尚未确认，本次作答已保留。</p><button onClick={() => void complete()}>重试提交</button></>}
    {screen === 'complete' && <p role="status">正式作答已完成，正在读取本次报告。</p>}
  </section>
}
export function EnumerationTask(props: CognitiveTaskProps) {
  const c = props.taskContext
  const config = c.config as unknown as EnumerationConfig
  if (c.testType !== 'enumeration' || c.engineVersion !== '1.0.0' || c.scoringVersion !== '1.0.0' || c.configVersion !== '1.0.0'
    || !c.randomSeed || c.randomSeed.length > 256 || !['experience','research'].includes(config?.profile)
    || !enumerationValuesEqual(config, enumerationConfig(config.profile))) return <p role="alert">点数测验的冻结设置不匹配，请联系施测者。</p>
  return <EnumerationSession key={JSON.stringify([c.sessionId,c.attemptNo,c.randomSeed,c.configVersion,config.profile])} {...props} config={config}/>
}
