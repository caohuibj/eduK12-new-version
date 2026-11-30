# 原生认知测量逐版本分类清单

分类字典 1.0.0。产品源目录包含 114 种任务，合计 140 个已登记的引擎与计分版本组合。表中包含历史版本。管理员在各入口看到的工具取决于当前版本准入和许可状态。

本清单由任务包声明生成。在 `server-version/backend` 执行 `node --import tsx src/scripts/export-cognitive-taxonomy.ts` 可导出当前快照。修订主类、依据或指标时编辑任务的 `governance.ts`。

## 01 感觉与知觉

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 视觉辨别与物体识别 | [目标图形匹配（历史版）](../../server-version/backend/src/modules/cognitive/tasks/embeddedfigures/governance.ts) · `embeddedfigures` | 1.0.0 / 1.0.0 | — | `accuracy` | 旧版用分离的多边形匹配形状，可凭位置、缩放和轮廓线索作答。正确率仅用于描述本版图形匹配。 |
| 视觉辨别与物体识别 | [不完整物体辨认](../../server-version/backend/src/modules/cognitive/tasks/fragmentedobjects/governance.ts) · `fragmentedobjects` | 1.0.0 / 1.0.0 | — | `medianFirstLevel`、`recognizedCount`、`wholeAccuracy` | 同一物体的线索分四级逐渐补全，记录第一次独立命名成功的级别，并用首次出现的其他整图观察命名表现。 |
| 听觉辨别与声音模式识别 | [纯音频率辨别](../../server-version/backend/src/modules/cognitive/tasks/pitchdiscrimination/governance.ts) · `pitchdiscrimination` | 1.0.0 / 1.0.0 | — | `fineAccuracy`、`middleAccuracy`、`wideAccuracy` | 比较两段短纯音的音高，按2%、5%、12%三种频率差分别计分。 |
| 触觉与身体知觉 | [指腹光栅方向辨别](../../server-version/backend/src/modules/cognitive/tasks/gratingorientation/governance.ts) · `gratingorientation` | 1.0.0 / 1.0.0 | — | `thinAccuracy`、`middleAccuracy`、`wideAccuracy` | 主试遮挡学生视线，用商用标定光栅依次接触同一食指指腹，让学生二选一报告槽向。 |
| 嗅味觉辨识 | [实体气味与味质辨识](../../server-version/backend/src/modules/cognitive/tasks/smelltasteid/governance.ts) · `smelltasteid` | 1.0.0 / 1.0.0 | — | `odorAccuracy`、`tasteAccuracy` | 分别呈现四种编号气味材料和四种味条，每次从本通道的四个熟悉名称中选择。 |
| 时间与节律知觉 | [时距复现](../../server-version/backend/src/modules/cognitive/tasks/timecopy/governance.ts) · `timecopy` | 1.0.1 / 1.0.0 | — | `meanAbsErrorRatio`、`withinTwentyRate` | 观察时距后再现相同时长，以复现误差相对于目标时长的比例描述时间知觉。 |
| 多感觉整合 | [声诱发闪光整合](../../server-version/backend/src/modules/cognitive/tasks/soundflash/governance.ts) · `soundflash` | 1.0.0 / 1.0.0 | — | `fissionDifference`、`fusionDifference` | 在声音与闪光一致、冲突及单通道条件下比较闪光数量报告。 |

## 02 视空间加工与导航

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 空间位置与关系 | [线段方向辨别](../../server-version/backend/src/modules/cognitive/tasks/lineangle/governance.ts) · `lineangle` | 1.0.0 / 1.0.0 | — | `accuracy` | 比较线段的朝向并选择匹配项，以匹配正确率描述空间方向辨别。 |
| 空间位置与关系 | [线段方向辨别](../../server-version/backend/src/modules/cognitive/tasks/lineangle/governance.ts) · `lineangle` | 2.0.0 / 2.0.0 | — | `accuracy` | 比较线段的朝向并选择匹配项，以匹配正确率描述空间方向辨别。 |
| 图形分解与空间构造 | [嵌入图形辨认](../../server-version/backend/src/modules/cognitive/tasks/embeddedfigures/governance.ts) · `embeddedfigures` | 1.1.0 / 1.1.0 | 视觉与空间短时保持 | `accuracy` | 记住目标轮廓，在复杂线条背景中找出含该轮廓的图块，按选择正确率描述图形分解表现。 |
| 图形分解与空间构造 | [按模型进行空间构造](../../server-version/backend/src/modules/cognitive/tasks/modelconstruction/governance.ts) · `modelconstruction` | 1.0.0 / 1.0.0 | — | `positionRate`、`relationRate`、`exactModels` | 主试在带方向标记的三乘三底板上摆出模型。学生用相同方块在另一底板复制，完成后逐格记录层高。 |
| 心理旋转与空间变换 | [心理旋转](../../server-version/backend/src/modules/cognitive/tasks/mentalrotation/governance.ts) · `mentalrotation` | 1.0.0 / 1.0.0 | — | `accuracy`、`angleCost` | 判断旋转后的图形是否相同，结合正确率和角度代价描述空间变换。 |
| 空间表象与视角转换 | [场景视角选择](../../server-version/backend/src/modules/cognitive/tasks/sceneperspective/governance.ts) · `sceneperspective` | 1.0.0 / 1.0.0 | — | `zeroAccuracy`、`quarterAccuracy`、`oppositeAccuracy`、`selfChoiceRate` | 同一组物体保持不动，只改变取景位置，按真实观察角度报告正确率；转换题另计算误选自身原视图的比例。 |
| 寻路与空间导航 | [迷宫寻路](../../server-version/backend/src/modules/cognitive/tasks/maze/governance.ts) · `maze` | 1.0.1 / 1.0.1 | 计划与多步组织 | `pathEfficiency`、`completedCount` | 在迷宫中走到目标位置，以路径效率和完成数描述导航与路线规划。 |
| 寻路与空间导航 | [迷宫寻路](../../server-version/backend/src/modules/cognitive/tasks/maze/governance.ts) · `maze` | 1.1.0 / 1.0.1 | 计划与多步组织 | `pathEfficiency`、`completedCount` | 在迷宫中走到目标位置，以路径效率和完成数描述导航与路线规划。 |

