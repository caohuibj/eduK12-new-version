import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { SchoolCognitiveParticipation } from './SchoolCognitiveParticipation'

const row = { organizationId: 's', activityId: 'a', runId: 'r', executionId: 'e', activityTitle: '本学期活动',
  runTitle: '认知测评', subjectLabel: '学生甲', role: 'GUARDIAN', status: 'PENDING', canAccept: true,
  canWithdraw: false, consentVersion: 'cognitive-ability-school-participation-v1' }

it('binds guardian consent and withdrawal to the displayed child and execution', async () => {
  const api = vi.fn().mockResolvedValueOnce({ items: [row] }).mockResolvedValueOnce({ status: 'ACCEPTED' })
    .mockResolvedValueOnce({ status: 'WITHDRAWN' })
  render(<SchoolCognitiveParticipation api={api} role="GUARDIAN" />)
  await screen.findByText(/学生甲/)
  fireEvent.click(screen.getByRole('button', { name: '同意参加' }))
  await screen.findByText('已同意')
  fireEvent.click(screen.getByRole('button', { name: '撤回同意' }))
  expect(api).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: '确认撤回' }))
  await screen.findByText('已停止参与')
  expect(api.mock.calls.slice(1)).toEqual(['ACCEPT', 'WITHDRAW'].map(action => [
    '/organizations/s/activities/a/runs/r/executions/e/cognitive-ability/participation',
    'POST', { action, consentVersion: row.consentVersion },
  ]))
})

it('recovers an uncertain student decline from the authoritative list', async () => {
  const student = { ...row, role: 'STUDENT', subjectLabel: null }
  const api = vi.fn().mockResolvedValueOnce({ items: [student, row] }).mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({ items: [{ ...student, status: 'WITHDRAWN', canAccept: false }] })
  render(<SchoolCognitiveParticipation api={api} role="STUDENT" />)
  fireEvent.click(await screen.findByRole('button', { name: '不参加' }))
  fireEvent.click(screen.getByRole('button', { name: '确认不参加' }))
  await screen.findByRole('alert')
  expect(screen.queryByRole('button', { name: '同意参加' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
  await screen.findByText('已停止参与')
  expect(api.mock.calls.filter(call => call[1] === 'POST')).toHaveLength(1)
})

it('continues past a page containing only ineligible compositions', async () => {
  const api = vi.fn().mockResolvedValueOnce({ items: [], nextCursor: 'cursor' }).mockResolvedValueOnce({ items: [row] })
  render(<SchoolCognitiveParticipation api={api} role="GUARDIAN" />)
  fireEvent.click(await screen.findByRole('button', { name: '查看更多参与确认' }))
  await screen.findByText(/学生甲/)
  expect(api.mock.calls[1]).toEqual(['/cognitive-ability/participation?after=cursor'])
})
