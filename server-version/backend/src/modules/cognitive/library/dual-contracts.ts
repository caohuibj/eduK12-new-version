/**
 * COG-P1 Commit 4（review 修订后）— Dual Contract Inventory。
 *
 * 规则（Pilot-first v2 指令 §11 + PR #60 review Fix 2/3/4）：
 *  - 本文件只做逐 task 的两类数据 contract 声明/盘点，不修改 trial payload、scorer、
 *    DB schema，不新增 FINAL payload，不增加在线 CPU。
 *  - referenceEligible **只从 authoritative v2 TaskDefinition 派生**
 *    （metrics[key].referenceEligible，v2/registry.ts:61 计算、publication gate 消费）；
 *    本文件不再人工维护第二份 eligibility truth。
 *  - headline / primary / secondary / quality 从 cognitive.registry 派生；
 *    bundleEligible 只能由 evidence-mapping.registry 派生。
 *  - raw facts 按 boundary 分三类（Fix 3）：
 *      clientObservedFacts       客户端真正必须记录、无法由 frozen runtime 重建
 *      runtimeReconstructableFacts 可由 randomSeed/frozen config/protocol 重建
 *      serverDerivedFacts        必须由 authoritative scorer 推导，永不为客户端真值
 *    P1 只做分类，不删除字段；实际瘦身在 COG-P3。
 *  - research capture 区分 current/future（Fix 4）：
 *      currentlyAvailableFacts   当前 raw payload / envelope / frozen runtime 已能获得
 *      futureCaptureFacts        当前未可靠记录、未来科研值得新增（COG-P2/P5 最小必要）
 *  - Research Capture 建议仅用于 COG-P2/P3/P5 的权威实施清单；
 *    当前系统只采集/归档，不做在线分析。
 */

import {
  listCatalogTestTypes,
  requireCatalogForIdentity,
} from './catalog'
import { listCognitiveEvidenceMappingsForTask } from '../../cognitive-analysis/evidence-mapping.registry'
import { getCognitiveV2TaskDefinition } from '../v2/registry'

export interface CognitiveScoringContractDeclaration {
  testType: string
  /** 客户端真正必须记录的行为事实（不能由 frozen runtime 重建）。 */
  clientObservedFacts: string[]
  /** 可由 randomSeed / frozen config / trialIndex / stimulusSetVersion / protocol 重建的事实。 */
  runtimeReconstructableFacts: string[]
  /** 必须由 authoritative scorer 推导的事实（correctness/quality/score 等）。 */
  serverDerivedFacts: string[]
}

export interface CognitiveResearchCaptureDeclaration {
  testType: string
  /** 当前 raw payload / envelope / frozen runtime 已能获得的事实。 */
  currentlyAvailableFacts: string[]
  /** 当前未可靠记录、未来科研值得新增的采集（COG-P2/P5 按最小必要原则）。 */
  futureCaptureFacts: string[]
}

