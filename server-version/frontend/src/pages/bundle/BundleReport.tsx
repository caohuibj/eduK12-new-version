import {BundleDerivedReport} from '../../modules/reporting/BundleDerivedReport'
import React, { useEffect, useRef, useState } from 'react'
import api from '../../api/client'
import BundleProfileSummary from './BundleProfileSummary'
import BundleEvidencePanels from './BundleEvidencePanels'
import { bundleEvidenceLabel, bundleEvidenceValue, hasCrossMethodEvidence } from './bundle-evidence-display'
import { ProductButton, ProductStatus } from '../../components/product-ui'
import { ReportCoreSummary, ReportDetails, ReportSection } from '../../modules/reporting/ReportPrimitives'

export type BundleReportData = {
  schemaVersion: number
  snapshotFamily: string
  analysisId: string
  status: string
  purpose: string
  factsHash: string | null
  definitionHash: string
  retryCount: number
  reportDefinition: { title: string; sections: Record<string, string> }
  view: any
}

export default function BundleReport({ report, attemptId, staff, recoveryToken, reload, downloadReport }: {
  report: BundleReportData
  attemptId: string
  staff: boolean
  recoveryToken?: string
  reload: (background?: boolean) => void | Promise<void>
  /** Alternate authorized projection for separately bound respondent attempts. */
  downloadReport?: () => Promise<BundleReportData>
}) {
  const [history, setHistory] = useState<any[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const requestIdentity = useRef({ payload: '', id: '' })
  const [target, setTarget] = useState('')
  const [version, setVersion] = useState('')
  const [reason, setReason] = useState('')
  const [expiredPoll, setExpiredPoll] = useState<string>()
  const pollKey = `${attemptId}:${report.analysisId}:${report.retryCount}`
  const reloadRef = useRef(reload)
  useEffect(() => { reloadRef.current = reload }, [reload])
  useEffect(() => {
    if (!attemptId || report.status !== 'PENDING') return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const deadline = setTimeout(() => {
      cancelled = true
      clearTimeout(timer)
      setExpiredPoll(pollKey)
    }, 30_000)
    const schedule = (delay: number) => {
      timer = setTimeout(async () => {
        try { await reloadRef.current(true) } catch { /* A transient read error can recover on the next poll. */ }
        if (!cancelled) schedule(Math.min(5_000, delay * 2))
      }, delay)
    }
    schedule(800)
    return () => { cancelled = true; clearTimeout(timer); clearTimeout(deadline) }
  }, [attemptId, pollKey, report.status])

  async function call(path: string, body?: unknown) {
    const res = body === undefined ? await api.get<any>(path) : await api.post<any>(path, body)
    if (res.code !== 0) throw new Error(res.message)
    return res.data
  }

  async function retry() {
    setBusy(true)
    try {
      if (staff) await call('/bundle-products/attempts/' + attemptId + '/retry', { analysisId: report.analysisId })
      else if (recoveryToken) {
        const response = await api.post('/public/composite-assessments/attempts/' + attemptId + '/bundle-retry', {}, { headers: { 'X-Recovery-Token': recoveryToken } })
        if (response.code !== 0) throw new Error(response.message)
      } else await call('/composite-assessments/attempts/' + attemptId + '/bundle-retry', {})
      await reload()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function reanalyze() {
    setBusy(true)
    try {
      const payload = { targetBundleKey: target, targetBundleVersion: version, reason, previousAnalysisId: report.analysisId }
      const fingerprint = JSON.stringify(payload)
      if (requestIdentity.current.payload !== fingerprint) requestIdentity.current = { payload: fingerprint, id: crypto.randomUUID() }
      const next = await call('/bundle-products/attempts/' + attemptId + '/reanalyze', { ...payload, requestId: requestIdentity.current.id })
      setHistory(await call('/bundle-products/attempts/' + attemptId + '/history'))
      window.location.search = '?snapshotId=' + next.analysisId
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function download() {
    try {
      // Fetch the same authorized server projection; never reconstruct facts in the browser.
      let data
      if (downloadReport) data = await downloadReport()
      else if (staff) data = await call('/bundle-products/attempts/' + attemptId + '/report?analysisId=' + report.analysisId)
      else {
        const response = await (recoveryToken
          ? api.get<any>('/public/composite-assessments/attempts/' + attemptId + '/report', { headers: { 'X-Recovery-Token': recoveryToken } })
          : api.get<any>('/composite-assessments/attempts/' + attemptId + '/report'))
        if (response.code !== 0) throw new Error(response.message)
        data = response.data.bundleReport
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'bundle-report.json'
      link.click()
      URL.revokeObjectURL(url)
    } catch (e: any) {
      setError(e.message)
    }
  }

  const view = report.view
  const crossMethod = hasCrossMethodEvidence(view?.evidence ?? [])
  const qualityLabels: Record<string, string> = {
    interpretable: '可解释',
    limited: '仅支持有限解释',
    invalid: '结果无效',
    unavailable: '证据不足或未获披露授权',
  }
  const summaryLabels: Record<string, string> = {
    complementary_descriptive: '不同方法提供互补的描述性证据；不能据此判断一致、分歧、异常或诊断。',
    insufficient_quality: '部分证据质量不足，只能在限制范围内阅读结果。',
    age_rejected: '不符合本测评包的适用年龄。',
    missing_sources: '缺少形成综合结果所需的来源。',
  }
  const evidenceList = <ul className="space-y-2 text-sm text-gray-700">
    {view?.evidence?.filter((value: any) => value.sourceKind !== 'CONTEXT_FACT').map((value: any) => (
      <li key={value.evidenceKey} className="report-feedback">
        <strong>{bundleEvidenceLabel(value)}</strong>：{bundleEvidenceValue(value)}
        （{{ interpretable: '可解释', limited: '有限解释', invalid: '无效', unavailable: '不可用' }[value.quality as string] || value.quality}）
      </li>
    ))}
  </ul>

  return (
    <section className="space-y-5 break-words" aria-label="Bundle 综合报告">
      <ReportCoreSummary label="报告身份">
        <div>
          <h2 className="text-xl font-semibold">{report.reportDefinition.title}</h2>
          {view?.identity && <p className="mt-1 text-sm font-normal text-gray-600">{view.identity.bundleKey} · {view.identity.bundleVersion}</p>}
        </div>
      </ReportCoreSummary>

      {error && <ProductStatus kind="error" title="报告操作失败">{error}</ProductStatus>}
      {report.status === 'PENDING' && (
        <ProductStatus kind="pending" title={expiredPoll === pollKey ? '综合报告尚未生成' : '正在生成综合报告'}>
          {expiredPoll === pollKey ? '单项作答已保存，后台生成耗时较长，可点击下方按钮重试。' : '单项作答已保存，系统正在后台汇总结果，页面会自动刷新。'}
        </ProductStatus>
      )}
      {report.status === 'FAILED' && <ProductStatus kind="error" title="综合报告生成遇到技术问题">已完成作答不受影响，可重试生成。</ProductStatus>}
      {report.status === 'UNAVAILABLE' && <ProductStatus kind="warning" title="当前无法形成综合结论">现有证据不足以形成可支持的综合结论，请阅读限制说明。</ProductStatus>}
      {(report.status === 'FAILED' || (report.status === 'PENDING' && (expiredPoll === pollKey || !attemptId))) && (
        <div data-report-screen-only><ProductButton disabled={busy || report.retryCount >= 5} onClick={() => { setExpiredPoll(undefined); void retry() }}>重试生成报告</ProductButton></div>
      )}

      {view && (
        <>
          {view.profileView && <BundleProfileSummary view={view.profileView}/>}
          {view.derivedView && <BundleDerivedReport view={view.derivedView}/>}
          {!view.profileView && !view.derivedView && <ReportCoreSummary label={report.reportDefinition.sections.summary || '结果概览'}>
            <p className="text-sm font-normal">
              {summaryLabels[view.engineSummary?.domainStatus] || view.engineSummary?.reportingMode || view.engineSummary?.reason || (crossMethod ? '两扇窗，共同观察：任务反映明确规则下的本次表现，问卷反映日常生活中的体验或观察。分别阅读两类线索，可以帮助您选择下一步想尝试的小改变。' : '请结合各项证据和解释范围阅读。')}
            </p>
          </ReportCoreSummary>}

          {!view.profileView && !view.derivedView && <ReportSection title={report.reportDefinition.sections.quality || '数据质量'} eyebrow="解释前提">
            <p className="text-sm text-gray-700">{qualityLabels[view.quality?.overall] || '暂无质量信息'}</p>
          </ReportSection>}

          {!view.profileView && !view.derivedView && <BundleEvidencePanels evidence={view.evidence ?? []} overall={view.quality?.overall} />}

          {!view.profileView && !view.derivedView && (crossMethod
            ? <ReportDetails title="原始指标与质量">{evidenceList}</ReportDetails>
            : <ReportSection title={report.reportDefinition.sections.evidence || '证据'} eyebrow="冻结结果">{evidenceList}</ReportSection>)}

          {view.limitations?.length > 0 && (
            <ReportSection title={report.reportDefinition.sections.limitations || '限制'} eyebrow="阅读限制">
              <ul className="list-disc space-y-1 pl-5 text-sm text-amber-700">
                {view.limitations.map((value: string) => <li key={value}>{value}</li>)}
              </ul>
            </ReportSection>
          )}

          {!view.derivedView && view.declarativeState && <ReportCoreSummary label="报告状态"><p className="text-sm font-normal">{view.declarativeState}</p></ReportCoreSummary>}

          {!view.derivedView && view.blocks?.map((block: any) => ['evidence', 'conclusions', 'limitations'].includes(block.kind)
            ? (
              <ReportSection key={block.blockId} title={block.title || '报告区段'}>
                {block.conclusions?.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">{block.conclusions.map((item: any) => <li key={item.ruleId}>{item.text}</li>)}</ul>}
                {block.evidence?.length > 0 && <ul className="mt-2 space-y-1 text-sm text-gray-700">{block.evidence.map((item: any) => <li key={item.evidenceKey}>{bundleEvidenceLabel(item)}：{bundleEvidenceValue(item)}</li>)}</ul>}
                {block.limitations?.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-700">{block.limitations.map((text: string) => <li key={text}>{text}</li>)}</ul>}
              </ReportSection>
            )
            : <div role="alert" key={block.blockId}><ProductStatus kind="error" title="报告结构不受支持">请联系管理员。</ProductStatus></div>)}

          <div data-report-screen-only className="flex flex-wrap items-center gap-3">
            <ProductButton onClick={() => window.print()}>打印 / 保存科普报告</ProductButton>
            <ProductButton variant="secondary" onClick={() => void download()}>导出综合报告 JSON</ProductButton>
          </div>
        </>
      )}

      {staff && (
        <ReportDetails title="分析历史与显式重分析">
          <ProductButton onClick={() => void call('/bundle-products/attempts/' + attemptId + '/history').then(setHistory).catch(e => setError(e.message))}>读取历史</ProductButton>
          <div className="mt-3 space-y-1">
            {history.map(value => <p key={value.id}><a href={'?snapshotId=' + value.id}>{value.createdAt} · {value.status} · {value.purpose}</a></p>)}
          </div>
          <label className="block mt-3">目标包标识<input className="input w-full" value={target} onChange={e => setTarget(e.target.value)} /></label>
          <label className="block mt-3">精确版本<input className="input w-full" value={version} onChange={e => setVersion(e.target.value)} /></label>
          <label className="block mt-3">重分析原因<input className="input w-full" value={reason} onChange={e => setReason(e.target.value)} /></label>
          <p className="mt-2">重分析使用已有冻结结果，追加历史，不改变原报告或单项评分。</p>
          <ProductButton disabled={busy || !target || !version || !reason || !view} onClick={() => void reanalyze()}>追加重分析</ProductButton>
        </ReportDetails>
      )}
    </section>
  )
}
