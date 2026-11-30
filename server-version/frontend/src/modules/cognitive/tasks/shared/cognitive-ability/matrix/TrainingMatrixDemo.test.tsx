import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TrainingMatrixDemo } from './TrainingMatrixDemo'

const { post } = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('../../../../../../api/client', () => ({ default: { post } }))

const item = { itemId: 'practice-1', stage: 'PRACTICE', mode: 'choice', gridSize: 2,
  cells: [null, null, null, null], options: [{ optionId: 'one', label: '圆形', svg: '<svg/>' }] }
const data = { scope: 'TRAINING_DEMO', index: 0, practiceCount: 2, item, feedback: null }

afterEach(() => post.mockReset())

it('displays practice, submits only an option and follows the next practice', async () => {
  post.mockResolvedValueOnce({ code: 0, data })
    .mockResolvedValueOnce({ code: 0, data: { ...data, feedback: 'correct' } })
    .mockResolvedValueOnce({ code: 0, data: { ...data, index: 1, item: { ...item, itemId: 'practice-2' } } })
  render(<TrainingMatrixDemo configId="config" />)
  fireEvent.click(screen.getByRole('button', { name: '打开练习演示' }))
  fireEvent.click(await screen.findByRole('radio'))
  fireEvent.click(screen.getByRole('button', { name: '确认选项' }))
  expect(await screen.findByRole('status')).toHaveTextContent('回答正确')
  fireEvent.click(screen.getByRole('button', { name: '下一道练习' }))
  await screen.findByText('练习 2 / 2')
  expect(post.mock.calls).toEqual([
    ['/composite-assessments/cognitive-ability/enmr-demo/config', { action: 'view', index: 0 }],
    ['/composite-assessments/cognitive-ability/enmr-demo/config',
      { action: 'answer', index: 0, itemId: 'practice-1', optionId: 'one' }],
    ['/composite-assessments/cognitive-ability/enmr-demo/config', { action: 'view', index: 1 }],
  ])
})

it('discards formal material instead of displaying it', async () => {
  post.mockResolvedValue({ code: 0, data: { ...data, item: { ...item, stage: 'FORMAL' } } })
  render(<TrainingMatrixDemo configId="config" />)
  fireEvent.click(screen.getByRole('button', { name: '打开练习演示' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('练习演示不可用')
  expect(screen.queryByRole('radio')).toBeNull()
})
