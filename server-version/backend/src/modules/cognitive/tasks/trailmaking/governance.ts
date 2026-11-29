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
        "1.0.0/1.0.0": {
          configOverrides: [{
            configVersions: ["1.0.0", "1.0.0-report3"],
            profiles: ["standard", "research"],
            mapping: {
              secondary: ["07.04"],
              rationale: "依次查找目标，并在 B 部分交替连接数字与字母。结合正确步骤累计用时、错误数和 B 相对 A 的切换代价描述表现。",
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
    adminScientificNotes: 'Trail Making 类视觉搜索 + 集合转换；v1 taxonomy 无对应 domain，standalone 报告。',
    knownLimitations: [
      '完成时间受设备、指针方式与动作速度影响，不做设备校正。',
      '总时间不解释为纯执行功能。',
    ],
    sourceNotes: ['Reitan (1958) TMT 传统（内部逐步点击实现）。'],
    rightsProvenance: 'internal-generated',
  }
