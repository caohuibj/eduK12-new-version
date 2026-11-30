import { fireEvent, screen, render, waitFor } from '@testing-library/react'
import { it, expect, vi } from 'vitest'
import { cognitiveApi } from '../../../api'
import FluencyWordReview from '../../../FluencyWordReview'

it('opens only the chosen report, records the examiner decision and displays the saved supplement', async () => {
  const initial = {
    record: 'CR-demo',
    finishedAt: '2026-01-02T00:00:00.000Z',
    revision: 0,
    matched: 3,
    confirmed: 3,
    excluded: 0,
    pending: 1,
    words: [{ category: 'animals' as const, word: '水豚', count: 1 }],
    decisions: [],
  }
  const get = vi
    .spyOn(cognitiveApi, 'fluencyReview')
    .mockResolvedValue({ code: 0, message: '', data: initial })
  const save = vi
    .spyOn(cognitiveApi, 'saveFluencyReview')
    .mockResolvedValue({
      code: 0,
      message: '',
      data: {
        ...initial,
        revision: 1,
        confirmed: 4,
        pending: 0,
        decisions: [{ category: 'animals', word: '水豚', verdict: 'included' }],
      },
    })
  try {
    render(<FluencyWordReview assignmentId="a" record={initial.record} finishedAt={initial.finishedAt} />)
    fireEvent.click(screen.getByText('查看或复核类别词'))
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'included' } })
    fireEvent.click(screen.getByText('保存复核'))
    await waitFor(() => expect(screen.getByText('复核已保存')).toBeTruthy())
    expect(get).toHaveBeenCalledWith('a', initial.record, initial.finishedAt)
    expect(save).toHaveBeenCalledWith('a', {
      record: initial.record,
      finishedAt: initial.finishedAt,
      revision: 0,
      decisions: [{ category: 'animals', word: '水豚', verdict: 'included' }],
    })
    expect(screen.getByText(/已确认 4 词/)).toBeTruthy()
  } finally {
    vi.restoreAllMocks()
  }
})
