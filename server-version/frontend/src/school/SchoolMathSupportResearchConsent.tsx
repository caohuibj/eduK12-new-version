import { useEffect, useRef, useState } from 'react'
import type { SchoolApi } from './SchoolRecovery'

type ResearchChoice = {
  grantId: string; sourceScope: string; profile: 'AUTHORIZED_SCORES' | 'AUTHORIZED_RAW';
  permission: 'RESPONDENT' | 'STUDENT' | 'GUARDIAN'; disclosureHash: string; disclosure: string;
  toolTitle: string; projectTitle: string; expiresAt: string; allowed: boolean
}
const permissions = { RESPONDENT: '本人作答', STUDENT: '本人学习记录', GUARDIAN: '监护人确认' }

export function SchoolMathSupportResearchConsent({ api, episodeId, compact = false }:
  { api: SchoolApi; episodeId: string; compact?: boolean }) {
  const path = '/math-support/episodes/' + encodeURIComponent(episodeId) + '/research-consent'
  const [options, setOptions] = useState<ResearchChoice[]>()
  const [saving, setSaving] = useState<string>()
  const [error, setError] = useState('')
  const keys = useRef(new Map<string, string>())
  useEffect(() => {
    let active = true
    void api<{ options: ResearchChoice[] }>(path).then(result => { if (active) setOptions(result.options) })
      .catch(() => { if (active) setOptions([]) })
    return () => { active = false }
  }, [api, path])

  async function decide(option: ResearchChoice) {
    if (saving) return
    const { grantId, sourceScope, profile, permission, disclosureHash } = option
    const allowed = !option.allowed
    const requestKey = disclosureHash + ':' + allowed
    const key = keys.current.get(requestKey) ?? crypto.randomUUID()
    keys.current.set(requestKey, key)
    setSaving(disclosureHash)
    setError('')
    try {
      const receipt = await api<{ allowed: boolean }>(path, 'POST',
        { grantId, sourceScope, profile, permission, disclosureHash, allowed },
        { headers: { 'Idempotency-Key': key } })
      setOptions(current => current?.map(row => row.disclosureHash === disclosureHash ? { ...row, allowed: receipt.allowed } : row))
      keys.current.delete(requestKey)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '授权暂未更新，请重试。')
    } finally {
      setSaving(undefined)
    }
  }

  if (compact && !options?.length) return null
  return <section className="hs-math-case-sharing" aria-label="研究资料授权">
    {compact && <h3>研究资料授权</h3>}
    {error && <p role="alert">{error}</p>}
    {!options && <p role="status">正在查询研究项目授权…</p>}
    {options?.length === 0 && <p>当前没有可确认的研究授权。</p>}
    {options?.map(option => <article key={option.disclosureHash}>
      <h4>{option.projectTitle} · {option.toolTitle}</h4>
      <p>{permissions[option.permission]} · {option.profile === 'AUTHORIZED_RAW' ? '题项与任务事件' : '量化结果'}</p>
      <p>{option.disclosure}</p>
      <p>本授权可单独撤回。有效期至 <time dateTime={option.expiresAt}>{new Date(option.expiresAt).toLocaleDateString('zh-CN')}</time>。</p>
      <button type="button" disabled={Boolean(saving)} onClick={() => void decide(option)}>
        {saving === option.disclosureHash ? '正在保存…' : option.allowed ? '撤回研究同意' : '同意这项研究使用'}
      </button>
    </article>)}
  </section>
}
