import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType:'symbolquantity', taxonomy:{ label:'数字与点阵双向匹配',primary:'11.02',secondary:[],
    aliases:['符号数量映射','点阵选数字','数字选点阵','Symbolic–Nonsymbolic Mapping','Numeral–Quantity Matching'],
    rationale:'将阿拉伯数字和点阵精确数量在两个方向匹配，分方向计算正确率。',metrics:['numberToDotsAccuracy','dotsToNumberAccuracy'],reviewedVersions:{'1.0.0/1.0.0':null} },
  educationalPurpose:'从数字找到一样多的点，也从点找到对应数字。',plainAbilityHint:'将数字与实际个数联系起来',
  interactionFamily:'multi_option_selection',rtSensitivity:'low',fineMotorSensitivity:'low',
  adminScientificNotes:'数量2至9，每16题覆盖两方向所有数量。三选一，无时限，可以逐一点数。相同点大小与相近总墨面积两类刺激各半。',
  knownLimitations:['可采用逐点计数，视觉排列、密度和点数熟练度均影响表现。','未测单纯估数精度、瞬时辨数速度或计算能力。成人或儿童年龄参照尚未建立。'],
  sourceNotes:['Brankaer, Ghesquière & De Smedt (2014), Children’s Mapping between Non-Symbolic and Symbolic Numerical Magnitudes. https://doi.org/10.1371/journal.pone.0093565',
    '原研究使用两项选择、数量1至9。本版原创三选一、数量2至9、无时限，不沿用研究指导语、题目或参考分。'],
  rightsProvenance:'项目原创圆点布局、数字排版、三选一选项及指导语，程序化生成。',
}
