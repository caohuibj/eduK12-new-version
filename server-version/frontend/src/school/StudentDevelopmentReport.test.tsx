import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { StudentDevelopmentReport, type StudentDevelopmentReportView } from './StudentDevelopmentReport'

const view: StudentDevelopmentReportView = {
  header: { title: '合成报告', plan: 'G_A', version: '1.0.0', templateVersion: '1.0.0',
    band: 'G46', subject: 'general', audience: 'STUDENT', date: '2026-11-30T08:00:00Z' },
  boundary: '试测边界', status: 'PARTIAL', notes: [], actions: [],
  units: [{
    slot: 'slot_1', title: '合成任务', exactVersion: '1.0.0', form: 'A', phase: 'screen', sourceRole: 'student',
    quality: 'PARTIAL', summary: [], metrics: [
      { metricId: 'valid-zero', label: '合法零分', value: 0, unit: 'ratio', numerator: 0, validN: 12, plannedN: 12 },
      { metricId: 'missing', label: '缺少机会', value: null, unit: 'ratio', numerator: null, validN: 2, plannedN: 12 },
    ],
  }],
}

it('prints only after refreshing the report and removes an unauthorized stale projection', async () => {
  const reauthorizePrint = vi.fn().mockResolvedValueOnce(view).mockRejectedValueOnce(new Error('consent revoked'))
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    expect(document.documentElement).toHaveClass('printing-development-report')
  })
  render(<StudentDevelopmentReport initial={view} reauthorizePrint={reauthorizePrint} />)
  expect(screen.getByRole('table', { name: '合成任务的指标与观察数' })).toBeInTheDocument()
  expect(screen.getByRole('row', { name: /合法零分.*0%.*12/ })).toBeInTheDocument()
  expect(screen.getByRole('row', { name: /缺少机会.*观察不足.*2/ })).toBeInTheDocument()
  const button = screen.getByRole('button', { name: '打印／保存 PDF' })
  fireEvent.click(button)
  await waitFor(() => expect(print).toHaveBeenCalledOnce())
  expect(document.documentElement).not.toHaveClass('printing-development-report')
  fireEvent.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('当前授权无法打印')
  expect(print).toHaveBeenCalledOnce()
  expect(screen.queryByRole('table')).toBeNull()
  print.mockRestore()
})

it('identifies an already submitted report that is awaiting independent review', () => {
  render(<StudentDevelopmentReport initial={{ ...view, status: 'PENDING_REVIEW',
    units: [{ ...view.units[0], quality: 'PENDING_REVIEW', metrics: [], summary: ['待人工复核'] }] }} reauthorizePrint={vi.fn()} />)
  expect(screen.getByRole('status')).toHaveTextContent('作品已提交，待人工复核。')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})
