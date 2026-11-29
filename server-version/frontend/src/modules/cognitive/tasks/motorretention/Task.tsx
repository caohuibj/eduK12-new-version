import React, { useEffect, useRef, useState } from 'react'
import apiClient from '../../../../api/client'
import { finalDraftStore } from '../../../../services/persistence/finalDraftStore'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveTaskIntro, CognitiveTaskCompletionNotice } from '../shared/CognitiveTaskPresentation'
import { useInterruption } from '../shared/device-performance/useInterruption'
import {
  material,
  sequencePlan,
  practiceSequence,
  boutDuration,
  minDelay,
  maxDelay,
  digestFields,
  type VisitRow,
  type MotorBout,
} from './protocol'
type VisitClock = {
  serverNow: number
  sealedAt: number | null
  openedAt: number | null
  closedAt: number | null
}
async function stamp(id: string, action: 'seal' | 'open' | 'close' | 'omit', row?: VisitRow) {
  let digest: string | undefined
  if (row) {
    const bytes = new TextEncoder().encode(JSON.stringify(digestFields(row)))
    digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('')
  }
  const response = await apiClient.post<VisitClock>(
    '/cognitive/sessions/' + encodeURIComponent(id) + '/motor-visit',
    { action, ...(digest ? { digest } : {}) },
  )
  if (response.code !== 0 || !response.data) throw Error(response.message || '服务器未确认访次')
  return response.data
}
async function readVisit(session: string, index: number): Promise<VisitRow> {
  const records = await finalDraftStore.listTrials('cognitive:' + session)
  const envelope = records.find((r) => r.trialIndex === index)?.payload as { payload?: VisitRow } | undefined
  if (envelope?.payload?.visit !== index + 1) throw Error('此浏览器缺少已保存的访次，请回原设备继续。')
  return envelope.payload
}
function Bout({
  sequence,
  practice,
  onDone,
}: {
  sequence: string
  practice: boolean
  onDone: (bout: MotorBout, ok: boolean) => void
}) {
  const [active, start] = useState(false),
    [count, show] = useState(0)
  const time = useRef(0),
    keys = useRef<[number, string][]>([]),
    closed = useRef(false),
    timer = useRef(0)
  const finish = (ok: boolean) => {
    if (closed.current) return
    closed.current = true
    clearTimeout(timer.current)
    onDone(
      {
        sequence,
        elapsed: Math.min(60000, Math.max(0, Math.round(performance.now() - time.current))),
        keys: keys.current,
      },
      ok,
    )
  }
  const end = useRef(finish)
  end.current = finish
  useInterruption(active, () => end.current(false))
  useEffect(() => {
    if (!active) return
    const key = (e: KeyboardEvent) => {
      const v = /^(Digit|Numpad)([1-4])$/.exec(e.code)?.[2]
      if (!v || e.repeat || closed.current) return
      e.preventDefault()
      const ms = Math.round(performance.now() - time.current)
      if (!practice && ms >= boutDuration) return
      if (keys.current.length >= 240) {
        end.current(false)
        return
      }
      if (keys.current.length && ms <= keys.current[keys.current.length - 1][0]) return
      keys.current.push([ms, v])
      show(keys.current.length)
      if (practice && keys.current.length === 5)
        end.current(keys.current.map((x) => x[1]).join('') === sequence)
    }
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key)
      clearTimeout(timer.current)
    }
  }, [active, practice, sequence])
  return (
    <section>
      <h2>{practice ? '练习五键输入' : '五键序列'}</h2>
      {active ? (
        <>
          <p aria-label="当前序列" style={{ fontSize: '2rem', letterSpacing: '.3em' }}>
            {sequence}
          </p>
          <p>本轮已按 {count} 次。请按图示顺序不断重复。</p>
          <button type="button" onClick={() => finish(false)}>
            记录中断
          </button>
        </>
      ) : (
        <>
          <p>
            {practice
              ? '练习中完整输入示范序列一次。'
              : '每段持续 20 秒。请用同一只手按实体键盘上的数字键 1 至 4，兼顾正确与速度。'}
          </p>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              time.current = performance.now()
              start(true)
              if (!practice)
                timer.current = window.setTimeout(
                  () => end.current(performance.now() - time.current <= boutDuration + 500),
                  boutDuration,
                )
            }}
          >
            显示序列并开始
          </button>
        </>
      )}
    </section>
  )
}
export function Task(p: CognitiveTaskProps) {
  const c = p.taskContext,
    n = Number(c.config.boutsPerVisit),
    id = c.sessionId
  const [phase, set] = useState<
    'intro' | 'practice' | 'review' | 'ready' | 'run' | 'save' | 'wait' | 'finish' | 'done'
  >(p.trialIndex === 0 ? 'intro' : p.trialIndex === 1 ? 'wait' : 'finish')
  const [visit, day] = useState<1 | 2>(p.trialIndex === 0 ? 1 : 2),
    [index, step] = useState(0),
    [pass, mark] = useState(false),
    [attempt, retryPractice] = useState(0)
  const [clock, clocked] = useState<VisitClock | null>(null),
    [error, warn] = useState(''),
    [busy, spin] = useState(false),
    [refresh, reload] = useState(0),
    [noReturn, confirmEnd] = useState(false)
  const pending = useRef<VisitRow | null>(null),
    bouts = useRef<MotorBout[]>([]),
    lock = useRef(false)
  useEffect(() => {
    if (phase !== 'wait' && phase !== 'finish') return
    let live = true
    warn('')
    void (async () => {
      const first = await readVisit(id, 0)
      const state = await stamp(id, 'seal', first)
      if (phase === 'finish') {
        const second = await readVisit(id, 1)
        await stamp(id, second.status === 'no_return' ? 'omit' : 'close', second)
      }
      if (live) clocked(state)
    })().catch((e) => {
      if (live) {
        clocked(null)
        warn((e as Error).message)
      }
    })
    return () => {
      live = false
    }
  }, [id, phase, refresh])
  if (!c.motorVisitClock) return <p role="alert">请从原学生账号的独立认知分配进入，以便绑定两次测量。</p>
  if (
    c.testType !== 'motorretention' ||
    c.engineVersion !== '1.0.0' ||
    c.scoringVersion !== '1.0.0' ||
    c.config.stimulusSetVersion !== material ||
    c.config.totalTrials !== 2 ||
    ![4, 6, 8].includes(n)
  )
    return <p role="alert">跨日任务版本或时段不符。</p>
  const plan = sequencePlan(c.randomSeed, visit, n)
  async function action(fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    spin(true)
    warn('')
    try {
      await fn()
    } catch (e) {
      warn((e as Error).message)
    } finally {
      lock.current = false
      spin(false)
    }
  }
  async function save() {
    if (!pending.current) throw Error('缺少访次记录')
    if ((await p.onTrialComplete({ ...pending.current })) === false) throw Error('原始访次未保存，请重试')
    clocked(null)
    set(pending.current.visit === 1 ? 'wait' : 'finish')
  }
  const notice = error ? <p role="alert">{error}</p> : null
  if (phase === 'intro')
    return (
      <CognitiveTaskIntro
        title="动作序列技能学习与延迟保持"
        description="今天重复练习一个五键序列，训练记录保存后 20 至 36 小时再次登录同一账号，在同一浏览器、相同键盘完成复测。"
        example={<p>如示范序列为 1 2 3 2 1，依次按五个数字，再从头重复。</p>}
        hint="复测包含练过及未练序列。两次之间请保持设备、用手和输入法一致，并避免额外练习。"
        onAction={() => set('practice')}
      />
    )
  if (phase === 'practice')
    return (
      <Bout
        key={'p' + attempt}
        practice
        sequence={practiceSequence}
        onDone={(_, ok) => {
          mark(ok)
          set('review')
        }}
      />
    )
  if (phase === 'review')
    return (
      <section>
        <h2>{pass ? '练习正确' : '请按完整序列重做练习'}</h2>
        <button
          type="button"
          onClick={() => {
            retryPractice(attempt + 1)
            set(pass ? 'ready' : 'practice')
          }}
        >
          {pass ? '准备训练' : '重做练习'}
        </button>
      </section>
    )
  if (phase === 'ready')
    return (
      <section>
        <h2>{visit === 1 ? '第一天训练' : '延迟复测'}</h2>
        <p>
          第 {index + 1} / {n} 个时段。保持相同键盘与用手，准备好再开始。
        </p>
        <button type="button" onClick={() => set('run')}>
          进入时段
        </button>
      </section>
    )
  if (phase === 'run')
    return (
      <Bout
        key={visit + '/' + index}
        practice={false}
        sequence={plan[index]}
        onDone={(bout, ok) => {
          bouts.current.push(bout)
          if (ok && index + 1 < n) {
            step(index + 1)
            set('ready')
            return
          }
          pending.current = {
            visit,
            status: ok ? 'complete' : 'interrupted',
            intervalMs:
              visit === 2 && clock?.openedAt != null && clock.sealedAt != null
                ? clock.openedAt - clock.sealedAt
                : null,
            bouts: [...bouts.current],
          }
          set('save')
        }}
      />
    )
  if (phase === 'save')
    return (
      <section>
        {notice}
        <button type="button" disabled={busy} onClick={() => void action(save)}>
          保存本次访次
        </button>
      </section>
    )
  if (phase === 'done') return <CognitiveTaskCompletionNotice />
  if (phase === 'finish')
    return (
      <section>
        <h2>访次核对</h2>
        {notice}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (!clock) {
              reload((v) => v + 1)
              return
            }
            void action(async () => {
              await p.onTaskComplete?.()
              set('done')
            })
          }}
        >
          {clock ? '提交测验' : '重新核对'}
        </button>
      </section>
    )
  const first = clock?.sealedAt
  return (
    <section>
      <h2>训练后延迟复测</h2>
      {notice}
      {first != null && (
        <p>
          请在 {new Date(first + minDelay).toLocaleString()} 至 {new Date(first + maxDelay).toLocaleString()}{' '}
          返回。两次记录已绑定这个分配，请保留原浏览器数据。
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (!clock) {
            reload((v) => v + 1)
            return
          }
          void action(async () => {
            const opened = await stamp(id, 'open')
            clocked(opened)
            day(2)
            step(0)
            bouts.current = []
            set('ready')
          })
        }}
      >
        {clock ? '开始延迟复测' : '核对训练记录'}
      </button>
      {clock && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (!noReturn) {
              confirmEnd(true)
              return
            }
            pending.current = { visit: 2, status: 'no_return', intervalMs: null, bouts: [] }
            void action(save)
          }}
        >
          {noReturn ? '确认仅提交训练记录' : '无法参加复测'}
        </button>
      )}
    </section>
  )
}
