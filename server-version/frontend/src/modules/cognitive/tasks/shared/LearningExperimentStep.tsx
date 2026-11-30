import { useCallback, useEffect, useRef, useState } from 'react'
import { ProductButton } from '../../../../components/product-ui'
import { learningTestType } from './learning-slot'
import { CognitiveHint, CognitiveResponseButton, CognitiveTaskIntro, CognitiveTaskPanel, CognitiveTaskStartContext } from './CognitiveTaskPresentation'
import './block-task.css'

type OptionId = 'A' | 'B' | 'C' | 'D'
type Confidence = 0 | 25 | 50 | 75 | 100
type Difficulty = 1 | 2 | 3
type Reengagement = 'retry' | 'hint' | 'switch' | 'end'
type Outcome = 'correct' | 'incorrect' | 'missing'
type Options<T extends string | number> = readonly { id: OptionId; value: T }[]
type Cue = { id: string; cue: string }
export type LearningExperimentAction =
  | { kind: 'next' | 'stop' | 'focusLoss' }
  | { kind: 'answer'; option: OptionId | null; reason?: 'SKIPPED' | 'OMISSION_TIMEOUT' | 'FOCUS_LOSS' }
  | { kind: 'chooseDifficulty'; choice: 'easy' | 'hard' | null }
  | { kind: 'chooseResponse'; choice: Reengagement }
  | { kind: 'judge'; level: Confidence | null }
  | { kind: 'recognize'; option: OptionId | null }
  | { kind: 'pretest'; option: OptionId | null; level: Confidence | null }
  | { kind: 'posttest'; option: OptionId | null }
  | { kind: 'reveal'; itemId: string }
  | { kind: 'restudy'; items?: string[] }
  | { kind: 'confirmProbability'; zero: 'will' | 'willNot'; hundred: 'will' | 'willNot' }

export type LearningExperimentView =
  | { phase: 'demo' | 'practice' | 'calibration' | 'execute' | 'initial' | 'followup'
      stimulus: { id: string; stem: string; options: Options<number> }; hint: string | null; timeoutMs: number | null; demonstrationOption?: OptionId }
  | { phase: 'chooseDifficulty'; offers: readonly { choice: 'easy' | 'hard'; difficulty: Difficulty; points: number }[] }
  | { phase: 'afterInitial'; feedback: string | null; choices: readonly ('next' | Reengagement)[] }
  | { phase: 'practiceReview'; outcome: Outcome }
  | { phase: 'executionReview'; outcome: Outcome; points: number | null }
  | { phase: 'study'; practice: boolean; stimulus: Cue & { word: string; durationMs: number } }
  | { phase: 'rest'; practice: boolean; durationMs: number }
  | { phase: 'judgment'; practice: boolean; stimulus: Cue & { confidenceLevels: readonly Confidence[] } }
  | { phase: 'recognition'; practice: boolean; stimulus: Cue & { options: Options<string>; timeoutMs: number } }
  | { phase: 'practiceReview'; practice: true; completedPracticeItems: number; checkProbability?: boolean }
  | { phase: 'restudyPretest'; practice: boolean; stimulus: Cue & { options: Options<string> }; confidenceLevels: readonly Confidence[] }
  | { phase: 'restudyPosttest'; practice: boolean; stimulus: Cue & { options: Options<string> } }
  | { phase: 'restudyFeedback'; practice: boolean; condition: 'selected' | 'assigned'; studyCount: number;
      rows: readonly { id: string; cue: string; status: Outcome }[] }

export type RestudyAnswerDetail = { phase: 'restudyAnswerDetail'; itemId: string; cue: string; selectedText: string | null; correctText: string }

const difficultyNames = { 1: '低档', 2: '中档', 3: '高档' }
const choices = { next: '下一题', retry: '再尝试同一道', hint: '看提示后尝试', switch: '换一道同档新题', end: '结束本任务' }
const outcomes = { correct: '答对了', incorrect: '这次答案没有匹配', missing: '本题未作答' }
const arithmeticPhases = ['demo', 'practice', 'calibration', 'execute', 'initial', 'followup']

