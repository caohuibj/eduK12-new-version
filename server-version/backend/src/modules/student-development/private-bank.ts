import { createHash } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'

export const PRIVATE_STUDENT_BANK_SHA256 = 'c490479448c685baef4ab055f8ac0e30891ab1d3c25bf6e4fb6791ce26ce8889'
const bankLimitBytes = 5 * 1024 * 1024

export class StudentDevelopmentProtocolError extends Error {
  constructor(public readonly code: 'MATERIAL_UNAVAILABLE' | 'REFERENCE_MISMATCH' | 'PROTOCOL_DEVIATION' | 'RESTART_REQUIRED') {
    super(code)
  }
}

/** The archive stays on the private backend and is parsed only after verifying the complete frozen file. */
export function readFrozenStudentBank(path: string, expectedSha256 = PRIVATE_STUDENT_BANK_SHA256): unknown {
  let bytes: Buffer
  let descriptor: number | undefined
  try {
    descriptor = openSync(path, 'r')
    const stats = fstatSync(descriptor)
    if (!stats.isFile() || stats.size < 1 || stats.size > bankLimitBytes) throw new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE')
    bytes = Buffer.allocUnsafe(stats.size)
    let offset = 0
    while (offset < bytes.length) {
      const read = readSync(descriptor, bytes, offset, bytes.length - offset, offset)
      if (read === 0) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
      offset += read
    }
    if (readSync(descriptor, Buffer.alloc(1), 0, 1, bytes.length)) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  } catch (cause) {
    if (cause instanceof StudentDevelopmentProtocolError) throw cause
    throw new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE')
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
  }
  if (createHash('sha256').update(bytes).digest('hex') !== expectedSha256)
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  return JSON.parse(bytes.toString('utf8'))
}
