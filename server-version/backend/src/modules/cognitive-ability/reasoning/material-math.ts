export type GridQuarter = 'N' | 'E' | 'S' | 'W'
export type GridPoint = readonly [number, number] | readonly [number, number, GridQuarter]
const quarters = ['N', 'E', 'S', 'W'] as const
const rotatedQuarter = { N: 'E', E: 'S', S: 'W', W: 'N' } as const
type QuarterCell = readonly [number, number, GridQuarter]

// Quarter-cells retain diagonal edges while permitting exact integer placements.
const expand = (cells: readonly GridPoint[]): QuarterCell[] => cells.flatMap(([x, y, quarter]) =>
  quarter ? [[x, y, quarter] as const] : quarters.map(direction => [x, y, direction] as const),
)
const key = ([x, y, quarter]: QuarterCell) => x + ',' + y + ',' + quarter

function rotations(cells: readonly QuarterCell[]) {
  const seen = new Set<string>()
  const choices: QuarterCell[][] = []
  let rotated = [...cells]
  for (let turn = 0; turn < 4; turn++) {
    const minX = Math.min(...rotated.map(point => point[0]))
    const minY = Math.min(...rotated.map(point => point[1]))
    const normal: QuarterCell[] = rotated.map(([x, y, quarter]) => [x - minX, y - minY, quarter])
    const signature = normal.map(key).sort().join(';')
    if (!seen.has(signature)) choices.push(normal)
    seen.add(signature)
    rotated = rotated.map(([x, y, quarter]) => [-y, x, rotatedQuarter[quarter]])
  }
  return choices
}

export function findVisualAssemblies(
  target: readonly GridPoint[],
  parts: readonly { id: string; cells: readonly GridPoint[] }[],
  count: number,
): string[][] {
  const targetCells = expand(target)
  const targetKeys = new Set(targetCells.map(key))
  const partCells = parts.map(part => expand(part.cells))
  if (targetKeys.size !== targetCells.length || partCells.some(cells => !cells.length
    || new Set(cells.map(key)).size !== cells.length)) return []

  const placements = partCells.map(cells => rotations(cells).flatMap(rotation =>
    targetCells.flatMap(([x, y, quarter]) => {
      const [anchorX, anchorY, anchorQuarter] = rotation[0]
      if (quarter !== anchorQuarter) return []
      const placed = rotation.map(([dx, dy, direction]) => key([x + dx - anchorX, y + dy - anchorY, direction]))
      return placed.every(cell => targetKeys.has(cell)) ? [placed] : []
    }),
  ))
  const solutions = new Map<string, string[]>()
  const covered = new Set<string>()
  const placedParts = new Set<number>()

  function search() {
    if (solutions.size > 1) return
    if (covered.size === targetCells.length) {
      if (placedParts.size === count) {
        const ids = [...placedParts].map(index => parts[index].id).sort()
        solutions.set(JSON.stringify(ids), ids)
      }
      return
    }
    if (placedParts.size === count) return
    const next = [...targetKeys].find(cell => !covered.has(cell))!
    for (const [index, candidates] of placements.entries()) {
      if (placedParts.has(index)) continue
      for (const placement of candidates) {
        if (!placement.includes(next) || placement.some(cell => covered.has(cell))) continue
        placedParts.add(index)
        placement.forEach(cell => covered.add(cell))
        search()
        placement.forEach(cell => covered.delete(cell))
        placedParts.delete(index)
        if (solutions.size > 1) return
      }
    }
  }

  search()
  return [...solutions.values()]
}

export type BalanceExpression = Readonly<Record<string, number>>
export type BalanceRelation = { left: BalanceExpression; right: BalanceExpression }
type Inequality = { coefficients: bigint[]; minimum: bigint }

/** Strict positivity is equivalent to weights >= 1 after scaling a homogeneous system. */
function hasPositiveWeights(equations: readonly bigint[][], variables: number) {
  let inequalities: Inequality[] = equations.flatMap(coefficients => [
    { coefficients, minimum: 0n },
    { coefficients: coefficients.map(value => -value), minimum: 0n },
  ])
  for (let index = 0; index < variables; index++) {
    inequalities.push({
      coefficients: Array.from({ length: variables }, (_, column) => column === index ? 1n : 0n),
      minimum: 1n,
    })
  }
  for (let column = variables - 1; column >= 0; column--) {
    const upper = inequalities.filter(row => row.coefficients[column] < 0n)
    const lower = inequalities.filter(row => row.coefficients[column] > 0n)
    const both = lower.flatMap(low => upper.map(high => {
      const lowScale = -high.coefficients[column]
      const highScale = low.coefficients[column]
      return {
        coefficients: low.coefficients.slice(0, column)
          .map((value, index) => value * lowScale + high.coefficients[index] * highScale),
        minimum: low.minimum * lowScale + high.minimum * highScale,
      }
    }))
    inequalities = [
      ...inequalities.filter(row => row.coefficients[column] === 0n)
        .map(row => ({ ...row, coefficients: row.coefficients.slice(0, column) })),
      ...both,
    ]
    if (inequalities.some(row => row.minimum > 0n && row.coefficients.every(value => value === 0n))) return false
  }
  return true
}

