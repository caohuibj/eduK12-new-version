import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'rapidnaming',
  taxonomy: {
    label: '快速连续命名',
    primary: '09.02',
    secondary: [],
    aliases: ['快速自动命名', '连续图片命名', 'RAN'],
    rationale: '在已确认熟悉的图版上连续快速提取图名，记录完成时间和错误情况。',
    metrics: ['elapsedMs', 'correctlyNamedPerSecond', 'errors'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在已确认熟悉的图版上连续快速提取图名，记录完成时间和错误情况。',
  plainAbilityHint: '连续命名一页熟悉图片需要多久？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '预先核对五类图形名称及可接受说法。正式每页六行，每行五图，项目各出现六次；主试在末项说完时停止计时，再按位置核对错误、遗漏和自纠。',
  knownLimitations: [
    '操作采用主试计时，保留每格核对结果。口语熟悉度、构音、视觉扫描与按键反应影响结果。没有录制学生声音，需实测计时和观察者一致性。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/19770285/'],
  rightsProvenance: '图形、接受词表、顺序和平行页规则均由项目原创。',
}
