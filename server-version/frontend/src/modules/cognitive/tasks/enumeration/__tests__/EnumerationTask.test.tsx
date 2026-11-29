import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CognitiveTaskProps } from '../../../core/runner.types'
import { CognitiveTaskStartContext } from '../../shared/CognitiveTaskPresentation'
import { EnumerationTask } from '../EnumerationTask'
import { enumerationConfig } from '../protocol'
import { scoreEnumeration } from '../../../../../../../backend/src/modules/cognitive/tasks/enumeration/scorer'

let time = 0, request = 0
const callbacks = new Map<number, FrameRequestCallback>()
beforeEach(() => {
  time=0; request=0; callbacks.clear()
  vi.spyOn(performance,'now').mockImplementation(()=>time)
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({
    setTransform:vi.fn(),clearRect:vi.fn(),fillRect:vi.fn(),beginPath:vi.fn(),moveTo:vi.fn(),lineTo:vi.fn(),stroke:vi.fn(),arc:vi.fn(),fill:vi.fn(),
  } as unknown as CanvasRenderingContext2D)
  vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>{callbacks.set(++request,cb);return request})
  vi.stubGlobal('cancelAnimationFrame',(n:number)=>callbacks.delete(n))
})
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()})
function frame(ms:number) {
  time+=ms
  const batch=[...callbacks.values()];callbacks.clear()
  act(()=>batch.forEach(callback=>callback(time)))
}
const props = (): CognitiveTaskProps => ({
  taskContext:{testType:'enumeration',engineVersion:'1.0.0',scoringVersion:'1.0.0',configVersion:'1.0.0',sessionId:'example-session',
    attemptNo:1,randomSeed:'frontend-real-sequence',config:{...enumerationConfig('experience')}},
  trialIndex:0,onTrialComplete:vi.fn().mockResolvedValue(true),onTaskComplete:vi.fn().mockResolvedValue(undefined),
})
function setup() {
  fireEvent.click(screen.getByRole('button',{name:'查看屏幕设置'}))
  fireEvent.change(screen.getByLabelText('眼睛到屏幕的距离（厘米）'),{target:{value:'40'}})
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button',{name:'确认校准'}))
}
function expose(practice:boolean) {
  fireEvent.click(screen.getByRole('button',{name:practice?'开始本轮练习':'开始本轮作答'}))
  frame(16);frame(1000)
  const span=practice?1000:50
  for(let ms=0;ms<span;ms+=10) frame(10)
  frame(1000)
}
function confirm(value:string) {
  fireEvent.change(screen.getByRole('slider'),{target:{value}})
  fireEvent.click(screen.getByRole('button',{name:'确认点数'}))
}
function practices() {
  for(let i=0;i<3;i++){
    expose(true);confirm(String(i+1))
    expect(screen.getByText('刚才有'+(i+3)+'个点，你报告了'+(i+1)+'个。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:i===2?'进入正式作答':'下一轮练习'}))
  }
}
describe('EnumerationTask',()=>{
  it('starts host, teaches all three practices, preserves exact retry and completes all formal trials',async()=>{
    const p=props(), start=vi.fn(), submit=vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    const page=(i:number)=><CognitiveTaskStartContext.Provider value={{onInitialAction:start}}><EnumerationTask {...p} trialIndex={i} onTrialComplete={submit}/></CognitiveTaskStartContext.Provider>
    const {rerender}=render(page(0));setup();expect(start).toHaveBeenCalledOnce()
    practices();expect(submit).not.toHaveBeenCalled()
    expose(false);confirm('4');await screen.findByRole('button',{name:'重试保存'})
    expect(screen.queryByText(/刚才有\d+个点，你报告了/)).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:'重试保存'}))
    await screen.findByRole('button',{name:'开始本轮作答'})
    expect(submit.mock.calls[1][0]).toEqual(submit.mock.calls[0][0])
    const payload=submit.mock.calls[0][0]
    expect(payload).toMatchObject({phase:'test',responseValue:4,display:{referenceMm:50,viewingDistanceMm:400},timingFacts:{stimulusFrameCount:5,incomplete:false}})
    for(let i=1;i<25;i++){
      rerender(page(i));expose(false);confirm('5')
      if(i<24) await screen.findByRole('button',{name:'开始本轮作答'})
    }
    await screen.findByText('正式作答已完成，正在读取本次报告。')
    expect(submit).toHaveBeenCalledTimes(26);expect(p.onTaskComplete).toHaveBeenCalledOnce()
    const accepted = submit.mock.calls.slice(1).map(([payload], trialIndex) => ({ trialIndex, payload }))
    const scored = scoreEnumeration({ config: enumerationConfig('experience'), randomSeed: p.taskContext.randomSeed, trials: accepted })
    expect(scored.metrics).toMatchObject({ includedTrialCount: 25, excludedTrialCount: 0, maxObservedExposureMs: 50 })
    expect(scored.qualityFlags.noIncludedRecords).toBe(false)
  })
  it('keeps interrupted practice separate and retries it explicitly',()=>{
    const p=props();render(<EnumerationTask {...p}/>);setup()
    fireEvent.click(screen.getByRole('button',{name:'开始本轮练习'}));frame(16)
    act(()=>window.dispatchEvent(new Event('blur')))
    fireEvent.click(screen.getByRole('button',{name:'重做本轮练习'}));expose(true);confirm('3')
    expect(screen.getByText('刚才有3个点，你报告了3个。')).toBeTruthy()
    expect(p.onTrialComplete).not.toHaveBeenCalled()
  })
  it('rejects altered frozen timing and unsupported resume',()=>{
    const p=props(),{rerender}=render(<EnumerationTask {...p} trialIndex={10}/>)
    expect(screen.getByRole('alert').textContent).toContain('恢复')
    rerender(<EnumerationTask {...p} taskContext={{...p.taskContext,config:{...p.taskContext.config,totalTrials:10}}}/>)
    expect(screen.getByRole('alert').textContent).toContain('不匹配')
  })
})
