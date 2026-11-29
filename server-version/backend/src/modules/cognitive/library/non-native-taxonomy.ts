/**
 * Reviewed catalog metadata for immutable source identities. The licensing query
 * binds these entries only to eligible standard code-package or native bundle
 * versions; a matching commercial key on a library or governed row is insufficient.
 */
export interface NonNativeTaxonomyMapping {
  family: 'SCALE' | 'BUNDLE'
  toolKey: string
  version: string
  label: string
  primary?: string
  secondary: readonly string[]
  covered: readonly string[]
  purpose?: string
  aliases: readonly string[]
  metrics: readonly string[]
  rationale: string
}

const everydayExecutive = {
  primary: '07.01', secondary: [], covered: ['05', '07'],
  metrics: ['working_memory', 'inhibition'],
  rationale: '按日常反应抑制检索，同时覆盖工作记忆。两个原分分别描述日常行为，主路径只用于导航。',
} as const

const childObserver = {
  ...everydayExecutive, secondary: ['07.06'],
  rationale: 'CHEXI 家长或教师观察工作记忆与抑制方面的日常困难，工作记忆因子含计划分面。',
} as const

const childMixed = {
  secondary: ['07.01', '07.03'], covered: ['05', '07'], aliases: ['儿童认知控制', 'CHEXI'],
  metrics: ['commissionRate', 'flankerEffectMs', 'working_memory', 'inhibition'],
  rationale: '儿童任务分别测动作克制与干扰控制。工作记忆和日常抑制来自观察者评分，按各自来源解释。',
} as const

