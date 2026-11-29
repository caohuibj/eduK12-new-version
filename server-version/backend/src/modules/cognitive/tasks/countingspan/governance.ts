import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'countingspan', taxonomy: {
    label: '儿童计数广度', primary: '05.06', secondary: [],
    aliases: ['Counting Span', 'Count Span', '计数记忆广度', '儿童复杂广度'],
    rationale: '每组连续数出各屏目标并保持多个数量，结束后按呈现次序回忆。并列点数正确率与逐位置部分得分。',
    metrics: ['countingAccuracy', 'recallPositionAccuracy'], reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '一边点数一边记住每屏的数量，最后按原顺序说出。',
  plainAbilityHint: '点数时保持前面记住的数量', interactionFamily: 'keypad_sequence',
  rtSensitivity: 'low', fineMotorSensitivity: 'low',
  adminScientificNotes: '自定步速的儿童计数复杂广度试测。2、3、4屏组长平衡。每个回忆位置独立得分，全组正确并非得分前提。',
  knownLimitations: ['对形状的识别、点数熟练度、数字输入策略和注意状态均会影响表现。自定步速允许复述。', '尚无本地学龄儿童常模、最高广度估计或个体筛查验证。'],
  sourceNotes: ['Case, Kurland & Goldberg (1982), Operational efficiency and the growth of short-term memory span. https://doi.org/10.1016/0022-0965(82)90054-6',
    '项目自编浏览器任务。原创圆形与方形布局、题量、练习、无时限流程和计分均按本版冻结。'],
  rightsProvenance: '原创程序化几何刺激与指导语，不含商业题项、标准分或出版常模。',
}
