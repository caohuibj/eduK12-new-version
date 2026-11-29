import { useMemo } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { ReasoningStoryRunner, type Story } from '../shared/ReasoningStoryRunner'
import '../shared/reasoning-story.css'
import content from './stories.json'
import { bankVersion, gradeBands, isBand, itemOrder, profileCounts } from './protocol'
const stories = new Map<string, Story>(content.items.map((item) => [item.id, item]))
export function CausalControlsTask(props: CognitiveTaskProps) {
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
    t.testType !== 'causalcontrols' ||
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
        title: '控制变量与因果证据判断',
        grade: gradeBands[band].label,
        description:
          '这些是假设的实验，请按题目给出的条件和记录作答。每个情境先选能公平比较的两组。下一问会给你一份独立的实验记录，请按那份记录判断，自己上一问选了什么不会改变它。',
        example: '例如，想比较两种纸哪一种吸水多，可以取一样大的两张纸，在同样的条件下只换纸的种类。',
        hideStory: false,
        practice: content.practice,
        formal,
      }}
    />
  )
}
