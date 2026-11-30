import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'beliefaccess',
  taxonomy: {
    label: '错误信念与知识可及性',
    primary: '13.04',
    secondary: [],
    aliases: ['心理理论', '一阶错误信念', '二阶错误信念', '知识获得', '换位思考', 'Theory of Mind'],
    rationale: '在获得或未获得信息时区分事实、人物信念与他人对该信念的推断。',
    metrics: ['controlledAccuracy', 'falseBeliefAccuracy', 'accessAccuracy'],
    reviewedVersions: {
      '1.0.0/1.0.0': null,
    },
  },
  educationalPurpose: '阅读校园与家庭短故事，根据每个人看见、听到或错过的事情，判断他们会怎么想。',
  plainAbilityHint: '按人物获得的信息判断观点',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '故事先整段呈现，读完后收起。各题依次锁定观点、现实及关键经历；低龄侧重一阶错误信念及直接/间接信息获得，高龄含二阶推断。',
  knownLimitations: [
    '尚未完成分龄儿童认知访谈、信度与效度研究或年龄常模。',
    '低年级可能受识字与记忆负荷影响。高年级题包含对他人信念的再推断，两组材料未经等值研究。',
    '个人在故事中的选择不能用于判断共情、社交能力或临床状况。',
  ],
  sourceNotes: [
    'Wellman 等，2006，Scaling of theory-of-mind understandings in Chinese children。https://pubmed.ncbi.nlm.nih.gov/17201790/',
    'Perner 与 Wimmer，1985，儿童二阶信念归因。https://www.sciencedirect.com/science/article/pii/0022096585900517',
    '研究提供范式依据。题干、人物、实验记录、选择项和答案由本项目独立编写。',
  ],
  rightsProvenance: '本项目原创简体中文平行情境、练习和解释，不使用商业量表题干及图材。',
}
