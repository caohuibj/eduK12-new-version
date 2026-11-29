import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CognitiveTaskExample, CognitiveTaskIntro, CognitiveTaskPanel } from '../shared/CognitiveTaskPresentation'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { practiceItems } from './bank'
import { bankVersion, gradeNames, readingConfig, readingConfigVersion, readingOrder, type ReadingBlock, type ReadingConfig, type ReadingEndReason, type ReadingRow } from './protocol'
import './reading.css'

type Screen = 'intro' | 'practice' | 'feedback' | 'ready' | 'reading' | 'saving' | 'retry' | 'final-retry' | 'finished'
type Draft = { start: number; rows: ReadingRow[] }
function validConfig(value: Record<string,unknown>): value is ReadingConfig {
  if (!Object.prototype.hasOwnProperty.call(gradeNames,String(value.gradeBand)) || !['experience','standard','research'].includes(String(value.profile))) return false
  const config = value as unknown as ReadingConfig
  const expected = readingConfig(config.gradeBand,config.profile)
  return Object.keys(value).length === Object.keys(expected).length && value.windowMs === expected.windowMs && value.itemLimit === expected.itemLimit
    && value.minimumGrade === expected.minimumGrade && value.maximumGrade === expected.maximumGrade
    && value.totalTrials === 1 && value.bankVersion === bankVersion && config.report?.reportVersion === '3.0.0' && config.report.referenceMode === 'none' && Object.keys(config.report).length === 2
}
function ReadingSession({ taskContext,trialIndex,onTrialComplete,onTaskComplete,config }: CognitiveTaskProps & {config:ReadingConfig}) {
  const [screen,setScreen] = useState<Screen>('intro')
  const [practiceIndex,setPracticeIndex] = useState(0)
  const [practiceChoice,setPracticeChoice] = useState<boolean | null>(null)
  const [itemIndex,setItemIndex] = useState(0)
  const [remaining,setRemaining] = useState(config.windowMs / 1000)
  const [initialIndex] = useState(trialIndex)
  const order = useMemo(()=>readingOrder(config.gradeBand,taskContext.randomSeed),[config.gradeBand,taskContext.randomSeed])
  const practice = practiceItems[config.gradeBand]
  const draft = useRef<Draft | null>(null)
  const payload = useRef<ReadingBlock | null>(null)
  const trialAccepted = useRef(false)
  const submitting = useRef(false)
  const busyPractice = useRef(false)
  const mounted = useRef(true)
  const keyboardOnly = taskContext.requiredInput === 'KEYBOARD'
  useEffect(()=>{ mounted.current=true;return()=>{mounted.current=false} },[])

  async function save() {
    if (!payload.current || submitting.current) return
    submitting.current=true
    setScreen('saving')
    try {
      if (!trialAccepted.current) {
        if (await onTrialComplete(structuredClone(payload.current)) === false) throw Error('记录保存未确认')
        trialAccepted.current=true
      }
      if (!mounted.current) return
      await onTaskComplete?.()
      if (mounted.current) setScreen('finished')
    } catch { if (mounted.current) setScreen(trialAccepted.current?'final-retry':'retry') }
    finally { submitting.current=false }
  }
  function end(requested: ReadingEndReason, now: number) {
    const active=draft.current
    if (!active || payload.current) return
    const elapsed=now-active.start
    const endReason=elapsed >= config.windowMs ? 'deadline' : requested
    payload.current={
      phase:'test',gradeBand:config.gradeBand,bankVersion,startedAtPerfMs:active.start,endedAtPerfMs:now,
      responseDurationMs:endReason === 'deadline' ? config.windowMs : elapsed,endReason,
      interrupted:endReason === 'window_blur' || endReason === 'visibility_lost',rows:structuredClone(active.rows),
    }
    draft.current=null
    void save()
  }
  const endRef=useRef(end)
  endRef.current=end

  // Start the clock only when the first formal sentence is mounted. Pending navigation and all practice are outside the clock.
  useLayoutEffect(()=>{
    if (screen!=='reading' || payload.current) return
    const now=performance.now()
    draft.current ??= {start:now,rows:[]}
    const active=draft.current
    const onsetMs=now-active.start
    if (onsetMs>=config.windowMs) { endRef.current('deadline',now); return }
    if (active.rows.length===itemIndex) active.rows.push({itemId:order[itemIndex].id,onsetMs,action:'unfinished',choice:null,actionMs:null})
  },[screen,itemIndex,order,config.windowMs])
  useEffect(()=>{
    if (screen!=='reading' || !draft.current || payload.current) return
    const started=draft.current.start
    const tick=()=>{
      const now=performance.now(), left=config.windowMs-(now-started)
      if (left<=0) endRef.current('deadline',now)
      else setRemaining(Math.ceil(left/1000))
    }
    const timer=window.setInterval(tick,200)
    const hide=()=>{ if (document.hidden) endRef.current('visibility_lost',performance.now()) }
    const blur=()=>endRef.current('window_blur',performance.now())
    window.addEventListener('blur',blur)
    document.addEventListener('visibilitychange',hide)
    if (document.hidden) hide()
    return ()=>{clearInterval(timer);window.removeEventListener('blur',blur);document.removeEventListener('visibilitychange',hide)}
  },[screen,config.windowMs])

  function respond(choice: boolean | null) {
    if (screen==='practice') {
      if (choice===null || busyPractice.current) return
      busyPractice.current=true
      setPracticeChoice(choice);setScreen('feedback');return
    }
    const active=draft.current
    if (screen!=='reading' || !active || payload.current) return
    const now=performance.now()
    const elapsed=now-active.start
    // The deadline applies to the event itself even if a throttled timer callback has not yet run.
    if (elapsed>=config.windowMs) { end('deadline',now);return }
    const current=active.rows[itemIndex]
    if (!current || current.action!=='unfinished' || current.itemId!==order[itemIndex].id) return
    current.action=choice===null?'skip':'judgment'
    current.choice=choice
    current.actionMs=elapsed
    if (itemIndex+1===order.length) end('bank_exhausted',now)
    else setItemIndex(itemIndex+1)
  }
  const respondRef=useRef(respond)
  respondRef.current=respond
  useEffect(()=>{
    if (screen!=='practice' && screen!=='reading') return
    const key=(event: KeyboardEvent)=>{
      if (event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
      const pressed=event.key.toLowerCase()
      if (pressed==='f' || pressed==='j' || (pressed==='s' && screen==='reading')) {
        event.preventDefault()
        respondRef.current(pressed==='s'?null:pressed==='f')
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[screen])
  const begin=useCallback(()=>{busyPractice.current=false;setScreen('practice')},[])
  if (initialIndex!==0) return <p role="alert">原计时段无法在新页面恢复，请联系施测者重新安排。</p>
  if (screen==='intro') return <CognitiveTaskIntro title="限时句子默读" onAction={begin}
    description={<><p>默读屏幕上的一句话，然后判断它是否符合日常常识。先练习2句，练习会告诉你答案。</p>
      <p>本次使用{gradeNames[config.gradeBand]}材料。正式作答限时{config.windowMs/1000}秒，计时从第一句出现时开始。尽量读准，也尽量多读几句。</p></>}
    hint={<><p>{keyboardOnly?'本次使用键盘。按 F 选「符合常识」，按 J 选「不符合常识」。':'可以点选按钮，也可以按 F 选「符合常识」，按 J 选「不符合常识」。'} 正式阶段遇到拿不准的句子可以按 S 跳过。已经作出的选择无法更改。</p>
      <p>正式开始前可以休息。开始后不能暂停，换到别的页面或窗口会让本次计时提前结束。时间到会自动保存，还没答的句子单独记录。</p></>}
    example={<CognitiveTaskExample steps={[{label:'默读',value:'关上水龙头，水就不再从龙头里流出。',state:'observe'},{label:'判断',value:'想一想日常经验',state:'observe'},{label:'选择',value:'符合常识',state:'respond'}]} result="例句说的事情与日常经验相符，因此选「符合常识」。"/>}/>
  return <CognitiveTaskPanel ariaLabel="限时句子默读"><div className="sentence-fluency" data-cognitive-task-root="true">
    {(screen==='practice'||screen==='reading') && <>
      <div className="sentence-fluency-progress"><span>{screen==='practice'?'练习 '+(practiceIndex+1)+' / 2':'正式作答 · 第'+(itemIndex+1)+'句'}</span>
        {screen==='reading' && <span aria-label="剩余时间">剩余 {remaining} 秒</span>}</div>
      <p className="sentence-fluency-text" aria-live="polite">{(screen==='practice'?practice[practiceIndex]:order[itemIndex]).text}</p>
      <div className="sentence-fluency-choices" onClickCapture={e=>{if(keyboardOnly && e.detail>0){e.preventDefault();e.stopPropagation()}}}>
        <button type="button" onClick={()=>respond(true)}>符合常识</button>
        <button type="button" onClick={()=>respond(false)}>不符合常识</button>
        {screen==='reading' && <button type="button" className="sentence-fluency-skip" onClick={()=>respond(null)}>跳过本句</button>}
      </div><p className="sentence-fluency-keys">F 符合 · J 不符合{screen==='reading'?' · S 跳过':''}</p>
    </>}
    {screen==='feedback' && <><h2>练习反馈</h2><p>{practice[practiceIndex].text}</p>
      <p>{practiceChoice===practice[practiceIndex].truth?'这次判断正确。':'再想一想。'}这句话{practice[practiceIndex].truth?'符合':'不符合'}常识。</p>
      <button type="button" onClick={()=>{if(practiceIndex===0){busyPractice.current=false;setPracticeIndex(1);setScreen('practice')}else setScreen('ready')}}>{practiceIndex===0?'下一道练习':'准备正式作答'}</button></>}
    {screen==='ready' && <><h2>准备正式作答</h2><p>限时{config.windowMs/1000}秒。现在可以先休息。开始后请留在本页，换到别的页面或窗口会让这次作答提前结束。正式阶段不会逐句提示对错。</p><button type="button" onClick={()=>setScreen('reading')}>开始正式计时</button> <button type="button" className="sentence-fluency-secondary" onClick={()=>{setPracticeIndex(0);busyPractice.current=false;setScreen('practice')}}>再练两句</button></>}
    {screen==='saving' && <p role="status">{payload.current?.interrupted?'你离开了作答页面，计时已提前结束，正在保存已有记录。':'计时段已结束，正在保存作答。'}</p>}
    {(screen==='retry'||screen==='final-retry') && <><p role="alert">提交尚未确认。请保持页面打开，重试原记录。</p><button type="button" onClick={()=>void save()}>重试保存</button></>}
    {screen==='finished' && <p role="status">{payload.current?.interrupted?'本次提前结束，已有记录已保存。':'已完成限时默读，正在读取本次报告。'}</p>}
  </div></CognitiveTaskPanel>
}
export function ReadingTask(props: CognitiveTaskProps) {
  const t=props.taskContext
  if (t.testType!=='sentencereadingfluency' || t.engineVersion!=='1.0.0' || t.scoringVersion!=='1.0.0' || !t.randomSeed || t.randomSeed.length>256
    || !validConfig(t.config) || t.configVersion!==readingConfigVersion(t.config.gradeBand)) return <p role="alert">限时默读的冻结设置与材料不匹配，请联系施测者。</p>
  return <ReadingSession key={JSON.stringify([t.sessionId,t.attemptNo,t.configVersion,t.config.profile,t.randomSeed])} {...props} config={t.config}/>
}