const intros = {
  M01: {
    title: '学习挑战与努力选择',
    description: '你可以选择不同难度，没有好坏之分。点数只是游戏内反馈，不影响成绩、奖品或参加活动。选择后完成你选的任务；可以随时停止。',
    hint: '算式中有括号时，先算括号内的部分。',
  },
  M02: {
    title: '困难之后的学习再投入',
    description: '先练习并尝试一些算式。如果这次答案没有匹配，你可以选择再尝试、看提示、换一道同档新题或结束本任务。',
    hint: '算式中有括号时，先算括号内的部分。你可以随时停止。',
  },
  M04: {
    title: '自选学习资源分配',
    description: '学习代码和词语的配对，先完成前测。前测提交后可以查看反馈。一次由你选择要重学的配对，另一次由系统指定。重学后完成后测。',
    hint: '练习选择 2 项，正式任务每轮重学 6 项。开始重学后关闭前测反馈。',
  },
  M03: {
    title: '学习判断与信心校准',
    description: '先学习代码和词语的配对，再看到代码时判断自己答对的可能。完成所有判断后，从四个词语中选择原来的配对。',
    hint: '0%、25%、50%、75%、100% 表示你认为这题答对的可能。0% 表示认为不会答对，100% 表示认为一定会答对。',
  },
}

export function LearningExperimentGuide({ task, start, disabled }: {
  task: keyof typeof intros; start: () => void; disabled?: boolean
}) {
  return <CognitiveTaskStartContext.Provider value={{ taskIdentity: { testType: learningTestType(task), engineVersion: '1.0.0' } }}>
    <CognitiveTaskIntro {...intros[task]} onAction={start} disabled={disabled}
      actionLabel={task === 'M01' || task === 'M02' ? '查看示范' : '开始练习'} />
  </CognitiveTaskStartContext.Provider>
}

type StepProps = {
  view: LearningExperimentView
  disabled: boolean
  send: (action: LearningExperimentAction) => void
  answerDetail?: RestudyAnswerDetail | null
}

function AnswerChoices<T extends string | number>({ content, options, submit, skip, disabled }: {
  content: string
  options: readonly { id: T; value: string | number }[]
  submit: (picked: T) => void
  skip: () => void
  disabled: boolean
}) {
  const [selected, setSelected] = useState<T | null>(null)
  return (
    <>
      <h2 className="cognitive-task-title">{content}</h2>
      <div role="group" aria-label="可选答案" className="block-task__options">
        {options.map(option => <CognitiveResponseButton key={option.id} selected={selected === option.id}
          disabled={disabled} onClick={() => setSelected(option.id)}>{option.value}</CognitiveResponseButton>)}
      </div>
      <ProductButton disabled={disabled || selected === null} onClick={() => selected !== null && submit(selected)}>确认</ProductButton>
      <button type="button" className="btn-secondary" disabled={disabled} onClick={skip}>跳过</button>
    </>
  )
}

function timedAction(view: LearningExperimentView): { delay: number; action: LearningExperimentAction } | null {
  if (view.phase === 'study') return { delay: view.stimulus.durationMs, action: { kind: 'next' } }
  if (view.phase === 'rest') return { delay: view.durationMs, action: { kind: 'next' } }
  if (view.phase === 'recognition') return { delay: view.stimulus.timeoutMs, action: { kind: 'recognize', option: null } }
  if ('timeoutMs' in view && view.timeoutMs !== null)
    return { delay: view.timeoutMs, action: { kind: 'answer', option: null, reason: 'OMISSION_TIMEOUT' } }
  return null
}

function focusAction(view: LearningExperimentView): LearningExperimentAction | null {
  if (view.phase === 'study' || view.phase === 'judgment' || view.phase === 'recognition'
    || view.phase === 'restudyPretest' || view.phase === 'restudyPosttest') return { kind: 'focusLoss' }
  if (arithmeticPhases.includes(view.phase) && view.phase !== 'demo') return { kind: 'answer', option: null, reason: 'FOCUS_LOSS' }
  return null
}

function Pretest({ view, disabled, send }: StepProps & { view: Extract<LearningExperimentView, { phase: 'restudyPretest' }> }) {
  const [level, setLevel] = useState<Confidence | null>(null)
  return <>
    <fieldset disabled={disabled}>
      <legend>你认为这题答对的可能有多大？</legend>
      <div className="block-task__options">{view.confidenceLevels.map(value => <CognitiveResponseButton
        key={value} selected={level === value} onClick={() => setLevel(value)}>{value}%</CognitiveResponseButton>)}</div>
    </fieldset>
    <AnswerChoices content={view.stimulus.cue + ' · 选择原来的配对词语'} options={view.stimulus.options} disabled={disabled}
      submit={option => send({ kind: 'pretest', option, level })}
      skip={() => send({ kind: 'pretest', option: null, level })} />
  </>
}

