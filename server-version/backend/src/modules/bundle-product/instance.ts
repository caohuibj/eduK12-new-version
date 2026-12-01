import {canonicalHash, retainImmutableCanonicalValue} from '../assessment-runtime/canonical'
import {decryptCognitivePayload} from '../cognitive/cognitive.security'
import {readFrozenBundleProductionDefinition} from './definition-provider'
import {compositeConflict} from '../composite/composite.errors'
import type {EffectiveScaleDisclosureSnapshot} from '../scale/projection/types'
import { BoundedArtifactCache } from '../assessment-runtime/bounded-artifact-cache'

export type BundleBindings = {
  schemaVersion: 1
  slots: Array<{ slotKey: string; itemId: string; unitType: string; scaleDisclosure?: EffectiveScaleDisclosureSnapshot }>
  context: Array<{ contextKey: string; itemId: string; valueType: string }>
}
const definitions = new BoundedArtifactCache<{
  ciphertext: string; definition: ReturnType<typeof readFrozenBundleProductionDefinition>
}>(48, 8 * 1024 * 1024)
const verifiedBindings = new BoundedArtifactCache<{ ciphertext: string; bindings: BundleBindings }>(64, 4 * 1024 * 1024)

export function readBundleDefinition(row: { definitionEncrypted: string; definitionHash: string }) {
  const known = definitions.get(row.definitionHash)
  if (known?.ciphertext === row.definitionEncrypted) return known.definition
  const definition = readFrozenBundleProductionDefinition(decryptCognitivePayload(row.definitionEncrypted))
  if (definition.contentHash !== row.definitionHash) throw compositeConflict('Bundle 冻结定义校验失败')
  const frozen = retainImmutableCanonicalValue(definition)
  definitions.set(row.definitionHash, { ciphertext: row.definitionEncrypted, definition: frozen }, 4 * row.definitionEncrypted.length)
  return frozen
}

export function readInstance(row: { definitionEncrypted: string; definitionHash: string; bindingsEncrypted: string; bindingsHash: string }) {
  const frozen = readBundleDefinition(row)
  const known = verifiedBindings.get(row.bindingsHash)
  if (known?.ciphertext === row.bindingsEncrypted) return { frozen, bindings: known.bindings }
  const bindings = decryptCognitivePayload<BundleBindings>(row.bindingsEncrypted)
  if (canonicalHash(bindings) !== row.bindingsHash || bindings.schemaVersion !== 1) {
    throw compositeConflict('Bundle 冻结定义或绑定校验失败')
  }
  const immutable = retainImmutableCanonicalValue(bindings)
  verifiedBindings.set(row.bindingsHash, { ciphertext: row.bindingsEncrypted, bindings: immutable }, 4 * row.bindingsEncrypted.length)
  return { frozen, bindings: immutable }
}
