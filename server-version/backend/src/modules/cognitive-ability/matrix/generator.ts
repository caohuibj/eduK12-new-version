import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { seededRandom, shuffleInPlace } from '../../cognitive/randomization-primitives'
import {
  matrixAngles, matrixCellHash, matrixGridHash, matrixPositions, matrixShapes, matrixSizes, matrixTextures, normalizeMatrixCell,
  MatrixMaterialError, type MatrixCell, type MatrixComponent, type MatrixGrid, type MatrixGridSize,
  type MatrixPosition, type MatrixShape,
} from './geometry'
import {
  archivedMatrixSolverVersions, canonicalCellKey, matrixSetOperation, matrixSolverVersion, packOrders, setOperations, solveMatrixGrid, type MatrixSetOperation,
} from './solver'

export const matrixGeneratorVersion = 'enmr-generator-1.1.0'
export const matrixRuleFamilies = ['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08'] as const
export type MatrixRuleFamily = typeof matrixRuleFamilies[number]
export type MatrixDesignLevel = 1 | 2 | 3 | 4 | 5
export type MatrixMode = 'choice' | 'construction'
export type MatrixStage = 'FORMAL' | 'PRACTICE'

interface MatrixCandidateBase {
  itemId: string
  familyId: string
  bankVersion: string
  gridSize: MatrixGridSize
  ruleFamily: MatrixRuleFamily
  designLevel: MatrixDesignLevel
  stage: MatrixStage
  stimulusHash: string
  grid: MatrixGrid
  reviewStatus: 'DRAFT' | 'APPROVED'
  rightsStatus: 'INTERNAL_PENDING' | 'ALLOWED'
  calibrationId: string | null
  sourceRule: readonly string[]
  validationTrace: {
    solverVersion: typeof archivedMatrixSolverVersions[number]
    solutionCount: 1
    completionHash: string
  }
}

export type MatrixCandidate = MatrixCandidateBase & (
  | { mode: 'choice'; optionIds: readonly string[]; options: readonly { optionId: string; cell: MatrixCell }[]; key: string }
  | { mode: 'construction'; optionIds: readonly []; key: null; target: MatrixCell }
)

interface GeneratorTrace {
  gridSize: MatrixGridSize
  blankIndex: number
  cells: MatrixCell[]
  sourceRule: string[]
  distractors?: MatrixCell[]
}
type Draw = () => number
type Slope = readonly [row: number, column: number]

const orientedShapes = ['triangle', 'arrow', 'chevron', 'flag'] as const
const draftBankVersions = { choice: 'enmr-choice-1.1.0', construction: 'enmr-construction-1.1.0' }
const availableFamilies: Record<MatrixDesignLevel, readonly MatrixRuleFamily[]> = {
  1: ['F01', 'F02', 'F03', 'F04', 'F05'],
  2: ['F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08'],
  3: ['F02', 'F03', 'F05', 'F06', 'F07', 'F08'],
  4: ['F06', 'F07', 'F08'],
  5: ['F06', 'F08'],
}

function sample<T>(values: readonly T[], draw: Draw): T {
  return values[Math.floor(draw() * values.length)]
}

