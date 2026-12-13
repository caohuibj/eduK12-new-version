import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { bindTeacherModules, verifyAuthoredScoringMaterial } from './release-bindings'
import { compileReflection, compileResources } from './self-report'
import { compilePractice } from './practice'
import { compileHumanMaterial } from './human-material'
import { compileEvidenceModule, evidenceModuleIds } from './evidence-module'
import { compileDevelopmentLesson } from './learning-c'
import { compileNewTeacherLearning } from './learning-a'
import { compileStoryboardAssets } from './storyboard-asset'
import { projectStoryboard } from './storyboard'
import { compileDynamicModule } from './dynamic-native'
import { compileDynamicCase } from './dynamic-case'
import { bankEnvelope, parseChoiceItem } from './bank.schema'

// Source files live in the private development kit, outside the public application tree.
export const teacherBankReleases = {
  A: { bankId: 'TPCL-A-NEW-TEACHER', count: 59, sha256: '9d39041617ddfff7d7027dfe7aa5bae242d7595c07f9eefbe369654010e9ce25',
    fixedModules: ['A-REASONING', 'A-SJT'] },
  B: { bankId: 'B_TEACHER_PROFESSIONAL_COMPETENCE', count: 60, sha256: '3eaa3b407f41b6e901a277e32e487eefe04a8f568a0fe5ec1c09167bc32b8a02',
    fixedModules: ['B-EVID', 'B-GPK', 'B-SJT'] },
  C: { bankId: 'C-PROFESSIONAL-DEVELOPMENT', count: 80, sha256: '9c6f5e8d352cd33d7b937c8956d2f664f75d14567a8ccac2900cae251a1e9e4d',
    fixedModules: ['C-FORM-A', 'C-FORM-B', 'C-FORM-C', 'C-FORM-D'] },
} as const
export type TeacherScenario = keyof typeof teacherBankReleases

export function pinnedTeacherText(root: string, relative: string, digest: string) {
  const bytes = readFileSync(join(root, relative))
  if (createHash('sha256').update(bytes).digest('hex') !== digest) throw new Error('Teacher material digest mismatch: ' + relative)
  return bytes.toString('utf8')
}

