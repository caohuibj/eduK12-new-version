import { describe, expect, it } from 'vitest'
import { generateMatrixCandidateBanks } from '../../modules/cognitive-ability/matrix/generator'
import {
  matrixCellHash, matrixGridHash, type MatrixCell, type MatrixComponent,
} from '../../modules/cognitive-ability/matrix/geometry'
import { projectMatrixItem, scoreMatrixResponse, summarizeMatrixPilot, validateMatrixCandidateGeometry } from '../../modules/cognitive-ability/matrix/runtime'
import { matrixSolverVersion, solveMatrixGrid } from '../../modules/cognitive-ability/matrix/solver'

const seed = 'eduK12-enmr-v1.0.0'
const banks = generateMatrixCandidateBanks(seed)
const component = (shapeId: MatrixComponent['shapeId'], position: MatrixComponent['position']): MatrixComponent =>
  ({ shapeId, position, orientation: 0, size: 2, texture: 'outline' })

describe('original matrix candidates', () => {
  it('prepares reproducible pools with independent template identities and no scientific approval', () => {
    const replay = generateMatrixCandidateBanks(seed)
    expect(replay.choice.bankHash).toBe(banks.choice.bankHash)
    expect(replay.construction.bankHash).toBe(banks.construction.bankHash)
    const choice = banks.choice.items.filter(item => item.stage === 'FORMAL')
    const construction = banks.construction.items.filter(item => item.stage === 'FORMAL')
    expect(choice).toHaveLength(352)
    expect(construction).toHaveLength(144)
    expect(banks.choice.items.filter(item => item.stage === 'PRACTICE')).toHaveLength(32)
    expect(banks.construction.items.filter(item => item.stage === 'PRACTICE')).toHaveLength(32)
    expect(Array.from({ length: 5 }, (_, index) => choice.filter(item => item.designLevel === index + 1).length))
      .toEqual([96, 96, 96, 40, 24])
    expect(Array.from({ length: 4 }, (_, index) => construction.filter(item => item.designLevel === index + 1).length))
      .toEqual([36, 36, 36, 36])
    const both = [...banks.choice.items, ...banks.construction.items]
    expect(new Set(both.map(item => item.familyId)).size).toBe(both.length)
    expect(new Set(both.map(item => item.itemId)).size).toBe(both.length)
    expect(new Set(both.map(item => item.stimulusHash)).size).toBe(both.length)
    expect(new Set(choice.map(item => item.ruleFamily)).size).toBe(8)
    expect(both.every(item => item.reviewStatus === 'DRAFT' && item.rightsStatus === 'INTERNAL_PENDING' && item.calibrationId === null)).toBe(true)
    expect(Object.isFrozen(banks.choice.items[0].grid)).toBe(true)
  })

  it('solves every masked grid independently and retains only unique distractors', () => {
    for (const item of [...banks.choice.items, ...banks.construction.items]) {
      const [solution, ...other] = solveMatrixGrid(item.grid, item.gridSize)
      expect(other).toHaveLength(0)
      expect(solution.length).toBeGreaterThan(0)
      const visible = item.grid.flatMap(cell => cell ?? [])
      for (const component of solution) {
        expect(visible.some(known => known.shapeId === component.shapeId)).toBe(true)
        expect(visible.some(known => known.texture === component.texture)).toBe(true)
      }
      expect(item.validationTrace).toEqual({
        solverVersion: matrixSolverVersion, solutionCount: 1, completionHash: matrixCellHash(solution),
      })
      expect(item.stimulusHash).toBe(matrixGridHash(item.grid))
      if (item.mode === 'choice') {
        expect(item.options).toHaveLength(6)
        expect(new Set(item.options.map(option => matrixCellHash(option.cell))).size).toBe(6)
        expect(item.options.find(option => option.optionId === item.key)?.cell).toEqual(solution)
      } else expect(item.target).toEqual(solution)
    }
  })

  it('does not treat the enum order of unfamiliar shapes as observable evidence', () => {
    const circle = component('circle', 4)
    const square = component('square', 4)
    const triangle = component('triangle', 4)
    const arrow = component('arrow', 4)
    const solutions = solveMatrixGrid([
      [circle], [square], [triangle],
      [square], [triangle], [arrow],
      [triangle], [arrow], null,
    ], 3)
    expect(solutions).toContainEqual([component('diamond', 4)])
    expect(solutions).toContainEqual([component('cross', 4)])
  })

  it('rejects frozen candidate coordinates, duplicate visible options and a changed answer key', () => {
    const item = banks.choice.items[0]
    if (item.mode !== 'choice') throw new Error('Expected choice fixture')
    expect(validateMatrixCandidateGeometry(item)).toEqual(item.options.find(option => option.optionId === item.key)?.cell)
    expect(() => validateMatrixCandidateGeometry({ ...item, gridSize: item.gridSize === 2 ? 3 : 2 })).toThrow('INVALID_MATERIAL')
    const options = item.options.map((option, index) => index === 1 ? { ...option, cell: item.options[0].cell } : option)
    expect(() => validateMatrixCandidateGeometry({ ...item, options })).toThrow('INVALID_MATERIAL')
    const otherKey = item.optionIds.find(optionId => optionId !== item.key)!
    expect(() => validateMatrixCandidateGeometry({ ...item, key: otherKey })).toThrow('INVALID_MATERIAL')
    expect(validateMatrixCandidateGeometry({ ...item,
      validationTrace: { ...item.validationTrace, solverVersion: 'enmr-solver-1.0.0' },
    })).toEqual(validateMatrixCandidateGeometry(item))
  })

  it('detects distinct legal interpretations before checking any choice options', () => {
    const circle = component('circle', 0)
    const square = component('square', 1)
    const triangle = component('triangle', 2)
    const grid: (MatrixCell | null)[] = [
      [circle], [square], [circle, square],
      [square], [triangle], [square, triangle],
      [circle, square], [circle, triangle], null,
    ]
    const solutions = solveMatrixGrid(grid, 3)
    expect(solutions).toContainEqual([circle, square, triangle])
    expect(solutions).toContainEqual([square, triangle])
  })
})

