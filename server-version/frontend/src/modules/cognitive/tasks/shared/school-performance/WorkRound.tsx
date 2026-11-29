import React, { useEffect, useRef, useState } from 'react'
import { Panels } from './Panels'
import { workSheet, downloadSheet } from './work-sheet'
import { RatingSheet, type Rating } from './RatingSheet'
import { workBank, type WorkKey } from './work-bank'
export interface WorkRecord {
  item: number
  mode: string
  status: 'rated' | 'no_response' | 'interrupted'
  sample: string
  elapsedMs: number
  ratings: Rating[]
}
export function WorkRound({
  kind,
  item,
  practice,
  onDone,
}: {
  kind: WorkKey
  item: number
  practice: boolean
  onDone: (r: WorkRecord) => void
}) {
  const spec = workBank[kind],
    prompt = spec.items[item]
  const [phase, to] = useState<'setup' | 'capture' | 'review' | 'first' | 'second'>('setup')
  const [mode, setMode] = useState<string>(spec.mode[0]),
    [sample, setSample] = useState(''),
    [elapsed, setElapsed] = useState(0),
    [first, setFirst] = useState<Rating | null>(null)
  const [expired, setExpired] = useState(false),
    [error, setError] = useState(''),
    begin = useRef(0),
    closed = useRef(false)
  const limited = kind === 'alternativeuses',
    limit = practice ? 20000 : 120000
  const emit = (row: WorkRecord) => {
    if (!closed.current) {
      closed.current = true
      onDone(row)
    }
  }
  const interrupted = () =>
    emit({
      item,
      mode,
      status: 'interrupted',
      sample: '',
      elapsedMs: Math.round(Math.max(0, performance.now() - begin.current)),
      ratings: [],
    })
  const handle = useRef(interrupted)
  handle.current = interrupted
  useEffect(() => {
    if (phase !== 'capture') return
    const blur = () => handle.current(),
      visibility = () => {
        if (document.hidden) blur()
      }
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', visibility)
    const timer = limited
      ? window.setTimeout(
          () => {
            const ms = Math.round(performance.now() - begin.current)
            if (ms > limit + 3000) {
              handle.current()
              return
            }
            setElapsed(ms)
            setExpired(true)
            to('review')
          },
          Math.max(0, limit - (performance.now() - begin.current)),
        )
      : 0
    return () => {
      clearTimeout(timer)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [phase, limited, limit])
  function finishCapture() {
    if (limited && !expired) return
    if (!limited) setElapsed(Math.max(1, Math.round(performance.now() - begin.current)))
    to('review')
  }
  const lines = sample
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  function startReview() {
    if (limited && lines.length > 30) {
      setError('本版支持最多 30 条独立想法，本次超出可评分范围。可记录为施测中断。')
      return
    }
    if (!sample.trim()) {
      emit({ item, mode, status: 'no_response', sample: '', elapsedMs: elapsed, ratings: [] })
      return
    }
    to('first')
  }
  const display = (
    <>
      {kind === 'picturenarration' || kind === 'picturewriting' ? (
        <Panels type={kind} index={item} />
      ) : kind === 'creativerevision' ? (
        <>
          <h3>{prompt[0]}</h3>
          <p>{prompt[1]}</p>
        </>
      ) : (
        <h3>{prompt[0]}</h3>
      )}
    </>
  )
  return (
    <section className="school-performance">
      {phase === 'setup' ? (
        <>
          <h2>{practice ? '练习材料' : '正式材料'}</h2>
          <p>{spec.instruction}</p>
          <p>先准备原始作品和两份空白盲评单。请勿记录学生姓名、班级或联系方式。</p>
          <label>
            作答方式
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              {spec.mode.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <button
            className="btn-primary"
            type="button"
            onClick={() => {
              begin.current = performance.now()
              to('capture')
            }}
          >
            呈现材料并开始
          </button>
        </>
      ) : phase === 'capture' ? (
        <>
          {display}
          <p>
            {limited
              ? '请逐条提出用途。每行一条，采集持续 ' + limit / 1000 + ' 秒。'
              : kind === 'creativerevision'
                ? '请写下具体不足，再写你的修改和理由。'
                : '请完整讲述或写下图中的故事。'}
          </p>
          <label>
            去标识作品原文
            <textarea
              value={sample}
              maxLength={2200}
              onChange={(e) => {
                if (!limited || performance.now() - begin.current < limit) setSample(e.target.value)
              }}
            />
          </label>
          {!limited && (
            <button type="button" className="btn-primary" onClick={finishCapture}>
              结束采集
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={interrupted}>
            记录施测中断
          </button>
        </>
      ) : phase === 'review' ? (
        <>
          <h2>核对原始作品</h2>
          {display}
          <p style={{ whiteSpace: 'pre-wrap' }}>{sample || '本次没有作答。'}</p>
          <p>把同一去标识作品及本题规则交给两位评分人独立判定，再按顺序录入。</p>
          {kind === 'alternativeuses' && (
            <p>
              本题常见用途示例为「{prompt[1]}」。具体可行的变化示例为「{prompt[3]}」。
            </p>
          )}
          {sample.trim() && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => downloadSheet(workSheet(kind, item, mode, sample))}
            >
              下载去标识独立评分单
            </button>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="btn-primary" type="button" onClick={startReview}>
            {sample.trim() ? '录入两份评分' : '确认没有作答'}
          </button>
          <button type="button" className="btn-secondary" onClick={interrupted}>
            记录施测中断
          </button>
        </>
      ) : (
        <>
          {display}
          <RatingSheet
            key={phase}
            kind={kind}
            sample={sample}
            slot={phase === 'first' ? 1 : 2}
            priorCode={first?.code}
            onDone={(rating) => {
              if (phase === 'first') {
                setFirst(rating)
                to('second')
              } else if (first)
                emit({ item, mode, status: 'rated', sample, elapsedMs: elapsed, ratings: [first, rating] })
            }}
          />
        </>
      )}
    </section>
  )
}
