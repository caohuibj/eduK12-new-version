import { PrismaClient } from '@prisma/client'
import { listScaleInstrumentSources } from '../../src/modules/scale/onboarding/instrument-registry'
import { materializeScaleInstrumentContent } from '../../src/modules/scale/onboarding/materialize'
import { migrateLegacyAdexiV1Row } from './scale-legacy-migrations'

/**
 * Seed one deployment row per scale code. The registry retains every content version.
 * New rows remain DRAFT/HIDDEN; deployment activation and publication are separate.
 */
export async function seedScalePackages(prisma: PrismaClient, adminId: string): Promise<void> {
  await migrateLegacyAdexiV1Row(prisma)
  const versionsByKey = new Map<string, string[]>()
  for (const source of listScaleInstrumentSources()) {
    if (!source.executable) continue
    const { instrumentKey, instrumentVersion } = source.identity
    const versions = versionsByKey.get(instrumentKey) ?? []
    versions.push(instrumentVersion)
    versionsByKey.set(instrumentKey, versions)
  }

  for (const [instrumentKey, versions] of versionsByKey) {
    // Adding a research revision must not replace the installed version or
    // change the historic default of a fresh deployment.
    let instrumentVersion = versions[0]
    if (versions.length > 1) {
      const installed = await prisma.scale.findUnique({ where: { code: instrumentKey }, select: { instrumentVersion: true } })
      if (installed && !versions.includes(installed.instrumentVersion)) throw new Error('DEPLOYMENT_VERSION_CONFLICT')
      instrumentVersion = installed?.instrumentVersion ?? versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0]
    }
    const result = await materializeScaleInstrumentContent(prisma, { instrumentKey, instrumentVersion, actorUserId: adminId })
    if (result.instruction.diagnostics.length) console.warn(`Scale instruction ${instrumentKey}@${instrumentVersion}: ${result.instruction.diagnostics.join(',')}`)
    console.log(`Scale source ${instrumentKey}@${instrumentVersion}: ${result.created ? 'created DRAFT/HIDDEN' : 'verified'}`)
  }
}