export function loadTeacherBank(root: string, scenario: TeacherScenario) {
  const release = teacherBankReleases[scenario]
  if (!release) throw new Error('Unknown teacher bank')
  const bytes = readFileSync(join(root, 'seeds', scenario + '_bank.json'))
  if (createHash('sha256').update(bytes).digest('hex') !== release.sha256) throw new Error(`Teacher bank digest mismatch: ${scenario}`)
  const source: unknown = JSON.parse(bytes.toString('utf8'))
  const bank = bankEnvelope.parse(source)
  const items = new Map(bank.items.map(item => [item.itemId, item]))
  const memberships = bank.modules.flatMap(m => m.itemIds)
  if (bank.bankId !== release.bankId || items.size !== release.count || items.size !== bank.items.length ||
      new Set(bank.modules.map(m => m.moduleId)).size !== bank.modules.length ||
      memberships.length !== items.size || new Set(memberships).size !== items.size ||
      bank.modules.some(m => m.assignedCount !== m.itemIds.length || m.itemIds.some(id => items.get(id)?.moduleId !== m.moduleId))) {
    throw new Error(`Invalid teacher bank membership: ${scenario}`)
  }
  bank.items.forEach(verifyAuthoredScoringMaterial)
  const fixedModules = release.fixedModules.map(moduleId => {
    const module = bank.modules.find(m => m.moduleId === moduleId)
    if (!module) throw new Error(`Missing teacher module: ${moduleId}`)
    return { scenario, moduleId, title: module.title, contentVersion: bank.contentVersion,
      scoringVersion: bank.scoringVersion, reportVersion: bank.reportVersion,
      items: module.itemIds.map(id => parseChoiceItem(items.get(id))) }
  })
  const dynamicCases = bank.items.filter(item => item.type === 'DYNAMIC_THREE_ROUND').map(compileDynamicCase)
  const dynamic = bank.modules.find(m => m.moduleId === 'B-DYN')
  const dynamicModule = dynamic ? compileDynamicModule(dynamic, dynamic.itemIds.map(id => dynamicCases.find(c => c.itemId === id)!), release.sha256) : null
  const observation = bank.modules.find(m => m.moduleId === 'B-OBS')
  const storyboards = observation?.itemIds.map(id => projectStoryboard(items.get(id))) ?? []
  const evidenceModules = bank.modules.filter(m => evidenceModuleIds.some(id => id === m.moduleId)).map(m =>
    compileEvidenceModule({ ...m, items: m.itemIds.map(id => items.get(id)) }, release.sha256))
  const writtenWorks = evidenceModules.flatMap(compiled=>{
    const {moduleId}=compiled
    if (moduleId!=='B-CREATE' && moduleId!=='B-EXP' && moduleId!=='C-REVISION') return []
    const section=bank.modules.find(m=>m.moduleId===moduleId)!
    const minutes=section.itemIds.reduce((sum,id)=>sum+Number(items.get(id)!.targetSeconds),0)/60
    return [{...compiled,moduleId:moduleId as 'B-CREATE'|'B-EXP'|'C-REVISION',itemIds:section.itemIds,
      entryGuidance:section.assignedCount+' 项任务，预计 '+minutes+' 分钟。可暂停并恢复，每项作品都可跳过。'+
        (moduleId==='B-EXP'?'请用文字填写解释与图示描述。':'初稿确认后保存原文，阅读反馈后填写修订稿。')}]
  })
  const reflection = evidenceModules.find(m=>m.moduleId==='A-REFLECTION')
  const reflectionModule = reflection ? compileReflection(reflection, bank.modules.find(m=>m.moduleId===reflection.moduleId)!.itemIds.map(id=>items.get(id)),
    pinnedTeacherText(root,'docs/02_A_new_teacher.md','ab6697dc8e7203856dfe6f8049521ac3b082c59384d0c67c63eb521845cc6079')) : null
  const resources=evidenceModules.find(m=>m.moduleId==='C-RESOURCES')
  const resourceModule=resources?compileResources(resources,bank.modules.find(m=>m.moduleId===resources.moduleId)!.itemIds.map(id=>items.get(id))):null
  const learning = bank.modules.find(m => m.moduleId === 'A-LEARNING')
  const newTeacherLearning = scenario === 'A' && learning ? compileNewTeacherLearning(source,
    { ...learning, items: learning.itemIds.map(id => items.get(id)) }, release.sha256) : null
  const developmentLessons = bank.modules.filter(m => scenario === 'C' && ['C-L01', 'C-L02'].includes(m.moduleId)).map(m =>
    compileDevelopmentLesson(m, m.itemIds.map(id => items.get(id)), release.sha256))
  const humanMaterials = bank.items.filter(i => ['INTERVIEW', 'MICROTEACH', 'OBSERVATION_RUBRIC'].includes(i.type)).map(i => compileHumanMaterial(i, release.sha256))
  const shared = JSON.parse(pinnedTeacherText(root, 'seeds/shared_practice.json', 'ffd8a5844103f1619519572d5b102f1d58bc426b57de85bbf42a593ea8974454'))
  const local = scenario === 'B' ? pinnedTeacherText(root, 'docs/04_B_professional_competence.md', '1a9f82494245d5028c5e98fdef1d66f2410313d659b06e80c7933cda73a67167') : bank.practiceItems
  const practice = compilePractice(scenario, shared, local, release.sha256)
  const obs = evidenceModules.find(m => m.moduleId === 'B-OBS')
  const storyboardAssets = obs ? compileStoryboardAssets(root, storyboards, obs.runtime.compiledRuntimeHash) : null
  const participant = [...fixedModules, ...evidenceModules].map(m => m.moduleId)
  if (newTeacherLearning) participant.push(newTeacherLearning.moduleId)
  if (dynamicModule) participant.push(dynamicModule.moduleId)
  participant.push(...developmentLessons.map(l => l.caseId))
  const bindings = bindTeacherModules(bank, release.sha256, participant, humanMaterials.map(m => m.moduleId))
  const longitudinal = scenario === 'C' ? (source as {longitudinal:unknown}).longitudinal : null
  return { longitudinal, writtenWorks, reflectionModule, resourceModule, bindings, storyboardAssets, dynamicModule, practice, humanMaterials, developmentLessons, newTeacherLearning, evidenceModules, storyboards, dynamicCases, bankId: bank.bankId, bankHash: release.sha256, studyEnabled: bank.studyEnabled, itemCount: items.size, fixedModules }
}
export type FixedChoiceModule = ReturnType<typeof loadTeacherBank>['fixedModules'][number]
