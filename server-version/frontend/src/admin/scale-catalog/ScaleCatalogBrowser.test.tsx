import {fireEvent, render, screen, within} from '@testing-library/react'
import {expect, it, vi} from 'vitest'
import type {StandardCatalogIndexRow, StandardCatalogIndexRelease} from '../../api/surveyStandard'
import ScaleCatalogBrowser, {type ScaleCatalogBrowserProps} from './ScaleCatalogBrowser'
import {createUnclassifiedScaleCatalogRecord, getScaleCatalogLeaf, type ScaleCatalogRecord} from './catalog'

function reviewed(key: string, title: string, leafId: string, extra: Partial<ScaleCatalogRecord> = {}): ScaleCatalogRecord {
  return {
    ...createUnclassifiedScaleCatalogRecord(key, '1.0.0', title),
    groupId: getScaleCatalogLeaf(leafId)?.group.id ?? null, leafId, ...extra,
  }
}
const reviewedRecords = [
  reviewed('tswq_en', '教师幸福感示例', 'work.well', {relatedLeafIds: ['school.bel']}),
  reviewed('who5', '代码来源示例', 'mh.well', {registerUrl: 'https://example.test/code-record'}),
  ...Array.from({length: 13}, (_, index) => reviewed('classroom-fixture-' + index, '课堂环境样例 ' + index, 'school.clim')),
]

function combination(id: string, state: StandardCatalogIndexRelease['state'], entries: StandardCatalogIndexRelease['entries']): StandardCatalogIndexRelease {
  return {id, state, entries, combinationHash: id + '-hash', versions: {CONTENT: '1.0.0', PARAMETERS: 'P1', REPORT: 'R1'}}
}

function runtime(toolKey: string, title: string, extra: Partial<StandardCatalogIndexRow> = {}): StandardCatalogIndexRow {
  return {
    toolKey, title, instrumentVersion: '1.0.0', releases: [], sourceKind: 'CODE_PACKAGE', nativeStatus: null,
    nativeVisibility: null, abbreviation: null, family: null, construct: null, locale: null, respondentTypes: [],
    minAge: null, maxAge: null, minGrade: null, maxGrade: null, sourceOnly: false, legacySearchTerms: [],
    governanceAvailable: true, identityConflict: false, ...extra,
  }
}

function mountCatalog(overrides: Partial<ScaleCatalogBrowserProps> = {}) {
  const props: ScaleCatalogBrowserProps = {
    reviewedRecords, runtimeRows: [], runtimeLoading: false, runtimeError: '',
    onRuntimeRetry: vi.fn(), onOpenGovernance: vi.fn(), onOpenAuthorizationPreview: vi.fn(), ...overrides,
  }
  return {...render(<ScaleCatalogBrowser {...props}/>), props}
}
const previewButton = () => screen.getByRole('button', {name: '预览授权范围'})
const search = (text: string) => fireEvent.change(screen.getByRole('searchbox', {name: '搜索量表'}), {target: {value: text}})
const toggle = (label: string, options: string[]) => {
  fireEvent.click(screen.getByRole('button', {name: new RegExp('^' + label)}))
  for (const option of options) fireEvent.click(screen.getByRole('checkbox', {name: option}))
}

it('submits every matched page and allows related constructs as search terms when selected', () => {
  const {props} = mountCatalog()
  fireEvent.click(previewButton())
  expect(props.onOpenAuthorizationPreview).toHaveBeenCalledWith(
    expect.arrayContaining([{toolKey: 'tswq_en', instrumentVersion: '1.0.0', releases: []}]), [])
  expect(vi.mocked(props.onOpenAuthorizationPreview).mock.calls[0]?.[0]).toHaveLength(reviewedRecords.length)
  search('学校归属')
  expect(previewButton()).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox', {name: '含关联题本'}))
  fireEvent.click(previewButton())
  expect(props.onOpenAuthorizationPreview).toHaveBeenLastCalledWith(
    expect.arrayContaining([{toolKey: 'tswq_en', instrumentVersion: '1.0.0', releases: []}]), [])
})

it('includes related domains in both parent counts and parent result scopes', () => {
  const {props} = mountCatalog()
  const getGroup = () => screen.getByRole('button', {name: /^课堂与学校环境 \d+$/})
  const count = () => getGroup().textContent?.match(/\d+$/)?.[0]
  const result = screen.getByRole('region', {name: '目录检索结果'})
  fireEvent.click(getGroup())
  const mainOnly = count()
  expect(within(result).getByRole('status')).toHaveTextContent(mainOnly + ' 条题本版本')
  fireEvent.click(screen.getByRole('checkbox', {name: '含关联题本'}))
  expect(Number(count())).toBeGreaterThan(Number(mainOnly))
  expect(within(result).getByRole('status')).toHaveTextContent(count() + ' 条题本版本')
  fireEvent.click(previewButton())
  expect(props.onOpenAuthorizationPreview).toHaveBeenLastCalledWith(
    expect.arrayContaining([{toolKey: 'tswq_en', instrumentVersion: '1.0.0', releases: []}]), [])
})

