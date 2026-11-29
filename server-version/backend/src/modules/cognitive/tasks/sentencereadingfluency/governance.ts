import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType:'sentencereadingfluency',
  taxonomy:{ label:'分龄中文限时句子默读',primary:'10.02',secondary:[],aliases:['句子默读流畅性','限时阅读','阅读速率','句子真伪判断','Sentence Reading Fluency'],
    rationale:'在连续时限内默读分龄中文句并判定真伪，以扣除错判后的每分钟字数和句数计量速度，同时保留准确性。',
    metrics:['netCharactersPerMinute','netSentencesPerMinute','errorRate'],reviewedVersions:{'1.0.0/1.0.0':null} },
  educationalPurpose:'在规定时间内默读简短的中文句子，判断是否符合常识。',plainAbilityHint:'准确理解短句并连续默读的速度',
  interactionFamily:'button_choice',rtSensitivity:'moderate',fineMotorSensitivity:'low',
  adminScientificNotes:'每两年级一个独立配置，48句原创材料，各档真假等量。原研究用100个简单句、3分钟限时和正确句字数减错误句字数；本项目以数字形式逐句呈现，60秒为项目体验配置。每8句为4真4假，短前缀可不平衡。不同档次和年级尚未等值。',
  knownLimitations:['词汇、常识、手部操作与屏幕阅读都会影响判断。没有朗读录音或一般智力分数。','三套材料为项目分级，尚无字频常模或实测等值。达到材料上限时另标天花板。'],
  sourceNotes:['喻艳玲等，心理学报（2023）55(6)，941–953，2.2.8(2) 句子默读流畅性：https://doi.org/10.3724/SP.J.1041.2023.00941','五年级三分钟句子判断以正确句字数减错误句字数作错答校正：https://doi.org/10.1080/10573569.2026.2647414'],
  rightsProvenance:'internal-generated',
}
