import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { Task } from '../Task'
import { NamingItem } from '../NamingItem'
import { Stimulus } from '../Stimulus'
import { formalItems } from '../protocol'
import { contours } from '../artwork'
const context = {
  sessionId: 'fragments-test',
  testType: 'fragmentedobjects',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  attemptNo: 1,
  config: { totalTrials: 6 },
  randomSeed: 'school-fragments',
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const nameImage = (name: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: '物体名称' }), { target: { value: name } })
  click('提交名称')
}
const flush = async () => {
  await act(async () => {})
}
function host(save: (p: Record<string, unknown>) => Promise<boolean>, finish = vi.fn(async () => {})) {
  function Host() {
    const [index, setIndex] = useState(0)
    return (
      <Task
        taskContext={context}
        trialIndex={index}
        onTrialComplete={async (record) => {
          const ok = await save(record)
          if (ok) setIndex((n) => n + 1)
          return ok
        }}
        onTaskComplete={finish}
      />
    )
  }
  render(<Host />)
}
afterEach(cleanup)
describe('incomplete object naming', () => {
  it('renders original nested windows on all 21 images and never exposes the noun in the stimulus', () => {
    const view = render(<Stimulus id="demo" level={1} />)
    expect(Object.keys(contours)).toHaveLength(21)
    for (const id of Object.keys(contours)) {
      let previous = new Set<string>()
      for (const level of [1, 2, 3, 4]) {
        view.rerender(<Stimulus id={id} level={level} />)
        const svg = view.container.querySelector('svg')!
        expect(svg.querySelector('title,text')).toBeNull()
        expect(svg.querySelectorAll('g>path')).toHaveLength(contours[id].length)
        if (level === 4) {
          expect(svg.querySelector('clipPath')).toBeNull()
          continue
        }
        const cells = new Set(
          [...svg.querySelectorAll('clipPath rect')].map(
            (r) => r.getAttribute('x') + '/' + r.getAttribute('y'),
          ),
        )
        expect(cells.size).toBe(level * 16)
        for (const v of previous) expect(cells.has(v)).toBe(true)
        previous = cells
      }
    }
  })
  it('checks unhinted entries, preserves attempts across retries and delivers independent whole items to FINAL', async () => {
    const save = vi
      .fn<(r: Record<string, unknown>) => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true)
    const finish = vi.fn(async () => {})
    host(save, finish)
    click('开始练习')
    click('我说，别人照录')
    click('再看一些')
    nameImage('冰淇淋')
    click('继续练习')
    nameImage('气球')
    expect(save).not.toHaveBeenCalled()
    click('开始正式测验')
    const labels = ['梳子', '袜子', '书包', '钥匙', '雨伞', '剪刀']
    for (const [i, item] of formalItems(context.randomSeed, 6).entries()) {
      if (i === 4) click('开始整图命名')
      expect(screen.queryByText(labels[i])).toBeNull()
      if (!i) nameImage('石块')
      nameImage(labels[i])
      await flush()
      if (!i) {
        const raw = save.mock.calls[0][0]
        expect(raw).toMatchObject({
          itemId: item.id,
          condition: 'fragment',
          attempts: ['石块', '梳子'],
          entryMode: 'verbatim',
        })
        click('重试保存')
        await flush()
        expect(save.mock.calls[1][0]).toEqual(raw)
      }
    }
    expect(save).toHaveBeenCalledTimes(7)
    expect(finish).toHaveBeenCalledOnce()
  })
  it('preserves prior levels at interruption and distinguishes deliberate nonrecognition from skipping', () => {
    const save = vi.fn(),
      item = { id: 'x01', condition: 'fragment' } as const
    const view = render(<NamingItem item={item} training={false} keyboardOnly={false} onAnswer={save} />)
    click('再看一些')
    fireEvent.blur(window)
    expect(screen.queryByRole('img')).toBeNull()
    click('继续')
    expect(save).toHaveBeenLastCalledWith({ attempts: [null], status: 'interrupted' })
    view.rerender(<NamingItem key="skip" item={item} training={false} keyboardOnly={false} onAnswer={save} />)
    click('无法作答，跳过本图')
    click('回到本图')
    click('无法作答，跳过本图')
    click('确认跳过')
    expect(save).toHaveBeenLastCalledWith({ attempts: [], status: 'skipped' })
    view.rerender(<NamingItem key="miss" item={item} training={false} keyboardOnly={false} onAnswer={save} />)
    for (let i = 0; i < 3; i++) click('再看一些')
    click('完整图也没认出')
    expect(save).toHaveBeenLastCalledWith({ attempts: [null, null, null, null], status: 'completed' })
  })
  it('keeps the real trials closed after incomplete practice', () => {
    const save = vi.fn()
    host(save)
    click('开始练习')
    click('我自己输入')
    for (let i = 0; i < 3; i++) click('再看一些')
    click('完整图也没认出')
    click('继续练习')
    nameImage('气球')
    expect(screen.queryByRole('button', { name: '开始正式测验' })).toBeNull()
    click('重新练习')
    expect(screen.getByRole('button', { name: '开始练习' })).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })
})
