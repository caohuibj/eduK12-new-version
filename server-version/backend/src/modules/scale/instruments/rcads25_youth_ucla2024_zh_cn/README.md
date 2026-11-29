# 儿童焦虑和忧郁量表（RCADS‑25，UCLA 2024简体儿童自评）

`rcads25_youth_ucla2024_zh_cn` · C `1.0.0` · P `none-v1` · R `1.0.0-student-illustrated`

供内部研究研发审核。儿童或青少年自己填答；成人只能帮助理解作答方式。研发状态为 `DRAFT`，发布列表为空。

## 来源与适用

RCADS-25-Y-ZH-SG © 1998 Bruce F. Chorpita and Susan H. Spence，Shuang Lu 译。UCLA Child FIRST 官方2024简体儿童自评下载。 [题本来源](https://rcads.ucla.edu/sites/default/files/2024-03/RCADS25%20Youth%20%28Chinese-Simplified%29%202024.pdf)

原UCLA简体25题，包括第12、17题跨行续句。仅正规化PDF兼容汉字和排版换行，保留原词句、题序、四级作答及Child FIRST署名。仅儿童自己完成。

官方量表族面向8–18岁。当前大陆研究准备先按9–12岁，参照深圳邻近版本的开发年龄。深圳研究另有改写和两周回顾，不能作为本下载题本等值性证明。

- [Lu S, Lyu R, Chorpita BF. Validating the Revised Child Anxiety and Depression Scale-Short Version (RCADS-25) in Chinese Preadolescents. Child Psychiatry & Human Development, 2025.](https://doi.org/10.1007/s10578-025-01892-6)。研究题本以RCADS‑47简中条目改写并指定过去两周，作为邻近证据。焦虑α=.86，低落α=.82，合并α=.91。未提供可迁移的中文原始分阈值。

## 计分与可见性

作答按原顺序给0至3分，题目不反向。回答完整的相应指标求和。焦虑与低落相关体验总分 0–75；焦虑相关体验 0–45；低落相关体验 0–30。

- 焦虑分项15题0–45，低落分项10题0–30，合并总分25题0–75。各项满分不同，直接比较数值没有意义。
- 本研发入口要求全答，学生报告不显示缺答折算分。UCLA手工规则另允许有限缺答的分项折算，详见技术说明。
- 没有把美国按年级和性别换算的T分（65或70参考点）用于当前简体原始分，也不会用总分判断某个具体问题。

本文与图稿为本项目编制。插图提供读报告的回想顺序，不标诊断结果。默认具体报告仅本人可见，不给教师或研究者开放学生个体分或逐题答案。© Chorpita & Spence。UCLA Child FIRST 是官方公开来源，禁止公开转发和商业分发，组织内部引用来源分发允许。实际研究使用和数字平台纳入需分别取得书面许可。本地研发合成验证，未开始正式施测。

## 精确检查

```sh
node --import tsx src/scripts/check-scale-import.ts --chinese rcads25_youth_ucla2024_zh_cn 1.0.0 none-v1 1.0.0-student-illustrated
```

## 官方计分及许可

- 根据 UCLA 手工计分表，焦虑为第2、3、5、6、7、9、11、12、14、17、18、20、22、23、25题。低落为第1、4、8、10、13、15、16、19、21、24题。第18题归焦虑计分键，单题和综合分都不能判定当下是否安全。[UCLA 计分](https://rcads.ucla.edu/manualscoring)
- 手工分支允许焦虑最多3题、低落最多2题缺失。各维先将答题分数求均值、乘该维题数、再四舍五入。本研发线上呈现版本要求完整答卷，暂无临床缺答折算报告。美国65、70是美国学校年级及性别相关的T分参照，不是中文原始分标准；试测不套用。 [UCLA 参照说明](https://rcads.ucla.edu/scoringoverview)
- 本版保留 UCLA 下载原文的频率指导，未加深圳研究使用的两周时间窗。© Bruce F. Chorpita 和 Susan H. Spence，Shuang Lu 翻译。UCLA 是唯一公开分发来源。内部研究或数字平台部署按拟用目的分别申请，当前仅本地研发核验。[权限条款](https://rcads.ucla.edu/permissionsoverview)
