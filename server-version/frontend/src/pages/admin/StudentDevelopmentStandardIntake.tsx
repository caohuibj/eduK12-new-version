import { useState } from 'react'
import apiClient from '../../api/client'
import { ProductButton } from '../../components/product-ui'
import { apiErrorMessage } from '../../utils/apiErrorMessage'

const stateNames: Record<string, string> = {
  SOURCE_ONLY: '已有源码', NEEDS_LICENSE: '需授权', NO_RELEASE: '无发布版本', EXACT_DECLARATION: '已有精确发布声明',
}
const blockerNames: Record<string, string> = {
  PROJECT_BINDING_NOT_APPROVED: '本方案尚无获批的工具绑定',
  NEEDS_LICENSE: '需要核验此题本及电子使用授权',
  EXACT_RELEASE_UNAVAILABLE: '本方案没有可审查的精确 C/P/R 版本',
  EXACT_RELEASE_NOT_REGISTERED: '当前系统未登记这份精确 C/P/R 组合',
  RELEASE_WITHDRAWN: '此精确版本已撤下',
  ENTRY_NOT_APPROVED: '此版本当前未开放 School 入口',
  PROFESSIONAL_MANUAL_WORKFLOW_ONLY: '仅限有资质人员的人工安全流程',
}

interface Tool {
  toolKey: string
  title: string
  catalogState: string
  declared: { releaseKey: string; declaredEntries: string[];
    versions: { content: string; parameters: string; report: string } } | null
  currentEntries: string[]
  blockers: string[]
}

export default function StudentDevelopmentStandardIntake() {
  const [tools, setTools] = useState<Tool[]>()
  const [query, setQuery] = useState('')
  const [toolKey, setToolKey] = useState('who5')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const key = query.trim().toLowerCase()
  const matches = tools?.filter(tool => (tool.title + ' ' + tool.toolKey).toLowerCase().includes(key)) ?? []
  const tool = matches.find(tool => tool.toolKey === toolKey) ?? matches[0]

  async function loadTools() {
    setBusy(true)
    setError('')
    try {
      const result = await apiClient.get<{ tools: Tool[] }>('/admin/permissions/student-development/standard-tools')
      if (result.code !== 0 || !result.data) throw new Error(result.message)
      setTools(result.data.tools)
    } catch (cause) { setError(apiErrorMessage(cause)) }
    finally { setBusy(false) }
  }

  return <details className="sys-guide">
    <summary>标准工具准入</summary>
    {!tools && <ProductButton disabled={busy} onClick={() => void loadTools()}>
      {busy ? '正在读取…' : '读取标准工具目录'}
    </ProductButton>}
    {error && <p role="alert">{error}</p>}
    {tools && <div className="sys-form">
      <label>搜索标准工具<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      {tool ? <>
        <label>候选工具<select value={tool.toolKey} onChange={event => setToolKey(event.target.value)}>
          {matches.map(candidate => <option value={candidate.toolKey} key={candidate.toolKey}>{candidate.title} · {candidate.toolKey}</option>)}
        </select></label>
        <p>{tool.title} · {stateNames[tool.catalogState]} · 本方案暂缓（HOLD）</p>
        {tool.declared && <dl>
          <dt>仓库精确版本</dt>
          <dd style={{ overflowWrap: 'anywhere' }}>{tool.declared.releaseKey} · 题本 {tool.declared.versions.content} · 参数 {tool.declared.versions.parameters} · 报告 {tool.declared.versions.report}</dd>
          <dt>仓库声明入口</dt><dd>{tool.declared.declaredEntries.join('、')}</dd>
          <dt>此版本当前开放的原系统入口</dt><dd>{tool.currentEntries.join('、') || '无'}</dd>
        </dl>}
        <ul>{tool.blockers.map(blocker => <li key={blocker}>{blockerNames[blocker]}</li>)}</ul>
      </> : <p role="status">未找到符合条件的标准工具。</p>}
    </div>}
  </details>
}
