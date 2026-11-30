import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CognitiveAbilityFinalReport, CognitiveAbilityFinalReportPanel, type CognitiveAbilityReportData } from './CognitiveAbilityFinalReport'

const report: CognitiveAbilityReportData = {
  schemaVersion: 1, title: '本次认知任务表现', productId: 'ENMR', audience: 'participant', referenceMode: 'none',
  interpretation: '本报告描述本次图形推理任务中的有效表现。', complete: false,
  activities: ['试着说出自己找到图形规律的步骤。'],
  tasks: [
    { taskId: 'R01', label: '图形矩阵选择', state: 'descriptive', numerator: 0, denominator: 5,
      validTrials: 5, plannedTrials: 12, protocolVersion: '1.0.0', responseTimeMedianMs: 233, limited: true },
    { taskId: 'T24', label: '符号意义联结', state: 'pending_rating', numerator: 4, denominator: 6 },
  ],
}

it('shows a verified zero and valid denominator only after the authorized read', async () => {
  const load = vi.fn(async () => report)
  render(<CognitiveAbilityFinalReportPanel load={load}/>)
  expect(load).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '查看认知任务报告' }))
  const panel = await screen.findByRole('region', { name: '认知任务报告' })
  expect(within(panel).getByText('0 / 5')).toBeVisible()
  expect(within(panel).getByText('5 / 12 项')).toBeVisible()
  expect(within(panel).getByText(/解读范围有限/)).toBeVisible()
  expect(within(panel).getByText(/评分正在复核/)).toBeVisible()
  expect(within(panel).queryByText('4 / 6')).not.toBeInTheDocument()
  expect(within(panel).queryByText('施测条件与版本')).not.toBeInTheDocument()
  expect(within(panel).queryByText(/标准分|百分位|智商|233/)).not.toBeInTheDocument()
})

it('renders only the professional metadata and specialized unit explicitly supplied', () => {
  render(<CognitiveAbilityFinalReport report={{ ...report, audience: 'professional', tasks: [
    { ...report.tasks[0], protocolVersion: '1.0.0', bankVersion: '1.1.0', assessorMode: 'EXAMINER', deviceMode: 'DESKTOP',
      measures: [{ label: '第一图版命名速度', unit: 'perSecond', value: 5 }] },
  ] }}/>)
  expect(screen.getByText('233 毫秒')).toBeVisible()
  expect(screen.getByText('5 项／秒')).toBeVisible()
  fireEvent.click(screen.getByText('施测条件与版本'))
  expect(screen.getByText('1.1.0')).toBeVisible()
  expect(screen.getByText('主试施测 · 电脑')).toBeVisible()
})

it('keeps unavailable results out of the report and permits a retry', async () => {
  const load = vi.fn<() => Promise<CognitiveAbilityReportData>>()
    .mockRejectedValueOnce(Error('PRIVATE_BACKEND_ERROR'))
    .mockResolvedValueOnce(report)
  render(<CognitiveAbilityFinalReportPanel load={load}/>)
  fireEvent.click(screen.getByRole('button', { name: '查看认知任务报告' }))
  await screen.findByText('当前没有可查看的认知任务报告。')
  expect(screen.queryByText('PRIVATE_BACKEND_ERROR')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '重新读取认知任务报告' }))
  await screen.findByRole('region', { name: '认知任务报告' })
  expect(load).toHaveBeenCalledTimes(2)
})


it('drops a loaded report as soon as the authorized loader identity changes', async () => {
  const first = vi.fn(async()=>report)
  const second = vi.fn(async()=>({ ...report, title: '下一份报告' }))
  const view = render(<CognitiveAbilityFinalReportPanel load={first}/>)
  fireEvent.click(screen.getByRole('button', { name: '查看认知任务报告' }))
  await screen.findByText(report.title)
  view.rerender(<CognitiveAbilityFinalReportPanel load={second}/>)
  expect(screen.queryByText(report.title)).not.toBeInTheDocument()
  expect(second).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '查看认知任务报告' }))
  expect(await screen.findByText('下一份报告')).toBeVisible()
})
