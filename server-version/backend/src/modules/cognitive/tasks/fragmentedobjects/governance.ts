import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'fragmentedobjects',
  taxonomy: {
    label: '不完整物体辨认',
    primary: '01.01',
    secondary: [],
    aliases: ['残缺图形', '物体辨认', '视觉闭合', '物体命名', 'fragmented pictures', 'incomplete figures'],
    rationale:
      '同一物体的线索分四级逐渐补全，记录第一次独立命名成功的级别，并用首次出现的其他整图观察命名表现。',
    metrics: ['medianFirstLevel', 'recognizedCount', 'wholeAccuracy'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose:
    '同一物体的线索分四级逐渐补全，记录第一次独立命名成功的级别，并用首次出现的其他整图观察命名表现。',
  plainAbilityHint: '依据不完整视觉线索辨认日常物体',
  interactionFamily: 'typed_recall',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes: '自由命名，无带名称的选择提示。不同整图用作命名对照。本版本仅描述观察结果。',
  knownLimitations: [
    '物品熟悉度、称呼、文字输入和可见线索都会影响成绩。级别为本题本的有序等级，尚缺儿童试测、常模与诊断效度。',
  ],
  sourceNotes: [
    'Gollin (1960). Developmental Studies of Visual Recognition of Incomplete Objects. DOI 10.2466/pms.1960.11.3.289.',
    'Snodgrass & Vanderwart (1980). A standardized set of 260 pictures: norms for name agreement, image agreement, familiarity, and visual complexity. PMID 7373248（命名一致性的方法参考）。',
  ],
  rightsProvenance: '本项目原创21幅SVG线图和分级窗口；文献只作范式与命名控制依据。',
}
