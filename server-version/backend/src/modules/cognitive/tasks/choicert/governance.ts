import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'choicert', taxonomy: { label: '二选／四选反应时', primary: '04.02', secondary: [],
    aliases: ['选择反应时','多选反应时','Choice Reaction Time','Hick–Hyman','CRT'],
    rationale: '同一受试者在等概率二选和四选条件中根据中央图形选择固定按键，分别观察正确反应的中位用时。',
    metrics: ['twoMedianRtMs','fourMedianRtMs','fourMinusTwoMs'], reviewedVersions: { '1.0.0/1.0.0': null } },
  educationalPurpose: '比较在两种或四种可能图形中选中对应按键时，本次反应的时间与准确性。',
  plainAbilityHint: '从多个可能反应中选择对应动作的速度', interactionFamily: 'button_choice', rtSensitivity: 'high', fineMotorSensitivity: 'moderate',
  adminScientificNotes: '四个等长区组自种子选择ABBA或BAAB。每组各图形等概率，两条件共用圆和菱形及外侧键位。',
  knownLimitations: ['新增图形与键位也改变了视觉和运动要求，两条件差值不能唯一归因为选择耗时。','只设两种选择数，不能检验函数形式或拟合可靠的个体信息加工率。'],
  sourceNotes: ['Hick (1952), On the rate of gain of information. https://doi.org/10.1080/17470215208416600',
    'Hyman (1953), Stimulus information as a determinant of reaction time. https://doi.org/10.1037/h0056940'],
  rightsProvenance: '依据公开研究范式自行编制规则、几何形状、按键图例和代码。没有使用商业刺激或常模。',
}
