import { useEffect, useRef, useState } from 'react'
import type { SchoolApi } from './SchoolRecovery'

type Option = {
  kind: 'STUDENT_TASKS' | 'STUDENT_EXPERIENCE' | 'PARENT_OBSERVATION'
  sourceAssignmentId: string; recipientAssignmentId: string; disclosureHash: string
  text: string; recipientLabel: string; recipientRole: string; allowed: boolean; approvalNeeded: boolean
}
const labels = { STUDENT_TASKS: '学生任务记录', STUDENT_EXPERIENCE: '学生学习体验', PARENT_OBSERVATION: '我的家庭观察' }

export function SchoolMathSupportCaseSharing({ api, episodeId }: { api: SchoolApi; episodeId: string }) {
  const path = '/math-support/episodes/' + encodeURIComponent(episodeId) + '/report-sharing'
  const [options, setOptions] = useState<Option[]>()
  const [saving, setSaving] = useState<string>()
  const [error, setError] = useState('')
  const keys = useRef(new Map<string, string>())
  useEffect(() => {
    let active = true
    void api<{ options: Option[] }>(path).then(result => { if (active) setOptions(result.options) })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : '暂时无法读取报告授权。') })
    return () => { active = false }
  }, [api, path])

  async function update(option: Option) {
    if (saving) return
    setSaving(option.disclosureHash)
    setError('')
    const identity = option.disclosureHash + ':' + !option.allowed
    const commandKey = keys.current.get(identity) ?? crypto.randomUUID()
    keys.current.set(identity, commandKey)
    try {
      const { kind, sourceAssignmentId, recipientAssignmentId, disclosureHash } = option
      const result = await api<{ allowed: boolean }>(path, 'POST', {
        kind, sourceAssignmentId, recipientAssignmentId, disclosureHash, allowed: !option.allowed,
      }, { headers: { 'Idempotency-Key': commandKey } })
      setOptions(current => current?.map(row => row.disclosureHash === disclosureHash ? { ...row, allowed: result.allowed } : row))
      keys.current.delete(identity)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '暂时无法更新授权。')
    } finally {
      setSaving(undefined)
    }
  }

  return <section className="hs-math-case-sharing" aria-label="本次报告的分享范围">
    {error && <p role="alert">{error}</p>}
    {!error && !options && <p role="status">正在读取本档案可选的分享范围…</p>}
    {options?.length === 0 && <p>本档案暂无可选择的分享对象。</p>}
    {options?.map(option => <article key={option.disclosureHash}>
      <h4>{labels[option.kind]} · {option.recipientRole === 'TEACHER_OBSERVER' ? '负责教师' : '受邀照料者'} {option.recipientLabel}</h4>
      <p>{option.text}</p>
      {option.approvalNeeded && <p>学生和具有当前关系的监护人分别同意后生效。</p>}
      <button type="button" disabled={Boolean(saving)} onClick={() => void update(option)}>
        {saving === option.disclosureHash ? '正在保存…' : option.allowed ? '撤回我的同意' : '同意这项分享'}
      </button>
    </article>)}
  </section>
}
