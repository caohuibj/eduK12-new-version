import { describe, expect, it } from 'vitest'
import { previewStudyPublication, studyCreateSchema } from '../../modules/teacher-assessment/study-publication'
import { authority, catalog, digest, draft } from './publication-fixture'

describe('teacher study publication contract',() => {
  it('rejects unknown authoring fields, duplicate modules and invalid IANA zones',() => {
    for (const change of [{score:0},{ownerId:'other'},{selectedModules:['same','same']},{timezone:'test/not-a-zone'},{retentionDays:366}])
      expect(studyCreateSchema.safeParse({...draft,...change}).success).toBe(false)
  })
  it('orders modules by frozen bank membership and separates evidence from native core',() => {
    const preview = previewStudyPublication(draft,catalog,authority)
    expect(preview.blockingErrors).toEqual([])
    expect(preview.frozenManifestPreview.moduleBindings.map(m => [m.moduleId,m.requiredForCore,m.instrumentKey]))
      .toEqual([['test-core',true,'test-core'],['test-human',false,null]])
    expect(previewStudyPublication({...draft,selectedModules:[...draft.selectedModules].reverse()},catalog,authority).manifestHash).toBe(preview.manifestHash)
    expect(Object.isFrozen(preview.frozenManifestPreview.moduleBindings[0].itemIds)).toBe(true)
    for (const change of [{retentionDays:31},{mode:'DEVELOPMENT'},{timezone:'UTC'}])
      expect(previewStudyPublication({...draft,...change},catalog,authority).manifestHash).not.toBe(preview.manifestHash)
  })
  it('reports missing required modules, unknown slots and unregistered participant runtimes',() => {
    const result = previewStudyPublication({...draft,selectedModules:['unknown','test-unavailable']},catalog,authority)
    expect(result.blockingErrors.map(e => e.code)).toEqual(['REQUIRED_MODULE_MISSING','UNKNOWN_MODULE','NATIVE_RUNTIME_UNAVAILABLE'])
  })
  it('requires exact source and one matching organization receipt for each optional scale',() => {
    const binding = {instrumentKey:'test-scale',instrumentVersion:'1',scoringVersion:'2',sourceSha256:digest,CReleaseId:'C1',PReleaseId:'P1',
      RReleaseId:'R1',publicationCapabilityId:'cap1',organizationGrantId:'grant1',commercialNature:'NON_COMMERCIAL',
      purpose:draft.purpose,audience:'PARTICIPANT',allowedEntry:'SURVEY'}
    const receipt = {binding,bindingId:'binding1',organizationId:authority.organizationId,effectivePolicyHash:digest}
    const calculate = (bindings:typeof binding[], receipts:typeof receipt[]) =>
      previewStudyPublication({...draft,optionalScaleBindings:bindings},catalog,{...authority,scaleReceipts:receipts})
    expect(calculate([binding],[receipt]).frozenManifestPreview.optionalScaleBindingIds).toEqual(['binding1'])
    for (const proofs of [[],[receipt,receipt],[{...receipt,organizationId:'other'}],[{...receipt,binding:{...binding,RReleaseId:'R2'}}]])
      expect(calculate([binding],proofs).blockingErrors[0].code).toBe('SCALE_BINDING_UNAVAILABLE')
    expect(calculate([{...binding,sourceSha256:'c'.repeat(64)}],[receipt]).blockingErrors[0].code).toBe('SOURCE_VERSION_MISMATCH')
    expect(calculate([binding,binding],[receipt]).blockingErrors[0].code).toBe('DUPLICATE_BINDING')
  })
})
