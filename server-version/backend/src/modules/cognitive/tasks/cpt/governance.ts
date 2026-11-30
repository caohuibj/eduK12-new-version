import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
    testType: 'cpt',
    taxonomy: {
      label: "持续操作测验",
      primary: "03.02",
      secondary: [],
      aliases: ["CPT", "CPT-X", "连续执行任务", "持续性注意"],
      rationale: "在连续呈现中监测特定目标，结合目标辨别、遗漏与反应稳定性描述持续注意。",
      metrics: ["dPrime", "omissionRate", "rtICV"],
      reviewedVersions: {
        "1.0.0/1.0.0": null,
      },
    },
    educationalPurpose: '长时间盯住屏幕，目标一出现就快速准确响应。',
    plainAbilityHint: '持续注意力',
    interactionFamily: 'button_choice',
    rtSensitivity: 'high',
    fineMotorSensitivity: 'low',
    adminScientificNotes: 'CPT-X 持续操作范式；主要构念为持续注意（辨别/遗漏/稳定性）。',
    knownLimitations: [
      '时长与负荷影响成绩，跨 profile 不可直接比较。',
      '遗漏与误报须与 d′ 同读。',
    ],
    sourceNotes: ['Rosvold et al. (1956) CPT 传统；Riccio et al. (2002) 综述。'],
    rightsProvenance: 'internal-generated',
  }
