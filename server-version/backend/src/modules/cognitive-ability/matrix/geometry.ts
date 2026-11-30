import { z } from 'zod'
import { canonicalHash } from '../../assessment-runtime/canonical'

export const matrixShapes = ['circle', 'square', 'triangle', 'arrow', 'diamond', 'cross', 'chevron', 'flag'] as const
export const matrixAngles = [0, 90, 180, 270] as const
export const matrixTextures = ['outline', 'solid', 'striped', 'dotted'] as const
export const matrixSizes = [1, 2, 3] as const
export const matrixPositions = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const
export const maxMatrixComponents = 6

export type MatrixShape = typeof matrixShapes[number]
export type MatrixAngle = typeof matrixAngles[number]
export type MatrixTexture = typeof matrixTextures[number]
export type MatrixSize = typeof matrixSizes[number]
export type MatrixPosition = typeof matrixPositions[number]
export type MatrixGridSize = 2 | 3

export interface MatrixComponent {
  shapeId: MatrixShape
  orientation: MatrixAngle
  position: MatrixPosition
  size: MatrixSize
  texture: MatrixTexture
}

export type MatrixCell = readonly MatrixComponent[]
export type MatrixGrid = readonly (MatrixCell | null)[]

const rotationallySymmetric = new Set<MatrixShape>(['circle', 'square', 'diamond', 'cross'])
const componentSchema = z.object({
  shapeId: z.enum(matrixShapes),
  orientation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  position: z.number().int().min(0).max(8),
  size: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  texture: z.enum(matrixTextures),
}).strict()
const cellSchema = z.array(componentSchema).max(maxMatrixComponents)

export class MatrixMaterialError extends Error {
  constructor(public readonly code: 'INVALID_COMPONENTS' | 'INVALID_MATERIAL' | 'INVALID_RESPONSE') {
    super(code)
    this.name = 'MatrixMaterialError'
  }
}

export function matrixComponentIdentity(component: MatrixComponent): string {
  return [component.position, component.shapeId, component.orientation, component.size, component.texture].join(':')
}

/** Convert order and symmetric rotations to the same geometry. A slot can hold one component. */
export function normalizeMatrixCell(value: unknown): MatrixComponent[] {
  const parsed = cellSchema.safeParse(value)
  if (!parsed.success) throw new MatrixMaterialError('INVALID_COMPONENTS')
  const positions = new Map<number, MatrixComponent>()
  for (const raw of parsed.data) {
    const component: MatrixComponent = {
      ...raw,
      position: raw.position as MatrixPosition,
      orientation: rotationallySymmetric.has(raw.shapeId) ? 0 : raw.orientation,
    }
    const existing = positions.get(component.position)
    if (existing && matrixComponentIdentity(existing) !== matrixComponentIdentity(component)) {
      throw new MatrixMaterialError('INVALID_COMPONENTS')
    }
    positions.set(component.position, component)
  }
  return [...positions.values()].sort((left, right) => left.position - right.position)
}

export function matrixCellIdentity(cell: MatrixCell): string {
  return normalizeMatrixCell(cell).map(matrixComponentIdentity).join('|')
}

export function matrixCellHash(cell: MatrixCell): string {
  return canonicalHash(normalizeMatrixCell(cell))
}

export function matrixGridHash(grid: MatrixGrid): string {
  return canonicalHash(grid.map(cell => cell === null ? null : normalizeMatrixCell(cell)))
}

const shapePaths: Record<MatrixShape, string> = {
  circle: 'M -7,0 A 7,7 0 1,0 7,0 A 7,7 0 1,0 -7,0 Z',
  square: 'M -6,-6 H 6 V 6 H -6 Z',
  triangle: 'M 0,-7 L 7,6 H -7 Z',
  arrow: 'M 0,-8 L 7,-1 H 3 V 7 H -3 V -1 H -7 Z',
  diamond: 'M 0,-8 L 8,0 L 0,8 L -8,0 Z',
  cross: 'M -2,-7 H 2 V -2 H 7 V 2 H 2 V 7 H -2 V 2 H -7 V -2 H -2 Z',
  chevron: 'M -7,4 L 0,-5 L 7,4 L 3,5 L 0,1 L -3,5 Z',
  flag: 'M -6,-7 H 7 L 3,-2 L 7,2 H -3 V 7 H -6 Z',
}

