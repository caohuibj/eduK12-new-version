import { describe, expect, it } from 'vitest'
import { projectMathSupportClassCounts, projectMathSupportClassMetrics } from '../../modules/math-learning-support/class-aggregate'

const metric = (n: number, start = 0) => ({
  id: 'accuracy', label: '本次已学材料正确比例', unit: 'ratio',
  rows: Array.from({ length: n }, (_, i) => ({ studentId: 'synthetic:' + (i + start), sourceResultHash: 'final:1', value: 0.75 })),
})

describe('math support class disclosures', () => {
  it('uses the valid score denominator and withholds the whole numeric cell below ten', () => {
    expect(projectMathSupportClassMetrics([metric(9)], [])).toEqual({
      metrics: [{ id: 'accuracy', label: '本次已学材料正确比例', state: 'SUPPRESSED' }], contributors: {},
    })
    expect(projectMathSupportClassMetrics([metric(10)], []).metrics[0]).toMatchObject({
      state: 'READY', validNRange: [10, 14], mean: 0.75,
    })
  })

  it('blocks small changes to contributor membership and overlapping score revisions', () => {
    const prior = projectMathSupportClassMetrics([metric(10)], []).contributors
    expect(projectMathSupportClassMetrics([metric(11)], [prior]).metrics[0].state).toBe('SUPPRESSED')
    const edited = metric(10)
    edited.rows[0].sourceResultHash = 'final:2'
    expect(projectMathSupportClassMetrics([edited], [prior]).metrics[0].state).toBe('SUPPRESSED')
    expect(projectMathSupportClassMetrics([metric(10)], [prior]).metrics[0].state).toBe('READY')
    expect(projectMathSupportClassMetrics([metric(10, 10)], [prior]).metrics[0].state).toBe('READY')
  })

  it('hides a complementary category when only one category has fewer than five observations', () => {
    expect(projectMathSupportClassCounts([{ key: 'a', count: 4 }, { key: 'b', count: 8 }, { key: 'c', count: 9 }])).toEqual({
      state: 'READY', cells: [{ key: 'a', count: null }, { key: 'b', count: null }, { key: 'c', count: 9 }],
    })
    expect(projectMathSupportClassCounts([{ key: 'a', count: 4 }, { key: 'b', count: 6 }])).toEqual({ state: 'SUPPRESSED' })
  })
})
