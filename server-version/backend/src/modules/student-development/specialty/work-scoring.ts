import { z } from 'zod'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { StudentDevelopmentProtocolError } from '../private-bank'
import type { WorkItem } from './materials'
import type { WorkResponse } from './work-plans'
import { validateWorkResponse } from './work-plans'

// Existing S4 publications freeze this rubric through their Cognitive scoring identity.
export const workRubricV1 = Object.freeze({
  version: '1.0.0' as const, scoringVersion: '1.0.0', resolve: resolveWorkReview, summarize: summarizeWorkEvidence,
  stage(itemId: string): WorkItem['stage'] {
    // These exact IDs were checked against the frozen bank when the review was assigned.
    const match = /^(G05|G07)-[AB]-G(?:46|79|1012)-(FORMAL|DIVERGE|REVISE|DESIGN)-[0-9]{3}$/.exec(itemId)
    if (!match || (match[1] === 'G05') !== (match[2] === 'FORMAL')) return fail()
    return match[2] as WorkItem['stage']
  },
})
export const workRubricVersion = workRubricV1.version
export const ideaCategories = ['组织标记', '容器承载', '工具功能', '艺术表达', '游戏学习', '环境保护', '其他'] as const
const binary = z.union([z.literal(0), z.literal(1)])
const ternary = z.union([z.literal(0), z.literal(1), z.literal(2)])
const categories = z.enum(ideaCategories)
const ideaValidity = z.object({ valid: z.boolean(), duplicateOf: z.number().int().nonnegative().nullable(),
  category: categories.nullable(), novelty: ternary.nullable(), categoryNote: z.string().trim().min(1).max(120).nullable() }).strict()
const mathPoints = z.object({ point1: binary, point2: binary, point3: binary, point4: binary }).strict()
const revisionPoints = z.object({ issue: ternary, fit: ternary, improvement: ternary, test: ternary }).strict()
const designPoints = z.object({ diversity: ternary, constraints: ternary, reasoning: ternary, test: ternary }).strict()
const ideaScores = z.object({ ideas: z.array(ideaValidity).min(1).max(12) }).strict()
export type IdeaRating = z.infer<typeof ideaValidity>
export type WorkRating = z.infer<typeof mathPoints> | z.infer<typeof revisionPoints> | z.infer<typeof designPoints> | z.infer<typeof ideaScores>
type CriterionScore = number | boolean | string | null
export type RatingDecisions = Readonly<Record<string, CriterionScore>>

const fail = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }

export function bindWorkArtifact(item: WorkItem, raw: unknown) {
  const response = validateWorkResponse(item, raw)
  return { itemId: item.id, response, artifactDigest: canonicalHash({ itemId: item.id, response, rubricVersion: workRubricVersion }) }
}

function validateIdea(idea: IdeaRating, index: number, rated: readonly IdeaRating[]) {
  if (idea.duplicateOf !== null && (idea.duplicateOf >= index || !rated[idea.duplicateOf]?.valid)) return fail()
  if (!idea.valid && (idea.category !== null || idea.novelty !== null || idea.categoryNote !== null)) return fail()
  if (idea.valid && (!idea.category || idea.duplicateOf !== null || idea.novelty === null
    || (idea.category === '其他') !== Boolean(idea.categoryNote))) return fail()
}

export function normalizeWorkRating(stage: WorkItem['stage'], response: WorkResponse, value: unknown): RatingDecisions {
  if (stage === 'DIVERGE') {
    const rating = ideaScores.safeParse(value)
    if (!rating.success || !('ideas' in response) || rating.data.ideas.length !== response.ideas.length) return fail()
    const { ideas } = rating.data
    ideas.forEach((idea, index) => validateIdea(idea, index, ideas))
    return Object.fromEntries(ideas.flatMap((idea, index) => Object.entries(idea).filter(([key]) => key !== 'categoryNote')
      .map(([key, score]) => [index + '.' + key, score] as const)))
  }
  if (!('text' in response)) return fail()
  const schema = stage === 'FORMAL' ? mathPoints : stage === 'REVISE' ? revisionPoints : designPoints
  const rating = schema.safeParse(value)
  return rating.success ? rating.data : fail()
}

