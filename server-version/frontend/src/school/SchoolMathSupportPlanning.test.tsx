import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { SchoolApi } from './SchoolRecovery'
import { SchoolMathSupportPlanning } from './SchoolMathSupportPlanning'

it('builds the school episode, freezes the selected materials and assigns independent roles', async () => {
  const api = vi.fn(async (endpoint: string) => {
    if (endpoint.endsWith('/schools/school/classes')) return { classes: [{ id: 'class', label: '小学一至二年级 · 合成班', band: 'P1' }] }
    if (endpoint.endsWith('/planning/classes/class')) return {
      band: 'P1', canConfirmBand: false, supportedBands: ['P1'],
      students: [{ id: 'student', label: '学生甲' }], teachers: [{ id: 'teacher', label: '任课教师' }],
      periods: [{ id: 'period', label: '当前观察周期', startsOn: '2020-01-01', endsOn: '2090-01-01' }],
      policies: [{ id: 'policy', label: '校园试测', retentionDays: 30 }],
      profiles: [{ band: 'P1', form: 'A', protocolKey: 'p1-a',
        defaultToolIds: ['core'], exposure: [{ toolId: 'core', key: 'task_exposure.core', label: '已学习两位数加减' }],
        explicitAlternatives: [], optionalTools: [] }],
    }
    if (endpoint.endsWith('/students/student')) return { guardians: [{ id: 'parent', label: '照料者甲' }], episodes: [] }
    if (endpoint === '/math-support/episodes') return { id: 'episode', actualBand: 'P1', form: 'A', revision: 1, status: 'DRAFT', snapshotHash: null }
    if (endpoint.endsWith('/compile')) return { id: 'episode', revision: 2, snapshotHash: 'frozen', coverageIncomplete: false,
      roleSlots: { STUDENT: [{ id: 'core', label: '数量与关系', materialBand: 'P1', state: 'READY_TO_RESOLVE' }] } }
    if (endpoint.endsWith('/assign')) return { id: 'episode', revision: 3, status: 'ASSIGNED', assignmentIds: ['student-role', 'parent-role'] }
    if (endpoint.includes('audience=ADMIN_STATUS')) return { report: { revision: 3, delivery: {
      episodeStatus: 'ASSIGNED', materialForm: 'A', assignments: [], statusExportAllowed: false,
    } } }
    throw new Error('Unexpected request ' + endpoint)
  })
  render(<SchoolMathSupportPlanning api={api as SchoolApi} schoolId="school" actorId="teacher" />)
  await screen.findByRole('option', { name: '小学一至二年级 · 合成班' })
  fireEvent.change(screen.getByLabelText('班级'), { target: { value: 'class' } })
  await screen.findByRole('option', { name: '学生甲' })
  fireEvent.change(screen.getByLabelText('学生'), { target: { value: 'student' } })
  fireEvent.click(await screen.findByRole('button', { name: '建立草稿' }))
  const prerequisite = await screen.findByLabelText('已学习两位数加减')
  fireEvent.change(prerequisite, { target: { value: 'TAUGHT' } })
  fireEvent.click(screen.getByRole('button', { name: '冻结方案' }))
  expect(await screen.findByText('数量与关系 · 材料已选定')).toBeVisible()
  fireEvent.click(screen.getByLabelText('照料者甲'))
  fireEvent.change(screen.getByLabelText('教师课堂自评'), { target: { value: 'teacher' } })
  fireEvent.click(screen.getByRole('button', { name: '分配已冻结方案' }))
  await waitFor(() => expect(api).toHaveBeenCalledWith('/math-support/episodes/episode/assign', 'POST', {
    snapshotHash: 'frozen', permittedRespondents: { parentIds: ['parent'], teacherClassId: 'teacher' },
  }, { headers: { 'Idempotency-Key': expect.any(String), 'If-Match': '2' } }))
  expect(await screen.findByText('已分配任务。每位参与者先阅读并确认自己的参与说明。')).toBeVisible()
})