## 03 注意

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 警觉与注意准备 | [非空间预警提示反应](../../server-version/backend/src/modules/cognitive/tasks/alertingcue/governance.ts) · `alertingcue` | 1.0.0 / 1.0.0 | — | `alertingBenefitMs`、`warnedOmissions`、`unwarnedOmissions` | 比较同一学生在固定中央位置选择箭头方向时，有无非空间预警的准备时间变化。 |
| 持续注意 | [持续操作测验](../../server-version/backend/src/modules/cognitive/tasks/cpt/governance.ts) · `cpt` | 1.0.0 / 1.0.0 | — | `dPrime`、`omissionRate`、`rtICV` | 在连续呈现中监测特定目标，结合目标辨别、遗漏与反应稳定性描述持续注意。 |
| 持续注意 | [渐变持续操作](../../server-version/backend/src/modules/cognitive/tasks/gradcpt/governance.ts) · `gradcpt` | 1.0.0 / 1.0.0 | — | `omissionRate`、`falseAlarmRate`、`medianRtMs`、`rtSdMs` | 需在不间断的城市与山景渐变中维持既定按键规则，分别观察漏答、误按及个体内正确反应用时波动。 |
| 选择性注意与搜索 | [视觉划消](../../server-version/backend/src/modules/cognitive/tasks/cancellation/governance.ts) · `cancellation` | 1.0.1 / 1.0.0 | — | `hitRate`、`falseAlarmRate` | 在符号阵列中寻找并标记目标，以命中和误选比例描述搜索表现。 |
| 选择性注意与搜索 | [顺序连线](../../server-version/backend/src/modules/cognitive/tasks/trailmaking/governance.ts) · `trailmaking` | 1.0.0 / 1.0.0 | — | `completionTimeMs`、`errorCount` | 按顺序寻找并连接目标，以正确步骤累计用时和错误数描述搜索。含 B 部分的配置还要求交替切换规则。 |
| 选择性注意与搜索 | [顺序连线](../../server-version/backend/src/modules/cognitive/tasks/trailmaking/governance.ts) · `trailmaking` | 1.1.0 / 1.1.0 | — | `completionTimeMs`、`errorCount` | 按顺序寻找并连接目标，以正确步骤累计用时和错误数描述搜索。含 B 部分的配置还要求交替切换规则。 |
| 注意定向与脱离 | [注意网络测验（箭头版）](../../server-version/backend/src/modules/cognitive/tasks/ant/governance.ts) · `ant` | 2.0.0 / 2.0.0 | 警觉与注意准备、干扰控制 | `orientingMeanRtDifferenceMs`、`alertingMeanRtDifferenceMs`、`conflictMeanRtDifferenceMs` | 中央提示与有效空间提示下正确反应的平均用时差反映定向收益。无提示与双提示、侧翼反向与同向的比较分别提供预警和干扰指标。 |
| 分配性注意 | [多目标追踪](../../server-version/backend/src/modules/cognitive/tasks/mot/governance.ts) · `mot` | 2.0.0 / 2.0.0 | — | `trackedRate`、`load2Rate`、`load3Rate`、`load5Rate` | 学生在移动干扰物中同时跟踪多个已标记目标，通过相同运动速度的2、3、5目标条件估计分配注意表现。 |
| 分配性注意 | [中央与周边分配性注意](../../server-version/backend/src/modules/cognitive/tasks/ufov/governance.ts) · `ufov` | 1.0.1 / 1.0.0 | — | `dualCorrectRate`、`centralAccuracy` | 同时辨认中央目标和定位周边目标，以两项均正确的比例描述注意分配。 |
| 注意交替 | [整体与局部目标交替搜索](../../server-version/backend/src/modules/cognitive/tasks/hierarchicalshift/governance.ts) · `hierarchicalshift` | 1.0.0 / 1.0.0 | — | `toGlobalCostMs`、`toLocalCostMs`、`globalSwitchAccuracy`、`localSwitchAccuracy` | 固定圆方反应映射，仅改变需要判断整体轮廓还是组成它的小形状；分别比较转向同一层级与重复该层级。 |

## 04 加工速度与反应时

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 简单反应速度 | [听觉简单反应时](../../server-version/backend/src/modules/cognitive/tasks/auditoryrt/governance.ts) · `auditoryrt` | 1.0.1 / 1.0.0 | — | `medianRtMs` | 听到信号即按键，有效反应中位时反映当前设备与任务下的反应速度。 |
| 简单反应速度 | [视觉简单反应时](../../server-version/backend/src/modules/cognitive/tasks/reaction/governance.ts) · `reaction` | 1.0.0 / 1.0.0 | — | `medianRtMs`、`rtICV` | 视觉信号出现后按键，以有效反应的中位时间和稳定性描述简单反应。 |
| 简单反应速度 | [视觉简单反应时](../../server-version/backend/src/modules/cognitive/tasks/reaction/governance.ts) · `reaction` | 1.0.0 / 1.1.0 | — | `medianRtMs`、`rtICV` | 视觉信号出现后按键，以有效反应的中位时间和稳定性描述简单反应。 |
| 选择反应速度 | [二选／四选反应时](../../server-version/backend/src/modules/cognitive/tasks/choicert/governance.ts) · `choicert` | 1.0.0 / 1.0.0 | — | `twoMedianRtMs`、`fourMedianRtMs`、`fourMinusTwoMs` | 同一受试者在等概率二选和四选条件中根据中央图形选择固定按键，分别观察正确反应的中位用时。 |
| 知觉比较速度 | [图形快速比较](../../server-version/backend/src/modules/cognitive/tasks/patterncompare/governance.ts) · `patterncompare` | 1.0.0 / 1.0.0 | — | `correctPerMinute`、`accuracy` | 在固定时间内快速判断图形是否相同，用单位时间内正确数并结合准确率描述加工速度。 |
| 符号编码与匹配速度 | [符号数字匹配](../../server-version/backend/src/modules/cognitive/tasks/symbolmatch/governance.ts) · `symbolmatch` | 1.0.1 / 1.0.0 | — | `medianRtMs`、`accuracy` | 依照图例完成符号与数字的快速配对，以正确率和用时描述匹配速度。 |

