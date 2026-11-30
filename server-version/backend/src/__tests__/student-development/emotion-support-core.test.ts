import { describe, expect, it } from 'vitest'
import { emotionConfig } from '../../modules/student-development/emotion/identity'
import { freezeEmotionPlan, loadEmotionBank, type EmotionBank } from '../../modules/student-development/emotion/materials'
import { scoreEmotion } from '../../modules/student-development/emotion/scoring'
import { advanceEmotion, type EmotionState } from '../../modules/student-development/emotion/steps'
import { assertSupportTransition, supportDeadlines, supportPolicySchema } from '../../modules/student-development/support/policy'

const source = process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
const support = supportPolicySchema.parse({
  ownerId: 'synthetic-owner', backupId: 'synthetic-backup', contactChannel: '测试联系渠道', emergencyChannel: '测试紧急联系渠道',
  approvalRef: 'synthetic-approval', schoolYearId: 'synthetic-year', consentVersion: '1.0.0', disclosureHash: 'a'.repeat(64),
  yearBeginsAt: '2026-09-01T00:00:00.000Z', yearEndsAt: '2027-08-31T00:00:00.000Z',
  windows: [
    { day: '2026-11-27', opensAt: '2026-11-27T01:00:00.000Z', closesAt: '2026-11-27T03:00:00.000Z' },
    { day: '2026-11-27', opensAt: '2026-11-27T05:00:00.000Z', closesAt: '2026-11-27T07:00:00.000Z' },
    { day: '2026-11-30', opensAt: '2026-11-30T01:00:00.000Z', closesAt: '2026-11-30T07:00:00.000Z' },
  ],
})
const config = emotionConfig('G46', 'A')
const bank: EmotionBank = Array.from({ length: 14 }, (_, i) => ({
  id: 'synthetic-' + i, task: 'H01', band: 'G46', form: 'A', stage: i < 2 ? 'PRACTICE' : 'FORMAL',
  domain: i % 2 ? 'cause' : 'change', stem: 'Synthetic question', stimulus: { scene: 'Synthetic school scene' },
  options: [{ id: 'A', value: 'one' }, { id: 'B', value: 'two' }, { id: 'C', value: 'three' }, { id: 'D', value: 'four' }], key: 'A',
}))

describe('S5 school support and independent education results', () => {
  it('uses actual confirmed school working time and skips the weekend', () => {
    const { ackDueAt, contactDueAt } = supportDeadlines(support, new Date('2026-11-27T02:00:00.000Z'))
    expect(ackDueAt.toISOString()).toBe('2026-11-30T02:00:00.000Z')
    expect(contactDueAt.toISOString()).toBe('2026-11-30T07:00:00.000Z')
    expect(() => supportDeadlines(support, new Date('2026-12-01T00:00:00.000Z'))).toThrow('NO_SUPPORT_OWNER')
    expect(supportPolicySchema.safeParse({ ...support, backupId: support.ownerId }).success).toBe(false)
  })
  it('requires a human closure confirmation and an accepted handoff reference', () => {
    const base = { requestId: 'synthetic', expectedRevision: 3 } as const
    expect(() => assertSupportTransition('OPEN', { ...base, status: 'CLOSED', confirmation: 'SUPPORT_CONFIRMED' })).toThrow('REPORT_RESTRICTED')
    expect(() => assertSupportTransition('IN_PROGRESS', { ...base, status: 'TRANSFERRED', confirmation: 'HANDOFF_CONFIRMED' })).toThrow('REPORT_RESTRICTED')
    expect(() => assertSupportTransition('IN_PROGRESS', { ...base, status: 'CLOSED', confirmation: 'STUDENT_WITHDREW' })).not.toThrow()
    expect(() => assertSupportTransition('IN_PROGRESS', { ...base, status: 'TRANSFERRED', confirmation: 'HANDOFF_CONFIRMED', handoffRef: 'opaque-ref' })).not.toThrow()
  })
  it('requires two correct practice answers and never shows formal correctness', () => {
    const plan = freezeEmotionPlan(bank, config, 'test')
    let cursor: EmotionState | undefined
    let now = 0
    let result: ReturnType<typeof advanceEmotion>
    const send = (command?: object) => {
      result = advanceEmotion(bank, plan, cursor, command ? { type: 'commit', command } : { type: 'start' }, ++now)
      cursor = result.state
      return result
    }
    const answer = (choice: string) => {
      if (result.view?.kind !== 'emotionItem') throw new Error('fixture requires an item')
      return send({ kind: 'answer', itemId: result.view.item.id, choice })
    }
    send()
    answer('B'); send({ kind: 'next' }); answer('A')
    expect(send({ kind: 'next' }).view).toMatchObject({ phase: 'retry' })
    send({ kind: 'next' }); answer('A'); send({ kind: 'next' }); answer('A')
    expect(send({ kind: 'next' }).view).toMatchObject({ phase: 'ready' })
    send({ kind: 'next' })
    const next = answer('A')
    expect(next.view).toMatchObject({ kind: 'emotionItem', practice: false, index: 2 })
    expect(JSON.stringify(next.view)).not.toMatch(/"key"|"correct"|"domain"/)
    const skipped = send({ kind: 'ambiguous' })
    expect(skipped.state.records[1]).toMatchObject({ removal: 'AMBIGUITY_REVIEW', choice: null })
    const facts = scoreEmotion(bank, plan, skipped.state.records)
    expect(facts).toMatchObject({ ambiguityN: 1, total: { valid: 1, correct: 1, accuracy: null } })
  })
  it.runIf(Boolean(source))('uses all 84 frozen records, exact independent grade/form scopes, and domain denominators', () => {
    const bank = loadEmotionBank(source!)
    expect(bank).toHaveLength(84)
    for (const band of ['G46', 'G79', 'G1012'] as const) {
      for (const form of ['A', 'B'] as const) {
        const plan = freezeEmotionPlan(bank, emotionConfig(band, form), 'test')
        expect(plan.practice).toHaveLength(2)
        expect(plan.formal).toHaveLength(12)
        const answers = plan.formal.map(row => {
          const item = bank.find(item => item.id === row.id)!
          expect(item).toMatchObject({ band, form, stage: 'FORMAL' })
          return { id: row.id, choice: item.key, elapsedMs: 100 }
        })
        const result = scoreEmotion(bank, plan, answers)
        expect(result.total).toMatchObject({ valid: 12, correct: 12, accuracy: 1 })
        for (const group of Object.values(result.domains)) expect(group.accuracy).toBe(group.valid >= 3 ? 1 : null)
        expect(scoreEmotion(bank, plan, answers.slice(0, 9)).total.accuracy).toBeNull()
        expect(scoreEmotion(bank, plan, answers.slice(0, 10)).total.accuracy).toBe(1)
      }
    }
  })
})
