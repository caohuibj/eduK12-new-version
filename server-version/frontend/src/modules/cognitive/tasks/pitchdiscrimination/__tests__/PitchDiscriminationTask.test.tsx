import React, { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PitchDiscriminationTask } from '../PitchDiscriminationTask'
import { pitchPractice } from '../protocol'
import { playScheduledPair, type SoundPlayback } from '../../shared/scheduled-tone-pair'

vi.mock('../../shared/scheduled-tone-pair', () => ({ playScheduledPair: vi.fn() }))
const audio = vi.mocked(playScheduledPair)
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const context = {
  testType: 'pitchdiscrimination',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  sessionId: 'sound-test',
  attemptNo: 1,
  randomSeed: 'headphones-golden',
  config: { totalTrials: 12 },
}
const labels = ['第一声更高', '第二声更高'] as const
afterEach(cleanup)
beforeEach(() => {
  audio.mockReset()
  audio.mockResolvedValue('completed')
})
async function calibrate() {
  click('检查设备')
  expect(button('播放试听')).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox'))
  await act(async () => {
    click('播放试听')
  })
  click('两声都听清了，开始练习')
}
async function practice() {
  await calibrate()
  for (const [i, q] of pitchPractice(context.randomSeed, 0).entries()) {
    await act(async () => {
      click('播放本题')
    })
    expect(audio.mock.lastCall?.[0]).toEqual(q)
    click(labels[q.firstHz > q.secondHz ? 0 : 1])
    expect(screen.getByLabelText('练习解析：正确')).toBeInTheDocument()
    click(i === 3 ? '开始正式测验' : '继续练习')
  }
}
describe('Pitch pair runner', () => {
  it('requires an audible calibration and keeps options closed until both sounds finish', async () => {
    const save = vi.fn()
    render(<PitchDiscriminationTask taskContext={context} trialIndex={0} onTrialComplete={save} />)
    click('检查设备')
    fireEvent.click(screen.getByRole('checkbox'))
    audio.mockResolvedValueOnce('unavailable')
    await act(async () => {
      click('播放试听')
    })
    expect(screen.queryByRole('button', { name: '两声都听清了，开始练习' })).toBeNull()
    await act(async () => {
      click('播放试听')
    })
    click('两声都听清了，开始练习')
    let settle!: (status: SoundPlayback) => void
    audio.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve
        }),
    )
    click('播放本题')
    expect(screen.queryByRole('button', { name: labels[0] })).toBeNull()
    expect(screen.queryByRole('button', { name: '播放本题' })).toBeNull()
    await act(async () => {
      settle('completed')
    })
    click('声音没听清')
    expect(screen.getByLabelText('练习解析：错误')).toBeInTheDocument()
    expect(save).not.toHaveBeenCalled()
  })

  it('excludes training and preserves an interrupted observation through a failed save to FINAL', async () => {
    const persisted: Record<string, unknown>[] = []
    const attempts: Record<string, unknown>[] = []
    const complete = vi.fn().mockResolvedValue(undefined)
    function Host() {
      const [i, setI] = useState(0)
      return (
        <PitchDiscriminationTask
          taskContext={context}
          trialIndex={i}
          onTaskComplete={complete}
          onTrialComplete={async (record) => {
            attempts.push(record)
            if (attempts.length === 1) return false
            persisted.push(record)
            setI((n) => n + 1)
            return true
          }}
        />
      )
    }
    render(<Host />)
    await practice()
    expect(persisted).toHaveLength(0)
    for (let i = 0; i < 12; i++) {
      if (i > 0 && i % 12 === 0) click('开始下一组')
      await act(async () => {
        click('播放本题')
      })
      if (i === 0) {
        fireEvent(window, new Event('blur'))
        await act(async () => {
          click('记录本题并继续')
        })
        const n = audio.mock.calls.length
        await act(async () => {
          click('重试保存')
        })
        expect(audio.mock.calls).toHaveLength(n)
        expect(attempts[1]).toBe(attempts[0])
        expect(persisted[0]).toMatchObject({
          playback: 'completed',
          response: 'none',
          answerIndex: null,
          interrupted: true,
        })
      } else {
        await act(async () => {
          click(i === 1 ? '听到了，分不清' : i === 2 ? '声音没听清' : labels[0])
        })
      }
    }
    expect(persisted).toHaveLength(12)
    expect(new Set(persisted.map((r) => r.itemId)).size).toBe(12)
    expect(persisted[1]).toMatchObject({ answerIndex: null, response: 'unsure' })
    expect(persisted[2]).toMatchObject({ answerIndex: null, response: 'inaudible' })
    expect(complete).toHaveBeenCalledTimes(1)
  })
})
