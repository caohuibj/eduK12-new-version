import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
    testType: 'trailmaking',
    taxonomy: {
      label: "顺序连线",
      primary: "03.03",
      secondary: [],
      aliases: ["Trail Making", "TMT", "连线测验", "视觉搜索连线"],
      rationale: "按顺序寻找并连接目标，以正确步骤累计用时和错误数描述搜索。含 B 部分的配置还要求交替切换规则。",
      metrics: ["completionTimeMs", "errorCount"],
      reviewedVersions: {
        "1.1.0/1.1.0": {
          configOverrides: [{ configVersions: ["1.1.0"], profiles: ["standard","research"],
            mapping: { secondary: ["07.04"], metrics: ["completionTimeMs","errorCount","setShiftCostMs"],
              rationale: "自行维持数字与字母的交替顺序，按时限内有效步骤比较 B 与 A 的平均用时。" } }],
        },
        "1.0.0/1.0.0": {
          configOverrides: [{
            configVersions: ["1.0.0", "1.0.0-report3"],
            profiles: ["standard", "research"],
            mapping: {
              secondary: ["07.04"],
              rationale: "旧版逐步提示下一目标。B 段交替连接数字与字母，B 与 A 的用时差仅描述有提示条件下的表现。",
              metrics: ["completionTimeMs", "errorCount", "setShiftCostMs"],
            },
          }],
        },
      },
    },
    educationalPurpose: '按顺序尽快找到并连接下一个目标。',
    plainAbilityHint: '视觉搜索与顺序连接',
    interactionFamily: 'click_sequence',
    rtSensitivity: 'moderate',
    fineMotorSensitivity: 'high',
    adminScientificNotes: '主类为选择性注意与搜索。1.0.0 明示下一目标；1.1.0 自主搜索，含 B 的档位另涉及规则切换。',
    knownLimitations: [
      '完成时间受设备、指针方式与动作速度影响，不做设备校正。',
      '总时间不解释为纯执行功能。',
    ],
    sourceNotes: ['Reitan (1958) TMT 传统（内部逐步点击实现）。'],
    rightsProvenance: 'internal-generated',
  }
