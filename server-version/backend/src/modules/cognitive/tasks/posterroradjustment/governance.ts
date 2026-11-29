import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'posterroradjustment',
  taxonomy: {
    label: '错误后的行为调整',
    primary: '07.07',
    secondary: [],
    aliases: ['错后减速', '错后正确率', 'post-error slowing', 'post-error adjustment'],
    rationale: '比较同一学生错后与对后下一次方向选择的速度与正确率。',
    metrics: ['rtDifferenceMs', 'accuracyDifference'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '比较同一学生错后与对后下一次方向选择的速度与正确率。',
  plainAbilityHint: '出错之后，下一题怎样作答？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'high',
  fineMotorSensitivity: 'moderate',
  adminScientificNotes:
    '五个箭头中只判断中央方向。每32题平衡中央方向及侧翼一致性，组内连续作答，正式环节不告知正误。前后题都须有效作答，反应至下一目标为220至650毫秒；按组、前后冲突、目标方向重复或转换及输入方式匹配。每个错后反应取最近的未用对后反应作对照，各指标至少4对。',
  knownLimitations: [
    '错后改变可能受错误的稀少性、惊异和速度准确权衡影响。四对是试测报告显示下限。尚无分龄常模或重测信度证据。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/19285310/'],
  rightsProvenance: '原创箭头序列、教学示例与中文说明。文献仅用于范式和计分依据。',
}
