import { Prisma } from '@prisma/client'
import { listScaleInstrumentSources } from '../../scale/onboarding/instrument-registry'
import { standardReleaseEntryProducts } from '../../measurement-content/eligible-standard'
import type { StandardCombinationEntryProduct } from '../../assessment-governance/tool-entry-policy'
import candidates from './standard-candidates.json'
import { developmentStandardDeclarations } from './standard-declarations'

type StoredStandard = {
  toolKey: string
  state: 'APPROVED' | 'TRIAL_RUNNING' | 'TRIAL_FAILED' | 'ONLINE' | 'WITHDRAWN'
  currentEntries: StandardCombinationEntryProduct[]
}
const exactDeclarations = new Map(Object.entries(developmentStandardDeclarations))

/** Metadata for current system administrators. The SQL reuses the native
 * exact release and entry policy and never projects snapshots or item data. */
export async function listDevelopmentStandardIntake(db: Pick<Prisma.TransactionClient, '$queryRaw'>) {
  const { joins, entries } = standardReleaseEntryProducts('r')
  const matches = [...exactDeclarations].map(([key, pin]) => Prisma.sql`
    (${key}, ${pin.combinationHash}, ${pin.contentHash}, ${pin.versions.content}, ${pin.versions.parameters}, ${pin.versions.report})`)
  const releases = await db.$queryRaw<StoredStandard[]>(Prisma.sql`
    SELECT r.tool_key AS "toolKey", r.state, ${entries} AS "currentEntries"
    FROM survey_standard_releases r ${joins}
    WHERE (r.tool_key, r.combination_hash, r.snapshot#>>'{parts,CONTENT,hash}',
      r.snapshot->>'instrumentVersion', r.snapshot#>>'{parts,PARAMETERS,version}',
      r.snapshot#>>'{parts,REPORT,version}') IN (${Prisma.join(matches)})
  `)
  const observed = new Map(releases.map(row => [row.toolKey, row]))
  const names = new Map(listScaleInstrumentSources().map(source =>
    [source.identity.instrumentKey, source.catalog.identity.canonicalName]))
  return Object.entries(candidates).map(([toolKey, [group, catalogState]]) => {
    const declared = exactDeclarations.get(toolKey)
    const current = observed.get(toolKey)
    const declaredEntries: readonly StandardCombinationEntryProduct[] = declared?.declaredEntries ?? []
    const currentEntries = declaredEntries.filter(entry => current?.currentEntries.includes(entry))
    const blockers = ['PROJECT_BINDING_NOT_APPROVED']
    if (catalogState === 'NEEDS_LICENSE' || toolKey.startsWith('sdq_')) blockers.push('NEEDS_LICENSE')
    if (!declared) blockers.push('EXACT_RELEASE_UNAVAILABLE')
    if (declared && !current) blockers.push('EXACT_RELEASE_NOT_REGISTERED')
    if (current?.state === 'WITHDRAWN') blockers.push('RELEASE_WITHDRAWN')
    if (!currentEntries.includes('SCHOOL')) blockers.push('ENTRY_NOT_APPROVED')
    if (toolKey === 'asq5_youth_clinician_zh_cn_research') blockers.push('PROFESSIONAL_MANUAL_WORKFLOW_ONLY')
    return {
      toolKey, title: names.get(toolKey) ?? toolKey, group, catalogState, declared: declared ?? null,
      registeredState: current?.state ?? null, currentEntries, projectState: 'HOLD' as const, blockers,
    }
  })
}
