import React, { useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../../core/runner.types'
import {
  CognitiveTaskIntro,
  CognitiveTaskTransition,
  CognitiveTaskCompletionNotice,
} from '../CognitiveTaskPresentation'
export interface RoundProps {
  seed: string
  block: number
  practice: boolean
  done: (row: Record<string, unknown>, passed: boolean) => void
}
interface Props extends CognitiveTaskProps {
  title: string
  kind: string
  material: string
  instruction: string
  example: string
  hint: string
  Round: React.ComponentType<RoundProps>
}
export function DeviceTask({
  taskContext: c,
  trialIndex,
  onTrialComplete,
  onTaskComplete,
  title,
  kind,
  material,
  instruction,
  example,
  hint,
  Round,
}: Props) {
  const [phase, set] = useState<'intro' | 'practice' | 'review' | 'formal' | 'save' | 'next' | 'done'>('intro'),
    [ok, pass] = useState(false),
    [attempt, repeat] = useState(0)
  const [block, step] = useState(trialIndex),
    [row, record] = useState<Record<string, unknown> | null>(null),
    [error, warn] = useState(false),
    [busy, spin] = useState(false)
  const [station, enter] = useState(''),
    [setting, checkStation] = useState(false)
  const calibration = c.config.calibration as { station: string; record: string; equipment: string } | undefined
  const lock = useRef(false),
    saved = useRef(false),
    total = Number(c.config.totalTrials)
  if (
    c.testType !== kind ||
    c.engineVersion !== '1.0.0' ||
    c.scoringVersion !== '1.0.0' ||
    !c.randomSeed ||
    c.config.stimulusSetVersion !== material ||
    ![1, 2, 3].includes(total)
  )
    return <p role="alert">本次冻结的任务版本或材料数不符。</p>
  const begin = () => {
    saved.current = false
    record(null)
    warn(false)
    set('formal')
  }
  async function save() {
    if (!row || lock.current) return
    lock.current = true
    spin(true)
    warn(false)
    try {
      if (!saved.current) {
        if ((await onTrialComplete(row)) === false) throw Error('save')
        saved.current = true
      }
      if (block + 1 === total) {
        await onTaskComplete?.()
        set('done')
      } else set('next')
    } catch {
      warn(true)
    } finally {
      lock.current = false
      spin(false)
    }
  }
  if (setting)
    return (
      <section>
        <h2>核对校准设备</h2>
        <p>
          本配置关联校准记录 {calibration?.record}。请核对设备 {calibration?.equipment}，输入工作台上的代码。
        </p>
        <label>
          施测台代码
          <input value={station} maxLength={32} onChange={(e) => enter(e.target.value.trim())} />
        </label>
        <button
          type="button"
          disabled={station !== calibration?.station}
          onClick={() => {
            checkStation(false)
            set('practice')
          }}
        >
          确认同一施测台
        </button>
      </section>
    )
  if (phase === 'intro')
    return (
      <CognitiveTaskIntro
        title={title}
        description={instruction}
        example={<p>{example}</p>}
        hint={hint}
        onAction={() => {
          if (calibration) checkStation(true)
          else set('practice')
        }}
      />
    )
  if (phase === 'review')
    return (
      <CognitiveTaskTransition
        title={ok ? '练习已完成' : '请重新练习'}
        description={hint}
        actionLabel={ok ? '开始正式测验' : '重做练习'}
        onAction={() => {
          if (ok) begin()
          else {
            repeat(attempt + 1)
            set('practice')
          }
        }}
      />
    )
  if (phase === 'next')
    return (
      <CognitiveTaskTransition
        title="本组已保存"
        description="请休息片刻，保持同一设备与位置。"
        actionLabel="开始下一组"
        onAction={() => {
          step(block + 1)
          begin()
        }}
      />
    )
  if (phase === 'save')
    return (
      <section>
        <p role="status">{error ? '保存未确认，原记录已保留。' : '本组记录已就绪。'}</p>
        <button className="btn-primary" type="button" disabled={busy} onClick={() => void save()}>
          {error ? '重试保存' : '保存本组记录'}
        </button>
      </section>
    )
  if (phase === 'done') return <CognitiveTaskCompletionNotice />
  const practice = phase === 'practice'
  return (
    <Round
      key={practice ? 'practice' + attempt : 'formal' + block}
      seed={c.randomSeed}
      block={block}
      practice={practice}
      done={(r, success) => {
        if (practice) {
          pass(success)
          set('review')
        } else {
          record(calibration ? { ...r, station } : r)
          set('save')
        }
      }}
    />
  )
}