## 05 短时记忆与工作记忆

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 言语与符号短时保持 | [数字顺背](../../server-version/backend/src/modules/cognitive/tasks/memory/governance.ts) · `memory` | 1.0.0 / 1.0.0 | — | `maxSpan`、`levelsPassed` | 原顺序重现数字，按最长正确序列描述言语与符号信息的短时保持。 |
| 言语与符号短时保持 | [数字顺背](../../server-version/backend/src/modules/cognitive/tasks/memory/governance.ts) · `memory` | 1.0.0 / 1.1.0 | — | `maxSpan`、`totalCorrectTrials` | 原顺序重现数字，按最长正确序列描述言语与符号信息的短时保持。 |
| 视觉与空间短时保持 | [空间方块广度](../../server-version/backend/src/modules/cognitive/tasks/corsi/governance.ts) · `corsi` | 1.0.0 / 1.0.0 | — | `maxSpan` | 保持方块位置的出现顺序并按序重现，以最长正确序列描述空间短时保持。 |
| 视觉与空间短时保持 | [视觉颜色变化检测](../../server-version/backend/src/modules/cognitive/tasks/visualwm/governance.ts) · `visualwm` | 1.0.1 / 1.0.0 | — | `accuracy`、`hitRate` | 短暂保持方块颜色并判断探测位置的颜色有无变化，以变化检测的正确率描述视觉保持。 |
| 视觉与空间短时保持 | [视觉颜色变化检测](../../server-version/backend/src/modules/cognitive/tasks/visualwm/governance.ts) · `visualwm` | 1.1.0 / 1.0.0 | — | `accuracy`、`hitRate` | 短暂保持方块颜色并判断探测位置的颜色有无变化，以变化检测的正确率描述视觉保持。 |
| 非言语声音短时保持 | [非言语声音延迟匹配](../../server-version/backend/src/modules/cognitive/tasks/tonedelaymatch/governance.ts) · `tonedelaymatch` | 1.0.0 / 1.0.0 | — | `baselineAccuracy`、`shortDelayHitRate`、`shortDelayFalseAlarmRate`、`longDelayHitRate`、`longDelayFalseAlarmRate` | 先测短间隔同异辨听，再比较延迟1.5秒或4秒后的音高同异判断。每次只需保持一个音。 |
| 信息操作与重排 | [数字倒背](../../server-version/backend/src/modules/cognitive/tasks/digitbackward/governance.ts) · `digitbackward` | 1.0.0 / 1.0.0 | — | `maxSpan`、`totalCorrectTrials` | 保持数字后按逆序重现，以正确倒背的广度与正确试次数描述操作表现。 |
| 信息操作与重排 | [字母数字重排](../../server-version/backend/src/modules/cognitive/tasks/letternumseries/governance.ts) · `letternumseries` | 1.0.1 / 1.0.0 | — | `overallAccuracy`、`lettersAccuracy` | 按要求分别重排混合序列中的数字与字母，以重排正确率描述信息操作。 |
| 工作记忆更新 | [听觉 N-back](../../server-version/backend/src/modules/cognitive/tasks/auditorynback/governance.ts) · `auditorynback` | 1.0.1 / 1.0.0 | — | `dPrime` | 逐音更新参照，判断当前声音是否匹配先前位置，用目标辨别力描述表现。 |
| 工作记忆更新 | [听觉 N-back](../../server-version/backend/src/modules/cognitive/tasks/auditorynback/governance.ts) · `auditorynback` | 1.1.0 / 1.1.0 | — | `dPrime` | 逐音更新参照，判断当前声音是否匹配先前位置，用目标辨别力描述表现。 |
| 工作记忆更新 | [视觉 N-back](../../server-version/backend/src/modules/cognitive/tasks/nback/governance.ts) · `nback` | 1.0.0 / 1.0.0 | — | `dPrimeByN`、`maxReliableN` | 持续更新序列中第 N 个位置的参照，按负荷观察目标辨别表现。 |
| 工作记忆更新 | [动态记忆广度](../../server-version/backend/src/modules/cognitive/tasks/runningspan/governance.ts) · `runningspan` | 1.0.1 / 1.0.0 | — | `runningSpanAccuracy`、`intrusionRate` | 在不定长序列中持续保留最近若干项目，用末段回忆准确率和侵入率描述更新。 |
| 双任务协调与复杂广度 | [儿童计数广度](../../server-version/backend/src/modules/cognitive/tasks/countingspan/governance.ts) · `countingspan` | 1.0.0 / 1.0.0 | — | `countingAccuracy`、`recallPositionAccuracy` | 每组连续数出各屏目标并保持多个数量，结束后按呈现次序回忆。并列点数正确率与逐位置部分得分。 |

## 06 学习与长时记忆

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 情景与来源记忆 | [图片事件顺序记忆](../../server-version/backend/src/modules/cognitive/tasks/picturesequence/governance.ts) · `picturesequence` | 1.0.0 / 1.0.0 | — | `adjacentPairScore`、`learningGain` | 学习并恢复图像事件的顺序，按正确相邻对及多次学习增益描述事件记忆。 |
| 情景与来源记忆 | [图片来源记忆](../../server-version/backend/src/modules/cognitive/tasks/picturesource/governance.ts) · `picturesource` | 1.0.0 / 1.0.0 | — | `sourceAccuracy`、`hitRate`、`falseAlarmRate` | 将物品旧新再认与已认出旧图的来源识别分别计分。 |
| 情景与来源记忆 | [中文词表自由回忆](../../server-version/backend/src/modules/cognitive/tasks/wordlist/governance.ts) · `wordlist` | 1.0.0 / 1.0.0 | — | `immediateAccuracy`、`learningGain`、`delayedRecallAccuracy` | 学习词表并回忆本次呈现的词，按即时回忆、学习增益与延迟回忆指标描述事件记忆。 |
| 联结学习 | [图形位置配对学习](../../server-version/backend/src/modules/cognitive/tasks/pairedassociate/governance.ts) · `pairedassociate` | 1.0.0 / 1.0.0 | — | `learningSlope`、`trialsToCriterion` | 通过重复呈现学习图形与位置的对应，以学习曲线和达标所需轮次描述联结学习。 |
| 语义记忆与知识提取 | [一般事实线索回忆](../../server-version/backend/src/modules/cognitive/tasks/factrecall/governance.ts) · `factrecall` | 1.0.0 / 1.0.0 | — | `recallAccuracy`、`medianRecallMs` | 已学事实的自主线索提取。看到简短问题，想起答案时先按键，再写下事实词或数字。 |
| 前瞻记忆 | [事件线索前瞻记忆](../../server-version/backend/src/modules/cognitive/tasks/eventprospective/governance.ts) · `eventprospective` | 1.0.0 / 1.0.0 | — | `hitRate`、`falseAlarmRate`、`costMs` | 先建立形状分类基线，再编码意图，间隔后在持续分类时自行发现线索并执行特别行动。 |
| 程序与技能学习 | [动作序列技能学习与延迟保持](../../server-version/backend/src/modules/cognitive/tasks/motorretention/governance.ts) · `motorretention` | 1.0.0 / 1.0.0 | — | `trainingGain`、`retentionChange`、`transferDifference` | 在固定时段记录动作序列习得，并以实际跨访次间隔比较保持及迁移。 |
| 内隐与统计学习 | [序列反应学习](../../server-version/backend/src/modules/cognitive/tasks/seqlearn/governance.ts) · `seqlearn` | 1.0.1 / 1.0.0 | — | `srtPatternAdvantageMs`、`accuracy` | 比较重复规律与对照序列中的反应时并结合准确率，观察学习到的位置规律。 |
| 启动与非联结学习 | [知觉重复启动](../../server-version/backend/src/modules/cognitive/tasks/repetitionpriming/governance.ts) · `repetitionpriming` | 1.0.0 / 1.0.0 | — | `seenAccuracy`、`unseenAccuracy`、`primingDifference` | 完整黑白线图呈现1500毫秒后遮去，学生判断使用该物时自己通常是否用双手。穿插两道点数比较，再以固定断线程度从四个名称辨认。A/B表将同组匹配图的已见与未见身份互换。没有辨认出来计为该条件的一次未选对，技术中断和跳过记缺失。 |

