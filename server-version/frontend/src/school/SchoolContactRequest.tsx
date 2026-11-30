import { useEffect, useRef, useState } from 'react'
import type { StudentDevelopmentContactReceipt } from '../modules/composite/whole-v2.types'

export function SchoolContactRequest({ attemptId, optedIn, read, send, withdraw }: {
  attemptId: string
  optedIn: boolean
  read: (id: string) => Promise<StudentDevelopmentContactReceipt>
  send: (id: string, requestId: string) => Promise<StudentDevelopmentContactReceipt>
  withdraw: (id: string, requestId: string) => Promise<StudentDevelopmentContactReceipt>
}) {
  const [status, setStatus] = useState<StudentDevelopmentContactReceipt>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const running = useRef(false)
  useEffect(() => {
    let live = true
    void read(attemptId).then(result => {
      if (live) setStatus(previous => previous?.withdrawalRequested || (previous?.delivered && !result.delivered) ? previous : result)
    }).catch(() => {})
    return () => { live = false }
  }, [attemptId, read])

  async function deliver(action: 'send' | 'withdraw') {
    if (running.current || (action === 'send' ? !optedIn || status?.delivered : !status?.canWithdraw)) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      const receipt = action === 'send' ? await send(attemptId, 'student-contact:' + attemptId)
        : await withdraw(attemptId, 'student-contact-withdrawal:' + attemptId)
      if (action === 'send' ? !receipt.delivered : !receipt.withdrawalRequested) throw new Error('Missing contact receipt')
      setStatus(receipt)
    } catch {
      setError(action === 'send' ? '尚未送达。你可以重试，或使用学校提供的联系渠道。你仍可以退出测评。'
        : '尚未确认取消申请。你可以重试，或直接联系学校负责支持的老师。')
    }
    finally { running.current = false; setBusy(false) }
  }

  return <section className="mt-4 space-y-2 rounded border border-slate-300 p-3" aria-label="学校联系请求">
    {status?.withdrawalRequested ? <p role="status">取消申请已送达，学校负责支持的老师会处理。</p>
      : status?.delivered ? <p role="status">已记录你的联系意愿。你也可以直接联系学校负责支持的老师。</p>
      : <button type="button" className="btn-secondary min-h-11" disabled={!optedIn || busy} onClick={() => void deliver('send')}>
        {busy ? '正在发送…' : '发送联系请求'}
      </button>}
    {status?.canWithdraw && <button type="button" className="btn-secondary min-h-11" disabled={busy}
      onClick={() => void deliver('withdraw')}>申请取消后续联系</button>}
    {error && <p role="alert">{error}</p>}
    {status?.contactChannel && <p>学校支持渠道 {status.contactChannel}</p>}
    {status?.emergencyChannel && <p>如现在很不安全或有紧急危险，请立即告诉身边可信任的成年人。当地紧急联系渠道 {status.emergencyChannel}</p>}
  </section>
}
