import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'semanticfluency',
  taxonomy: {
    label: "类别语义流畅性",
    primary: "09.04",
    secondary: ["06.03"],
    aliases: ["类别流畅性", "语义流畅性", "动物命名", "Semantic Fluency"],
    rationale: "限时输入指定类别的词，用词库内有效不重复产词数及侵入率描述提取流畅性。",
    metrics: ["uniqueValidPerTrial", "intrusionRate"],
    reviewedVersions: {
      "1.0.1/1.0.0": null,
      "1.1.0/1.1.0": { metrics: ["matched", "pending", "validRounds"],
        rationale: "限时独立产词。冻结词库未收录的有效输入单列待核，允许主试核定类别归属。" },
    },
  },
  educationalPurpose: '限时列举同一类别的词语（如动物），看你能想起多少。',
  plainAbilityHint: '从长期记忆中按类别提取词语',
  interactionFamily: 'typed_recall',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes: '类别语义流畅性范式（category fluency；动物/水果；冻结词库校验，与 wordlist 的归一化口径一致）；主要构念为语义提取速度与组织策略；旧版联合阅读词库产词量与侵入率。新版分别展示词库确认、待复核及轮内重复，主试另行核定类别。被试人群变体（儿童/青少年/成人）通过独立 configVersion 承载类别、时长与轮次差异，不得改动词库、scoringVersion 阈值或 presentationVersion 文案。',
  knownLimitations: [
    '旧版把未匹配词计作侵入；1.1.0 单列待复核词。',
    '打字速度与输入法影响产出量。',
  ],
  sourceNotes: ['类别流畅性范式（ category fluency，Novick 2003 综述；Lumosity Word Bubbles 同族训练形式）；词库为内部原创。'],
  rightsProvenance: 'internal-generated',
}