describe('frozen matrix item interaction', () => {
  it('uses stable choice IDs and strips key, rule, difficulty and bank evidence from current item views', () => {
    const item = banks.choice.items[0]
    if (item.mode !== 'choice') throw new Error('Expected choice fixture')
    const distractors = item.optionIds.filter(id => id !== item.key)
    const shown = [distractors[0], item.key, distractors[1]]
    const view = projectMatrixItem(item, shown)
    expect(view.mode).toBe('choice')
    if (view.mode !== 'choice') throw new Error('Expected choice projection')
    expect(view.options.map(option => option.optionId)).toEqual(shown)
    expect(view.cells.filter(cell => cell === null)).toHaveLength(1)
    expect(Object.keys(view).sort()).toEqual(['cells', 'gridSize', 'itemId', 'mode', 'options', 'stage'])
    expect(scoreMatrixResponse(item, { itemId: item.itemId, optionId: item.key }, shown).correct).toBe(1)
    expect(scoreMatrixResponse(item, { itemId: item.itemId, optionId: distractors[0] }, shown).correct).toBe(0)
    expect(() => scoreMatrixResponse(item, { itemId: item.itemId, optionId: distractors[2] }, shown)).toThrow('INVALID_RESPONSE')
    expect(() => scoreMatrixResponse(item, { itemId: item.itemId, optionId: item.key, score: 999 }, shown)).toThrow('INVALID_RESPONSE')
  })

  it('normalizes order and symmetric orientations, scores exact matches, and rejects invalid coordinates', () => {
    const original = banks.construction.items[0]
    if (original.mode !== 'construction') throw new Error('Expected construction fixture')
    const circle = component('circle', 0)
    const square = component('square', 4)
    const triangle = component('triangle', 4)
    const item = { ...original, target: [circle, square] }
    const score = (finalComponents: unknown) => scoreMatrixResponse(item, { itemId: item.itemId, finalComponents })
    expect(score([square, { ...circle, orientation: 270 }])).toMatchObject({
      correct: 1, truePositive: 2, falsePositive: 0, falseNegative: 0, jaccard: 1,
    })
    expect(score([circle, triangle])).toMatchObject({
      correct: 0, truePositive: 1, falsePositive: 1, falseNegative: 1, jaccard: 1 / 3,
    })
    expect(score([])).toMatchObject({ correct: 0, jaccard: 0 })
    expect(() => score([{ ...circle, position: 9 }])).toThrow('INVALID_COMPONENTS')
    expect(() => score([square, triangle])).toThrow('INVALID_COMPONENTS')
    const view = projectMatrixItem(item)
    expect(Object.keys(view).sort()).toEqual(['cells', 'gridSize', 'itemId', 'mode', 'stage', 'tools'])
    expect(view.mode === 'construction' && view.tools.shapeTemplates.length).toBe(8)
  })

  it('separates missingness and RT from accuracy and restricts low-coverage outputs', () => {
    const items = banks.choice.items.filter(item => item.stage === 'FORMAL' && item.ruleFamily === 'F01').slice(0, 10)
    expect(items).toHaveLength(10)
    const six = items.slice(0, 6).map((item, index) => ({
      itemId: item.itemId, correct: index ? 1 as const : 0 as const,
      status: 'ANSWERED' as const, elapsedMs: (index + 1) * 100,
    }))
    const stats = summarizeMatrixPilot(items, [
      ...six,
      { itemId: items[6].itemId, status: 'SKIPPED' },
      { itemId: items[7].itemId, status: 'TECHNICAL_FAILURE' },
    ], [])
    expect(stats.participant).toMatchObject({
      presented: 8, answered: 6, valid: 6, skipped: 1, technicalFailure: 1, notPresented: 2,
      correct: 5, accuracy: 5 / 6, medianRtMs: 350, lowerQuartileRtMs: 225, upperQuartileRtMs: 475,
    })
    expect(stats.research).toMatchObject({ meetsValidResponseThreshold: false, byRuleFamily: { F01: { valid: 6, correct: 5 } } })
    expect(summarizeMatrixPilot(items, six.slice(0, 5), []).research.byRuleFamily).toEqual({})
    expect(() => summarizeMatrixPilot(items, [six[0], six[0]], [])).toThrow('INVALID_RESPONSE')
  })
})
