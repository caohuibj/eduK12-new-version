import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import { randomFor, calibrationFacts, renderFacts, enumerationConfig, enumerationPlan, enumerationConfigEqual, type EnumerationConfig, type EnumerationPlan, type EnumerationStimulusRecipe, type EnumerationDisplayFacts } from './protocol'
export interface EnumerationCalibration extends EnumerationDisplayFacts {
  id: string
  source: 'self_reported_ruler_and_distance'
}
export type EnumerationRecipe = EnumerationStimulusRecipe
interface EnumerationContextBase {
  contextId: string
  attemptId: string
  randomSeed: string
  language: 'zh' | 'en'
  calibration: EnumerationCalibration | null
  recipe: EnumerationRecipe | null
}
export type EnumerationContext = EnumerationContextBase & { config: EnumerationConfig }
export function enumerationContextPlan(c: EnumerationContext, index: number, phase: 'test' | 'practice' = 'test') {
  return enumerationPlan(c.config, c.randomSeed, index, phase)
}
const boundedId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 256
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
export function validateEnumerationContext(c: EnumerationContext): void {
  if (!boundedId(c.contextId) || !boundedId(c.attemptId)
    || !['zh', 'en'].includes(c.language)) throw Error('Invalid internal enumeration context')
  const expected = enumerationConfig(c.config.profile)
  if (!enumerationConfigEqual(c.config, expected)) throw Error('Unsupported enumeration config tuple')
  enumerationContextPlan(c, 0)
  if (c.recipe !== null && !enumerationConfigEqual(c.recipe, c.config.stimulusRecipe)) throw Error('Native enumeration requires its frozen recipe and self-reported calibration')
  if (c.calibration) {
    const a = c.calibration
    if (!boundedId(a.id) || a.source !== 'self_reported_ruler_and_distance'
      || ![a.referenceMm, a.referenceCssPx, a.viewingDistanceMm, a.viewportWidthCssPx,
        a.viewportHeightCssPx, a.devicePixelRatio, a.visualViewportScale].every(positive))
      throw Error('Invalid explicit calibration')
  }
}
export interface EnumerationViewport { width: number; height: number; dpr: number; scale: number }
export function readEnumerationViewport(): EnumerationViewport {
  return { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio,
    scale: window.visualViewport?.scale ?? 1 }
}
export function enumerationGeometry(calibration: EnumerationCalibration, recipe: EnumerationRecipe) {
  const cssPerMm = calibration.referenceCssPx / calibration.referenceMm
  const span = (degrees: number) => 2 * calibration.viewingDistanceMm * Math.tan(degrees * Math.PI / 360) * cssPerMm
  return { fieldCssPx: span(recipe.fieldDiameterDeg), dotCssPx: span(recipe.dotDiameterDeg) }
}
export function enumerationStartBlock(context: EnumerationContext, viewport: EnumerationViewport, availableWidth: number, availableHeight: number): string | null {
  try { validateEnumerationContext(context) } catch { return 'invalid_context' }
  if (!context.calibration) return 'missing_calibration'
  if (!context.recipe) return 'missing_recipe'
  const a = context.calibration
  if (viewport.width !== a.viewportWidthCssPx || viewport.height !== a.viewportHeightCssPx
    || viewport.dpr !== a.devicePixelRatio || viewport.scale !== a.visualViewportScale) return 'display_changed'
  const { fieldCssPx, dotCssPx } = enumerationGeometry(a, context.recipe)
  if (fieldCssPx * viewport.dpr < context.recipe.mask.columns || dotCssPx * viewport.dpr < 1) return 'field_too_small'
  if (Math.ceil(fieldCssPx * viewport.dpr) > 4096) return 'canvas_budget_exceeded'
  if (![fieldCssPx, dotCssPx, availableWidth, availableHeight].every(positive)
    || fieldCssPx + 2 > availableWidth || fieldCssPx + 2 > availableHeight) return 'field_does_not_fit'
  return null
}
export interface EnumerationStimulus {
  algorithm: 'enumeration-circular-rejection-binary-grid-v1'
  seed: string
  dots: Array<{ x: number; y: number }>
  /** Normalized against field diameter; physical interpretation still requires valid host calibration. */
  dotDiameter: number
}
export function enumerationStimulus(context: EnumerationContext, plan: EnumerationPlan, exposureId: string): EnumerationStimulus {
  validateEnumerationContext(context)
  if (!context.recipe || !context.calibration || !boundedId(exposureId)) throw Error('Missing explicit stimulus inputs')
  const recipe = context.recipe, geometry = enumerationGeometry(context.calibration, recipe)
  const dotDiameter = geometry.dotCssPx / geometry.fieldCssPx
  if (!positive(dotDiameter) || dotDiameter >= 1) throw Error('Invalid dot geometry')
  const seed = JSON.stringify([context.randomSeed, recipe.id, plan.phase, plan.trialIndex, exposureId])
  const random = randomFor(seed + ':dots'), dots: EnumerationStimulus['dots'] = []
  for (let i = 0; i < plan.targetValue; i++) {
    let point: { x: number; y: number } | null = null
    for (let attempt = 0; attempt < 10000; attempt++) {
      const radius = Math.sqrt(random()) * (0.5 - dotDiameter / 2), theta = random() * 2 * Math.PI
      const p = { x: 0.5 + Math.cos(theta) * radius, y: 0.5 + Math.sin(theta) * radius }
      if (dots.every(other => Math.hypot(p.x - other.x, p.y - other.y) >= dotDiameter)) { point = p; break }
    }
    if (!point) throw Error('Candidate dot layout could not be generated')
    dots.push(point)
  }
  return { algorithm: 'enumeration-circular-rejection-binary-grid-v1', seed, dots, dotDiameter }
}

export const enumerationDigest = (value: unknown) => bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(value))))
export interface EnumerationArtifact {
  artifactHash: string
  context: EnumerationContext
  maskBits: number[]
}
/** Store once per context; each trial references artifactHash rather than copying the fixed mask. */
export function enumerationArtifact(context: EnumerationContext): EnumerationArtifact {
  validateEnumerationContext(context)
  if (!context.recipe || !context.calibration) throw Error('Missing explicit artifact inputs')
  let state: number = context.recipe.mask.seed
  const maskBits = Array.from({ length: 2304 }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state >>> 31
  })
  const calibrationRef = enumerationDigest(calibrationFacts(context.calibration))
  if (calibrationRef !== context.calibration.id) throw Error('Calibration reference mismatch')
  return { context, maskBits, artifactHash: enumerationDigest(renderFacts(context.config, context.randomSeed, calibrationRef)) }
}
