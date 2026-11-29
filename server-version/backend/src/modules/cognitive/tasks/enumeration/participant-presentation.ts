import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'

const conditionMetrics = Object.fromEntries([5, 6, 7, 8, 9].flatMap(n => [
  ['correctAt' + n, { label: n + '个点 · 判断正确次数', explanation: '实际出现' + n + '个点的有效试次中，报告完全相符的次数。' }],
  ['includedAt' + n, { label: n + '个点 · 纳入计算次数', explanation: '实际出现' + n + '个点且记录有效的次数，也是该条件判断正确比例的分母。' }],
]))
const metrics = {
  byQuantity: { label: '各点数的正式记录', explanation: '按5至9个点分组的记录与有效分母；可在专业报告查阅各组相符次数和纳入次数。' },
  excludedTrialReasons: { label: '逐轮技术排除原因', explanation: '保留已收到但没有纳入计算的正式轮次及具体原因，供审计核对。' },
  ...conditionMetrics,
  meanObservedExposureMs: { label: '实际记录的平均曝光时间', explanation: '从绘制点阵到绘制掩蔽的浏览器回调时间差，所有具备两个时间戳的正式试次均计入。' },
  maxObservedExposureMs: { label: '实际记录的最长曝光时间', explanation: '同一组呈现记录中的最大时长，用于检查浏览器呈现停顿。名义曝光时间为50毫秒。' },
  overallAccuracy: { label: '点数完全相符的比例', explanation: '纳入计算的作答中，你报告的点数和实际点数相同的比例。' },
  meanAbsoluteError: { label: '平均相差几个点', explanation: '每次只计算相差几个点，再求平均；多估和少估不会互相抵消。' },
  signedMeanError: { label: '平均多估或少估几个点', explanation: '把每轮报告数减去实际点数后求平均。正数表示平均多估，负数表示平均少估。' },
  includedTrialCount: { label: '纳入计算的次数', explanation: '完成估计且呈现及作答过程记录完整的正式次数。' },
  excludedTrialCount: { label: '排除的次数', explanation: '已记录但因中断、提前操作或呈现证据不足而排除的正式次数。' },
  expectedTrialCount: { label: '计划正式次数', explanation: '冻结设置中计划完成的正式次数，练习另计。' },
  correctTrialCount: { label: '完全相符的次数', explanation: '报告数和点数相同的有效次数。' },
  overReportedTrialCount: { label: '多估的次数', explanation: '报告数大于实际点数的有效次数。' },
  underReportedTrialCount: { label: '少估的次数', explanation: '报告数小于实际点数的有效次数。' },
}
const disclaimer = '报告仅描述这次作答。显示器刷新、观看距离和疲劳均可影响结果。尚无经过验证的个人能力等级或同龄常模。'
const tip = '比较两次记录时，先看两次纳入了多少轮，以及所用设备、观看距离和正式轮数是否相同。'
export const participantPresentations: CognitiveParticipantPresentationV1[] = [{
  schemaVersion: 1, presentationVersion: '3.0.0', testType: 'enumeration', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  title: '短时点数判断', experienceHeadline: 'overallAccuracy', metrics,
  hiddenMetrics: ['byQuantity', 'excludedTrialReasons'], singleHiddenMetrics: ['byQuantity', 'excludedTrialReasons'],
  protocols: {
    experience: { tier: 'PILOT', profileLabel: '体验版', participantConclusion: '这次短时点数估计的记录。', reportCaveats: ['正式作答25轮，每种点数5轮。'], showProductIndex: false },
    research: { tier: 'PILOT', profileLabel: '研究版', participantConclusion: '这次短时点数估计的记录。', reportCaveats: ['正式作答100轮，每种点数20轮。'], showProductIndex: false },
  },
  practicalTips: [tip], suppressTips: false, disclaimer,
  reportReading: {
    version: '3.0.0', title: '圆点一闪而过，你估了多少？',
    introduction: '屏幕上的圆点只出现一瞬间，随后被黑白纹理遮住。你在纹理消失后报出点数。',
    summary: { template: '本次有 {includedTrialCount} 轮纳入计算，点数完全相符的比例是 {overallAccuracy}，平均相差 {meanAbsoluteError} 个点。', metricKeys: ['includedTrialCount','overallAccuracy','meanAbsoluteError'] },
    studentMetricKeys: ['overallAccuracy','meanAbsoluteError','includedTrialCount'],
    processMetricKeys: ['signedMeanError','correctTrialCount','overReportedTrialCount','underReportedTrialCount','excludedTrialCount','expectedTrialCount','meanObservedExposureMs','maxObservedExposureMs',...Object.keys(conditionMetrics)],
    withholdFlags: ['noIncludedRecords'], metricGates: {}, nextStep: tip, illustration: 'signal',
    chart: { kind: 'metrics', metricKeys: ['correctTrialCount','overReportedTrialCount','underReportedTrialCount'] },
    popular: {
      conceptTitle: '一眼估数量', concept: '圆点来不及逐个数时，我们仍然可以估一个数量。这里观察的是这次估计与实际点数之间的差别。',
      takeaway: '多估2个和少估2个都算差2个。方向偏差却可能相互抵消，因此需要分别看。',
      exampleTitle: '假如屏幕上闪过7个点', example: '你报9个就是多估2个，报6个就是少估1个。两次估计的偏差幅度不同。',
      scene: 'signal', frames: [{ title: '看中央', text: '先看十字，随后白点一闪。' },{ title: '等纹理消失', text: '保持注视黑白花纹。' },{ title: '报数量', text: '调整滑杆，确认自己估计的点数。' }],
      boundary: '正式只呈现5至9个点，相同大小的圆点使总白色面积随数量变化。一次记录无法区分你使用了哪些线索。', metricHelp: metrics,
    },
    professional: {
      construct: '非符号数量知觉中的短时点阵估计',
      procedure: '3次独立练习（3、4、5点）后，5至9点的条件在每25题内各出现5次。注视1000毫秒，正式刺激名义50毫秒，固定掩蔽1000毫秒，再用1至15整数滑杆确认，作答阶段不限时。',
      interpretation: '只描述有可审计呈现与作答记录的正式试次。短时报告、注意、估计策略和输入均可影响结果。本方案没有已验证的韦伯分数或快速感数量上限。',
      confounders: ['5°显示区和0.5°圆点根据尺距自报计算。浏览器回调不能确认光学起止时刻。若一次帧间隔已经覆盖完整50毫秒目标窗口，该轮排除。', '相同点径使总面积与数量相关；经验、掩蔽和显示刷新均可影响报告。'],
      metricNotes: Object.fromEntries(Object.entries(metrics).map(([key, m]) => [key,{ definition: m.explanation, readingHint: '结合本次有效分母及排除记录阅读。' }])),
      configFields: [{key:'totalTrials',label:'计划正式次数'},{key:'blocks',label:'区组数'}],
    },
  },
}]
