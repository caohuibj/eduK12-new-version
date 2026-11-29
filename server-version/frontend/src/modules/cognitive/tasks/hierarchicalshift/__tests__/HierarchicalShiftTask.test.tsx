import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Compound, HierarchicalShiftTask } from '../HierarchicalShiftTask'
import { formalPlan, practicePlan, required } from '../protocol'
afterEach(cleanup)
describe('compound figures and selective attention', () => {
  it('renders the instructed local shape sixteen times, at a common radius only for the global circle', () => {
    for (const global of ['circle', 'square'] as const)
      for (const local of ['circle', 'square'] as const) {
        const view = render(<Compound global={global} local={local} />),
          nodes = view.container.querySelectorAll('svg g > *')
        expect(nodes.length).toBe(16)
        const radii = Array.from(nodes).map((el) => {
          expect(el.tagName).toBe(local === 'circle' ? 'circle' : 'rect')
          const x = Number(el.getAttribute(local === 'circle' ? 'cx' : 'x')) + (local === 'circle' ? 0 : 4)
          const y = Number(el.getAttribute(local === 'circle' ? 'cy' : 'y')) + (local === 'circle' ? 0 : 4)
          return Math.round(Math.hypot(x - 80, y - 80))
        })
        expect(new Set(radii).size === 1).toBe(global === 'circle')
        view.unmount()
      }
  })
  it('begins with an explained example, enters independent practice and records no formal response', () => {
    const append = vi.fn()
    render(
      <HierarchicalShiftTask
        taskContext={{
          sessionId: 'e',
          testType: 'hierarchicalshift',
          engineVersion: '1.0.0',
          scoringVersion: '1.0.0',
          configVersion: '1.0.0',
          attemptNo: 1,
          randomSeed: 's',
          config: { totalTrials: 17 },
        }}
        trialIndex={0}
        onTrialComplete={append}
      />,
    )
    expect(screen.getByText(/小圆排成一个大方形/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
    expect(screen.getByRole('button', { name: '圆形' })).toBeTruthy()
    expect(append).not.toHaveBeenCalled()
  })
  it('changes the correct key order on every practice retry while keeping both keys and levels balanced', () => {
    for (const seed of ['school', 'practice']) {
      const rounds = [0, 1, 2].map(round => practicePlan(seed, round))
      expect(new Set(rounds.map(items => items.map(required).join('-'))).size).toBe(3)
      for (const items of rounds) {
        expect(items.filter(item => item.level === 'global')).toHaveLength(2)
        expect(items.filter(item => required(item) === 1)).toHaveLength(2)
      }
    }
  })
  it('balances switch direction and motor key within each independently scored block', () => {
    for (const seed of ['example', 'other', 'again'])
      for (const total of [17, 34, 51]) {
        const all = formalPlan(seed, total)
        for (let s = 0; s < total; s += 17) {
          const cells = new Map<string, number>()
          for (let i = s + 1; i < s + 17; i++) {
            const a = all[i - 1],
              b = all[i]
            const k = [a.level, b.level, required(a) === required(b), b.global === b.local].join('/')
            cells.set(k, (cells.get(k) ?? 0) + 1)
          }
          expect(cells.size).toBe(16)
          expect([...cells.values()].every((n) => n === 1)).toBe(true)
        }
      }
  })
})
