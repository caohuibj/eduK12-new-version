import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'causalcontrols',
  taxonomy: {
    label: '控制变量与因果证据判断',
    primary: '08.04',
    secondary: [],
    aliases: ['控制变量', '对照实验', '因果推理', '科学推理', '反例', 'Control of Variables Strategy'],
    rationale: '控制变量策略与对实验性因果证据的有界解释。',
    metrics: ['comparisonAccuracy', 'conclusionAccuracy'],
    reviewedVersions: {
      '1.0.0/1.0.0': null,
    },
  },
  educationalPurpose: '比较只改变一个因素的实验安排，并根据另一个实验的证据选择有依据的结论。',
  plainAbilityHint: '选择公平对照并解读实验记录',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '三组假设装置中选择一对，其目标因素不同、另一因素相同。第二问给出独立记录，含同向结果、反例、混杂、未见差异四类。',
  knownLimitations: [
    '尚未完成小学三至六年级试测、跨题难度标定或年龄常模。',
    '书面理解、实验课经验和领域知识可影响作答；均为限定条件的假设记录。',
  ],
  sourceNotes: [
    'Chen 与 Klahr，1999，All Other Things Being Equal: Acquisition and Transfer of the Control of Variables Strategy。https://pubmed.ncbi.nlm.nih.gov/10546337/',
    '研究提供范式依据。题干、人物、实验记录、选择项和答案由本项目独立编写。',
  ],
  rightsProvenance: '本项目原创简体中文平行情境、练习和解释，不使用商业量表题干及图材。',
}
