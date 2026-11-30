import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ComponentType } from 'react'
import type { CognitiveTaskProps } from '../../../core/runner.types'
import { items, itemOrder, material, localDate, orientation, weekdays, type FieldKey } from './protocol'
afterEach(cleanup)
const click = (text: string) => fireEvent.click(screen.getByRole('button', { name: text }))
const write = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } })
export function exerciseField(key: FieldKey, Task: ComponentType<CognitiveTaskProps>) {
  const ctx = {
    testType: key,
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    sessionId: 'synthetic',
    attemptNo: 1,
    randomSeed: 'onsite-ui',
    config: { totalTrials: 1, stimulusSetVersion: material(key) },
  }
  it('requires an assigned observer', () => {
    render(<Task taskContext={ctx} trialIndex={0} onTrialComplete={vi.fn()} />)
    expect(screen.getByRole('alert')).toHaveTextContent('主试')
  })
  it.each(key === 'gratingorientation' ? ['complete', 'stop'] : ['complete'])('saves formal observations once (%s)', async mode => {
    const save = vi.fn().mockResolvedValue(true),
      finish = vi.fn().mockResolvedValue(undefined)
    render(
      <Task
        taskContext={{ ...ctx, examinerAdministration: 'TEACHER_OBSERVED_STUDENT' }}
        trialIndex={0}
        onTrialComplete={save}
        onTaskComplete={finish}
      />,
    )
    click('开始练习')
    click('确认并开始演练')
    expect(screen.getByRole('alert')).toBeInTheDocument()
    write(orientation(key) ? '现场参照单版本代码' : '器材型号及版本或批次代码', 'KIT-A')
    if (key === 'smelltasteid') write('味条批次代码', 'QA-TASTE')
    if (key === 'gratingorientation') write('器材标定接触力（毫牛顿）', '100')
    write('主试代码', 'QA-A')
    if (key === 'gestureimitation') write('独立观察者乙代码', 'QA-B')
    if (key === 'nineholepeg') write('优势手', '右')
    if (['gratingorientation', 'endstategrip'].includes(key)) write('本次施测手', '右')
    screen.getAllByRole('checkbox').forEach((n) => fireEvent.click(n))
    click('确认并开始演练')
    function round(block: number, limit?: number) {
      for (const item of items(key, ctx.randomSeed, block, '右').slice(0, limit)) {
        const ref = block
          ? localDate(new Date().toISOString(), Intl.DateTimeFormat().resolvedOptions().timeZone)
          : '2026-04-06'
        item.fields.forEach((f, i) => {
          if (key === 'gestureimitation' && i === 3) click('锁定甲的评分并登记乙')
          const value = f.date
            ? ref
            : key === 'timeorientation' && item.id === 'weekday' && i === 0
              ? weekdays[new Date(ref + 'T00:00:00Z').getUTCDay()]
              : f.choices
                ? i === 0 && item.answer
                  ? item.answer
                  : f.choices[0]
                : String(item.model ? item.model[i] : (f.range?.[0] ?? 0))
          write(f.label, value)
        })
        click('确认本项观察')
      }
    }
    round(0)
    expect(save).not.toHaveBeenCalled()
    click('准备正式测验')
    click('开始正式测验')
    round(itemOrder(key, ctx.randomSeed)[0], mode === 'stop' ? 10 : undefined)
    if (mode === 'stop') {
      write('中止原因','equipment')
      click('中止本份施测')
    }
    click('保存本份记录')
    await waitFor(() => expect(finish).toHaveBeenCalledTimes(1))
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0].entries.length).toBeGreaterThan(0)
    expect(finish).toHaveBeenCalledTimes(1)
    if (mode === 'stop') {
      expect(save.mock.calls[0][0]).toMatchObject({status:'interrupted',stopReason:'equipment'})
      expect(save.mock.calls[0][0].entries).toHaveLength(10)
    }
  })
}