const modulo = (value: number, by: number) => (value % by + by) % by
const axisSteps = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const
const twoAxisSteps = [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const

function surface<T>(domain: readonly T[], delta: Slope, index: number, size: number, intercept: number): T {
  const ordinal = intercept + delta[0] * Math.floor(index / size) + delta[1] * (index % size)
  return domain[modulo(ordinal, domain.length)]
}

function glyph(draw: Draw, position: MatrixPosition, shapeId: MatrixShape = sample(matrixShapes, draw)): MatrixComponent {
  return {
    shapeId,
    orientation: 0,
    position,
    size: sample(matrixSizes, draw),
    texture: sample(matrixTextures, draw),
  }
}

function pack(base: MatrixComponent, positions: readonly MatrixPosition[]): MatrixCell {
  return positions.map(position => ({ ...base, position })).sort((a, b) => a.position - b.position)
}

function featureTrace(family: MatrixRuleFamily, level: MatrixDesignLevel, gridSize: MatrixGridSize, draw: Draw): GeneratorTrace {
  const countOrder = sample(packOrders, draw)
  const slope = sample<Slope>(level === 3 ? twoAxisSteps : axisSteps, draw)
  const secondarySlope: Slope = Math.abs(slope[0]) ? [0, 1] : [1, 0]
  const base = glyph(draw, sample(matrixPositions, draw), family === 'F04' || family === 'F08'
    ? sample(orientedShapes, draw) : sample(matrixShapes, draw))
  const shift = Math.floor(draw() * 12)
  const startX = base.position % 3
  const startY = Math.floor(base.position / 3)
  const alternateCountOrder = sample(packOrders, draw)
  const cells = Array.from({ length: gridSize ** 2 }, (_, index): MatrixCell => {
    const ladder = <T>(domain: readonly T[], motion: Slope = slope, start = shift) => surface(domain, motion, index, gridSize, start)
    switch (family) {
      case 'F01': {
        const line = slope[0] !== 0 ? Math.floor(index / gridSize) : index % gridSize
        const parity = (line + shift) % 2
        const primary = pack(base, countOrder.slice(0, shift % 4 + 1))
        const alternate = pack({ ...base, texture: matrixTextures[(shift + 1) % 4] }, alternateCountOrder.slice(0, (shift + 1) % 4 + 1))
        return parity ? primary : alternate
      }
      case 'F02': {
        const count = ladder([1, 2, 3, 4, 5, 6])
        return pack({ ...base, ...(level === 2 ? { texture: ladder(matrixTextures, secondarySlope) } : {}) }, countOrder.slice(0, count))
      }
      case 'F03': {
        const x = ladder([0, 1, 2], slope, startX)
        const y = level === 1 ? startY : ladder([0, 1, 2], secondarySlope, startY)
        return [{ ...base, position: matrixPositions[y * 3 + x],
          ...(level === 3 ? { size: ladder(matrixSizes) } : {}) }]
      }
      case 'F04': return [{ ...base, orientation: ladder(matrixAngles),
        ...(level === 2 ? { texture: ladder(matrixTextures, secondarySlope) } : {}) }]
      case 'F05': {
        const shape = ladder(matrixShapes)
        const texture = ladder(matrixTextures, level === 2 ? secondarySlope : slope)
        const scale = ladder(matrixSizes, secondarySlope)
        return [{ ...base, shapeId: shape,
          ...(level >= 2 ? { texture } : {}), ...(level === 3 ? { size: scale } : {}) }]
      }
      case 'F08': {
        const x = level >= 3 ? ladder([0, 1, 2], secondarySlope, startX) : startX
        const y = level >= 4 ? ladder([0, 1, 2], slope, startY) : startY
        return [{ ...base, position: matrixPositions[y * 3 + x], orientation: ladder(matrixAngles),
          texture: ladder(matrixTextures, secondarySlope), ...(level >= 4 ? { size: ladder(matrixSizes, [1, -1]) } : {}) }]
      }
      default: throw new MatrixMaterialError('INVALID_MATERIAL')
    }
  })
  return { gridSize, blankIndex: Math.floor(draw() * cells.length), cells,
    sourceRule: [family, 'row shift ' + slope[0], 'column shift ' + slope[1]] }
}

function addMarker(trace: GeneratorTrace, designLevel: MatrixDesignLevel, draw: Draw) {
  const marker = glyph(draw, 6, sample(orientedShapes, draw))
  const rotation = sample(twoAxisSteps, draw)
  const axis = sample(axisSteps, draw)
  const shift = Math.floor(draw() * 12)
  trace.sourceRule.push('independent marker orientation and position')
  if (designLevel === 5) trace.sourceRule.push('cross-axis marker size')
  trace.cells = trace.cells.map((cell, index) => [...cell, {
    ...marker,
    position: surface([6, 7, 8] as const, axis, index, 3, shift),
    orientation: surface(matrixAngles, rotation, index, 3, shift),
    size: designLevel === 5 ? surface(matrixSizes, [1, -1], index, 3, shift) : marker.size,
  }])
  const targetMarker = trace.cells[trace.blankIndex].find(component => component.position >= 6)!
  trace.distractors = trace.distractors?.map(cell => [...cell, targetMarker])
}

function setTrace(level: MatrixDesignLevel, draw: Draw): GeneratorTrace | null {
  const operation = sample(setOperations, draw)
  const axis = sample(['row', 'column'] as const, draw)
  const atomPositions = shuffleInPlace([...matrixPositions].slice(0, 6), draw).slice(0, 4 + Number(level >= 3))
  const atoms = atomPositions.map(position => glyph(draw, position))
  const operands = () => atoms.filter(() => draw() < 0.54).sort((a, b) => a.position - b.position)
  const grids: MatrixCell[][] = []
  for (let line = 0; line < 3; line++) {
    const lhs = operands()
    const rhs = operands()
    const output = matrixSetOperation(lhs, rhs, operation)
    if (!output || (!lhs.length && !rhs.length)) return null
    grids.push([lhs, rhs, output])
  }
  const cells = grids.flatMap((line, row) => axis === 'row' ? line : line.map((_, column) => grids[column][row]))
  const unchosen = setOperations.flatMap(another => {
    const output = matrixSetOperation(grids[2][0], grids[2][1], another)
    return output && another !== operation ? [output] : []
  })
  const trace = { gridSize: 3 as const, blankIndex: 8, cells, sourceRule: ['F06', axis + ' ' + operation], distractors: unchosen }
  if (level >= 4) addMarker(trace, level, draw)
  return trace
}

function latinTrace(level: MatrixDesignLevel, draw: Draw): GeneratorTrace {
  const positions = shuffleInPlace([...matrixPositions].slice(0, 6), draw)
  const values = Array.from({ length: 3 }, (_, index) => pack(glyph(draw, positions[index]), positions.slice(index, index + 1 + Number(level >= 3))))
  const slope = sample(twoAxisSteps, draw)
  const intercept = Math.floor(draw() * 3)
  const cells = Array.from({ length: 9 }, (_, index) => surface(values, slope, index, 3, intercept))
  const trace = { gridSize: 3 as const, blankIndex: Math.floor(draw() * cells.length), cells, sourceRule: ['F07', 'one of each composition per row and column'] }
  if (level === 4) addMarker(trace, level, draw)
  return trace
}

/** The fingerprint binds a template to its geometric layout and feature relations, independent of cosmetic glyph substitutions. */
function familyFingerprint(trace: GeneratorTrace): string {
  const dimensions = [new Map<unknown, number>(), new Map<unknown, number>(), new Map<unknown, number>(), new Map<unknown, number>()]
  const featureOrdinal = (dimension: number, value: unknown) => {
    const vocabulary = dimensions[dimension]
    if (!vocabulary.has(value)) vocabulary.set(value, vocabulary.size)
    return vocabulary.get(value)
  }
  return canonicalHash({
    gridSize: trace.gridSize,
    blankIndex: trace.blankIndex,
    cells: trace.cells.map(cell => cell.map(component => [
      component.position, featureOrdinal(0, component.shapeId), featureOrdinal(1, component.orientation),
      featureOrdinal(2, component.size), featureOrdinal(3, component.texture),
    ])),
  })
}

function candidateOptions(target: MatrixCell, alternatives: readonly MatrixCell[], draw: Draw): MatrixCell[] {
  const correct = canonicalCellKey(target)
  const guesses = new Map<string, MatrixCell>()
  const add = (value: MatrixCell) => {
    const cell = normalizeMatrixCell(value)
    const key = canonicalCellKey(cell)
    if (key !== correct) guesses.set(key, cell)
  }
  alternatives.forEach(add)
  const shuffled = shuffleInPlace([...target], draw)
  for (const component of shuffled) {
    const others = target.filter(candidate => candidate !== component)
    const neighbor = matrixPositions.find(position => Math.abs(position - component.position) === 1 && !target.some(candidate => candidate.position === position))
    if (neighbor !== undefined) add([...others, { ...component, position: neighbor }])
    add([...others])
    add([...others, { ...component, orientation: matrixAngles[(component.orientation / 90 + 3) % 4] }])
    add([...others, { ...component, size: matrixSizes[component.size % 3] }])
    add([...others, { ...component, texture: matrixTextures[(matrixTextures.indexOf(component.texture) + 3) % 4] }])
    for (const shapeId of matrixShapes) add([...others, { ...component, shapeId }])
  }
  if (guesses.size < 5) throw new MatrixMaterialError('INVALID_MATERIAL')
  return shuffleInPlace([target, ...[...guesses.values()].slice(0, 5)], draw)
}

function tryCandidate(
  input: { targetIndex: number; family: MatrixRuleFamily; designLevel: MatrixDesignLevel; stage: MatrixStage; mode: MatrixMode;
    bankVersion: string; seed: string },
  existingFamilies: ReadonlySet<string>,
  attempt: number,
): MatrixCandidate | null {
  const { seed, targetIndex, family, designLevel, stage, mode, bankVersion } = input
  const draw = seededRandom(seed, [matrixGeneratorVersion, mode, stage, designLevel, targetIndex, family, attempt].join('/'))
  const gridSize = designLevel === 1 && draw() < 0.45 ? 2 : 3
  const trace = family === 'F06' || (family === 'F08' && designLevel === 5)
    ? setTrace(designLevel, draw)
    : family === 'F07' ? latinTrace(designLevel, draw) : featureTrace(family, designLevel, gridSize, draw)
  if (!trace) return null
  trace.cells = trace.cells.map(normalizeMatrixCell)
  const target = trace.cells[trace.blankIndex]
  if (!target.length) return null
  const grid = trace.cells.map((cell, index) => index === trace.blankIndex ? null : cell)
  const shown = grid.flatMap(cell => cell ?? [])
  if (target.some(component => !shown.some(known => known.shapeId === component.shapeId)
    || !shown.some(known => known.texture === component.texture))) return null
  const solutions = solveMatrixGrid(grid, trace.gridSize)
  if (solutions.length !== 1 || canonicalCellKey(solutions[0]) !== canonicalCellKey(target)) return null
  const familyId = 'ENMR-FAMILY-' + familyFingerprint(trace)
  if (existingFamilies.has(familyId)) return null

  const base = {
    itemId: ['ENMR', mode === 'choice' ? 'SEL' : 'CON', stage, family, 'L' + designLevel,
      String(targetIndex + 1).padStart(3, '0')].join('-'),
    familyId,
    bankVersion,
    gridSize: trace.gridSize,
    ruleFamily: family,
    designLevel,
    stage,
    stimulusHash: matrixGridHash(grid),
    grid,
    reviewStatus: 'DRAFT' as const,
    rightsStatus: 'INTERNAL_PENDING' as const,
    calibrationId: null,
    sourceRule: trace.sourceRule,
    validationTrace: {
      solverVersion: matrixSolverVersion as typeof matrixSolverVersion,
      solutionCount: 1 as const,
      completionHash: matrixCellHash(solutions[0]),
    },
  }
  if (mode === 'construction') return { ...base, mode, optionIds: [], key: null, target }
  const options = candidateOptions(target, trace.distractors ?? [], draw).map(cell => ({
    optionId: 'O-' + canonicalHash({ itemId: base.itemId, cell }).slice(0, 24),
    cell,
  }))
  const key = options.find(option => canonicalCellKey(option.cell) === canonicalCellKey(target))?.optionId
  if (!key) throw new MatrixMaterialError('INVALID_MATERIAL')
  return { ...base, mode, options, optionIds: options.map(option => option.optionId), key }
}

interface Quota {
  family: MatrixRuleFamily
  level: MatrixDesignLevel
  stage: MatrixStage
}

function quotas(mode: MatrixMode): Quota[] {
  const rows: Quota[] = []
  const add = (stage: MatrixStage, level: MatrixDesignLevel, picks: readonly MatrixRuleFamily[], count: number) => {
    for (let index = 0; index < count; index++) rows.push({ stage, level, family: picks[index % picks.length] })
  }
  // Independent practice templates may vary in format but stay easy enough for orientation.
  add('PRACTICE', 1, availableFamilies[1], 16)
  add('PRACTICE', 2, availableFamilies[2], 16)
  if (mode === 'construction') {
    for (const level of [1, 2, 3, 4] as const) add('FORMAL', level, availableFamilies[level], 36)
  } else {
    for (const level of [1, 2, 3] as const) add('FORMAL', level, matrixRuleFamilies, 96)
    add('FORMAL', 4, availableFamilies[4], 40)
    add('FORMAL', 5, availableFamilies[5], 24)
  }
  return rows
}

export interface MatrixCandidateBank {
  schemaVersion: 1
  bankVersion: string
  generatorVersion: typeof matrixGeneratorVersion
  seed: string
  mode: MatrixMode
  items: readonly MatrixCandidate[]
  substitutions: readonly { stage: MatrixStage; designLevel: MatrixDesignLevel; requested: MatrixRuleFamily; produced: MatrixRuleFamily }[]
  bankHash: string
}

function generate(
  seed: string, mode: MatrixMode, bankVersion: string, usedFamilies: Set<string>,
): MatrixCandidateBank {
  const substitutions: MatrixCandidateBank['substitutions'][number][] = []
  const items = quotas(mode).map(({ family, level, stage }, targetIndex) => {
    const compatible = availableFamilies[level]
    const fallbacks = compatible.filter(other => other !== family)
    const offset = targetIndex % fallbacks.length
    const alternatives = [family, ...fallbacks.slice(offset), ...fallbacks.slice(0, offset)]
    for (const proposed of alternatives) {
      if (!compatible.includes(proposed)) continue
      for (let attempt = 0; attempt < 144; attempt++) {
        const candidate = tryCandidate({
          mode, bankVersion, seed, targetIndex, family: proposed, designLevel: level, stage,
        }, usedFamilies, attempt)
        if (!candidate) continue
        if (proposed !== family) substitutions.push({ designLevel: level, stage, requested: family, produced: proposed })
        usedFamilies.add(candidate.familyId)
        return candidate
      }
    }
    throw new Error('Matrix candidate quota unavailable for ' + [mode, stage, family, level, targetIndex].join('/'))
  })
  const content: Omit<MatrixCandidateBank, "bankHash"> = {
    schemaVersion: 1, bankVersion, mode, generatorVersion: matrixGeneratorVersion, seed, items, substitutions,
  }
  return retainImmutableCanonicalValue({ ...content, bankHash: canonicalHash(content) })
}

/** Offline authoring entry point. Candidate material carries no approval or calibration. */
export function generateMatrixCandidateBanks(seed: string, versions = draftBankVersions) {
  if (!seed.trim() || versions.choice === versions.construction
    || ![versions.choice, versions.construction].every(version => /^[a-zA-Z0-9._-]{1,64}$/.test(version))) {
    throw new MatrixMaterialError('INVALID_MATERIAL')
  }
  const usedFamilies = new Set<string>()
  return Object.freeze({
    choice: generate(seed, 'choice', versions.choice, usedFamilies),
    construction: generate(seed, 'construction', versions.construction, usedFamilies),
  })
}
