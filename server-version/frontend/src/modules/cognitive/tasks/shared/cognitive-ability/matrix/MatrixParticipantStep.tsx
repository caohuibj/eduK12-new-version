import { useId, useRef, useState } from 'react'
import type {
  MatrixAngle, MatrixCellArt, MatrixComponent, MatrixConstructionEvent, MatrixConstructionTools,
  MatrixParticipantItem, MatrixPosition, MatrixResponse, MatrixShape, MatrixSize, MatrixTexture,
} from './types'

const positions = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const
const angles = [0, 90, 180, 270] as const
const angleLabels: Record<MatrixAngle, string> = { 0: '原向', 90: '右转', 180: '倒转', 270: '左转' }

export interface MatrixParticipantStepProps {
  item: MatrixParticipantItem
  index: number
  total: number
  disabled?: boolean
  onSubmit: (response: MatrixResponse) => void | Promise<void>
  onSkip: () => void | Promise<void>
  onStop?: () => void | Promise<void>
  onConstructionEvent?: (event: MatrixConstructionEvent) => void
}

function positionLabel(position: number) {
  return '第 ' + (Math.floor(position / 3) + 1) + ' 行第 ' + (position % 3 + 1) + ' 列'
}

function CellArt({ art }: { art: MatrixCellArt }) {
  return <img
    className="block h-full w-full object-contain"
    src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(art.svg)}
    alt={art.label}
    draggable={false}
  />
}

