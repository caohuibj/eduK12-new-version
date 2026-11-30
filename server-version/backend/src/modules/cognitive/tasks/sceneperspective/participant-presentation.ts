import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricInfo } from './definitions'
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'sceneperspective',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '场景视角选择',
    metrics: metricInfo,
    experienceHeadline: 'validCount',
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    practicalTips: ['先看同位置，再看侧面和对面的有效题数与正确率。原位置图误选比例只计算需要改变视角的题。'],
    disclaimer: '地图理解、三维图形和近大远小的辨认都会影响成绩。数据描述本次三个物体和四个观察位置的任务。',
    suppressTips: false,
    protocols: {
      experience: {
        tier: 'PILOT',
        profileLabel: '简短体验',
        participantConclusion:
          '观察桌面上三个物体，想象走到相机的位置，从四幅图中选出相机朝桌子中央拍到的场景。',
        reportCaveats: ['本次安排8道正式题。'],
        showProductIndex: false,
      },
      standard: {
        tier: 'PILOT',
        profileLabel: '标准测验',
        participantConclusion:
          '观察桌面上三个物体，想象走到相机的位置，从四幅图中选出相机朝桌子中央拍到的场景。',
        reportCaveats: ['本次安排16道正式题。'],
        showProductIndex: false,
      },
      research: {
        tier: 'PILOT',
        profileLabel: '科研长程测验',
        participantConclusion:
          '观察桌面上三个物体，想象走到相机的位置，从四幅图中选出相机朝桌子中央拍到的场景。',
        reportCaveats: ['本次安排32道正式题。'],
        showProductIndex: false,
      },
    },
    reportReading: {
      version: '3.0.0',
      title: '场景视角选择',
      introduction: '观察桌面上三个物体，想象走到相机的位置，从四幅图中选出相机朝桌子中央拍到的场景。',
      summary: {
        template:
          '本次有 {validCount} 道有效作答。同位置选对 {zeroCorrect}/{zeroCount}，侧面选对 {quarterCorrect}/{quarterCount}，对面选对 {oppositeCorrect}/{oppositeCount}。在 {shiftedCount} 道转换题中，有 {selfChoiceCount} 次选回原位置图。',
        metricKeys: [
          'validCount',
          'zeroCorrect',
          'zeroCount',
          'quarterCorrect',
          'quarterCount',
          'oppositeCorrect',
          'oppositeCount',
          'shiftedCount',
          'selfChoiceCount',
        ],
      },
      studentMetricKeys: [
        'validCount',
        'zeroAccuracy',
        'quarterAccuracy',
        'oppositeAccuracy',
        'selfChoiceRate',
        'zeroCount',
        'zeroCorrect',
        'quarterCount',
        'quarterCorrect',
        'oppositeCount',
        'oppositeCorrect',
        'shiftedCount',
        'selfChoiceCount',
      ],
      processMetricKeys: [],
      withholdFlags: ['noValid'],
      metricGates: {},
      nextStep: '先看同位置，再看侧面和对面的有效题数与正确率。原位置图误选比例只计算需要改变视角的题。',
      chart: { kind: 'metrics', metricKeys: ['zeroAccuracy', 'quarterAccuracy', 'oppositeAccuracy'] },
      illustration: 'rules',
      popular: {
        conceptTitle: '这个任务观察什么？',
        concept: '从指定观察位置想象空间关系。',
        takeaway: '先看同位置，再看侧面和对面的有效题数与正确率。原位置图误选比例只计算需要改变视角的题。',
        exampleTitle: '练习里怎样想',
        example: '相机在对面时，从你这里看来在左边的物体，到了相机画面中会出现在右边。',
        scene: 'rules',
        frames: [
          {
            title: '观察',
            text: '观察桌面上三个物体，想象走到相机的位置，从四幅图中选出相机朝桌子中央拍到的场景。',
          },
          { title: '判断', text: '没有时间限制。观察地图，选「图一」至「图四」。' },
          {
            title: '读报告',
            text: '先看同位置，再看侧面和对面的有效题数与正确率。原位置图误选比例只计算需要改变视角的题。',
          },
        ],
        boundary:
          '地图理解、三维图形和近大远小的辨认都会影响成绩。数据描述本次三个物体和四个观察位置的任务。',
        metricHelp: metricInfo,
      },
      professional: {
        construct: '从指定观察位置想象空间关系',
        procedure:
          '同一组物体保持不动，只改变取景位置，按真实观察角度报告正确率；转换题另计算误选自身原视图的比例。3道独立练习分别从原位置、侧面和对面取景。整轮全部正确后通过，最多三轮，通过后进入正式测验。',
        interpretation:
          '地图理解、三维图形和近大远小的辨认都会影响成绩。数据描述本次三个物体和四个观察位置的任务。',
        confounders: ['投影视觉经验', '地图与箭头理解', '屏幕与视觉可及性'],
        metricNotes: Object.fromEntries(
          Object.entries(metricInfo).map(([k, m]) => [
            k,
            { definition: m.explanation, readingHint: '连同该条件的实际有效题数阅读。' },
          ]),
        ),
        configFields: [{ key: 'totalTrials', label: '计划正式题数' }],
      },
    },
  },
]
