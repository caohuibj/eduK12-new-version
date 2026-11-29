# MSPSS‑12 简体中文的内部试测准备

量表键 `mspss12_zh_cn_research`，C `1.0.0`、P `none-v1`、R `1.0.0-student`。主类为社会关系与群体心理 → 社会支持与联结。英文来源 `mspss12_en` 单独登记。

## 版本和科学边界

中文题本由平台按作者英文 12 题独立翻译，以作者网站转引的 MHPSS 中文附件逐项对照。附件中有简繁混排且未列译者。第 1 题区分在身边与直接帮助，第 2、9 题保留作答者分享的视角，第 5 题保留获得安慰的强度，第 7 题指遇到不顺的事，第 8、12 题指能谈遇到的问题，第 11 题指作答者在作决定时得到帮助。四个题位统一写为「一位对我很重要的人」，无需指定此人的角色。中点用「不偏向同意或不同意」。相邻强度分别对照英文 Very Strongly／Strongly／Mildly，试测优先确认学生能分辨最强与次强的标签。本题本不是公布的 MHPSS 资料或已发表的验证译本。

试测范围暂为 12–18 岁且 7–12 年级、能理解简体中文的学生本人。2020 年香港研究让华裔组填写研究团队翻译的中文问卷，其他族裔组填写英文问卷。其结构结果是版本选择的证据，不能当作本工作译稿的验证。

- [作者英文题本及官方计分说明](https://12fab08f-d2d3-ce70-6d1a-9d3fa0d8a67b.filesusr.com/ugd/5119f9_2f88fadcd382463daf5821e8af94a865.pdf)
- [作者网站转引的 MHPSS 中文资料](https://app.mhpss.net/resource/simplified-chinese-version-multidimensional-scale-of-perceived-social-support-mspss)
- [原著](https://doi.org/10.1207/s15327752jpa5201_2)与[香港青少年研究](https://doi.org/10.3389/fpsyg.2020.596737)
- [作者使用条款](https://gzimet.wixsite.com/mspss)与[通用研究许可函](https://12fab08f-d2d3-ce70-6d1a-9d3fa0d8a67b.filesusr.com/ugd/5119f9_664dc96d5f564c34b441b310c9392446.pdf)

## 计分和可见范围

每题按 1–7 正向计分，无反向。家人用第 3、4、8、11 题，朋友用第 6、7、9、12 题，重要他人用第 1、2、5、10 题，各自取均分。总分是 12 题均分。各分数范围 1–7，显示两位小数。缺项的分量表及总体均分不可用，其余完整维度的技术计分保留，当前不足以生成完整本人报告。作者说明无公认人群常模，P 仅按理论量尺描述，没有分档。学生本人可见四个汇总分、文字和插画。教师与研究者的个体分数、解释、配图不开放。四类受众均不读逐题原答和逐题分数。

## 可复现的验证

在 `server-version/backend` 运行：

```bash
npm run scale:check-import -- mspss12_zh_cn_research 1.0.0 none-v1 1.0.0-student
npm test -- src/__tests__/scale/mspss12-zh-cn-research.test.ts
```

本版本可内部预览和计分。发布清单为空。作者允许免费研究使用并要求引文。中文改编和电子施测、公开再分发及付费平台用途仍须取得适用的权利，专家译审和本地认知访谈仍待完成。
