import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ChevronDown, History, KeyRound, Search, ShieldCheck, UserPlus, UsersRound } from 'lucide-react'
import api from '../api/client'
import ManagementDialog from '../components/staff-ui/ManagementDialog'
import { useAuth } from '../contexts/AuthContext'
import { entryAdminEnrollmentUrl } from '../products/origins'
import { entryLabels, type AdminEntry } from './authority'
import AdminStepUp from './AdminStepUp'
import EntryOffboarding from './EntryOffboarding'
import AdminContentPermissions from './AdminContentPermissions'
import AdminToolLicenses from './AdminToolLicenses'
import { StandardDelegationReviewPanel } from './StandardDelegationReviewPanel'
import { readToolLicenseFocus } from './toolLicenseFocus'

const entryNames: Record<AdminEntry, string> = { TRAINING: 'Training', SURVEY: 'Survey', HUISCHOOL: 'School', HUITEACHER: 'Teacher' }
const accountLabels = {
  ACTIVE: '账号正常', FROZEN: '已冻结', EXPIRED: '已过期',
  INACTIVE: '未启用或待审核', PASSWORD_CHANGE_REQUIRED: '待激活或改密',
}
const mfaLabels = { TOTP: '已绑定 Authenticator', SECURITY_KEY_ONLY: '已绑定安全密钥', UNBOUND: '待绑定 Authenticator' }
const auditLabels: Record<string, string> = {
  CREATE_ENTRY_ADMIN: '创建入口管理员', ISSUE_ENROLLMENT: '签发绑定码', ENTRY_GRANTED: '授予入口权限',
  ENTRY_REVOKED_PLANNED: '交接并撤权', ENTRY_REVOKED_EMERGENCY: '紧急撤权',
  CONTENT_ROOT_GRANTED: '签发精确内容授权', CONTENT_GRANT_REVOKED: '撤销内容授权',
}

type Enrollment = { username: string; enrollmentToken: string; initialActivation: boolean; expiresAt: string }
type EntryGrant = { entry: AdminEntry; active: boolean; version: number }
type Account = {
  id: string
  username: string
  platformRole: string
  accountStatus: keyof typeof accountLabels
  mfaStatus: keyof typeof mfaLabels
  operable: boolean
  entries: EntryGrant[]
}
type AccountPage = { accounts: Account[]; operableOnPage: number; hasMore: boolean }
type Audit = { id: string; action: string; entry: AdminEntry | null; reason: string; createdAt: string }
type View = 'accounts' | 'content' | 'tools'
type AccountScope = 'administrators' | 'directory'
type EntryFilter = '' | 'SYSTEM' | AdminEntry
type Action = { kind: 'create' } | { kind: 'enroll'; account: Account } | { kind: 'grant'; account: Account; grant: EntryGrant }

export default function AdminPermissions() {
  const { search } = useLocation()
  return <PermissionsWorkspace key={search} urlSearch={search} />
}

