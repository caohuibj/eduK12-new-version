import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChoiceTask } from '../ChoiceTask'
import { ChoiceTrial, type Observation } from '../ChoiceTrial'
import { formalPlan, practicePlan, type ResponseKey } from '../protocol'
import fixture from '../../../../../../../backend/src/modules/cognitive/tasks/choicert/fixtures/1.0.0-1.0.0.json'

const seed = fixture.cases[0].input.randomSeed
const context = { testType:'choicert',engineVersion:'1.0.0',scoringVersion:'1.0.0',configVersion:'1.0.0',sessionId:'s',attemptNo:1,randomSeed:seed,config:{totalTrials:32} }
const epoch = 1800000000000
beforeEach(() => {
  vi.useFakeTimers({now:epoch,toFake:['Date','setTimeout','clearTimeout']})
  vi.spyOn(performance,'now').mockImplementation(() => Date.now()-epoch)
  vi.spyOn(window,'requestAnimationFrame').mockImplementation(cb => window.setTimeout(() => cb(performance.now()),1))
  vi.spyOn(window,'cancelAnimationFrame').mockImplementation(id => window.clearTimeout(id))
})
afterEach(() => {cleanup();vi.restoreAllMocks();vi.useRealTimers()})
const tick = (time:number) => act(() => {vi.advanceTimersByTime(time)})
function press(key:ResponseKey, repeat=false) {
  const event = new KeyboardEvent('keydown',{key:key.toLowerCase(),repeat,bubbles:true})
  Object.defineProperty(event,'timeStamp',{value:performance.now()})
  fireEvent(window,event)
}
function practice(round:number, pass:boolean) {
  fireEvent.click(screen.getByRole('button',{name:'开始练习'}))
  for (const [i,stimulus] of practicePlan(seed,round).entries()) {
    if (pass) { tick(stimulus.foreperiodMs + 350); press(stimulus.target) }
    else tick(5000)
    expect(screen.getByLabelText(pass ? '练习解析：正确' : '练习解析：错误')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:i === 7 ? '查看练习结果' : '继续下一题'}))
  }
}
describe('形状选择反应时 runner', () => {
  it('matches the independently pinned backend stimuli, including the foreperiod', () => {
    expect(formalPlan(seed,32)).toEqual(fixture.cases[0].input.trials.map(({payload:p}) => ({condition:p.condition,target:p.target,foreperiodMs:p.foreperiodMs})))
  })
  it('records stage-specific timing, skips key repeats and excludes interrupted trials', () => {
    const stimulus = practicePlan(seed,0)[0]
    const done = vi.fn<(value:Observation)=>void>()
    render(<ChoiceTrial stimulus={stimulus} practice={false} keyboardOnly onFinish={done}/>)
    press(stimulus.target)
    tick(stimulus.foreperiodMs+2)
    expect(document.querySelector('[data-choice-stage="target"]')).toHaveAttribute('data-choice-target',stimulus.target)
    tick(200); press(stimulus.target,true)
    fireEvent(window,new Event('blur'))
    expect(done).not.toHaveBeenCalled()
    press(stimulus.target); press(stimulus.target)
    expect(done).toHaveBeenCalledTimes(1)
    const row = done.mock.calls[0][0]
    expect(row).toMatchObject({premature:true,interrupted:true,answer:{key:stimulus.target,input:'keyboard'}})
    expect(row.answer!.atMs - row.targetAtMs).toBe(200)
  })
  it('records touch from the visible response position and ignores an inactive two-choice key', () => {
    const stimulus = practicePlan(seed,0)[0]
    const onFinish = vi.fn<(row:Observation)=>void>()
    render(<ChoiceTrial stimulus={stimulus} practice={false} keyboardOnly={false} onFinish={onFinish}/>)
    expect(screen.getAllByRole('button')).toHaveLength(2)
    tick(stimulus.foreperiodMs + 302)
    press('F')
    expect(onFinish).not.toHaveBeenCalled()
    const touch = new Event('pointerdown',{bubbles:true,cancelable:true})
    Object.defineProperties(touch,{
      pointerType:{value:'touch'}, isPrimary:{value:true}, button:{value:0}, timeStamp:{value:performance.now()},
    })
    fireEvent(screen.getByRole('button',{name:new RegExp(stimulus.target + '$')}),touch)
    expect(onFinish.mock.calls[0][0].answer).toMatchObject({key:stimulus.target,input:'touch'})
  })
  it('separates three failed practice rounds from the formal session and accepts actual timeouts', () => {
    const save=vi.fn()
    render(<ChoiceTask taskContext={context} trialIndex={0} onTrialComplete={save}/>)
    for (let round=0;round<3;round++) {
      practice(round,false)
      if (round<2) fireEvent.click(screen.getByRole('button',{name:/重新练习/}))
    }
    expect(screen.getByText('本次停在练习阶段')).toBeVisible()
    expect(save).not.toHaveBeenCalled()
  })
  it('commits 32 formal records, reuses a failed save, and submits once after the four blocks', async () => {
    const persisted:Record<string, unknown>[] = []
    const attempts:Record<string,unknown>[] = []
    const completed=vi.fn().mockResolvedValue(undefined)
    function Host() {
      const [i,advance]=useState(0)
      return <ChoiceTask taskContext={context} trialIndex={i} onTaskComplete={completed} onTrialComplete={async record => {
        attempts.push(record)
        if (attempts.length===1) return false
        persisted.push(record); advance(n=>n+1); return true
      }}/>
    }
    render(<Host/>)
    practice(0,true)
    expect(attempts).toHaveLength(0)
    fireEvent.click(screen.getByRole('button',{name:'开始正式测验'}))
    for (const [i,stimulus] of formalPlan(seed,32).entries()) {
      if (i%8===0) fireEvent.click(screen.getByRole('button',{name:'开始本组'}))
      tick(stimulus.foreperiodMs+302)
      await act(async()=>{press(stimulus.target)})
      if (!i) {
        await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'重试保存'}))})
        expect(attempts[0]).toEqual(attempts[1])
      }
    }
    expect(completed).toHaveBeenCalledTimes(1)
    expect(persisted).toHaveLength(32)
  })
})
