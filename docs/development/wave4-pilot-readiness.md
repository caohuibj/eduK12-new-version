# 第四波试点准备

基线为 `0b4456e1d`。仓库登记了 25 个 ECAB、2 个 ENMR 和 12 个学生发展原生任务身份。本阶段校验私有材料与施测准入，完善学生发展演练链路，并逐份核对专业量表的题本和授权。

| 工作线 | 已有工程入口 | 首校或首个研究波次所需证据 |
| --- | --- | --- |
| C4 · ECAB / ENMR | 精确配置及 profile 授权，School / Teacher 分配签名，Survey 研究波次签名 | 签发机构、批准人、适用年段与设备，逐文件版权与摘要，匹配的签名材料、真实分配及同意 |
| C5 · 学生发展 | S7 管理员审核、隔离演练及报告披露检查 | 经批准的试点范围和学年支持策略，私有题库，现行关系与双同意，负责人和备援，学校实际演练结果 |
| 专业量表及权利核对 | 标准工具备案目录和精确 C/P/R | 确切题本及译本权利、专业角色与支持流程，研究同意、披露权限及来源证明 |

## 私有认知材料

- 材料由现有私有发布渠道交付。将已签发档案只读挂载到实际执行作用域，核对归档文件名、原始文件 SHA-256、题本、表单和计分版本。公钥和材料的部署路径通过环境配置绑定，签名密钥保存在签发方。
- 推理与矩阵归档分别使用 `COGNITIVE_ABILITY_PRIVATE_REASONING_DIR` 和 `COGNITIVE_ABILITY_PRIVATE_MATRIX_DIR`。记忆速度材料使用 `COGNITIVE_ABILITY_PRIVATE_MEMORY_DIR`，审阅者公钥登记使用 `COGNITIVE_ABILITY_MEMORY_REVIEWER_REGISTRY`。
- School、Teacher 和 Survey 的审阅信封使用 `COGNITIVE_ABILITY_PRIVATE_REVIEW_DIR` 与 `COGNITIVE_ABILITY_REVIEW_PUBLIC_KEY`。教育入口按 `<entry>-<assignmentId>.json` 查找。核对机构、接收者、被试、组合、分配和适用主试，核对有效期和逐槽位权利。Survey R01 按 `survey-<waveId>-<draftId>.json` 查找，审批须匹配研究波次、目录草稿和导出权限。Training 的 R01 演示使用独立归档与公钥。
- 首批只选择具备现行权利的一个确切配置和目标入口。在目标环境核对分配、同意、开始、恢复、终交、报告读取和撤回。按该入口验证另外一个学校或波次的凭证无法启动。涉及色觉条件的子项等实际入口能够绑定有效核验后再加入。现有试点报告使用描述性结果。R03 等外部来源及正式常模沿用既定审核安排。
- 发现拒读或绑定错误时，使用既有入口暂停流程停止新使用。保留已授权作答的冻结配置和历史归档，按实际权限核对历史回读。

[认知能力工程说明](cognitive-ability-engineering.md) · [四入口准入](cognitive-ability-baseline.md) · [教育信封](../../server-version/backend/src/modules/cognitive-ability/runtime/entry-admission-review.ts) · [Survey 信封](../../server-version/backend/src/modules/survey/cognitive-matrix-release.ts)

## 学生发展

- `STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH` 连接实际私有材料。现行演练入口要求测试进程、显式开关和独立本地 PostgreSQL。根据 S7 审核摘要按方案、年段、施测角色和材料版本复核。
- 在演练中确认支持负责人及备援、学年窗口、撤回后拒读、支持队列顺序、不可变 FINAL 及团体报告人数与差分保护。对候选学校人数单独验收队列访问和报告生成耗时。后续把受控试点限定在获批学校、方案和使用角色，按正式运营配置验证关闭及撤销。
- S7 的材料审核、项目及科研授权按实际记录收齐后进入灰度。H-B、H-D 沿用既有暂缓范围。正式试点须在独立变更中接入获批准入，提交证据后再启用。

[学生发展 S7](student-development-s7.md) · [现行演练门禁](../../server-version/backend/src/modules/student-development/rehearsal-scope.ts)

## 专业量表与版权核对

- 旧计划有 31 份专业储备。当前仓库没有该批次的完整签核清单。启动时先按专业施测角色、明确筛查用途及原计划点名的工具标记 13 个优先审阅键。逐份用正式备案记录匹配确切版本和实际入口。
- ASQ-5 保持现有专业人员流程。儿童筛查和心理支持工具须确认人员资格、适用人群、同意和支持路径，按实际授权限定它们的报告受众和使用场景。非商业用途与取得电子施测、译本和再分发权限分别核对。
- 对有可执行中文版本但仍待核权利的工具，优先从来源可定位、许可适用对象清晰的条目推进。英文工具先核对改译权。目录型工具取得合法题本后再进入内容导入。逐份记录二级分类、题本、确切来源、权限范围和证据状态。

[标准量表导入与优化](scale-content-workflow.md) · [部署操作手册](../release/operations.md)
