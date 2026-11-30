export type MatrixShape = 'circle' | 'square' | 'triangle' | 'arrow' | 'diamond' | 'cross' | 'chevron' | 'flag'
export type MatrixTexture = 'outline' | 'solid' | 'striped' | 'dotted'
export type MatrixSize = 1 | 2 | 3
export type MatrixAngle = 0 | 90 | 180 | 270
export type MatrixPosition = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

export interface MatrixComponent {
  shapeId: MatrixShape
  orientation: MatrixAngle
  position: MatrixPosition
  size: MatrixSize
  texture: MatrixTexture
}

export interface MatrixCellArt {
  svg: string
  label: string
}

export interface MatrixConstructionTools {
  shapeTemplates: readonly { shapeId: MatrixShape; label: string; path: string; rotatable: boolean }[]
  sizes: readonly { size: MatrixSize; label: string; scale: number }[]
  textures: readonly { texture: MatrixTexture; label: string }[]
  maxComponents: number
}

interface MatrixParticipantItemBase {
  itemId: string
  stage: 'FORMAL' | 'PRACTICE'
  gridSize: 2 | 3
  cells: readonly (MatrixCellArt | null)[]
}

export type MatrixParticipantItem = MatrixParticipantItemBase & (
  | { mode: 'choice'; options: readonly (MatrixCellArt & { optionId: string })[] }
  | { mode: 'construction'; tools: MatrixConstructionTools }
)

export type MatrixResponse =
  | { itemId: string; optionId: string }
  | { itemId: string; finalComponents: readonly MatrixComponent[] }

export type MatrixConstructionEvent = {
  itemId: string
  sequence: number
} & (
  | { operation: 'ADD'; component: MatrixComponent }
  | { operation: 'ROTATE' | 'DELETE'; position: MatrixPosition }
  | { operation: 'UNDO' }
)
