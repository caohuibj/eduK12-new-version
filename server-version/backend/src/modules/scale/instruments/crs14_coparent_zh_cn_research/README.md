# 共同养育关系简表（CRS‑14，成年家长简体研究译稿）

`crs14_coparent_zh_cn_research` · C `1.0.0` · P `none-v1` · R `1.0.0-adult-illustrated`

仅供内部研发和合成数据验证。成年参与者自己作答。研发状态为 `DRAFT`，发布列表为空。

## 版本、证据及科研适用

Feinberg、Brown 与 Kan，A Multi-Domain Self-Report Measure of Coparenting，2012。取原著附录明确选择的14个全版题位。 [原始来源](https://pmc.ncbi.nlm.nih.gov/articles/PMC3499623/)

保留两类作答。前12题描述养育伴侣配合情况，后2题描述三人同在、以通常一周为判断范围的冲突。原表中间奇数字档没有文字，保留为数字。

成年家长本人评价共同养育伴侣，原研究169对同住的美国夫妻，测量始于子女约半年，随访至三岁。这份简体研究译稿没有学龄、单亲、祖辈共同养育或一般亲密伴侣的等值证据。

- 原全35题中的1、2、4、5、6、9、16、20、22、24、25、27、33、34依序纳入。本短表反向题是4、6、7、8、9、13、14（6−x）。原著说明负性项目反向后求14题均值0–6，末两题的频率锚点不与符合程度混用。
- [开发团队用表申请入口](https://sites.psu.edu/icopar/request-to-use-the-crs/)。两题一域仅用于短表内容抽样，官方短表以总体指标为主。
- 首胎约6.5、13.7、36.8个月三次调查。14题缩短版对照全版效度。不是中国学龄家庭常模。 [Feinberg ME, Brown LD, Kan ML. A Multi-Domain Self-Report Measure of Coparenting. 2012.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3499623/)

题号、原文资料、简体题、作答组、反向标记和维度在 [逐题对照](./1.0.0/item-translation-crosswalk.json)。认知访谈、现场题意等值与新数字形式验证尚未完成。

## 计分、报告与权利

- 共同养育配合均分 0–6。

各项仅在对应题全部回答后计分，留空不折算。P 为 `none-v1`，备案和报告均按原始分描述，不应用百分位、常模或诊断阈值。

- 这份报告反映填写者一个人的感受。同一个家庭里，双方对一件事可能有不同的看法。
- 请围绕同一名孩子阅读这份结果。它不评价整段伴侣关系，也不能代替对冲突或安全问题的具体了解。
- 14题答全后才显示平均分。单题涉及不同情境，这里不把两题拼成一个稳定的分领域结论。

图文为本项目编制。仅给答题者本人和测量对象显示原始合计及相应说明、图示。家长/成人题本中的答题者与测量对象为同一成年人。教师与研究角色默认无个体分、逐题作答或个体解释。

宾州州立开发团队提供按研究说明申请途径。实际现场数字施测、独立简体译文分发以及商业范围另确认。https://sites.psu.edu/icopar/request-to-use-the-crs/

## 精确检查

```sh
node --import tsx src/scripts/check-scale-import.ts --chinese crs14_coparent_zh_cn_research 1.0.0 none-v1 1.0.0-adult-illustrated
```
