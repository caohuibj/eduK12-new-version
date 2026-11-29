# 认知目录的量表、组合包与治理来源核对

以 `9df24d2e9` 的源码为盘点基线。单项行为任务按任务包的版本映射维护，非原生目录另按 **来源、工具身份、版本** 绑定。本次对照了 365 个标准量表源码版本，以及组合包统一登记入口的 28 个版本（21 个目录清单版本、7 个早期代码定义，共 23 个组合包键）。其中 9 个标准量表版本、13 个组合包的 15 个版本可以用已有构念检索。授权页显示哪些条目，由各产品的实际准入来源决定。[非原生映射数据](../../server-version/backend/src/modules/cognitive/library/non-native-taxonomy.ts) · [标准量表源码目录](../../server-version/backend/src/modules/scale/instruments) · [组合包统一登记入口](../../server-version/backend/src/modules/bundle-product/code-catalog.ts)

## 单项及方法

| 工具与版本 | 检索路径与解释 |
| --- | --- |
| ADEXI 成人自评 2.0.0，TEXI 青少年自评、家长及教师观察各 1.0.0 | 按“执行控制 → 优势反应克制”导航，同时覆盖工作记忆。各自记录日常工作记忆及抑制困难；两个分量表分别计分。 |
| MWQ 1.0.1 | “注意 → 持续注意”。报告任务期间走神的自述频率。 |
| MPMI-s 1.0.0 | “学习与长时记忆 → 前瞻记忆”，兼顾元记忆。三个自评分量表分别衡量日常记事、内部及外部提醒策略。 |
| MAIA-2 1.0.1 | “感觉与知觉 → 触觉与身体知觉”。觉察、倾听身体等自评提供检索依据；解释结果时区分自述感受与客观知觉精度。 |
| MSLQ 课程批判性思考策略 1.0.1，SRL-O 在线学习自我调节 1.0.0 | “元认知与自我调节 → 策略选择与学习调节”。两者报告课程中的策略使用，SRL-O 同时包含独立的动机和情绪分量表。 |

**语言信息修正。** TEXI 家长和教师版的历史键以 `_zh_cn` 结尾，1.0.0 的本地化及人群说明明确受测者阅读英文。两项检索资料写为“英文家长观察／英文教师观察”，保留原身份、题目、译审和计分。TEXI 与 ADEXI 的“工作记忆”同时覆盖保持、日常计划等内容，选取一个具体分量表构念作为目录主路径只服务检索。[家长版来源](../../server-version/backend/src/modules/scale/instruments/texi_parent_zh_cn/1.0.0/instrument.ts) · [教师版来源](../../server-version/backend/src/modules/scale/instruments/texi_teacher_zh_cn/1.0.0/instrument.ts)

**独立材料与组合来源。** `chexi_zh_hans@1.0.0` 提供用私有官方材料建立量表的工厂，源码未登记可安装的标准量表。已知观察组合包按各自固定版本分类。平台后续提供可核对的独立来源后，再把该来源绑定到对应的量表目录。[CHEXI 材料约定](../../server-version/backend/src/modules/scale/packages/chexi-zh-hans-v1.ts)

## 组合包逐项归属

| 组合包身份 | 版本 | 对应范围 |
| --- | --- | --- |
| `cognitive_response_inhibition_v1` | 1.0.0 | 执行控制：Go/No-Go 的克制、SST 的停止。 |
| `child_cognitive_tasks_zh_cn` | 0.1.0 | 执行控制：Go/No-Go 的克制、Flanker 的干扰控制。 |
| `child_chexi_parent_zh_cn_v1`、`child_chexi_teacher_zh_cn_v1` | 各 0.1.0 | 家庭或课堂的儿童日常工作记忆、计划及抑制观察。 |
| `texi_parent_observer_zh_cn_v1`、`texi_teacher_observer_zh_cn_v1` | 各 1.0.0 | 英文青少年日常工作记忆与抑制观察，分别保留家长和教师来源。 |
| `child_cognitive_control_parent_zh_cn`、`child_cognitive_control_teacher_zh_cn`、`child_cognitive_control_parent_teacher_zh_cn` | 各 0.1.0 | 儿童动作克制、干扰控制及 CHEXI 观察，按实际报告者分别登记。 |
| `working_memory_everyday_adult_zh_cn` | 0.1.0 | 空间保持、序列重排和成人日常工作记忆自评。 |
| `integrated_gonogo_adexi_adult_zh_cn_v1` | 1.0.0；1.1.0 | 两版均含动作克制和日常执行自评。1.1.0 才有 CPT 持续注意指标；检索时按精确版本区分。 |
| `cognitive_self_regulation_adolescent_en_v1` | 1.0.0 | CPT 的持续注意、Go/No-Go 的反应克制、Flanker 的干扰控制，以及 TEXI 的日常体验。 |
| `online_learning_regulation_procrastination_zh_cn` | 0.1.0；0.2.0 | 课程中使用学习策略的自述。额外的 IPS 分量表单独描述拖延。 |

上述组合包科学用途是针对特定功能的描述、日常观察或跨方法解释。可按其实际覆盖域检索，结果标明是整套。一般智力、多域神经心理成套、综合筛查及多域发展评估四种用途保留在字典中；本次核对未找到明确以这四种目的设计的登记包。一个工具同时含 CPT 与行为自评，本身不足以支持神经心理成套或诊断性筛查标签。[成人 1.0.0 定义](../../server-version/backend/src/modules/assessment-bundle/bundles/integrated-gonogo-adexi-adult-zh-cn-v1.ts) · [成人 1.1.0 科学用途](../../server-version/backend/src/modules/assessment-bundle/packages/integrated_gonogo_adexi_adult_zh_cn_v1/1.1.0/scientific.json)

## 仍按原目录管理的来源

- 数学学习动机、学科自我效能、阅读或教学信念、职业兴趣、教育环境及教学习惯量表，反映信念、评价或环境。检索“数学能力”“阅读理解”应优先指向对应操作或测量。
- CCFQ 与 CFS-R 的压力应对灵活性、CFQ-7 的认知融合、正念与一般情绪调节、SRQ 的总体行为调节等，按各自心理或行为工具身份管理。题文提及“注意”“认知”不足以给它分配一个窄能力构念。认知焦虑、认知压力等症状分值也按原有情绪或职业量表解释。
- 其余 13 个组合包版本涉及睡眠、兴趣、情绪信念、数学动机、亲职负担、工作环境、幸福感、SDQ 或示例情境判断。例如数学学习动机包内是自我效能、价值与成本的问卷，按数学运算能力检索时应予排除。
- Survey/Training 审批资料、机构表单、公共量表库及其他数据库来源须有可核对的固定版本和来源才可复用分类。自定义工具使用了相同的名称、简称或商业键时，原有授权检索仍可用；分类只附到已验证来源及版本。同一原生工具被课堂或研究模板复用时，按原生身份统计。

核对测试从实际组合包提供器枚举声明为认知类的版本，验证覆盖清单；同时把每项映射的指标与原版量表报告键或该版组合包的取值清单一一核对。新增码表、工作台或评分器时可重复运行该目标测试。[非原生目录对应测试](../../server-version/backend/src/__tests__/cognitive/non-native-taxonomy.test.ts)
