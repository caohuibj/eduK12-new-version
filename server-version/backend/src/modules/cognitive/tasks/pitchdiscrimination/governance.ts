import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'pitchdiscrimination',
  taxonomy: {
    label: '纯音频率辨别',
    primary: '01.02',
    secondary: [],
    aliases: ['音高辨别', '音调高低', '纯音听辨', 'Frequency discrimination', 'Pitch discrimination'],
    rationale: '比较两段短纯音的音高，按2%、5%、12%三种频率差分别计分。',
    metrics: ['fineAccuracy', 'middleAccuracy', 'wideAccuracy'],
    reviewedVersions: {
      '1.0.0/1.0.0': null,
    },
  },
  educationalPurpose: '听两个短音，判断哪一个更高。',
  plainAbilityHint: '分辨小幅或大幅音高变化',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每12题覆盖3档频差、两种基频区域和高音出现的两个位置。每个正弦纯音350毫秒，两音间静音350毫秒，两端各15毫秒渐变。标准档每一档8题。',
  knownLimitations: [
    '这是固定频差下的正确率。没有自适应测阈、声压校准或儿童听力常模。',
    '设备、背景噪声、注意力、听觉可辨性和练习理解影响结果。浏览器只能确认播放流程完成，耳机及可听性由作答者确认。',
  ],
  sourceNotes: [
    'Moore, Ferguson, Halliday & Riley (2008). Frequency discrimination in children: perception, learning and attention. https://pubmed.ncbi.nlm.nih.gov/18222053/',
    '原研究涉及儿童的频率辨别、学习与注意。本项目固定三档频差和原创两项强迫选择流程，不移植阈值或年龄分数。',
  ],
  rightsProvenance: '项目原创正弦波和包络，运行时合成。题序、频差、时距、示例与指导语均由项目编制。',
}
