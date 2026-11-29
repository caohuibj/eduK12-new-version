# 简化情绪量表（SMFQ‑13，儿童简体自评研究译稿）

`smfq13_child_zh_cn_research` · C `1.0.0` · P `none-v1` · R `1.0.0-student-illustrated`

供内部研究研发审核。儿童或青少年自己填答；成人只能帮助理解作答方式。研发状态为 `DRAFT`，发布列表为空。

## 来源与适用

Adrian Angold & Elizabeth J. Costello © 1987，Duke University Developmental Epidemiology Program。对应作者英文儿童自评短版，Angold等1995发表。 [题本来源](https://eadn-wc02-15579226.nxedge.io/wp-content/uploads/2025/04/MFQ-Child-Short.pdf)

保留作者英文短版的13题及题序。大陆已发表不同译本的验证证据，但未获得可逐字确认的完整版。此次项目简译、逐题理由和原英文对照保留在内部材料。

12–18岁是本轮中学研究预备范围。大陆1728名中学生研究仅支持其所用译本，当前英源直译尚待逐项人群验证。

- [程培霞、曹枫林、苏林雁。简化情绪量表中文版用于中学生的信度和效度。中国心理卫生杂志，2009，23(1):60–62+72。](https://zxws.cbpt.cnki.net/portal/journal/portal/client/paper/4f7ebb510c0798861f7cabdddc27784b)。报告内部一致性、效标相关和四周重测，未确认为与当前项目译稿逐题相同。
- [Psychometric properties of the short mood and feelings scale among Chinese adolescents using item response theory. Front Psychiatry, 2025.](https://doi.org/10.3389/fpsyt.2025.1561728)。以完整版本＞7进行分类对照来筛选9题式。4.5为9题分界，未用独立诊断访谈验证该点。

## 计分与可见性

作答按原顺序给0至2分，题目不反向。回答完整的相应指标求和。低落相关感受总分 0–26。

- 13题完整作答才给0–26原始总分，不插补，也没有不同分项。
- 没有对当前项目译稿应用统一筛查界值。2025年的4.5对应不同的9题版，完整13题＞7是该研究使用的对照规则，不是对该简体译稿独立验证的界值。

本文与图稿为本项目编制。插图提供读报告的回想顺序，不标诊断结果。默认具体报告仅本人可见，不给教师或研究者开放学生个体分或逐题答案。Duke允许免费下载用于临床或科研施测，PhenX列为可免费使用协议与作者版权。本项目简译的公开再分发与平台部署范围另确认。当前限内部受控研发。

## 精确检查

```sh
node --import tsx src/scripts/check-scale-import.ts --chinese smfq13_child_zh_cn_research 1.0.0 none-v1 1.0.0-student-illustrated
```

## 阈值与版本

Duke 开放原PDF供研究或临床施测但不给统一分界。在原英文顺序中，第4题为坐立不安，后续大陆9题研究的题码及取舍不可直接映射。2025中文文章把13题＞7用作内部分类标准，用它导出的4.5只对该9题研究适用。部分英文临床项目使用8分或12分附近参考，但统计效标、年龄和样本均不同；未将其写入项目简体13题的 P。[Duke 原作者页面](https://psychiatry.duke.edu/research/research-programs-areas/assessment-intervention/developmental-epidemiology-instruments-0) · [PhenX 原英文项目](https://phenxtoolkit.org/protocols/view/121702?origin=domain)
