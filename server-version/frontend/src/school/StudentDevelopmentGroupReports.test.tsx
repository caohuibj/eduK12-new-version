import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { StudentDevelopmentGroupReports } from './StudentDevelopmentGroupReports'
import type { SchoolApi } from './SchoolRecovery'

it('renders counts only for independently disclosable cells and clears the old school on switch', async () => {
  const api = vi.fn(async (path: string) => path.endsWith('/groups') ? { list: [
    { title: '合成学校体验', trackId: 'track', runId: 'run', band: 'G46', subject: 'general' },
  ] } : {
    state: 'AVAILABLE', title: '合成学校体验', advice: '合成改进建议', minimum: 20,
    metrics: [{ tool: 'school', metricId: 'rest', label: '休息机会', status: 'SUPPRESSED' },
      { tool: 'school', metricId: 'load', label: '学习负担', status: 'AVAILABLE', valid: 20,
        bins: { lower: 0, middle: 0, higher: 20, missing: 0 } }],
  }) as unknown as SchoolApi
  const ui = render(<StudentDevelopmentGroupReports api={api} organizationId="school-a" />)
  await screen.findByRole('option', { name: '合成学校体验 · G46' })
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'track' } })
  fireEvent.click(screen.getByRole('button', { name: '查看匿名汇总' }))
  expect(await screen.findByRole('row', { name: '休息机会 暂不披露' })).toBeInTheDocument()
  expect(screen.getByRole('row', { name: /学习负担.*20/ })).toBeInTheDocument()
  ui.rerender(<StudentDevelopmentGroupReports api={api} organizationId="school-b" />)
  expect(screen.queryByRole('table')).toBeNull()
})
