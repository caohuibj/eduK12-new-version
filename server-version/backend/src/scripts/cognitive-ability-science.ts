import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { link, open, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { z } from 'zod'
import { canonicalHash } from '../modules/assessment-runtime/canonical'
import { describeCtt, fitCalibrationCandidate } from '../modules/cognitive-ability/psychometrics/calibration-study'
import {
  scientificReviewSigningBytes, verifyCalibrationRelease, type TrustedScientificReviewer,
} from '../modules/cognitive-ability/psychometrics/releases'
import { simulateShadowCat } from '../modules/cognitive-ability/psychometrics/shadow-cat'

const usage = 'Usage: tsx src/scripts/cognitive-ability-science.ts <ctt|fit-calibration|simulate-cat> <input.json> <reviewers.json> <new-output.json>'
const maxInputBytes = 64 * 1024 * 1024
const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const version = z.string().regex(/^\d+\.\d+\.\d+$/).max(32)
const command = z.enum(['ctt', 'fit-calibration', 'simulate-cat'])
const mode = z.enum(['choice', 'constructed'])
const studyApproval = z.object({
  schemaVersion: z.literal(1),
  kind: z.literal('STUDY_INPUT'),
  datasetHash: digest,
  ethicsApprovalHash: digest,
  permissionReviewHash: digest,
  preregistrationHash: digest,
  reviewedAt: z.string().datetime(),
}).strict()
const fitDesign = z.object({
  calibrationVersion: version,
  splitSeed: key,
  model: z.enum(['2PL', 'RASCH']),
  maxIterations: z.number().int().min(1).max(120),
}).strict()
const signedStudyInput = z.object({
  study: z.object({
    studyId: key,
    bankVersion: version,
    mode,
    items: z.array(z.object({
      itemId: key,
      familyId: key,
      contentGroup: key,
      optionIds: z.array(key).min(2).max(32).optional(),
    }).strict()).min(1).max(2048),
    attempts: z.array(z.object({
      // Inputs are authorized pseudonyms generated upstream. No direct
      // identifiers, birth dates, transcript, or stimulus data are accepted.
      subjectId: key,
      siteId: key,
      formId: key,
      trials: z.array(z.object({
        itemId: key,
        response: z.union([z.literal(0), z.literal(1), z.null()]),
        optionId: key.nullable().optional(),
      }).strict()).min(1).max(2048),
    }).strict()).min(1).max(15000),
  }).strict(),
  fitDesign,
  reviewerKeyId: key,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
  studyApproval,
}).strict()
const catInput = z.object({
  calibration: z.unknown(),
  policy: z.object({
    ageBand: z.enum(['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7']),
    minimumByGroup: z.record(key, z.number().int().positive().max(30)),
  }).strict(),
  seed: key,
  replicationsPerCell: z.number().int().min(1).max(1000).optional(),
}).strict()
const publicReviewers = z.array(z.object({
  keyId: key,
  publicKeyPem: z.string().max(512).regex(/^-----BEGIN PUBLIC KEY-----\r?\n/),
  allowedKinds: z.array(z.enum(['STUDY_INPUT', 'CALIBRATION', 'NORM', 'COMPOSITE'])).min(1).max(4),
}).strict()).min(1).max(30)

async function readBoundedJson(path: string, limit: number) {
  const file = await open(path, 'r')
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size < 1 || info.size > limit) throw new Error('INVALID_BOUNDED_INPUT')
    const bytes = Buffer.alloc(info.size + 1)
    const result = await file.read({ buffer: bytes, position: 0, length: bytes.length })
    if (result.bytesRead !== info.size) throw new Error('INPUT_CHANGED_DURING_READ')
    const content = bytes.subarray(0, result.bytesRead)
    return {
      value: JSON.parse(content.toString('utf8')) as unknown,
      sha256: createHash('sha256').update(content).digest('hex'),
    }
  } finally {
    await file.close()
  }
}

async function writeNewOutput(path: string, value: unknown): Promise<void> {
  const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    // Publish the completed file atomically and fail if the destination exists.
    await link(temporary, path)
  } finally {
    await unlink(temporary).catch(error => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    })
  }
}

