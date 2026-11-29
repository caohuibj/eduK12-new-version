import { act, fireEvent, render, screen } from '@testing-library/react'
import { it, expect, vi } from 'vitest'
import { TrailmakingTask } from '../TrailmakingTask'

it('practices both rules, withholds the next target and records a timeout separately from lost focus', async () => {
  vi.useFakeTimers()
  try {
    const save = vi.fn().mockResolvedValue(true)
    render(
      <TrailmakingTask
        taskContext={{
          sessionId: 'demo',
          attemptNo: 1,
          testType: 'trailmaking',
          engineVersion: '1.1.0',
          scoringVersion: '1.1.0',
          configVersion: '1.1.0',
          randomSeed: 'review',
          config: { form: 'AB', partAItemCount: 8, partBItemCount: 8, stepTimeoutMs: 5000 },
        }}
        trialIndex={0}
        onTrialComplete={save}
      />,
    )
    fireEvent.click(screen.getByText('开始练习'))
    const labels = ['1', '2', '3', '4', '1', 'A', '2', 'B']
    for (const [i, label] of labels.entries()) {
      fireEvent.keyDown(screen.getByRole('button', { name: '目标 ' + label }), { key: 'Enter' })
      fireEvent.click(screen.getByText(i === 7 ? '查看练习结果' : '下一题'))
    }
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('开始正式测验'))
    expect(screen.queryByText(/下一目标/)).toBeNull()
    await act(async () => {
      vi.advanceTimersByTime(5001)
    })
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).toMatchObject({ attempts: [], timedOut: true, interrupted: false })
  } finally {
    vi.useRealTimers()
  }
})
