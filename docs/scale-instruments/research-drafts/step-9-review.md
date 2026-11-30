# 第9步心理量表导入复核

本批包括原排期4项，以及全量复核时补齐的3项。所有图文报告均在隔离环境由管理员使用合成作答生成。逐项验证普通角色无法获得这些专业储备工具的个体结果。

共 7 项计划任务、11 套题本与报告组合。隔离后台完成 2 批 Excel 导入、回读及重放；逐项核对 47 组计分样例、11 份手机题本和 22 次桌面及手机报告。

| 任务 | 主分类 | 简体题本 | C / P / R | 题数 |
|---|---|---|---|---:|
| 2.06-core | 心理健康 / 情绪与行为困难 | [长处与困难问卷（SDQ，11–17岁简体自评核心25题）](../../../server-version/backend/src/modules/scale/instruments/sdq_s11_17_core25_zh_cn_research) | 1.0.0 / 1.0.0-source-research / 1.0.0-research-illustrated | 25 |
| 3.07-middle | 课堂与学校环境 / 校园安全与欺凌 | [欧洲校园欺凌干预项目问卷（EBIPQ，初中14题）](../../../server-version/backend/src/modules/scale/instruments/ebipq14_middle_zh_cn_research) | 1.0.0 / none-v1 / 1.0.0-research-illustrated | 14 |
| 3.07-primary | 课堂与学校环境 / 校园安全与欺凌 | [欧洲校园欺凌干预项目问卷（EBIPQ，小学三至六年级14题）](../../../server-version/backend/src/modules/scale/instruments/ebipq14_primary_zh_cn_research) | 1.0.0 / none-v1 / 1.0.0-research-illustrated | 14 |
| 3.15-teacher | 社会关系与群体心理 / 社交技能与合作 | [幼儿社会能力与行为评定简表（SCBE-30，学前教师评定）](../../../server-version/backend/src/modules/scale/instruments/scbe30_preschool_teacher_zh_cn_research) | 1.0.0 / none-v1 / 1.0.0-research-illustrated | 30 |
| 9.01-hk | 家庭与养育 / 养育压力与倦怠 | [养育压力量表（PSS，香港中文17题简体适配）](../../../server-version/backend/src/modules/scale/instruments/parental_stress17_hk_zh_cn_research) | 1.0.0 / none-v1 / 1.0.0-research-illustrated | 17 |
| 9.01-original | 家庭与养育 / 养育压力与倦怠 | [养育压力量表（PSS，原版18题简体译稿）](../../../server-version/backend/src/modules/scale/instruments/parental_stress18_original_zh_cn_research) | 1.0.0 / none-v1 / 1.0.0-research-illustrated | 18 |
| 9.02 | 课堂与学校环境 / 校园安全与欺凌 | [特拉华学校氛围问卷学生版（2019版学校安全感，3题）](../../../server-version/backend/src/modules/scale/instruments/dscs2019_safety3_student_zh_cn_research) | 1.0.0 / none-v1 / 1.0.0-research-illustrated | 3 |
| 9.03-adult | 自我、动机与价值观 / 个人价值观与意义 | [生命意义问卷（MLQ，成人研究版10题）](../../../server-version/backend/src/modules/scale/instruments/mlq10_adult_zh_cn_research) | 1.0.0 / none-v1 / 1.0.0-research-illustrated | 10 |
| 9.03-grade10 | 自我、动机与价值观 / 个人价值观与意义 | [生命意义问卷（MLQ，高一研究版10题）](../../../server-version/backend/src/modules/scale/instruments/mlq10_grade10_zh_cn_research) | 1.0.0 / none-v1 / 1.0.0-research-illustrated | 10 |
| 9.04-parent | 发展与适应功能 / 神经发育特征 | [孤独症谱系筛查问卷（ASSQ，学龄家长评定27题）](../../../server-version/backend/src/modules/scale/instruments/assq27_parent_zh_cn_research) | 1.0.0 / 1.0.0-source-research / 1.0.0-research-illustrated | 27 |
| 9.04-teacher | 发展与适应功能 / 神经发育特征 | [孤独症谱系筛查问卷（ASSQ，学龄教师评定27题）](../../../server-version/backend/src/modules/scale/instruments/assq27_teacher_zh_cn_research) | 1.0.0 / 1.0.0-source-research / 1.0.0-research-illustrated | 27 |

## 选型复核与覆盖范围

- 2.06　补齐11–17岁本人简体核心25项的电子研究草稿。按官方纸本和逐项语言复核稿整理；任一维度至少3项才折算取整，四个困难维度合成总分。保留原有繁体和纸本转录版本。 对应文献在OpenAlex的被引次数为18186（2026-11-29快照），支持研究选型，不作为本地信效度证据。
- 3.07　暂未核齐张文新等中文Olweus小学38题、初中56题原附件。保留其匿名群体登记。增列可核对全部14项的EBIPQ，分别按小学三至六年级与初中登记；过去两个月的受侵扰及实施侵扰分别计分。 对应文献在OpenAlex的被引次数为490（2026-11-29快照），支持研究选型，不作为本地信效度证据。
- 3.15　原SSIS-RS学前教师版继续提供已评分录入。新增 SCBE-30 学前教师逐题简体版，公开双语附录有全部30题，香港教师研究提供同版计分方式。社会能力、愤怒与攻击、焦虑与退缩各10题。 对应文献在OpenAlex的被引次数为642（2026-11-29快照），支持研究选型，不作为本地信效度证据。
- 9.01　PAR说明与台湾第四版简式登记均可核对，未找到可一同确认完整题文、原版计分细则及地区常模的公开材料。改用Berry–Jones养育压力量表，原版18题、5点计分；另以香港中文研究附录收录17题、6点计分。两版总分和时间窗分别登记，不能换算为PSI-4-SF。 对应文献在OpenAlex的被引次数为1977（2026-11-29快照），支持研究选型，不作为本地信效度证据。
- 9.02　按2019学生版原卷第4、13、19题建立完整学校安全感分量表。2021技术手册给出1–4的三题均分。本项目优先使用七至九年级。 对应文献在OpenAlex的被引次数为489（2026-11-29快照），支持研究选型，不作为本地信效度证据。
- 9.03　保留Steger原版10题的两个独立5题分量表；第9题反向。高一研究版限15–19岁高一，另建成人研究版。云南研究可核到方法与人群，未取得可逐题核对的该研究简体定本；本批使用按原版独立完成的简体译稿。 对应文献在OpenAlex的被引次数为6294（2026-11-29快照），支持研究选型，不作为本地信效度证据。
- 9.04　公开资料未能同时核齐SRS-2学龄版家长、教师的正式完整题本和对应T分换算。以Ehlers等的ASSQ完整27题替代，家长、教师各自记录。瑞典原研究的家长19分、教师22分参考仅在匹配条件下使用，不能换算为SRS-2 T分。 对应文献在OpenAlex的被引次数为988（2026-11-29快照），支持研究选型，不作为本地信效度证据。

[九步全目录复核](nine-step-coverage-review.md) · [文献、独立备案和报告样例](https://drive.google.com/drive/folders/1s2fTky4v2pdqKen0XnsMTflwdk6viSRX)
