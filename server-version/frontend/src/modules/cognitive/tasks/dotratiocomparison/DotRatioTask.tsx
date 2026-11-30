import { useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveTaskIntro, CognitiveTaskPanel } from '../shared/CognitiveTaskPresentation'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import { dotConfig, dotPlan, practicePlan } from './protocol'
import { DotTrial, type DotObservation } from './DotTrial'
import './dots.css'
type View =
  | 'intro'
  | 'practice'
  | 'feedback'
  | 'result'
  | 'formal'
  | 'rest'
  | 'stop'
  | 'saving'
  | 'retry'
  | 'final-retry'
  | 'finish'
export function DotRatioTask({
  taskContext: t,
  trialIndex,
  onTrialComplete,
  onTaskComplete,
}: CognitiveTaskProps) {
  const c = t.config,
    total = Number(c.totalTrials)
  const plan = useMemo(
    () => (t.randomSeed && [24, 48, 72].includes(total) ? dotPlan(t.randomSeed, total) : []),
    [t.randomSeed, total],
  )
  const [initial] = useState(trialIndex),
    [view, setView] = useState<View>('intro'),
    [round, setRound] = useState(0),
    [index, setIndex] = useState(0),
    [hits, setHits] = useState(0),
    [feedback, setFeedback] = useState(''),
    [lost, setLost] = useState(false)
  const practice = useMemo(() => practicePlan(t.randomSeed, round), [t.randomSeed, round])
  const busy = useRef(false),
    pending = useRef<{ index: number; r: DotObservation } | null>(null)
  if (
    !plan.length ||
    initial !== 0 ||
    t.testType !== 'dotratiocomparison' ||
    t.engineVersion !== '1.0.0' ||
    t.scoringVersion !== '1.0.0' ||
    t.configVersion !== '1.0.0' ||
    c.presentationMs !== dotConfig.presentationMs ||
    c.fixationMs !== dotConfig.fixationMs ||
    c.responseWindowMs !== dotConfig.responseWindowMs ||
    c.bankVersion !== dotConfig.bankVersion
  )
    return <p role="alert">点阵设置与冻结协议不符，请联系施测者。</p>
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
    const p = pending.current
    if (!p || busy.current) return
    busy.current = true
    setView('saving')
    try {
      if ((await onTrialComplete({ ...p.r })) === false) {
        setView('retry')
        return
      }
      pending.current = null
      setLost(p.r.interrupted)
      if (p.index + 1 >= total) await finish()
      else setView(p.r.interrupted || (p.index + 1) % 6 === 0 ? 'rest' : 'formal')
    } catch {
      setView('retry')
    } finally {
      busy.current = false
    }
  }
  if (view === 'intro')
    return (
      <CognitiveTaskIntro
        title="双点阵数量比辨别"
        description={
          <>
            <p>
              先看中央十字。左右两组点会一闪而过。等点消失，再选刚才点数更多的一边。判断的是个数，点可能又大又疏，也可能又小又密。
            </p>
            <p>先练4题，至少答对3题再正式开始。练习显示约半秒，正式显示约四分之一秒，消失后有4秒作答。</p>
          </>
        }
        example={<p>假如左边有许多小豆子，右边只有几颗大豆子，应选数量更多的左边。</p>}
        hint={
          <>
            <p>
              {t.requiredInput === 'KEYBOARD' ? '本次使用键盘。' : '可以点选按钮或用键盘。'}F 选左，J
              选右。十字和点出现时都先等一等。共{total}
              题，每6题可休息。请保持页面可见、不要改变窗口大小。如果看不清两组点，请告诉施测者。
            </p>
          </>
        }
        onAction={() => setView('practice')}
      />
    )
  if ((view === 'formal' && plan[trialIndex]) || view === 'practice') {
    const isPractice = view === 'practice',
      s = isPractice ? practice[index] : plan[trialIndex]
    return (
      <CognitiveFocusStage
        ariaLabel={isPractice ? '点阵练习' : '点阵正式作答'}
        progress={{ completed: isPractice ? index : trialIndex, total: isPractice ? 4 : total }}
      >
        <DotTrial
          key={(isPractice ? 'p' + round : 'f') + s.id}
          s={s}
          practice={isPractice}
          keyboardOnly={t.requiredInput === 'KEYBOARD'}
          finish={(r) => {
            if (!isPractice) {
              pending.current = { index: trialIndex, r }
              void save()
              return
            }
            const timing =
              r.presentedAtMs !== null &&
              r.hiddenAtMs !== null &&
              Math.abs(r.hiddenAtMs - r.presentedAtMs - 550) <= 80 &&
              r.maxFrameGapMs <= 80
            const ok = !r.premature && !r.interrupted && timing && r.response === s.moreSide
            setHits((n) => n + Number(ok))
            setFeedback(
              (ok
                ? '选对了。'
                : r.interrupted
                  ? '刚才切换了窗口。'
                  : r.premature
                    ? '你按得早了，等点消失再选。'
                    : !timing
                      ? '这题的显示不稳定，请检查设备。'
                      : r.response === null
                        ? '这次没有及时选择。'
                        : '再想一想两边的数量。') +
                '左边有' +
                s.left.length +
                '个点，右边有' +
                s.right.length +
                '个点。',
            )
            setView('feedback')
          }}
        />
      </CognitiveFocusStage>
    )
  }
  return (
    <CognitiveTaskPanel ariaLabel="点阵提示">
      <div className="dot-ratio-notice">
        {view === 'feedback' && (
          <>
            <h2>练习反馈</h2>
            <p>{feedback}</p>
            <button
              className="btn-primary"
              onClick={() => {
                if (index === 3) setView('result')
                else {
                  setIndex(index + 1)
                  setView('practice')
                }
              }}
            >
              {index === 3 ? '查看练习结果' : '继续练习'}
            </button>
          </>
        )}
        {view === 'result' && (
          <>
            <h2>练习答对 {hits} / 4 题</h2>
            <p>{hits >= 3 ? '准备好后开始，正式题不提示对错。' : '先看中央，等点消失再判断数量。'}</p>
            <button
              className="btn-primary"
              onClick={() => {
                if (hits >= 3) setView('formal')
                else if (round >= 2) setView('stop')
                else {
                  setRound(round + 1)
                  setIndex(0)
                  setHits(0)
                  setView('practice')
                }
              }}
            >
              {hits >= 3 ? '开始正式测验' : round >= 2 ? '结束练习' : '再练一轮'}
            </button>
          </>
        )}
        {view === 'rest' && (
          <>
            <p>
              已完成 {trialIndex} / {total} 题。{lost ? '上一题因显示或窗口中断，已排除。' : ''}
              可以休息，准备好后继续。
            </p>
            <button className="btn-primary" onClick={() => setView('formal')}>
              继续正式测验
            </button>
          </>
        )}
        {view === 'stop' && <p>本次停在练习阶段，请和施测者确认规则和屏幕条件。</p>}
        {view === 'finish' && <p>作答已保存。</p>}
        {view === 'saving' && <p role="status">正在保存作答。</p>}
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
