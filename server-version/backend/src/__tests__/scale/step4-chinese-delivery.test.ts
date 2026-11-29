import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkDeclaredScaleImport } from '../../modules/scale/declarative/check'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { scoreScale } from '../../modules/scale/scale-scoring'
import { validateScaleInstrumentSource } from '../../modules/scale/onboarding/validate-instrument'

const root = resolve(__dirname, '../../modules/scale/instruments')
const illustrated = '1.0.0-research-illustrated'
const cost = '1.0.1-cost-illustrated'

// Task, tool, content version, report version and item count in the accepted import batches.
const deliveries = [
  ['3.20-R', 'cshq_ch_r30_2025_zh_cn_reconstruction', '1.0.0', illustrated, 30],
  ['4.04-alt', 'scc12_campbell_zh_cn_research', '1.0.0', illustrated, 12],
  ['4.17', 'caas24_master_zh_cn_research', '1.0.0', illustrated, 24],
  ['4.18-cn', 'work_values34_jin_li_zh_cn', '1.0.0', illustrated, 34],
  ['4.18-hs', 'yds_ftwv8_porfeli_zh_cn_research', '1.0.0', illustrated, 8],
  ['4.21-alt', 'ecipq22_zh_cn_research', '1.0.0', illustrated, 22],
  ['4.23', 'tam23_tencent_english_zh_cn_research', '1.0.0', illustrated, 23],
  ['4.19', 'ces11_career_exploration_zh_cn_research', '1.0.0', illustrated, 11],
  ['4.24', 'sus10_brooke_zh_cn_research', '1.0.0', illustrated, 10],
  ['4.02', 'hexaco100_self_zh_cn_research', '1.0.0', illustrated, 100],
  ['4.07-math', 'evc10_math_zh_cn_research', '1.0.0', illustrated, 10],
  ['4.09-math', 'evc10_math_zh_cn_research', '1.0.0', cost, 10],
  ['4.07-science', 'evc10_science_zh_cn_research', '1.0.0', illustrated, 10],
  ['4.09-science', 'evc10_science_zh_cn_research', '1.0.0', cost, 10],
  ['4.08', 'cost19_flake_zh_cn_research', '1.0.0', illustrated, 19],
  ['4.11-a', 'jrmai12_a_zh_cn_research', '1.0.0', illustrated, 12],
  ['4.11-b', 'jrmai18_b_zh_cn_research', '1.0.0', illustrated, 18],
  ['4.12', 'ars6_martin_marsh_zh_cn_research', '1.0.0', illustrated, 6],
  ['4.20', 'visa26_song_zh_cn_research', '1.0.0', illustrated, 26],
  ['4.25', 'ydsi25_short_zh_cn_research', '1.0.0', illustrated, 25],
  ['4.26-raw', 'nasa_tlx_raw6_zh_cn_research', '1.0.0', illustrated, 6],
  ['4.26-weighted', 'nasa_tlx_weighted_zh_cn_research', '1.0.0', illustrated, 21],
  ['4.16', 'cdse_sf25_zh_cn_research', '1.0.0', illustrated, 25],
  ['4.03', 'eatqr65_short_self_zh_cn_research', '1.0.0', illustrated, 65],
  ['4.05-biology', 'academic_self_concept_biology_zh_cn', '1.1.0', illustrated, 4],
  ['4.05-chemistry', 'academic_self_concept_chemistry_zh_cn', '1.1.0', illustrated, 4],
  ['4.05-chinese', 'academic_self_concept_chinese_zh_cn', '1.1.0', illustrated, 4],
  ['4.05-english', 'academic_self_concept_english_zh_cn', '1.1.0', illustrated, 4],
  ['4.05-mathematics', 'academic_self_concept_mathematics_zh_cn', '1.1.0', illustrated, 4],
  ['4.05-physics', 'academic_self_concept_physics_zh_cn', '1.1.0', illustrated, 4],
  ['4.06-biology', 'academic_self_efficacy_biology_zh_cn', '1.1.0', illustrated, 5],
  ['4.06-chemistry', 'academic_self_efficacy_chemistry_zh_cn', '1.1.0', illustrated, 5],
  ['4.06-chinese', 'academic_self_efficacy_chinese_zh_cn', '1.1.0', illustrated, 5],
  ['4.06-english', 'academic_self_efficacy_english_zh_cn', '1.1.0', illustrated, 5],
  ['4.06-mathematics', 'academic_self_efficacy_mathematics_zh_cn', '1.1.0', illustrated, 5],
  ['4.06-physics', 'academic_self_efficacy_physics_zh_cn', '1.1.0', illustrated, 5],
  ['4.13-biology', 'domain_fixed_mindset_biology_zh_cn', '1.1.0', illustrated, 3],
  ['4.13-chemistry', 'domain_fixed_mindset_chemistry_zh_cn', '1.1.0', illustrated, 3],
  ['4.13-chinese', 'domain_fixed_mindset_chinese_zh_cn', '1.1.0', illustrated, 3],
  ['4.13-english', 'domain_fixed_mindset_english_zh_cn', '1.1.0', illustrated, 3],
  ['4.13-mathematics', 'domain_fixed_mindset_mathematics_zh_cn', '1.1.0', illustrated, 3],
  ['4.13-physics', 'domain_fixed_mindset_physics_zh_cn', '1.1.0', illustrated, 3],
  ['4.13-general', 'general_fixed_mindset_zh_cn', '1.1.0', illustrated, 3],
  ['4.15', 'orvis92_zh_cn_research', '1.0.1', illustrated, 92],
  ['4.22', 'sas_sv10_zh_cn_context_pilot', '1.1.0', illustrated, 10],
  ['4.01', 'tipi_zh_cn', '1.1.0', illustrated, 10],
  ['4.14-biology', 'tutoring_necessity_biology_zh_cn', '1.1.0', illustrated, 3],
  ['4.14-chemistry', 'tutoring_necessity_chemistry_zh_cn', '1.1.0', illustrated, 3],
  ['4.14-chinese', 'tutoring_necessity_chinese_zh_cn', '1.1.0', illustrated, 3],
  ['4.14-english', 'tutoring_necessity_english_zh_cn', '1.1.0', illustrated, 3],
  ['4.14-mathematics', 'tutoring_necessity_mathematics_zh_cn', '1.1.0', illustrated, 3],
  ['4.14-physics', 'tutoring_necessity_physics_zh_cn', '1.1.0', illustrated, 3],
  ['4.10-biology', 'value_cost_biology_zh_cn', '1.1.0', illustrated, 7],
  ['4.10-chemistry', 'value_cost_chemistry_zh_cn', '1.1.0', illustrated, 7],
  ['4.10-chinese', 'value_cost_chinese_zh_cn', '1.1.0', illustrated, 7],
  ['4.10-english', 'value_cost_english_zh_cn', '1.1.0', illustrated, 7],
  ['4.10-mathematics', 'value_cost_mathematics_zh_cn', '1.1.0', illustrated, 7],
  ['4.10-physics', 'value_cost_physics_zh_cn', '1.1.0', illustrated, 7],
] as const