function loadReviewers(value: unknown) {
  const rows = publicReviewers.parse(value)
  if (new Set(rows.map(row => row.keyId)).size !== rows.length) throw new Error('REVIEWER_KEYS_DUPLICATE')
  return new Map(rows.map(row => {
    const publicKey = createPublicKey(row.publicKeyPem)
    if (publicKey.asymmetricKeyType !== 'ed25519') throw new Error('REVIEWER_KEY_MODE_INVALID')
    return [row.keyId, { publicKey, allowedKinds: row.allowedKinds }] as const
  }))
}

function requireStudyAuthority(value: unknown, reviewers: ReturnType<typeof loadReviewers>) {
  const input = signedStudyInput.parse(value)
  const { reviewerKeyId, signature, study, studyApproval, fitDesign } = input
  const reviewer = reviewers.get(reviewerKeyId)
  const signed = Buffer.from(signature, 'base64url')
  if (!reviewer?.allowedKinds.includes('STUDY_INPUT') ||
    signed.toString('base64url') !== signature || signed.length !== 64 ||
    !verify(null, scientificReviewSigningBytes({ studyApproval, fitDesign }), reviewer.publicKey, signed)) {
    throw new Error('STUDY_APPROVAL_REQUIRED')
  }
  if (studyApproval.datasetHash !== canonicalHash(study)) throw new Error('STUDY_CONTENT_MISMATCH')
  if (study.attempts.reduce((count, attempt) => count + attempt.trials.length, 0) > 400000) {
    throw new Error('STUDY_TRIAL_BUDGET_EXCEEDED')
  }
  return input
}

export async function runCognitiveAbilityScience(args: readonly string[]): Promise<void> {
  if (args.length !== 4) throw new Error(usage)
  const operation = command.parse(args[0])
  const [inputPath, reviewerPath, outputPath] = args.slice(1).map(value => resolve(value))
  const [input, reviewerFile] = await Promise.all([
    readBoundedJson(inputPath, maxInputBytes), readBoundedJson(reviewerPath, 32 * 1024),
  ])
  const reviewers = loadReviewers(reviewerFile.value)
  let artifact: unknown
  let authorityHash: string
  if (operation === 'simulate-cat') {
    const request = catInput.parse(input.value)
    const releaseReviewers = new Map<string, TrustedScientificReviewer>(Array.from(reviewers, ([id, reviewer]) => [id, {
      publicKey: reviewer.publicKey,
      allowedKinds: reviewer.allowedKinds.filter(kind => kind !== 'STUDY_INPUT'),
    }]))
    const approved = verifyCalibrationRelease(request.calibration, releaseReviewers)
    if (!approved || approved.payload.model === 'GRM' || approved.payload.scope.productId !== 'ENMR' ||
      approved.payload.scope.ageBand !== request.policy.ageBand) throw new Error('APPROVED_ENMR_CALIBRATION_REQUIRED')
    authorityHash = approved.ref.sha256
    artifact = simulateShadowCat({
      bank: {
        bankVersion: approved.payload.bankVersion.version,
        calibrationVersion: approved.ref.version,
        mode: approved.payload.mode,
        items: approved.payload.items,
      },
      policy: request.policy, seed: request.seed, replicationsPerCell: request.replicationsPerCell,
    })
  } else {
    const authorized = requireStudyAuthority(input.value, reviewers)
    authorityHash = canonicalHash({ studyApproval: authorized.studyApproval, fitDesign: authorized.fitDesign })
    artifact = operation === 'ctt' ? describeCtt(authorized.study)
      : fitCalibrationCandidate({ study: authorized.study, ...authorized.fitDesign })
  }
  await writeNewOutput(outputPath, {
    schemaVersion: 1, operation, sourceFileSha256: input.sha256, reviewRegistrySha256: reviewerFile.sha256,
    authorityHash, artifactHash: canonicalHash(artifact), artifact,
  })
}

if (require.main === module) {
  runCognitiveAbilityScience(process.argv.slice(2)).catch(error => {
    const code = error instanceof z.ZodError ? 'INVALID_SCIENCE_INPUT_FORMAT' :
      typeof (error as NodeJS.ErrnoException).code === 'string' ? (error as NodeJS.ErrnoException).code :
        error instanceof Error && /^[A-Z0-9_]+$/.test(error.message) ? error.message : 'SCIENCE_COMMAND_FAILED'
    console.error(code)
    console.error(usage)
    process.exitCode = 1
  })
}
