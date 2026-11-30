# 学生发展测评 S2 学习实验

S2 基于 S1 合并提交 `461e3ec03669de60958780f3eb54c27023f30130`。四项学习实验均登记为 `DRAFT / PILOT`，年段、A/B 卷、引擎、计分和报告版本精确绑定。本阶段没有生产发布、真实学生分配或研究招募。

## M04 前测反馈例外

2026-11-30 批准的范围写入 [版本化决定](../../server-version/backend/src/modules/student-development/learning/m04-feedback.v1.json)。决定绑定 `00_README.md`、`01_platform_contract.md`、`09_task_protocols.md` 的原版摘要，M04 配置与冻结题序同时绑定例外摘要。

- 每轮 12 道前测题全部锁定后，两种条件进入相同的按题反馈界面。跳过的题位也记录为已结束，评分仍保留缺失。
- 正确选项只在学生查看当前轮的单一项目时返回，同时显示其前测选择。列表只显示代码和答题状态。按题查看为自愿，同样可见的反馈机会适用于自选和指定条件。
- 开始重学原子关闭反馈。此后服务端拒绝再查看，界面移除已打开的反馈。前测逐题、后测逐题、其他轮次、重复修改已锁定前测以及过期刷新均由测试覆盖。
- 正式前后测的分母、指定组冻结选题和 24 秒重学保持规格定义。报告说明前测反馈也可能帮助记忆，两轮增益描述本次表现。反馈文字不进入交卷原始记录或报告指标。

## 平台接入

- 既有 `effortdiscount`、`delayedjudgment`、`selectiverestudy` 的历史流程为本地生成刺激，分别使用 09 允许的独立身份 `stu_challenge_choice`、`stu_learning_judgment`、`stu_study_allocation`。M02 使用 `stu_motive_reengage`。每个身份使用现有 Cognitive 任务包、标准/研究 Profile、冻结报告和精确配置注册。阅读报告支持学生版和专业版，均绑定 R 3.0.0。管理员可检查各年段的 A/B 草稿绑定。
- 私有后端输入 `STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH` 按规格 SHA-256 绑定。公共仓库保存代码和合成金标，私有题库由隔离环境提供。
- School 任务沿用组合鉴权和同意复查。在既有组合检查点内保存任务阶段与有效作答，单元完成后沿用单调锁和整卷 FINAL。普通客户端草稿不能覆盖服务端槽位，普通交卷不能注入这些槽位的记录。组合启动不生成认知子会话，已有表单和其他工具继续沿用原流程。
- M03 在练习回顾中请学生辨认 0% 与 100% 的含义，校验规格要求的概率理解。该确认只用于通过练习。

## 规格到验收

| 规格 | 验证位置 | 核对内容 |
| --- | --- | --- |
| 冻结题库、分龄分卷和阶段投影 | `learning-scoring.test.ts` | 缺失或篡改文件拒绝，三年段 A/B 卷核对冻结材料及计分；各阶段只返回允许字段。 |
| E08–E09 M01 校准和奖励条件 | `learning-scoring.test.ts` | 全对无校准对比，三奖励档各四轮且左右各半，6/12 选高，选择和执行分开，练习最多重做一次。 |
| E10 M02 真实错误与选择 | `learning-scoring.test.ts` | 无错误机会留空，超时无错误反馈，真实错误之后开放选择，提示条件正确，金标再投入 3/4。 |
| E11 M03 判断和识别 | `learning-scoring.test.ts` | 先判断后识别，4 秒学习及 10 秒休息，学习中断保留识别率及空配对指标，核对 Brier、偏差和 AUC。 |
| E12 M04 分组计分与反馈边界 | `restudy-steps.test.ts` 和 `learning-scoring.test.ts` | 独立冻结 X/Y 与条件次序，原金标增益 30、20、差 10 个百分点。覆盖有错、无薄弱机会、12 题锁定、按题查看、跨轮拒绝和窗口关闭。 |
| E19–E20 组合持久化与交卷 | `learning-checkpoint.postgres.integration.test.ts` 和 `learning-whole.postgres.integration.test.ts` | 并发开始、刷新锁定、跨身份请求、客户端槽位篡改、过期查看与真实 PostgreSQL 单行 FINAL 回读。HTTP 测试注入合成身份，使用既有 School 组合事务及实际的合成执行和分配行。 |
| Cognitive 任务包与报告 | `cognitive:onboarding-check` | 四种精确身份的依赖、试测声明、无数据回执、计分报告、分类和可用性；有值计分由私有原件和金标独立验证。 |
| 作答界面 | `LearningExperimentTask.test.tsx` 和 Chromium | 键盘选择和确认，前测列表及单题揭示，自选顺序、指定条件、开始重学清除反馈与计时，桌面和窄屏。 |

正式 CI 使用合成题目。隔离验收使用开发包私有原件和真实 PostgreSQL，保留题库摘要和计分证据。定向检查及现有组合回归共 39 项通过，纯合成材料也单独通过相同的 M04 数据库交卷链路。FINAL 的不可变约束在测试中保持生效，合成记录随隔离数据库处置。
