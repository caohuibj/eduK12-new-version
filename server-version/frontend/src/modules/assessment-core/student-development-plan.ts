export const roleNames: Record<string, string> = {
  student: '学生', parent: '家长', teacher: '教师', school_proctor: '学校主试',
  psychologist_or_authorized_reviewer: '心理教师或授权审核人员',
}
export const subjectNames: Record<string, string> = {
  general: '通用', mathematics: '数学', chinese: '语文', english: '英语', physics: '物理', chemistry: '化学',
  biology: '生物', science: '科学', technology: '技术',
}
export const bandNames: Record<string, string> = { G46: '小学四至六年级', G79: '初中', G1012: '高中' }

export interface StudentDevelopmentPlan {
  planKey: string
  version: string
  title: string
  maturity: 'DRAFT_PILOT' | 'HOLD'
  band: string[]
  subjects: string[]
  roles: string[]
  annualLimit: number | null
  blockers: string[]
}
export const planVersionKey = (plan: StudentDevelopmentPlan) => `${plan.planKey}:${plan.version}`
