# 人际反应指针（IRI‑28，Davis四维成人简体研究译稿）

`iri28_davis_zh_cn_research` · C `1.0.0` · P `none-v1` · R `1.0.0-adult-illustrated`

仅供内部研发和合成数据验证。成年参与者自己作答。研发状态为 `DRAFT`，发布列表为空。

## 版本、证据及科研适用

Mark H. Davis (1980, 1983)。Eckerd College 作者页面下载的原28项及四/七题计分键。 [原始来源](https://docs.google.com/document/d/1YCKkyg-OVpT0Qz36qFdHM7yeSGj0DsUYgyyx9u7ubnc/edit?usp=sharing)

独立简体直译，保持作者英文28项及次序，只在答案端点给原义的描述。与常见22项IRI‑C、香港验证分析中的结构不同。

本轮拟用成年自评，接续原始大学生研究。香港中文青少年有邻近研究，但不代表眼下28项简体译稿可直接在中小学使用。

- A–E各赋0–4。第3、4、7、12、13、14、15、18、19题按4−x反向。四组各7题、每组0–28。依据作者明确说明不计算总分，原始作者样本均值不转为目前稿的分档。
- [Eckerd College 作者资料](https://www.eckerd.edu/psychology/iri/) · [作者非商业使用与计分说明](https://drive.google.com/file/d/1Qr_eSgSqdYAix-ofI_MHZfxSxMtxQrv9/view?usp=sharing)。
- 报告原四个七项量表的验证。作者不建议总体同理心合计。 [Davis MH. Measuring individual differences in empathy: Evidence for a multidimensional approach. 1983.](https://doi.org/10.1037/0022-3514.44.1.113)
- 提供中文情境证据。项目新译稿与该研究文字、适用人群及结构需分别验证。 [Siu AMH, Shek DTL. Validation of the Interpersonal Reactivity Index in a Chinese Context. 2005.](https://doi.org/10.1177/1049731504270384)

题号、原文资料、简体题、作答组、反向标记和维度在 [逐题对照](./1.0.0/item-translation-crosswalk.json)。认知访谈、现场题意等值与新数字形式验证尚未完成。

## 计分、报告与权利

- 观点采择 0–28。
- 同理关怀 0–28。
- 投入虚构情境 0–28。
- 自身情绪困扰 0–28。

各项仅在对应题全部回答后计分，留空不折算。P 为 `none-v1`，备案和报告均按原始分描述，不应用百分位、常模或诊断阈值。

- 四项分数反映不同情境里的自我感受。可以分别结合一个生活例子来读，没有用于评价你的总分。
- 每项使用对应七题，答全才显示。这份报告只帮助回顾自己的反应和经验。

图文为本项目编制。仅给答题者本人和测量对象显示原始合计及相应说明、图示。家长/成人题本中的答题者与测量对象为同一成年人。教师与研究角色默认无个体分、逐题作答或个体解释。

Davis的许可说明明确所有非商业用途免费，商业项目需申请。该许可不替代本地译文校对与拟用分发核对。https://drive.google.com/file/d/1Qr_eSgSqdYAix-ofI_MHZfxSxMtxQrv9/view?usp=sharing

## 精确检查

```sh
node --import tsx src/scripts/check-scale-import.ts --chinese iri28_davis_zh_cn_research 1.0.0 none-v1 1.0.0-adult-illustrated
```
