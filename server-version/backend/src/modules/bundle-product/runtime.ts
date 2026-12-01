import type { Prisma } from '@prisma/client'
import { compileBundleRuntimeFromFrozenRead } from '../assessment-bundle/compile'
import { readBundleDefinition } from './instance'
const compiledHashes = new WeakMap<ReturnType<typeof readBundleDefinition>, string>()
export function compiledHashFromInstance(row: { definitionEncrypted: string; definitionHash: string }) {
  const frozen = readBundleDefinition(row)
  const known = compiledHashes.get(frozen)
  if (known) return known
  const compiled = compileBundleRuntimeFromFrozenRead({ family: 'ASSESSMENT_BUNDLE', snapshotVersion: 3, snapshot: frozen.bundleSnapshot }).compiledRuntimeHash
  compiledHashes.set(frozen, compiled)
  return compiled
}
export async function compiledHashForInstance(db: Prisma.TransactionClient, compositeId: string) {
  const row = await db.bundleInstance.findUnique({ where: { compositeId } })
  if (!row) throw new Error('BUNDLE_INSTANCE_MISSING')
  return compiledHashFromInstance(row)
}

export function isNativeBundleComposite(value:{productKind:string;bundleInstance?:unknown}){
  return value.productKind==='ASSESSMENT_BUNDLE'||value.productKind==='ORGANIZATION_RESOURCE'&&value.bundleInstance!=null
}
