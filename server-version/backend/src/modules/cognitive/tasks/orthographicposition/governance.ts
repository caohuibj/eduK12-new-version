import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'orthographicposition',
  taxonomy: {
    label: '汉字部件位置判断',
    primary: '10.04',
    secondary: [],
    aliases: ['汉字构形', '拟字', '部件位置合法性', '正字法意识', 'Orthographic positional legality'],
    rationale:
      '用原创拟字判断限定部件的常见位置，按左右、上下结构报告有效正确率，并以实际位置不合适题数为分母计算误接纳。',
    metrics: ['horizontalAccuracy', 'verticalAccuracy', 'illegalAcceptanceRate'],
    reviewedVersions: {
      '1.0.0/1.0.0': null,
    },
  },
  educationalPurpose: '看一个用笔画拼出来的拟字，判断熟悉部件的位置是否符合现代常用简化汉字的构形习惯。',
  plainAbilityHint: '对汉字部件位置规则的认识',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '用原创拟字判断限定部件的常见位置，按左右、上下结构报告有效正确率，并以实际位置不合适题数为分母计算误接纳。',
  knownLimitations: [
    '题目只涉及八种部件在常见左右或上下两部件字中的位置。字形学习、阅读经验和视觉辨认都会影响本次记录。',
    '未完成本版儿童试测、可靠性或年龄常模审定。',
  ],
  sourceNotes: [
    'Tong et al. Chinese Children’s Statistical Learning of Orthographic Regularities: Positional Constraints and Character Structure. doi:10.1080/10888438.2014.884098.',
    '位置分布据 CJKVI IDS 86b4d16159f0079437870408f0ca186e529015db 与 GB2312 汉字集交叉审校。见任务 POSITION-REVIEW.md。',
  ],
  rightsProvenance: '项目原创部件勾画和拟字载体SVG；IDS只用作位置分布统计，未复制字库/整字轮廓。',
}
