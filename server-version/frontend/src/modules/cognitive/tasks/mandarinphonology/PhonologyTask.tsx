import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveTaskIntro } from '../shared/CognitiveTaskPresentation'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import { answerFor, formalItems, practiceItems } from './protocol'
import { PhonologyItem, type Observation } from './PhonologyItem'
import { clipUrl } from './clips'
import guides from './guides.json'
import type { Condition } from './protocol'
import './phonology.css'

type View =
  | 'intro'
  | 'practice'
  | 'feedback'
  | 'formal'
  | 'saving'
  | 'retry'
  | 'paused'
  | 'blocked'
  | 'final'
  | 'final-retry'
function PracticeExplanation({ condition }: { condition: Condition }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [status, setStatus] = useState<'idle' | 'playing' | 'error'>('idle')
  useEffect(() => {
    const instance = audio.current
    return () => instance?.pause()
  }, [])
  function play() {
    const current = audio.current
    if (!current) return
    setStatus('playing')
    try {
      current.currentTime = 0
      void current.play().catch(() => setStatus('error'))
    } catch {
      setStatus('error')
    }
  }
  return (
    <div>
      <p>{guides[condition].feedback}</p>
      <audio
        preload="none"
        ref={audio}
        src={clipUrl('feedback-' + condition)}
        onEnded={() => setStatus('idle')}
        onError={() => setStatus('error')}
      />
      <button type="button" className="btn-secondary" onClick={play}>
        {status === 'playing' ? '重听讲解' : '听练习讲解'}
      </button>
      {status === 'error' && <p role="alert">讲解未能播放，可以重试，或请老师读上面的说明。</p>}
    </div>
  )
}
export function PhonologyTask({
  taskContext,
  trialIndex,
  onTrialComplete,
  onTaskComplete,
}: CognitiveTaskProps) {
  const total = Number(taskContext.config.totalTrials)
  const items = useMemo(() => formalItems(taskContext.randomSeed, total), [taskContext.randomSeed, total])
  const [view, setView] = useState<View>('intro'),
    [practiceIndex, setPracticeIndex] = useState(0),
    [tries, setTries] = useState(0)
  const [passed, setPassed] = useState(false),
    [feedback, setFeedback] = useState('')
  const [homeSpeech, setHome] = useState('unspecified'),
    [pinyin, setPinyin] = useState('unspecified')
  const [check, setCheck] = useState<'idle' | 'playing' | 'ended' | 'confirmed' | 'error'>('idle')
  const setupAudio = useRef<HTMLAudioElement>(null)
  const checkToken = useRef(0)
  const pending = useRef<{ row: Observation & { homeSpeech: string; pinyin: string }; index: number } | null>(
    null,
  )
  const busy = useRef(false)
  const inIntro = view === 'intro'
  useEffect(() => {
    const media = setupAudio.current
    return () => {
      media?.pause()
    }
  }, [inIntro])
  useEffect(() => {
    if (!inIntro || check !== 'playing') return
    const timer = window.setTimeout(() => {
      checkToken.current++
      setupAudio.current?.pause()
      setCheck('error')
    }, 8000)
    return () => window.clearTimeout(timer)
  }, [check, inIntro])
  function checkSound() {
    const audio = setupAudio.current
    if (!audio) return
    const token = ++checkToken.current
    setCheck('playing')
    try {
      audio.currentTime = 0
      void audio.play().catch(() => {
        if (token === checkToken.current) setCheck('error')
      })
    } catch {
      setCheck('error')
    }
  }
  async function finalize() {
    setView('final')
    try {
      await onTaskComplete?.()
    } catch {
      setView('final-retry')
    }
  }
  async function persist() {
    const saved = pending.current
    if (!saved || busy.current) return
    busy.current = true
    setView('saving')
    try {
      if ((await onTrialComplete(saved.row)) === false) {
        setView('retry')
        return
      }
      pending.current = null
      if (saved.index + 1 === total) {
        await finalize()
        return
      }
      setView(saved.row.interrupted ? 'paused' : 'formal')
    } catch {
      setView('retry')
    } finally {
      busy.current = false
    }
  }
  const keyboardOnly = taskContext.requiredInput === 'KEYBOARD'
  if (view === 'intro')
    return (
      <CognitiveTaskIntro
        title="普通话音韵意识"
        disabled={check !== 'confirmed'}
        description={
          <p>
            每题会先告诉你「请听开头」「请听后面」或「请听声调」。停一下后，再听三个音节，选出与另外两个不同的一个。
          </p>
        }
        example={
          <section aria-label="试听与设备检查">
            <audio
              ref={setupAudio}
              preload="none"
              src={clipUrl('sound-check')}
              onEnded={() => setCheck('ended')}
              onError={() => setCheck('error')}
            />
            <p>请在安静处试听一个音节，将音量调到听得清又舒适。</p>
            <button
              type="button"
              className="btn-secondary"
              disabled={check === 'playing'}
              onClick={checkSound}
            >
              试听声音
            </button>
            {check === 'ended' && (
              <button type="button" className="btn-primary" onClick={() => setCheck('confirmed')}>
                听清楚了
              </button>
            )}
            {check === 'playing' && <p role="status">正在试听…</p>}
            {check === 'confirmed' && <p role="status">已确认声音清楚。</p>}
            {check === 'error' && <p role="alert">声音未能播放，请连接耳机或检查浏览器后再次试听。</p>}
          </section>
        }
        hint={
          <>
            <p>先做三道练习。正式共 {total} 题，每题可以重听一次。听不清可单独标记。</p>
            <div className="mandarin-background">
              <label>
                平时在家说什么话
                <select value={homeSpeech} onChange={(e) => setHome(e.target.value)}>
                  <option value="unspecified">不确定 / 不透露</option>
                  <option value="mandarin">主要说普通话</option>
                  <option value="mixed">普通话和其他语言或方言都说</option>
                  <option value="other">主要说其他语言或方言</option>
                </select>
              </label>
              <label>
                拼音学习经历
                <select value={pinyin} onChange={(e) => setPinyin(e.target.value)}>
                  <option value="unspecified">不确定 / 不透露</option>
                  <option value="not-yet">还没有开始学</option>
                  <option value="learning">正在学</option>
                  <option value="familiar">学过，比较熟悉</option>
                </select>
              </label>
            </div>
          </>
        }
        onAction={() => setView('practice')}
      />
    )
  if (view === 'blocked')
    return (
      <section className="card mandarin-task">
        <h3>正式测验尚未开始</h3>
        <p>请和老师一起确认是否听清声音、理解三种听法。</p>
      </section>
    )
  if (view === 'practice')
    return (
      <section className="card mandarin-task">
        <p>练习 · 第 {practiceIndex + 1} / 3 题</p>
        <PhonologyItem
          key={practiceIndex + '-' + tries}
          item={practiceItems[practiceIndex]}
          keyboardOnly={keyboardOnly}
          onDone={(r) => {
            const ok = r.response === answerFor(practiceItems[practiceIndex])
            setPassed(ok)
            setTries((x) => x + 1)
            const answer = ['第一个', '第二个', '第三个'][answerFor(practiceItems[practiceIndex]) - 1]
            setFeedback(
              ok
                ? '选对了。'
                : r.response === null
                  ? '这次没有听清，请调整音量再听一遍。'
                  : '这题不同的是' + answer + '音节。再听一遍，注意题目指定的特征。',
            )
            setView('feedback')
          }}
        />
      </section>
    )
  if (view === 'feedback')
    return (
      <section className="card mandarin-task">
        <h3>练习反馈</h3>
        <p>{feedback}</p>
        <PracticeExplanation condition={practiceItems[practiceIndex].condition} />
        {passed ? (
          <button
            className="btn-primary"
            onClick={() => {
              setTries(0)
              if (practiceIndex === 2) setView('formal')
              else {
                setPracticeIndex((n) => n + 1)
                setView('practice')
              }
            }}
          >
            {practiceIndex === 2 ? '开始正式测验' : '下一道练习'}
          </button>
        ) : (
          <button className="btn-secondary" onClick={() => setView(tries < 3 ? 'practice' : 'blocked')}>
            {tries < 3 ? '再练一次' : '结束练习'}
          </button>
        )}
      </section>
    )
  return (
    <CognitiveFocusStage ariaLabel="普通话音韵意识正式测验" progress={{ completed: trialIndex, total }}>
      <section className="card mandarin-task">
        {view === 'formal' && items[trialIndex] && (
          <>
            <p>
              第 {trialIndex + 1} / {total} 题
            </p>
            <PhonologyItem
              key={items[trialIndex].id}
              item={items[trialIndex]}
              keyboardOnly={keyboardOnly}
              onDone={(row) => {
                pending.current = { row: { ...row, homeSpeech, pinyin }, index: trialIndex }
                void persist()
              }}
            />
          </>
        )}
        {view === 'paused' && (
          <>
            <p>本题因为切换窗口或播放中断而结束。</p>
            <button className="btn-primary" onClick={() => setView('formal')}>
              继续测验
            </button>
          </>
        )}
        {view === 'saving' && <p>正在保存本题…</p>}
        {view === 'retry' && (
          <button className="btn-secondary" onClick={() => void persist()}>
            重试保存原回答
          </button>
        )}
        {view === 'final' && <p>正在生成报告…</p>}
        {view === 'final-retry' && (
          <button className="btn-secondary" onClick={() => void finalize()}>
            重试提交结果
          </button>
        )}
      </section>
    </CognitiveFocusStage>
  )
}
