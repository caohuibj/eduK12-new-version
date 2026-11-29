import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'mandarinstory',
  taxonomy: {
    label: '普通话口头故事理解',
    primary: '09.06',
    secondary: [],
    aliases: ['口语叙事理解', '普通话听故事', 'oral narrative comprehension'],
    rationale: '在普通话口头叙事中提取明示信息、理解人物目标并作因果推断。',
    metrics: ['factCorrect', 'goalCorrect', 'causeCorrect'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在普通话口头叙事中提取明示信息、理解人物目标并作因果推断。',
  plainAbilityHint: '听完故事，能找到哪些线索？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每次按冻结种子分配 A 或 B 套。每套两篇故事，每篇三个口头三选一问题。正式播放只听一次，开始前用独立故事练习；播放中断的整篇排除。',
  knownLimitations: [
    '合成普通话、家庭语言、听力、短时记忆及设备影响表现。每类仅两题，候选版本的分龄可懂度、难度等值和重测尚待核实。',
  ],
  sourceNotes: ['https://zaspil.leibniz-zas.de/article/view/569'],
  rightsProvenance:
    '故事、选项和中文说明为项目原创。声音使用冻结的 Piper 超文普通话合成模型，模型卡及音频来源见同版本声音说明。',
}
