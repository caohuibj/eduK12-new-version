import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricDefinitions, medianKeys, qualityDefinitions } from './definitions'

const title = '二选／四选反应时'
const metrics = Object.fromEntries(Object.entries(metricDefinitions).map(([key, def]) =>
  [key, { label: def.label, explanation: def.description }]))
const boundary = '图形识别、按键熟练度、设备和准确性都会影响用时。两个条件不足以估计个人信息传递速率，也不能据此推断年龄等级。'
const nextStep = '先比较每种条件答对了多少，再看中位用时。比较不同次测验时请核对按键、设备和题量。'
const participantConclusion = '这份记录展示你从看清图形到选中对应按键时花了多久。'
const profile = (profileLabel: string, note: string) => ({ tier: 'PILOT' as const, profileLabel, participantConclusion, reportCaveats: [note, boundary], showProductIndex: false })
export const participantPresentations: CognitiveParticipantPresentationV1[] = [{
  schemaVersion: 1, testType: 'choicert', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  presentationVersion: '3.0.0', title, metrics, experienceHeadline: medianKeys[0], hiddenMetrics: [], singleHiddenMetrics: [],
  disclaimer: boundary, suppressTips: false, practicalTips: [nextStep], protocols: {
    experience: profile('体验版','每个条件16题；少量反应即可改变本次中位数。'),
    standard: profile('标准版','两个条件各32题。'), research: profile('研究版','两个条件各64题，四个区组之间可以休息。'),
  },
  reportReading: {
    version: '3.0.0', title: '从看清形状到选中按键', introduction: participantConclusion,
    summary: { template: '二选有效 {twoValid} 题，答对 {twoCorrect} 题；四选有效 {fourValid} 题，答对 {fourCorrect} 题。',
      metricKeys: ['twoValid','twoCorrect','fourValid','fourCorrect'] },
    studentMetricKeys: [...medianKeys,'fourMinusTwoMs'], processMetricKeys: Object.keys(metrics).filter(key => !medianKeys.includes(key) && key !== 'fourMinusTwoMs'),
    withholdFlags: ['noUsableTrials'], metricGates: {
      twoMedianRtMs: ['twoRtUnavailable'], fourMedianRtMs: ['fourRtUnavailable'],
      fourMinusTwoMs: ['twoRtUnavailable','fourRtUnavailable','mixedInput'],
    }, nextStep, chart: { kind: 'metrics', metricKeys: medianKeys }, illustration: 'rules',
    popular: { conceptTitle: '什么时候需要做选择？', concept: '图形亮起后，要先认出它，再找对相应的键。多了两种可能形状，能选的动作也多了。',
      takeaway: '先看答对的次数，再比较正确反应的用时。', exampleTitle: '从两个按钮换到四个',
      example: '看到菱形时，两种条件都选K。四选时还可能看到三角形或正方形。熟悉这两个新键也会影响本次结果。',
      scene: 'rules', frames: [{title:'先等图形',text:'等中央的十字变成一个图形。'},{title:'辨认映射',text:'圆形对应D，菱形对应K；四选还包括三角形F和正方形J。'},
        {title:'选定动作',text:'用约定的键或固定位置的按钮回答。'}], boundary, metricHelp: metrics },
    professional: {
      construct: '等概率刺激的选择反应速度，含视觉编码、选择和动作执行。',
      procedure: '四个等长区组按种子选择二／四／四／二或相反顺序。组内各图形出现次数相同；图形等候450至850毫秒，正式作答窗2000毫秒。',
      interpretation: '分别阅读两条件有效、正确、错误及漏答次数。中位数仅纳入正确且用时至少150毫秒的记录。四选减二选可正可负。两种选择数不足以比较线性和对数模型。',
      confounders: ['两条件的手指组合和图形种类有差异。','练习、疲劳、反应策略与浏览器输入延迟会改变观察值。'],
      configFields: [{key:'totalTrials',label:'计划正式试次'}],
      metricNotes: Object.fromEntries(Object.values(metricDefinitions).map(def => [def.key, {definition:def.description, readingHint:'请核对同条件的分母、正确率及质量限制。'}])),
    },
    qualityLabels: Object.fromEntries(Object.values(qualityDefinitions).map(flag => [flag.key, flag.label])),
  },
}]
