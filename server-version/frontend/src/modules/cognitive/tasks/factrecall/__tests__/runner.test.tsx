import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { FactRecallTask } from '../FactRecallTask'
import { factOrder, gradeConfig } from '../protocol'
import questions from '../questions.json'
import frozenKeys from '../../../../../../../backend/src/modules/cognitive/tasks/factrecall/answers.json'
import { factOrder as serviceOrder } from '../../../../../../../backend/src/modules/cognitive/tasks/factrecall/protocol'
const seed = 'class4-handkey',
  context = {
    sessionId: 's',
    testType: 'factrecall',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    attemptNo: 1,
    randomSeed: seed,
    config: { ...gradeConfig('lower'), totalTrials: 4 },
  }
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
function enter(word: string) {
  click('想到了')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: word } })
  click('确认答案')
}
afterEach(cleanup)
describe('分龄事实回忆', () => {
  it('keeps all 36 original prompts bound to their server answers and grade-specific order', () => {
    expect(questions.map((q) => q.id).sort()).toEqual(Object.keys(frozenKeys).sort())
    expect(new Set(questions.map((q) => q.prompt)).size).toBe(36)
    for (const b of ['lower', 'middle', 'upper'] as const)
      expect(factOrder(b, 12, 'parity')).toEqual(serviceOrder(b, 12, 'parity'))
  })

  it('requires the two-stage practice, protects composition, saves skips and finalizes once', async () => {
    const saves: Record<string, unknown>[] = [],
      final = vi.fn(async () => {})
    function Host() {
      const [i, next] = useState(0)
      return (
        <FactRecallTask
          taskContext={context}
          trialIndex={i}
          onTrialComplete={async (r) => {
            saves.push(r)
            next((x) => x + 1)
            return true
          }}
          onTaskComplete={final}
        />
      )
    }
    render(<Host />)
    click('开始练习')
    enter('白天')
    click('再练一次')
    enter('晚上')
    click('开始正式测验')
    expect(saves).toHaveLength(0)
    const order = factOrder('lower', 4, seed)
    for (let i = 0; i < 4; i++) {
      if (i) click('阅读下一题')
      expect(document.querySelector('[data-recall-item]')?.getAttribute('data-recall-item')).toBe(order[i])
      if (i === 0) {
        click('想到了')
        const input = screen.getByRole('textbox')
        fireEvent.compositionStart(input)
        fireEvent.change(input, { target: { value: '四' } })
        fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
        expect(saves).toHaveLength(0)
        fireEvent.compositionEnd(input)
        click('确认答案')
      } else if (i === 1) click('想不起来')
      else {
        if (i === 2) fireEvent(window, new Event('blur'))
        enter('水')
      }
      await act(async () => {})
    }
    expect(saves[0]).toMatchObject({ text: '四', interrupted: false })
    expect(saves[1]).toMatchObject({ text: null, markedMs: null })
    expect(saves[2].interrupted).toBe(true)
    expect(final).toHaveBeenCalledTimes(1)
  })
  it('keeps formal answers in the server and refuses an incompatible grade version', () => {
    for (const q of questions) expect(q).not.toHaveProperty('answers')
    render(
      <FactRecallTask
        taskContext={{ ...context, configVersion: '1.2.0' }}
        trialIndex={0}
        onTrialComplete={vi.fn()}
      />,
    )
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})
