# 学生发展三场景 S0

规格包为 `eduk12_student_assessment_devkit_v1.0.0.zip`，工作基线为
`a92010b44b8b86dd48647371715435d6d4eaca2d`。开始 S0 前检出同一 commit，
与规格基线无差异。完整 ZIP 的 22 个清单文件通过 SHA-256，运行 `validate_kit.py`
和 `reference_scoring.py` 后再核对清单，两轮文件指纹相同。包内验证覆盖 12 项任务
的 4,014 条材料、12 份问卷的 192 道题、6 个表单、25 个方案和 23 个合成计分金标。
源包由 [Google Drive 规格目录](https://drive.google.com/drive/folders/1hInzIUbYf2JLmatugRXVK19t4r4NTk-4) 提供。

## 方案与入口

系统管理员在「报告与内容审核」打开「学生发展三场景」，可按年段、学科和施测角色预览
同一精确版本的环节和限制。预览只读，要求现有系统管理员权限，响应不进入缓存。
H-B 与 H-D 保留原始 HOLD 原因。其余方案为 DRAFT / PILOT。

`server-version/backend/src/modules/student-development/protocols.json` 与原文件字节一致。
S0 冻结合成方案时复用 `buildCompositePublicationPlan`，绑定版次、适用范围、来源摘要、
报告身份、角色环节及现有组合的 `slotSetHash`、`publicationHash`。后续适配器从各自
获准的精确来源取得定义。依赖缺失和版本不一致分别阻止编译出可用草稿。选择和冻结在
配置阶段执行。S0 的预览仅返回声明摘要，现有 START / checkpoint / FINAL 路径保持
原调用关系。

## 规格与仓库的接缝

| 规格点 | 基线契约及技术映射 | 影响与后续阶段 |
| --- | --- | --- |
| 多施测角色 | 现有组合的作答身份是单一 respondent。计划按角色切片，保留全局环节编号及顺序，并使用既有组合编译器。 | G05/G07 主试与学生情境环节独立分配。家长与教师观察沿用关系分配，分角色定义在 S1 / S4 接入。 |
| 精确 C/P/R 与表单版本 | 现有组合携带可执行定义哈希，细化的发布轴从现行各类发布权限取得。S0 额外冻结精确来源和报告绑定，不生成题本或审核。 | S1–S5 各自登记实际内容版本，S6 接入三场景报告和披露。HOLD 沿用规格。 |
| 普遍性健康评估年度去重 | 组合 START 并无跨分配年度唯一约束。S0 在既有组织命令回执内按学校、学生及校方学年原子占用，重复只允许同一 episode。查验使用现有 School 活动和关系。 | S5 在已有 START 事务中调用年度约束；校历和支持负责人取自获批学校项目。H-A/H-B 共用年度边界，合成隔离测试覆盖冲突。 |
| 监护人与学生双同意 | 既有 consent 记录按答题身份保存。方案使用两份独立许可，核对有效监护关系、撤回状态、受众文本哈希、学校及 episode，保留现有同意记录契约。 | S0 验证隔离合成许可。各后续入口接入真实文本版本、保留期与退出动作，均受专业或校方审批。 |
| 心理数据读权 | 基线已有 School 专业成员及撤权检查。S0 再要求同学校名册、负责个案和 MFA 证据才能进入敏感读取服务。 | S5/S6 负责个案读取与披露接入；S0 管理员预览只有方案元数据。 |
| G-A 时间 | 规格的三个核心环节单项上限各 12 分钟，方案同时要求分段不超过 30 分钟。保留全部单项上限及原分段规则。 | S3 冻结分次编排和每个环节的时钟预算。 |

## 复验与归属

| 需求 | 实现和夹具 | 验收方式 |
| --- | --- | --- |
| 包完整、年段／学科／角色、HOLD 与冻结 | `student-development/plans.ts`、`compile.ts` 和 `plans.test.ts` | 验证原始 SHA、角色隔离、独立计数、禁止用途、确切版本、哈希和既有作答模板投影。 |
| 双同意、年度去重、敏感读取 | `student-development/admission.ts` 和 `admission.postgres.integration.test.ts` | 隔离 PostgreSQL 迁移后使用合成账号验证双同意、过期关系、跨校拒绝、并发、年度边界、MFA 与专业撤权。 |
| 管理员目录 | `student-development/admin.routes.ts`、`StudentDevelopmentPlans.tsx` 和 `e2e/student-development-s0-browser.ts` | Chromium 联通实际前端面板、HTTP 路由和管理员守卫。合成身份仅限测试入口。 |
| 既有基础能力 | `composite-publication-plan.test.ts`、`whole-v2.routes.test.ts`、`education-whole-consent.test.ts` | 回归组合编译、启动路由及同意契约。 |
| 正式门禁 | S0 PR 对应的 GitHub Actions | 核对实际运行提交、Job 和最终状态。 |

S1 为 12 份原创量表与 6 个表单，S2 为 M01–04，S3 为 G01–03，S4 为 G04–07，
S5 为健康支持，S6 为报告与导出，S7 为科学及授权门禁。S7 未获批事项依规格继续 HOLD。
