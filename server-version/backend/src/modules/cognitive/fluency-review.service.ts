import { reportReference } from './professional-report.service'
import { z } from 'zod'
import { prisma } from '../../config/database'
import type { UserRole } from '../../types'
import { getAssignmentForTeacher } from './assignment.service'
import { BAD_REQUEST, CONFLICT, FORBIDDEN } from './cognitive.errors'
import { decryptCognitivePayload, encryptCognitivePayload } from './cognitive.security'
import { decodeSessionTrials } from './export.service'
import { semanticfluencyTrialSchema } from './schemas/semanticfluency.trial'
import { classifyWords } from './tasks/semanticfluency/reviewed'

const decision = z
  .object({
    category: z.enum(['animals', 'fruits']),
    word: z.string().min(1).max(90),
    verdict: z.enum(['included', 'excluded']),
  })
  .strict()
type Decision = z.infer<typeof decision>
export const reviewRecord = z
  .object({ record: z.string().regex(/^CR-[A-F0-9]{24}$/), finishedAt: z.string().datetime() })
  .strict()
export const fluencyReviewInput = reviewRecord
  .extend({
    revision: z.number().int().nonnegative(),
    decisions: z.array(decision).max(2048),
  })
  .strict()
const key = (d: { category: string; word: string }) => d.category + ':' + d.word

export function reviewedWordTotals(words: ReturnType<typeof classifyWords>, decisions: Decision[]) {
  const terms = new Map(words.pending.map((w) => [key(w), w]))
  const verdicts = new Map(decisions.map((d) => [key(d), d.verdict]))
  if (verdicts.size !== decisions.length || decisions.some((d) => !terms.has(key(d))))
    throw BAD_REQUEST('复核只接受本份作答中不重复的待核词。')
  let confirmed = words.matched,
    excluded = 0,
    pending = 0
  for (const [id, word] of terms) {
    const verdict = verdicts.get(id)
    if (verdict === 'included') confirmed += word.count
    else if (verdict === 'excluded') excluded += word.count
    else pending += word.count
  }
  return { confirmed, excluded, pending }
}

export async function fluencyReview(
  actor: { userId: string; role: UserRole },
  assignmentId: string,
  locator: z.infer<typeof reviewRecord>,
  input?: z.infer<typeof fluencyReviewInput>,
) {
  const assignment = await getAssignmentForTeacher(actor.userId, actor.role, assignmentId)
  if (
    !assignment.listedStandalone ||
    assignment.reportPackageLocked ||
    assignment.config.testType !== 'semanticfluency' ||
    assignment.config.engineVersion !== '1.1.0' ||
    assignment.config.scoringVersion !== '1.1.0'
  )
    throw FORBIDDEN('此分配不支持独立逐词复核。')
  const where = {
    assignmentId,
    status: 'COMPLETED' as const,
    compositeAttemptId: null,
    testType: 'semanticfluency',
    engineVersion: '1.1.0',
    scoringVersion: '1.1.0',
  }
  const candidates = await prisma.cognitiveSession.findMany({
    where: { ...where, finishedAt: new Date(locator.finishedAt) },
    select: { id: true },
  })
  const target = candidates.find((s) => reportReference(assignmentId, s.id) === locator.record)
  if (!target) throw FORBIDDEN('此分配没有可复核的这份作答。')
  const session = await prisma.cognitiveSession.findFirstOrThrow({
    where: { ...where, id: target.id },
    select: {
      id: true,
      attemptNo: true,
      runtimeGeneration: true,
      finishedAt: true,
      rawSubmissions: {
        select: {
          attemptEpoch: true,
          trialCount: true,
          payloadEncrypted: true,
          payloadSchemaVersion: true,
          encodingVersion: true,
        },
      },
      trials: { select: { trialIndex: true, payloadEncrypted: true }, orderBy: { trialIndex: 'asc' } },
    },
  })
  const trials = decodeSessionTrials(session)
  if (!trials.length) throw CONFLICT('缺少可复核的原始作答。')
  const words = classifyWords(trials.map((t) => semanticfluencyTrialSchema.parse(t.payload)))
  async function readLatest() {
    const [row] = await prisma.$queryRaw<Array<{ revision: number; decisions_encrypted: string }>>`
      SELECT revision, decisions_encrypted FROM cognitive_fluency_reviews WHERE session_id=${session.id}
      ORDER BY revision DESC LIMIT 1`
    return {
      revision: row?.revision ?? 0,
      decisions: row ? z.array(decision).parse(decryptCognitivePayload(row.decisions_encrypted)) : [],
    }
  }
  let { revision, decisions } = await readLatest()
  if (input) {
    reviewedWordTotals(words, input.decisions)
    const canonical = (values: Decision[]) =>
      JSON.stringify([...values].sort((a, b) => key(a).localeCompare(key(b))))
    const proposed = canonical(input.decisions)
    if (canonical(decisions) !== proposed) {
      if (revision !== input.revision) throw CONFLICT('已有较新的复核。请重新读取后再保存。')
      const stored =
        await prisma.$executeRaw`INSERT INTO cognitive_fluency_reviews(session_id, revision, author_id, decisions_encrypted)
        VALUES (${session.id}, ${revision + 1}, ${actor.userId}, ${encryptCognitivePayload(input.decisions)})
        ON CONFLICT (session_id,revision) DO NOTHING`
      if (!stored) {
        const current = await readLatest()
        if (canonical(current.decisions) !== proposed) throw CONFLICT('已有较新的复核。请重新读取后再保存。')
        revision = current.revision
      } else {
        revision++
      }
      decisions = input.decisions
    }
  }
  return {
    record: locator.record,
    revision,
    finishedAt: locator.finishedAt,
    words: words.pending,
    decisions,
    matched: words.matched,
    ...reviewedWordTotals(words, decisions),
  }
}
