import React from 'react'
import { act,cleanup,fireEvent,render,screen } from '@testing-library/react'
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest'
import type { CognitiveTaskProps } from '../../../core/runner.types'
import { CognitiveTaskStartContext } from '../../shared/CognitiveTaskPresentation'
import { ReadingTask } from '../ReadingTask'
import { readingConfig,readingOrder,readingConfigVersion, type ReadingBlock } from '../protocol'
import { readingBanks,practiceItems, type GradeBand } from '../bank'
import { readingBanks as serverBanks,practiceItems as serverPractice } from '../../../../../../../backend/src/modules/cognitive/tasks/sentencereadingfluency/bank'
import { readingOrder as serverOrder } from '../../../../../../../backend/src/modules/cognitive/tasks/sentencereadingfluency/protocol'
import { scoreReading } from '../../../../../../../backend/src/modules/cognitive/tasks/sentencereadingfluency/scorer'

const seed='actual-browser-test'
let now=0
beforeEach(()=>{now=0;vi.useFakeTimers();vi.spyOn(performance,'now').mockImplementation(()=>now)})
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks()})
const config=readingConfig('g1-2','experience')
function renderTask(overrides: Partial<CognitiveTaskProps>={}) {
  const onTrialComplete=vi.fn().mockResolvedValue(true),onTaskComplete=vi.fn().mockResolvedValue(undefined),start=vi.fn()
  const props:CognitiveTaskProps={taskContext:{testType:'sentencereadingfluency',engineVersion:'1.0.0',scoringVersion:'1.0.0',configVersion:readingConfigVersion(config.gradeBand),
    sessionId:'reading-session',attemptNo:1,randomSeed:seed,config},trialIndex:0,onTrialComplete,onTaskComplete,...overrides}
  render(<CognitiveTaskStartContext.Provider value={{onInitialAction:start}}><ReadingTask {...props}/></CognitiveTaskStartContext.Provider>)
  return {onTrialComplete,onTaskComplete,start}
}
function button(name:string) { fireEvent.click(screen.getByRole('button',{name})) }
function practiceAndStart() {
  button('开始练习')
  fireEvent.keyDown(window,{key:'f'})
  button('下一道练习')
  button('不符合常识')
  button('准备正式作答')
  now=120000
  button('开始正式计时')
}
describe('ReadingTask',()=>{
  it('keeps the identical original bank and seeded sequence for all three grades on both sides',()=>{
    expect(readingBanks).toEqual(serverBanks);expect(practiceItems).toEqual(serverPractice)
    for(const band of Object.keys(readingBanks) as GradeBand[]){
      expect(readingOrder(band,seed)).toEqual(serverOrder(band,seed))
      expect(readingOrder(band,seed)).toHaveLength(48)
    }
  })
  it('starts the host once, accepts slow reading until the deadline, and rejects a late answer before the next timer fires',async()=>{
    const {onTrialComplete,onTaskComplete,start}=renderTask()
    practiceAndStart()
    expect(start).toHaveBeenCalledOnce();expect(onTrialComplete).not.toHaveBeenCalled()
    const order=readingOrder('g1-2',seed)
    expect(screen.getByText(order[0].text)).toBeTruthy()
    now+=58000
    fireEvent.keyDown(window,{key:order[0].truth?'f':'j'})
    expect(screen.getByText(order[1].text)).toBeTruthy()
    now+=2000
    await act(async()=>{button('符合常识')})
    expect(onTaskComplete).toHaveBeenCalledOnce()
    const block=onTrialComplete.mock.calls[0][0] as ReadingBlock
    expect(block.rows.map(r=>r.action)).toEqual(['judgment','unfinished'])
    expect(block).toMatchObject({endReason:'deadline',responseDurationMs:60000,startedAtPerfMs:120000})
    const scored=scoreReading({config,randomSeed:seed,trials:[{trialIndex:0,payload:block}]})
    expect(scored.metrics).toMatchObject({answeredCount:1,correctCount:1,errorCount:0,unreachedCount:46,unfinishedCount:1,effectiveSeconds:60})
  })
  it('saves the original once on interruption and retries the same frozen block',async()=>{
    const submit=vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    const {onTaskComplete}=renderTask({onTrialComplete:submit});practiceAndStart()
    now+=2000
    button('跳过本句')
    now+=4500
    await act(async()=>{window.dispatchEvent(new Event('blur'))})
    await act(async()=>{button('重试保存')})
    expect(submit.mock.calls[0][0]).toEqual(submit.mock.calls[1][0]);expect(onTaskComplete).toHaveBeenCalledOnce()
    const block=submit.mock.calls[0][0]
    expect(block).toMatchObject({endReason:'window_blur',interrupted:true,responseDurationMs:6500})
    expect(block.rows.map((row:{action:string})=>row.action)).toEqual(['skip','unfinished'])
  })
  it('closes without a button press on elapsed time and keeps an unanswered sentence separate',async()=>{
    const {onTrialComplete}=renderTask();practiceAndStart()
    now+=69800
    await act(async()=>{vi.advanceTimersByTime(200)})
    expect(onTrialComplete.mock.calls[0][0]).toMatchObject({endReason:'deadline',responseDurationMs:60000})
    expect(onTrialComplete.mock.calls[0][0].rows[0]).toMatchObject({action:'unfinished',choice:null,actionMs:null})
  })
})
