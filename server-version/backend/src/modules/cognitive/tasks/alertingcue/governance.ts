import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'alertingcue',
  taxonomy: {
    label: '非空间预警提示反应',
    primary: '03.01',
    secondary: [],
    aliases: ['警觉准备', '中性预警', 'phasic alerting', 'warning cue', 'alertness'],
    rationale: '比较同一学生在固定中央位置选择箭头方向时，有无非空间预警的准备时间变化。',
    metrics: ['alertingBenefitMs', 'warnedOmissions', 'unwarnedOmissions'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '观察箭头出现前短暂提示是否改变本次反应准备。',
  plainAbilityHint: '看到预警后的反应准备',
  interactionFamily: 'button_choice',
  rtSensitivity: 'high',
  fineMotorSensitivity: 'moderate',
  adminScientificNotes:
    '每24题配平有无预警、左右箭头、350/600/850毫秒预等待、300/550毫秒提示后间隔。中央环只显示100毫秒，不提供位置和方向。无提示题在相同时间保留十字。',
  knownLimitations: [
    '适用于能辨认中央左右箭头、能稳定操作两键并通过练习的学龄学生。',
    '本地浏览器的显示刷新、反应设备、疲劳与速度准确权衡影响结果。预警差值不是个人恒定警觉水平，尚无本地年龄常模。',
  ],
  sourceNotes: [
    'Effects of a neutral warning signal on spatial two-choice reactions. https://pubmed.ncbi.nlm.nih.gov/34293987/',
  ],
  rightsProvenance: '中央预警、左右箭头与讲解均为项目原创网页刺激。',
}
