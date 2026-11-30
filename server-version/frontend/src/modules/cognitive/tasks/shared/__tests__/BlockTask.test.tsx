import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { BlockTask } from '../BlockTask'
import { screen as question, option, type Program } from '../block-activities/protocol'
function* sample(_seed: string, index: number, practice: boolean): Program<string> {
  return yield question((practice ? 'practice' : 'formal') + index, '选一个词', [
    option('first', '木门'),
    option('second', '云朵'),
  ])
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it('retains a failed block and only retries the final submission after acknowledgment', async () => {
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 0))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  const append = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
  const finish = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue(undefined)
  render(
    <BlockTask
      kind="example"
      material="material"
      title="示例"
      instruction="作答"
      example="任选"
      activity={sample}
      practiceFeedback={(v) => '已选择' + v}
      taskContext={{
        testType: 'example',
        engineVersion: '1.0.0',
        scoringVersion: '1.0.0',
        configVersion: '1.0.0',
        attemptNo: 1,
        sessionId: 's',
        randomSeed: 'seed',
        config: { totalTrials: 2, stimulusSetVersion: 'material' },
      }}
      trialIndex={0}
      onTrialComplete={append}
      onTaskComplete={finish}
    />,
  )
  const click = async (name: string) => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    fireEvent.click(await screen.findByRole('button', { name }))
  }
  await click('开始练习')
  await click('木门')
  await click('查看练习结果')
  await click('开始正式测验')
  expect(append).not.toHaveBeenCalled()
  await click('云朵')
  await click('保存本组')
  await click('重试保存')
  expect(append.mock.calls[0]).toEqual(append.mock.calls[1])
  expect(append.mock.calls[0][0].events[0].value).toBe('second')
  await click('开始下一组')
  await click('木门')
  await click('保存本组')
  expect(append.mock.calls[2][0].block).toBe(1)
  await click('重试保存')
  expect(append).toHaveBeenCalledTimes(3)
  expect(finish).toHaveBeenCalledTimes(2)
})
