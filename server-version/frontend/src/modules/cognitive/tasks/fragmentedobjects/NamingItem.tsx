import { useEffect, useRef, useState } from 'react'
import { Stimulus } from './Stimulus'
import { firstLevel, matchesName, nameSyntax, normalize, type Item, type Response } from './protocol'
type Result = Pick<Response, 'attempts' | 'status'>
export function NamingItem({
  item,
  keyboardOnly,
  training,
  onAnswer,
}: {
  item: Item
  keyboardOnly: boolean
  training: boolean
  onAnswer: (result: Result) => void
}) {
  const [attempts, setAttempts] = useState<(string | null)[]>([]),
    [text, setText] = useState('')
  const [paused, setPaused] = useState(document.hidden),
    [confirmSkip, setConfirmSkip] = useState(false)
  const used = useRef(false),
    composing = useRef(false)
  const level = firstLevel(item.condition) + attempts.length,
    normalized = normalize(text)
  useEffect(() => {
    used.current = false
  }, [attempts])
  useEffect(() => {
    const interrupt = () => setPaused(true)
    const visibility = () => {
      if (document.hidden) interrupt()
    }
    window.addEventListener('blur', interrupt)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', interrupt)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  function finish(result: Result) {
    if (!used.current) {
      used.current = true
      onAnswer(result)
    }
  }
  function answer(value: string | null) {
    if (used.current || paused || confirmSkip) return
    const next = [...attempts, value]
    if (level === 4 || matchesName(item.id, value)) {
      finish({ attempts: next, status: 'completed' })
      return
    }
    used.current = true
    setAttempts(next)
    setText('')
  }
  if (paused)
    return (
      <section className="fragment-card" role="status">
        <h2>这一张的观察已中断</h2>
        <p>本图将排除。回到页面并准备好后继续。</p>
        <button className="btn-primary" onClick={() => finish({ status: 'interrupted', attempts })}>
          继续
        </button>
      </section>
    )
  if (confirmSkip)
    return (
      <section className="fragment-card">
        <h2>跳过这一整张图？</h2>
        <p>如果只是还没看出来，回到本图可以选择下一步。跳过会将整张图排除。</p>
        <div className="fragment-actions">
          <button className="btn-secondary" onClick={() => setConfirmSkip(false)}>
            回到本图
          </button>
          <button className="btn-primary" onClick={() => finish({ status: 'skipped', attempts })}>
            确认跳过
          </button>
        </div>
      </section>
    )
  return (
    <section
      className="fragment-card"
      onClickCapture={(e) => {
        if (keyboardOnly && e.detail > 0 && (e.target as Element).closest('button')) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
    >
      <p className="fragment-step" aria-live="polite">
        {item.condition === 'whole' ? '独立整图' : '逐步补全 · 第 ' + level + ' / 4 级'}
      </p>
      <h2>图里是什么？</h2>
      <Stimulus id={item.id} level={level} />
      {training && item.condition === 'fragment' && level === 1 && (
        <p>可以先点「再看一些」，体验图怎样补全。</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!composing.current && nameSyntax.test(normalized)) answer(normalized)
        }}
      >
        <label>
          物体名称
          <input
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={text}
            maxLength={12}
            placeholder="输入一个中文名称"
            onChange={(e) => setText(e.target.value)}
            onCompositionStart={() => {
              composing.current = true
            }}
            onCompositionEnd={() => {
              composing.current = false
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229))
                e.preventDefault()
            }}
          />
        </label>
        {normalized && !nameSyntax.test(normalized) && <small>请输入1至12个汉字，仅填写物体名称。</small>}
        <div className="fragment-actions">
          <button type="submit" className="btn-primary" disabled={!nameSyntax.test(normalized)}>
            提交名称
          </button>
          <button type="button" className="btn-secondary" onClick={() => answer(null)}>
            {level < 4 ? '再看一些' : '完整图也没认出'}
          </button>
        </div>
      </form>
      <button type="button" className="fragment-skip" onClick={() => setConfirmSkip(true)}>
        无法作答，跳过本图
      </button>
    </section>
  )
}
