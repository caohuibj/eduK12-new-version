type Item = { itemId: string }
type Prompt = Item & { prompt: string }
export type ImageOption = { id: string; assetId: string }
export type GridPoint = readonly [number, number] | readonly [number, number, 'N' | 'E' | 'S' | 'W']
export type BalanceExpression = Readonly<Record<string, number>>
export type SetProposition = { kind: 'SUBSET' | 'NOT_SUBSET' | 'DISJOINT' | 'INTERSECTS'; left: string; right: string }
export type AppliedTile = { tileId: string; turns: number }

export type ReasoningItemView =
  | (Prompt & { taskId: 'T01' | 'T03' })
  | (Prompt & { taskId: 'T02' | 'T04'; imageAssetId?: string })
  | (Prompt & { taskId: 'T05'; size: 2 | 3; targetAssetId: string; tiles: readonly ImageOption[] })
  | (Prompt & { taskId: 'T06'; target: readonly GridPoint[]; parts: readonly { id: string; cells: readonly GridPoint[] }[]; selectCount: number })
  | (Prompt & { taskId: 'T07'; matrixAssetId: string; options: readonly ImageOption[] })
  | (Prompt & { taskId: 'T08'; relations: readonly { left: BalanceExpression; right: BalanceExpression }[];
      target: BalanceExpression; options: readonly { id: string; expression: BalanceExpression }[] })
  | (Prompt & { taskId: 'T09'; rows: readonly (readonly ImageOption[])[] })
  | (Item & { taskId: 'T10'; audioAssetId: string; softTimeSeconds: number })
  | (Prompt & { taskId: 'T11'; premises: readonly SetProposition[]; question:
      { kind: 'CLASSIFY'; proposition: SetProposition } |
      { kind: 'SELECT_TRUE'; options: readonly { id: string; proposition: SetProposition }[] } })

type Observation = { itemId: string; durationMs: number; repeated: boolean; construction?: { moves: number; undos: number } }
export type ReasoningObservation =
  | (Observation & { status: 'ANSWER'; answer: string | string[] | (AppliedTile | null)[] })
  | (Observation & { status: 'UNKNOWN' })
  | (Observation & { status: 'MISSING'; reason: 'TECHNICAL_INTERRUPTION' | 'REFUSED' | 'DID_NOT_HEAR' })

export type ReasoningAssetResolver = (assetId: string) => { src: string; alt?: string } | undefined
