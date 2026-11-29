import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CognitiveTaskStartContext } from '../../shared/CognitiveTaskPresentation'
import type { CognitiveTaskProps } from '../../../core/runner.types'
import { OralReadingTask } from '../OralReadingTask'
import { cards, practices } from '../bank'
import { configVersionFor, formalOrder, makeConfig } from '../protocol'
import {
  cards as serverCards,
  practices as serverPractice,
} from '../../../../../../../backend/src/modules/cognitive/tasks/hanziwordreading/bank'
import { formalOrder as serverOrder } from '../../../../../../../backend/src/modules/cognitive/tasks/hanziwordreading/protocol'
import { scoreOral } from '../../../../../../../backend/src/modules/cognitive/tasks/hanziwordreading/scorer'
afterEach(cleanup)
const config = makeConfig('g1-2', 'A', 'experience'),
  seed = 'teacher-rater-test'
const context: CognitiveTaskProps['taskContext'] = {
  testType: 'hanziwordreading',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: configVersionFor('g1-2', 'A'),
  sessionId: 'oral',
  attemptNo: 1,
  randomSeed: seed,
  config,
  examinerAdministration: 'TEACHER_OBSERVED_STUDENT',
}
function start(contextOverride: Partial<typeof context> = {}, trialIndex = 0) {
  const onTrialComplete = vi.fn().mockResolvedValue(true),
    onTaskComplete = vi.fn().mockResolvedValue(undefined),
    onInitialAction = vi.fn()
  render(
    <CognitiveTaskStartContext.Provider value={{ onInitialAction }}>
      <OralReadingTask
        taskContext={{ ...context, ...contextOverride }}
        trialIndex={trialIndex}
        onTrialComplete={onTrialComplete}
        onTaskComplete={onTaskComplete}
      />
    </CognitiveTaskStartContext.Provider>,
  )
  return { onTrialComplete, onTaskComplete, onInitialAction }
}
function tap(label: string) {
  fireEvent.click(screen.getByRole('button', { name: label }))
}
function openPractice() {
  tap('主试填写施测背景')
  fireEvent.change(screen.getByLabelText('学生日常接触普通话的情况'), { target: { value: 'regular' } })
  fireEvent.change(screen.getByLabelText('此前是否接触过本卷材料'), { target: { value: 'first' } })
  tap('进入练习准备')
}
function record(label: string, text: string) {
  tap('出示字卡')
  expect(screen.getByLabelText('字卡 ' + text)).toBeTruthy()
  expect(screen.queryByRole('button', { name: '首次读对' })).toBeNull()
  expect(screen.queryByText(/接受的普通话读音/)).toBeNull()
  tap('收回字卡')
  expect(screen.queryByLabelText('字卡 ' + text)).toBeNull()
  expect(screen.queryByRole('button', { name: '首次读对' })).toBeNull()
  tap('仅主试查看记录页')
  tap(label)
  if (label === '明确读错') tap('声调明确有误')
  const options = screen.queryByRole('group', { name: '实际听到的读法' })
  if (options) fireEvent.click(within(options).getAllByRole('button')[0])
  tap('确认本张记录')
}
describe('认读主试与学生字卡', () => {
  it('resolves the identical rubric, two forms and balanced seeded order in browser and scorer', () => {
    expect(cards).toEqual(serverCards)
    expect(practices).toEqual(serverPractice)
    for (const grade of ['g1-2', 'g3-4', 'g5-6'] as const)
      for (const form of ['A', 'B'] as const) {
        const c = makeConfig(grade, form, 'experience')
        expect(formalOrder(c, seed)).toEqual(serverOrder(c, seed))
      }
  })
  it('requires a server-proven examiner session; absence of a marker exposes no material or scoring', () => {
    start({ examinerAdministration: undefined })
    expect(screen.getByRole('alert').textContent).toContain('教师')
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('rejects grade/form drift and cannot resume an interrupted oral observation', () => {
    start({ configVersion: '1.0.0-g5-6-a' })
    expect(screen.getByRole('alert').textContent).toContain('冻结的字表')
    cleanup()
    start({}, 2)
    expect(screen.getByRole('alert').textContent).toContain('无法重建')
  })
  it('keeps the key on the examiner side, excludes practice and retries the same final without repeating a rating', async () => {
    const { onInitialAction, onTrialComplete, onTaskComplete } = start()
    openPractice()
    expect(onInitialAction).toHaveBeenCalledOnce()
    for (const card of practices['g1-2']) record('首次读对', card.text)
    expect(onTrialComplete).not.toHaveBeenCalled()
    const order = formalOrder(config, seed),
      labels = ['首次读对', '自行改对', '明确读错', '明确未答', '无法可靠判定', '首次读对']
    onTaskComplete.mockRejectedValueOnce(Error('连接中断')).mockResolvedValue(undefined)
    for (const [i, card] of order.entries()) {
      record(labels[i], card.text)
      await waitFor(() => expect(onTrialComplete).toHaveBeenCalledTimes(i + 1))
      if (i < 5) await screen.findByRole('button', { name: '出示字卡' })
    }
    await screen.findByRole('button', { name: '重试保存' })
    tap('重试保存')
    await screen.findByText('本次认读记录已保存。')
    expect(onTrialComplete).toHaveBeenCalledTimes(6)
    expect(onTaskComplete).toHaveBeenCalledTimes(2)
    const result = scoreOral({
      config,
      randomSeed: seed,
      trials: onTrialComplete.mock.calls.map(([payload], trialIndex) => ({ trialIndex, payload })),
    })
    expect(result.metrics).toMatchObject({
      acceptedRate: 0.6,
      countableCount: 5,
      firstCorrectCount: 2,
      selfCorrectedCount: 1,
      errorCount: 1,
      noResponseCount: 1,
      uncertainCount: 1,
    })
  })
})
