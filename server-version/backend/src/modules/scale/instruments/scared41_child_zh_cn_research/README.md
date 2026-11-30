# 儿童焦虑性情绪障碍筛查表（SCARED‑41，儿童简体自评）

`scared41_child_zh_cn_research` · C `1.0.0` · P `none-v1` · R `1.0.0-student-illustrated`

供内部研究研发审核。儿童或青少年自己填答；成人只能帮助理解作答方式。研发状态为 `DRAFT`，发布列表为空。

## 来源与适用

Boris Birmaher、David Brent 等。1999 复核版，匹兹堡大学临床工具页所载中文儿童自评表。PDF末页列王凯等2002、Su等2008。 [题本来源](https://www.pediatricbipolar.pitt.edu/sites/default/files/assets/AH/Chinese%20Screen%20for%20Child%20Anxiety%20Related%20Disorders%20%28SCARED%29.pdf)

保留 Pitt 中文版全部41题原序及表头“无、有时、经常”。仅合并 PDF 换行，保留词句。儿童自己作答，家长反馈另用独立家长版。

作者设置8–18岁儿童及青少年。中国社区证据集中于小学及初中，尚不外推到所有高中或全国儿童。

- [Su L, Wang K, Fan F, Su Y, Gao X. Reliability and validity of the screen for child anxiety related emotional disorders (SCARED) in Chinese children.](https://pubmed.ncbi.nlm.nih.gov/17628391/)。支持中文41题使用和五维结构。早期38题版和5题简版应分别管理。
- [王凯、苏林雁、朱焱等。儿童焦虑性情绪障碍筛查表的中国城市常模。中国临床心理学杂志，2002，10(4):270–272。](https://doi.org/10.16128/j.cnki.1005-3611.2002.04.009)。原表直接引用；论文时期的中国城市资料，23分仅作为匹配样本的进一步了解参考，不能用于诊断。

## 计分与可见性

作答按原顺序给0至2分，题目不反向。回答完整的相应指标求和。焦虑相关体验总分 0–82；害怕时的身体反应 0–26；日常和未来的担心 0–18；和家人分开时的不安 0–16；和不熟悉的人相处时的紧张 0–14；上学相关不适和担心 0–8。

- 按总分41题、分项各自全答才计算。不补漏答，不把不同满分的分项直接比较。
- 当前学生报告只解释这次自评原始分。美国旧版总分≥25与中国城市旧研究参考≥23是不同研究条件，默认反馈不套用任一阈值。

本文与图稿为本项目编制。插图提供读报告的回想顺序，不标诊断结果。默认具体报告仅本人可见，不给教师或研究者开放学生个体分或逐题答案。作者机构网站提供原表用于临床和研究参考；本稿仅用于本地受控研发与合成答卷验证。实际数字部署及再分发范围须确认。

## 精确检查

```sh
node --import tsx src/scripts/check-scale-import.ts --chinese scared41_child_zh_cn_research 1.0.0 none-v1 1.0.0-student-illustrated
```

## 可选历史界值

本地另备 P `1.0.0-cn-urban23` 和 R `1.0.0-cn-urban23-research`，需要明确选择并提供月龄、年级、简体语言和中国大陆地区上下文，实际城市取样条件另审。原始总分22→低于历史参考点，23→达到参考点，只有在研究权限和人群匹配时才显示参考语句。学生在默认报告中只读到自己的原始分。界值在原中文41题总分上使用，不能用来诊断、分配学校帮扶资格，或代替按人群验证。

- 中国城市历史筛查参考为总分≥23。[王凯等2002](https://doi.org/10.16128/j.cnki.1005-3611.2002.04.009) · [引用该界值的同版纵向应用](https://xuebao.shsmu.edu.cn/article/2023/1674-8115/1674-8115-2023-43-8-963.shtml)
- 美国原版总分≥25；参考五分量依次为躯体或惊恐≥7、广泛担心≥9、分离担心≥5、社交紧张≥8、学校回避≥3。这些来自作者英文原表及英文临床复核，未写进本版 P。[原始复核](https://doi.org/10.1097/00004583-199910000-00011) · [匹兹堡作者版](https://www.pediatricbipolar.pitt.edu/sites/default/files/assets/ScaredChild-Boris.pdf)
