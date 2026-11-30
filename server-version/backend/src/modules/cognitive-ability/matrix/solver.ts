import {
  matrixAngles, matrixComponentIdentity, matrixPositions, matrixShapes, matrixSizes, matrixTextures,
  normalizeMatrixCell, type MatrixCell, type MatrixComponent, type MatrixGrid, type MatrixGridSize,
  type MatrixPosition,
} from './geometry'

/** Frozen rule vocabulary shared by the authoring recipes and the independent solver. */
export const packOrders: readonly (readonly MatrixPosition[])[] = [
  [4, 0, 8, 2, 6, 1], [4, 2, 6, 0, 8, 3], [4, 6, 2, 8, 0, 5], [4, 8, 0, 6, 2, 7],
  [0, 1, 2, 3, 4, 5], [2, 5, 8, 1, 4, 7], [8, 7, 6, 5, 4, 3], [6, 3, 0, 7, 4, 1],
]

export const setOperations = ['union', 'intersection', 'xor', 'difference'] as const
export type MatrixSetOperation = typeof setOperations[number]
type Axis = 'row' | 'column'
type Solver = (grid: MatrixGrid, size: MatrixGridSize) => MatrixCell[]

export function matrixSetOperation(left: MatrixCell, right: MatrixCell, operation: MatrixSetOperation): MatrixComponent[] | null {
  const lhs = new Set(left.map(matrixComponentIdentity))
  const rhs = new Set(right.map(matrixComponentIdentity))
  const keptLeft = left.filter(component => {
    const inRight = rhs.has(matrixComponentIdentity(component))
    return operation === 'union' || (operation === 'intersection' ? inRight : !inRight)
  })
  const keptRight = operation === 'union' || operation === 'xor'
    ? right.filter(component => !lhs.has(matrixComponentIdentity(component))) : []
  const combined = [...keptLeft, ...keptRight]
  if (combined.length > 6 || new Set(combined.map(component => component.position)).size !== combined.length) return null
  return combined.sort((a, b) => a.position - b.position)
}

export function canonicalCellKey(cell: MatrixCell): string {
  return cell.map(matrixComponentIdentity).join('|')
}

function rowOrColumn(grid: MatrixGrid, size: MatrixGridSize, axis: Axis): (MatrixCell | null)[][] {
  return Array.from({ length: size }, (_, line) => Array.from({ length: size }, (_, index) =>
    axis === 'row' ? grid[line * size + index] : grid[index * size + line]))
}

function solveRepetition(grid: MatrixGrid, size: MatrixGridSize): MatrixCell[] {
  const solutions: MatrixCell[] = []
  for (const axis of ['row', 'column'] as const) {
    const lines = rowOrColumn(grid, size, axis)
    if (!lines.every(line => new Set(line.filter(cell => cell !== null).map(canonicalCellKey)).size === 1)) continue
    const candidate = lines.find(line => line.includes(null))?.find(cell => cell !== null)
    if (candidate) solutions.push(candidate)
  }
  return solutions
}

function solveLatin(grid: MatrixGrid, size: MatrixGridSize): MatrixCell[] {
  if (size !== 3) return []
  const values = new Map(grid.flatMap(cell => cell === null ? [] : [[canonicalCellKey(cell), cell] as const]))
  if (values.size !== size) return []
  const missing = Array.from(values).filter(([key]) =>
    (['row', 'column'] as const).every(axis => rowOrColumn(grid, size, axis).every(line => {
      const filled = line.map(cell => cell === null ? key : canonicalCellKey(cell))
      return new Set(filled).size === size
    })))
  return missing.map(([, cell]) => cell)
}

function solveSetOperations(grid: MatrixGrid, size: MatrixGridSize): MatrixCell[] {
  if (size !== 3) return []
  const solutions: MatrixCell[] = []
  for (const axis of ['row', 'column'] as const) {
    const lines = rowOrColumn(grid, size, axis)
    const blankLine = lines.findIndex(line => line.includes(null))
    // Set-composition items reserve column or row three for the output.
    if (blankLine < 0 || lines[blankLine][2] !== null) continue
    for (const operation of setOperations) {
      const results = lines.map(([lhs, rhs]) => lhs && rhs ? matrixSetOperation(lhs, rhs, operation) : null)
      if (!results.every((result, index) => result !== null && (index === blankLine
        || canonicalCellKey(result) === canonicalCellKey(lines[index][2]!)))) continue
      solutions.push(results[blankLine]!)
    }
  }
  return solutions
}

/**
 * Enumerate numeric progression surfaces in the fixed feature domain.
 * Index arithmetic expresses linear progressions (without wrapping over the
 * shown cells), cycles, and independent row and column progressions.
 */
function solveField<T>(visible: readonly (T | null)[], domain: readonly T[], size: MatrixGridSize): T[] {
  const blank = visible.indexOf(null)
  const modulus = domain.length
  const ordinals = visible.map(value => value === null ? -1 : domain.indexOf(value))
  const possibilities = new Set<T>()
  for (let intercept = 0; intercept < modulus; intercept++) {
    if (ordinals[0] !== -1 && intercept !== ordinals[0]) continue
    for (let rowStep = 0; rowStep < modulus; rowStep++) {
      for (let columnStep = 0; columnStep < modulus; columnStep++) {
        const predicted = (index: number) => (intercept + Math.floor(index / size) * rowStep + index % size * columnStep) % modulus
        if (ordinals.every((value, index) => value === -1 || predicted(index) === value)) {
          possibilities.add(domain[predicted(blank)])
        }
      }
    }
  }
  return [...possibilities]
}

