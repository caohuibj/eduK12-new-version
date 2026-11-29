# Olweus 1999 中文修订版匿名群体登记

本目录提供离线模板及报告生成器。研究人员分别登记已获准的匿名群体汇总。两个专属工作表以小学38项和初中56项固定分开。只录入原来源已经提供的四个分量表群体原始均分，缺项保留。工作簿不含姓名、学号、班级名称或号码、任何可回查至个人或班级的编码、原题、选项、编码算法或个人记录，报告不计算分类、比例或常模。

小学版供二年级及以上小学学生使用，1999年论文信度样本是三、五年级809名学生。初中版供初一年级及以上初中学生使用，信度样本是初二769名学生。论文举例说明本土化条目和部分选项合并，未附完整两卷。小学态度域正文记4项，信度表记5项。获得作者提供的精确题本、计分表和缺失规则前，尚无法建立小学或初中个人施测与计分。 [1999年原文](https://devpsy.bnu.edu.cn/CN/article/downloadArticleFile.do?attachType=PDF&id=1111)

向山东师范大学张文新研究团队索取小学、初中两个可引用的定稿，并确认每域定义、计分、缺失规则、汇总及平台使用范围。英文 Olweus Bullying Questionnaire 的现代商业版由 Hazelden 发行，需另核历史版权和中文修订使用权限。 [国内研究方](https://www.antibul.sdnu.edu.cn/sxzj.htm) [PhenX 授权说明](https://phenxtoolkit.org/protocols/view/300201?origin=browse)

使用已有 Python `openpyxl` 环境运行以下命令。尚无获准研究方案中的门槛时可离线登记。生成群体报告须显式提供方案允许的最低人数，低于门槛的记录和内部来源编号不展示。沿用研究 Survey 描述性组报告的5份最低展示线，方案可上调到15或更高。5份是项目披露工作线。

```sh
python build-register.py create /path/olweus-groups.xlsx
python build-register.py render /path/olweus-groups.xlsx /path/olweus-groups.html --minimum-group-size 15
```
