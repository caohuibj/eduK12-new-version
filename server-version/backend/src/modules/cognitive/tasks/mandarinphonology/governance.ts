import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'mandarinphonology',
  taxonomy: {
    label: '普通话音韵意识',
    primary: '09.01',
    secondary: [],
    aliases: ['语音意识', '同韵', '声母辨别', '声调辨别', '音节异项', 'Mandarin phonological awareness'],
    rationale: '听三个普通话单音节，按指定的声母、韵母或声调选出不同的一项，以各条件有效题的选对比例描述。',
    metrics: ['rimeAccuracy', 'toneAccuracy', 'onsetAccuracy'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '听三个音，找出开头、韵母或声调与另外两个不同的音。',
  plainAbilityHint: '注意和辨别普通话音节内部结构',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '原创三选一音节异项。按每九题均衡三个特征与三个答案位置；单说话人普通话合成声音预先冻结。有效题数、重听题数和家庭用语、拼音学习自述支持解释。',
  knownLimitations: [
    '合成独立单音节的结果受熟悉程度、方言背景和音响影响。',
    '尚未完成独立母语者逐音盲听、儿童认知访谈或本版本信效度研究。',
  ],
  sourceNotes: [
    '中文发展研究 PMID 18171377，https://pubmed.ncbi.nlm.nih.gov/18171377/ 。原创项目未移植该研究量表或材料。',
    'Piper chaowen 模型与声源许可、固定版本、声学检查详见前端任务 audio/README.md。',
  ],
  rightsProvenance: '项目独立设计题组；离线使用 Piper chaowen 普通话模型生成固定 PCM，不分发模型权重。',
}