## 07 执行控制

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 优势反应克制 | [Go/No-Go 动作克制](../../server-version/backend/src/modules/cognitive/tasks/gonogo/governance.ts) · `gonogo` | 1.0.0 / 1.0.0 | — | `commissionRate`、`dPrime` | 对常见 Go 刺激响应，在 No-Go 刺激出现时克制按键，重点观察误按比例。 |
| 已启动反应停止 | [停止信号任务](../../server-version/backend/src/modules/cognitive/tasks/sst/governance.ts) · `sst` | 1.0.0 / 1.0.0 | — | `ssrtMs`、`pRespondStop` | 在停止信号出现时取消已经准备的动作，以停止反应时估计配合停止试次反应概率解释。 |
| 干扰控制 | [侧翼箭头干扰](../../server-version/backend/src/modules/cognitive/tasks/flanker/governance.ts) · `flanker` | 1.0.0 / 1.0.0 | 选择性注意与搜索 | `flankerEffectMs`、`incongruentAccuracy` | 判断中央箭头并忽略两侧箭头，比较一致与冲突条件下的反应。 |
| 干扰控制 | [数值与字号干扰](../../server-version/backend/src/modules/cognitive/tasks/sizecongruity/governance.ts) · `sizecongruity` | 1.0.1 / 1.0.0 | — | `sizeCongruityEffectMs`、`incongruentAccuracy` | 忽略字号比较数值，通过一致与不一致条件之间的用时差和冲突条件准确率观察干扰控制。 |
| 干扰控制 | [色词干扰](../../server-version/backend/src/modules/cognitive/tasks/stroop/governance.ts) · `stroop` | 1.0.0 / 1.0.0 | — | `stroopEffectMs`、`incongruentAccuracy` | 在颜色与词义冲突时按任务规则作答，根据一致与冲突条件之差描述干扰控制。 |
| 干扰控制 | [色词干扰](../../server-version/backend/src/modules/cognitive/tasks/stroop/governance.ts) · `stroop` | 1.0.0 / 1.1.0 | — | `stroopEffectMs`、`incongruentAccuracy` | 在颜色与词义冲突时按任务规则作答，根据一致与冲突条件之差描述干扰控制。 |
| 任务切换与认知灵活性 | [规则卡片分类](../../server-version/backend/src/modules/cognitive/tasks/cardsort/governance.ts) · `cardsort` | 1.0.0 / 1.0.0 | — | `switchCostRtMs`、`perseverativeErrorRate` | 比较规则切换前后的反应，结合切换代价与沿用旧规则的错误判断转换表现。 |
| 任务切换与认知灵活性 | [任务规则切换](../../server-version/backend/src/modules/cognitive/tasks/taskswitch/governance.ts) · `taskswitch` | 1.0.0 / 1.0.0 | — | `switchCostRtMs`、`switchCostAccuracy` | 比较维持与切换规则试次的正确率和反应时，描述任务切换代价。 |
| 目标维持与规则管理 | [情境线索持续操作 AX-CPT](../../server-version/backend/src/modules/cognitive/tasks/axcpt/governance.ts) · `axcpt` | 1.0.0 / 1.0.0 | — | `bxFalseAlarmRate`、`axHitRate`、`ayErrorRate`、`byErrorRate` | 在常见AX目标引起期待的条件下，保持先前线索并用它判断随后字母。 |
| 计划与多步组织 | [塔式规划](../../server-version/backend/src/modules/cognitive/tasks/tower/governance.ts) · `tower` | 1.0.0 / 1.0.0 | — | `minimumMoveSolveRate`、`excessMoves` | 在移动规则下到达指定目标，以最少步数解题率与额外移动数描述前瞻规划。 |
| 错误监控与行为调整 | [错误后的行为调整](../../server-version/backend/src/modules/cognitive/tasks/posterroradjustment/governance.ts) · `posterroradjustment` | 1.0.0 / 1.0.0 | — | `rtDifferenceMs`、`accuracyDifference` | 比较同一学生错后与对后下一次方向选择的速度与正确率。 |

## 08 推理、问题解决与创造性思维

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 归纳与规则发现 | [项目图形矩阵推理](../../server-version/backend/src/modules/cognitive/tasks/icarmatrix/governance.ts) · `icarmatrix` | 1.0.0 / 1.0.0 | — | `accuracy` | 根据行列图形的变化选择缺失项，按试题正确率描述对图形规律的归纳。 |
| 归纳与规则发现 | [项目图形矩阵推理](../../server-version/backend/src/modules/cognitive/tasks/icarmatrix/governance.ts) · `icarmatrix` | 2.0.0 / 1.0.0 | — | `accuracy` | 根据行列图形的变化选择缺失项，按试题正确率描述对图形规律的归纳。 |
| 归纳与规则发现 | [项目矩阵推理试测版（七题范围）](../../server-version/backend/src/modules/cognitive/tasks/icarmatrix/governance.ts) · `icarmatrix` | 2.1.0 / 1.1.0 | — | `accuracy`、`answeredCount` | 在经审阅的七题范围内选择符合行列规则的缺项，结合有效作答数和正确率描述本次归纳表现。 |
| 归纳与规则发现 | [矩阵规则推理](../../server-version/backend/src/modules/cognitive/tasks/matrix/governance.ts) · `matrix` | 1.0.0 / 1.0.0 | — | `accuracy`、`accuracyByRuleFamily` | 比较矩阵行列的规律并补入缺项，按正确率和规则类型描述归纳表现。 |
| 归纳与规则发现 | [矩阵规则推理](../../server-version/backend/src/modules/cognitive/tasks/matrix/governance.ts) · `matrix` | 1.1.0 / 1.0.0 | — | `accuracy`、`accuracyByRuleFamily` | 比较矩阵行列的规律并补入缺项，按正确率和规则类型描述归纳表现。 |
| 归纳与规则发现 | [数列与字母序列补全](../../server-version/backend/src/modules/cognitive/tasks/seriescomplete/governance.ts) · `seriescomplete` | 1.0.0 / 1.0.0 | — | `accuracy` | 归纳给定数列或字母序列的变化规律并选出下一项，以正确率描述归纳表现。 |
| 归纳与规则发现 | [数列与字母序列补全](../../server-version/backend/src/modules/cognitive/tasks/seriescomplete/governance.ts) · `seriescomplete` | 1.1.0 / 1.1.0 | — | `accuracy` | 归纳给定数列或字母序列的变化规律并选出下一项，以正确率描述归纳表现。 |
| 演绎推理 | [多条件逻辑推断](../../server-version/backend/src/modules/cognitive/tasks/logicdeduce/governance.ts) · `logicdeduce` | 1.0.0 / 1.0.0 | — | `accuracy` | 根据题面给定的条件推出满足约束的选项，以正确率描述推断。 |
| 演绎推理 | [多条件逻辑推断](../../server-version/backend/src/modules/cognitive/tasks/logicdeduce/governance.ts) · `logicdeduce` | 2.0.0 / 2.0.0 | — | `accuracy` | 根据题面给定的条件推出满足约束的选项，以正确率描述推断。 |
| 类比与关系推理 | [词语类比推理](../../server-version/backend/src/modules/cognitive/tasks/wordanalogy/governance.ts) · `wordanalogy` | 1.0.0 / 1.0.0 | 词义与概念知识 | `accuracy` | 理解第一对词的关系并选择结构对应项，以正确率描述关系类比。 |
| 类比与关系推理 | [词语类比推理](../../server-version/backend/src/modules/cognitive/tasks/wordanalogy/governance.ts) · `wordanalogy` | 1.1.0 / 1.1.0 | 词义与概念知识 | `accuracy` | 理解第一对词的关系并选择结构对应项，以正确率描述关系类比。 |
| 因果与假设推理 | [控制变量与因果证据判断](../../server-version/backend/src/modules/cognitive/tasks/causalcontrols/governance.ts) · `causalcontrols` | 1.0.0 / 1.0.0 | — | `comparisonAccuracy`、`conclusionAccuracy` | 控制变量策略与对实验性因果证据的有界解释。 |
| 复杂问题解决 | [动态微世界问题解决](../../server-version/backend/src/modules/cognitive/tasks/dynamicworld/governance.ts) · `dynamicworld` | 1.0.0 / 1.0.0 | — | `relationAccuracy`、`goalRate`、`meanDistance` | 分别观察对有状态、带延迟耦合的双变量系统的关系识别与目标控制。 |
| 发散思维与创意生成 | [多种用途与方案生成](../../server-version/backend/src/modules/cognitive/tasks/alternativeuses/governance.ts) · `alternativeuses` | 1.0.0 / 1.0.0 | — | `fluency`、`flexibility`、`originality` | 固定两分钟面向日常物品提出不同用法；逐条排除重复、离题和不可实施的想法，计算有效数、类别数和题目特定新意。 |
| 创意评价与改进 | [创意评鉴与方案修订](../../server-version/backend/src/modules/cognitive/tasks/creativerevision/governance.ts) · `creativerevision` | 1.0.0 / 1.0.0 | — | `fit`、`improvement`、`originality` | 指出现有方案的一处不足并提交改法和理由。分别评价适切性、实质改进与题目特定新意。 |

