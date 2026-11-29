import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'motorretention',
  taxonomy: {
    label: '动作序列技能学习与延迟保持',
    primary: '06.05',
    secondary: [],
    aliases: ['五键序列', '跨日运动保持', 'finger sequence learning'],
    rationale: '在固定时段记录动作序列习得，并以实际跨访次间隔比较保持及迁移。',
    metrics: ['trainingGain', 'retentionChange', 'transferDifference'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在固定时段记录动作序列习得，并以实际跨访次间隔比较保持及迁移。',
  plainAbilityHint: '练习结束和隔日复测时，能正确完成多少个序列？',
  interactionFamily: 'keypad_sequence',
  rtSensitivity: 'high',
  fineMotorSensitivity: 'high',
  adminScientificNotes:
    '每段 20 秒，体验、标准、科研每访分别四、六、八段。服务端将训练摘要、复测开始与结束绑定同一学生会话。每五键构成一次尝试，末尾不满五键不算完整序列。',
  knownLimitations: [
    '仅支持同一登录学生的独立分配与原浏览器续做。睡眠、手部状态及间隔中的额外练习会影响解释。单访次不输出保持差值。',
  ],
  sourceNotes: ['https://pmc.ncbi.nlm.nih.gov/articles/PMC218785/'],
  rightsProvenance: '程序、中文指导和刺激编排由项目实现。所列研究提供实验范式依据。',
}