export function disputedWorkCriteria(first: RatingDecisions, second: RatingDecisions) {
  const keys = Object.keys(first).sort()
  if (keys.length !== Object.keys(second).length || keys.some(key => !Object.prototype.hasOwnProperty.call(second, key))) return fail()
  return keys.filter(key => first[key] !== second[key])
}

/** Preserve both independent reviews. Final facts use the third review only on disputed criteria. */
export function resolveWorkReview(
  stage: WorkItem['stage'], response: WorkResponse, first: unknown, second: unknown, third?: unknown,
) {
  const left = normalizeWorkRating(stage, response, first)
  const right = normalizeWorkRating(stage, response, second)
  const disputed = disputedWorkCriteria(left, right)
  if (!disputed.length) {
    if (third !== undefined) return fail()
    return { status: 'REVIEWED' as const, disputed, resolved: left }
  }
  if (third === undefined) return { status: 'PENDING_REVIEW' as const, disputed, resolved: null }
  const reviewed = normalizeWorkRating(stage, response, third)
  const resolved = { ...left }
  for (const key of disputed) resolved[key] = reviewed[key]
  if (stage === 'DIVERGE' && 'ideas' in response) {
    const notes = ideaScores.parse(third).ideas
    const sourceNotes = ideaScores.parse(first).ideas
    const ideas = response.ideas.map((_, index) => {
      const category = resolved[index + '.category'] as IdeaRating['category']
      return { valid: resolved[index + '.valid'] as boolean, duplicateOf: resolved[index + '.duplicateOf'] as number | null,
        category, novelty: resolved[index + '.novelty'] as IdeaRating['novelty'],
        categoryNote: category === '其他' ? (notes[index].categoryNote ?? sourceNotes[index].categoryNote) : null }
    })
    ideas.forEach((idea, index) => validateIdea(idea, index, ideas))
  }
  return { status: 'REVIEWED' as const, disputed, resolved }
}

type ReviewedWork = { stage: WorkItem['stage']; resolved: RatingDecisions | null }
const mean = (values: number[], minimum: number) => values.length >= minimum
  ? values.reduce((sum, next) => sum + next, 0) / values.length : null

function scoreIdeas(resolved: RatingDecisions) {
  const valid = Object.keys(resolved).filter(key => key.endsWith('.valid') && resolved[key] === true).map(key => key.split('.')[0])
  const flexibility = new Set(valid.map(index => resolved[index + '.category'])).size
  const novelty = mean(valid.map(index => Number(resolved[index + '.novelty'])), 1)
  return { fluency: valid.length, flexibility, novelty }
}

export function summarizeWorkEvidence(reviewed: readonly ReviewedWork[]) {
  const math = reviewed.filter(row => row.stage === 'FORMAL' && row.resolved)
  const mathPoints = math.reduce((total, row) => total + Object.values(row.resolved!).reduce<number>((sum, rating) => sum + Number(rating), 0), 0)
  const ideas = reviewed.filter(row => row.stage === 'DIVERGE' && row.resolved).map(row => scoreIdeas(row.resolved!))
  const byCriterion = (stage: 'REVISE' | 'DESIGN', keys: string[]) => {
    const rows = reviewed.filter(row => row.stage === stage && row.resolved)
    return Object.fromEntries(keys.map(key => [key, { reviewed: rows.length, mean: mean(rows.map(row => Number(row.resolved![key])), 2) }]))
  }
  const novelty = ideas.flatMap(row => row.novelty === null ? [] : [row.novelty])
  return {
    math: { reviewed: math.length, points: mathPoints, maximum: 4 * math.length,
      ratio: math.length >= 4 ? mathPoints / (4 * math.length) : null },
    diverge: { reviewed: ideas.length, fluency: mean(ideas.map(row => row.fluency), 2),
      flexibility: mean(ideas.map(row => row.flexibility), 2), noveltyN: novelty.length, novelty: mean(novelty, 2) },
    revise: byCriterion('REVISE', ['issue', 'fit', 'improvement', 'test']),
    design: byCriterion('DESIGN', ['diversity', 'constraints', 'reasoning', 'test']),
  }
}
