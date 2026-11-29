import React, { useEffect, useRef, useState } from 'react'
import { slots, values } from './protocol'
import './countingspan.css'

type Answer = number | null
type Choice = Answer | undefined

export function CountingBoard({ mask }: { mask: number }) {
  return <div className="countingspan-board" role="img" aria-label="点数图形">
    {Array.from({ length: slots }, (_, i) => {
      const shape = mask & (1 << i) ? 'circle' : 'square'
      return <span key={i} data-shape={shape} aria-hidden="true" />
    })}
  </div>
}

function useShortcuts(select: (value: number) => void, confirm: () => void, erase?: () => void) {
  const actions = useRef({ select, confirm, erase })
  actions.current = { select, confirm, erase }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return
      if (/^[2-7]$/.test(e.key)) { e.preventDefault(); actions.current.select(Number(e.key)); return }
      if (e.key === 'Backspace' && actions.current.erase) { e.preventDefault(); actions.current.erase(); return }
      // A focused native button retains its own Enter/Space activation.
      if (e.key === 'Enter' && !(e.target instanceof HTMLElement && e.target.closest('button'))) {
        e.preventDefault(); actions.current.confirm()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
}
const allowedClick = (e: React.MouseEvent, keyboardOnly: boolean) => !keyboardOnly || e.detail === 0

function NumberChoices({ selected, onChoose, keyboardOnly }: {
  selected?: Choice; onChoose: (d: number) => void; keyboardOnly: boolean
}) {
  return <div className="countingspan-numbers" role="group" aria-label="数字选择">
    {values.map(value => <button key={value} type="button" aria-pressed={selected === value}
      onClick={e => { if (allowedClick(e, keyboardOnly)) onChoose(value) }}>{value}</button>)}
  </div>
}

export function CountScreen({ mask, position, length, keyboardOnly, onDone }: {
  mask: number; position: number; length: number; keyboardOnly: boolean; onDone: (a: Answer) => void
}) {
  const [answer, setAnswer] = useState<Choice>(undefined)
  const done = useRef(false)
  const submit = () => {
    if (answer === undefined || done.current) return
    done.current = true
    onDone(answer)
  }
  useShortcuts(setAnswer, submit)
  return <section className="countingspan-screen" aria-label="逐屏点数">
    <p>第 {position + 1} / {length} 屏</p>
    <h2>有几个圆？</h2>
    <CountingBoard mask={mask} />
    <NumberChoices selected={answer} onChoose={setAnswer} keyboardOnly={keyboardOnly} />
    <div className="countingspan-controls">
      <button type="button" className="btn-secondary" aria-pressed={answer === null}
        onClick={e => { if (allowedClick(e, keyboardOnly)) setAnswer(null) }}>本屏没数清</button>
      <button type="button" className="btn-primary" disabled={answer === undefined}
        onClick={e => { if (allowedClick(e, keyboardOnly)) submit() }}>确认本屏</button>
    </div>
  </section>
}

export function RecallScreen({ length, keyboardOnly, onDone }: {
  length: number; keyboardOnly: boolean; onDone: (answers: Answer[]) => void
}) {
  const [answers, setAnswers] = useState<Choice[]>(() => Array(length).fill(undefined))
  const [position, setPosition] = useState(0)
  const done = useRef(false)
  const select = (a: Answer) => {
    const next = answers.slice()
    next[position] = a
    setAnswers(next)
    const empty = next.findIndex(value => value === undefined)
    setPosition(empty === -1 ? Math.min(position + 1, length - 1) : empty)
  }
  const erase = () => {
    const i = answers[position] !== undefined ? position : Math.max(0, position - 1)
    setAnswers(answers.map((value, index) => index === i ? undefined : value))
    setPosition(i)
  }
  const ready = answers.every((a): a is Answer => a !== undefined)
  const submit = () => {
    if (!ready || done.current) return
    done.current = true
    onDone(answers as Answer[])
  }
  useShortcuts(select, submit, erase)
  return <section className="countingspan-screen" aria-label="按序回忆">
    <h2>每一屏有几个圆？</h2><p>从第1屏开始填。记不清的那一位可以留空，后面的数字仍放在原位置。</p>
    <div className="countingspan-slots" role="group" aria-label="各屏回忆位置">
      {answers.map((a, i) => <button key={i} type="button" aria-pressed={position === i}
        onClick={e => { if (allowedClick(e, keyboardOnly)) setPosition(i) }} aria-label={'第' + (i + 1) + '屏：' + (a === null ? '记不清' : a ?? '待填')}>
        <small>第{i + 1}屏</small><strong>{a === null ? '留空' : a ?? '·'}</strong>
      </button>)}
    </div>
    <NumberChoices onChoose={select} keyboardOnly={keyboardOnly} />
    <div className="countingspan-controls">
      <button className="btn-secondary" type="button" onClick={e => { if (allowedClick(e, keyboardOnly)) select(null) }}>这一位记不清</button>
      <button className="btn-primary" type="button" disabled={!ready} onClick={e => { if (allowedClick(e, keyboardOnly)) submit() }}>确认回忆</button>
    </div>
  </section>
}
