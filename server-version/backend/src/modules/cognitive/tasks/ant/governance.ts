import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'ant', taxonomy: {
    label: '注意网络测验（箭头版）', primary: '03.04', secondary: ['03.01', '07.03'],
    aliases: ['ANT', 'Attention Network Test', '注意网络', '空间定向', '预警', '侧翼冲突'],
    rationale: '中央提示与有效空间提示下正确反应的平均用时差反映定向收益。无提示与双提示、侧翼反向与同向的比较分别提供预警和干扰指标。',
    metrics: ['orientingMeanRtDifferenceMs', 'alertingMeanRtDifferenceMs', 'conflictMeanRtDifferenceMs'],
    reviewedVersions: { '2.0.0/2.0.0': null },
  },
  educationalPurpose: '留意提示出现的位置，再判断目标行正中间箭头的方向。',
  plainAbilityHint: '利用位置提示寻找目标并忽略周围箭头',
  interactionFamily: 'button_choice', rtSensitivity: 'high', fineMotorSensitivity: 'moderate',
  adminScientificNotes: '浏览器箭头 Pilot。4种提示×3种侧翼×2种位置×2种方向在每组平衡；每次仅分析同一输入方式的正确反应时。',
  knownLimitations: ['没有无效位置提示，无法单测脱离。学龄儿童箭头版未建立年龄常模与临床界值。', '正式窗口、屏幕大小和运动速度均会影响本次差值。'],
  sourceNotes: [
    'Fan et al. (2002), Testing the Efficiency and Independence of Attentional Networks. https://doi.org/10.1162/089892902317361886',
    'Rueda et al. (2004), Development of attentional networks in childhood. https://pubmed.ncbi.nlm.nih.gov/15093142/ 。原儿童版鱼形及发展参照不直接移植到本箭头版。',
    '内部历史 PANT 箭头候选 1388d5db6f845b8d907f0e4090e4fd727aea8926，content-candidates/ant/protocol.ts 与 scorer.ts。沿用平衡排列、引导练习、抖动和三个差值方向；2.0.0另行冻结桌面/触控呈现、标准档96次、固定软件帧容差与可用记录门槛。',
  ],
  rightsProvenance: '项目自绘文字箭头与提示符，未复制儿童版刺激、商业材料或常模。',
}
