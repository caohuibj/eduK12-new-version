import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'axcpt',
  taxonomy: {
    label: '情境线索持续操作 AX-CPT',
    primary: '07.05',
    secondary: [],
    aliases: ['AX连续操作', 'AX-CPT', '目标维持', '情境线索', 'goal maintenance', 'context processing'],
    rationale: '在常见AX目标引起期待的条件下，保持先前线索并用它判断随后字母。',
    metrics: ['bxFalseAlarmRate', 'axHitRate', 'ayErrorRate', 'byErrorRate'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '观察能否保持先前的字母规则，在常见组合与少见组合中正确作答。',
  plainAbilityHint: '保持前一线索并应用规则',
  interactionFamily: 'button_choice',
  rtSensitivity: 'moderate',
  fineMotorSensitivity: 'moderate',
  adminScientificNotes:
    '每20题含14次AX、2次AY、2次BX和2次BY。B代表非A线索，Y代表非X探测字母。线索显示450毫秒，十字间隔850毫秒，探测字母最多1700毫秒，每一题均要求二选一。',
  knownLimitations: [
    '适用于能区分大写拉丁字母并通过所有四种练习组合的学龄学生。幼儿常用的图像版与本字母任务不同。',
    '阅读字母的熟悉度、反应速度、练习和罕见条件样本影响比例。不能根据一次表现断定个人控制策略、诊断或人群排序。',
  ],
  sourceNotes: [
    'The neural circuitry supporting goal maintenance during cognitive control: a comparison of expectancy AX-CPT and dot probe expectancy paradigms. https://pmc.ncbi.nlm.nih.gov/articles/PMC4819423/',
    'Age-related changes in the temporal dynamics of executive control: a study in 5- and 6-year-old children (child-adapted pictures). https://pmc.ncbi.nlm.nih.gov/articles/PMC4114259/',
  ],
  rightsProvenance: '字母组合生成、呈现与练习均为项目自编，未移用原研究题目或常模。',
}