function Feedback({ view, disabled, send, answerDetail }: StepProps & { view: Extract<LearningExperimentView, { phase: 'restudyFeedback' }> }) {
  const [selected, setSelected] = useState<string[]>([])
  const self = view.condition === 'selected'
  return <>
    <h2>前测反馈</h2>
    <p>{self ? '选择 ' + view.studyCount + ' 项重学' : '系统已指定本轮重学项目'}。开始重学后关闭反馈。</p>
    <ul aria-label="前测项目">
      {view.rows.map(row => <li key={row.id} className="block-task__options">
        <span>{row.cue} · {outcomes[row.status]}</span>
        <button type="button" disabled={disabled} className="btn-secondary"
          onClick={() => send({ kind: 'reveal', itemId: row.id })}>查看 {row.cue} 的答案</button>
        {self ? <label><input type="checkbox" checked={selected.includes(row.id)}
          disabled={disabled || (!selected.includes(row.id) && selected.length >= view.studyCount)}
          onChange={event => setSelected(current => event.target.checked ? [...current, row.id] : current.filter(id => id !== row.id))} />
          选 {row.cue} 重学</label> : null}
      </li>)}
    </ul>
    {answerDetail ? <p role="status">{answerDetail.cue} · 你的选择 {answerDetail.selectedText ?? '未作答'} · 正确选项 {answerDetail.correctText}</p> : null}
    <ProductButton disabled={disabled || (self && selected.length !== view.studyCount)}
      onClick={() => send(self ? { kind: 'restudy', items: selected } : { kind: 'restudy' })}>开始重学</ProductButton>
  </>
}

function ProbabilityReview({ send, disabled }: Pick<StepProps, 'send' | 'disabled'>) {
  const [zero, setZero] = useState<'will' | 'willNot' | ''>('')
  const [hundred, setHundred] = useState<'will' | 'willNot' | ''>('')
  return <fieldset disabled={disabled}>
    <legend>确认概率的意思</legend>
    <label>0% 表示<select value={zero} onChange={event => setZero(event.target.value as typeof zero)}>
      <option value="">请选择</option><option value="willNot">认为不会答对</option><option value="will">认为一定会答对</option>
    </select></label>
    <label>100% 表示<select value={hundred} onChange={event => setHundred(event.target.value as typeof hundred)}>
      <option value="">请选择</option><option value="will">认为一定会答对</option><option value="willNot">认为不会答对</option>
    </select></label>
    <ProductButton disabled={!zero || !hundred || disabled}
      onClick={() => zero && hundred && send({ kind: 'confirmProbability', zero, hundred })}>确认</ProductButton>
  </fieldset>
}