## 09 语言与语义知识

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 语音与音韵加工 | [普通话音韵意识](../../server-version/backend/src/modules/cognitive/tasks/mandarinphonology/governance.ts) · `mandarinphonology` | 1.0.0 / 1.0.0 | — | `rimeAccuracy`、`toneAccuracy`、`onsetAccuracy` | 听三个普通话单音节，按指定的声母、韵母或声调选出不同的一项，以各条件有效题的选对比例描述。 |
| 词汇识别与命名 | [中文词汇判断](../../server-version/backend/src/modules/cognitive/tasks/lexicaldecision/governance.ts) · `lexicaldecision` | 1.0.0 / 1.0.0 | — | `dPrime`、`lexicalityEffectMs` | 区分真词与伪词，结合辨别力和词汇性效应描述词汇识别。 |
| 词汇识别与命名 | [快速连续命名](../../server-version/backend/src/modules/cognitive/tasks/rapidnaming/governance.ts) · `rapidnaming` | 1.0.0 / 1.0.0 | — | `elapsedMs`、`correctlyNamedPerSecond`、`errors` | 在已确认熟悉的图版上连续快速提取图名，记录完成时间和错误情况。 |
| 词义与概念知识 | [词义理解](../../server-version/backend/src/modules/cognitive/tasks/wordmeaning/governance.ts) · `wordmeaning` | 1.0.0 / 1.0.0 | — | `accuracy` | 选择与目标词或语境对应的释义，以释义选择正确率描述词义掌握。 |
| 词义与概念知识 | [词义理解](../../server-version/backend/src/modules/cognitive/tasks/wordmeaning/governance.ts) · `wordmeaning` | 1.1.0 / 1.1.0 | — | `accuracy` | 选择与目标词或语境对应的释义，以释义选择正确率描述词义掌握。 |
| 词语提取与言语流畅性 | [类别语义流畅性](../../server-version/backend/src/modules/cognitive/tasks/semanticfluency/governance.ts) · `semanticfluency` | 1.0.1 / 1.0.0 | 语义记忆与知识提取 | `uniqueValidPerTrial`、`intrusionRate` | 限时输入指定类别的词，用词库内有效不重复产词数及侵入率描述提取流畅性。 |
| 词语提取与言语流畅性 | [类别语义流畅性](../../server-version/backend/src/modules/cognitive/tasks/semanticfluency/governance.ts) · `semanticfluency` | 1.1.0 / 1.1.0 | 语义记忆与知识提取 | `matched`、`pending`、`validRounds` | 限时独立产词。冻结词库未收录的有效输入单列待核，允许主试核定类别归属。 |
| 句法与句子理解 | [句图核对](../../server-version/backend/src/modules/cognitive/tasks/sentencecheck/governance.ts) · `sentencecheck` | 1.0.1 / 1.0.0 | — | `accuracy` | 理解句子的含义并与图像事实核对，以匹配判断正确率描述句子理解。 |
| 句法与句子理解 | [句图核对](../../server-version/backend/src/modules/cognitive/tasks/sentencecheck/governance.ts) · `sentencecheck` | 1.1.0 / 1.1.0 | — | `accuracy` | 理解句子的含义并与图像事实核对，以匹配判断正确率描述句子理解。 |
| 话语与叙事理解 | [普通话口头故事理解](../../server-version/backend/src/modules/cognitive/tasks/mandarinstory/governance.ts) · `mandarinstory` | 1.0.0 / 1.0.0 | — | `factCorrect`、`goalCorrect`、`causeCorrect` | 在普通话口头叙事中提取明示信息、理解人物目标并作因果推断。 |
| 语言表达与叙事生成 | [无字图序口头叙事](../../server-version/backend/src/modules/cognitive/tasks/picturenarration/governance.ts) · `picturenarration` | 1.0.0 / 1.0.0 | — | `structure`、`sequence`、`causal` | 看四幅无字图后独立讲述，按目标、尝试、结果与前后连贯性评分。 |

