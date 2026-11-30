import { useState } from 'react'
import apiClient from '../../../../../../api/client'
import { MatrixParticipantStep } from './MatrixParticipantStep'
import type { MatrixParticipantItem } from './types'

type DemoAction = { action: 'view'; index: number }
  | { action: 'answer'; index: number; itemId: string; optionId: string }

type DemoView = {
  scope: 'TRAINING_DEMO'
  index: number
  practiceCount: number
  item: Extract<MatrixParticipantItem, { mode: 'choice' }> & { stage: 'PRACTICE' }
  feedback: 'correct' | 'incorrect' | null
}

export function TrainingMatrixDemo({ configId }: { configId: string }) {
  const [view, setView] = useState<DemoView | null>(null)
  const [pending, setPending] = useState(false)
  const [unavailable, setUnavailable] = useState(false)

  async function load(action: DemoAction) {
    if (pending) return
    setPending(true)
    setUnavailable(false)
    try {
      const response = await apiClient.post<DemoView>(
        '/composite-assessments/cognitive-ability/enmr-demo/' + encodeURIComponent(configId), action,
      )
      const next = response.data
      if (response.code !== 0 || next?.scope !== 'TRAINING_DEMO' || next.item.stage !== 'PRACTICE'
        || next.item.mode !== 'choice') throw new Error('Training demo unavailable')
      setView(next)
    } catch {
      setView(null)
      setUnavailable(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="space-y-3 md:col-span-2">
      <h3 className="font-semibold">非言语矩阵练习演示</h3>
      <p className="text-sm">每题提供即时反馈，练习记录仅在当前页面展示。</p>
      {unavailable && <p role="alert">当前账号的矩阵练习演示不可用。</p>}
      {view ? <>
        <MatrixParticipantStep key={view.item.itemId} item={view.item} index={view.index + 1} total={view.practiceCount}
          disabled={pending || view.feedback === 'correct'} onSkip={() => {}}
          onSubmit={response => {
            if ('optionId' in response) return load({ action: 'answer', index: view.index, ...response })
          }} />
        {view.feedback && <p role="status">{view.feedback === 'correct' ? '回答正确' : '请再试一次'}</p>}
        {view.feedback && view.index + 1 < view.practiceCount && <button
          type="button" className="hui-button hui-button--secondary" disabled={pending}
          onClick={() => void load({ action: 'view', index: view.index + 1 })}>下一道练习</button>}
        <button type="button" className="hui-button hui-button--secondary" disabled={pending}
          onClick={() => setView(null)}>关闭演示</button>
      </> : <button type="button" className="hui-button hui-button--secondary" disabled={pending}
        onClick={() => void load({ action: 'view', index: 0 })}>{pending ? '加载练习…' : '打开练习演示'}</button>}
    </div>
  )
}
