import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog:CognitiveLibraryCatalogEntry={
  testType:'timedarithmetic',taxonomy:{label:'分龄限时算术答案生成',primary:'11.04',secondary:[],aliases:['计算流畅性','算术事实','口算','Arithmetic fluency','Timed calculation'],
    rationale:'参与者连续自行计算并输入整数，在冻结时限下依据正确题数、速率和已答分母观察计算流畅性。',metrics:['correctCount','correctPerMinute','accuracy'],reviewedVersions:{'1.0.0/1.0.0':null}},
  educationalPurpose:'在规定时间内独立算出算式的答案并输入数字。',plainAbilityHint:'直接生成算术答案时的速度和准确性',interactionFamily:'keypad_sequence',rtSensitivity:'moderate',fineMotorSensitivity:'moderate',
  adminScientificNotes:'三个独立年级配置。低年级20以内加减；中年级两位数加减和表内乘除；高年级扩展整数加减及两位数与一位数乘除。低年级每2题、中高年级每4题各运算等量。仅完整题组满足均衡；不同年级与时限尚未等值。',
  knownLimitations:['计算策略与事实提取均能得到正确答案，观察用时也包括录入和修改。','课程进度、输入方式、材料上限会影响成绩；未建立本地常模。'],
  sourceNotes:['限时直接生成方法：Development of numerical processing in children with typical and dyscalculic arithmetic skills, https://pmc.ncbi.nlm.nih.gov/articles/PMC3720999/ 。',
    '小学分年级运算流畅性研究：https://doi.org/10.1111/bjep.12588 。本项目混合运算、数字输入与材料生成规则独立编制。'],
  rightsProvenance:'项目原创整数算式生成规则、练习、界面与题键；未复制商业题本、常模或计分表。',
}