## 10 读写与书面语言

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 字词解码与识字 | [分年级汉字字词认读](../../server-version/backend/src/modules/cognitive/tasks/hanziwordreading/governance.ts) · `hanziwordreading` | 1.0.0 / 1.0.0 | — | `acceptedRate`、`firstCorrectCount`、`selfCorrectedCount` | 学生现场朗读单字与双字词，教师依冻结读音规则独立编码，可分开统计首次正确、自我纠正、错误和未答。 |
| 阅读流畅性 | [分龄中文限时句子默读](../../server-version/backend/src/modules/cognitive/tasks/sentencereadingfluency/governance.ts) · `sentencereadingfluency` | 1.0.0 / 1.0.0 | — | `netCharactersPerMinute`、`netSentencesPerMinute`、`errorRate` | 在连续时限内默读分龄中文句并判定真伪，以扣除错判后的每分钟字数和句数计量速度，同时保留准确性。 |
| 篇章阅读理解 | [短文阅读理解](../../server-version/backend/src/modules/cognitive/tasks/readingcomp/governance.ts) · `readingcomp` | 1.0.0 / 1.0.0 | — | `accuracy` | 阅读短文并回答有关内容的问题，按回答正确率描述篇章理解。 |
| 篇章阅读理解 | [短文阅读理解](../../server-version/backend/src/modules/cognitive/tasks/readingcomp/governance.ts) · `readingcomp` | 1.1.0 / 1.1.0 | — | `accuracy` | 阅读短文并回答有关内容的问题，按回答正确率描述篇章理解。 |
| 字形拼写与正字法 | [汉字部件位置判断](../../server-version/backend/src/modules/cognitive/tasks/orthographicposition/governance.ts) · `orthographicposition` | 1.0.0 / 1.0.0 | — | `horizontalAccuracy`、`verticalAccuracy`、`illegalAcceptanceRate` | 用原创拟字判断限定部件的常见位置，按左右、上下结构报告有效正确率，并以实际位置不合适题数为分母计算误接纳。 |
| 书面表达与写作 | [图序引导中文短文写作](../../server-version/backend/src/modules/cognitive/tasks/picturewriting/governance.ts) · `picturewriting` | 1.0.0 / 1.0.0 | — | `content`、`organization`、`language` | 根据原创图序独立写作，按内容、组织与表达评分，保留手写或键入方式。 |
| 文字校对与修订 | [中文字词校对](../../server-version/backend/src/modules/cognitive/tasks/proofread/governance.ts) · `proofread` | 1.0.0 / 1.0.0 | — | `accuracy` | 找出句子中的用字问题，以校对选择的正确率描述表现。 |
| 文字校对与修订 | [中文字词校对](../../server-version/backend/src/modules/cognitive/tasks/proofread/governance.ts) · `proofread` | 1.1.0 / 1.1.0 | — | `accuracy` | 找出句子中的用字问题，以校对选择的正确率描述表现。 |

## 11 数量认知与数学

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 非符号数量感 | [双点阵数量比辨别](../../server-version/backend/src/modules/cognitive/tasks/dotratiocomparison/governance.ts) · `dotratiocomparison` | 1.0.0 / 1.0.0 | — | `halfAccuracy`、`twoThirdsAccuracy`、`threeQuartersAccuracy` | 短呈现下非符号数量比辨别。短暂看左右两组点，点消失后选择刚才点数更多的一边。 |
| 非符号数量感 | [短时点数判断](../../server-version/backend/src/modules/cognitive/tasks/enumeration/governance.ts) · `enumeration` | 1.0.0 / 1.0.0 | — | `overallAccuracy`、`meanAbsoluteError`、`signedMeanError` | 短时呈现5–9个无符号圆点并掩蔽，以有效作答的完全相符比例、绝对偏差和方向偏差描述数量估计。 |
| 数字符号与数量映射 | [数字与点阵双向匹配](../../server-version/backend/src/modules/cognitive/tasks/symbolquantity/governance.ts) · `symbolquantity` | 1.0.0 / 1.0.0 | — | `numberToDotsAccuracy`、`dotsToNumberAccuracy` | 将阿拉伯数字和点阵精确数量在两个方向匹配，分方向计算正确率。 |
| 数轴与数量估计 | [生活数量级估算](../../server-version/backend/src/modules/cognitive/tasks/cogest/governance.ts) · `cogest` | 1.0.0 / 1.0.0 | 语义记忆与知识提取 | `accuracy` | 结合日常知识选出合理量级，用选中预期答案的比例描述本次估算表现。 |
| 数轴与数量估计 | [生活数量级估算](../../server-version/backend/src/modules/cognitive/tasks/cogest/governance.ts) · `cogest` | 1.1.0 / 1.1.0 | 语义记忆与知识提取 | `accuracy` | 结合日常知识选出合理量级，用选中预期答案的比例描述本次估算表现。 |
| 数轴与数量估计 | [数轴定位估计](../../server-version/backend/src/modules/cognitive/tasks/numberline/governance.ts) · `numberline` | 1.0.1 / 1.0.0 | 数字符号与数量映射 | `paePercent`、`withinTenRate` | 将指定数字定位到数轴，按位置误差及落入误差区间的比例描述数量估计。 |
| 数轴与数量估计 | [数轴定位估计](../../server-version/backend/src/modules/cognitive/tasks/numberline/governance.ts) · `numberline` | 1.1.0 / 1.1.0 | 数字符号与数量映射 | `paePercent`、`withinTenRate` | 将指定数字定位到数轴，按位置误差及落入误差区间的比例描述数量估计。 |
| 算术事实与计算流畅性 | [基础加法验证](../../server-version/backend/src/modules/cognitive/tasks/arithverify/governance.ts) · `arithverify` | 1.0.1 / 1.0.0 | — | `accuracy`、`medianRtMs` | 判断加法算式正误，按正确率和正确反应用时描述运算流畅性。 |
| 算术事实与计算流畅性 | [分龄限时算术答案生成](../../server-version/backend/src/modules/cognitive/tasks/timedarithmetic/governance.ts) · `timedarithmetic` | 1.0.0 / 1.0.0 | — | `correctCount`、`correctPerMinute`、`accuracy` | 参与者连续自行计算并输入整数，在冻结时限下依据正确题数、速率和已答分母观察计算流畅性。 |
| 数学概念与关系 | [分数大小与等值关系](../../server-version/backend/src/modules/cognitive/tasks/fractionrelations/governance.ts) · `fractionrelations` | 1.0.0 / 1.0.0 | — | `magnitudeAccuracy`、`equivalenceAccuracy`、`congruentAccuracy`、`incongruentAccuracy` | 比较同一整体的两个正真分数，区分大小和等值关系，并对不同分子分母结构分项计分。 |
| 数学建模与应用问题 | [数学文字应用题](../../server-version/backend/src/modules/cognitive/tasks/wordproblem/governance.ts) · `wordproblem` | 1.0.0 / 1.0.0 | — | `accuracy` | 从文字条件建立数量关系并计算，以答案正确率描述数学应用问题解决。 |
| 数学建模与应用问题 | [数学文字应用题](../../server-version/backend/src/modules/cognitive/tasks/wordproblem/governance.ts) · `wordproblem` | 2.0.0 / 2.0.0 | — | `accuracy` | 从文字条件建立数量关系并计算，以答案正确率描述数学应用问题解决。 |

