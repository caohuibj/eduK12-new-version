import type { FormDraft, FormQuestion } from '../assessment-core/form/definition'
import framework from './framework.json'
import bank from './items.json'

type Role = 'S' | 'T' | 'P' | 'E'
type Grade = typeof framework.grades[number]
type Item = {
  id: string
  role: string
  subject: string
  bands: string[]
  slot: string
  facet: string
  prompt: string
  opportunity: string
  evidence: string
  boundary: string
  levels: string[]
  bandNotes: Partial<Record<string, string>>
}

const roles = {
  S: { label: '学生评教', role: 'STUDENT' },
  T: { label: '教师自评', role: 'SELF' },
  P: { label: '教师互评', role: 'PEER' },
  E: { label: '专家评教', role: 'EXPERT' },
} as const
const subjects: Record<string, string> = framework.subjects
const items: Item[] = bank
const frequency = ['从未', '有时', '经常', '每次或几乎每次']
const slots = framework.indicators.flatMap(indicator => ['A','B','C'].map(suffix => indicator.code + '-' + suffix))

function coursePool(role: Role, band: string, subject: string): Item[] {
  const applicable = items.filter(item => item.role === role && item.bands.includes(band))
  const base = applicable.filter(item => item.subject === 'GEN')
  const specific = subject === 'GEN' ? [] : applicable.filter(item => item.subject === subject)
  const pool = new Map(base.map(item => [item.slot, item]))
  if (pool.size !== 48 || base.length !== 48 ||
      (subject !== 'GEN' && (specific.length !== 6 || new Set(specific.map(item => item.slot)).size !== 6))) {
    throw new Error('评教候选题位数量异常：' + [role, band, subject].join('/'))
  }
  for (const item of specific) {
    if (!pool.has(item.slot)) throw new Error('学科题缺少对应通用题位：' + item.id)
    pool.set(item.slot, item)
  }
  return slots.map(slot => {
    const item = pool.get(slot)
    if (!item) throw new Error('缺少评教题位：' + slot)
    return item
  })
}

function question(item: Item, role: Role, band: string): FormQuestion {
  const observer = role === 'P' || role === 'E'
  const levels = observer ? item.levels : frequency
  if (levels.length !== 4) throw new Error('缺少四档评分锚点：' + item.id)
  const options = levels.map((label, i) => ({
    optionKey: 'v' + (i + 1), label: observer ? (i + 1) + '档　' + label : label,
  }))
  if (observer) options.push({ optionKey: 'absent', label: '1档　适用且已充分观察，确认应有行为未实施' })
  options.push(
    { optionKey: 'u', label: observer ? '证据不足或超出我的专业判断范围' : '记不清或无法判断' },
    { optionKey: 'na', label: role === 'S' ? '这几节课没有遇到这种情况' : '没有适用情境' },
  )
  // Students see only their band-specific wording. Adult observers also need the
  // opportunity, contextual anchor and evidence pointer when choosing a level.
  const bandNote = item.bandNotes[band]
  if (role !== 'S' && !bandNote) throw new Error('缺少学段提示：' + item.id + '/' + band)
  let prompt = item.prompt
  if (observer) prompt += '\n适用情境：' + item.opportunity + '\n学段提示：' + bandNote + '\n取证提示：' + item.evidence
  if (role === 'T') prompt += '\n回忆提示：' + bandNote
  return { itemKey: item.id.toLowerCase(), type: 'SINGLE', prompt, required: false, options, rows: [] }
}

function instructions(role: Role, course: Grade): string {
  if (role === 'S') return '想一想施测员列出的最近五节这门课。每题都问你自己遇到的事。遇到了这种情况，老师一次也没这样做，可以选“从未”。记不清、没有遇到这种情况，也可以选相应选项。你可以跳过任何一题。'
  if (role === 'T') return '回顾本班这门课最近五节实际授课。按适用时自己实际采用该做法的频率作答。可以参照课堂记录。'
  return '请依据本次指定课次中实际看到或查阅的证据，按每题的四档描述独立判断。片段未覆盖或专业依据不足时选“证据不足”。只有确实不适用才选“没有适用情境”。记录片段时间或材料位置时，请省略师生姓名。' + ' 本年级提示：' + course.context
}

function createForm(role: Role, course: Grade, subject: string, block: string, pool: Item[]) {
  const selected = block === 'full' ? pool : pool.filter(item => block.includes(item.slot.slice(-1).toLowerCase()))
  const title = ['课堂评教', course.grade + '年级', subjects[subject], roles[role].label,
    block === 'full' ? '48题候选卷' : block.toUpperCase() + '题块', '候选试用'].join(' · ')
  const pages: FormDraft['pages'] = []
  for (const indicator of framework.indicators) {
    let page = pages[pages.length - 1]
    if (!page || page.pageKey !== indicator.domain.toLowerCase()) {
      page = {
        pageKey: indicator.domain.toLowerCase(),
        title: role === 'S' ? '第' + (pages.length + 1) + '组' : indicator.domainTitle,
        questions: [],
      }
      if (pages.length === 0) page.description = instructions(role, course)
      pages.push(page)
    }
    const group = selected.filter(item => item.slot.startsWith(indicator.code + '-'))
    page.questions.push(...group.map(item => question(item, role, course.band)))
  }
  if (role !== 'S') {
    pages.push({ pageKey: 'notes', title: '课堂记录（选填）', questions: [{
      itemKey: 'evidence_note', type: 'LONG_TEXT', required: false, maxLength: 1200, options: [], rows: [],
      prompt: role === 'T'
        ? '请选择上面的一项做法，写下当时的任务和你实际做了什么。请省略师生姓名。'
        : '请写下所评题目的关键词、片段时间或材料位置，以及支持该判断的具体表现。请省略师生姓名。',
    }] })
  }
  const definition: FormDraft = { schemaVersion: 2, pages }
  return {
    toolKey: ['ctqi', role.toLowerCase(), 'g' + String(course.grade).padStart(2,'0'), subject.toLowerCase(), block].join('_'),
    title, role: roles[role].role, definition,
    reference: {
      bankVersion: framework.version, frameworkVersion: framework.framework,
      grade: course.grade, band: course.band, subject, block, role, itemCount: selected.length,
      candidatePoolItemIds: pool.map(item => item.id), presentedItemIds: selected.map(item => item.id),
      gradeAdministration: course.administration, courseContext: course.context,
      intendedUse: '外审与认知预试候选；按实际开课启用。各角色按题描述，不计算教学质量总分。',
    },
  }
}

/** Local catalog for review and versioned publication. Listing grants no school access. */
export function* listTeachingEvaluationForms() {
  for (const course of framework.grades) for (const subject of course.subjects) {
    for (const role of Object.keys(roles) as Role[]) {
      const pool = coursePool(role, course.band, subject)
      const blocks = role !== 'S' ? ['full'] : course.grade <= 4 ? ['a','b','c'] : ['ab','ac','bc']
      for (const block of blocks) yield createForm(role, course, subject, block, pool)
    }
  }
}
