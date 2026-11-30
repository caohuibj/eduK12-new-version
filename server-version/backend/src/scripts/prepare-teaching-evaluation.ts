import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { canonicalHash } from '../modules/assessment-runtime/canonical'
import { listTeachingEvaluationForms } from '../modules/teaching-evaluation/bank'
import { declarations, version, type PreparedForm } from '../modules/teaching-evaluation/declaration'
import { checkFormGitRelease } from '../modules/form/git-release'

const root = resolve(__dirname, '../modules/form/templates')
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n'
const filename = version + '.json'

function materialize(form: PreparedForm) {
  const target = join(root, form.toolKey)
  const {content, report, index} = declarations(form)
  if (existsSync(target)) {
    // Release decisions belong to governance. Only compare the immutable axes.
    const current = checkFormGitRelease(root, form.toolKey)
    if (!current.releases.some(row => row.releaseKey === version && row.contentHash === canonicalHash(content)
      && row.reportHash === canonicalHash(report))) throw Error('请为修订后的题本选择新版本：' + form.toolKey)
    return
  }
  const stage = mkdtempSync(join(root, '.ctqi-'))
  try {
    const folder = join(stage, form.toolKey)
    mkdirSync(join(folder, 'reports'), {recursive: true})
    writeFileSync(join(folder, filename), json(content))
    writeFileSync(join(folder, 'reports', filename), json(report))
    writeFileSync(join(folder, 'releases.json'), json(index))
    checkFormGitRelease(stage, form.toolKey)
    renameSync(folder, target)
  } finally {
    rmSync(stage, {recursive: true, force: true})
  }
}

const keys = new Set(process.argv.slice(2))
const all = keys.size === 1 && keys.has('--all')
if (!keys.size || (!all && [...keys].some(key => !/^ctqi_[a-z0-9_]+$/.test(key)))) {
  throw Error('Usage: npm run teaching-evaluation:prepare -- <toolKey...> | --all')
}
const forms = [...listTeachingEvaluationForms()].filter(form => all || keys.has(form.toolKey))
if (!all && forms.length !== keys.size) throw Error('未知评教题本，请检查年级、学科及题块')
for (const form of forms) materialize(form)
console.log(JSON.stringify({validated: forms.length, version}))
