import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
    testType: 'bart',
    taxonomy: {
      label: "气球风险决策",
      primary: "14.02",
      secondary: [],
      aliases: ["气球冒险", "BART", "气球模拟风险任务", "BART 泵压任务"],
      rationale: "在一次次充气和兑现之间选择，以已兑现轮次的平均泵数和爆裂数描述本次决策。",
      metrics: ["adjustedPumps", "explosionCount"],
      reviewedVersions: {
        "1.0.0/1.0.0": null,
        "1.0.0/1.1.0": null,
      },
    },
    educationalPurpose: '给气球一点点打气赚奖励，吹爆就没有了。',
    plainAbilityHint: '逐步决策的描述性观察',
    interactionFamily: 'incremental_button',
    rtSensitivity: 'low',
    fineMotorSensitivity: 'low',
    adminScientificNotes: 'BART 泵压范式；v1 taxonomy 无对应 domain，standalone；仅描述性指标。',
    knownLimitations: [
      '不作风险偏好、冲动性或人格判断。',
      '奖励框架与任务熟悉度影响行为。',
    ],
    sourceNotes: ['Lejuez et al. (2002) BART。'],
    rightsProvenance: 'internal-generated',
  }
