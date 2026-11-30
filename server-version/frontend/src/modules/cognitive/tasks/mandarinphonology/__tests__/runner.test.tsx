import React, { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PhonologyTask } from '../PhonologyTask'
import { PhonologyItem } from '../PhonologyItem'
import { answerFor, formalItems, practiceItems } from '../protocol'
const ctx = {
  sessionId: 'session',
  testType: 'mandarinphonology',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  attemptNo: 1,
  config: { totalTrials: 9 },
  randomSeed: 'school',
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const finishAudio = () => fireEvent.ended(document.querySelector('audio')!)
const wait = () => act(async () => {})
const opts = ['第一个', '第二个', '第三个']
function host(save: (r: Record<string, unknown>) => Promise<boolean>, finalize: () => Promise<void>) {
  function Host() {
    const [n, setN] = useState(0)
    return (
      <PhonologyTask
        taskContext={ctx}
        trialIndex={n}
        onTrialComplete={async (r) => {
          const ok = await save(r)
          if (ok) setN((x) => x + 1)
          return ok
        }}
        onTaskComplete={finalize}
      />
    )
  }
  return render(<Host />)
}
async function start() {
  expect(screen.getByRole('button', { name: '开始练习' })).toBeDisabled()
  click('试听声音')
  await wait()
  finishAudio()
  click('听清楚了')
  click('开始练习')
}
async function practice() {
  for (const [i, pos] of [3, 1, 2].entries()) {
    click('播放本题')
    await wait()
    finishAudio()
    click(opts[pos - 1])
    click('听练习讲解')
    await wait()
    expect(document.querySelector('audio')?.src).toMatch(
      new RegExp('feedback-' + practiceItems[i].condition + '\\.wav'),
    )
    finishAudio()
    expect(screen.getByRole('button', { name: '听练习讲解' })).toBeTruthy()
    click(i === 2 ? '开始正式测验' : '下一道练习')
  }
}
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
describe('普通话音韵意识实际任务', () => {
  it('requires the sound check and practice, hides all transcripts, limits replay, retains failed drafts and calls FINAL once', async () => {
    const save = vi
        .fn<(r: Record<string, unknown>) => Promise<boolean>>()
        .mockResolvedValueOnce(false)
        .mockResolvedValue(true),
      finalize = vi.fn(async () => {})
    host(save, finalize)
    fireEvent.change(screen.getByLabelText('平时在家说什么话'), { target: { value: 'mixed' } })
    fireEvent.change(screen.getByLabelText('拼音学习经历'), { target: { value: 'learning' } })
    await start()
    await practice()
    expect(save).not.toHaveBeenCalled()
    for (const [index, item] of formalItems(ctx.randomSeed, 9).entries()) {
      expect(screen.queryByRole('button', { name: '第一个' })).toBeNull()
      expect(document.body.textContent).not.toContain(item.tokens[0])
      click('播放本题')
      await wait()
      finishAudio()
      if (!index) {
        click('再听一次')
        await wait()
        finishAudio()
        expect(screen.queryByText('再听一次')).toBeNull()
      }
      click(opts[answerFor(item) % 3])
      await wait()
      if (!index) {
        const original = structuredClone(save.mock.calls[0][0])
        expect(original).toMatchObject({
          itemId: item.id,
          completedPlays: 2,
          homeSpeech: 'mixed',
          pinyin: 'learning',
          audible: true,
          interrupted: false,
        })
        click('重试保存原回答')
        await wait()
        expect(save.mock.calls[1][0]).toEqual(original)
      }
    }
    expect(save).toHaveBeenCalledTimes(10)
    expect(finalize).toHaveBeenCalledOnce()
  })
  it('keeps practice errors local and caps repeated attempts', async () => {
    const save = vi.fn()
    host(save, vi.fn())
    await start()
    for (let i = 1; i <= 3; i++) {
      click('播放本题')
      await wait()
      finishAudio()
      click('第一个')
      click(i === 3 ? '结束练习' : '再练一次')
    }
    expect(screen.getByText('正式测验尚未开始')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })
  it('does not accept an answer before ended; a rejected player can be retried or recorded as unclear', async () => {
    const done = vi.fn()
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(Error('blocked'))
    render(<PhonologyItem item={practiceItems[0]} keyboardOnly={false} onDone={done} />)
    click('播放本题')
    await wait()
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '第一个' })).toBeNull()
    click('重试播放')
    await wait()
    finishAudio()
    click('本题没听清')
    expect(done).toHaveBeenCalledWith(
      expect.objectContaining({
        response: null,
        input: null,
        audible: false,
        completedPlays: 1,
        interrupted: false,
      }),
    )
  })
  it('ends a lost-focus or stalled exposure with no answer or synthetic replay', async () => {
    const done = vi.fn()
    for (const method of ['blur', 'stalled']) {
      const view = render(<PhonologyItem item={practiceItems[1]} keyboardOnly={false} onDone={done} />)
      click('播放本题')
      await wait()
      if (method === 'blur') fireEvent.blur(window)
      else click('播放遇到问题')
      expect(done).toHaveBeenLastCalledWith(
        expect.objectContaining({
          response: null,
          completedPlays: 0,
          interrupted: true,
          audible: false,
          responseMs: null,
        }),
      )
      view.unmount()
    }
  })
  it('restricts answers to keyboard when required and preserves actual activation provenance', async () => {
    const done = vi.fn()
    render(<PhonologyItem item={practiceItems[0]} keyboardOnly onDone={done} />)
    click('播放本题')
    await wait()
    finishAudio()
    click('第三个')
    expect(done).not.toHaveBeenCalled()
    const b = screen.getByRole('button', { name: '第三个' })
    fireEvent.keyDown(b, { key: 'Enter' })
    fireEvent.click(b)
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ response: 3, input: 'keyboard' }))
  })
})