it('retains empty classifications in the framework and links to an explanatory empty result', () => {
  mountCatalog()
  fireEvent.click(screen.getByRole('button', {name: '完整分类体系'}))
  fireEvent.click(screen.getByRole('button', {name: '待收录'}))
  fireEvent.change(screen.getByRole('searchbox', {name: '搜索分类'}), {target: {value: 'mh.mania'}})
  const framework = screen.getByRole('region', {name: '完整分类体系'})
  expect(within(framework).getByText('待收录 · 0 份')).toBeVisible()
  fireEvent.click(within(framework).getByRole('button', {name: '查找躁狂与轻躁狂症状量表'}))
  expect(screen.getByText('此构念待收录，目前没有主分类或关联题本。')).toBeVisible()
})

it('keeps publication and entry on one exact release and passes only matched IDs and hashes', () => {
  const record = runtime('catalog-fixture', '预览组合夹具', {
    nativeStatus: 'PUBLISHED', nativeVisibility: 'HIDDEN', legacySearchTerms: ['组合夹具旧标签'],
    releases: [
      combination('school-online', 'ONLINE', ['SCHOOL']),
      combination('survey-online', 'ONLINE', ['SURVEY']),
      combination('school-withdrawn', 'WITHDRAWN', ['SCHOOL']),
    ],
  })
  const {props} = mountCatalog({runtimeRows: [record]})
  search('组合夹具旧标签')
  toggle('发布状态', ['已撤下'])
  toggle('已准入入口', ['School'])
  expect(screen.getByText('没有符合条件的量表。可调整筛选或搜索工具编码。')).toBeVisible()
  expect(previewButton()).toBeDisabled()
  fireEvent.click(screen.getByRole('button', {name: '移除筛选 发布状态 · 已撤下'}))
  fireEvent.click(previewButton())
  expect(props.onOpenAuthorizationPreview).toHaveBeenLastCalledWith([{
    toolKey: 'catalog-fixture', instrumentVersion: '1.0.0',
    releases: [{id: 'school-online', combinationHash: 'school-online-hash'}],
  }], ['SCHOOL'])
  fireEvent.click(screen.getByText('预览组合夹具').closest('summary')!)
  expect(screen.getByText('原生题本已发布')).toBeVisible()
  expect(screen.getByText('隐藏')).toBeVisible()
  fireEvent.click(screen.getByRole('button', {name: '预览此量表授权范围'}))
  expect(props.onOpenAuthorizationPreview).toHaveBeenLastCalledWith([{
    toolKey: 'catalog-fixture', instrumentVersion: '1.0.0',
    releases: [{id: 'school-online', combinationHash: 'school-online-hash'}],
  }], ['SCHOOL'])
})

it('keeps native-only tools in the catalog without offering exact governance or an online badge', () => {
  const {props} = mountCatalog({runtimeRows: [runtime('native-only', '历史原生夹具', {
    nativeStatus: 'PUBLISHED', nativeVisibility: 'HIDDEN', governanceAvailable: false,
  })]})
  search('历史原生夹具')
  toggle('更多筛选', ['原生题本已发布'])
  fireEvent.click(screen.getByText('历史原生夹具').closest('summary')!)
  expect(screen.getByText('暂无发布组合')).toBeVisible()
  expect(screen.queryByRole('button', {name: '查阅治理'})).not.toBeInTheDocument()
  fireEvent.click(previewButton())
  expect(props.onOpenAuthorizationPreview).toHaveBeenLastCalledWith([{toolKey: 'native-only', instrumentVersion: '1.0.0', releases: []}], [])
})

it('uses live imported metadata for a reused identity, isolates conflicts, and disables actions on stale reads', () => {
  const source = runtime('who5', '数据库导入量表别名', {sourceKind: 'DB_IMPORTED', abbreviation: '临时导入批号'})
  const {props, rerender} = mountCatalog({runtimeRows: [source]})
  search('临时导入批号')
  fireEvent.click(screen.getByText('数据库导入量表别名').closest('summary')!)
  expect(within(screen.getByRole('region', {name: '目录检索结果'})).getAllByText('待分类')).toHaveLength(1)
  expect(screen.queryByRole('link', {name: '量表备案'})).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', {name: '查阅治理'}))
  expect(props.onOpenGovernance).toHaveBeenLastCalledWith({toolKey: 'who5', instrumentVersion: '1.0.0', title: source.title})

  search('who5')
  const collision = runtime('who5', '编码冲突待复核', {identityConflict: true, releases: [combination('not-eligible', 'ONLINE', ['SCHOOL'])]})
  rerender(<ScaleCatalogBrowser {...props} runtimeRows={[source, collision]}/>)
  expect(screen.getByText('来源标识冲突 · 待核对')).toBeVisible()
  fireEvent.click(screen.getByText('编码冲突待复核').closest('summary')!)
  expect(screen.queryByRole('button', {name: '查阅治理'})).not.toBeInTheDocument()
  expect(screen.queryByRole('button', {name: '预览此量表授权范围'})).not.toBeInTheDocument()
  expect(previewButton()).toBeDisabled()

  rerender(<ScaleCatalogBrowser {...props} runtimeError="状态服务暂不可用"/>)
  expect(screen.getByRole('alert')).toHaveTextContent('状态服务暂不可用')
  expect(screen.getByRole('button', {name: '发布状态'})).toBeDisabled()
  expect(previewButton()).toBeDisabled()
  fireEvent.click(screen.getByRole('button', {name: '重新读取状态'}))
  expect(props.onRuntimeRetry).toHaveBeenCalledOnce()
})
