import { canonicalHash } from '../../assessment-runtime/canonical'
import { StudentDevelopmentProtocolError } from '../private-bank'
import type { ReasoningMaterial } from './materials'

const reject = (): never => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }
type Coordinate = [number, number, number]

function matchOptions(item: ReasoningMaterial, result: unknown, normalize: (value: unknown) => unknown = value => value) {
  const expected = canonicalHash(normalize(result))
  const matching = item.options.filter(option => canonicalHash(normalize(option.value)) === expected)
  if (matching.length !== 1 || matching[0].id !== item.key) reject()
}

function modulo(value: number) {
  return (value % 3 + 3) % 3
}

function validateMatrix(item: Extract<ReasoningMaterial, { task: 'G01' }>) {
  const cells = item.stimulus.cells
  const first = cells[0][0]
  const down = cells[1][0]
  const across = cells[0][1]
  const middle = cells[1][1]
  if (!first || !down || !across || !middle || cells[2][2] !== null) return reject()
  const result = first.map((base, feature) => {
    const r = modulo(down[feature] - base)
    const c = modulo(across[feature] - base)
    const k = modulo(middle[feature] - base - r - c)
    const calculate = (u: number, v: number) => modulo(base + r * u + c * v + k * u * v)
    for (let u = 0; u < 3; u++) for (let v = 0; v < 3; v++) {
      if (u === 2 && v === 2) continue
      if (cells[u][v]?.[feature] !== calculate(u, v)) reject()
    }
    return calculate(2, 2)
  })
  matchOptions(item, result)
}

function permutations<T>(values: readonly T[]): T[][] {
  if (values.length < 2) return [[...values]]
  return values.flatMap((value, i) => permutations(values.filter((_, j) => i !== j)).map(tail => [value, ...tail]))
}

function validateLogic(item: Extract<ReasoningMaterial, { task: 'G02' }>) {
  const { actors, constraints } = item.stimulus
  const distinct = new Set(actors)
  if (distinct.size !== actors.length || constraints.some(rule => rule.x === rule.y || !distinct.has(rule.x) || !distinct.has(rule.y)))
    return reject()
  for (const option of item.options) {
    if (option.value.length !== distinct.size || new Set(option.value).size !== distinct.size
      || option.value.some(actor => !distinct.has(actor))) return reject()
  }
  const solutions = permutations(actors).filter(order => {
    const position = new Map(order.map((actor, i) => [actor, i]))
    return constraints.every(rule => {
      const gap = position.get(rule.y)! - position.get(rule.x)!
      switch (rule.type) {
        case 'before': return gap > 0
        case 'immediateBefore': return gap === 1
        case 'adjacent': return Math.abs(gap) === 1
        case 'notAdjacent': return Math.abs(gap) !== 1
      }
    })
  })
  if (solutions.length !== 1) return reject()
  matchOptions(item, solutions[0])
}

export function normalizeVoxels(coords: readonly Coordinate[]): Coordinate[] {
  const min = [0, 1, 2].map(axis => Math.min(...coords.map(voxel => voxel[axis])))
  return coords.map(([x, y, z]): Coordinate => [x - min[0], y - min[1], z - min[2]])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
}

export function rotatedVoxels(coords: readonly Coordinate[], axis: 'X' | 'Y' | 'Z', turns: 1 | 3): Coordinate[] {
  const sign = turns === 1 ? 1 : -1
  return normalizeVoxels(coords.map(([x, y, z]): Coordinate => {
    if (axis === 'X') return [x, -sign * z, sign * y]
    if (axis === 'Y') return [sign * z, y, -sign * x]
    return [-sign * y, sign * x, z]
  }))
}

function connectedVoxels(coords: readonly Coordinate[]): boolean {
  const unseen = new Map(coords.map(voxel => [voxel.join(','), voxel]))
  if (unseen.size !== coords.length) return false
  const reachable = [coords[0]]
  unseen.delete(coords[0].join(','))
  for (let i = 0; i < reachable.length; i++) {
    const from = reachable[i]
    for (const [key, to] of unseen) {
      if (to.reduce((distance, axis, j) => distance + Math.abs(axis - from[j]), 0) !== 1) continue
      reachable.push(to)
      unseen.delete(key)
    }
  }
  return unseen.size === 0
}

function validateRotation(item: Extract<ReasoningMaterial, { task: 'G03' }>) {
  const { voxels, axis, quarterTurnsCCWRightHand } = item.stimulus
  if (!connectedVoxels(voxels) || item.options.some(option => !connectedVoxels(option.value))) return reject()
  matchOptions(item, rotatedVoxels(voxels, axis, quarterTurnsCCWRightHand), value => normalizeVoxels(value as Coordinate[]))
}

export function auditReasoningMaterial(item: ReasoningMaterial) {
  if (new Set(item.options.map(option => option.id)).size !== 4
    || new Set(item.options.map(option => canonicalHash(option.value))).size !== 4) return reject()
  if (item.task === 'G01') validateMatrix(item)
  else if (item.task === 'G02') validateLogic(item)
  else validateRotation(item)
}
