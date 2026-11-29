import { cognitiveCatalog } from '../modules/cognitive/generated/catalog'
import registered from '../modules/cognitive/generated/identities.json'
import { listNativeTaxonomyConfigOverrides, resolveNativeTaxonomy } from '../modules/cognitive/library/native-taxonomy'
import { cognitiveTaxonomyDomains, cognitiveTaxonomyRevision, getCognitiveConstruct } from '../modules/cognitive/library/taxonomy'

// Print a review copy from task-owned declarations. Versions with differing
// indicators or classifications each have their own row, including historical ones.
const productTasks = new Set(Object.keys(cognitiveCatalog))
const versions = registered.identities.filter(({ testType }) => productTasks.has(testType))
const rows = versions.map(({ testType, engineVersion, scoringVersion }) => {
  const mapping = resolveNativeTaxonomy(testType, engineVersion, scoringVersion)
  if (!mapping) throw new Error(`缺少分类：${testType}/${engineVersion}/${scoringVersion}`)
  const construct = getCognitiveConstruct(mapping.primary)
  if (!construct) throw new Error(`无效的二级分类：${mapping.primary}`)
  return { testType, engineVersion, scoringVersion, mapping, construct }
}).sort((a, b) => a.mapping.primary.localeCompare(b.mapping.primary)
  || a.testType.localeCompare(b.testType) || a.engineVersion.localeCompare(b.engineVersion, 'en', { numeric: true })
  || a.scoringVersion.localeCompare(b.scoringVersion, 'en', { numeric: true }))

const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ')
const secondaryLabels = (keys: readonly string[]) => keys.map(key => getCognitiveConstruct(key)!.label).join('、') || '—'
const lines = [
  '# 原生认知测量逐版本分类清单', '',
  `分类字典 ${cognitiveTaxonomyRevision}。产品源目录包含 ${productTasks.size} 种任务，合计 ${versions.length} 个已登记的引擎与计分版本组合。表中包含历史版本。管理员在各入口看到的工具取决于当前版本准入和许可状态。`, '',
  '本清单由任务包声明生成。在 `server-version/backend` 执行 `node --import tsx src/scripts/export-cognitive-taxonomy.ts` 可导出当前快照。修订主类、依据或指标时编辑任务的 `governance.ts`。', '',
]
for (const domain of cognitiveTaxonomyDomains) {
  const domainRows = rows.filter(row => domain.constructs.some(term => term.key === row.mapping.primary))
  lines.push(`## ${domain.key} ${domain.label}`, '')
  if (!domainRows.length) {
    lines.push('当前没有以该领域为主类的原生任务。', '')
    continue
  }
  lines.push('| 二级分类 | 测验 | 引擎 / 计分 | 相关构念 | 主要指标依据 | 归类说明 |',
    '| --- | --- | --- | --- | --- | --- |')
  for (const { testType, engineVersion, scoringVersion, mapping, construct } of domainRows) {
    const link = `[${cell(mapping.label)}](../../server-version/backend/src/modules/cognitive/tasks/${testType}/governance.ts) · \`${testType}\``
    lines.push(`| ${construct.label} | ${link} | ${engineVersion} / ${scoringVersion} | ${secondaryLabels(mapping.secondary)} | ${mapping.metrics.map(key => '`' + key + '`').join('、')} | ${cell(mapping.rationale)} |`)
  }
  lines.push('')
}
const exceptions = listNativeTaxonomyConfigOverrides()
if (exceptions.length) {
  const profileLabels = { experience: '体验', standard: '标准', research: '科研' }
  lines.push('## 特定配置与模式的分类差异', '',
    '下列配置与模式组合使用各自的归类依据。其余配置和模式参见上表相应的引擎与计分版本。', '',
    '| 测验 | 引擎 / 计分 | 配置 | 模式 | 主构念 | 相关构念 | 依据 |',
    '| --- | --- | --- | --- | --- | --- | --- |')
  for (const {testType, engineVersion, scoringVersion, configVersion, profile, mapping} of exceptions) {
    lines.push(`| ${testType} | ${engineVersion} / ${scoringVersion} | ${configVersion} | ${profileLabels[profile]} | ${getCognitiveConstruct(mapping.primary)!.label} | ${secondaryLabels(mapping.secondary)} | ${cell(mapping.rationale)} |`)
  }
  lines.push('')
}
process.stdout.write(lines.join('\n'))
