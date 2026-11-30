import { createHash } from 'node:crypto'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'

export const EXTERNAL_MATRIX_SOURCES = retainImmutableCanonicalValue({
  OMIB: {
    candidateProtocol: 'R03',
    sourceReference: 'https://doi.org/10.3390/jintelligence10030041',
    currentDisposition: 'RIGHTS_REVIEW_REQUIRED',
    audience: 'RESEARCH_ONLY',
  },
  'MaRs-IB': {
    sourceReference: 'https://doi.org/10.1098/rsos.190232',
    currentDisposition: 'NONCOMMERCIAL_REFERENCE_ONLY',
    audience: 'RESEARCH_ONLY',
  },
  ICAR: {
    sourceReference: 'https://sms.statistik.tu-dortmund.de/en/research/projects/completed-research-projects/international-cognitive-ability-resource-icar/',
    currentDisposition: 'AUTHORIZED_EXTERNAL_CRITERION_ONLY',
    audience: 'RESEARCH_ONLY',
  },
} as const)

type ExternalSource = keyof typeof EXTERNAL_MATRIX_SOURCES
type FileRole = 'LICENSE' | 'ITEM_DATA' | 'STIMULUS' | 'GENERATOR' | 'ANALYSIS'
type FilePermission = 'INTERNAL_RESEARCH_USE' | 'MODIFY' | 'DISTRIBUTE'

export interface ExternalMatrixArchiveManifest {
  readonly schemaVersion: 1
  readonly source: ExternalSource
  readonly archiveVersion: string
  readonly archiveUrl: string
  readonly authors: readonly string[]
  readonly sourceParameterModel: string
  readonly sourceSampleReference: string
  readonly files: readonly {
    readonly path: string
    readonly role: FileRole
    readonly sha256: string
    readonly license: string
  }[]
}

/** Receipt from the trusted offline rights review, not from an archive provider or assessment request. */
export interface ExternalMatrixRightsReview {
  readonly decision: 'APPROVED'
  readonly scope: 'CONTROLLED_NONCOMMERCIAL_RESEARCH'
  readonly manifestHash: string
  readonly reviewId: string
  readonly rightsReviewerId: string
  readonly maintainerReviewerId: string
  readonly licenseCompatibilityRef: string
  readonly files: readonly {
    readonly path: string
    readonly sha256: string
    readonly permissions: readonly FilePermission[]
    readonly obligationsRef: string
  }[]
}

interface ExternalMatrixArchiveImport {
  readonly manifest: ExternalMatrixArchiveManifest
  readonly archiveFiles: readonly { readonly path: string; readonly bytes: Uint8Array }[]
  readonly target: 'RESEARCH' | 'PRODUCTION'
  readonly review?: ExternalMatrixRightsReview
}

const requiredFileRoles: ReadonlySet<FileRole> = new Set(['LICENSE', 'ITEM_DATA', 'STIMULUS', 'GENERATOR', 'ANALYSIS'])
const digest = /^[a-f0-9]{64}$/
const validPathSegment = /^[A-Za-z0-9._ -]+$/

function reject(reason: string): never {
  throw new Error('External matrix import: ' + reason)
}

function validArchivePath(path: string): boolean {
  return path.length <= 255 && path.split('/').every(part =>
    validPathSegment.test(part) && part === part.trim() && part !== '.' && part !== '..')
}

function httpsSource(url: string): boolean {
  if (!URL.canParse(url)) return false
  const parsed = new URL(url)
  return parsed.protocol === 'https:' && !parsed.username && !parsed.password
}

function recordByPath<T extends { readonly path: string }>(files: readonly T[]) {
  const result = new Map<string, T>()
  const normalized = new Set<string>()
  for (const file of files) {
    const path = file.path.toLowerCase()
    if (!validArchivePath(file.path) || normalized.has(path)) reject('unsafe or duplicate file path')
    result.set(file.path, file)
    normalized.add(path)
  }
  return result
}

/**
 * Verify a pinned OMIB archive for an isolated research import. This verifies supplied
 * bytes and rights evidence before import and leaves source files and source parameters intact.
 */
export function admitExternalMatrixArchive(input: ExternalMatrixArchiveImport) {
  const { manifest, review } = input
  if (input.target !== 'RESEARCH' || manifest.source !== 'OMIB') reject('source or destination is outside the authorized import scope')
  if (manifest.schemaVersion !== 1 || !manifest.archiveVersion.trim() || !httpsSource(manifest.archiveUrl)
    || manifest.authors.length === 0 || manifest.authors.some(author => !author.trim())
    || !manifest.sourceParameterModel.trim() || !manifest.sourceSampleReference.trim()) reject('incomplete source provenance')

  const manifestHash = canonicalHash(manifest)
  if (!review || review.decision !== 'APPROVED' || review.manifestHash !== manifestHash
    || review.scope !== 'CONTROLLED_NONCOMMERCIAL_RESEARCH' || !review.reviewId.trim()
    || !review.rightsReviewerId.trim() || !review.maintainerReviewerId.trim()
    || review.rightsReviewerId === review.maintainerReviewerId
    || !review.licenseCompatibilityRef.trim()) reject('trusted archive-bound rights review required')

  const declared = recordByPath(manifest.files)
  const approved = recordByPath(review.files)
  const payloads = recordByPath(input.archiveFiles)
  const roles = new Set(manifest.files.map(file => file.role))
  if (roles.size !== requiredFileRoles.size || [...requiredFileRoles].some(role => !roles.has(role))
    || declared.size !== approved.size || declared.size !== payloads.size) reject('file-role or manifest coverage mismatch')

  for (const [path, file] of declared) {
    const approval = approved.get(path)
    const payload = payloads.get(path)
    if (!digest.test(file.sha256) || !file.license.trim() || !approval || !approval.obligationsRef.trim()
      || approval.sha256 !== file.sha256 || !approval.permissions.includes('INTERNAL_RESEARCH_USE')
      || !payload || !(payload.bytes instanceof Uint8Array)
      || createHash('sha256').update(payload.bytes).digest('hex') !== file.sha256) reject('file bytes or permissions mismatch')
  }

  return retainImmutableCanonicalValue({
    schemaVersion: 1,
    source: manifest.source,
    sourceVersion: manifest.archiveVersion,
    manifestHash,
    rightsReviewHash: canonicalHash(review),
    usage: 'RESEARCH_ONLY',
    modificationAuthorizedByAdmission: false,
    distributionAuthorizedByAdmission: false,
  } as const)
}
