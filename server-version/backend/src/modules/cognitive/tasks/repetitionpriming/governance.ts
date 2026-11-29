import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'repetitionpriming',
  taxonomy: {
    label: '知觉重复启动',
    primary: '06.07',
    secondary: [],
    aliases: ['图形重复启动', '内隐学习', '图画碎片辨认', 'Perceptual repetition priming'],
    rationale:
      '完整黑白线图呈现1500毫秒后遮去，学生判断使用该物时自己通常是否用双手。穿插两道点数比较，再以固定断线程度从四个名称辨认。A/B表将同组匹配图的已见与未见身份互换。没有辨认出来计为该条件的一次未选对，技术中断和跳过记缺失。',
    metrics: ['seenAccuracy', 'unseenAccuracy', 'primingDifference'],
    reviewedVersions: {
      '1.0.0/1.0.0': null,
    },
  },
  educationalPurpose: '先看一组完整物品，再从不完整线索辨认名称。比较同一批次里看过或未看过的图。',
  plainAbilityHint: '观察先前接触对物品辨认的影响',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '完整黑白线图呈现1500毫秒后遮去，学生判断使用该物时自己通常是否用双手。穿插两道点数比较，再以固定断线程度从四个名称辨认。A/B表将同组匹配图的已见与未见身份互换。没有辨认出来计为该条件的一次未选对，技术中断和跳过记缺失。',
  knownLimitations: [
    '阅读名称、物品熟悉度、刻意回忆、答题策略及偶然猜测均可能影响差值。小题量的一次测量不能代表稳定能力。',
    '尚未验证图对等值、碎片识别难度或儿童常模。本任务只观察重复启动，未测习惯化。',
  ],
  sourceNotes: [
    'Snodgrass & Feenan (1990). Priming effects in picture fragment completion. PMID 2145392.',
    'Developmental comparison of incidental exposure and fragmented-picture identification, PMID 8812026. 本项目独立设计和绘图。',
  ],
  rightsProvenance: '项目原创26幅物品线图和断线规则，未使用已发表测验的图版。',
}
