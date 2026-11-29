import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
    testType: 'cardsort',
    taxonomy: {
      label: "规则卡片分类",
      primary: "07.04",
      secondary: [],
      aliases: ["卡片分类", "规则转换", "卡片分类任务"],
      rationale: "比较规则切换前后的反应，结合切换代价与沿用旧规则的错误判断转换表现。",
      metrics: ["switchCostRtMs", "perseverativeErrorRate"],
      reviewedVersions: {
        "1.0.0/1.0.0": null,
      },
    },
    educationalPurpose: '按不断变化的规则把卡片分到正确的一边。',
    plainAbilityHint: '规则切换与坚持',
    interactionFamily: 'button_choice',
    rtSensitivity: 'moderate',
    fineMotorSensitivity: 'low',
    adminScientificNotes: '双规则显式转换分类范式；主要构念为规则转换与持续性错误。',
    knownLimitations: [
      '持续性错误由冻结规则推导，不等同临床卡片分类测验。',
      '与 Task Switching 部分指标重叠。',
    ],
    sourceNotes: ['Grant & Berg (1948) WCST 传统（本实现为显式规则变体）。'],
    rightsProvenance: 'internal-generated',
  }
