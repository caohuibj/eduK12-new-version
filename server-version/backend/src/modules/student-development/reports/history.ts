import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import type { CompositePublicationPlanV1 } from '../../assessment-runtime/composite-publication-plan'
import { developmentManifestV1, selectStudentDevelopmentPlan, StudentDevelopmentError, studentDevelopmentSelection } from '../plans'
import scaleContentV1 from '../materials/original_scales.json'
import { developmentReportV1, type DevelopmentReportEdition } from './report-content'

/** Both axes were already included in the immutable publication hash before this archive existed. */
export function createDevelopmentReportHistory(
  manifests: readonly (typeof developmentManifestV1)[], editions: readonly DevelopmentReportEdition[],
) {
  const declarations = new Map(manifests.map(manifest => [canonicalHash(manifest), retainImmutableCanonicalValue(manifest)]))
  const reports = new Map(editions.map(edition => {
    if (canonicalHash(edition.text) !== edition.identity.digest) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
    return [canonicalHash(edition.identity), retainImmutableCanonicalValue(edition)] as const
  }))
  return (publication: CompositePublicationPlanV1) => {
    const binding = publication.studentDevelopment
    const report = publication.studentDevelopmentReport && reports.get(canonicalHash(publication.studentDevelopmentReport))
    const manifest = binding && declarations.get(binding.declarationHash)
    if (!binding || !manifest || !report) throw new StudentDevelopmentError('REPORT_RESTRICTED')
    const { declarationHash: _hash, ...rawScope } = binding
    const scope = studentDevelopmentSelection.parse(rawScope)
    const { plan, slots } = selectStudentDevelopmentPlan(scope, manifest)
    if (plan.maturity !== 'DRAFT_PILOT' || slots.length !== publication.slots.length)
      throw new StudentDevelopmentError('REPORT_RESTRICTED')
    return { scope, plan, slots, report }
  }
}

export const developmentReportSelection = createDevelopmentReportHistory([developmentManifestV1], [developmentReportV1])

// These two fields belong to scale C and are absent from the legacy native Scale definition in the Bundle.
const scaleContexts = new Map(scaleContentV1.scales.map(scale => [scale.toolKey + '/1.0.0',
  Object.freeze({ informant: scale.informant, window: scale.window })]))
export const historicalScaleContext = (tool: string, contentVersion: string) => scaleContexts.get(tool + '/' + contentVersion)
