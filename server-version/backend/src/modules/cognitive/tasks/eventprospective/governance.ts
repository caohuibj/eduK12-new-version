import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'eventprospective',
  taxonomy: {
    label: '事件线索前瞻记忆',
    primary: '06.04',
    secondary: [],
    aliases: ['Event-based prospective memory', '事件型前瞻记忆', '前瞻性记忆', '意图执行'],
    rationale: '先建立形状分类基线，再编码意图，间隔后在持续分类时自行发现线索并执行特别行动。',
    metrics: ['hitRate', 'falseAlarmRate', 'costMs'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '观察孩子做另一件事时，能否在约定的线索出现时想起要做的动作。',
  plainAbilityHint: '看到约定线索时想起并执行行动',
  interactionFamily: 'button_choice',
  rtSensitivity: 'moderate',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '两阶段形状分类，徽记与形状交叉平衡。先看命中、误按和可用机会，再看结束时的意图再认及普通分类耗时变化。',
  knownLimitations: [
    '基线在前，耗时差也受熟悉、疲劳与触屏操作影响。',
    '线索频率较高且保持间隔较短，不能代表日常生活中长间隔的前瞻记忆。',
  ],
  sourceNotes: [
    'Einstein & McDaniel (1990). Normal aging and prospective memory. https://doi.org/10.1037/0278-7393.16.4.717',
    '项目原创图形分类、徽记、间隔活动和规则回顾，按本版本冻结。',
  ],
  rightsProvenance: '本地原创几何卡、文字徽记和指导语，无商业题项或常模。',
}