## 12 动作认知与感觉运动协调

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 动作模仿与习得性动作 | [有意义与无意义手势模仿](../../server-version/backend/src/modules/cognitive/tasks/gestureimitation/governance.ts) · `gestureimitation` | 1.0.0 / 1.0.0 | — | `meaningfulAccuracy`、`novelAccuracy`、`agreement` | 主试按标准脚本示范，学生观察后模仿，两位现场观察者独立记录手形、方向和顺序。 |
| 动作计划与序列 | [终态舒适性抓握规划](../../server-version/backend/src/modules/cognitive/tasks/endstategrip/governance.ts) · `endstategrip` | 1.0.0 / 1.0.0 | — | `redPlanRate`、`bluePlanRate`、`regrips` | 学生用指定手从水平支架取双色杆，将指定颜色端向下插入底座。主试先记初始拇指朝向，再看最终姿势。 |
| 精细动作与手部灵巧性 | [九孔插板手部灵巧测验](../../server-version/backend/src/modules/cognitive/tasks/nineholepeg/governance.ts) · `nineholepeg` | 1.0.0 / 1.0.0 | — | `leftSeconds`、`rightSeconds`、`drops` | 在九孔插板上单手逐根插满九孔，再逐根取回容器。左右手分别计时。 |
| 视觉运动整合与追踪 | [移动目标追踪](../../server-version/backend/src/modules/cognitive/tasks/pursuitrotor/governance.ts) · `pursuitrotor` | 1.0.1 / 1.0.0 | — | `onTargetRate` | 连续移动指针追随目标，用指针位于目标内的时间比例描述协调。 |
| 动作时序与同步 | [节拍同步与继续敲击](../../server-version/backend/src/modules/cognitive/tasks/rhythmtapping/governance.ts) · `rhythmtapping` | 1.0.0 / 1.0.0 | — | `estimatedAsynchronyMs`、`continuationCv` | 在外部节拍和无声延续两种条件下记录按键时序。 |
| 感觉运动适应 | [视觉反馈旋转适应](../../server-version/backend/src/modules/cognitive/tasks/rotationadapt/governance.ts) · `rotationadapt` | 1.0.0 / 1.0.0 | — | `adaptationDeg`、`aftereffectDeg` | 比较正常反馈、旋转反馈与撤除旋转时的方向误差。 |

## 13 社会与情绪认知

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 面孔与人物身份识别 | [跨视角陌生面孔匹配](../../server-version/backend/src/modules/cognitive/tasks/faceidentity/governance.ts) · `faceidentity` | 1.0.0 / 1.0.0 | — | `sameHitRate`、`falseMatchRate` | 在正面和侧转的陌生虚拟面孔间进行同时身份匹配。 |
| 情绪线索识别 | [面部表情分类](../../server-version/backend/src/modules/cognitive/tasks/emotionrecognition/governance.ts) · `emotionrecognition` | 1.0.0 / 1.0.0 | — | `accuracy`、`balancedAccuracy` | 对冻结的合成面孔作情绪类别判断，按正确率和类别平衡正确率描述表情分类。 |
| 情绪线索识别 | [普通话声音情绪辨认](../../server-version/backend/src/modules/cognitive/tasks/voiceemotion/governance.ts) · `voiceemotion` | 1.0.0 / 1.0.0 | — | `calmRate`、`joyRate`、`sadRate`、`angerRate` | 根据普通话中性句的合成韵律线索辨认四种设计语气。 |
| 心理理论与观点采择 | [错误信念与知识可及性](../../server-version/backend/src/modules/cognitive/tasks/beliefaccess/governance.ts) · `beliefaccess` | 1.0.0 / 1.0.0 | — | `controlledAccuracy`、`falseBeliefAccuracy`、`accessAccuracy` | 在获得或未获得信息时区分事实、人物信念与他人对该信念的推断。 |
| 社会线索与沟通理解 | [共同知识下的指称沟通](../../server-version/backend/src/modules/cognitive/tasks/referentialcommunication/governance.ts) · `referentialcommunication` | 1.0.0 / 1.0.0 | — | `speakerIntrusionRate`、`ruleIntrusionRate` | 根据发话人所在位置和共享视野解释指称，分开记录听从非社会规则时的表现。 |
| 社会规范与公平判断 | [分配公平性回应](../../server-version/backend/src/modules/cognitive/tasks/trustgame/governance.ts) · `trustgame` | 1.0.1 / 1.0.0 | — | `unfairAcceptanceRate`、`acceptanceRate` | 对预设点数分配选择接受或拒绝，以不公平提议接受率及总接受率描述本次回应。 |
| 社会学习与互动决策 | [点数分享决策](../../server-version/backend/src/modules/cognitive/tasks/sharegame/governance.ts) · `sharegame` | 1.0.0 / 1.0.0 | — | `givingRate` | 旧版记录的分配比例把超时计入零分配，仅可描述本版已记录点数。 |
| 社会学习与互动决策 | [点数分享决策](../../server-version/backend/src/modules/cognitive/tasks/sharegame/governance.ts) · `sharegame` | 2.0.0 / 2.0.0 | — | `givingRate`、`answeredRounds` | 仅在明确作出选择的轮次计算点数分配比例，结合有效选择轮数描述分享决策。 |

## 14 价值评估、奖赏学习与决策

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 价值比较与偏好 | [奖励组合的显示偏好选择](../../server-version/backend/src/modules/cognitive/tasks/revealedpreference/governance.ts) · `revealedpreference` | 1.0.0 / 1.0.0 | — | `garpViolations`、`repeatConsistency` | 在不同价格与预算下观察两种虚拟奖励的实际组合选择及其一致性。 |
| 风险与不确定性决策 | [气球风险决策](../../server-version/backend/src/modules/cognitive/tasks/bart/governance.ts) · `bart` | 1.0.0 / 1.0.0 | — | `adjustedPumps`、`explosionCount` | 在一次次充气和兑现之间选择，以已兑现轮次的平均泵数和爆裂数描述本次决策。 |
| 风险与不确定性决策 | [气球风险决策](../../server-version/backend/src/modules/cognitive/tasks/bart/governance.ts) · `bart` | 1.0.0 / 1.1.0 | — | `adjustedPumps`、`explosionCount` | 在一次次充气和兑现之间选择，以已兑现轮次的平均泵数和爆裂数描述本次决策。 |
| 跨期选择与延迟折扣 | [延迟折扣](../../server-version/backend/src/modules/cognitive/tasks/delaydiscount/governance.ts) · `delaydiscount` | 1.0.1 / 1.0.0 | — | `aucDelayDiscounting`、`laterChoiceRate` | 在即时较小与延后较大奖励之间选择，按延后选择比例与折扣指标描述取舍。 |
| 奖惩反馈与强化学习 | [牌组奖惩学习](../../server-version/backend/src/modules/cognitive/tasks/gamblingdeck/governance.ts) · `gamblingdeck` | 1.0.1 / 1.0.0 | 风险与不确定性决策 | `advantageousChoiceRate`、`netScore` | 在选项奖惩反馈中学习，按有利选项选择比例及净收益描述选择调整。 |
| 反转学习与策略适应 | [概率反转学习](../../server-version/backend/src/modules/cognitive/tasks/reversallearning/governance.ts) · `reversallearning` | 1.0.0 / 1.0.0 | 奖惩反馈与强化学习 | `reversalAccuracy`、`reversalCost` | 学习带反馈的选项价值，在价值反转后重新调整，比较反转阶段正确率及反转代价。 |
| 反转学习与策略适应 | [概率反转学习](../../server-version/backend/src/modules/cognitive/tasks/reversallearning/governance.ts) · `reversallearning` | 1.1.0 / 1.0.0 | 奖惩反馈与强化学习 | `reversalAccuracy`、`reversalCost` | 学习带反馈的选项价值，在价值反转后重新调整，比较反转阶段正确率及反转代价。 |
| 努力与收益权衡 | [努力折扣选择](../../server-version/backend/src/modules/cognitive/tasks/effortdiscount/governance.ts) · `effortdiscount` | 1.0.0 / 1.0.0 | — | `choiceRate2`、`choiceRate4`、`choiceRate6` | 以实际执行的规则切换认知负荷观察奖励水平与选择之间的关系。 |