const SCORING_DECLARATIONS: Record<string, CognitiveScoringContractDeclaration> = {
  stu_emotion_context: {
    testType: 'stu_emotion_context', clientObservedFacts: ['确认选项、跳过、题意歧义及失焦'],
    runtimeReconstructableFacts: ['冻结年段、卷型、题单与五个证据维度'],
    serverDerivedFacts: ['实际有效题数、按域观察数、整套适用正确率'],
  },
  stu_gifted_dynamic: {
    testType: 'stu_gifted_dynamic', clientObservedFacts: ['确认选项、跳过、逐级提示、每次无提示或有提示的尝试'],
    runtimeReconstructableFacts: ['冻卷、规则域和阶段、已提交首访的哈希及精确回访条件'], serverDerivedFacts: ['阶段正确率、有效分母、阶段差与提示统计'],
  },
  stu_math_structure: {
    testType: 'stu_math_structure', clientObservedFacts: ['有序作品、跳过与中断'],
    runtimeReconstructableFacts: ['冻卷题号和四项评分规则'], serverDerivedFacts: ['有效作品、独立人工判点及复核状态'],
  },
  stu_science_evidence: {
    testType: 'stu_science_evidence', clientObservedFacts: ['确认选项、跳过、失焦'],
    runtimeReconstructableFacts: ['年段、卷型、双域交错题单'], serverDerivedFacts: ['控制变量与证据结论分域指标'],
  },
  stu_creative_problem: {
    testType: 'stu_creative_problem', clientObservedFacts: ['分题作品、顺序及中断'],
    runtimeReconstructableFacts: ['冻卷及两域作答模式'], serverDerivedFacts: ['有效作品、独立人工评分与待裁决状态'],
  },
  stu_matrix_hc: {
    testType: 'stu_matrix_hc', clientObservedFacts: ['确认的选项、跳过及失焦'],
    runtimeReconstructableFacts: ['冻结题本、同案前次计划、正式题序和设计复杂度'],
    serverDerivedFacts: ['整体和各设计复杂度正确数、有效分母、呈现数、合格正确率'],
  },
  stu_logic_hc: {
    testType: 'stu_logic_hc', clientObservedFacts: ['确认的选项、跳过及失焦'],
    runtimeReconstructableFacts: ['冻结题本、同案前次计划、正式题序和设计复杂度'],
    serverDerivedFacts: ['整体和各设计复杂度正确数、有效分母、呈现数、合格正确率'],
  },
  stu_rotation_hc: {
    testType: 'stu_rotation_hc', clientObservedFacts: ['确认的选项、跳过及失焦'],
    runtimeReconstructableFacts: ['冻结题本、同案前次计划、正式题序和设计复杂度'],
    serverDerivedFacts: ['整体和各设计复杂度正确数、有效分母、呈现数、合格正确率'],
  },
  stu_challenge_choice: {
    testType: 'stu_challenge_choice', clientObservedFacts: ['确认的算式选择、实际较难档选择、跳过和中断'],
    runtimeReconstructableFacts: ['校准及正式题号、奖励比、左右位置'], serverDerivedFacts: ['各档校准正确率、实际选择率和执行正确率'],
  },
  stu_motive_reengage: {
    testType: 'stu_motive_reengage', clientObservedFacts: ['原次与后续选项、错误后的下一步选择、跳过和中断'],
    runtimeReconstructableFacts: ['冻结难度校准、依选择生成的下一题与提示阶段'], serverDerivedFacts: ['真实错误机会、再投入比例及分策略正确率'],
  },
  stu_learning_judgment: {
    testType: 'stu_learning_judgment', clientObservedFacts: ['五档学习判断、识别选项、学习中断和跳过'],
    runtimeReconstructableFacts: ['冻结配对材料与学习、判断及识别次序'], serverDerivedFacts: ['识别正确率、校准偏差、Brier 和信心辨别 AUC'],
  },
  stu_study_allocation: {
    testType: 'stu_study_allocation', clientObservedFacts: ['前后测选项与判断、自选重学次序、已查看的反馈项目'],
    runtimeReconstructableFacts: ['冻结 X/Y、条件顺序、系统指定项目与反馈许可'], serverDerivedFacts: ['前后配对增益、两条件差和自选弱项覆盖率'],
  },
  fragmentedobjects: {
    testType: 'fragmentedobjects',
    clientObservedFacts: ['逐级补全的自由命名、作答方式及整图基线'],
    runtimeReconstructableFacts: ['冻结线图、碎片等级、同义词和独立基线材料'],
    serverDerivedFacts: ['首次正确等级、未认出与整图命名'],
  },
  pitchdiscrimination: {
    testType: 'pitchdiscrimination',
    clientObservedFacts: ['可听性确认、听音结束、两音选择及中断'],
    runtimeReconstructableFacts: ['频率差、基频、高音先后与间隔'],
    serverDerivedFacts: ['按频率差比较正确数和分母'],
  },
  tonedelaymatch: {
    testType: 'tonedelaymatch',
    clientObservedFacts: ['播放状态、同异判断及中断'],
    runtimeReconstructableFacts: ['声音对、同异关系与保持时距'],
    serverDerivedFacts: ['即时和延迟匹配表现、分条件命中与虚报'],
  },
  mandarinstory: {testType:'mandarinstory',clientObservedFacts:["分配的故事、完整播放的片段、每题选择或跳过、整篇中断"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["factCorrect", "goalCorrect", "causeCorrect"]},
  referentialcommunication: {testType:'referentialcommunication',clientObservedFacts:["实际物品、图示大小、通格与背板、指令、所选格、时刻与中断"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["speakerIntrusionRate", "ruleIntrusionRate"]},
  faceidentity: {testType:'faceidentity',clientObservedFacts:["实际图像对、几何身份与视角、同人或异人反应、跳过、时刻和中断"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["sameHitRate", "falseMatchRate"]},
  voiceemotion: {testType:'voiceemotion',clientObservedFacts:["冻结声音及目标语气、虚拟声线、完整播放确认、未听清或跳过、所选标签、时刻和中断"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["calmRate", "joyRate", "sadRate", "angerRate"]},
  picturenarration: {testType:'picturenarration',clientObservedFacts:["冻结提示、作答方式、去标识原作品、施测时间、两份逐维评分及评分人代码"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["structure", "sequence", "causal"]},
  picturewriting: {testType:'picturewriting',clientObservedFacts:["冻结提示、作答方式、去标识原作品、施测时间、两份逐维评分及评分人代码"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["content", "organization", "language"]},
  alternativeuses: {testType:'alternativeuses',clientObservedFacts:["冻结提示、作答方式、去标识原作品、施测时间、两份逐维评分及评分人代码"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["fluency", "flexibility", "originality"]},
  creativerevision: {testType:'creativerevision',clientObservedFacts:["冻结提示、作答方式、去标识原作品、施测时间、两份逐维评分及评分人代码"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["fit", "improvement", "originality"]},
  gratingorientation: {testType:'gratingorientation',clientObservedFacts:["主试遮挡学生视线，用商用标定光栅依次接触同一食指指腹，让学生二选一报告槽向。"],runtimeReconstructableFacts:["冻结器材协议、正式项目和次序"],serverDerivedFacts:["thinAccuracy", "middleAccuracy", "wideAccuracy"]},
  smelltasteid: {testType:'smelltasteid',clientObservedFacts:["分别呈现四种编号气味材料和四种味条，每次从本通道的四个熟悉名称中选择。"],runtimeReconstructableFacts:["冻结器材协议、正式项目和次序"],serverDerivedFacts:["odorAccuracy", "tasteAccuracy"]},
  gestureimitation: {testType:'gestureimitation',clientObservedFacts:["主试按标准脚本示范，学生观察后模仿，两位现场观察者独立记录手形、方向和顺序。"],runtimeReconstructableFacts:["冻结器材协议、正式项目和次序"],serverDerivedFacts:["meaningfulAccuracy", "novelAccuracy", "agreement"]},
  endstategrip: {testType:'endstategrip',clientObservedFacts:["学生用指定手从水平支架取双色杆，将指定颜色端向下插入底座。主试先记初始拇指朝向，再看最终姿势。"],runtimeReconstructableFacts:["冻结器材协议、正式项目和次序"],serverDerivedFacts:["redPlanRate", "bluePlanRate", "regrips"]},
  nineholepeg: {testType:'nineholepeg',clientObservedFacts:["在九孔插板上单手逐根插满九孔，再逐根取回容器。左右手分别计时。"],runtimeReconstructableFacts:["冻结器材协议、正式项目和次序"],serverDerivedFacts:["leftSeconds", "rightSeconds", "drops"]},
  timeorientation: {testType:'timeorientation',clientObservedFacts:["在有明确发展评估目的的个别服务中，主试核实当地时间，分别询问日期和星期，登记首次回答及所需提示。"],runtimeReconstructableFacts:["冻结器材协议、正式项目和次序"],serverDerivedFacts:["independent", "cued", "dateErrorDays"]},
  placeorientation: {testType:'placeorientation',clientObservedFacts:["在有明确发展评估目的的个别服务中，现场核实所在建筑的用途和所在房间的功能，再询问学生。"],runtimeReconstructableFacts:["冻结器材协议、正式项目和次序"],serverDerivedFacts:["independent", "cued"]},
  personorientation: {testType:'personorientation',clientObservedFacts:["在有明确发展评估目的的个别服务中，核实身份与现场熟悉者的关系，分别记录自我及人物定向。"],runtimeReconstructableFacts:["冻结器材协议、正式项目和次序"],serverDerivedFacts:["independent", "cued"]},
  modelconstruction: {testType:'modelconstruction',clientObservedFacts:["主试在带方向标记的三乘三底板上摆出模型。学生用相同方块在另一底板复制，完成后逐格记录层高。"],runtimeReconstructableFacts:["冻结器材协议、正式项目和次序"],serverDerivedFacts:["positionRate", "relationRate", "exactModels"]},
  rapidnaming: {testType:'rapidnaming',clientObservedFacts:["图版顺序、总用时、学生的逐格观察分类和中断"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["elapsedMs", "correctlyNamedPerSecond", "errors"]},
  rhythmtapping: {testType:'rhythmtapping',clientObservedFacts:["冻结间隔为 450、500 或 550 毫秒。有声段舍去最初两拍，按最近的节拍槽配对，超窗和重复按键单列。静音段仅计算连续槽间隔。"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["estimatedAsynchronyMs", "continuationCv"]},
  rotationadapt: {testType:'rotationadapt',clientObservedFacts:["四次基线、十二次旋转、四次撤除，每个四次段均衡四个方向。反馈旋转为左或右 30 度，按扰动方向统一误差符号。"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["adaptationDeg", "aftereffectDeg"]},
  soundflash: {testType:'soundflash',clientObservedFacts:["每组八种条件各两次，记录声调度时间、实际显示帧回调和作答。相邻双刺激间隔为 83 毫秒，试次间留有间隔。"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["fissionDifference", "fusionDifference"]},
  motorretention: {testType:'motorretention',clientObservedFacts:["每段 20 秒，体验、标准、科研每访分别四、六、八段。服务端将训练摘要、复测开始与结束绑定同一学生会话。每五键构成一次尝试，末尾不满五键不算完整序列。"],runtimeReconstructableFacts:["版本、种子及相应的正式材料次序"],serverDerivedFacts:["trainingGain", "retentionChange", "transferDifference"]},
  recognitionconfidence: {testType:'recognitionconfidence',clientObservedFacts:['逐阶段呈现、选择或输入、时间和中断'],runtimeReconstructableFacts:['冻结材料、区组、种子及依作答生成的步骤'],serverDerivedFacts:["type2Auc", "accuracy"]},
  delayedjudgment: {testType:'delayedjudgment',clientObservedFacts:['逐阶段呈现、选择或输入、时间和中断'],runtimeReconstructableFacts:['冻结材料、区组、种子及依作答生成的步骤'],serverDerivedFacts:["predictionAuc", "recallRate"]},
  selectiverestudy: {testType:'selectiverestudy',clientObservedFacts:['逐阶段呈现、选择或输入、时间和中断'],runtimeReconstructableFacts:['冻结材料、区组、种子及依作答生成的步骤'],serverDerivedFacts:["gainDifference", "weakPicks"]},
  revealedpreference: {testType:'revealedpreference',clientObservedFacts:['逐阶段呈现、选择或输入、时间和中断'],runtimeReconstructableFacts:['冻结材料、区组、种子及依作答生成的步骤'],serverDerivedFacts:["garpViolations", "repeatConsistency"]},
  effortdiscount: {testType:'effortdiscount',clientObservedFacts:['逐阶段呈现、选择或输入、时间和中断'],runtimeReconstructableFacts:['冻结材料、区组、种子及依作答生成的步骤'],serverDerivedFacts:["choiceRate2", "choiceRate4", "choiceRate6"]},
  dynamicworld: {testType:'dynamicworld',clientObservedFacts:['逐阶段呈现、选择或输入、时间和中断'],runtimeReconstructableFacts:['冻结材料、区组、种子及依作答生成的步骤'],serverDerivedFacts:["relationAccuracy", "goalRate", "meanDistance"]},
  picturesource: {testType:'picturesource',clientObservedFacts:['逐阶段呈现、选择或输入、时间和中断'],runtimeReconstructableFacts:['冻结材料、区组、种子及依作答生成的步骤'],serverDerivedFacts:["sourceAccuracy", "hitRate", "falseAlarmRate"]},
  posterroradjustment: {
    testType: 'posterroradjustment', clientObservedFacts: ['各呈现帧、首次方向选择及输入方式、抢答与中断'],
    runtimeReconstructableFacts: ['中央方向、侧翼冲突及区组'], serverDerivedFacts: ['错后和对后匹配数、反应时差和正确率差'],
  },
  errorawareness: {
    testType: 'errorawareness', clientObservedFacts: ['方向选择和时间、反馈前判断及中断'],
    runtimeReconstructableFacts: ['中央方向及冲突条件'], serverDerivedFacts: ['实际错误的觉察数及正确题的误报数和分母'],
  },
  alertingcue: {
    testType: 'alertingcue',
    clientObservedFacts: ['提示和刺激帧时刻、箭头作答、输入与中断'],
    runtimeReconstructableFacts: ['等待时间、提示条件、方向与要求反应'],
    serverDerivedFacts: ['有无预警的匹配条件耗时差和漏答'],
  },
  hierarchicalshift: {
    testType: 'hierarchicalshift',
    clientObservedFacts: ['层级提示与刺激时序、圆方选择、输入和中断'],
    runtimeReconstructableFacts: ['复合图的整体与局部形状、相邻层级与按键转换'],
    serverDerivedFacts: ['两方向的转换与重复差、分条件正确数和分母'],
  },
  factrecall: {
    testType: 'factrecall',
    clientObservedFacts: ['问题呈现、想起的时刻、键入答案或未答'],
    runtimeReconstructableFacts: ['冻结分龄题序、学科内容与可接受的回答'],
    serverDerivedFacts: ['可接受答案比例、未答与提取和输入所用时长'],
  },
  repetitionpriming: {
    testType: 'repetitionpriming',
    clientObservedFacts: ['整图观察判断、稍后碎片辨认及中断'],
    runtimeReconstructableFacts: ['已见与匹配未见材料、交叉卷型及辨认键'],
    serverDerivedFacts: ['成对可用项目的已见与未见正确率及差值'],
  },
  axcpt: {
    testType: 'axcpt',
    clientObservedFacts: ['情境字母与探针时刻、组合选择和原始反应'],
    runtimeReconstructableFacts: ['AX、AY、BX、BY条件与字母序列'],
    serverDerivedFacts: ['AX命中率、三类非目标错按、漏答及分母'],
  },
  gradcpt: {
    testType: 'gradcpt',
    clientObservedFacts: ['渐变阶段、实际绘制帧、按键边沿和中断'],
    runtimeReconstructableFacts: ['连续城市和山地图、图片顺序、渐变和对应窗口'],
    serverDerivedFacts: ['分条件遗漏、误按及正确反应的个体内耗时波动'],
  },
  mot: {
    testType: 'mot',
    clientObservedFacts: ['校准、帧时序、最终所选目标与中断'],
    runtimeReconstructableFacts: ['轨迹、目标身份、负荷及移动计划'],
    serverDerivedFacts: ['分负荷追踪正确数与有效分母'],
  },
  dotratiocomparison: {
    testType: 'dotratiocomparison',
    clientObservedFacts: ['显示与遮蔽的实际时刻、较多侧选择和中断'],
    runtimeReconstructableFacts: ['数目比、总面积与点大小条件、正确侧'],
    serverDerivedFacts: ['分数目比和视觉面积条件的有效题数与正确率'],
  },
  symbolquantity: {
    testType: 'symbolquantity',
    clientObservedFacts: ['数字或点阵的选择、跳过和中断'],
    runtimeReconstructableFacts: ['刺激方向、点数与正确选项'],
    serverDerivedFacts: ['两种方向的映射正确率'],
  },
  hanziwordreading: {
    testType: 'hanziwordreading',
    clientObservedFacts: ['教师编码的口头表现、自纠及语言背景'],
    runtimeReconstructableFacts: ['分龄字词、A/B卷与允许读音'],
    serverDerivedFacts: ['各类口读编码计数与计分分母'],
  },
  orthographicposition: {
    testType: 'orthographicposition',
    clientObservedFacts: ['所选组合、用时、输入方式与中断'],
    runtimeReconstructableFacts: ['部件与合法相对位置'],
    serverDerivedFacts: ['各条件选择正确率'],
  },
  fractionrelations: {
    testType: 'fractionrelations',
    clientObservedFacts: ['左右分数与比较选择、中断'],
    runtimeReconstructableFacts: ['分数大小、等值条件与正确关系'],
    serverDerivedFacts: ['大小与等值判断正确率'],
  },
  timedarithmetic: {
    testType: 'timedarithmetic',
    clientObservedFacts: ['各题键入答案、跳过、作答时刻和结束原因'],
    runtimeReconstructableFacts: ['分龄算式、固定时窗与顺序'],
    serverDerivedFacts: ['限时内正确产出与错答'],
  },
  eventprospective: {
    testType: 'eventprospective',
    clientObservedFacts: ['卡片行动和时刻、间隔活动与结束回顾'],
    runtimeReconstructableFacts: ['目标徽记、卡片组合及意图机会'],
    serverDerivedFacts: ['命中、误按和分类耗时差'],
  },
  sceneperspective: {
    testType: 'sceneperspective',
    clientObservedFacts: ['所选视图、用时、输入方式与中断'],
    runtimeReconstructableFacts: ['观察点和正确视图'],
    serverDerivedFacts: ['视角转换各条件正确率'],
  },
  causalcontrols: {
    testType: 'causalcontrols',
    clientObservedFacts: ['实验情境内的两次选择及中断'],
    runtimeReconstructableFacts: ['比较条件与证据支持的结论'],
    serverDerivedFacts: ['控制变量与因果解释各自的正确率'],
  },
  beliefaccess: {
    testType: 'beliefaccess',
    clientObservedFacts: ['三个问题的选择和中断'],
    runtimeReconstructableFacts: ['角色所知、事实及记忆检查的答案'],
    serverDerivedFacts: ['结合控制题统计信念归因正确率'],
  },
  countingspan: {
    testType: 'countingspan',
    clientObservedFacts: ['各屏报告的目标数', '按原始位置记录的回忆答案、遗漏和组中断'],
    runtimeReconstructableFacts: ['冻结组长、各屏图形以及真实目标数', '组次和回忆位置'],
    serverDerivedFacts: ['计数正确率和按原位置回忆的部分得分', '回忆与先前自报计数的一致性', '各指标可用的组数与位置数'],
  },
  mandarinphonology: {
    testType: 'mandarinphonology',
    clientObservedFacts: ['逐题选择及缺答', '录音播放完成状态及中断'],
    runtimeReconstructableFacts: ['冻结音节和正确选项', '韵母、声调和声母条件及相应录音标识'],
    serverDerivedFacts: ['各语音条件的正确次数、有效分母及正确率', '影响解释的播放与作答情况'],
  },
  sentencereadingfluency: {
    testType: 'sentencereadingfluency',
    clientObservedFacts: ['在规定时间内看过的题目和顺序', '逐句判断、跳过及时间记录', '结束或中断状态'],
    runtimeReconstructableFacts: ['分龄句库、真假答案和各句字数', '冻结时间预算及呈现顺序'],
    serverDerivedFacts: ['正确与错误判断的句数和字数', '经错答校正的每分钟句数与字数', '时限和题库耗尽对解释的影响'],
  },
  choicert: {
    testType: 'choicert',
    clientObservedFacts: ['呈现与响应的软件计时、所选按键', '输入来源、提前反应、遗漏与中断'],
    runtimeReconstructableFacts: ['冻结的二选和四选条件、目标和按键映射', '区组顺序和条件内试次'],
    serverDerivedFacts: ['分条件正确反应时中位数', '各条件正确、错误、遗漏及有效反应次数'],
  },
  ant: {
    testType: 'ant',
    clientObservedFacts: ['中央箭头的作答方向、输入类型与响应时间戳', '提示与目标的软件呈现时间戳', '提前按键与中断'],
    runtimeReconstructableFacts: ['冻结的提示、侧翼、目标朝向及位置', '计划提示延迟和区组内条件顺序'],
    serverDerivedFacts: ['各条件有效与答对次数', '正确反应时均值及警觉、定向与冲突的有方向差值', '时序、条件覆盖与混合输入质量标记'],
  },
  'perceptual-confidence': {
    testType: 'perceptual-confidence',
    clientObservedFacts: ['左右判断与作答用时', '信心等级和选择用时', '两步各自的输入方式、缺失与中断'],
    runtimeReconstructableFacts: ['目标侧、信号强度及正式刺激身份'],
    serverDerivedFacts: ['方向判断是否正确', '判断与完整配对各自的分母', '各信心档的有效次数与正确率'],
  },
  enumeration: {
    testType: 'enumeration',
    clientObservedFacts: ['确认的估计数、滑条变动和输入方式', '校准记录、呈现时刻及软件帧观察', '缺失与中断记录'],
    runtimeReconstructableFacts: ['目标点数、布局种子、掩蔽图案参数与滑条初值', '冻结区组顺序'],
    serverDerivedFacts: ['各目标点数的答对次数及有效分母', '有方向误差与绝对误差', '时序与中断质量标记'],
  },
  reaction: {
    testType: 'reaction',
    clientObservedFacts: ['raw rtMs', '响应有无（按/未按）', 'inputMode（自报，COG-P2 前为粗粒度）', 'interrupted'],
    runtimeReconstructableFacts: ['foreperiodMs（seed/config 可权威重建）'],
    serverDerivedFacts: ['premature/timeout 分类', 'valid/invalid RT 判定', 'metrics（medianRtMs/rtICV 等）', 'quality flags'],
  },
  memory: {
    testType: 'memory',
    clientObservedFacts: ['逐级键入的作答序列', 'interrupted'],
    runtimeReconstructableFacts: ['逐级呈现数字序列（seed/config）'],
    serverDerivedFacts: ['层级通过/终止判定', 'metrics（maxSpan/totalCorrectTrials 等）', 'quality flags'],
  },
  stroop: {
    testType: 'stroop',
    clientObservedFacts: ['颜色选择响应', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['逐试次 congruent/incongruent 条件', '色词刺激映射（seed）', '正确应答（冻结刺激决定）'],
    serverDerivedFacts: ['correct/incorrect 判定', '条件 RT/accuracy', 'stroopEffectMs', 'quality flags'],
  },
  gonogo: {
    testType: 'gonogo',
    clientObservedFacts: ['按压与否（响应有无）', 'go raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['go/nogo 条件序列（seed/config）'],
    serverDerivedFacts: ['hit/omission/commission 判定', 'metrics（commissionRate/dPrime 等）', 'quality flags'],
  },
  cpt: {
    testType: 'cpt',
    clientObservedFacts: ['响应有无', 'hit raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['target/nontarget 条件与 block 结构（seed/config）'],
    serverDerivedFacts: ['hit/false alarm/omission 判定', 'metrics（dPrime/omissionRate/rtICV 等）', 'quality flags'],
  },
  nback: {
    testType: 'nback',
    clientObservedFacts: ['匹配按键响应', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['N 水平与 target/nontarget 序列（seed/config）'],
    serverDerivedFacts: ['按 N 命中/误报判定', 'metrics（dPrimeByN/maxReliableN 等）', 'quality flags'],
  },
  corsi: {
    testType: 'corsi',
    clientObservedFacts: ['点击的方块序列', 'interrupted'],
    runtimeReconstructableFacts: ['呈现方块序列（seed）', 'span 层级结构'],
    serverDerivedFacts: ['序列正误判定', 'metrics（maxSpan/totalCorrectTrials 等）', 'quality flags'],
  },
  sst: {
    testType: 'sst',
    clientObservedFacts: ['go 响应与 raw RT', 'stop 试次响应有无', 'interrupted'],
    runtimeReconstructableFacts: ['go/stop 条件与 SSD 阶梯（冻结 staircase 规则重建）'],
    serverDerivedFacts: ['stop 成功/失败判定', 'SSRT 估计', 'quality flags'],
  },
  taskswitch: {
    testType: 'taskswitch',
    clientObservedFacts: ['方向/规则响应', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['cue/规则与 switch/repeat 条件序列（seed/config）'],
    serverDerivedFacts: ['正确性判定', 'switch cost 计算', 'quality flags'],
  },
  patterncompare: {
    testType: 'patterncompare',
    clientObservedFacts: ['same/different 选择', 'raw RT / lapse（未响应）', 'interrupted'],
    runtimeReconstructableFacts: ['刺激对身份与正确应答（seed 生成器）'],
    serverDerivedFacts: ['正确性判定', 'metrics（correctPerMinute/accuracy 等）', 'quality flags'],
  },
  flanker: {
    testType: 'flanker',
    clientObservedFacts: ['方向响应', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['congruent/incongruent 条件序列与正确方向（seed）'],
    serverDerivedFacts: ['正确性判定', 'metrics（flankerEffectMs 等）', 'quality flags'],
  },
  cardsort: {
    testType: 'cardsort',
    clientObservedFacts: ['分类选择（实际按下的规则键）', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['冻结规则序（config）'],
    serverDerivedFacts: ['规则转换点与 switch/repeat 分类', '持续性错误推导', 'metrics/quality'],
  },
  digitbackward: {
    testType: 'digitbackward',
    clientObservedFacts: ['倒序键入序列', 'interrupted'],
    runtimeReconstructableFacts: ['呈现数字序列（seed）'],
    serverDerivedFacts: ['序列正误与层级判定', 'metrics（maxSpan/sequenceDistance 等）', 'quality flags'],
  },
  picturesequence: {
    testType: 'picturesequence',
    clientObservedFacts: ['逐轮排序提交（实际顺序）', '延迟阶段是否完成', 'interrupted'],
    runtimeReconstructableFacts: ['项目集身份与目标顺序（seed）'],
    serverDerivedFacts: ['相邻对/位置得分计算', 'learningGain', 'quality flags'],
  },
  pairedassociate: {
    testType: 'pairedassociate',
    clientObservedFacts: ['每对选择的位置', 'interrupted'],
    runtimeReconstructableFacts: ['配对-位置真值与呈现轮次（seed/config）'],
    serverDerivedFacts: ['对错判定', 'metrics（learningSlope/trialsToCriterion 等）', 'quality flags'],
  },
  matrix: {
    testType: 'matrix',
    clientObservedFacts: ['所选选项', '作答时长（不限时）', 'interrupted'],
    runtimeReconstructableFacts: ['题目身份/规则族/难度与唯一正确选项（生成器 seed）'],
    serverDerivedFacts: ['正确性判定', 'metrics（accuracy/accuracyByRuleFamily 等）', 'quality flags'],
  },
  mentalrotation: {
    testType: 'mentalrotation',
    clientObservedFacts: ['same/mirror 响应', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['角度条件与刺激真值（seed）'],
    serverDerivedFacts: ['正确性判定', 'metrics（angleCost/accuracy 等）', 'quality flags'],
  },
  tower: {
    testType: 'tower',
    clientObservedFacts: ['逐步移动序列', '首步前时延', 'interrupted'],
    runtimeReconstructableFacts: ['题目初始/目标布局与最短步数（solver + seed）'],
    serverDerivedFacts: ['规则违反判定', 'metrics（excessMoves/minimumMoveSolveRate 等）', 'quality flags'],
  },
  trailmaking: {
    testType: 'trailmaking',
    clientObservedFacts: ['逐步点击的目标与顺序（含错误尝试）', '逐步时间戳', 'pointerType/deviceClass（自报）', 'interrupted'],
    runtimeReconstructableFacts: ['目标序列布局（seed）'],
    serverDerivedFacts: ['步骤正误判定', 'metrics（completionTimeMs/setShiftCostMs 等）', 'quality flags'],
  },
  reversallearning: {
    testType: 'reversallearning',
    clientObservedFacts: ['每试次二选一选择', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['reward roll 序列（replay contract，冻结概率不下发）', '阶段结构'],
    serverDerivedFacts: ['win/loss 反馈结果', '阶段正确率与 criterion 判定', 'metrics/quality'],
  },
  bart: {
    testType: 'bart',
    clientObservedFacts: ['逐次泵压行为', 'cashout 时机', 'interrupted'],
    runtimeReconstructableFacts: ['冻结爆破阈值（服务端持有，未下发）'],
    serverDerivedFacts: ['explosion/cashout 结果判定', 'metrics（adjustedPumps 等）', 'quality flags'],
  },
  wordlist: {
    testType: 'wordlist',
    clientObservedFacts: ['键入的回忆内容', '作答时序', 'interrupted'],
    runtimeReconstructableFacts: ['词表身份与目标词序（冻结词库 + seed）'],
    serverDerivedFacts: ['归一化匹配/侵入/重复判定', 'metrics（immediateAccuracy/learningGain 等）', 'quality flags'],
  },
  lexicaldecision: {
    testType: 'lexicaldecision',
    clientObservedFacts: ['word/nonword 响应', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['词/伪词身份与词频带（冻结词库 + seed）', '正确应答'],
    serverDerivedFacts: ['正确性判定', 'metrics（dPrime/lexicalityEffectMs 等）', 'quality flags'],
  },
  emotionrecognition: {
    testType: 'emotionrecognition',
    clientObservedFacts: ['所选情绪', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['面孔身份与目标情绪（合成集 + seed）', '正确应答'],
    serverDerivedFacts: ['正确性判定', 'metrics（balancedAccuracy/confusionMatrix）', 'quality flags'],
  },
  numberline: {
    testType: 'numberline',
    clientObservedFacts: ['线上点击位置比例（responsePosition）', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['逐试次目标数（seed/config 分层序列）', '数字线端点（frozen config）'],
    serverDerivedFacts: ['估计值/绝对误差/符号误差换算', 'metrics（paePercent/biasPercent/withinTenRate）', 'quality flags'],
  },
  arithverify: {
    testType: 'arithverify',
    clientObservedFacts: ['对/错判断响应', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['操作数与呈现结果（seed/config）', '等式真伪（由操作数权威推导）'],
    serverDerivedFacts: ['等式真伪与正确性判定', 'metrics（accuracy/medianRtMs/problemSizeSlopeMs）', 'quality flags'],
  },
  sizecongruity: {
    testType: 'sizecongruity',
    clientObservedFacts: ['左/右侧判断响应', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['数字对与字号条件（seed/config）', '数值较大侧（由数字权威推导）'],
    serverDerivedFacts: ['较大侧与一致性条件判定', 'metrics（sizeCongruityEffectMs/条件RT与正确率）', 'quality flags'],
  },
  delaydiscount: {
    testType: 'delaydiscount',
    clientObservedFacts: ['now/later 选择', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['延迟带与延后全额（frozen config）', '每步即时金额（二分轨迹可由选择权威复核）'],
    serverDerivedFacts: ['二分轨迹校验与无差异点', 'metrics（aucDelayDiscounting/laterChoiceRate）', 'quality flags'],
  },
  gamblingdeck: {
    testType: 'gamblingdeck',
    clientObservedFacts: ['箱选择（A-D）', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['每箱计划内位置（由选择序列权威推导）', '奖惩计划（scoringVersion 钉死）'],
    serverDerivedFacts: ['逐试次净结果', 'metrics（advantageousChoiceRate/netScore/blockTrendSlope/deckChoiceRates）', 'quality flags'],
  },
  symbolmatch: {
    testType: 'symbolmatch',
    clientObservedFacts: ['数字选择', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['符号序列（seed/config 均匀生成）', '符号-数字映射（frozen config）'],
    serverDerivedFacts: ['正确性判定', 'metrics（accuracy/medianRtMs）', 'quality flags'],
  },
  runningspan: {
    testType: 'runningspan',
    clientObservedFacts: ['按序回忆的字母序列', '回忆用时', 'interrupted'],
    runtimeReconstructableFacts: ['呈现序列（seed/config）与呈现时序（frozen config）'],
    serverDerivedFacts: ['目标窗口与串行正确性', 'metrics（runningSpanAccuracy/intrusionRate）', 'quality flags'],
  },
  sentencecheck: {
    testType: 'sentencecheck',
    clientObservedFacts: ['相符/不相符判断', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['形状/颜色事实（seed/config）', '句式模板（frozen config 模板结构）'],
    serverDerivedFacts: ['陈述真伪与正确性判定', 'metrics（accuracy/negationPenaltyMs）', 'quality flags'],
  },
  seqlearn: {
    testType: 'seqlearn',
    clientObservedFacts: ['位置按键选择', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['冻结重复序列与随机块位置（config）', '模式块位置（由序列权威推导）'],
    serverDerivedFacts: ['模式块位置校验与正确性', 'metrics（srtPatternAdvantageMs/条件RT）', 'quality flags'],
  },
  timecopy: {
    testType: 'timecopy',
    clientObservedFacts: ['复制起止按键时长', 'interrupted'],
    runtimeReconstructableFacts: ['目标间隔（seed/config 分层序列）', '复制时长上限（frozen config）'],
    serverDerivedFacts: ['相对误差与方向偏差', 'metrics（meanAbsErrorRatio/biasRatio/withinTwentyRate）', 'quality flags'],
  },
  letternumseries: {
    testType: 'letternumseries',
    clientObservedFacts: ['两段按序回忆输入', '回忆用时', 'interrupted'],
    runtimeReconstructableFacts: ['呈现序列（seed/config）与呈现时序（frozen config）'],
    serverDerivedFacts: ['字母序/数字序串行正确性', 'metrics（overallAccuracy/lettersAccuracy/digitsAccuracy）', 'quality flags'],
  },
  semanticfluency: {
    testType: 'semanticfluency',
    clientObservedFacts: ['自由输入的词序列', '输入用时', 'interrupted'],
    runtimeReconstructableFacts: ['类别轮次（seed/config）', '词库与归一化口径（frozen bank）'],
    serverDerivedFacts: ['归一化匹配/去重/侵入判定', 'metrics（uniqueValidPerTrial/intrusionRate）', 'quality flags'],
  },
  cancellation: {
    testType: 'cancellation',
    clientObservedFacts: ['最终选中的格子集合', '扫描用时', 'interrupted'],
    runtimeReconstructableFacts: ['符号网格与目标集（seed+scan 重建）'],
    serverDerivedFacts: ['命中/漏报/误报求交判定', 'metrics（hitRate/falseAlarmRate）', 'quality flags'],
  },
  trustgame: {
    testType: 'trustgame',
    clientObservedFacts: ['接受/拒绝选择', '决策用时', 'interrupted'],
    runtimeReconstructableFacts: ['提议序列（frozen config）'],
    serverDerivedFacts: ['公平划分判定与接受率', 'metrics（acceptanceRate/unfairAcceptanceRate）', 'quality flags'],
  },
  ufov: {
    testType: 'ufov',
    clientObservedFacts: ['中心判别选择', '周边位置选择', '串联作答用时', 'interrupted'],
    runtimeReconstructableFacts: ['中心图形与周边位置（seed+trialIndex 重建）'],
    serverDerivedFacts: ['中心正确性/周边正确性/双重正确性', 'metrics（dualCorrectRate/centralAccuracy/peripheralAccuracy）', 'quality flags'],
  },
  pursuitrotor: {
    testType: 'pursuitrotor',
    clientObservedFacts: ['在目标上时间', '总追踪时长', 'interrupted'],
    runtimeReconstructableFacts: ['轨道参数（frozen config 圆轨恒速）'],
    serverDerivedFacts: ['追踪时间比换算', 'metrics（onTargetRate）', 'quality flags'],
  },
  visualwm: {
    testType: 'visualwm',
    clientObservedFacts: ['变化判断响应', 'raw RT', 'interrupted'],
    runtimeReconstructableFacts: ['记忆阵列与变化位置（seed 生成 + frozen config set size）'],
    serverDerivedFacts: ['正确性判定', 'metrics（accuracy/K 估计/dPrime）', 'quality flags'],
  },
  maze: {
    testType: 'maze',
    clientObservedFacts: ['路径移动序列', '完成用时', 'interrupted'],
    runtimeReconstructableFacts: ['迷宫结构（seed 生成 + frozen config 尺寸）', '最短路径（BFS）'],
    serverDerivedFacts: ['路径合法性判定', 'metrics（路径效率/完成率）', 'quality flags'],
  },
  auditoryrt: {
    testType: 'auditoryrt',
    clientObservedFacts: ['逐试次 rtMs 与提前/漏失事实', 'interrupted', 'audioLatencyMs 留痕'],
    runtimeReconstructableFacts: ['前瞻期调度（seed 均匀抖动 + frozen config 上下限）', '纯音参数（frozen config）'],
    serverDerivedFacts: ['有效窗口与预期/漏失判定', 'metrics（medianRtMs/rtCv）', 'quality flags'],
  },
  auditorynback: {
    testType: 'auditorynback',
    clientObservedFacts: ['逐试次是否按键与 raw RT', 'interrupted', 'audioLatencyMs 留痕'],
    runtimeReconstructableFacts: ['音序列（服务端按 seed 重建；客户端回显仅审计）', 'n 水平/音集/节奏（frozen config）'],
    serverDerivedFacts: ['命中/误报判定', 'metrics（Hautus d′/hitRate/falseAlarmRate）', 'quality flags（含 stimulusEchoMismatch）'],
  },
  // Task packages added after the original inventory. These declarations describe
  // existing facts only; execution readiness does not grant publication or maturity.
  cogest: {
    testType: 'cogest',
    clientObservedFacts: ['itemId（客户端呈现题号，须按冻结题库校验）', 'responseIndex / null 漏答', 'rtMs / null', 'interrupted'],
    runtimeReconstructableFacts: ['数量估计选择题内容、选项与答案（exact engine/scoring 对应的冻结题库）', 'totalTrials/timeoutMs/validRtFloorMs（frozen config）'],
    serverDerivedFacts: ['题库成员与重复题校验', '正确/错误/漏答判定', 'accuracy/medianRtMs/validRtCount 与 quality flags（按 exact scorer）'],
  },
  logicdeduce: {
    testType: 'logicdeduce',
    clientObservedFacts: ['itemId（客户端呈现题号，须按冻结题库校验）', 'responseIndex / null 漏答', 'rtMs / null', 'interrupted'],
    runtimeReconstructableFacts: ['逻辑推断题内容、选项与答案（exact engine/scoring 对应的冻结题库）', 'totalTrials/timeoutMs/validRtFloorMs（frozen config）'],
    serverDerivedFacts: ['题库成员与重复题校验', '正确/错误/漏答判定', 'accuracy/medianRtMs/validRtCount 与 quality flags（按 exact scorer）'],
  },
  proofread: {
    testType: 'proofread',
    clientObservedFacts: ['itemId（客户端呈现题号，须按冻结题库校验）', 'responseIndex / null 漏答', 'rtMs / null', 'interrupted'],
    runtimeReconstructableFacts: ['文字校对题内容、选项与答案（exact engine/scoring 对应的冻结题库）', 'totalTrials/timeoutMs/validRtFloorMs（frozen config）'],
    serverDerivedFacts: ['题库成员与重复题校验', '正确/错误/漏答判定', 'accuracy/medianRtMs/validRtCount 与 quality flags（按 exact scorer）'],
  },
  readingcomp: {
    testType: 'readingcomp',
    clientObservedFacts: ['itemId（客户端呈现题号，须按冻结题库校验）', 'responseIndex / null 漏答', 'rtMs / null', 'interrupted'],
    runtimeReconstructableFacts: ['阅读理解题内容、选项与答案（exact engine/scoring 对应的冻结题库）', 'totalTrials/timeoutMs/validRtFloorMs（frozen config）'],
    serverDerivedFacts: ['题库成员与重复题校验', '正确/错误/漏答判定', 'accuracy/medianRtMs/validRtCount 与 quality flags（按 exact scorer）'],
  },
  seriescomplete: {
    testType: 'seriescomplete',
    clientObservedFacts: ['itemId（客户端呈现题号，须按冻结题库校验）', 'responseIndex / null 漏答', 'rtMs / null', 'interrupted'],
    runtimeReconstructableFacts: ['序列补全题内容、选项与答案（exact engine/scoring 对应的冻结题库）', 'totalTrials/timeoutMs/validRtFloorMs（frozen config）'],
    serverDerivedFacts: ['题库成员与重复题校验', '正确/错误/漏答判定', 'accuracy/medianRtMs/validRtCount 与 quality flags（按 exact scorer）'],
  },
  wordanalogy: {
    testType: 'wordanalogy',
    clientObservedFacts: ['itemId（客户端呈现题号，须按冻结题库校验）', 'responseIndex / null 漏答', 'rtMs / null', 'interrupted'],
    runtimeReconstructableFacts: ['词语类比题内容、选项与答案（exact engine/scoring 对应的冻结题库）', 'totalTrials/timeoutMs/validRtFloorMs（frozen config）'],
    serverDerivedFacts: ['题库成员与重复题校验', '正确/错误/漏答判定', 'accuracy/medianRtMs/validRtCount 与 quality flags（按 exact scorer）'],
  },
  wordmeaning: {
    testType: 'wordmeaning',
    clientObservedFacts: ['itemId（客户端呈现题号，须按冻结题库校验）', 'responseIndex / null 漏答', 'rtMs / null', 'interrupted'],
    runtimeReconstructableFacts: ['词义判断题内容、选项与答案（exact engine/scoring 对应的冻结题库）', 'totalTrials/timeoutMs/validRtFloorMs（frozen config）'],
    serverDerivedFacts: ['题库成员与重复题校验', '正确/错误/漏答判定', 'accuracy/medianRtMs/validRtCount 与 quality flags（按 exact scorer）'],
  },
  wordproblem: {
    testType: 'wordproblem',
    clientObservedFacts: ['itemId（客户端呈现题号，须按冻结题库校验）', 'responseIndex / null 漏答', 'rtMs / null', 'interrupted'],
    runtimeReconstructableFacts: ['文字应用题内容、选项与答案（exact engine/scoring 对应的冻结题库）', 'totalTrials/timeoutMs/validRtFloorMs（frozen config）'],
    serverDerivedFacts: ['题库成员与重复题校验', '正确/错误/漏答判定', 'accuracy/medianRtMs/validRtCount 与 quality flags（按 exact scorer）'],
  },
  lineangle: {
    testType: 'lineangle',
    clientObservedFacts: ["responseAngle / null", "rtMs / null", "interrupted", "targetAngle/optionAngles（客户端回显；当前 scorer 检查选项合法性，不作 seed 重放）"],
    runtimeReconstructableFacts: ["角度生成规则与 optionCount（exact engine + frozen config）"],
    serverDerivedFacts: ["选项合法性与响应正误", "v2 无向角按 modulo 180 归一化", "accuracy/medianRtMs/timeoutCount/quality flags"],
  },
  embeddedfigures: {
    testType: 'embeddedfigures',
    clientObservedFacts: ["clickedShapeId / null", "rtMs / null", "interrupted", "itemIndex 回显"],
    runtimeReconstructableFacts: ["目标形状与候选图形（exact engine 生成器 + randomSeed + trialIndex）"],
    serverDerivedFacts: ["itemIndex/目标命中判定", "accuracy/medianRtMs/timeoutCount/quality flags"],
  },
  icarmatrix: {
    testType: 'icarmatrix',
    clientObservedFacts: ["responseIndex / null（呈现选项序）", "rtMs / null", "interrupted", "v1 itemIndex；v2/v2.1 trialIndex/bankItemId 回显"],
    runtimeReconstructableFacts: ["v1 seed 生成矩阵；v2/v2.1 冻结题库与 seed 派生题序/选项序（分别绑定 exact engine）"],
    serverDerivedFacts: ["题序/选项映射与正确性", "accuracy/medianRtMs 与版本特有 metrics/quality flags"],
  },
  sharegame: {
    testType: 'sharegame',
    clientObservedFacts: ["given（真实零选择保留）", "rtMs", "interrupted", "v2 response=choice/timeout/omitted；未答 given/rtMs=null"],
    runtimeReconstructableFacts: ["每轮 endowment（frozen config.endowments；payload 回显校验）"],
    serverDerivedFacts: ["给出量合法性", "givingRate/medianDecisionMs 等描述指标，不判正确答案", "v2 answeredRounds/timeoutRounds/omittedRounds 与有效回答分母；无回答指标为 null"],
  },
}

// 当前通用事实（所有任务一致）：完整加密 trial payload、v2 trial envelope qualityEvents、
// randomSeed + frozen config + 五族版本号；任务特有事实单独列出。
const COMMON_CURRENT_CAPTURE = [
  '完整加密 trial payload（服务端留存）',
  'trial envelope qualityEvents（visibility_lost/window_blur/resume/runner_restart）',
  'randomSeed + frozen config + 版本族（engine/scoring/metric/quality/report）',
]

const RESEARCH_CAPTURE_DECLARATIONS: Record<string, CognitiveResearchCaptureDeclaration> = {
  stu_emotion_context: {
    testType: 'stu_emotion_context', currentlyAvailableFacts: ['同一冻结文字题本、作答和省略原因、题意反馈'],
    futureCaptureFacts: ['经批准的朗读便利条件、输入方式（input modality）和适龄性证据'],
  },
  stu_gifted_dynamic: {
    testType: 'stu_gifted_dynamic', currentlyAvailableFacts: ['确认选项、跳过、逐级提示、每次无提示或有提示的尝试', '冻卷、规则域和阶段、已提交首访的哈希及精确回访条件'],
    futureCaptureFacts: ['经批准的输入方式（input modality）与适龄性证据'],
  },
  stu_math_structure: {
    testType: 'stu_math_structure', currentlyAvailableFacts: ['有序作品、跳过与中断', '冻卷题号和四项评分规则'],
    futureCaptureFacts: ['经批准的输入方式（input modality）与适龄性证据'],
  },
  stu_science_evidence: {
    testType: 'stu_science_evidence', currentlyAvailableFacts: ['确认选项、跳过、失焦', '年段、卷型、双域交错题单'],
    futureCaptureFacts: ['经批准的输入方式（input modality）与适龄性证据'],
  },
  stu_creative_problem: {
    testType: 'stu_creative_problem', currentlyAvailableFacts: ['分题作品、顺序及中断', '冻卷及两域作答模式'],
    futureCaptureFacts: ['经批准的输入方式（input modality）与适龄性证据'],
  },
  stu_matrix_hc: {
    testType: 'stu_matrix_hc', currentlyAvailableFacts: ['冻结题本、正式题选项与遗漏原因、任务时限'],
    futureCaptureFacts: ['经独立批准的实际输入方式（input modality）与设备可区分性'],
  },
  stu_logic_hc: {
    testType: 'stu_logic_hc', currentlyAvailableFacts: ['冻结题本、正式题选项与遗漏原因、任务时限'],
    futureCaptureFacts: ['经独立批准的实际输入方式（input modality）与设备可区分性'],
  },
  stu_rotation_hc: {
    testType: 'stu_rotation_hc', currentlyAvailableFacts: ['冻结题本、正式题选项与遗漏原因、任务时限'],
    futureCaptureFacts: ['经独立批准的实际输入方式（input modality）与设备可区分性'],
  },
  stu_challenge_choice: {
    testType: 'stu_challenge_choice', currentlyAvailableFacts: ['精确题本与冻结种子', '校准与执行选项、选择区组、结束原因'],
    futureCaptureFacts: ['独立批准试测中的设备及实际输入方式（input modality）'],
  },
  stu_motive_reengage: {
    testType: 'stu_motive_reengage', currentlyAvailableFacts: ['精确题本与冻结种子', '初次作答、提示或重试选择、后续作答、结束原因'],
    futureCaptureFacts: ['独立批准试测中的设备及实际输入方式（input modality）'],
  },
  stu_learning_judgment: {
    testType: 'stu_learning_judgment', currentlyAvailableFacts: ['精确题本与冻结种子', '判断与识别的对应题号、概率、选项、中断'],
    futureCaptureFacts: ['独立批准试测中的设备及实际输入方式（input modality）'],
  },
  stu_study_allocation: {
    testType: 'stu_study_allocation', currentlyAvailableFacts: ['精确题本与冻结种子', '前后测、条件顺序、自选和指定项目、反馈打开记录'],
    futureCaptureFacts: ['独立批准试测中的设备及实际输入方式（input modality）'],
  },
  fragmentedobjects: {
    testType: 'fragmentedobjects',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐级补全的自由命名、作答方式及整图基线'],
    futureCaptureFacts: ['按事件粒度补充现场命名与代录一致性'],
  },
  pitchdiscrimination: {
    testType: 'pitchdiscrimination',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '可听性确认、听音结束、两音选择及中断'],
    futureCaptureFacts: ['按事件粒度补充独立声学校准与听辨'],
  },
  tonedelaymatch: {
    testType: 'tonedelaymatch',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '播放状态、同异判断及中断'],
    futureCaptureFacts: ['按事件粒度补充实际耳机信号与复述策略'],
  },
  mandarinstory: {testType:'mandarinstory',currentlyAvailableFacts:["分配的故事、完整播放的片段、每题选择或跳过、整篇中断"],futureCaptureFacts:["按事件粒度核实实际设备声学、普通话可懂度与独立听审结果。"]},
  referentialcommunication: {testType:'referentialcommunication',currentlyAvailableFacts:["实际物品、图示大小、通格与背板、指令、所选格、时刻与中断"],futureCaptureFacts:["实际 viewport、视力和图标大小可区分性、中文指令理解及年龄影响。"]},
  faceidentity: {testType:'faceidentity',currentlyAvailableFacts:["实际图像对、几何身份与视角、同人或异人反应、跳过、时刻和中断"],futureCaptureFacts:["实际 viewport、显示对比度和重测资料，目标年龄与真实面孔任务的对应。"]},
  voiceemotion: {testType:'voiceemotion',currentlyAvailableFacts:["冻结声音及目标语气、虚拟声线、完整播放确认、未听清或跳过、所选标签、时刻和中断"],futureCaptureFacts:["按事件粒度核实目标设备声学输出，并收集中文母语者独立盲听、分龄理解和跨真人声线证据。"]},
  picturenarration: {testType:'picturenarration',currentlyAvailableFacts:["冻结提示、作答方式、去标识原作品、施测时间、两份逐维评分及评分人代码"],futureCaptureFacts:["按事件粒度补充独立重评、真实评分者一致性及目标年龄可懂度。"]},
  picturewriting: {testType:'picturewriting',currentlyAvailableFacts:["冻结提示、作答方式、去标识原作品、施测时间、两份逐维评分及评分人代码"],futureCaptureFacts:["按事件粒度补充独立重评、真实评分者一致性及目标年龄可懂度。"]},
  alternativeuses: {testType:'alternativeuses',currentlyAvailableFacts:["冻结提示、作答方式、去标识原作品、施测时间、两份逐维评分及评分人代码"],futureCaptureFacts:["按事件粒度补充独立重评、真实评分者一致性及目标年龄可懂度。"]},
  creativerevision: {testType:'creativerevision',currentlyAvailableFacts:["冻结提示、作答方式、去标识原作品、施测时间、两份逐维评分及评分人代码"],futureCaptureFacts:["按事件粒度补充独立重评、真实评分者一致性及目标年龄可懂度。"]},
  gratingorientation: {testType:'gratingorientation',currentlyAvailableFacts:["使用槽脊等宽的 0.75、1.25、2.00 mm 光栅，按器材标定的恒定接触力垂直压触约一秒，禁止滑动。每宽度八次，纵横各四次。记录器材编号和施测手。"],futureCaptureFacts:["在实体器材与目标人群上按事件粒度核实观察者一致性、未施测原因和重测稳定性。"]},
  smelltasteid: {testType:'smelltasteid',currentlyAvailableFacts:["使用适龄且按说明书准备的商用品；核对批号、效期、禁忌和名称熟悉度。气味按说明间隔，味条单次使用，按说明用水清口。中止或未提供的项目单记。"],futureCaptureFacts:["在实体器材与目标人群上按事件粒度核实观察者一致性、未施测原因和重测稳定性。"]},
  gestureimitation: {testType:'gestureimitation',currentlyAvailableFacts:["主试坐在同侧，使用同侧手，从统一起始位示范一次。两位不同观察者独立在空白评分纸上按三个维度记对错，禁止协商后补记。"],futureCaptureFacts:["在实体器材与目标人群上按事件粒度核实观察者一致性、未施测原因和重测稳定性。"]},
  endstategrip: {testType:'endstategrip',currentlyAvailableFacts:["用同一根 25 cm 长、约 2.5 cm 直径的轻杆及匹配底座。固定支架高度、身体中线和杆的左右颜色，逐次按指令换目标端。记录实际施测手。"],futureCaptureFacts:["在实体器材与目标人群上按事件粒度核实观察者一致性、未施测原因和重测稳定性。"]},
  nineholepeg: {testType:'nineholepeg',currentlyAvailableFacts:["使用同一型号的标准九孔插板、原配九根插柱、收纳盘和秒表。记录型号及器材版本，按厂家规范定位；每次单手连续完成插入和取回，记录掉落。"],futureCaptureFacts:["在实体器材与目标人群上按事件粒度核实观察者一致性、未施测原因和重测稳定性。"]},
  timeorientation: {testType:'timeorientation',currentlyAvailableFacts:["确认真实对象和发展评估用途，移开可见日历。按施测地时区核实日期，先无提示询问，再按先一般线索、后选项的顺序询问未答对的项目。"],futureCaptureFacts:["在实体器材与目标人群上按事件粒度核实观察者一致性、未施测原因和重测稳定性。"]},
  placeorientation: {testType:'placeorientation',currentlyAvailableFacts:["主试先核实此处真实位置及可接受的别称，在纸上备好答案。先开放询问，再给功能线索，最后给备选项，仅登记达到正确的提示级别。"],futureCaptureFacts:["在实体器材与目标人群上按事件粒度核实观察者一致性、未施测原因和重测稳定性。"]},
  personorientation: {testType:'personorientation',currentlyAvailableFacts:["先从获授权的现场参照核实本人及确实熟悉的在场者，认可常用称呼。自身身份和熟人关系分别独立询问，必要时依次给予线索与选择。"],futureCaptureFacts:["在实体器材与目标人群上按事件粒度核实观察者一致性、未施测原因和重测稳定性。"]},
  modelconstruction: {testType:'modelconstruction',currentlyAvailableFacts:["使用边长约 25 mm 的同色方块和两块相同 3×3 底板。主试按指定层高摆好模型，全程保持可见、两板朝向相同。记录学生模型的全部九格。"],futureCaptureFacts:["在实体器材与目标人群上按事件粒度核实观察者一致性、未施测原因和重测稳定性。"]},
  rapidnaming: {testType:'rapidnaming',currentlyAvailableFacts:["图版顺序、总用时、学生的逐格观察分类和中断"],futureCaptureFacts:["按事件粒度收集主试按键时延、观察者一致性、目标年龄图名熟悉度。"]},
  rhythmtapping: {
    testType: 'rhythmtapping',
    currentlyAvailableFacts: ['冻结间隔为 450、500 或 550 毫秒。有声段舍去最初两拍，按最近的节拍槽配对，超窗和重复按键单列。静音段仅计算连续槽间隔。'],
    futureCaptureFacts: ['实测目标键盘的键入时序与声音输出时延，用校准记录检验目标年龄组的敲击重测稳定性。'],
  },
  rotationadapt: {
    testType: 'rotationadapt',
    currentlyAvailableFacts: ['四次基线、十二次旋转、四次撤除，每个四次段均衡四个方向。反馈旋转为左或右 30 度，按扰动方向统一误差符号。'],
    futureCaptureFacts: ['在不同指针设备上测量轨迹定位误差，复核按事件粒度排除异常轨迹后适应量和后效的稳定性。'],
  },
  soundflash: {
    testType: 'soundflash',
    currentlyAvailableFacts: ['每组八种条件各两次，记录声调度时间、实际显示帧回调和作答。相邻双刺激间隔为 83 毫秒，试次间留有间隔。'],
    futureCaptureFacts: ['同步测量屏幕亮度变化和声音输出的物理时差，核对错时试次的排除规则及各条件效应的重测稳定性。'],
  },
  motorretention: {
    testType: 'motorretention',
    currentlyAvailableFacts: ['每段 20 秒，体验、标准、科研每访分别四、六、八段。服务端将训练摘要、复测开始与结束绑定同一学生会话。每五键构成一次尝试，末尾不满五键不算完整序列。'],
    futureCaptureFacts: ['在目标学生中核实实际延迟间隔、两访间的额外练习及缺访原因，检验保持指标的稳定性。'],
  },
  recognitionconfidence: {
    testType: 'recognitionconfidence',
    currentlyAvailableFacts: ['词语和选项、再认反应、信心等级或跳过、阶段起止和中断'],
    futureCaptureFacts: ['实际 input modality、设备显示延迟和分龄信心词理解'],
  },
  delayedjudgment: {
    testType: 'delayedjudgment',
    currentlyAvailableFacts: ['线索和配对词、学习与预测时刻、实际回忆输入、阶段中断'],
    futureCaptureFacts: ['输入法候选与逐字键入时序、材料熟悉度'],
  },
  selectiverestudy: {
    testType: 'selectiverestudy',
    currentlyAvailableFacts: ['自选与固定顺序、各时段实际重学材料、选择与回忆反应、时刻和中断'],
    futureCaptureFacts: ['回忆的逐字键入时序、输入法影响和选材理由'],
  },
  revealedpreference: {
    testType: 'revealedpreference',
    currentlyAvailableFacts: ['呈现的价格、预算及可选组合、实际购买、选择时刻和中断'],
    futureCaptureFacts: ['实际 input modality、各个组合的浏览过程与符号理解'],
  },
  effortdiscount: {
    testType: 'effortdiscount',
    currentlyAvailableFacts: ['收益选项、所选负荷、实际分类项目和反应、起止时刻与中断'],
    futureCaptureFacts: ['实际 input modality、设备切换和区组间疲劳情况'],
  },
  dynamicworld: {
    testType: 'dynamicworld',
    currentlyAvailableFacts: ['操作前后显示的水位、目标、探索行动、关系判断、控制行动及中断'],
    futureCaptureFacts: ['按事件粒度捕获思考策略和界面查看顺序'],
  },
  picturesource: {
    testType: 'picturesource',
    currentlyAvailableFacts: ['图片标识、呈现来源、旧新与来源判断、时刻和中断'],
    futureCaptureFacts: ['设备 viewport 与实际刺激视角、图片熟悉度及分龄重测'],
  },
  posterroradjustment: {
    testType: 'posterroradjustment',
    currentlyAvailableFacts: ['中央方向与侧翼、方向选择、呈现时序、区组、输入方式、抢答和中断'],
    futureCaptureFacts: ['设备 viewport、实际屏显时延及分龄重测稳定性'],
  },
  errorawareness: {
    testType: 'errorawareness',
    currentlyAvailableFacts: ['实际方向反应、反馈前的错误判断、判断起止时刻和中断'],
    futureCaptureFacts: ['按事件粒度核实输入延迟及适龄人群对判断提示的理解'],
  },
  alertingcue: {
    testType: 'alertingcue',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '提示和刺激帧时刻、箭头作答、输入与中断'],
    futureCaptureFacts: ['按事件粒度补充外部校准的呈现和按键记录'],
  },
  hierarchicalshift: {
    testType: 'hierarchicalshift',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '层级提示与刺激时序、圆方选择、输入和中断'],
    futureCaptureFacts: ['按事件粒度补充独立观察的视线转移'],
  },
  factrecall: {
    testType: 'factrecall',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '问题呈现、想起的时刻、键入答案或未答'],
    futureCaptureFacts: ['按事件粒度补充独立评阅异表述及输入法影响'],
  },
  repetitionpriming: {
    testType: 'repetitionpriming',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '整图观察判断、稍后碎片辨认及中断'],
    futureCaptureFacts: ['按事件粒度补充独立觉察到重复或主动复述的过程'],
  },
  axcpt: {
    testType: 'axcpt',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '情境字母与探针时刻、组合选择和原始反应'],
    futureCaptureFacts: ['按事件粒度补充独立观察目标规则保持策略'],
  },
  gradcpt: {
    testType: 'gradcpt',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '渐变阶段、实际绘制帧、按键边沿和中断'],
    futureCaptureFacts: ['按事件粒度补充外部设备校准的显示时序'],
  },
  mot: {
    testType: 'mot',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '校准、帧时序、最终所选目标与中断'],
    futureCaptureFacts: ['按事件粒度补充眼动和观看距离的独立测量'],
  },
  dotratiocomparison: {
    testType: 'dotratiocomparison',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '显示与遮蔽的实际时刻、较多侧选择和中断'],
    futureCaptureFacts: ['按事件粒度补充独立校准实际观看距离和点阵帧曝光'],
  },
  symbolquantity: {
    testType: 'symbolquantity',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '数字或点阵的选择、跳过和中断'],
    futureCaptureFacts: ['按事件粒度记录口头计数策略'],
  },
  hanziwordreading: {
    testType: 'hanziwordreading',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '教师编码的口头表现、自纠及语言背景'],
    futureCaptureFacts: ['按事件粒度记录独立双评和语言背景'],
  },
  orthographicposition: {
    testType: 'orthographicposition',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '所选组合、用时、输入方式与中断'],
    futureCaptureFacts: ['按事件粒度记录部件熟悉度'],
  },
  fractionrelations: {
    testType: 'fractionrelations',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '左右分数与比较选择、中断'],
    futureCaptureFacts: ['按事件粒度记录口头推理或画图策略'],
  },
  timedarithmetic: {
    testType: 'timedarithmetic',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '各题键入答案、跳过、作答时刻和结束原因'],
    futureCaptureFacts: ['按事件粒度记录逐字符键入时序'],
  },
  eventprospective: {
    testType: 'eventprospective',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '卡片行动和时刻、间隔活动与结束回顾'],
    futureCaptureFacts: ['按事件粒度记录独立观察线索扫描或复述'],
  },
  sceneperspective: {
    testType: 'sceneperspective',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '所选视图、用时、输入方式与中断'],
    futureCaptureFacts: ['按事件粒度记录视线转移过程'],
  },
  causalcontrols: {
    testType: 'causalcontrols',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '实验情境内的两次选择及中断'],
    futureCaptureFacts: ['按事件粒度记录口头说明控制变量的过程'],
  },
  beliefaccess: {
    testType: 'beliefaccess',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '三个问题的选择和中断'],
    futureCaptureFacts: ['按事件粒度记录语言理解与阅读过程'],
  },
  countingspan: {
    testType: 'countingspan',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '各屏实际目标数、自报数和相同位置的回忆答案'],
    futureCaptureFacts: ['逐个目标点数的事件粒度记录', '独立观察的复述策略'],
  },
  mandarinphonology: {
    testType: 'mandarinphonology',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '按冻结音频和条件重建的判断记录'],
    futureCaptureFacts: ['外部设备按事件粒度测得的声学起止时刻', '经校准的声压与背景噪声'],
  },
  sentencereadingfluency: {
    testType: 'sentencereadingfluency',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '分龄题目序列、作答轨迹及限时结束情况'],
    futureCaptureFacts: ['阅读过程中按事件粒度记录的视线与回视信息'],
  },
  choicert: {
    testType: 'choicert',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '条件、目标、响应与软件记录的反应时间'],
    futureCaptureFacts: ['外部设备按事件粒度测得的刺激和实际输入时刻'],
  },
  ant: {
    testType: 'ant',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '按条件重建的提示与目标、实际输入方向和反应时间戳'],
    futureCaptureFacts: ['外部光学设备测得的刺激物理呈现时刻', '外部仪器按事件粒度测得的输入设备延迟'],
  },
  'perceptual-confidence': {
    testType: 'perceptual-confidence',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐题目标侧和信号强度、位置判断与序数信心的配对、各阶段的应答用时与输入方式'],
    futureCaptureFacts: ['独立测量的显示对比度与环境光照', '按事件粒度同步的光学曝光记录'],
  },
  enumeration: {
    testType: 'enumeration',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '目标点数、显示参数及软件帧记录、最终估计与滑条操作过程'],
    futureCaptureFacts: ['外部仪器按事件粒度测得的点阵物理曝光时长', '独立测得的真实观看距离'],
  },
  reaction: {
    testType: 'reaction',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次 rtMs/foreperiodMs/inputMode 自报'],
    futureCaptureFacts: ['真实 input modality（事件级区分 mouse/touch/keyboard）', 'device class provenance', 'viewport/dpr', '更细粒度 visibility-resume 序列'],
  },
  memory: {
    testType: 'memory',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['逐级作答按键时序', '真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  stroop: {
    testType: 'stroop',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['响应侧与按键映射事实', '真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  gonogo: {
    testType: 'gonogo',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  cpt: {
    testType: 'cpt',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality（CPT 同时接受 click 与 keyboard，当前不留痕）', 'device provenance', 'viewport/dpr'],
  },
  nback: {
    testType: 'nback',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  corsi: {
    testType: 'corsi',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['逐块点击事件粒度', 'device/pointer provenance', 'viewport/dpr'],
  },
  sst: {
    testType: 'sst',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  taskswitch: {
    testType: 'taskswitch',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  patterncompare: {
    testType: 'patterncompare',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  flanker: {
    testType: 'flanker',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  cardsort: {
    testType: 'cardsort',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  digitbackward: {
    testType: 'digitbackward',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['逐级键入时序', '真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  picturesequence: {
    testType: 'picturesequence',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['逐项拖/点中间态', '实际延迟间隔时长', 'device provenance', 'viewport/dpr'],
  },
  pairedassociate: {
    testType: 'pairedassociate',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['位置选择事件粒度', '实际延迟间隔时长', 'device provenance', 'viewport/dpr'],
  },
  matrix: {
    testType: 'matrix',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['选项排除/改选行为', 'device provenance', 'viewport/dpr'],
  },
  mentalrotation: {
    testType: 'mentalrotation',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  tower: {
    testType: 'tower',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['移动事件粒度与回撤序列核验', 'device/pointer provenance', 'viewport/dpr'],
  },
  trailmaking: {
    testType: 'trailmaking',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次 pointerType/deviceClass 自报（当前最全）'],
    futureCaptureFacts: ['指针事件粒度（per-response modality）', 'viewport/屏幕事实', '更细粒度 visibility 序列'],
  },
  reversallearning: {
    testType: 'reversallearning',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  bart: {
    testType: 'bart',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['泵压间隔事件粒度（payload 有序列，间隔为离线派生）', 'device provenance', 'viewport/dpr'],
  },
  wordlist: {
    testType: 'wordlist',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['逐词键入时序', '输入法中间态', 'device/keyboard provenance'],
  },
  lexicaldecision: {
    testType: 'lexicaldecision',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  emotionrecognition: {
    testType: 'emotionrecognition',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  numberline: {
    testType: 'numberline',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次 responsePosition 与 raw RT'],
    futureCaptureFacts: ['输入通道区分（touch/mouse/keyboard 定位）', 'device provenance', 'viewport/dpr'],
  },
  arithverify: {
    testType: 'arithverify',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次响应与 raw RT'],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  sizecongruity: {
    testType: 'sizecongruity',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次响应与 raw RT'],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  delaydiscount: {
    testType: 'delaydiscount',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次选择与轨迹金额'],
    futureCaptureFacts: ['真实激励（真实货币/积分兑换）', 'device provenance', 'viewport/dpr'],
  },
  gamblingdeck: {
    testType: 'gamblingdeck',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次箱选择'],
    futureCaptureFacts: ['选择前犹豫内的指针轨迹', '真实激励', 'device provenance', 'viewport/dpr'],
  },
  symbolmatch: {
    testType: 'symbolmatch',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次响应与 raw RT'],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  runningspan: {
    testType: 'runningspan',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次回忆序列与用时'],
    futureCaptureFacts: ['逐字母回忆选择时序', '真实 input modality', 'device provenance'],
  },
  sentencecheck: {
    testType: 'sentencecheck',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次响应与 raw RT'],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  seqlearn: {
    testType: 'seqlearn',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次响应与 raw RT'],
    futureCaptureFacts: ['显性觉察自评', '真实 input modality', 'device provenance'],
  },
  timecopy: {
    testType: 'timecopy',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次复制时长'],
    futureCaptureFacts: ['策略自评（默数/节律）', 'device provenance', 'viewport/dpr'],
  },
  letternumseries: {
    testType: 'letternumseries',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次两段回忆输入与用时'],
    futureCaptureFacts: ['逐项回忆选择时序', '真实 input modality', 'device provenance'],
  },
  semanticfluency: {
    testType: 'semanticfluency',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐词输入序列与用时'],
    futureCaptureFacts: ['逐词输入间隔时序', '输入法中间态', 'device/keyboard provenance'],
  },
  cancellation: {
    testType: 'cancellation',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐轮选中格子集与用时'],
    futureCaptureFacts: ['逐格点击时序', '真实 input modality', 'device provenance'],
  },
  trustgame: {
    testType: 'trustgame',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐轮选择与用时'],
    futureCaptureFacts: ['真实接收者与真实激励', '真实 input modality', '决策前犹豫内指针轨迹'],
  },
  ufov: {
    testType: 'ufov',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次两项响应与用时'],
    futureCaptureFacts: ['自适应偏心率轨迹', '眼动数据', '真实 input modality', 'device provenance'],
  },
  pursuitrotor: {
    testType: 'pursuitrotor',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐轮追踪时间与用时'],
    futureCaptureFacts: ['指针轨迹采样', '采样率与延迟', '真实 input modality（mouse/touch 区分）', 'device provenance'],
  },
  visualwm: {
    testType: 'visualwm',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次变化判断与用时'],
    futureCaptureFacts: ['真实 input modality', 'device provenance', 'viewport/dpr'],
  },
  maze: {
    testType: 'maze',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐迷宫移动序列与完成用时'],
    futureCaptureFacts: ['指针/按键轨迹采样', '真实 input modality', 'device provenance'],
  },
  auditoryrt: {
    testType: 'auditoryrt',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次 rtMs/foreperiodMs/audioLatencyMs'],
    futureCaptureFacts: ['音频输出延迟自动校准事实', '真实 input modality（事件级区分 key/pointer）', 'device provenance'],
  },
  auditorynback: {
    testType: 'auditorynback',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '逐试次 responded/rtMs/toneIndex 回显'],
    futureCaptureFacts: ['音频输出延迟自动校准事实', '反应标准（criterion）逐块漂移', '真实 input modality（事件级区分 key/pointer）', 'device provenance'],
  },
  cogest: {
    testType: 'cogest',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'itemId/responseIndex/rtMs/interrupted；数量估计选择题冻结题库身份'],
    futureCaptureFacts: ['真实 input modality', '逐次修改选择事件（当前仅最终响应）', 'device provenance'],
  },
  logicdeduce: {
    testType: 'logicdeduce',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'itemId/responseIndex/rtMs/interrupted；逻辑推断题冻结题库身份'],
    futureCaptureFacts: ['真实 input modality', '逐次修改选择事件（当前仅最终响应）', 'device provenance'],
  },
  proofread: {
    testType: 'proofread',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'itemId/responseIndex/rtMs/interrupted；文字校对题冻结题库身份'],
    futureCaptureFacts: ['真实 input modality', '逐次修改选择事件（当前仅最终响应）', 'device provenance'],
  },
  readingcomp: {
    testType: 'readingcomp',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'itemId/responseIndex/rtMs/interrupted；阅读理解题冻结题库身份'],
    futureCaptureFacts: ['真实 input modality', '逐次修改选择事件（当前仅最终响应）', 'device provenance'],
  },
  seriescomplete: {
    testType: 'seriescomplete',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'itemId/responseIndex/rtMs/interrupted；序列补全题冻结题库身份'],
    futureCaptureFacts: ['真实 input modality', '逐次修改选择事件（当前仅最终响应）', 'device provenance'],
  },
  wordanalogy: {
    testType: 'wordanalogy',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'itemId/responseIndex/rtMs/interrupted；词语类比题冻结题库身份'],
    futureCaptureFacts: ['真实 input modality', '逐次修改选择事件（当前仅最终响应）', 'device provenance'],
  },
  wordmeaning: {
    testType: 'wordmeaning',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'itemId/responseIndex/rtMs/interrupted；词义判断题冻结题库身份'],
    futureCaptureFacts: ['真实 input modality', '逐次修改选择事件（当前仅最终响应）', 'device provenance'],
  },
  wordproblem: {
    testType: 'wordproblem',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'itemId/responseIndex/rtMs/interrupted；文字应用题冻结题库身份'],
    futureCaptureFacts: ['真实 input modality', '逐次修改选择事件（当前仅最终响应）', 'device provenance'],
  },
  lineangle: {
    testType: 'lineangle',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'targetAngle/optionAngles/responseAngle/rtMs/interrupted'],
    futureCaptureFacts: ['真实 input modality', '逐次指针/按键事件（当前仅最终响应）', 'device provenance'],
  },
  embeddedfigures: {
    testType: 'embeddedfigures',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'itemIndex/clickedShapeId/rtMs/interrupted；冻结生成器身份'],
    futureCaptureFacts: ['真实 input modality', '逐次指针/按键事件（当前仅最终响应）', 'device provenance'],
  },
  icarmatrix: {
    testType: 'icarmatrix',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, '版本对应的 itemIndex 或 trialIndex/bankItemId、responseIndex/rtMs/interrupted'],
    futureCaptureFacts: ['真实 input modality', '逐次指针/按键事件（当前仅最终响应）', 'device provenance'],
  },
  sharegame: {
    testType: 'sharegame',
    currentlyAvailableFacts: [...COMMON_CURRENT_CAPTURE, 'endowment/given/rtMs/interrupted；v2 显式 choice/timeout/omitted，不外推为真实金钱转移'],
    futureCaptureFacts: ['真实 input modality', '逐次指针/按键事件（当前仅最终响应）', 'device provenance'],
  },
}

// Private instruments share a frozen form and separately reviewed material. Each entry declares its actual observations and outputs.
function declarePrivateTaskContracts(
  tasks: Record<string, [observed: string, derived: string]>, frozenMaterial: string,
): void {
  for (const [testType, [observed, derived]] of Object.entries(tasks)) {
    SCORING_DECLARATIONS[testType] = {
      testType, clientObservedFacts: [observed], runtimeReconstructableFacts: [frozenMaterial], serverDerivedFacts: [derived],
    }
    RESEARCH_CAPTURE_DECLARATIONS[testType] = {
      testType, currentlyAvailableFacts: [observed, frozenMaterial],
      futureCaptureFacts: ['经独立授权后采集设备和 input modality，以检验施测条件差异'],
    }
  }
}

declarePrivateTaskContracts({
  ecab_conceptabstraction: ['共同点的原话与作答状态', '人工判分后的得分及待评分数'],
  ecab_expressivevocabulary: ['词义解释原话与作答状态', '依据量规得到的得分及待评分数'],
  ecab_factrecall: ['事实问题的作答原文', '匹配词键后的得分及待复核数'],
  ecab_practicalreasoning: ['情境解释原话与作答状态', '人工评分后的得分及有效题数'],
  ecab_patternconstruction: ['拼块、位置及朝向', '构造匹配得分与有效题数'],
  ecab_visualassembly: ['所选部件标识', '组合得分与有效题数'],
  ecab_figuralbalance: ['选定砝码组合', '平衡项作答得分与有效题数'],
  ecab_figuralconcept: ['各行所选图形标识', '分类选择得分与有效题数'],
  ecab_oralarithmetic: ['听题后的数值作答与用时', '数值答案得分与有效题数'],
  ecab_setrelations: ['集合关系判断及所选答案', '前提推理得分与有效题数'],
}, '绑定的私有材料、固定表单题序、题目及计分键或量规')

declarePrivateTaskContracts({
  ecab_matrix: ['选项标识、作答状态与反应时', '正式题正确数、有效题数与反应时分位数'],
  enmr_choice: ['选择项、作答状态与反应时', '矩阵正确数、有效分母及未呈现数'],
  enmr_construction: ['确认提交的部件集合、位置和方向与用时', '构造完成正确数、有效分母与反应时分位数'],
}, '固定卷哈希、矩阵规则、选项顺序或目标部件及呈现顺序')

declarePrivateTaskContracts({
  ecab_auditorydigitpair: ['顺背与倒背分段的回答和播放情况', '分段正确数与广度'],
  ecab_digitforward: ['顺序复述的数字串', '各位置正确数与最大广度'],
  ecab_digitbackward: ['倒序复述的数字串', '逆序位置正确数与最大广度'],
  ecab_digitsequence: ['按升序复述的数字串', '位置正确数、总位置与最大广度'],
  ecab_letternumberreorder: ['按两类重排后的作答序列', '位置正确数、总位置与最大广度'],
  ecab_runningdigits: ['末尾数字的复述序列', '尾段位置正确数与最大广度'],
  ecab_visualsequence: ['依次选择的图形标识', '按呈现位置匹配的正确数与最大广度'],
  ecab_spatialintegration: ['按区块规则选择的位置', '空间整合正确数与有效分母'],
  ecab_symbolcoding: ['各位置输入的编码与计时', '正确率与每分钟正确数'],
  ecab_symbolsearch: ['各行目标有无判断与计时', '正确率与每分钟正确数'],
  ecab_cancellation: ['按图版标记的目标位置和计时', '规则与随机图版的命中和目标数'],
  ecab_quantitynaming: ['主试记录的点阵命名完成情况和计时', '两张图版分别计算的每秒正确数'],
  ecab_rapidnaming: ['主试记录的字词命名完成情况和计时', '两张图版分别计算的每秒正确数'],
  ecab_symbolmeaninglink: ['即时、延迟、再认阶段的回答与时间', '各阶段有效分母及正确数'],
}, '已冻结的刺激顺序、图版或听觉材料、阶段协议与计分规则')

const validateDualContractDeclarations = (): void => {
  const catalogTestTypes = listCatalogTestTypes()
  if (SCORING_DECLARATIONS.fake || RESEARCH_CAPTURE_DECLARATIONS.fake) {
    throw new Error('fake must not have cognitive library dual-contract declarations')
  }
  for (const testType of catalogTestTypes) {
    const scoring = SCORING_DECLARATIONS[testType]
    const capture = RESEARCH_CAPTURE_DECLARATIONS[testType]
    if (!scoring) {
      throw new Error(`Missing cognitive library scoring contract declaration: ${testType}`)
    }
    if (!capture) {
      throw new Error(`Missing cognitive library research capture declaration: ${testType}`)
    }
    // Review Fix 3/4：三类 raw facts 与两类 capture 事实均不得为空。
    for (const [name, list] of [
      ['clientObservedFacts', scoring.clientObservedFacts],
      ['runtimeReconstructableFacts', scoring.runtimeReconstructableFacts],
      ['serverDerivedFacts', scoring.serverDerivedFacts],
      ['currentlyAvailableFacts', capture.currentlyAvailableFacts],
      ['futureCaptureFacts', capture.futureCaptureFacts],
    ] as const) {
      if (list.length === 0) {
        throw new Error(`Cognitive library declaration ${name} must not be empty: ${testType}`)
      }
    }
  }
  if (Object.keys(SCORING_DECLARATIONS).length !== catalogTestTypes.length) {
    throw new Error('Cognitive library scoring contract declarations must cover exactly the catalog')
  }
  if (Object.keys(RESEARCH_CAPTURE_DECLARATIONS).length !== catalogTestTypes.length) {
    throw new Error('Cognitive library research capture declarations must cover exactly the catalog')
  }
}

validateDualContractDeclarations()

export interface DerivedCognitiveScoringContract {
  testType: string
  engineVersion: string
  scoringVersion: string
  metricDefinitionVersion: string
  headlineMetricKey: string | null
  primaryMetricKeys: string[]
  secondaryMetricKeys: string[]
  qualityKeys: string[]
  /** 只从 authoritative v2 TaskDefinition 派生（metrics[key].referenceEligible === true）。 */
  referenceEligibleMetricKeys: string[]
  /** 只从 authoritative evidence mapping 派生。 */
  bundleEligibleMetricKeys: string[]
}

/**
 * 从权威源派生单个任务版本的 scoring contract：
 *  - headline/primary/secondary ← registry reportDefinition
 *  - quality ← registry qualityDefinitions
 *  - referenceEligible ← v2 TaskDefinition（read-only getCognitiveV2TaskDefinition，
 *    不复制 v2 adapter 的 eligibility 计算规则）
 *  - bundleEligible ← evidence-mapping.registry
 */
export const deriveCognitiveScoringContract = (
  testType: string,
  engineVersion: string,
  scoringVersion: string,
): DerivedCognitiveScoringContract => {
  const { registry } = requireCatalogForIdentity(testType, engineVersion, scoringVersion)
  const metricKeys = new Set(Object.keys(registry.metricDefinitions))

  const headlineMetricKey = registry.reportDefinition.headlineMetric ?? null
  if (headlineMetricKey && !metricKeys.has(headlineMetricKey)) {
    throw new Error(`Cognitive library headline metric not defined: ${testType}/${headlineMetricKey}`)
  }
  for (const key of registry.reportDefinition.primaryMetrics) {
    if (!metricKeys.has(key)) {
      throw new Error(`Cognitive library primary metric not defined: ${testType}/${key}`)
    }
  }
  for (const key of registry.reportDefinition.secondaryMetrics) {
    if (!metricKeys.has(key)) {
      throw new Error(`Cognitive library secondary metric not defined: ${testType}/${key}`)
    }
  }

  const v2Definition = getCognitiveV2TaskDefinition(testType, engineVersion, scoringVersion)
  if (!v2Definition) {
    throw new Error(
      `No authoritative v2 task definition for ${testType}/${engineVersion}/${scoringVersion}`,
    )
  }
  const referenceEligibleMetricKeys = Object.entries(v2Definition.metrics)
    .filter(([, metric]) => metric.referenceEligible === true)
    .map(([key]) => key)

  const bundleEligibleMetricKeys = [
    ...new Set(
      listCognitiveEvidenceMappingsForTask(testType, engineVersion, scoringVersion).map(
        (mapping) => mapping.metricKey,
      ),
    ),
  ]

  return {
    testType,
    engineVersion,
    scoringVersion,
    metricDefinitionVersion: registry.metricDefinitionVersion,
    headlineMetricKey,
    primaryMetricKeys: [...registry.reportDefinition.primaryMetrics],
    secondaryMetricKeys: [...registry.reportDefinition.secondaryMetrics],
    qualityKeys: Object.keys(registry.qualityDefinitions),
    referenceEligibleMetricKeys,
    bundleEligibleMetricKeys,
  }
}

export const getScoringContractDeclaration = (
  testType: string,
): CognitiveScoringContractDeclaration | undefined => SCORING_DECLARATIONS[testType]

export const getResearchCaptureDeclaration = (
  testType: string,
): CognitiveResearchCaptureDeclaration | undefined => RESEARCH_CAPTURE_DECLARATIONS[testType]

export const listScoringContractDeclarations = (): CognitiveScoringContractDeclaration[] =>
  listCatalogTestTypes().map((testType) => {
    const declaration = SCORING_DECLARATIONS[testType]
    if (!declaration) {
      throw new Error(`Missing cognitive library scoring contract declaration: ${testType}`)
    }
    return declaration
  })

export const listResearchCaptureDeclarations = (): CognitiveResearchCaptureDeclaration[] =>
  listCatalogTestTypes().map((testType) => {
    const declaration = RESEARCH_CAPTURE_DECLARATIONS[testType]
    if (!declaration) {
      throw new Error(`Missing cognitive library research capture declaration: ${testType}`)
    }
    return declaration
  })
