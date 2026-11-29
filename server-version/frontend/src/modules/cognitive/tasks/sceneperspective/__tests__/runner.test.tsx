import React, { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Task } from '../Task'
import { formalItems, practiceItems, answerFor } from '../protocol'
import { choices } from '../wording'
const context = {
  sessionId: 'visual-demo',
  testType: 'sceneperspective',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  attemptNo: 1,
  config: { totalTrials: 8 },
  randomSeed: 'visual-dom',
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const choose = (label: string) => {
  click(label)
  click('确认选择')
}
async function flush() {
  await act(async () => {})
}
function host(save: (p: Record<string, unknown>) => Promise<boolean>, finish = vi.fn(async () => {})) {
  function Host() {
    const [index, setIndex] = useState(0)
    return (
      <Task
        taskContext={context}
        trialIndex={index}
        onTrialComplete={async (row) => {
          const ok = await save(row)
          if (ok) setIndex((i) => i + 1)
          return ok
        }}
        onTaskComplete={finish}
      />
    )
  }
  return render(<Host />)
}
function train(wrong = false) {
  click('开始练习')
  for (const [i, label] of ['图二', '图三', '图一'].entries()) {
    choose(wrong ? choices[(choices.indexOf(label) + 1) % choices.length] : label)
    if (i + 1 < practiceItems.length) click('继续练习')
  }
}
afterEach(cleanup)
describe('场景视角选择 entry and behavior', () => {
  it('shows actual demonstrations, gates formal completion behind independent practice, and saves eight frozen items through FINAL', async () => {
    const save = vi
      .fn<(row: Record<string, unknown>) => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true)
    const finish = vi.fn(async () => {})
    host(save, finish)
    expect(document.querySelector('svg.scene-map')).toBeTruthy()
    train()
    expect(save).not.toHaveBeenCalled()
    click('开始正式测验')
    for (const [index, item] of formalItems(context.randomSeed, 8).entries()) {
      expect(screen.getByRole('button', { name: '确认选择' })).toBeDisabled()
      expect(document.querySelectorAll('.scene-photo')).toHaveLength(4)
      expect(document.querySelector('.scene-map')).toBeTruthy()
      const wrong = (answerFor(item) + 1) % choices.length
      choose(choices[wrong])
      await flush()
      if (!index) {
        const frozen = structuredClone(save.mock.calls[0][0])
        expect(frozen).toMatchObject({ itemId: item.id, choice: wrong, interrupted: false })
        click('重试保存')
        await flush()
        expect(save.mock.calls[1][0]).toEqual(frozen)
      }
    }
    expect(save).toHaveBeenCalledTimes(9)
    expect(finish).toHaveBeenCalledOnce()
  })
  it('returns to teaching after an all-wrong practice round and keeps all feedback local', () => {
    const save = vi.fn()
    host(save)
    train(true)
    expect(screen.queryByRole('button', { name: '开始正式测验' })).toBeNull()
    click('重新练习')
    expect(screen.getByRole('button', { name: '开始练习' })).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })
  it('records skipped and interrupted trials distinctly, without inventing an input or a response time', async () => {
    const save = vi.fn(async (_r: Record<string, unknown>) => true)
    host(save)
    train()
    click('开始正式测验')
    choose('暂时不会')
    await flush()
    expect(save.mock.calls[0][0]).toMatchObject({
      choice: null,
      responseMs: null,
      input: null,
      interrupted: false,
    })
    fireEvent.blur(window)
    choose(choices[0])
    await flush()
    expect(save.mock.calls[1][0]).toMatchObject({
      choice: null,
      responseMs: null,
      input: null,
      interrupted: true,
    })
  })
})
