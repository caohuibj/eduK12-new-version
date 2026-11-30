import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { schoolPeriodFieldsSchema, schoolRetentionPolicySchema } from './contracts'
import { MathSupportPlanError } from './compile'

export const periodRequest = z.object({ periodId: z.string().guid(), retentionPolicyId: z.string().guid() }).strict()
export const periodConfiguration = schoolPeriodFieldsSchema.omit({ id: true, schoolId: true })
export const retentionConfiguration = schoolRetentionPolicySchema.omit({ id: true, schoolId: true, active: true })

type SchoolSettingsDb = Pick<Prisma.TransactionClient, 'mathSupportPeriod' | 'mathSupportRetentionPolicy'>

export function projectSchoolPeriod(row: { schoolId: string; id: string; label: string; startsOn: Date; endsOn: Date }) {
  return { ...row, startsOn: row.startsOn.toISOString().slice(0, 10), endsOn: row.endsOn.toISOString().slice(0, 10) }
}

/** Both configuration and lookup use a compound school key, including where the IDs are otherwise identical. */
export async function resolveMathSupportSchoolSettings(
  db: SchoolSettingsDb, schoolId: string, ids: z.infer<typeof periodRequest>,
) {
  const [period, retentionPolicy] = await Promise.all([
    db.mathSupportPeriod.findUnique({ where: { schoolId_id: { schoolId, id: ids.periodId } } }),
    db.mathSupportRetentionPolicy.findUnique({ where: { schoolId_id: { schoolId, id: ids.retentionPolicyId } } }),
  ])
  if (!period || !retentionPolicy?.active) throw new MathSupportPlanError('SCHOOL_CONFIGURATION_MISMATCH')
  return { period: projectSchoolPeriod(period), retentionPolicy }
}