/**
 * Shapes and textures have no intrinsic numeric ordering. Enumerate cyclic
 * equality patterns with a bijection learned from the visible cells, rather
 * than treating enum order as a relation the participant can observe.
 */
function solveCategoricalField<T extends string>(visible: readonly (T | null)[], domain: readonly T[], size: MatrixGridSize): T[] {
  const blank = visible.indexOf(null)
  const seen = new Set(visible.filter(value => value !== null))
  const unseen = domain.filter(value => !seen.has(value))
  const possibilities = new Set<T>()
  for (let period = seen.size; period <= domain.length; period++) {
    for (let rowStep = 0; rowStep < period; rowStep++) {
      for (let columnStep = 0; columnStep < period; columnStep++) {
        // The intercept can be zero because the inferred category mapping
        // already allows every shift of the underlying cyclic labels.
        const ordinal = (index: number) => (Math.floor(index / size) * rowStep + index % size * columnStep) % period
        const byValue = new Map<T, number>()
        const byOrdinal = new Map<number, T>()
        const fits = visible.every((value, index) => {
          if (value === null) return true
          const label = ordinal(index)
          if ((byValue.has(value) && byValue.get(value) !== label)
            || (byOrdinal.has(label) && byOrdinal.get(label) !== value)) return false
          byValue.set(value, label)
          byOrdinal.set(label, value)
          return true
        })
        if (!fits) continue
        const predicted = ordinal(blank)
        if (byOrdinal.has(predicted)) possibilities.add(byOrdinal.get(predicted)!)
        else unseen.forEach(value => possibilities.add(value))
      }
    }
  }
  return [...possibilities]
}

function homogeneousFeature<T>(grid: MatrixGrid, read: (component: MatrixComponent) => T): (T | null)[] | null {
  const values: (T | null)[] = []
  for (const cell of grid) {
    if (cell === null) {
      values.push(null)
      continue
    }
    if (!cell.length) return null
    const first = read(cell[0])
    if (!cell.every(component => read(component) === first)) return null
    values.push(first)
  }
  return values
}

function solveScalarFeatures(grid: MatrixGrid, size: MatrixGridSize): MatrixCell[] {
  const shapes = homogeneousFeature(grid, component => component.shapeId)
  const angles = homogeneousFeature(grid, component => component.orientation)
  const sizes = homogeneousFeature(grid, component => component.size)
  const textures = homogeneousFeature(grid, component => component.texture)
  if (shapes === null || angles === null || sizes === null || textures === null) return []
  const visible = grid.filter(cell => cell !== null)
  const counts = solveField(grid.map(cell => cell === null ? null : cell.length), [1, 2, 3, 4, 5, 6] as const, size)
  const positionSets: MatrixPosition[][] = []

  if (visible.every(cell => cell.length === 1)) {
    const coordinate = (divisor: number) => solveField(grid.map(cell =>
      cell === null ? null : divisor === 1 ? cell[0].position % 3 : Math.floor(cell[0].position / 3)),
    [0, 1, 2] as const, size)
    for (const x of coordinate(1)) {
      for (const y of coordinate(3)) positionSets.push([matrixPositions[y * 3 + x]])
    }
  } else {
    for (const order of packOrders) {
      if (!visible.every(cell => order.slice(0, cell.length).every(position => cell.some(component => component.position === position)))) continue
      for (const count of counts) positionSets.push(order.slice(0, count))
    }
  }

  const solutions: MatrixCell[] = []
  for (const shapeId of solveCategoricalField(shapes, matrixShapes, size)) {
    for (const orientation of solveField(angles, matrixAngles, size)) {
      for (const scale of solveField(sizes, matrixSizes, size)) {
        for (const texture of solveCategoricalField(textures, matrixTextures, size)) {
          for (const positions of positionSets) {
            solutions.push(normalizeMatrixCell(positions.map(position => ({ shapeId, orientation, size: scale, texture, position }))))
          }
        }
      }
    }
  }
  return solutions
}

function solveIntegrated(grid: MatrixGrid, size: MatrixGridSize): MatrixCell[] {
  if (size !== 3 || grid.some(cell => cell !== null && cell.filter(component => component.position >= 6).length !== 1)) return []
  const base = grid.map(cell => cell === null ? null : cell.filter(component => component.position < 6))
  const marker = grid.map(cell => cell === null ? null : cell.filter(component => component.position >= 6))
  const baseSolutions = [...solveSetOperations(base, size), ...solveLatin(base, size), ...solveRepetition(base, size)]
  return baseSolutions.flatMap(group => solveScalarFeatures(marker, size).flatMap(mark =>
    group.length < 6 && mark.length === 1 && mark[0].position >= 6 ? [[...group, ...mark]] : []))
}

export const matrixSolverVersion = 'enmr-solver-1.1.0'
export const archivedMatrixSolverVersions = ['enmr-solver-1.0.0', matrixSolverVersion] as const

const independentRules: readonly Solver[] = [
  solveRepetition, solveLatin, solveSetOperations, solveScalarFeatures, solveIntegrated,
]

/** Derive missing cells from only the visible grid and the published solver grammar. */
export function solveMatrixGrid(grid: MatrixGrid, size: MatrixGridSize): MatrixCell[] {
  if (grid.length !== size * size || grid.filter(cell => cell === null).length !== 1) return []
  const normalized = grid.map(cell => cell === null ? null : normalizeMatrixCell(cell))
  const solutions = independentRules.flatMap(solve => solve(normalized, size))
  return [...new Map(solutions.map(cell => [canonicalCellKey(cell), cell])).values()]
}
