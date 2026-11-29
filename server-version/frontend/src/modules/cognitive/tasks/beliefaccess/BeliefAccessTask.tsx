import { useMemo } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { ReasoningStoryRunner, type Story } from '../shared/ReasoningStoryRunner'
import '../shared/reasoning-story.css'
import content from './stories.json'
import { bankVersion, gradeBands, isBand, itemOrder, profileCounts } from './protocol'
const stories = new Map<string, Story>(content.items.map((item) => [item.id, item]))
export function BeliefAccessTask(props: CognitiveTaskProps) {
  const t = props.taskContext,
    c = t.config
  const band = c.band,
    total = Number(c.totalTrials)
  const formal = useMemo(
    () =>
      isBand(band) && t.randomSeed && Object.values(profileCounts).some((v) => v === total)
        ? itemOrder(band, total, t.randomSeed).map((id) => stories.get(id)!)
        : [],
    [band, total, t.randomSeed],
  )
  if (
    t.testType !== 'beliefaccess' ||
    t.engineVersion !== '1.0.0' ||
    t.scoringVersion !== '1.0.0' ||
    !isBand(band) ||
    gradeBands[band].version !== t.configVersion ||
    c.minimumGrade !== gradeBands[band].minimumGrade ||
    c.maximumGrade !== gradeBands[band].maximumGrade ||
    c.bankVersion !== bankVersion ||
    !formal.length ||
    formal.some((x) => !x)
  )
    return <p role="alert">冻结设置与情境材料不匹配，请联系施测者。</p>
  return (
    <ReasoningStoryRunner
      {...props}
      key={JSON.stringify([t.sessionId, t.attemptNo, t.configVersion, t.randomSeed])}
      setup={{
        title: '错误信念与知识可及性',
        grade: gradeBands[band].label,
        description:
          '先读一段短故事，再按顺序回答人物的看法、实际发生的事和人物的经历。回答时故事会收起。' +
          (band === 'upper' ? '有时请你站在一个人物的角度，推断他认为另一个人知道什么。' : ''),
        example:
          '例如，玲玲亲眼看见一张白纸，知道纸是什么颜色；只看见不透明的纸袋，还不能确定里面的纸是什么颜色。请只用故事告诉你的信息。',
        hideStory: true,
        practice: band === 'upper' ? content.upperPractice : content.practice,
        formal,
      }}
    />
  )
}
