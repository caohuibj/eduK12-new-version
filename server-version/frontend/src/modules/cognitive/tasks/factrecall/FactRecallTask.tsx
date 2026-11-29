import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveTaskIntro, CognitiveTaskPanel } from '../shared/CognitiveTaskPresentation'
import { bankVersion, bands, factOrder, isBand, normalizeAnswer } from './protocol'
import questions from './questions.json'
import './recall.css'
type Prompt = { id: string; prompt: string }
type Observation = {
  itemId: string
  text: string | null
  markedMs: number | null
  elapsedMs: number
  interrupted: boolean
}
const items = new Map(questions.map((q) => [q.id, q]))
const practice: Prompt = { id: 'practice', prompt: '白天过去，天黑以后的一段时间通常叫什么？' }
const practiceAnswers = ['夜晚', '夜里', '夜', '夜间', '夜間', '晚上', '黑夜', '夜晚时分', '夜晚時分', '夜裡']
function RecallItem({
  q,
  keyboardOnly,
  practiceMode,
  onDone,
}: {
  q: Prompt
  keyboardOnly: boolean
  practiceMode: boolean
  onDone: (r: Observation) => void
}) {
  const [mark, setMark] = useState<number | null>(null),
    [text, setText] = useState('')
  const start = useRef(0),
    lost = useRef(document.hidden),
    ended = useRef(false),
    composing = useRef(false),
    input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    start.current = performance.now()
  }, [])
  useEffect(() => {
    if (mark !== null) input.current?.focus()
  }, [mark])
  useEffect(() => {
    const blur = () => {
        lost.current = true
      },
      hide = () => {
        if (document.hidden) blur()
      }
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])
  const allowed = (e: { detail: number }) => !keyboardOnly || e.detail === 0
  function finish(answer: string | null) {
    if (ended.current || composing.current) return
    ended.current = true
    onDone({
      itemId: q.id,
      text: answer,
      markedMs: mark,
      elapsedMs: Math.max(mark ?? 0, performance.now() - start.current),
      interrupted: lost.current,
    })
  }
  return (
    <section className="fact-recall" data-recall-item={q.id}>
      <h2>{q.prompt}</h2>
      {mark === null ? (
        <>
          <p>先在心里想。已经有答案了，再按下面的按钮。</p>
          <button
            className="btn-primary"
            onClick={(e) => {
              if (allowed(e)) setMark(Math.max(0, performance.now() - start.current))
            }}
          >
            想到了
          </button>
        </>
      ) : (
        <>
          <label>
            请输入刚才想到的答案
            <input
              ref={input}
              maxLength={48}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              value={text}
              onCompositionStart={() => {
                composing.current = true
              }}
              onCompositionEnd={() => {
                composing.current = false
              }}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.repeat &&
                  !e.nativeEvent.isComposing &&
                  !composing.current &&
                  normalizeAnswer(text)
                ) {
                  e.preventDefault()
                  finish(text)
                }
              }}
            />
          </label>
          <button
            className="btn-primary"
            disabled={!normalizeAnswer(text)}
            onClick={(e) => {
              if (allowed(e)) finish(text)
            }}
          >
            确认答案
          </button>
        </>
      )}
      {!practiceMode && (
        <button
          className="btn-secondary"
          onClick={(e) => {
            if (allowed(e)) finish(null)
          }}
        >
          {mark === null ? '想不起来' : '这题不作答'}
        </button>
      )}
    </section>
  )
}
type View =
  | 'intro'
  | 'practice'
  | 'feedback'
  | 'formal'
  | 'rest'
  | 'saving'
  | 'retry'
  | 'final-retry'
  | 'finish'
  | 'stop'
