import React, { useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveTaskIntro, CognitiveTaskExample, CognitiveTaskPanel } from '../shared/CognitiveTaskPresentation'
import { practices, gradeNames } from './bank'
import {
  bankVersion,
  configVersionFor,
  formalOrder,
  makeConfig,
  type Background,
  type ErrorKind,
  type OralConfig,
  type Outcome,
  type RawOralTrial,
} from './protocol'
import './oral.css'

const outcomes: Record<Outcome, string> = {
  correct: '首次读对',
  self_corrected: '自行改对',
  error: '明确读错',
  no_response: '明确未答',
  uncertain: '无法可靠判定',
}
const errors: Record<ErrorKind, string> = {
  syllable_or_word: '读成其他音节或词语',
  tone: '声调明确有误',
  partial: '只读出部分词语',
  other: '其他可确定的错读',
}
type Screen = 'intro' | 'background' | 'ready' | 'card' | 'covered' | 'record' | 'saving' | 'retry' | 'finished'
function OralSession({
  taskContext,
  trialIndex,
  onTrialComplete,
  onTaskComplete,
  config,
}: CognitiveTaskProps & { config: OralConfig }) {
  const order = useMemo(() => formalOrder(config, taskContext.randomSeed), [config, taskContext.randomSeed])
  const [initialIndex] = useState(trialIndex),
    [screen, setScreen] = useState<Screen>('intro')
  const [practice, setPractice] = useState(true),
    [index, setIndex] = useState(0)
  const [exposure, setExposure] = useState<Background['mandarinExposure'] | ''>(''),
    [prior, setPrior] = useState<Background['priorForm'] | ''>('')
  const [outcome, setOutcome] = useState<Outcome | null>(null),
    [reading, setReading] = useState<number | null>(null),
    [errorKind, setErrorKind] = useState<ErrorKind | null>(null)
  const pending = useRef<RawOralTrial | null>(null),
    busy = useRef(false),
    accepted = useRef(false)
  const deck = practice ? practices[config.gradeBand] : order
  const card = deck[index]
  const correct = outcome === 'correct' || outcome === 'self_corrected'
  function showCard() {
    setOutcome(null)
    setReading(null)
    setErrorKind(null)
    setScreen('card')
  }
  function advance() {
    if (index + 1 < deck.length) {
      setIndex(index + 1)
      setScreen('ready')
    } else if (practice) {
      setPractice(false)
      setIndex(0)
      setScreen('ready')
    } else setScreen('finished')
  }
  async function save() {
    if (busy.current || !pending.current) return
    busy.current = true
    setScreen('saving')
    try {
      if (!accepted.current) {
        if ((await onTrialComplete(structuredClone(pending.current))) === false) throw Error('保存未确认')
        accepted.current = true
      }
      if (index + 1 === order.length) await onTaskComplete?.()
      pending.current = null
      accepted.current = false
      advance()
    } catch {
      setScreen('retry')
    } finally {
      busy.current = false
    }
  }
  function confirm() {
    if (!outcome || !exposure || !prior || (correct && reading === null) || (outcome === 'error' && !errorKind))
      return
    if (practice) {
      advance()
      return
    }
    pending.current = {
      phase: 'test',
      itemId: card.id,
      gradeBand: config.gradeBand,
      form: config.form,
      bankVersion,
      outcome,
      acceptedReading: correct ? reading : null,
      errorKind: outcome === 'error' ? errorKind : null,
      background: { mandarinExposure: exposure, priorForm: prior },
    }
    void save()
  }
  if (initialIndex !== 0) return <p role="alert">已呈现的字卡无法重建，请由主试重新安排本次施测。</p>
  if (screen === 'intro')
    return (
      <CognitiveTaskIntro
        title="分年级汉字字词认读"
        actionLabel="主试填写施测背景"
        onAction={() => setScreen('background')}
        description={
          <>
            <p>
              本环节由分配到本任务的教师和学生在同一房间完成。教师保管设备，学生只看字卡、读出声。教室内应安静，关闭投屏和镜像。这次不录音。
            </p>
            <p>
              对学生说：「请把看到的字或词读出来。可以慢慢读，想改可以自己改。不会读，可以跟我说。」不要示范正式字词、提示拼音、纠正读音或催答。
            </p>
          </>
        }
        example={
          <CognitiveTaskExample
            steps={[
              { label: '学生看字卡', value: '云' },
              { label: '学生朗读', value: '说出读音' },
              { label: '老师收回屏幕', value: '再核对读音' },
            ]}
            result="老师听清并等学生读完，收回字卡后独自记录。"
          />
        }
        hint="先做两张练习。正式字卡没有时限。仅在学生明确表示不会或放弃时记未答；听不清、口音难以区分或有人提示，记为无法可靠判定。"
      />
    )
  return (
    <CognitiveTaskPanel ariaLabel="现场汉字认读" className="oral-reading">
      <div
        onClickCapture={(e) => {
          if (taskContext.requiredInput === 'KEYBOARD' && e.detail > 0) {
            e.preventDefault()
            e.stopPropagation()
          }
        }}
      >
        {screen === 'background' && (
          <>
            <h2>主试填写施测背景</h2>
            <p>
              {gradeNames[config.gradeBand]} · {config.form}卷。请核对所分配年级和材料。询问背景时勿出示字表。
            </p>
            <label>
              学生日常接触普通话的情况
              <select
                value={exposure}
                onChange={(e) => setExposure(e.target.value as Background['mandarinExposure'])}
              >
                <option value="">请选择</option>
                <option value="regular">经常接触</option>
                <option value="occasional">偶尔接触</option>
                <option value="unknown">不清楚</option>
              </select>
            </label>
            <label>
              此前是否接触过本卷材料
              <select value={prior} onChange={(e) => setPrior(e.target.value as Background['priorForm'])}>
                <option value="">请选择</option>
                <option value="first">据了解是第一次</option>
                <option value="seen">接触过本卷</option>
                <option value="unknown">不清楚</option>
              </select>
            </label>
            <button type="button" disabled={!exposure || !prior} onClick={() => setScreen('ready')}>
              进入练习准备
            </button>
          </>
        )}
        {screen === 'ready' && (
          <>
            <h2>
              {practice ? '练习' : '正式'}字卡 {index + 1} / {deck.length}
            </h2>
            <p>先把屏幕转向学生，再出示。学生只需朗读，由主试操作设备。</p>
            {!practice && index === 0 && (
              <button
                type="button"
                onClick={() => {
                  setPractice(true)
                  setIndex(0)
                }}
              >
                再练两张
              </button>
            )}
            <button type="button" onClick={showCard}>
              出示字卡
            </button>
          </>
        )}
        {screen === 'card' && (
          <div className="oral-reading__card">
            <span aria-label={'字卡 ' + card.text} lang="zh-CN">
              {card.text}
            </span>
            <button type="button" onClick={() => setScreen('covered')}>
              收回字卡
            </button>
          </div>
        )}
        {screen === 'covered' && (
          <>
            <h2>字卡已收回</h2>
            <p>请将屏幕转向主试，确认学生看不到评分选项。</p>
            <button type="button" onClick={() => setScreen('record')}>
              仅主试查看记录页
            </button>
          </>
        )}
        {screen === 'record' && (
          <>
            <h2>{practice ? '练习记录' : '主试记录'}</h2>
            <p>
              字卡「{card.text}」接受的普通话读音为 {card.readings.join(' 或 ')}
              。词语须完整读出。正常连读和列出的变调均可接受。
            </p>
            <p>先错后在收卡前无提示改对，记自行改对。口音变体拿不准、环境干扰或主试提示时，记无法可靠判定。</p>
            <fieldset>
              <legend>现场观察</legend>
              {(Object.keys(outcomes) as Outcome[]).map((key) => (
                <button
                  type="button"
                  aria-pressed={outcome === key}
                  key={key}
                  onClick={() => {
                    setOutcome(key)
                    setReading(card.readings.length === 1 ? 0 : null)
                    setErrorKind(null)
                  }}
                >
                  {outcomes[key]}
                </button>
              ))}
            </fieldset>
            {correct && card.readings.length > 1 && (
              <fieldset>
                <legend>实际听到的读法</legend>
                {card.readings.map((value, i) => (
                  <button key={value} type="button" aria-pressed={reading === i} onClick={() => setReading(i)}>
                    {value}
                  </button>
                ))}
              </fieldset>
            )}
            {outcome === 'error' && (
              <fieldset>
                <legend>错读类型</legend>
                {(Object.keys(errors) as ErrorKind[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={errorKind === key}
                    onClick={() => setErrorKind(key)}
                  >
                    {errors[key]}
                  </button>
                ))}
              </fieldset>
            )}
            <button
              type="button"
              onClick={confirm}
              disabled={!outcome || (correct && reading === null) || (outcome === 'error' && !errorKind)}
            >
              确认本张记录
            </button>
          </>
        )}
        {screen === 'saving' && <p role="status">正在保存主试记录…</p>}
        {screen === 'retry' && (
          <>
            <p role="alert">保存未确认，已保留本张记录。</p>
            <button onClick={() => void save()} type="button">
              重试保存
            </button>
          </>
        )}
        {screen === 'finished' && <p role="status">本次认读记录已保存。</p>}
      </div>
    </CognitiveTaskPanel>
  )
}
export function OralReadingTask(props: CognitiveTaskProps) {
  if (props.taskContext.examinerAdministration !== 'TEACHER_OBSERVED_STUDENT')
    return <p role="alert">此项需由分配到该学生的教师在学校观察任务中操作。</p>
  const { config: v, configVersion, randomSeed } = props.taskContext
  if (
    !Object.prototype.hasOwnProperty.call(gradeNames, String(v.gradeBand)) ||
    !['A', 'B'].includes(String(v.form)) ||
    !['experience', 'standard', 'research'].includes(String(v.profile))
  )
    return <p role="alert">认读材料版本无效。</p>
  const c = v as OralConfig,
    expected = makeConfig(c.gradeBand, c.form, c.profile)
  if (
    configVersion !== configVersionFor(c.gradeBand, c.form) ||
    !randomSeed ||
    c.bankVersion !== bankVersion ||
    c.totalTrials !== expected.totalTrials ||
    c.report?.reportVersion !== '3.0.0' ||
    c.report.referenceMode !== 'none'
  )
    return <p role="alert">认读配置与冻结的字表不符。</p>
  return <OralSession {...props} config={c} />
}
