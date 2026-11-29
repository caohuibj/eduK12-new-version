import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'mot',
  taxonomy: {
    label: '多目标追踪',
    primary: '03.05',
    secondary: [],
    aliases: ['MOT', '多物体追踪', '动态目标跟踪', 'Multiple object tracking'],
    rationale:
      '学生在移动干扰物中同时跟踪多个已标记目标，通过相同运动速度的2、3、5目标条件估计分配注意表现。',
    metrics: ['trackedRate', 'load2Rate', 'load3Rate', 'load5Rate'],
    reviewedVersions: {
      '2.0.0/2.0.0': null,
    },
  },
  educationalPurpose:
    '学生在移动干扰物中同时跟踪多个已标记目标，通过相同运动速度的2、3、5目标条件估计分配注意表现。',
  plainAbilityHint: '记住刚才加圈的小球，标记消失后继续跟着它们。小球被遮住再出现时，选出原来的目标。',
  interactionFamily: 'position_selection',
  rtSensitivity: 'moderate',
  fineMotorSensitivity: 'moderate',
  adminScientificNotes:
    '自测观看距离与5厘米标尺。10个同形圆在12°视野内以4°/秒运动8秒。提示1秒、遮盖0.5秒、末位选择，按2、3、5目标分层。',
  knownLimitations: [
    '追踪数受校准、屏幕刷新、观看距离及选择方式影响。没有分龄常模，不据此推断最大追踪容量。',
  ],
  sourceNotes: [
    'Pylyshyn & Storm, 1988, https://pubmed.ncbi.nlm.nih.gov/3153671/ 。历史项目代码1388d5db，固定五目标速度设计见 https://doi.org/10.3389/fpsyg.2022.880375 。本版重新安排速度恒定、目标数量变化的条件。',
  ],
  rightsProvenance:
    '复用本项目原创有界反射几何生成，改为相等速度的分负荷呈现；仅使用程序绘制的圆形，无外部图片及商业材料。',
}
