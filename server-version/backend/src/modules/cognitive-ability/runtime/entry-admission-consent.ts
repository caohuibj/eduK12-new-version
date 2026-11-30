import type { Prisma } from '@prisma/client'

/** Read only exact, published source identities from an already scoped owned
 * composition. Mixed compositions and ordinary cognitive profiles keep their
 * own consent policies. */
export async function readCognitiveAbilityTeacherSelfConsentVersions(tx: Prisma.TransactionClient, versionIds: readonly string[]) {
  const exact = [...new Set(versionIds)]
  if (!exact.length) return new Set<string>()
  type Block = { versionId: string; provider: string; profilePin: boolean; testType: string | null; engineVersion: string | null; scoringVersion: string | null }
  const blocks = await tx.$queryRaw<Block[]>`
    SELECT v.id AS "versionId", b#>>'{source,provider}' AS provider,
      (b#>>'{source,artifactHash}' IS NOT NULL AND b#>'{source,selectedBinding}' IS NOT NULL) AS "profilePin",
      c.test_type AS "testType", c.engine_version AS "engineVersion", c.scoring_version AS "scoringVersion"
    FROM education_private_tool_versions v
    CROSS JOIN LATERAL jsonb_array_elements(v.definition->'blocks') b
    LEFT JOIN cognitive_test_configs c ON c.id=b#>>'{source,versionId}' AND c.status='PUBLISHED'
    WHERE v.id=ANY(${exact}::text[]) AND v.kind='COMPOSITION' AND v.entry='TEACHER'
      AND v.definition#>>'{administration,population}'='TEACHER'
      AND v.definition#>>'{administration,responseMode}'='SELF'
      AND v.definition->>'groupReporting' IS NULL
  `
  const [{ resolveControlledMatrixTask }, { resolveControlledReasoningTask }, { resolveControlledMemorySpeedTask }] = await Promise.all([
    import('./matrix-material'), import('../reasoning/material'), import('../memory-speed/native-material'),
  ])
  const byVersion = new Map<string, Block[]>()
  for (const block of blocks) {
    const rows = byVersion.get(block.versionId) ?? []
    rows.push(block)
    byVersion.set(block.versionId, rows)
  }
  return new Set([...byVersion].filter(([, rows]) => rows.length <= 24 && rows.every(block => {
    const { provider, profilePin, testType, engineVersion, scoringVersion } = block
    if (provider !== 'COGNITIVE_CONFIG' || !profilePin || !testType || !engineVersion || !scoringVersion) return false
    return Boolean(resolveControlledMatrixTask(testType, engineVersion, scoringVersion)
      || resolveControlledReasoningTask(testType, engineVersion, scoringVersion)
      || resolveControlledMemorySpeedTask(testType, engineVersion, scoringVersion))
  })).map(([versionId]) => versionId))
}