## 15 元认知与自我调节

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 信心判断与校准 | [知觉判断与信心](../../server-version/backend/src/modules/cognitive/tasks/perceptual-confidence/governance.ts) · `perceptual-confidence` | 1.0.0 / 1.0.0 | — | `pairedCount`、`confidence1Count`、`confidence1Correct`、`confidence1Accuracy`、`confidence2Count`、`confidence2Correct`、`confidence2Accuracy`、`confidence3Count`、`confidence3Correct`、`confidence3Accuracy`、`confidence4Count`、`confidence4Correct`、`confidence4Accuracy` | 先判断哪侧有条纹，再报告自己的把握。将同一道题的客观正误和四档信心配对，比较各档题数与正确率。 |
| 元认知辨别力 | [再认判断的信心辨别](../../server-version/backend/src/modules/cognitive/tasks/recognitionconfidence/governance.ts) · `recognitionconfidence` | 1.0.0 / 1.0.0 | — | `type2Auc`、`accuracy` | 在实际对错相配的旧新再认判断中，比较正确与错误判断的信心等级。 |
| 学习判断与记忆监控 | [延迟学习判断](../../server-version/backend/src/modules/cognitive/tasks/delayedjudgment/governance.ts) · `delayedjudgment` | 1.0.0 / 1.0.0 | — | `predictionAuc`、`recallRate` | 将每一条延迟、仅有线索的学习判断与同一项目的实际线索回忆配对。 |
| 错误觉察与自我评估 | [反馈前错误觉察](../../server-version/backend/src/modules/cognitive/tasks/errorawareness/governance.ts) · `errorawareness` | 1.0.0 / 1.0.0 | — | `detectionRate`、`falseAlarmRate` | 实际方向错误发生后，观察学生能否在外部反馈前觉察，同时记录误把正确选择当成错误的次数。 |
| 策略选择与学习调节 | [限时自选重学](../../server-version/backend/src/modules/cognitive/tasks/selectiverestudy/governance.ts) · `selectiverestudy` | 1.0.0 / 1.0.0 | — | `gainDifference`、`weakPicks` | 在相等时间和重学机会下记录实际分配，再比较自选与指定条件的前后回忆变化。 |

## 16 定向功能

| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |
| --- | --- | --- | --- | --- | --- |
| 时间定向 | [现实时间定向分测验](../../server-version/backend/src/modules/cognitive/tasks/timeorientation/governance.ts) · `timeorientation` | 1.0.0 / 1.0.0 | — | `independent`、`cued`、`dateErrorDays` | 在有明确发展评估目的的个别服务中，主试核实当地时间，分别询问日期和星期，登记首次回答及所需提示。 |
| 地点与环境定向 | [现实场所定向分测验](../../server-version/backend/src/modules/cognitive/tasks/placeorientation/governance.ts) · `placeorientation` | 1.0.0 / 1.0.0 | — | `independent`、`cued` | 在有明确发展评估目的的个别服务中，现场核实所在建筑的用途和所在房间的功能，再询问学生。 |
| 人物与自我定向 | [人物与自我定向分测验](../../server-version/backend/src/modules/cognitive/tasks/personorientation/governance.ts) · `personorientation` | 1.0.0 / 1.0.0 | — | `independent`、`cued` | 在有明确发展评估目的的个别服务中，核实身份与现场熟悉者的关系，分别记录自我及人物定向。 |

## 特定配置与模式的分类差异

下列配置与模式组合使用各自的归类依据。其余配置和模式参见上表相应的引擎与计分版本。

| 测验 | 引擎 / 计分 | 配置 | 模式 | 主构念 | 相关构念 | 依据 |
| --- | --- | --- | --- | --- | --- | --- |
| trailmaking | 1.1.0 / 1.1.0 | 1.1.0 | 标准 | 选择性注意与搜索 | 任务切换与认知灵活性 | 自行维持数字与字母的交替顺序，按时限内有效步骤比较 B 与 A 的平均用时。 |
| trailmaking | 1.1.0 / 1.1.0 | 1.1.0 | 科研 | 选择性注意与搜索 | 任务切换与认知灵活性 | 自行维持数字与字母的交替顺序，按时限内有效步骤比较 B 与 A 的平均用时。 |
| trailmaking | 1.0.0 / 1.0.0 | 1.0.0 | 标准 | 选择性注意与搜索 | 任务切换与认知灵活性 | 旧版逐步提示下一目标。B 段交替连接数字与字母，B 与 A 的用时差仅描述有提示条件下的表现。 |
| trailmaking | 1.0.0 / 1.0.0 | 1.0.0 | 科研 | 选择性注意与搜索 | 任务切换与认知灵活性 | 旧版逐步提示下一目标。B 段交替连接数字与字母，B 与 A 的用时差仅描述有提示条件下的表现。 |
| trailmaking | 1.0.0 / 1.0.0 | 1.0.0-report3 | 标准 | 选择性注意与搜索 | 任务切换与认知灵活性 | 旧版逐步提示下一目标。B 段交替连接数字与字母，B 与 A 的用时差仅描述有提示条件下的表现。 |
| trailmaking | 1.0.0 / 1.0.0 | 1.0.0-report3 | 科研 | 选择性注意与搜索 | 任务切换与认知灵活性 | 旧版逐步提示下一目标。B 段交替连接数字与字母，B 与 A 的用时差仅描述有提示条件下的表现。 |