const shapeLabels: Record<MatrixShape, string> = {
  circle: '圆形', square: '正方形', triangle: '三角形', arrow: '箭头',
  diamond: '菱形', cross: '十字形', chevron: '折角形', flag: '旗形',
}
const textureLabels: Record<MatrixTexture, string> = { outline: '空心', solid: '实心', striped: '条纹', dotted: '点纹' }
const sizeLabels: Record<MatrixSize, string> = { 1: '小', 2: '中', 3: '大' }
const orientationLabels: Record<MatrixAngle, string> = { 0: '原向', 90: '右转', 180: '倒转', 270: '左转' }
const texturePatterns = '<defs><pattern id="stripes" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M 0,0 V 4" stroke="#141414" stroke-width="2"/></pattern><pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#141414"/></pattern></defs>'
const textureFill: Record<MatrixTexture, string> = { outline: '#fff', solid: '#141414', striped: 'url(#stripes)', dotted: 'url(#dots)' }

export const matrixConstructionTools = Object.freeze({
  shapeTemplates: Object.freeze(matrixShapes.map(shapeId => Object.freeze({
    shapeId, label: shapeLabels[shapeId], path: shapePaths[shapeId], rotatable: !rotationallySymmetric.has(shapeId),
  }))),
  sizes: Object.freeze(matrixSizes.map(size => Object.freeze({ size, label: sizeLabels[size], scale: [0.65, 0.82, 1][size - 1] }))),
  textures: Object.freeze(matrixTextures.map(texture => Object.freeze({ texture, label: textureLabels[texture] }))),
  maxComponents: maxMatrixComponents,
})


/** SVG is generated from fixed local paths and normalized primitive geometry. */
export function renderMatrixCell(cell: MatrixCell): { svg: string; label: string } {
  const components = normalizeMatrixCell(cell)
  const glyphs = components.map(({ shapeId, orientation, position, size, texture }) => {
    const x = position % 3 * 20 + 10
    const y = Math.floor(position / 3) * 20 + 10
    const { scale } = matrixConstructionTools.sizes[size - 1]
    return '<path d="' + shapePaths[shapeId] + '" transform="translate(' + x + ' ' + y + ') rotate('
      + orientation + ') scale(' + scale + ')" fill="' + textureFill[texture]
      + '" stroke="#141414" stroke-width="1.6" stroke-linejoin="round"/>'
  })
  const label = components.map(({ shapeId, orientation, position, size, texture }) =>
    '第' + (Math.floor(position / 3) + 1) + '行第' + (position % 3 + 1) + '列，' + sizeLabels[size]
    + textureLabels[texture] + shapeLabels[shapeId] + (rotationallySymmetric.has(shapeId) ? '' : '，' + orientationLabels[orientation]))
    .join('。')
  return {
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60">' + texturePatterns + glyphs.join('') + '</svg>',
    label: label || '空白图格',
  }
}

export function scoreMatrixConstruction(target: MatrixCell, submission: unknown) {
  const expected = new Set(normalizeMatrixCell(target).map(matrixComponentIdentity))
  if (expected.size === 0) throw new MatrixMaterialError('INVALID_MATERIAL')
  const finalComponents = normalizeMatrixCell(submission)
  const truePositive = finalComponents.filter(component => expected.has(matrixComponentIdentity(component))).length
  const falsePositive = finalComponents.length - truePositive
  const falseNegative = expected.size - truePositive
  const correct: 0 | 1 = falsePositive === 0 && falseNegative === 0 ? 1 : 0
  return {
    finalComponents,
    correct,
    truePositive,
    falsePositive,
    falseNegative,
    jaccard: truePositive / (truePositive + falsePositive + falseNegative),
  }
}