function Grid({ item }: { item: MatrixParticipantItem }) {
  return (
    <div role="group" aria-label={item.gridSize + ' 行 ' + item.gridSize + ' 列矩阵'}
      className={'grid w-full max-w-[21rem] gap-1.5 ' + (item.gridSize === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
      {item.cells.map((cell, index) => {
        const label = '第 ' + (Math.floor(index / item.gridSize) + 1) + ' 行第 ' + (index % item.gridSize + 1) + ' 列'
        return (
          <div key={index} role="group" aria-label={label}
            className="flex aspect-square items-center justify-center rounded border border-slate-500 bg-white p-1">
            {cell ? <CellArt art={cell} /> : <span className="text-2xl font-bold text-slate-900" aria-label="缺失图格">？</span>}
          </div>
        )
      })}
    </div>
  )
}

function Choice({ item, disabled, onSubmit }: {
  item: Extract<MatrixParticipantItem, { mode: 'choice' }>
  disabled?: boolean
  onSubmit: MatrixParticipantStepProps['onSubmit']
}) {
  const group = useId()
  const [selected, setSelected] = useState<string | null>(null)
  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="mb-2 font-medium">选择缺格图形</legend>
      <div className="grid w-full max-w-2xl grid-cols-2 gap-2 sm:grid-cols-3">
        {item.options.map((option, index) => (
          <label key={option.optionId}
            className="flex min-h-12 items-center gap-2 rounded border border-slate-500 bg-white p-2 text-slate-900 has-[:checked]:border-blue-800 has-[:checked]:bg-blue-50 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue-700">
            <input type="radio" name={group} value={option.optionId} checked={selected === option.optionId}
              onChange={() => setSelected(option.optionId)} />
            <span className="font-semibold">{String.fromCharCode(65 + index)}</span>
            <span className="block aspect-square w-full max-w-[4.5rem]"><CellArt art={option} /></span>
          </label>
        ))}
      </div>
      <button type="button" className="btn-primary min-h-11" disabled={disabled || selected === null}
        onClick={() => selected !== null && void onSubmit({ itemId: item.itemId, optionId: selected })}>
        确认选项
      </button>
    </fieldset>
  )
}

function ComponentArt({ component, tools }: { component: MatrixComponent; tools: MatrixConstructionTools }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const template = tools.shapeTemplates.find(shape => shape.shapeId === component.shapeId)
  const scale = tools.sizes.find(size => size.size === component.size)?.scale ?? 1
  const fills: Record<MatrixTexture, string> = {
    outline: '#fff', solid: '#141414', striped: 'url(#stripes-' + id + ')', dotted: 'url(#dots-' + id + ')',
  }
  return (
    <svg className="block h-full w-full" viewBox="-10 -10 20 20" aria-hidden="true">
      <defs>
        <pattern id={'stripes-' + id} width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M 0,0 V 4" stroke="#141414" strokeWidth="2" />
        </pattern>
        <pattern id={'dots-' + id} width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#141414" />
        </pattern>
      </defs>
      <path d={template?.path} transform={'rotate(' + component.orientation + ') scale(' + scale + ')'}
        fill={fills[component.texture]} stroke="#141414" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

function componentLabel(component: MatrixComponent, tools: MatrixConstructionTools) {
  const shape = tools.shapeTemplates.find(entry => entry.shapeId === component.shapeId)
  const size = tools.sizes.find(entry => entry.size === component.size)
  const texture = tools.textures.find(entry => entry.texture === component.texture)
  return [size?.label, texture?.label, shape?.label, shape?.rotatable ? angleLabels[component.orientation] : ''].join('')
}

type Edit =
  | { operation: 'ADD'; component: MatrixComponent }
  | { operation: 'ROTATE' | 'DELETE'; position: MatrixPosition }
  | { operation: 'UNDO' }

function Construction({ item, disabled, onSubmit, onConstructionEvent }: {
  item: Extract<MatrixParticipantItem, { mode: 'construction' }>
  disabled?: boolean
  onSubmit: MatrixParticipantStepProps['onSubmit']
  onConstructionEvent?: MatrixParticipantStepProps['onConstructionEvent']
}) {
  const tools = item.tools
  const [shapeId, setShape] = useState(tools.shapeTemplates[0].shapeId)
  const [size, setSize] = useState(tools.sizes.find(entry => entry.size === 2)?.size ?? tools.sizes[0].size)
  const [texture, setTexture] = useState(tools.textures[0].texture)
  const [position, setPosition] = useState<MatrixPosition>(4)
  const [components, setComponents] = useState<readonly MatrixComponent[]>([])
  const [history, setHistory] = useState<readonly (readonly MatrixComponent[])[]>([])
  const eventSequence = useRef(0)
  const selected = components.find(component => component.position === position)
  const canPlace = !selected && components.length < tools.maxComponents
  const canRotate = Boolean(selected && tools.shapeTemplates.find(shape => shape.shapeId === selected.shapeId)?.rotatable)

  function record(edit: Edit) {
    eventSequence.current += 1
    onConstructionEvent?.({ ...edit, sequence: eventSequence.current, itemId: item.itemId })
  }

  function change(next: readonly MatrixComponent[], edit: Exclude<Edit, { operation: 'UNDO' }>) {
    setHistory([...history, components])
    setComponents(next)
    record(edit)
  }

  function place() {
    if (!canPlace) return
    const component = { shapeId, size, texture, position, orientation: 0 as const }
    change([...components, component], { operation: 'ADD', component })
  }

  function rotate() {
    if (!selected || !canRotate) return
    const orientation = angles[(selected.orientation / 90 + 1) % angles.length]
    change(components.map(component => component.position === position ? { ...component, orientation } : component),
      { operation: 'ROTATE', position })
  }

  function remove() {
    if (!selected) return
    change(components.filter(component => component.position !== position), { operation: 'DELETE', position })
  }

  function undo() {
    if (!history.length) return
    setComponents(history[history.length - 1])
    setHistory(history.slice(0, -1))
    record({ operation: 'UNDO' })
  }

  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="mb-2 font-medium">拼出缺格图形</legend>
      <p>先选组件，再选位置。已放置的组件可以旋转或删除。</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">形状
          <select className="min-h-11 rounded border border-slate-500 bg-white px-2 text-slate-900"
            value={shapeId} onChange={event => setShape(event.currentTarget.value as MatrixShape)}>
            {tools.shapeTemplates.map(shape => <option key={shape.shapeId} value={shape.shapeId}>{shape.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">大小
          <select className="min-h-11 rounded border border-slate-500 bg-white px-2 text-slate-900"
            value={size} onChange={event => setSize(Number(event.currentTarget.value) as MatrixSize)}>
            {tools.sizes.map(entry => <option key={entry.size} value={entry.size}>{entry.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">纹理
          <select className="min-h-11 rounded border border-slate-500 bg-white px-2 text-slate-900"
            value={texture} onChange={event => setTexture(event.currentTarget.value as MatrixTexture)}>
            {tools.textures.map(entry => <option key={entry.texture} value={entry.texture}>{entry.label}</option>)}
          </select>
        </label>
      </div>
      <div className="grid w-full max-w-[15rem] grid-cols-3 gap-1.5" role="group" aria-label="构造图格">
        {positions.map(slot => {
          const component = components.find(entry => entry.position === slot)
          return (
            <button key={slot} type="button" aria-pressed={position === slot}
              aria-label={positionLabel(slot) + '，' + (component ? componentLabel(component, tools) : '空白')}
              className="flex aspect-square min-h-11 items-center justify-center rounded border border-slate-500 bg-white p-1 text-slate-900 aria-pressed:border-blue-800 aria-pressed:ring-2 aria-pressed:ring-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-800"
              onClick={() => setPosition(slot)}>
              {component && <ComponentArt component={component} tools={tools} />}
            </button>
          )
        })}
      </div>
      <p role="status" className="text-sm">{positionLabel(position)} · 已放置 {components.length}/{tools.maxComponents} 个组件</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary min-h-11" disabled={!canPlace} onClick={place}>放置组件</button>
        <button type="button" className="btn-secondary min-h-11" disabled={!canRotate} onClick={rotate}>旋转 90°</button>
        <button type="button" className="btn-secondary min-h-11" disabled={!selected} onClick={remove}>删除组件</button>
        <button type="button" className="btn-secondary min-h-11" disabled={!history.length} onClick={undo}>撤销</button>
      </div>
      <button type="button" className="btn-primary min-h-11" disabled={!components.length}
        onClick={() => void onSubmit({ itemId: item.itemId, finalComponents: [...components].sort((a, b) => a.position - b.position) })}>
        确认图形
      </button>
    </fieldset>
  )
}

export function MatrixParticipantStep({ item, index, total, disabled, onSubmit, onSkip, onStop, onConstructionEvent }: MatrixParticipantStepProps) {
  const title = useId()
  return (
    <section aria-labelledby={title} className="space-y-4">
      <div className="flex flex-wrap justify-between gap-2">
        <h3 id={title} className="text-lg font-semibold">补全图形矩阵</h3>
        <p className="text-sm">{item.stage === 'PRACTICE' ? '练习' : '正式'} {index} / {total}</p>
      </div>
      <Grid item={item} />
      {item.mode === 'choice'
        ? <Choice key={item.itemId} item={item} disabled={disabled} onSubmit={onSubmit} />
        : <Construction key={item.itemId} item={item} disabled={disabled} onSubmit={onSubmit} onConstructionEvent={onConstructionEvent} />}
      <div className="flex flex-wrap gap-2">
        {item.stage === 'FORMAL' && <button type="button" className="btn-secondary min-h-11" disabled={disabled}
          onClick={() => void onSkip()}>跳过本题</button>}
        {onStop && <button type="button" className="btn-secondary min-h-11" disabled={disabled} onClick={() => void onStop()}>结束作答</button>}
      </div>
    </section>
  )
}