function StepContents({ view, disabled, send, answerDetail }: StepProps) {
  if (view.phase === 'restudyPretest') return <Pretest view={view} disabled={disabled} send={send} />
  if (view.phase === 'restudyPosttest') return <AnswerChoices content={view.stimulus.cue + ' · 选择原来的配对词语'}
    options={view.stimulus.options} disabled={disabled} submit={option => send({ kind: 'posttest', option })}
    skip={() => send({ kind: 'posttest', option: null })} />
  if (view.phase === 'restudyFeedback') return <Feedback view={view} disabled={disabled} send={send} answerDetail={answerDetail} />
  if (view.phase === 'demo') {
    const shown = view.stimulus.options.find(option => option.id === view.demonstrationOption)?.value
    return <><h2>示范</h2><p className="block-task__stimulus">{view.stimulus.stem}</p><p>答案是 {shown}</p>
      <ProductButton disabled={disabled} onClick={() => send({ kind: 'next' })}>继续</ProductButton></>
  }
  if ('timeoutMs' in view) {
    return <>
      {view.hint ? <CognitiveHint>{view.hint}</CognitiveHint> : null}
      <AnswerChoices content={view.stimulus.stem} options={view.stimulus.options} disabled={disabled}
        submit={picked => send({ kind: 'answer', option: picked })}
        skip={() => send({ kind: 'answer', option: null, reason: 'SKIPPED' })} />
    </>
  }
  if (view.phase === 'chooseDifficulty') {
    return <><h2>选择本轮难度</h2><div role="group" aria-label="难度和点数" className="block-task__options">
      {view.offers.map(offer => <CognitiveResponseButton key={offer.choice} disabled={disabled}
        onClick={() => send({ kind: 'chooseDifficulty', choice: offer.choice })}>
        {difficultyNames[offer.difficulty]} · {offer.points} 点
      </CognitiveResponseButton>)}
    </div><button className="btn-secondary" type="button" disabled={disabled}
      onClick={() => send({ kind: 'chooseDifficulty', choice: null })}>跳过本轮</button></>
  }
  if (view.phase === 'afterInitial') {
    return <><h2>{view.feedback ?? '本题未作答'}</h2><div role="group" aria-label="下一步" className="block-task__options">
      {view.choices.map(choice => <CognitiveResponseButton key={choice} disabled={disabled}
        onClick={() => send(choice === 'next' ? { kind: 'next' }
          : choice === 'end' && !view.choices.includes('retry') ? { kind: 'stop' } : { kind: 'chooseResponse', choice })}>
        {choices[choice]}
      </CognitiveResponseButton>)}
    </div></>
  }
  if (view.phase === 'study') {
    return <><h2>学习配对</h2><p className="block-task__stimulus">{view.stimulus.cue} · {view.stimulus.word}</p></>
  }
  if (view.phase === 'rest') return <h2>稍作休息</h2>
  if (view.phase === 'judgment') {
    return <AnswerChoices content={view.stimulus.cue + ' · 你答对的可能有多大？'} disabled={disabled}
      options={view.stimulus.confidenceLevels.map(level => ({ id: level, value: level + '%' }))}
      submit={picked => send({ kind: 'judge', level: picked })}
      skip={() => send({ kind: 'judge', level: null })} />
  }
  if (view.phase === 'recognition') {
    return <AnswerChoices content={view.stimulus.cue + ' · 选择原来的配对词语'} disabled={disabled}
      options={view.stimulus.options} submit={picked => send({ kind: 'recognize', option: picked })}
      skip={() => send({ kind: 'recognize', option: null })} />
  }
  return <>
    <h2>{'outcome' in view ? outcomes[view.outcome] : '练习回顾'}</h2>
    {view.phase === 'executionReview' && view.points !== null ? <p>本题获得 {view.points} 点</p> : null}
    {'completedPracticeItems' in view ? <p>你完成了 {view.completedPracticeItems} / 4 题的判断和识别。</p> : null}
    {'checkProbability' in view && view.checkProbability
      ? <ProbabilityReview send={send} disabled={disabled} />
      : <ProductButton disabled={disabled} onClick={() => send({ kind: 'next' })}>继续</ProductButton>}
  </>
}

export function LearningExperimentStep(props: StepProps & { revision: number }) {
  return <StepBody key={props.revision} view={props.view} disabled={props.disabled} send={props.send} answerDetail={props.answerDetail} />
}

function StepBody({ view, disabled, send, answerDetail }: StepProps) {
  const [locked, setLocked] = useState(false)
  const sent = useRef(false)
  const callback = useRef(send)
  callback.current = send
  const commit = useCallback((action: LearningExperimentAction) => {
    if (sent.current) return
    if (action.kind === 'reveal') {
      callback.current(action)
      return
    }
    sent.current = true
    setLocked(true)
    callback.current(action)
  }, [])

  useEffect(() => {
    const scheduled = timedAction(view)
    const timer = scheduled ? window.setTimeout(() => commit(scheduled.action), scheduled.delay) : undefined
    const focus = focusAction(view)
    const loseFocus = () => {
      if (focus) commit(focus)
    }
    const onVisibility = () => {
      if (document.hidden) loseFocus()
    }
    window.addEventListener('blur', loseFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('blur', loseFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [commit, view])

  return (
    <CognitiveTaskPanel ariaLabel="当前任务步骤">
      <button type="button" className="btn-secondary" disabled={locked || disabled} onClick={() => commit({ kind: 'stop' })}>保存并结束</button>
      {locked ? <p role="status">正在保存本步骤</p> : <StepContents view={view} disabled={disabled} send={commit} answerDetail={answerDetail} />}
    </CognitiveTaskPanel>
  )
}