describe('Step 4 Chinese research forms and the Step 3 CSHQ supplement', () => {
  it.each(deliveries)('%s imports the exact illustrated form for %s', (_task, key, content, report, items) => {
    const checked = checkDeclaredScaleImport(root, key, content, 'none-v1', report, { chinese: true })
    expect(checked.itemCount).toBe(items)
    expect(checked.trials).toHaveLength(3)
    expect(checked.language).toMatchObject({ contentLocale: 'zh-CN', reportLocale: 'zh-CN' })
  })

  const forms = deliveries.filter(([, , , report]) => report === illustrated)
  it.each(forms)('%s reproduces the reference scores for %s', (_task, key, content) => {
    const source = getScaleInstrumentSource(key, content)
    if (!source) throw new Error(`Unregistered source: ${key}@${content}`)
    expect(validateScaleInstrumentSource(source)).toEqual({ valid: true, issues: [] })
  })
})

// Independently keyed examples from the published item tables.
describe('Step 4 substitute scoring', () => {
  function scores(key: string, responses: number[]) {
    const source = getScaleInstrumentSource(key, '1.0.0')!.executable!
    const answers = responses.map((responseValue, i) => ({ itemCode: 'q' + (i + 1), responseValue }))
    return Object.fromEntries(scoreScale(source.definition, answers).scores.map(score => [score.key, score.value]))
  }

  it('keeps only Campbell items 6 and 11 forward keyed', () => {
    const answers = Array.from({ length: 12 }, (_, i) => i === 5 || i === 10 ? 5 : 1)
    expect(scores('scc12_campbell_zh_cn_research', answers)).toEqual({ clarity: 60 })
    expect(scores('scc12_campbell_zh_cn_research', answers.slice(0, -1))).toEqual({ clarity: null })
  })

  it('keeps the ten Chinese work-value facets in the appendix order', () => {
    const answers = [
      1,1,1, 2,2,2,2,2, 3,3,3,3,3, 4,4,4,
      5,5,5, 1,1,1, 2,2,2, 3,3,3, 4,4,4, 1,3,5,
    ]
    expect(scores('work_values34_jin_li_zh_cn', answers)).toEqual({
      family:1, status:2, achievement:3, social:4, stability:5,
      fit:1, ethics:2, reward:3, development:4, benefits:3,
    })
  })

  it('uses the two-, two- and four-item raw sums from the YDS paper', () => {
    expect(scores('yds_ftwv8_porfeli_zh_cn_research', [1,2, 4,3, 4,2,1,3]))
      .toEqual({ security:3, interpersonal:7, mastery:10 })
  })

  it('scores the two ECIPQ roles separately and retains a complete domain when the other is missing', () => {
    const received = Array(11).fill(4)
    const sent = Array(11).fill(0)
    expect(scores('ecipq22_zh_cn_research', [...received, ...sent])).toEqual({ victimization:44, aggression:0 })
    expect(scores('ecipq22_zh_cn_research', [...received, ...sent.slice(0, -1)])).toEqual({ victimization:44, aggression:null })
  })
})
