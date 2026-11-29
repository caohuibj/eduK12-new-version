import React, { useEffect, useRef, useState } from 'react'
import { BlockTask } from '../shared/BlockTask'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { activity, material } from './protocol'
import './pair.css'
const assetUrl = (asset: string) => new URL(`./portraits/${asset}.webp`, import.meta.url).href
function FacePair({ id }: { id: string }) {
  return (
    <div className="face-identity-pair">
      {id.split('/').map((asset, i) => (
        <img
          key={i}
          src={assetUrl(asset)}
          alt={i === 0 ? '左侧面孔' : '右侧面孔'}
          width={200}
          height={228}
          draggable={false}
        />
      ))}
    </div>
  )
}
export function Task(p: CognitiveTaskProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading'),
    [retry, setRetry] = useState(0)
  const cached = useRef<HTMLImageElement[]>([])
  const { randomSeed, config } = p.taskContext,
    total = Number(config.totalTrials)
  const valid =
    p.taskContext.testType === 'faceidentity' &&
    p.taskContext.engineVersion === '1.0.0' &&
    p.taskContext.scoringVersion === '1.0.0' &&
    config.stimulusSetVersion === material &&
    !!randomSeed &&
    [1, 2, 3].includes(total)
  useEffect(() => {
    if (!valid) return
    let active = true
    setStatus('loading')
    const ids = new Set<string>()
    for (let i = -1; i < total; i++) {
      const task = activity(randomSeed, Math.max(i, 0), i < 0)
      let step = task.next()
      while (!step.done) {
        step.value.picture!.split('/').forEach((id) => ids.add(id))
        step = task.next('same')
      }
    }
    const images = [...ids].map((id) => {
      const image = new Image()
      image.src = assetUrl(id)
      return image
    })
    Promise.all(images.map((image) => image.decode())).then(
      () => {
        if (active) {
          cached.current = images
          setStatus('ready')
        }
      },
      () => {
        if (active) setStatus('error')
      },
    )
    return () => {
      active = false
      cached.current = []
    }
  }, [randomSeed, total, valid, retry])
  if (!valid) return <p role="alert">面孔材料和冻结配置不符。</p>
  if (status === 'error')
    return (
      <div role="alert">
        面孔图片未能完整加载。
        <button type="button" className="btn-secondary" onClick={() => setRetry((n) => n + 1)}>
          重试加载
        </button>
      </div>
    )
  if (status !== 'ready') return <p role="status">正在准备本次面孔图片…</p>
  return (
    <BlockTask
      {...p}
      kind="faceidentity"
      title="跨视角陌生面孔匹配"
      instruction="每次并排看两张虚拟面孔。一张为正面，另一张略微侧转。判断它们是否属于同一个人，也可以跳过。"
      example="视角变化会改变轮廓。可同时比较鼻子、嘴和下颌，结合几处线索再作决定。"
      material={material}
      activity={activity}
      Picture={FacePair}
      practiceFeedback={(rows) =>
        '已经练习同人和异人两种情况，答对 ' +
        rows.filter((r) => r.same === (r.response === 'same')).length +
        ' 题。'
      }
    />
  )
}
