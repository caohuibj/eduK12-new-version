import { useState } from 'react'
import type { AppliedTile, BalanceExpression, GridPoint, ReasoningAssetResolver, ReasoningItemView, SetProposition } from './types'

type AssetProps = { resolveAsset: ReasoningAssetResolver; onUnavailable: () => void }

export function ReasoningImage({ resolveAsset, onUnavailable, assetId, label, turns = 0, className }: AssetProps & {
  assetId: string; label: string; turns?: number; className?: string
}) {
  const asset = resolveAsset(assetId)
  if (!asset) return <span role="alert">刺激材料不可用</span>
  return <img src={asset.src} alt={asset.alt ?? label} className={className} onError={onUnavailable}
    style={turns ? { transform: 'rotate(' + turns * 90 + 'deg)' } : undefined} />
}

const quarterEdges = { N: [0, 0, 1, 0], E: [1, 0, 1, 1], S: [1, 1, 0, 1], W: [0, 1, 0, 0] } as const

export function GridShape({ cells, label }: { cells: readonly GridPoint[]; label: string }) {
  const minimumX = Math.min(...cells.map(([x]) => x))
  const minimumY = Math.min(...cells.map(([, y]) => y))
  const width = Math.max(...cells.map(([x]) => x)) - minimumX + 1
  const height = Math.max(...cells.map(([, y]) => y)) - minimumY + 1
  return <svg role="img" aria-label={label} viewBox={'0 0 ' + width + ' ' + height} className="h-16 w-16 text-slate-800">
    {cells.map(([x, y, quarter]) => {
      const left = x - minimumX
      const top = y - minimumY
      if (!quarter) return <rect key={x + ',' + y} x={left} y={top} width={1} height={1} fill="currentColor" />
      const [x1, y1, x2, y2] = quarterEdges[quarter]
      const points = [left + x1 + ',' + (top + y1), left + x2 + ',' + (top + y2), left + 0.5 + ',' + (top + 0.5)]
      return <polygon key={x + ',' + y + ',' + quarter} points={points.join(' ')} fill="currentColor" />
    })}
  </svg>
}

export function ConstructionEditor({ item, value, onChange, ...assets }: AssetProps & {
  item: Extract<ReasoningItemView, { taskId: 'T05' }>
  value: (AppliedTile | null)[]
  onChange: (value: (AppliedTile | null)[], action: 'MOVE' | 'UNDO' | 'EDIT') => void
}) {
  const [selected, select] = useState(0)
  const [moveFrom, setMoveFrom] = useState<number | null>(null)
  const [history, setHistory] = useState<(AppliedTile | null)[][]>([])
  function revise(next: (AppliedTile | null)[], action: 'MOVE' | 'EDIT') {
    setHistory(prior => [...prior.slice(-63), value])
    onChange(next, action)
  }
  function replace(tile: AppliedTile | null, action: 'MOVE' | 'EDIT' = 'EDIT') {
    revise(value.map((cell, index) => index === selected ? tile : cell), action)
  }
  function selectCell(index: number) {
    if (moveFrom !== null) {
      if (moveFrom !== index) {
        revise(value.map((cell, position) => position === index ? value[moveFrom] : position === moveFrom ? value[index] : cell), 'MOVE')
      }
      setMoveFrom(null)
    }
    select(index)
  }
  return <div className="space-y-4">
    <ReasoningImage {...assets} assetId={item.targetAssetId} label="目标图案" className="mx-auto max-h-48 w-auto" />
    <div className="mx-auto grid w-full max-w-64 gap-1" style={{ gridTemplateColumns: 'repeat(' + item.size + ', minmax(0, 1fr))' }}
      role="group" aria-label="构造网格">
      {value.map((tile, index) => <button key={index} type="button" className="btn-secondary aspect-square min-h-11 min-w-11 p-1"
        aria-pressed={index === selected} aria-label={'第 ' + (index + 1) + ' 格' + (tile ? '，图块 ' + (item.tiles.findIndex(candidate => candidate.id === tile.tileId) + 1) + '，旋转 ' + 90 * tile.turns + ' 度' : '，空白')}
        onClick={() => selectCell(index)}>
        {tile && <ReasoningImage {...assets} assetId={item.tiles.find(candidate => candidate.id === tile.tileId)!.assetId}
          label="" turns={tile.turns} className="mx-auto max-h-full max-w-full" />}
      </button>)}
    </div>
    <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="图块">
      {item.tiles.map((tile, index) => <button key={tile.id} type="button" className="btn-secondary min-h-11 min-w-11 p-1"
        aria-label={'将图块 ' + (index + 1) + ' 放入当前格'} onClick={() => { setMoveFrom(null); replace({ tileId: tile.id, turns: 0 }, 'MOVE') }}>
        <ReasoningImage {...assets} assetId={tile.assetId} label="" className="h-10 w-10 object-contain" />
      </button>)}
    </div>
    <div className="flex flex-wrap justify-center gap-2">
      <button type="button" className="btn-secondary min-h-11" disabled={!value[selected]} onClick={() => {
        const tile = value[selected]
        if (tile) replace({ ...tile, turns: (tile.turns + 1) % 4 })
      }}>旋转 90 度</button>
      <button type="button" className="btn-secondary min-h-11" disabled={!value[selected] && moveFrom === null}
        aria-pressed={moveFrom !== null} onClick={() => setMoveFrom(moveFrom === null ? selected : null)}>
        {moveFrom === null ? '移动图块' : '取消移动'}
      </button>
      <button type="button" className="btn-secondary min-h-11" disabled={!value[selected]} onClick={() => replace(null)}>清空当前格</button>
      <button type="button" className="btn-secondary min-h-11" disabled={!history.length} onClick={() => {
        onChange(history[history.length - 1], 'UNDO')
        setHistory(history.slice(0, -1))
        setMoveFrom(null)
      }}>撤销</button>
    </div>
    {moveFrom !== null && <p role="status">请选择图块的目标格。</p>}
  </div>
}

const symbolLabels = ['圆形', '方形', '三角形'] as const

export function BalanceSide({ value, symbols }: { value: BalanceExpression; symbols: readonly string[] }) {
  return <span className="inline-flex flex-wrap items-center justify-center gap-1"
    role="img" aria-label={Object.entries(value).map(([id, count]) => count + ' 个' + symbolLabels[symbols.indexOf(id)]).join('、')}>
    {Object.entries(value).flatMap(([id, count]) => Array.from({ length: count }, (_, occurrence) =>
      <svg key={id + '-' + occurrence} viewBox="0 0 24 24" className="h-5 w-5 text-slate-900" aria-hidden="true">
        {symbols.indexOf(id) === 0 && <circle cx="12" cy="12" r="8" fill="currentColor" />}
        {symbols.indexOf(id) === 1 && <rect x="4" y="4" width="16" height="16" fill="currentColor" />}
        {symbols.indexOf(id) === 2 && <polygon points="12,3 21,20 3,20" fill="currentColor" />}
      </svg>,
    ))}
  </span>
}

export function propositionLabel({ kind, left, right }: SetProposition) {
  switch (kind) {
    case 'SUBSET': return left + ' 中的每个图形都属于 ' + right
    case 'NOT_SUBSET': return left + ' 中至少有一个图形不属于 ' + right
    case 'INTERSECTS': return left + ' 和 ' + right + ' 至少有一个共同图形'
    case 'DISJOINT': return left + ' 和 ' + right + ' 没有共同图形'
  }
}