export const nonNativeTaxonomyMappings: readonly NonNativeTaxonomyMapping[] = [
  { family: 'SCALE', toolKey: 'adexi_v1', version: '2.0.0', label: '成人日常执行功能（自评）', aliases: ['ADEXI', '成人执行功能问卷'], ...everydayExecutive },
  { family: 'SCALE', toolKey: 'texi_self_en', version: '1.0.0', label: '青少年日常执行功能（英文自评）', aliases: ['TEXI', 'TEXI Self'], ...everydayExecutive },
  { family: 'SCALE', toolKey: 'texi_parent_zh_cn', version: '1.0.0', label: '青少年日常执行功能（英文家长观察）', aliases: ['TEXI', 'TEXI Parent'], ...everydayExecutive },
  { family: 'SCALE', toolKey: 'texi_teacher_zh_cn', version: '1.0.0', label: '青少年日常执行功能（英文教师观察）', aliases: ['TEXI', 'TEXI Teacher'], ...everydayExecutive },
  {
    family: 'SCALE', toolKey: 'mwq5_zh_cn_research', version: '1.0.1', label: '走神问卷（自评）',
    primary: '03.02', secondary: [], covered: ['03'], aliases: ['MWQ', 'MWQ-5', '注意维持'], metrics: ['mind_wandering'],
    rationale: '报告任务无关思维打断专注的频率，以自评方式描述持续注意体验。',
  },
  {
    family: 'SCALE', toolKey: 'mpmi_s22_zh_cn_research', version: '1.0.0', label: '日常记事与提醒习惯（自评）',
    primary: '06.04', secondary: ['15.03'], covered: ['06', '15'], aliases: ['MPMI-s', '前瞻记忆问卷'], metrics: ['pma', 'pmsi', 'pmse'],
    rationale: '自报按时记起未来意图的表现，以及使用内外部提醒策略的频率。各分量表分别解释。',
  },
  {
    family: 'SCALE', toolKey: 'mslq_critical_thinking5_zh_cn_research', version: '1.0.1', label: '课程批判性思考策略（自评）',
    primary: '15.05', secondary: [], covered: ['15'], aliases: ['MSLQ', '批判性思考学习策略'], metrics: ['course_critical_thinking_strategy'],
    rationale: '报告在指定大学课程中使用批判性思考策略的频率。',
  },
  {
    family: 'SCALE', toolKey: 'srlo44_zh_cn_research', version: '1.0.0', label: '在线学习自我调节（自评）',
    primary: '15.05', secondary: [], covered: ['15'], aliases: ['SRL-O', 'SRLO44', '在线学习策略'],
    metrics: ['metacognition', 'online_task_strategies', 'planning_time_management'],
    rationale: '该问卷的学习策略分量表记录元认知、任务策略与计划的自述，同时另测课程信念、情绪与动机。',
  },
  {
    family: 'SCALE', toolKey: 'maia2_37_zh_cn_research', version: '1.0.1', label: '多维内感受觉察（自评）',
    primary: '01.03', secondary: [], covered: ['01'], aliases: ['MAIA-2', '内感受觉察'], metrics: ['noticing', 'body_listening'],
    rationale: '自报注意身体感觉及倾听身体的体验，目录归入身体知觉。报告保留八个原维度，不能据此推断感觉辨别准确率。',
  },
  { family: 'BUNDLE', toolKey: 'texi_parent_observer_zh_cn_v1', version: '1.0.0', label: '青少年日常执行功能（英文家长观察包）', aliases: ['TEXI Parent'], ...everydayExecutive },
  { family: 'BUNDLE', toolKey: 'texi_teacher_observer_zh_cn_v1', version: '1.0.0', label: '青少年日常执行功能（英文教师观察包）', aliases: ['TEXI Teacher'], ...everydayExecutive },
  {
    family: 'BUNDLE', toolKey: 'cognitive_response_inhibition_v1', version: '1.0.0', label: '反应抑制领域画像',
    secondary: ['07.01', '07.02'], covered: ['07'], aliases: ['Go/No-Go 与 SST', '反应抑制组合'], metrics: ['commissionRate', 'ssrtMs'],
    rationale: 'Go/No-Go 测优势动作克制，停止信号测已启动动作的停止。两种任务均在执行控制域内。',
  },
  {
    family: 'BUNDLE', toolKey: 'integrated_gonogo_adexi_adult_zh_cn_v1', version: '1.0.0', label: '成人认知控制与日常自我调节（任务与自评）',
    secondary: ['07.01'], covered: ['05', '07'], aliases: ['成人认知控制组合', 'Go/No-Go ADEXI'],
    metrics: ['commissionRate', 'working_memory', 'inhibition'], rationale: '1.0.0 只含 Go/No-Go 任务和 ADEXI 日常工作记忆与抑制自评。CPT 是后续版本的新增成分。',
  },
  { family: 'BUNDLE', toolKey: 'child_chexi_parent_zh_cn_v1', version: '0.1.0', label: '儿童日常执行功能（家长观察包）', aliases: ['CHEXI 家长'], ...childObserver },
  { family: 'BUNDLE', toolKey: 'child_chexi_teacher_zh_cn_v1', version: '0.1.0', label: '儿童日常执行功能（教师观察包）', aliases: ['CHEXI 教师'], ...childObserver },
  { family: 'BUNDLE', toolKey: 'child_cognitive_control_parent_zh_cn', version: '0.1.0', label: '儿童认知控制（任务与家长观察）', ...childMixed },
  { family: 'BUNDLE', toolKey: 'child_cognitive_control_teacher_zh_cn', version: '0.1.0', label: '儿童认知控制（任务与教师观察）', ...childMixed },
  { family: 'BUNDLE', toolKey: 'child_cognitive_control_parent_teacher_zh_cn', version: '0.1.0', label: '儿童认知控制（任务与家校观察）', ...childMixed },
  {
    family: 'BUNDLE', toolKey: 'child_cognitive_tasks_zh_cn', version: '0.1.0', label: '儿童认知控制（动作克制与干扰控制）',
    covered: ['07'], secondary: ['07.01', '07.03'], aliases: ['儿童认知控制任务', '儿童 Go/No-Go 与 Flanker'],
    metrics: ['commissionRate', 'flankerEffectMs'], rationale: '由 Go/No-Go 与 Flanker 组成，按各自指标解释执行控制下的两个具体过程。',
  },
  {
    family: 'BUNDLE', toolKey: 'working_memory_everyday_adult_zh_cn', version: '0.1.0', label: '成人工作记忆任务与日常体验',
    covered: ['05'], secondary: ['05.02', '05.04'], aliases: ['Corsi 与数字倒背', '工作记忆组合'],
    metrics: ['maxSpan', 'working_memory'], rationale: 'Corsi 和数字倒背分别测空间保持和序列操作，ADEXI 补充自述工作记忆。整包聚焦一个功能域。',
  },
  {
    family: 'BUNDLE', toolKey: 'integrated_gonogo_adexi_adult_zh_cn_v1', version: '1.1.0', label: '成人认知控制与日常自我调节（描述性组合）',
    covered: ['03', '05', '07'], secondary: ['03.02', '07.01'],
    aliases: ['成人认知控制组合', 'Go/No-Go CPT ADEXI'], metrics: ['commissionRate', 'dPrime', 'working_memory', 'inhibition'],
    rationale: 'Go/No-Go 与 CPT-X 跨执行控制与持续注意，ADEXI 补充日常工作记忆与抑制自评。任务和自评结果独立描述。',
  },
  {
    family: 'BUNDLE', toolKey: 'cognitive_self_regulation_adolescent_en_v1', version: '1.0.0', label: '青少年认知控制与日常自我调节（描述性组合）',
    covered: ['03', '05', '07'], secondary: ['03.02', '07.01', '07.03'],
    aliases: ['青少年认知控制组合', 'Go/No-Go CPT Flanker TEXI'], metrics: ['commissionRate', 'dPrime', 'flankerEffectMs', 'working_memory', 'inhibition'],
    rationale: 'CPT-X、Go/No-Go 和 Flanker 分别提供持续注意、动作克制与干扰控制指标，TEXI 为独立日常执行自评。整包仅作跨方法描述。',
  },
  ...['0.1.0', '0.2.0'].map(version => ({
    family: 'BUNDLE' as const, toolKey: 'online_learning_regulation_procrastination_zh_cn', version, label: '在线学习自我调节与拖延（自评组合）',
    covered: ['15'], secondary: ['15.05'], aliases: ['在线学习策略与拖延', 'SRL-O 与 IPS'],
    metrics: ['metacognition', 'online_task_strategies'], rationale: 'SRL-O 的元认知和任务策略可按学习调节检索；IPS 记录日常拖延，组合报告分开呈现。',
  })),
]
