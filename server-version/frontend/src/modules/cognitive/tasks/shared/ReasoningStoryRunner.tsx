import { useEffect, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveTaskIntro, CognitiveTaskPanel } from './CognitiveTaskPresentation'

export interface Story {
  id: string
  story: string
  questions: { phase: string; text: string; evidence?: string[]; options: string[] }[]
}
type Practice = Story & { answers: number[]; explanations: string[] }
type RecordRow = { itemId: string; answers: (number | null)[]; interrupted: boolean }
type Setup = {
  title: string
  description: string
  example: string
  grade: string
  hideStory: boolean
  practice: Practice
  formal: Story[]
}

function Questions({
  item,
  hideStory,
  keyboardOnly,
  label,
  practice,
  onDone,
}: {
  item: Story
  hideStory: boolean
  keyboardOnly: boolean
  label: string
  practice: boolean
  onDone: (row: RecordRow) => void
}) {
  const [reading, setReading] = useState(hideStory)
  const [answers, setAnswers] = useState<(number | null)[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const responded = useRef(false)
  const interrupted = useRef(document.hidden)
  const heading = useRef<HTMLHeadingElement>(null)
  const index = answers.length
  const question = item.questions[index]
  useEffect(() => {
    const blur = () => {
      interrupted.current = true
    }
    const visibility = () => {
      if (document.hidden) blur()
    }
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  useEffect(() => {
    heading.current?.focus()
  }, [index, reading])
  function advance(answer: number | null) {
    if (responded.current) return
    const next = [...answers, answer]
    if (next.length === item.questions.length) {
      responded.current = true
      onDone({ itemId: item.id, answers: next, interrupted: interrupted.current })
      return
    }
    setSelected(null)
    setAnswers(next)
  }
  return (
    <CognitiveTaskPanel ariaLabel={label}>
      <section
        className="reasoning-story"
        data-reasoning-item={item.id}
        data-reasoning-phase={reading ? 'story' : question.phase}
      >
        <p>
          {label} · {reading ? '读故事' : '第 ' + (index + 1) + ' / ' + item.questions.length + ' 问'}
        </p>
        {reading ? (
          <>
            <h2 ref={heading} tabIndex={-1}>
              读完再回答
            </h2>
            <p>{item.story}</p>
            <button type="button" className="btn-primary" onClick={() => setReading(false)}>
              读好了，开始回答
            </button>
          </>
        ) : (
          <>
            <h2 ref={heading} tabIndex={-1}>
              {question.text}
            </h2>
            {!hideStory && index === 0 && <p>{item.story}</p>}
            {question.evidence && (
              <ul>
                {question.evidence.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
            <div className="reasoning-options" role="group" aria-label="备选答案" key={question.phase}>
              {question.options.map((option, i) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected === i}
                  data-option-index={i}
                  onClick={(e) => {
                    if (!keyboardOnly || e.detail === 0) setSelected(i)
                  }}
                >
                  {option}
                </button>
              ))}
            </div>
            <div className="reasoning-actions">
              <button
                type="button"
                className="btn-primary"
                disabled={selected === null}
                onClick={(e) => {
                  if (selected !== null && (!keyboardOnly || e.detail === 0)) advance(selected)
                }}
              >
                确认本问
              </button>
              {!practice && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={(e) => {
                    if (!keyboardOnly || e.detail === 0) advance(null)
                  }}
                >
                  跳过本问
                </button>
              )}
            </div>
          </>
        )}
      </section>
    </CognitiveTaskPanel>
  )
}
export function ReasoningStoryRunner({ setup, ...props }: CognitiveTaskProps & { setup: Setup }) {
  const { trialIndex, taskContext, onTrialComplete, onTaskComplete } = props
  const [view, setView] = useState<
    | 'intro'
    | 'practice'
    | 'feedback'
    | 'formal'
    | 'rest'
    | 'saving'
    | 'retry'
    | 'final-retry'
    | 'finished'
    | 'stopped'
  >('intro')
  const [round, setRound] = useState(0)
  const [example, setExample] = useState<RecordRow | null>(null)
  const [lastInterrupted, setLastInterrupted] = useState(false)
  const [initial] = useState(trialIndex)
  const saved = useRef<{ index: number; row: RecordRow } | null>(null)
  const lock = useRef(false)
  const total = setup.formal.length
  const keyboardOnly = taskContext.requiredInput === 'KEYBOARD'
  async function finish() {
    setView('saving')
    try {
      await onTaskComplete?.()
      setView('finished')
    } catch {
      setView('final-retry')
    }
  }
  async function save() {
    if (lock.current || !saved.current) return
    lock.current = true
    const pending = saved.current
    try {
      setView('saving')
      if ((await onTrialComplete(pending.row)) === false) {
        setView('retry')
        return
      }
      saved.current = null
      setLastInterrupted(pending.row.interrupted)
      if (pending.index + 1 === total) await finish()
      else setView('rest')
    } catch {
      setView('retry')
    } finally {
      lock.current = false
    }
  }
  if (initial !== 0) return <p role="alert">此测验需要从头阅读，请联系施测者重新安排。</p>
  if (view === 'intro')
    return (
      <CognitiveTaskIntro
        title={setup.title}
        description={
          <>
            <p>{setup.description}</p>
            <p>
              {setup.grade}材料，正式有{total}个情境。先用另一个情境练习。
            </p>
          </>
        }
        hint={
          <>
            <p>
              没有倒计时，题间可以休息。读题时请留在本页；换到其他窗口会使当前整个情境无法计分。正式作答没有逐题对错提示，确认每问后不能返回。
            </p>
            <p>
              {keyboardOnly
                ? '用 Tab 移动，用空格或回车选择，再确认本问。'
                : '点选答案，再确认本问；也可以用 Tab 和空格或回车。'}
              如果拿不准，可以在正式阶段跳过本问。
            </p>
          </>
        }
        example={<p>{setup.example}</p>}
        onAction={() => setView('practice')}
      />
    )
  const passed =
    example && !example.interrupted && setup.practice.answers.every((a, i) => example.answers[i] === a)
  if (view === 'practice')
    return (
      <Questions
        key={'practice' + round}
        label="练习"
        item={setup.practice}
        hideStory={setup.hideStory}
        practice
        keyboardOnly={keyboardOnly}
        onDone={(r) => {
          setExample(r)
          setView('feedback')
        }}
      />
    )
  if (view === 'feedback' && example)
    return (
      <CognitiveTaskPanel ariaLabel="练习反馈">
        <section className="reasoning-story">
          <h2>{passed ? '练习完成' : '一起看看这道练习'}</h2>
          {example.interrupted && <p>刚才切换了窗口，请留在当前页面重练。</p>}
          <ol>
            {setup.practice.questions.map((q, i) => (
              <li key={q.phase}>
                <strong>第{i + 1}问</strong> 你选了「{q.options[example.answers[i] as number]}」。
                {example.answers[i] === setup.practice.answers[i]
                  ? '答对了。'
                  : '正确答案是「' + q.options[setup.practice.answers[i]] + '」。'}
                {setup.practice.explanations[i]}
              </li>
            ))}
          </ol>
          {passed ? (
            <button type="button" className="btn-primary" onClick={() => setView('formal')}>
              开始正式测验
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                if (round >= 2) setView('stopped')
                else {
                  setRound(round + 1)
                  setView('practice')
                }
              }}
            >
              {round >= 2 ? '结束练习' : '再练一次'}
            </button>
          )}
        </section>
      </CognitiveTaskPanel>
    )
  if (view === 'formal' && setup.formal[trialIndex])
    return (
      <Questions
        key={trialIndex}
        item={setup.formal[trialIndex]}
        hideStory={setup.hideStory}
        keyboardOnly={keyboardOnly}
        label={'正式情境 ' + (trialIndex + 1) + ' / ' + total}
        practice={false}
        onDone={(row) => {
          saved.current = { index: trialIndex, row }
          void save()
        }}
      />
    )
  return (
    <CognitiveTaskPanel ariaLabel={setup.title}>
      <section className="reasoning-story">
        {view === 'rest' && (
          <>
            <h2>
              已完成 {trialIndex} / {total} 个情境
            </h2>
            {lastInterrupted && <p>刚才出现了切屏，上一题已从计分中排除。</p>}
            <p>可以休息，准备好再继续。</p>
            <button type="button" className="btn-primary" onClick={() => setView('formal')}>
              阅读下一题
            </button>
          </>
        )}
        {view === 'stopped' && <p>本次停在练习阶段。请和老师一起确认规则与读题方式后，另行安排。</p>}
        {view === 'saving' && <p role="status">正在保存已确认的作答。</p>}
        {view === 'finished' && <p role="status">情境作答已保存，正在读取本次报告。</p>}
        {view === 'retry' && (
          <>
            <p role="alert">本题尚未保存，原回答已保留。</p>
            <button className="btn-primary" onClick={() => void save()}>
              重试保存本题
            </button>
          </>
        )}
        {view === 'final-retry' && (
          <>
            <p role="alert">各题已保存，请重新提交本次结果。</p>
            <button
              className="btn-primary"
              onClick={() => {
                if (lock.current) return
                lock.current = true
                void finish().finally(() => {
                  lock.current = false
                })
              }}
            >
              重试提交结果
            </button>
          </>
        )}
      </section>
    </CognitiveTaskPanel>
  )
}