function PermissionsWorkspace({ urlSearch }: { urlSearch: string }) {
  const { user } = useAuth()
  const params = new URLSearchParams(urlSearch)
  const initialView = params.get('view')
  const toolFocus = initialView === 'tools' ? readToolLicenseFocus(params) : undefined
  const [view, setView] = useState<View>(initialView === 'tools' || initialView === 'content' ? initialView : 'accounts')
  const [toolsVisited, setToolsVisited] = useState(initialView === 'tools')
  const [scope, setScope] = useState<AccountScope>('administrators')
  const [entryFilter, setEntryFilter] = useState<EntryFilter>('')
  const [page, setPage] = useState(1)
  const [keyword, setKeyword] = useState('')
  const [search, setSearch] = useState('')
  const [results, setResults] = useState<AccountPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState('')
  const listRequest = useRef(0)
  const [action, setAction] = useState<Action | null>(null)
  const [newUsername, setNewUsername] = useState('')
  const [newEntry, setNewEntry] = useState<AdminEntry>('TRAINING')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [enrollment, setEnrollment] = useState<(Enrollment & { entries: AdminEntry[] }) | null>(null)
  const [offboarding, setOffboarding] = useState<{ account: Account; grant: EntryGrant } | null>(null)
  const [audit, setAudit] = useState<{ accountId: string; rows: Audit[]; loading: boolean; error: string } | null>(null)
  const auditRequest = useRef(0)
  const saving = useRef(false)

  const load = useCallback(async () => {
    const request = ++listRequest.current
    setLoading(true)
    setListError('')
    try {
      const query = new URLSearchParams({ page: String(page), scope, keyword: search })
      if (entryFilter) query.set('entry', entryFilter)
      const result = await api.get<AccountPage>('/admin/permissions/accounts?' + query)
      if (listRequest.current === request) setResults(result.data ?? null)
    } catch (cause) {
      if (listRequest.current !== request) return
      setResults(null)
      setListError(cause instanceof Error ? cause.message : '暂时无法读取账号列表')
    } finally {
      if (listRequest.current === request) setLoading(false)
    }
  }, [page, scope, search, entryFilter])
  useEffect(() => { void load() }, [load])
  useEffect(() => () => { auditRequest.current++ }, [])

  async function readAudit(account: Account) {
    const request = ++auditRequest.current
    setAudit({ accountId: account.id, rows: [], loading: true, error: '' })
    try {
      const result = await api.get<Audit[]>('/admin/permissions/audit?targetUserId=' + account.id)
      if (request === auditRequest.current) setAudit({ accountId: account.id, rows: result.data ?? [], loading: false, error: '' })
    } catch (cause) {
      if (request === auditRequest.current) {
        setAudit({ accountId: account.id, rows: [], loading: false, error: cause instanceof Error ? cause.message : '暂时无法读取审计记录' })
      }
    }
  }

  function changeScope(next: AccountScope) {
    setScope(next)
    setEntryFilter('')
    setPage(1)
  }
  function openAction(next: Action) {
    setNewUsername('')
    setNewEntry('TRAINING')
    setReason('')
    setActionError('')
    setNotice('')
    setAction(next)
  }
  async function submitAction() {
    if (!action || saving.current) return
    const explanation = reason.trim()
    if (!explanation) {
      setActionError('请填写本次变更原因。')
      return
    }
    if (action.kind === 'create' && !/^[A-Za-z0-9_.-]{4,64}$/.test(newUsername.trim())) {
      setActionError('账号名须为 4–64 位字母、数字、下划线、连字符或句点。')
      return
    }
    saving.current = true
    setBusy(true)
    setActionError('')
    try {
      if (action.kind === 'grant') {
        const { account, grant } = action
        await api.put(`/admin/permissions/accounts/${account.id}/entries/${grant.entry}`, {
          active: true, expectedVersion: grant.version, reason: explanation,
        })
        setNotice(`已授予 ${account.username} 的 ${entryNames[grant.entry]} 管理权限。该账号需重新登录。`)
      } else {
        const existing = action.kind === 'enroll' ? action.account : null
        const result = await api.post<Enrollment>(
          existing ? `/admin/permissions/accounts/${existing.id}/enrollment` : '/admin/permissions/accounts',
          existing ? { reason: explanation } : { username: newUsername.trim(), entry: newEntry, reason: explanation },
        )
        if (!result.data) throw new Error('未收到绑定码。请先核对当前账号状态。')
        const entries = existing ? existing.entries.filter(grant => grant.active).map(grant => grant.entry) : [newEntry]
        setEnrollment({ ...result.data, entries })
      }
      setAction(null)
      await load()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : '操作未完成，请核对当前账号状态。')
    } finally {
      setBusy(false)
      saving.current = false
    }
  }

  const actionTitle = action?.kind === 'create' ? '新建入口管理员'
    : action?.kind === 'enroll' ? '签发绑定码' : '授予入口权限'
  const actionDescription = action?.kind === 'enroll' ? `为 ${action.account.username} 签发一次性绑定码。`
    : action?.kind === 'grant' ? `授予 ${action.account.username} 的 ${entryNames[action.grant.entry]} 管理权限。该账号的旧会话将失效。`
    : undefined
  const accounts = results?.accounts ?? []

  return <div className="system-page system-permissions">
    {offboarding && <EntryOffboarding account={offboarding.account} entry={offboarding.grant.entry} currentVersion={offboarding.grant.version}
      onClose={() => setOffboarding(null)} onComplete={() => {
        setOffboarding(null)
        setNotice('入口权限已撤销，原会话已失效。')
        void load()
      }} />}

    <header className="sys-heading">
      <div><h1>账号与授权</h1><p>查看管理员资格，签发绑定码，管理各入口的工具与内容权限。</p></div>
      {view === 'accounts' && <button type="button" className="sys-primary sys-create-admin" disabled={busy} onClick={() => openAction({ kind: 'create' })}>
        <UserPlus size={17} aria-hidden="true" />新建入口管理员
      </button>}
    </header>

    <nav className="sys-view-tabs" aria-label="授权管理视图">
      <button type="button" aria-pressed={view === 'accounts'} onClick={() => setView('accounts')}><UsersRound size={17} aria-hidden="true" />入口管理员</button>
      <button type="button" aria-pressed={view === 'content'} onClick={() => setView('content')}><KeyRound size={17} aria-hidden="true" />精确内容授权</button>
      <button type="button" aria-pressed={view === 'tools'} onClick={() => { setToolsVisited(true); setView('tools') }}><KeyRound size={17} aria-hidden="true" />工具授权</button>
    </nav>

    {notice && <p className="sys-message" role="status">{notice}</p>}
    <div className="sys-workspace">
      <div className="sys-content">
        <section hidden={view !== 'accounts'} aria-label="入口管理员" className="sys-panel sys-accounts">
          <div className="sys-section-heading">
            <div><h2>管理员账号</h2><p>查看当前入口权限、账号状态和身份验证方式。</p></div>
            {!loading && results && scope === 'administrators' && <span className="sys-badge">本页 {results.operableOnPage ?? 0} 位可操作</span>}
          </div>
          <div className="sys-account-scope" role="group" aria-label="账号范围">
            <button type="button" aria-pressed={scope === 'administrators'} onClick={() => changeScope('administrators')}>已授权管理员</button>
            <button type="button" aria-pressed={scope === 'directory'} onClick={() => changeScope('directory')}>查找现有账号</button>
          </div>
          <form className="sys-account-filters" onSubmit={event => { event.preventDefault(); setPage(1); setSearch(keyword.trim()) }}>
            <label className="sys-account-search">
              <span>账号名称</span>
              <span className="sys-search-field"><Search size={17} aria-hidden="true" />
                <input placeholder="输入账号名称" maxLength={100} value={keyword} onChange={event => setKeyword(event.target.value)} />
              </span>
            </label>
            {scope === 'administrators' && <label className="sys-entry-filter">管理范围
              <select value={entryFilter} onChange={event => { setPage(1); setEntryFilter(event.target.value as EntryFilter) }}>
                <option value="">全部管理员</option><option value="SYSTEM">系统管理员</option>
                {Object.entries(entryNames).map(([entry, name]) => <option value={entry} key={entry}>{name}</option>)}
              </select>
            </label>}
            <button type="submit">查找</button>
            {search && <button type="button" className="sys-text-button" onClick={() => { setPage(1); setKeyword(''); setSearch('') }}>清除搜索</button>}
          </form>
          {loading && <p role="status" className="sys-account-feedback">正在读取账号…</p>}
          {listError && <div className="sys-message sys-error" role="alert">{listError} <button type="button" onClick={() => void load()}>重试</button></div>}
          {!loading && !listError && accounts.length === 0 && <div className="sys-empty">
            <h3>{search ? '没有匹配的账号' : '此范围暂无账号'}</h3>
            {search && <p>请核对账号名称或切换账号范围。</p>}
          </div>}
          {accounts.length > 0 && <div className="sys-account-table" hidden={loading}>
            <div className="sys-account-columns" aria-hidden="true"><span>账号</span><span>管理范围</span><span>登录与验证</span><span /></div>
            {accounts.map(account => {
              const active = account.entries.filter(grant => grant.active)
              const system = account.platformRole === 'SYSTEM_ADMIN'
              const grants = system ? active : account.entries
              const eligibleForEnrollment = !system && active.length > 0 && account.mfaStatus === 'UNBOUND'
                && ['ACTIVE', 'PASSWORD_CHANGE_REQUIRED'].includes(account.accountStatus)
              return <article key={account.id} className="sys-account-row">
                <details>
                  <summary className="sys-account-summary">
                    <strong>{account.username}</strong>
                    <span className="sys-account-roles">
                      {system ? <span className="sys-badge" data-active="true">系统管理员</span>
                        : active.length > 0 ? active.map(grant => <span className="sys-badge" data-active="true" key={grant.entry}>{entryNames[grant.entry]}</span>)
                        : <span className="sys-muted">无入口授权</span>}
                    </span>
                    <span className="sys-account-state">
                      <span>{accountLabels[account.accountStatus] ?? '状态未提供'}{account.operable === true && (system || active.length > 0) ? ' · 可操作' : ''}</span>
                      <small>{mfaLabels[account.mfaStatus]}</small>
                    </span>
                    <span className="sys-expand">管理<ChevronDown size={17} aria-hidden="true" /></span>
                  </summary>
                  <div className="sys-account-detail">
                    {grants.length > 0 && <div className="sys-grant-grid" aria-label={account.username + ' 的入口权限'}>
                      {grants.map(grant => <div key={grant.entry} className="sys-grant">
                        <div><strong>{entryNames[grant.entry]}</strong><span className="sys-badge" data-active={grant.active ?? false}>
                          {grant.active ? '已授权' : '未授权'}
                        </span></div>
                        <button type="button" disabled={busy} aria-label={`${grant.active ? '撤销' : '授予'} ${account.username} ${grant.entry}`}
                          onClick={() => grant.active ? setOffboarding({ account, grant }) : openAction({ kind: 'grant', account, grant })}>
                          {grant.active ? '交接或撤权' : '授予权限'}
                        </button>
                      </div>)}
                    </div>}
                    <div className="sys-account-actions">
                      {eligibleForEnrollment && <button type="button" disabled={busy} onClick={() => openAction({ kind: 'enroll', account })}>签发绑定码</button>}
                      <button type="button" onClick={() => void readAudit(account)}><History size={16} aria-hidden="true" />查看 {account.username} 审计</button>
                    </div>
                    {audit?.accountId === account.id && <section className="sys-account-audit" aria-label={account.username + ' 的授权审计'}>
                      <h3>最近授权审计 · {account.username}</h3>
                      {audit.loading ? <p className="sys-muted" role="status">正在读取 {account.username} 的审计记录…</p>
                        : audit.error ? <p className="sys-error" role="alert">{audit.error}</p>
                        : audit.rows.length === 0 ? <p className="sys-muted">该账号暂无可见审计记录。</p>
                        : <ol className="sys-timeline">{audit.rows.map(row => <li key={row.id}>
                          <div><strong>{auditLabels[row.action] ?? row.action} · {row.entry ? entryNames[row.entry] : '系统'}</strong>
                            <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString('zh-CN')}</time></div>
                          <p>{row.reason}</p>
                        </li>)}</ol>}
                    </section>}
                    {!system && <StandardDelegationReviewPanel accountId={account.id} accountLabel={account.username} />}
                  </div>
                </details>
              </article>
            })}
          </div>}
          {!loading && !listError && (page > 1 || results?.hasMore) && <nav className="system-pagination" aria-label="管理员列表分页">
            <span>第 {page} 页</span><div>
              <button type="button" disabled={page === 1 || busy} onClick={() => setPage(value => value - 1)}>上一页</button>
              <button type="button" disabled={!results?.hasMore || busy} onClick={() => setPage(value => value + 1)}>下一页</button>
            </div>
          </nav>}
        </section>
        <div hidden={view !== 'content'} className="sys-panel sys-content-grants">
          {user && <AdminContentPermissions key={user.id} actorId={user.id} />}
        </div>
        <section hidden={view !== 'tools'} className="sys-panel" aria-label="工具授权工作台">
          {toolsVisited && user && <AdminToolLicenses key={user.id} actorId={user.id} active={view === 'tools'} focus={toolFocus} />}
        </section>
      </div>
      <aside className="sys-rail" aria-label="授权操作准备">
        <details className="sys-panel sys-verification">
          <summary><ShieldCheck size={18} aria-hidden="true" />操作验证</summary>
          <p className="sys-muted">授权、撤权和签发绑定码需要近期双因素验证，有效期五分钟。</p>
          <AdminStepUp />
        </details>
      </aside>
    </div>

    <ManagementDialog open={action !== null} title={actionTitle} description={actionDescription}
      onClose={() => setAction(null)} closeDisabled={busy} className="sys-account-dialog" width="compact">
      <form className="sys-operation-form" onSubmit={event => { event.preventDefault(); void submitAction() }}>
        {action?.kind === 'create' && <>
          <label className="system-field">新管理账号
            <input value={newUsername} onChange={event => setNewUsername(event.target.value)} autoComplete="off"
              autoCapitalize="none" spellCheck={false} required minLength={4} maxLength={64} disabled={busy} />
          </label>
          <label className="system-field">授权入口
            <select value={newEntry} disabled={busy} onChange={event => setNewEntry(event.target.value as AdminEntry)}>
              {Object.entries(entryLabels).map(([entry, label]) => <option key={entry} value={entry}>{label}</option>)}
            </select>
          </label>
        </>}
        <label className="system-field">本次变更原因
          <textarea rows={3} required maxLength={500} value={reason} disabled={busy} onChange={event => setReason(event.target.value)} />
        </label>
        {actionError && <p className="sys-message sys-error" role="alert">{actionError}</p>}
        <div className="sys-operation-actions">
          <button type="button" disabled={busy} onClick={() => setAction(null)}>取消</button>
          <button type="submit" className="sys-primary" disabled={busy || !reason.trim()}>
            {busy ? '正在提交…' : action?.kind === 'create' ? '新建并签发绑定码' : action?.kind === 'enroll' ? '确认签发绑定码' : '确认授予权限'}
          </button>
        </div>
      </form>
    </ManagementDialog>
    {enrollment && <ManagementDialog open title="一次性绑定码" description={enrollment.username} width="compact"
      className="sys-account-dialog" onClose={() => setEnrollment(null)}>
      <section className="sys-operation-form" aria-label="私密绑定信息">
        <p>此绑定码在 {new Date(enrollment.expiresAt).toLocaleString('zh-CN')} 前可用，请通过已核实的私密渠道交给本人。</p>
        <label className="system-field">一次性绑定码<input readOnly value={enrollment.enrollmentToken} autoComplete="off" /></label>
        <p>{enrollment.initialActivation ? '本人在绑定页自行设置密码。' : '本人在绑定页使用当前密码。'}绑定完成后再登录。</p>
        <div className="sys-operation-actions">
          {enrollment.entries.map(entry => <a key={entry} href={entryAdminEnrollmentUrl(entry, enrollment.initialActivation)} target="_blank" rel="noreferrer">
            {enrollment.entries.length === 1 ? '打开绑定页' : `打开 ${entryNames[entry]} 绑定页`}
          </a>)}
          <button type="button" onClick={() => setEnrollment(null)}>关闭绑定信息</button>
        </div>
      </section>
    </ManagementDialog>}
  </div>
}
