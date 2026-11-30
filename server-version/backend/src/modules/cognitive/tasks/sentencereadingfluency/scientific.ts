import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[]=[{
  schemaVersion:1,testType:'sentencereadingfluency',engineVersion:'1.0.0',scoringVersion:'1.0.0',declaredMaturity:'PILOT',claimScope:null,evidence:[],
  protocolApplicability:'参照原研究100句、3分钟限时句子默读真假判断（心理学报，2023，doi:10.3724/SP.J.1041.2023.00941）；错判扣除对应句汉字数。分龄原创48句、数字逐句呈现和60秒体验为项目配置。',
  knownLimitations:['项目尚无各档实测等值、常模、诊断效度或重测可靠性。','达到题量上限后实际用时较短。跳过、常识理解及按键选择都会影响观测速率。'],
}]
