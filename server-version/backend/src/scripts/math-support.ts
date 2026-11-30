import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import {
  getMathSupportExposure, kitVersion, listMathSupportProfiles, mathSupportManifestHash,
} from '../modules/math-learning-support/catalog'
import { planMathSupportSlots } from '../modules/math-learning-support/compile'

const testRoot = 'src/__tests__/math-learning-support/'
const materialSuites = ['contracts', 'forms', 'scales', 'core', 'learning-materials', 'situations-kit', 'native-situation', 'reuse-measurements', 'reuse-cognitive']
const goldenSuites = ['scale-kit-golden', 'class-aggregate', 'math-challenge', 'math-monitor', 'math-restudy']

function preview() {
  const protocol = listMathSupportProfiles().map(profile => {
    const knowledgeStates = Object.fromEntries(profile.studentSegments.flat().flatMap(id => {
      const exposure = getMathSupportExposure(id)
      return exposure ? [[exposure.confirmationKey, 'TAUGHT' as const]] : []
    }))
    const definition = planMathSupportSlots(profile.band, {
      protocolKey: profile.protocolKey, form: profile.form,
      ...(profile.band === 'K' ? { ageMonths: 60 } : {}),
      knowledgeStates,
      accommodations: { neutralReadAloud: profile.band === 'K' || profile.band === 'P1', inputMode: 'SELF' },
    })
    return { ...definition,
      roles: Object.fromEntries(Object.entries(definition.roles).map(([role, slots]) => [role, slots.map(slot => ({
        slotKey: slot.slotKey, toolKey: slot.tool.id, materialBand: slot.materialBand, segment: slot.segment,
        state: slot.state === 'READY_TO_RESOLVE' && slot.tool.origin === 'REUSE' ? 'SOURCE_AUTHORIZATION_REQUIRED' : slot.state,
      }))])),
      optionalStudentToolIds: profile.optionalStudentTools,
    }
  })
  process.stdout.write(JSON.stringify({ kitVersion, manifestHash: mathSupportManifestHash, previewOnly: true, protocol }, null, 2) + '\n')
}

function runSuites(names: string[]) {
  if (!process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY) {
    process.stderr.write('MATH_SUPPORT_PRIVATE_BANK_DIRECTORY must point to the issued private math support data folder.\n')
    process.exitCode = 2
    return
  }
  const vitest = resolve('node_modules/vitest/vitest.mjs')
  const result = spawnSync(process.execPath, [vitest, 'run', '--maxWorkers=1', ...names.map(name => testRoot + name + '.test.ts')], { stdio: 'inherit' })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}

switch (process.argv[2]) {
  case 'preview': preview(); break
  case 'check': runSuites(materialSuites); break
  case 'golden': runSuites(goldenSuites); break
  default:
    process.stderr.write('Use check, golden, or preview.\n')
    process.exitCode = 2
}
