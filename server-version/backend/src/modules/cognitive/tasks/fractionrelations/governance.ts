import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'fractionrelations', taxonomy: {
    label: '分数大小与等值关系', primary: '11.05', secondary: [],
    aliases: ['分数比较', '等值分数', '分数概念', 'fraction magnitude', 'fraction equivalence'],
    rationale: '比较同一整体的两个正真分数，区分大小和等值关系，并对不同分子分母结构分项计分。',
    metrics: ['magnitudeAccuracy', 'equivalenceAccuracy', 'congruentAccuracy', 'incongruentAccuracy'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '比较分数的大小，找出写法不同却表示同样多的两个分数。',
  plainAbilityHint: '理解分数的大小与相等关系', interactionFamily: 'button_choice', rtSensitivity: 'low', fineMotorSensitivity: 'low',
  adminScientificNotes: '自编正真分数符号比较。五种题型等量抽取，一致与冲突题跨条件匹配分母和绝对数值距离。研究依据提供范式背景，未移用该研究题项或常模。',
  knownLimitations: ['须先确认学生学过分数大小比较与等值分数。题型差异仅描述本次在这批材料上的表现。', '未建立同龄参照、稳定的整数字面偏向指数或数学障碍筛查依据。'],
  sourceNotes: ['Xu et al. (2022), Divide and conquer: Relations among arithmetic operations and emerging knowledge of fraction notation for Chinese students in Grade 4. https://pubmed.ncbi.nlm.nih.gov/35108642/'],
  rightsProvenance: '题对、引导图和讲解均由项目自编；分数以原生网页文字和几何元素绘制。',
}