function rank(equations: readonly bigint[][], variables: number) {
  const rows = equations.map(row => [...row])
  let next = 0
  for (let column = 0; column < variables; column++) {
    const pivot = rows.findIndex((row, index) => index >= next && row[column] !== 0n)
    if (pivot === -1) continue
    const pivotRow = rows[pivot]
    rows[pivot] = rows[next]
    rows[next] = pivotRow
    const reference = rows[next]
    for (let index = next + 1; index < rows.length; index++) {
      const coefficient = rows[index][column]
      if (coefficient !== 0n) rows[index] = rows[index].map(
        (value, offset) => value * reference[column] - coefficient * reference[offset],
      )
    }
    next++
  }
  return next
}

export function uniqueBalanceOption(
  relations: readonly BalanceRelation[],
  target: BalanceExpression,
  options: readonly { id: string; expression: BalanceExpression }[],
): string | null {
  const expressions = [...relations.flatMap(({ left, right }) => [left, right]), target, ...options.map(row => row.expression)]
  const variables = [...new Set(expressions.flatMap(expression => Object.keys(expression)))]
  if (variables.length > 3 || !variables.length || relations.length > 3) return null
  const coefficient = (expression: BalanceExpression, variable: string) =>
    Object.prototype.hasOwnProperty.call(expression, variable) ? expression[variable] : 0
  const difference = (left: BalanceExpression, right: BalanceExpression) =>
    variables.map(variable => BigInt(coefficient(left, variable) - coefficient(right, variable)))
  const equations = relations.map(({ left, right }) => difference(left, right))
  if (!hasPositiveWeights(equations, variables.length)) return null

  const dimension = rank(equations, variables.length)
  const answers = options.map(option => {
    const system = [...equations, difference(target, option.expression)]
    return {
      id: option.id,
      always: rank(system, variables.length) === dimension,
      possible: hasPositiveWeights(system, variables.length),
    }
  })
  const possible = answers.filter(option => option.possible)
  return possible.length === 1 && possible[0].always ? possible[0].id : null
}

export type SetRelation = { kind: 'SUBSET' | 'INTERSECTS' | 'DISJOINT' | 'NOT_SUBSET'; left: string; right: string }
const opposite = { SUBSET: 'NOT_SUBSET', NOT_SUBSET: 'SUBSET', INTERSECTS: 'DISJOINT', DISJOINT: 'INTERSECTS' } as const

export function possibleSetPremises(premises: readonly SetRelation[]) {
  const names = [...new Set(premises.flatMap(relation => [relation.left, relation.right]))]
  if (names.length > 8) return false
  const bits = new Map(names.map((name, index) => [name, 1 << index]))
  function witnesses(relation: SetRelation, membership: number) {
    const left = Boolean(membership & bits.get(relation.left)!)
    const right = Boolean(membership & bits.get(relation.right)!)
    return left && (relation.kind === 'SUBSET' || relation.kind === 'NOT_SUBSET' ? !right : right)
  }
  const universal = premises.filter(relation => relation.kind === 'SUBSET' || relation.kind === 'DISJOINT')
  const existential = premises.filter(relation => relation.kind === 'INTERSECTS' || relation.kind === 'NOT_SUBSET')
  const admissible = Array.from({ length: 1 << names.length }, (_, mask) => mask)
    .filter(mask => universal.every(relation => !witnesses(relation, mask)))
  return existential.every(relation => admissible.some(mask => witnesses(relation, mask)))
}

export function classifySetConclusion(
  premises: readonly SetRelation[],
  conclusion: SetRelation,
): 'TRUE' | 'FALSE' | 'UNDETERMINED' | null {
  const truePossible = possibleSetPremises([...premises, conclusion])
  const falsePossible = possibleSetPremises([...premises, { ...conclusion, kind: opposite[conclusion.kind] }])
  if (truePossible && falsePossible) return 'UNDETERMINED'
  if (truePossible) return 'TRUE'
  if (falsePossible) return 'FALSE'
  return null
}
