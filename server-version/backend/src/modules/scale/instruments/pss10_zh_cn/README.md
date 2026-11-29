# PSS-10 王振简体中文版

同一工具键保留两种内容状态。

- `pss10_zh_cn@1.0.0`留作历史目录候选。
- `pss10_zh_cn@1.1.0`是内部研究草稿。十题和五个响应锚与 CMU 的王振原表两次提取一致。保留原顺序和标点，只合并了 PDF 的折行。源 PDF 摘要为 `3a2d8e6f9b9371fd274348f9955d8c11e4ec49fe90baa5ae337a10fe12253066`。[王振 2008 年简体原表](https://www.cmu.edu/dietrich/psychology/stress-immunity-disease-lab/scales/pdf/pss_10_simplified_chinese.pdf)

## 适用人群与权利

- 本批暂限成年大学新生本人研究。系统校验年满 18 岁和本人作答，研究招募另外核对新生资格。Lu 等（2017）使用与 Wang 等（2011）女警研究相同的简体十题本，大学样本为 1,096 名新生、均龄 18.3 岁（SD 0.7），未报告年龄端点。[大学研究](https://doi.org/10.1371/journal.pone.0189543) · [女警研究](https://doi.org/10.1371/journal.pone.0028610)
- 成都高中 1,574 人研究从 Chu 与 Kao 的 PSS-14 中文版选题，调整部分措辞，并采用 1–5 编码。初中 977 人研究的具体译本仍待核对。中学使用须另核精确版本、适龄证据与学校的施测条件。[高中研究](https://doi.org/10.3389/fpsyg.2020.00537) · [初中研究](https://doi.org/10.1016/j.childyouth.2023.107252)
- 许可状态为待核。CMU 将使用请求导向 Mapi ePROVIDE。拟用机构须确认数字展示、施测、计分及报告范围和译本权利。发布清单为 `NEEDS_LICENSE`，发布列表为空。[CMU 版本与许可入口](https://www.cmu.edu/dietrich/psychology/stress-immunity-disease-lab/scales/)

## 计分与报告

- S `1.0.0`使用平台通用求和。回顾过去一个月，五个响应依次计 0–4，第 4、5、7、8 题反向。答全输出 0–40 整数原分。缺答不折算。[CMU 计分键](https://www.cmu.edu/dietrich/psychology/stress-immunity-disease-lab/scales/html/pssscoring.html) · [1988 年十题依据](https://www.cmu.edu/dietrich/psychology/stress-immunity-disease-lab/scales/pdf/cohen%2C-s.--williamson%2C-g.-1988.pdf)
- C `1.1.0` 的参数配置 `none-v1`没有常模和断点。R `1.1.0-descriptive`使用该配置，报告含原创配图和原分解释。教师报告关闭原分、个人解读和配图。
- 从后端目录执行 `npm run scale:check-import -- pss10_zh_cn 1.1.0 none-v1 1.1.0-descriptive`及 `npm test -- src/__tests__/pss10-components.test.ts`。试算采用合成答卷。
