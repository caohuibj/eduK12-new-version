import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import feedback from '../materials/feedback.json'

const textV1 = retainImmutableCanonicalValue({
  header: '本报告描述本次任务或回答，不是诊断、录取或能力定型。',
  insufficient: '观察不足',
  unassessed: '未评估',
  pendingReview: '待人工复核',
  noScreening: '本次未进行症状筛查，不能据此判断心理健康风险。',
  studentHelp: '如果你希望获得帮助，可以告诉学校负责支持的老师。',
  groupSupport: '检查任务安排与课间休息、增加低压力同伴参与途径。',
  parentActions: {
    G: '建议为孩子提供自主选择的拓展机会，不要求通过竞赛或提前学习证明潜能。询问孩子最想尝试哪个问题，而不是追问是否被评为资优。',
    M: '可以一起了解目前的任务难度与安排。',
    H: '可以与孩子一起梳理近期作息与学习安排，创造安心的交流时间。询问孩子希望得到什么帮助，不以分数评判其心理状态。学校可协作提供适当支持。',
  },
  teacherSupport: '为学生增加可选择的合作机会、明确可向谁求助、协商任务优先次序。',
  motivation: {
    cost: '你较多认同学习成本的描述；可共同调整任务安排、明确优先项。',
    expectancy: '你重视这门课，但对能否做好较少有把握；可和老师选一项能逐步完成的任务，观察具体进步。',
    avoidance: '你报告比较担心他人评价；可以尝试低压力的私人练习和具体反馈。',
    autonomy: '可一起讨论在任务、方法或顺序上能提供怎样的选择。',
    monitoring: '自评习惯与这次概率判断并不完全一致，可一起核对策略和任务体验',
    meaning: '可以和老师聊聊哪些学习活动与你的目标相关。',
  },
  feedback,
})

export type DevelopmentReportEdition = {
  identity: { key: string; version: string; digest: string }
  text: typeof textV1
}

export const developmentReportV1: DevelopmentReportEdition = retainImmutableCanonicalValue({
  identity: { key: 'eduK12-student-development', version: '1.0.0', digest: canonicalHash(textV1) },
  text: textV1,
})

// Authoring selects the current edition. Historical readers resolve the identity in their publication.
export const developmentReportIdentity = developmentReportV1.identity
export const developmentReportText = developmentReportV1.text
