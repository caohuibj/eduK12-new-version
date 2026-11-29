# 中国家庭评估量表（C‑FAI‑33，大陆证据简体科研对照稿）

`cfai33_mainland_zh_cn_research` · C `1.0.0` · P `none-v1` · R `1.0.0-student-illustrated`

仅供内部研发和合成数据验证。儿童和青少年自己报告相处体验。研发状态为 `DRAFT`，发布列表为空。

## 版本、证据及科研适用

Shek 2002 原始家庭评估工具。编号与五域对照 Siu & Shek 2005 表1、香港家庭议会2017表6.1.1，并沿用 Shek 等2023 成都样本的计分方向。 [原始来源](https://doi.org/10.1016/S1874-5911(02)80013-6)

当前逐项简体题按33条已出版英文释义整理，原始工具是中文建构，尚未取得成都研究实际施测原件逐字核对。题8按政府及独立完整表保留‘安排家庭活动’，题9为成员凝聚。

10–15岁为本项目初步拟用范围。成都2023论文基线小学组平均10.7岁、初中组平均12.8岁，10岁及以上匹配样本3732人。本稿数字形式与原研究实卷尚待逐项复核。

- 题位参照 [Siu 与 Shek 2005 表1](https://www.academia.edu/45173198/PSYCHOMETRIC_PROPERTIES_OF_THE_CHINESE_FAMILY_ASSESSMENT_INSTRUMENT_IN_CHINESE_ADOLESCENTS_IN_HONG_KONG)，全部33条释义交叉核对 [香港家庭议会2017第6.1.1表](https://www.familycouncil.gov.hk/en/files/research/family_survey_2017.pdf)。第8和第9题按完整表分列‘安排家庭活动’与‘成员紧密’，没有重复导入编号表中两行近同的英文。
- 按 [Shek 等2023 成都版方法](https://doi.org/10.3389/fpsyg.2023.1290224) 取1最相似至5最不相似，24个正向措辞反向为 6−x，全部结果统一高分代表较积极相处。 [另一大陆研究](https://doi.org/10.12182/20240160507) 反转9个负措辞使高分代表较多困难，两个方向不可混用。五域的本稿原始合计范围依次12–60、9–45、6–30、3–15、3–15。
- 三波验证五域和组间/时间等值。源量表取向为高分对应较积极家庭功能。本项目简体整理稿仍待实际等值验证。 [Shek DTL, Leung KH, Li X, Dou D. Psychometric properties of the Chinese Family Assessment Instrument: evidence from mainland China. 2023.](https://doi.org/10.3389/fpsyg.2023.1290224)

题号、原文资料、简体题、作答组、反向标记和维度在 [逐题对照](./1.0.0/item-translation-crosswalk.json)。认知访谈、现场题意等值与新数字形式验证尚未完成。

## 计分、报告与权利

- 家庭相处体验总分 33–165。
- 相互关心和支持 12–60。
- 家里的沟通 9–45。
- 相处时的平和感 6–30。
- 感受到父母的关心 3–15。
- 较少感到被强迫 3–15。

各项仅在对应题全部回答后计分，留空不折算。P 为 `none-v1`，备案和报告均按原始分描述，不应用百分位、常模或诊断阈值。

- 分数只记录你看到的家庭情况，不替你或家人下判断。你可以结合一次真实的相处体验来读。
- 各组题数不同，分开看它们对应的经历。答完一组才显示那组分数，留空不会被当成一种答案。

图文为本项目编制。仅给答题者本人和测量对象显示原始合计及相应说明、图示。家长/成人题本中的答题者与测量对象为同一成年人。教师与研究角色默认无个体分、逐题作答或个体解释。

2023 证据论文采用 CC BY，原33题本授权另核。保留作者、原章、释义和研究来源，内部合成核验阶段不发放。

## 精确检查

```sh
node --import tsx src/scripts/check-scale-import.ts --chinese cfai33_mainland_zh_cn_research 1.0.0 none-v1 1.0.0-student-illustrated
```
