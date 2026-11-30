import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'dynamicworld',
  taxonomy: {
    label: '动态微世界问题解决',
    primary: '08.05',
    secondary: [],
    aliases: ['微世界', '动态系统', 'complex problem solving'],
    rationale: '分别观察对有状态、带延迟耦合的双变量系统的关系识别与目标控制。',
    metrics: ['relationAccuracy', 'goalRate', 'meanDistance'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '分别观察对有状态、带延迟耦合的双变量系统的关系识别与目标控制。',
  plainAbilityHint: '能发现规律，并用它达到目标吗？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每个新系统从两池3格开始，6次探索后独立判断两个直接作用和一条延迟关系，重置后至多4次控制。冻结种子改变旋钮方向与受作用的水池。',
  knownLimitations: [
    '供理解规则的初高中学生试测，阅读理解、工作记忆和探索习惯会影响表现。较少系统不足以评定一般问题解决能力。',
  ],
  sourceNotes: ['https://orbilu.uni.lu/handle/10993/3182'],
  rightsProvenance: '任务材料、交互及中文说明为项目原创。参考文献提供范式依据。',
}
