import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'factrecall',
  taxonomy: {
    label: '一般事实线索回忆',
    primary: '06.03',
    secondary: [],
    aliases: ['一般知识', '语义记忆', '线索回忆', '知识提取', 'general knowledge recall'],
    rationale: '已学事实的自主线索提取。看到简短问题，想起答案时先按键，再写下事实词或数字。',
    metrics: ['recallAccuracy', 'medianRecallMs'],
    reviewedVersions: {
      '1.0.0/1.0.0': null,
    },
  },
  educationalPurpose: '看到简短问题，想起答案时先按键，再写下事实词或数字。',
  plainAbilityHint: '已学事实的自主线索提取',
  interactionFamily: 'typed_recall',
  rtSensitivity: 'moderate',
  fineMotorSensitivity: 'moderate',
  adminScientificNotes:
    '每次按冻结年级题库呈现一道原创问题。想起后自行标记，再输入短答案。服务端只按冻结可接受词表进行保守匹配；主动未答保留。',
  knownLimitations: [
    '开放答案词表可能遗漏合理表达。当前无法根据单题推断知识缺陷。',
    '小学一至六年级分三档，材料尚待目标年级认知访谈、等值及常模研究。识字、输入法能力和课程经历影响答题。',
  ],
  sourceNotes: [
    'Nelson 与 Narens，1980，Norms of 300 general-information questions。https://www.sciencedirect.com/science/article/pii/S0022537180902662',
  ],
  rightsProvenance: '本项目原创中文题目与可接受答案清单，未转录论文题库。',
}
