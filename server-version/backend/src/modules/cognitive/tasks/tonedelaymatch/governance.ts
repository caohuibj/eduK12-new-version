import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'tonedelaymatch',
  taxonomy: {
    label: '非言语声音延迟匹配',
    primary: '05.03',
    secondary: [],
    aliases: ['音高短时保持', '延迟音同异判断', '音高记忆', 'Delayed pitch matching', 'Auditory delayed match'],
    rationale: '先测短间隔同异辨听，再比较延迟1.5秒或4秒后的音高同异判断。每次只需保持一个音。',
    metrics: [
      'baselineAccuracy',
      'shortDelayHitRate',
      'shortDelayFalseAlarmRate',
      'longDelayHitRate',
      'longDelayFalseAlarmRate',
    ],
    reviewedVersions: {
      '1.0.0/1.0.0': null,
    },
  },
  educationalPurpose: '记住第一声，经过安静的间隔后判断第二声是否和它一样高。',
  plainAbilityHint: '在短暂间隔后辨认刚听过的音高',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每题两个300毫秒正弦纯音，两端各15毫秒渐变。先完成250毫秒间隔基线，再交错呈现静音1.5秒与4秒的题目。每种条件同音和异音等量；不同音相差3个半音。每类首音与第二音的高低分布平衡。',
  knownLimitations: [
    '本次是单个音高的短时匹配。未测多项目容量，没有年龄常模或诊断界值。',
    '设备、背景噪声、注意力、听觉可辨性和练习理解影响结果。浏览器只能确认播放流程完成，耳机及可听性由作答者确认。',
  ],
  sourceNotes: [
    'Clément, Demany & Semal (1999). Memory for pitch versus memory for loudness. https://pubmed.ncbi.nlm.nih.gov/10573896/',
    'Li, Cowan & Saults (2013). Estimating Working Memory Capacity for Lists of Nonverbal Sounds. https://pmc.ncbi.nlm.nih.gov/articles/PMC3527657/',
    '原创单音不同静默间隔协议。原研究的心理物理阈值及多声音列表容量公式均未移植。',
  ],
  rightsProvenance: '项目原创正弦波和包络，运行时合成。题序、频差、时距、示例与指导语均由项目编制。',
}