export function FactRecallTask({
  taskContext: t,
  trialIndex,
  onTrialComplete,
  onTaskComplete,
}: CognitiveTaskProps) {
  const c = t.config,
    band = c.gradeBand,
    total = Number(c.totalTrials)
  const order = useMemo(
    () =>
      isBand(band) && [4, 8, 12].includes(total) && t.randomSeed ? factOrder(band, total, t.randomSeed) : [],
    [band, total, t.randomSeed],
  )
  const [view, setView] = useState<View>('intro'),
    [attempt, setAttempt] = useState(0),
    [ok, setOK] = useState(false),
    [lastLost, setLastLost] = useState(false),
    [initial] = useState(trialIndex)
  const busy = useRef(false),
    pending = useRef<{ index: number; r: Observation } | null>(null)
  if (
    !isBand(band) ||
    initial !== 0 ||
    !order.length ||
    t.testType !== 'factrecall' ||
    t.engineVersion !== '1.0.0' ||
    t.scoringVersion !== '1.0.0' ||
    t.configVersion !== bands[band].version ||
    c.minimumGrade !== bands[band].minimumGrade ||
    c.maximumGrade !== bands[band].maximumGrade ||
    c.bankVersion !== bankVersion
  )
    return <p role="alert">本次年级或材料设置无法恢复，请联系施测者。</p>
  async function finish() {
    setView('saving')
    try {
      await onTaskComplete?.()
      setView('finish')
    } catch {
      setView('final-retry')
    }
  }
  async function save() {
    if (!pending.current || busy.current) return
    busy.current = true
    setView('saving')
    const p = pending.current
    try {
      if ((await onTrialComplete({ ...p.r })) === false) {
        setView('retry')
        return
      }
      pending.current = null
      setLastLost(p.r.interrupted)
      if (p.index + 1 === total) await finish()
      else setView('rest')
    } catch {
      setView('retry')
    } finally {
      busy.current = false
    }
  }
  if (view === 'intro')
    return (
      <CognitiveTaskIntro
        title="一般事实线索回忆"
        description={
          <>
            <p>看一个问题，先在心里想答案。想到了马上按「想到了」，再自己输入词或数字。没有倒计时。</p>
            <p>
              {bands[band].label}材料，正式共{total}题。词语或数字即可，请不用完整句子。
            </p>
          </>
        }
        example={<p>例如问“一天中太阳最早升起的时段叫什么”，可以先想到“早晨”，按按钮后再把它写出来。</p>}
        hint={
          <>
            <p>
              使用自己熟悉的中文输入法；请独立完成，不查资料、不让别人提示。没有想起来就选「想不起来」，也可以在下一题前休息。
            </p>
            <p>
              题中切换窗口会让本题无法计分。练习有反馈，正式题不公布答案。
              {t.requiredInput === 'KEYBOARD' ? '本次用 Tab 移动、空格或回车选择，并用键盘输入。' : ''}
            </p>
          </>
        }
        onAction={() => setView('practice')}
      />
    )
  return (
    <CognitiveTaskPanel ariaLabel="事实回忆">
      <div className="fact-recall-shell">
        {(view === 'practice' || view === 'formal') && (
          <>
            <p>{view === 'practice' ? '练习' : '正式第 ' + (trialIndex + 1) + ' / ' + total + ' 题'}</p>
            <RecallItem
              key={view === 'practice' ? 'p' + attempt : trialIndex}
              q={view === 'practice' ? practice : items.get(order[trialIndex])!}
              keyboardOnly={t.requiredInput === 'KEYBOARD'}
              practiceMode={view === 'practice'}
              onDone={(r) => {
                if (view === 'practice') {
                  setOK(!r.interrupted && practiceAnswers.includes(normalizeAnswer(r.text ?? '')))
                  setView('feedback')
                } else {
                  pending.current = { index: trialIndex, r }
                  void save()
                }
              }}
            />
          </>
        )}
        {view === 'feedback' && (
          <>
            <h2>练习反馈</h2>
            <p>
              {ok
                ? '你按顺序标记了想起的时刻，并写出了可接受的答案。'
                : '白天过去、天黑后的时间可以叫“夜晚”或“晚上”。请先想答案再按键，留在本页并输入短词。'}
            </p>
            <button
              className="btn-primary"
              onClick={() => {
                if (ok) setView('formal')
                else if (attempt >= 2) setView('stop')
                else {
                  setAttempt(attempt + 1)
                  setView('practice')
                }
              }}
            >
              {ok ? '开始正式测验' : attempt >= 2 ? '结束练习' : '再练一次'}
            </button>
          </>
        )}
        {view === 'rest' && (
          <>
            <p>
              已完成 {trialIndex} / {total} 题。{lastLost ? '刚才切换了窗口，上一题已排除。' : ''}可以先休息。
            </p>
            <button className="btn-primary" onClick={() => setView('formal')}>
              阅读下一题
            </button>
          </>
        )}
        {view === 'stop' && <p>本次停在练习阶段，请与施测者一起确认读题和输入方式。</p>}
        {view === 'saving' && <p role="status">正在保存作答。</p>}
        {view === 'finish' && <p role="status">作答已保存。</p>}
        {view === 'retry' && (
          <button className="btn-primary" onClick={() => void save()}>
            重试保存本题
          </button>
        )}
        {view === 'final-retry' && (
          <button
            className="btn-primary"
            onClick={() => {
              if (busy.current) return
              busy.current = true
              void finish().finally(() => {
                busy.current = false
              })
            }}
          >
            重试提交结果
          </button>
        )}
      </div>
    </CognitiveTaskPanel>
  )
}
