import type { MathSupportBand, MathSupportTool } from './catalog'
import { getMathSupportScaleDraft } from './scale-materials'

const reusedScales: Record<string, string> = {
  academic_self_efficacy_mathematics_zh_cn: '数学自我效能',
  value_cost_mathematics_zh_cn: '数学价值与成本',
  academic_self_concept_mathematics_zh_cn: '数学自我概念',
  domain_fixed_mindset_mathematics_zh_cn: '数学固定信念',
  teacher_subject_liking_mathematics_zh_cn: '学生感知教师的学科喜好',
  tutoring_necessity_mathematics_zh_cn: '数学补习必要性信念',
}
const cognitive: Record<string, string> = {
  ml_number_relations: '数量与关系', ml_representation_model: '表征与建模', ml_reasoning_evidence: '推理与证据',
  ml_math_challenge: '数学挑战选择', ml_math_reengage: '数学错误后的继续尝试',
  ml_math_monitor: '数学新规则学习判断', ml_math_restudy: '数学重学选择与表现变化',
  symbolquantity: '数字与数量匹配', numberline: '数轴估计', timedarithmetic: '限时运算',
  fractionrelations: '分数关系', wordproblem: '数学应用题',
}
const formTitles: Record<string, string> = {
  STUDENT_CONTEXT: '学习情境与目标', STUDENT_END: '结束时的学习感受', STUDENT_INTERVIEW: '学前辅助访谈',
  PARENT_CONTEXT: '家庭学习情境', TEACHER_CLASS_CONTEXT: '课堂学习情境', TEACHER_OBSERVER_CONTEXT: '学生观察情境',
}

export function mathSupportToolLabel(tool: MathSupportTool, band: MathSupportBand) {
  if (tool.testType && cognitive[tool.testType]) return cognitive[tool.testType]
  if (tool.kind === 'FORM_SECTION') return formTitles[tool.respondentPurpose] ?? '学习情境表'
  if (tool.kind === 'SITUATIONAL') return tool.respondentPurpose.includes('PARENT') ? '家庭学习支持情境' : '数学课堂支持情境'
  if (tool.kind === 'SCALE' && tool.origin === 'NEW') return getMathSupportScaleDraft(tool.id, band).title
  return reusedScales[tool.toolKey ?? ''] ?? '现有数学量表'
}
