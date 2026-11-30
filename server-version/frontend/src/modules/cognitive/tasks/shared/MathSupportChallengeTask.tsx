import type { LearningStepResponse } from './LearningExperimentTask'
import type { MathChallengeView } from './math-challenge-types'
import { useMathSupportLearning, type MathSupportLearningProps } from './useMathSupportLearning'

const accepts = (view: LearningStepResponse['view']): view is MathChallengeView =>
  view?.phase === 'mathChallengeItem' || view?.phase === 'mathChallengeOffer' || view?.phase === 'mathChallengeControl'
const itemStep = { practice: '练习', calibration: '前面的小练习', execute: '已选练习' }

export function MathSupportChallengeTask(props: MathSupportLearningProps) {
  const { view, waiting, failed, choice, setChoice, send, commit } = useMathSupportLearning(props, accepts)
  return <fieldset className="space-y-4" disabled={waiting}>
    {failed && <div role="alert" className="space-y-2">
      <p>进度暂未读回。</p>
      <button type="button" className="btn-secondary min-h-11" onClick={() => void send({ type: 'refresh' })}>刷新当前进度</button>
    </div>}
    {!view && <>
      <p>先做一组小练习，之后可以选择想做的数学题。答对获得活动中的虚拟点数。</p>
      <button type="button" className="btn-primary min-h-11" onClick={() => void send({ type: 'start' })}>进入活动</button>
    </>}
    {view?.phase === 'mathChallengeItem' && <>
      <legend className="text-sm text-slate-600">{itemStep[view.step]} {view.index} / {view.count}</legend>
      <p className="text-lg font-medium">{view.item.prompt}</p>
      <div role="group" aria-label="本题选项" className="grid gap-2">
        {view.item.choices.map(option => <button key={option.key} type="button"
          className="btn-secondary min-h-11 w-full text-left aria-pressed:border-teal-700 aria-pressed:bg-teal-50"
          aria-pressed={choice === option.key} onClick={() => setChoice(option.key)}>{option.text}</button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary min-h-11" disabled={!choice}
          onClick={() => choice && commit({ kind: 'answer', itemId: view.item.itemId, optionKey: choice })}>确认本题</button>
        <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'skip', itemId: view.item.itemId })}>跳过本题</button>
      </div>
    </>}
    {view?.phase === 'mathChallengeOffer' && <>
      <legend className="text-sm text-slate-600">选择练习 {view.round} / {view.count}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {view.choices.map(option => <button key={option.side} type="button" className="btn-secondary min-h-11 space-y-1 p-3 text-left"
          onClick={() => commit({ kind: 'chooseOffer', round: view.round, side: option.side })}>
          <span className="block font-semibold">{option.label}</span>
          <span className="block">运算示意 {option.tier} 级 · 最长 {option.maxSeconds} 秒</span>
          <span className="block">答对可得 {option.points} 点</span>
        </button>)}
      </div>
      {view.promptIdle && <div role="status">
        <p>要继续考虑，还是跳过这轮？</p>
        <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'considerOffer' })}>继续考虑</button>
      </div>}
      <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'skipOffer' })}>跳过这轮</button>
    </>}
    {view?.phase === 'mathChallengeControl' && <div className="space-y-3">
      {view.message && <p role="status">{view.message}</p>}
      {view.feedback && <p role="status">{view.feedback.correct === null ? '这一轮先结束。'
        : view.feedback.correct ? '这题答对了，获得 ' + view.feedback.points + ' 点。' : '这题未答对，本轮获得 0 点。'}</p>}
      {view.step === 'instructions' && <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'practice' })}>开始练习</button>}
      {['practiceFeedback', 'calibrationComplete', 'executionFeedback'].includes(view.step) &&
        <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'next' })}>继续</button>}
      {view.step === 'practiceReview' && <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'beginFormal' })}>开始小练习</button>
        {view.canRetry
          ? <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'repeatPractice' })}>再练习一次</button>
          : <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'cannotContinue' })}>这次先不做</button>}
      </div>}
      {view.step === 'paused' && <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'resume' })}>继续作答</button>}
    </div>}
    {view && <div className="flex flex-wrap gap-2">
      {(view.phase !== 'mathChallengeControl' || view.step !== 'paused') &&
        <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'pause' })}>休息一下</button>}
      <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'stop' })}>结束本活动</button>
    </div>}
  </fieldset>
}
