import { createHash } from 'node:crypto'
import { z } from 'zod'
import { prisma } from '../../../config/database'
import { BAD_REQUEST, CONFLICT, FORBIDDEN } from '../cognitive.errors'
import { trialSchema } from '../tasks/motorretention/schema'
import { boutDuration, digestFields, minDelay, maxDelay } from '../tasks/motorretention/protocol'
const digest = z.string().regex(/^[0-9a-f]{64}$/)
export const clockRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }).strict(),
  z.object({ action: z.literal('seal'), digest }).strict(),
  z.object({ action: z.literal('open') }).strict(),
  z.object({ action: z.literal('close'), digest }).strict(),
  z.object({ action: z.literal('omit'), digest }).strict(),
])
interface Clock {
  omission_digest: string | null
  training_digest: string
  sealed_at: Date
  opened_at: Date | null
  return_digest: string | null
  closed_at: Date | null
}
export async function motorVisitClock(userId: string, id: string, value: unknown) {
  const request = clockRequest.parse(value)
  return prisma.$transaction(async (tx) => {
    const [session] = await tx.$queryRaw<
      { id: string; createdAt: Date }[]
    >`SELECT id,created_at AS "createdAt" FROM cognitive_sessions WHERE id=${id} AND user_id=${userId}
 AND test_type='motorretention' AND engine_version='1.0.0' AND scoring_version='1.0.0' AND config_version='1.0.0'
 AND status='IN_PROGRESS' AND assignment_id IS NOT NULL AND composite_attempt_id IS NULL AND access_token_id IS NULL AND delivery_mode='FINAL_ONLY' FOR UPDATE`
    if (!session) throw FORBIDDEN('跨日任务须由原学生在同一独立分配中继续')
    const read = async () =>
      (await tx.$queryRaw<Clock[]>`SELECT * FROM cognitive_motor_visit_clocks WHERE session_id=${id}`)[0]
    let clock = await read()
    const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`
    if (request.action === 'seal') {
      if (clock && clock.training_digest !== request.digest) throw CONFLICT('本次训练已绑定另一份记录')
      if (!clock)
        await tx.$executeRaw`INSERT INTO cognitive_motor_visit_clocks (session_id,training_digest,sealed_at) VALUES (${id},${request.digest},${now})`
    } else if (request.action === 'open') {
      if (!clock) throw CONFLICT('请先保存训练访次')
      if (clock.omission_digest) throw CONFLICT('本次已确认仅保留训练')
      if (clock.opened_at && !clock.closed_at && now.getTime() - clock.opened_at.getTime() > 3600000)
        throw CONFLICT('本次复测时段已过，可保留已完成的训练记录')
      const gap = now.getTime() - clock.sealed_at.getTime()
      if (!clock.opened_at && (gap < minDelay || gap > maxDelay))
        throw CONFLICT('当前不在训练后 20 至 36 小时的复测时段')
      if (!clock.opened_at)
        await tx.$executeRaw`UPDATE cognitive_motor_visit_clocks SET opened_at=${now} WHERE session_id=${id}`
    } else if (request.action === 'close') {
      if (clock?.omission_digest) throw CONFLICT('已确认缺访，不能再次封存复测')
      if (!clock?.opened_at) throw CONFLICT('缺少已开启的复测访次')
      if (clock.return_digest && clock.return_digest !== request.digest) throw CONFLICT('复测已绑定另一份记录')
      const elapsed = now.getTime() - clock.opened_at.getTime()
      if (!clock.closed_at && (elapsed < 0 || elapsed > 3600000)) throw CONFLICT('复测用时超出核对范围')
      if (!clock.closed_at)
        await tx.$executeRaw`UPDATE cognitive_motor_visit_clocks SET return_digest=${request.digest},closed_at=${now} WHERE session_id=${id}`
    }
    if (request.action === 'omit') {
      if (!clock || clock.closed_at) throw CONFLICT('训练未保存或复测已完成')
      if (clock.omission_digest && clock.omission_digest !== request.digest) throw CONFLICT('缺访记录不符')
      if (!clock.omission_digest)
        await tx.$executeRaw`UPDATE cognitive_motor_visit_clocks SET omission_digest=${request.digest} WHERE session_id=${id}`
    }
    if (request.action !== 'status') clock = await read()
    return {
      serverNow: now.getTime(),
      sealedAt: clock?.sealed_at.getTime() ?? null,
      openedAt: clock?.opened_at?.getTime() ?? null,
      closedAt: clock?.closed_at?.getTime() ?? null,
    }
  })
}
export async function validateMotorPair(
  input: { sessionId: string; userId?: string | null; trials: unknown[] },
  child: { userId?: string | null; compositeAttemptId?: string | null; assignmentId?: string | null },
) {
  if (!input.userId || input.userId !== child.userId || child.compositeAttemptId || !child.assignmentId)
    throw FORBIDDEN('跨日记录须对应原学生和独立分配')
  if (input.trials.length !== 2) throw BAD_REQUEST('跨日作答需要两个访次位置')
  const rows = input.trials.map((t) => trialSchema.parse((t as { payload?: unknown })?.payload))
  const [clock] = await prisma.$queryRaw<
    (Clock & { createdAt: Date })[]
  >`SELECT v.*,s.created_at AS "createdAt" FROM cognitive_motor_visit_clocks v JOIN cognitive_sessions s ON s.id=v.session_id WHERE v.session_id=${input.sessionId}`
  const fingerprint = (row: (typeof rows)[number]) =>
    createHash('sha256')
      .update(JSON.stringify(digestFields(row)))
      .digest('hex')
  if (!clock || clock.training_digest !== fingerprint(rows[0])) throw CONFLICT('训练记录与服务器留存的摘要不符')
  if (
    clock.sealed_at.getTime() - clock.createdAt.getTime() + 1000 <
    rows[0].bouts.reduce((sum, b) => sum + Math.min(b.elapsed, boutDuration), 0)
  )
    throw CONFLICT('训练用时与正式时段不符')
  const ret = rows[1]
  if (ret.status === 'no_return') {
    if (clock.closed_at || clock.omission_digest !== fingerprint(ret))
      throw CONFLICT('缺少同一份已确认的缺访记录')
    return
  }
  if (
    !clock.opened_at ||
    !clock.closed_at ||
    clock.return_digest !== fingerprint(ret) ||
    ret.intervalMs !== clock.opened_at.getTime() - clock.sealed_at.getTime() ||
    (!ret.bouts.length && ret.status === 'complete')
  )
    throw CONFLICT('复测记录、实际间隔或服务器时戳不符')
  const minimum = ret.bouts.reduce((sum, b) => sum + Math.min(b.elapsed, boutDuration), 0)
  if (clock.closed_at.getTime() - clock.opened_at.getTime() + 1000 < minimum)
    throw CONFLICT('复测用时与正式时段不符')
}
