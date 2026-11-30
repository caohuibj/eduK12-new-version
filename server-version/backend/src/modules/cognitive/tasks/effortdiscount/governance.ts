import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'effortdiscount',
  taxonomy: {
    label: '努力折扣选择',
    primary: '14.06',
    secondary: [],
    aliases: ['认知努力', '努力与收益', 'effort discounting'],
    rationale: '以实际执行的规则切换认知负荷观察奖励水平与选择之间的关系。',
    metrics: ['choiceRate2', 'choiceRate4', 'choiceRate6'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '以实际执行的规则切换认知负荷观察奖励水平与选择之间的关系。',
  plainAbilityHint: '奖励增加时会选择哪种工作？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '两种工作均为四道分类，交替规则逐题更换判断。每组六个选择，交替奖励2、4、6分各两次，固定奖励恒为2分。显示实际正确数和任务积分。',
  knownLimitations: [
    '任务积分是虚拟奖励。规则切换能力、疲劳、算术熟悉度和成功预期影响选择；本版描述分奖励选择率。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/28397991/'],
  rightsProvenance: '任务材料、交互及中文说明为项目原创。参考文献提供范式依据。',
}
