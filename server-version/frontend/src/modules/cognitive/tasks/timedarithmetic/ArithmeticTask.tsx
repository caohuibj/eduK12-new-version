import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveTaskIntro, CognitiveTaskPanel } from '../shared/CognitiveTaskPresentation'
import { answer, bankVersion, formalItems, gradeNames, makeConfig, normalizeAnswer, practiceItems, versionFor, type Config, type End, type Row, type Block } from './protocol'
import './arithmetic.css'

type Screen='intro'|'practice'|'feedback'|'ready'|'blocked'|'formal'|'saving'|'retry'|'done'
function matches(raw:Record<string,unknown>):raw is Config {
  const c=raw as Config
  if(!Object.prototype.hasOwnProperty.call(gradeNames,c.gradeBand)||!['experience','standard','research'].includes(c.profile)) return false
  const expected=makeConfig(c.gradeBand,c.profile)
  return Object.keys(raw).length===Object.keys(expected).length && Object.entries(expected).every(([key,value])=>key==='report'
    ? c.report?.reportVersion==='3.0.0' && c.report.referenceMode==='none' && Object.keys(c.report).length===2
    : raw[key]===value)
}
function Session({config,taskContext,trialIndex,onTrialComplete,onTaskComplete}:CognitiveTaskProps & {config:Config}) {
  const order=useMemo(()=>formalItems(config.gradeBand,taskContext.randomSeed),[config.gradeBand,taskContext.randomSeed])
  const practice=useMemo(()=>practiceItems(config.gradeBand),[config.gradeBand])
  const [screen,setScreen]=useState<Screen>('intro'), [index,setIndex]=useState(0), [round,setRound]=useState(0), [hits,setHits]=useState(0)
  const [text,setText]=useState(''), [message,setMessage]=useState(''), [remaining,setRemaining]=useState(config.windowMs/1000)
  const [firstTrial]=useState(trialIndex)
  const input=useRef<HTMLInputElement>(null), practiceLock=useRef(false)
  const draft=useRef<{start:number;rows:Row[]}|null>(null), frozen=useRef<Block|null>(null)
  const accepted=useRef(false), saving=useRef(false), mounted=useRef(true)
  const keyboardOnly=taskContext.requiredInput==='KEYBOARD'
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  async function save() {
    if(!frozen.current||saving.current) return
    saving.current=true;setScreen('saving')
    try {
      if(!accepted.current) {
        if(await onTrialComplete(structuredClone(frozen.current))===false) throw Error('保存未确认')
        accepted.current=true
      }
      if(mounted.current) { await onTaskComplete?.(); if(mounted.current) setScreen('done') }
    } catch {if(mounted.current) setScreen('retry')} finally {saving.current=false}
  }
  function end(requested:End, at:number) {
    const active=draft.current
    if(!active||frozen.current) return
    frozen.current={phase:'test',gradeBand:config.gradeBand,bankVersion,startedAtPerfMs:active.start,endedAtPerfMs:at,
      endReason:at-active.start>=config.windowMs?'deadline':requested,rows:structuredClone(active.rows)}
    draft.current=null;void save()
  }
  const endRef=useRef(end)
  endRef.current=end
  useLayoutEffect(()=>{
    if(screen==='practice') {input.current?.focus({preventScroll:true});return}
    if(screen!=='formal'||frozen.current) return
    const now=performance.now()
    draft.current??={start:now,rows:[]}
    const current=draft.current, t=now-current.start
    if(t>=config.windowMs) {endRef.current('deadline',now);return}
    if(current.rows.length===index) current.rows.push({itemId:order[index].id,onsetMs:t,action:'unfinished',digits:null,actionMs:null,invalidInputs:0})
    input.current?.focus({preventScroll:true})
  },[screen,index,order,config.windowMs])
  useEffect(()=>{
    if(screen!=='formal'||!draft.current) return
    const start=draft.current.start
    const timer=window.setInterval(()=>{
      const now=performance.now(), left=config.windowMs-(now-start)
      if(left<=0) endRef.current('deadline',now)
      else setRemaining(Math.ceil(left/1000))
    },200)
    const hide=()=>{if(document.hidden) endRef.current('visibility_lost',performance.now())}
    const blur=()=>endRef.current('window_blur',performance.now())
    document.addEventListener('visibilitychange',hide); window.addEventListener('blur',blur)
    hide()
    return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',hide);window.removeEventListener('blur',blur)}
  },[screen,config.windowMs])
  function act(skip:boolean) {
    const now=performance.now(),active=draft.current
    if(screen==='formal' && (!active||frozen.current)) return
    if(screen==='formal' && active && now-active.start>=config.windowMs) {end('deadline',now);return}
    const row=screen==='formal'?active?.rows[index]:null
    if(screen==='formal' && (!row||row.action!=='unfinished'||row.itemId!==order[index].id)) return
    if(screen==='practice'&&practiceLock.current) return
    const digits=skip?null:normalizeAnswer(text)
    if(!skip && digits===null) {
      if(row) row.invalidInputs++
      setMessage('请输入一至三位非负整数，再确认答案。');input.current?.focus(); return
    }
    if(screen==='practice') {
      practiceLock.current=true
      const shouldSkip=index===2
      const ok=shouldSkip?skip:digits!==null && Number(digits)===answer(practice[index])
      setHits(n=>n+Number(ok))
      setMessage((ok?'操作正确。':'再看一次。')+(shouldSkip?'这道练习需要选择「跳过本题」。':
        practice[index].id+' = '+answer(practice[index])+'，输入结果并确认即可。'))
      setScreen('feedback');return
    }
    if(!row||!active)return
    row.action=skip?'skip':'answer';row.digits=digits;row.actionMs=now-active.start
    if(index+1===order.length) end('bank_exhausted',now)
    else {setIndex(i=>i+1);setText('');setMessage('')}
  }
  function beginPractice() {
    practiceLock.current=false;setIndex(0);setHits(0);setText('');setMessage('');setScreen('practice')
  }
  if(firstTrial!==0) return <p role="alert">无法恢复原计时段，请联系组织者重新安排。</p>
  if(screen==='intro') return <CognitiveTaskIntro title="限时算术答案生成" onAction={beginPractice}
    description={<p>看清算式，自己算出结果，输入整数后确认。先练习两次答题和一次跳过。练习不计入正式记录。</p>}
    hint={<p>本次使用{gradeNames[config.gradeBand]}材料。正式从首题出现开始连续计时{config.windowMs/1000}秒，最多96道。{keyboardOnly?'本次使用键盘，输入数字，按回车确认；可用 Tab 选中跳过再按回车。':'使用数字键盘输入，按回车或「确认答案」提交。'} 不会的可跳过。开始后不暂停，切换页面或窗口会提前结束。</p>}
    example={<p>例如，2 + 1 = ? 输入 3，再确认。确认之前可以删除重填。</p>}/>
  const isPractice=screen==='practice'
  const current=isPractice?practice[index]:order[index]
  return <CognitiveTaskPanel ariaLabel="限时算术答案生成"><section className="arithmetic-task" data-cognitive-task-root="true">
    {(screen==='formal'||isPractice) && <>
      <div className="arithmetic-progress"><strong>{isPractice?'练习 '+(index+1)+' / 3':'正式作答 · 第'+(index+1)+'题'}</strong>
        {!isPractice&&<span aria-label="剩余时间">剩余 {remaining} 秒</span>}</div>
      {isPractice&&index===2&&<p>这一题练习跳过。请使用「跳过本题」。</p>}
      <p className="arithmetic-item" data-arithmetic-expression="true" aria-live="polite">{current.a} {current.op} {current.b} = ?</p>
      <form onSubmit={e=>{e.preventDefault();act(false)}} onClickCapture={e=>{if(keyboardOnly&&e.detail>0&&e.target instanceof HTMLButtonElement){e.preventDefault();e.stopPropagation()}}}>
        <label>你的答案<input ref={input} value={text} type="text" inputMode={keyboardOnly?'none':'numeric'} maxLength={16} autoComplete="off" aria-label="输入整数答案"
          onChange={e=>{setText(e.target.value);setMessage('')}} onKeyDown={e=>{if(e.key==='Enter' && (e.repeat||e.nativeEvent.isComposing)) e.preventDefault()}}/></label>
        {message&&<p role="alert">{message}</p>}
        <button type="submit">确认答案</button><button type="button" onClick={()=>act(true)}>跳过本题</button>
      </form>
    </>}
    {screen==='feedback'&&<><h2>练习反馈</h2><p>{message}</p>
      <button type="button" onClick={()=>{
        if(index<2) {setIndex(i=>i+1);practiceLock.current=false;setText('');setMessage('');setScreen('practice')}
        else if(hits===3) setScreen('ready')
        else if(round>=2) setScreen('blocked')
        else {setRound(r=>r+1);beginPractice()}
      }}>{index<2?'下一道练习':hits===3?'准备正式作答':round>=2?'查看练习结果':'重新练习'}</button></>}
    {screen==='blocked'&&<><h2>本次停在练习阶段</h2><p>请与组织者核对材料、输入与跳过操作，再重新尝试。</p></>}
    {screen==='ready'&&<><h2>准备正式作答</h2><p>时间为{config.windowMs/1000}秒，确认后即进入下一题。正式阶段不逐题提示对错。</p>
      <button className="arithmetic-primary" type="button" onClick={()=>{setIndex(0);setText('');setMessage('');setScreen('formal')}}>开始正式计时</button></>}
    {screen==='saving'&&<p role="status">计时段已结束，正在保存。</p>}
    {screen==='retry'&&<><p role="alert">保存尚未确认，原记录已保留。</p><button onClick={()=>void save()}>重试保存</button></>}
    {screen==='done'&&<p role="status">作答已保存，正在读取本次报告。</p>}
  </section></CognitiveTaskPanel>
}
export function ArithmeticTask(props:CognitiveTaskProps) {
  const t=props.taskContext
  if(t.testType!=='timedarithmetic'||t.engineVersion!=='1.0.0'||t.scoringVersion!=='1.0.0'||!t.randomSeed||t.randomSeed.length>256||
    !matches(t.config)||t.configVersion!==versionFor(t.config.gradeBand)) return <p role="alert">冻结的年级材料或时限不匹配，请联系施测者。</p>
  return <Session key={JSON.stringify([t.sessionId,t.attemptNo,t.configVersion,t.config.profile,t.randomSeed])} {...props} config={t.config}/>
}
