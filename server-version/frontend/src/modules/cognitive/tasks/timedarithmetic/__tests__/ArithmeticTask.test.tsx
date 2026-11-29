import { act,cleanup,fireEvent,render,screen } from '@testing-library/react'
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest'
import { ArithmeticTask } from '../ArithmeticTask'
import { answer,formalItems,makeConfig,normalizeAnswer,practiceItems,type Block } from '../protocol'
import fixture from '../../../../../../../backend/src/modules/cognitive/tasks/timedarithmetic/fixtures/1.0.0-1.0.0.json'
const epoch=1800000000000
beforeEach(()=>{
  vi.useFakeTimers({now:epoch,toFake:['Date','setInterval','clearInterval']})
  vi.spyOn(performance,'now').mockImplementation(()=>Date.now()-epoch)
})
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.useRealTimers()})
const context={testType:'timedarithmetic',engineVersion:'1.0.0',scoringVersion:'1.0.0',configVersion:'1.0.0-g1-2',
  config:makeConfig('g1-2','experience'),randomSeed:fixture.cases[0].input.randomSeed,attemptNo:1,sessionId:'s'}
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}))
const tick=(ms:number)=>act(()=>{vi.advanceTimersByTime(ms)})
const fill=(value:string)=>fireEvent.change(screen.getByRole('textbox',{name:'输入整数答案'}),{target:{value}})
function practice(pass:boolean,last='准备正式作答') {
  const items=practiceItems('g1-2')
  for(let i=0;i<2;i++){fill(String(answer(items[i])+(pass?0:1)));click('确认答案');click('下一道练习')}
  click('跳过本题');click(last)
}
describe('连续限时直接算术输入',()=>{
  it('uses an independent frozen item vector and normalizes only complete integer strings',()=>{
    expect(formalItems('g1-2',context.randomSeed).slice(0,5).map(x=>x.id)).toEqual(fixture.cases[0].input.trials[0].payload.rows.map(r=>r.itemId))
    expect(['０１２',' 2 ','000'].map(normalizeAnswer)).toEqual(['012','2','000'])
    expect(['','1.2','-1','1e2','2+3','9999'].map(normalizeAnswer)).toEqual([null,null,null,null,null,null])
  })
  it('checks grade identity and stops after three failed practice rounds without formal records',()=>{
    const submit=vi.fn()
    const view=render(<ArithmeticTask taskContext={{...context,configVersion:'1.0.0-g5-6'}} trialIndex={0} onTrialComplete={submit}/>)
    expect(screen.getByRole('alert')).toHaveTextContent('年级材料')
    view.rerender(<ArithmeticTask taskContext={context} trialIndex={0} onTrialComplete={submit}/>)
    click('开始练习')
    for(let i=0;i<3;i++) practice(false,i===2?'查看练习结果':'重新练习')
    expect(screen.getByText('本次停在练习阶段')).toBeVisible()
    expect(submit).not.toHaveBeenCalled()
  })
  it('starts only on the first formal item, preserves invalid input separately, and retries the identical timed record',async()=>{
    const save=vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true),done=vi.fn().mockRejectedValueOnce(Error('submit')).mockResolvedValue(undefined)
    render(<ArithmeticTask taskContext={context} trialIndex={0} onTrialComplete={save} onTaskComplete={done}/>)
    click('开始练习');practice(true);tick(95000)
    expect(save).not.toHaveBeenCalled()
    click('开始正式计时')
    const item=formalItems('g1-2',context.randomSeed)[0]
    fill('1e2');click('确认答案')
    expect(screen.getByRole('alert')).toHaveTextContent('整数')
    tick(1100);fill(String(answer(item)));click('确认答案')
    tick(1000);click('跳过本题')
    await act(async()=>{vi.advanceTimersByTime(57900)})
    const payload=save.mock.calls[0][0] as Block
    expect(payload.endReason).toBe('deadline')
    expect(payload.endedAtPerfMs-payload.startedAtPerfMs).toBe(60000)
    expect(payload.rows.map(r=>r.action)).toEqual(['answer','skip','unfinished'])
    expect(payload.rows[0]).toMatchObject({itemId:item.id,digits:String(answer(item)),onsetMs:0,actionMs:1100,invalidInputs:1})
    expect(JSON.stringify(payload)).not.toContain('1e2')
    await act(async()=>{click('重试保存')});await act(async()=>{click('重试保存')})
    expect(save).toHaveBeenCalledTimes(2);expect(save.mock.calls[1][0]).toEqual(payload);expect(done).toHaveBeenCalledTimes(2)
  })
  it('rejects a confirmation at the exact deadline even if the interval callback has not fired',async()=>{
    const save=vi.fn().mockResolvedValue(true)
    render(<ArithmeticTask taskContext={context} trialIndex={0} onTrialComplete={save}/>)
    click('开始练习');practice(true);click('开始正式计时')
    fill('12')
    vi.setSystemTime(epoch+60000)
    await act(async()=>{click('确认答案')})
    expect(save.mock.calls[0][0]).toMatchObject({endReason:'deadline',rows:[{action:'unfinished',digits:null,invalidInputs:0}]})
  })
  it('seals a single interrupted block and retains the displayed, unconfirmed answer as unfinished',async()=>{
    const save=vi.fn().mockResolvedValue(true)
    render(<ArithmeticTask taskContext={context} trialIndex={0} onTrialComplete={save}/>)
    click('开始练习');practice(true);click('开始正式计时')
    tick(900);fill('123')
    await act(async()=>{fireEvent(window,new Event('blur'));fireEvent(window,new Event('blur'))})
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).toMatchObject({endReason:'window_blur',rows:[{action:'unfinished',digits:null}]})
  })
})
