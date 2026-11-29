import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
    testType: 'reaction',
    taxonomy: {
      label: "视觉简单反应时",
      primary: "04.01",
      secondary: [],
      aliases: ["简单反应时", "视觉反应时", "Simple RT"],
      rationale: "视觉信号出现后按键，以有效反应的中位时间和稳定性描述简单反应。",
      metrics: ["medianRtMs", "rtICV"],
      reviewedVersions: {
        "1.0.0/1.0.0": null,
        "1.0.0/1.1.0": null,
      },
    },
    educationalPurpose: '对简单视觉信号尽快做出反应，练习快速启动。',
    plainAbilityHint: '反应速度与稳定性',
    interactionFamily: 'button_choice',
    rtSensitivity: 'high',
    fineMotorSensitivity: 'low',
    adminScientificNotes: '经典简单反应时范式；主要构念为加工速度（simple response）。',
    knownLimitations: [
      '成绩由感知-决策-动作链路速度决定，不等于学习能力或智力。',
      '提前反应与遗漏会改变指标解释，需结合质量标记阅读。',
    ],
    sourceNotes: ['简单反应时经典范式；Luce (1986) Response Times 综述。'],
    rightsProvenance: 'internal-generated（无外部刺激资产）',
  }
