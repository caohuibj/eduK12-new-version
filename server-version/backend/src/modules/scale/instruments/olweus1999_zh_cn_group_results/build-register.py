"""Create an empty register or render a report from licensed aggregate data."""
from argparse import ArgumentParser
from html import escape
from math import isfinite
from pathlib import Path
import re

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation


FORMS = {
    '小学版': ('olweus1999-primary-38', '二至六年级', 38),
    '初中版': ('olweus1999-junior-56', '七至九年级', 56),
}
DOMAINS = ('朋友关系', '直接受欺负', '欺负他人', '对欺负的态度')
HEADER = ('匿名组号', '测查时间窗编码', '正式汇总来源编号', '有效样本数', *DOMAINS)
SURVEY_GROUP_REPORT_FLOOR = 5
CODE = re.compile(r'[A-Z][A-Z0-9_-]{2,23}')


def create_workbook(path):
    workbook = Workbook()
    guide = workbook.active
    guide.title = '使用说明'
    guide.append(('Olweus 1999 中文小学及初中版｜匿名群体登记',))
    guide.append(('C1.0.0 离线工作稿。使用原研究团队或授权机构生成的群体现成原始均分。',))
    guide.append(('填写前核对准确版本、时间窗和有权在本项目复核的正式汇总来源。请勿使用现代国际版或后续选题短组数据。',))
    guide.append(('三种编码均使用大写字母、数字、连字符或下划线。请勿填写姓名、学号、班级名称或号码、任何含此类信息的编码或可回查至个人或班级的码。',))
    guide.append(('有效样本数填写大于零的整数。尚无审批门槛时只做离线登记。群体报告须由使用方指定批准的最少人数，低于门槛的组不展示。',))
    guide.append(('原材料没有输出的数值须留空；每行至少录入一项。不估算均分、比例、常模、阈值和分类。',))
    guide.append(('原论文', 'https://devpsy.bnu.edu.cn/CN/Y1999/V15/I2/7'))
    guide.append(('精确中文原卷', '向张文新团队索取小学38项和初中56项各自的题本、计分表与适用权限。'))
    guide.append(('国内联系', 'https://www.antibul.sdnu.edu.cn/sxzj.htm'))
    guide.column_dimensions['A'].width = 106
    guide.column_dimensions['B'].width = 92
    guide['A1'].font = Font(bold=True, size=14, color='163C52')
    for title, (form, grades, item_count) in FORMS.items():
        sheet = workbook.create_sheet(title)
        sheet.append((form, grades, f'原量表 {item_count} 项。本表只有群体汇总信息。'))
        sheet.append(HEADER)
        sheet.freeze_panes = 'D3'
        for cell in sheet[2]:
            cell.font = Font(bold=True, color='FFFFFF')
            cell.fill = PatternFill('solid', fgColor='275A70')
            cell.alignment = Alignment(wrap_text=True)
            sheet.column_dimensions[cell.column_letter].width = 22
        count = DataValidation(type='whole', operator='greaterThanOrEqual', formula1=1, allow_blank=True,
                               showErrorMessage=True, errorTitle='样本数不合格', error='请录入大于零的整数。')
        sheet.add_data_validation(count)
        count.add('D3:D500')
        scores = DataValidation(type='decimal', operator='greaterThanOrEqual', formula1=0, allow_blank=True,
                                showErrorMessage=True, errorTitle='分数无效', error='请录入正式汇总的非负数值。')
        sheet.add_data_validation(scores)
        scores.add('E3:H500')
    workbook.save(path)


def read_group_records(path):
    workbook = load_workbook(path, read_only=True, data_only=False)
    reports = {}
    try:
        for title, (form, grades, item_count) in FORMS.items():
            if title not in workbook:
                raise ValueError(f'缺失工作表：{title}')
            sheet = workbook[title]
            if sheet['A1'].value != form or tuple(cell.value for cell in sheet[2][:len(HEADER)]) != HEADER:
                raise ValueError(f'{title}的表头或版本标识不匹配。')
            records = []
            seen = set()
            for index, row in enumerate(sheet.iter_rows(min_row=3, values_only=True), start=3):
                cells = tuple(row[:len(HEADER)])
                if not any(value is not None for value in row):
                    continue
                if len(cells) != len(HEADER) or any(value is not None for value in row[len(HEADER):]):
                    raise ValueError(f'{title}第{index}行字段数量不匹配。')
                group, window, evidence, size, *scores = cells
                if not all(isinstance(value, str) and CODE.fullmatch(value) for value in (group, window, evidence)):
                    raise ValueError(f'{title}第{index}行需要合法的三个匿名编码。')
                if isinstance(size, bool) or not isinstance(size, int) or size < 1:
                    raise ValueError(f'{title}第{index}行的有效样本数须为正整数。')
                if not any(value is not None for value in scores):
                    raise ValueError(f'{title}第{index}行没有已评分结果。')
                if not all(value is None or (type(value) in (int, float) and isfinite(value) and value >= 0) for value in scores):
                    raise ValueError(f'{title}第{index}行须直接填写原始均分数值或留空。')
                identity = (group, window)
                if identity in seen:
                    raise ValueError(f'{title}第{index}行重复记录同一组和时间窗。')
                seen.add(identity)
                records.append(cells)
            reports[title] = records
    finally:
        workbook.close()
    return reports


def render(path, output, minimum):
    if minimum < SURVEY_GROUP_REPORT_FLOOR:
        raise ValueError(f'群体报告的最少人数不得低于 {SURVEY_GROUP_REPORT_FLOOR}。')
    report = read_group_records(path)
    parts = ['''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>Olweus 中文修订版｜匿名群体汇总</title>
<style>
body{font:1rem/1.55 system-ui,sans-serif;color:#163340;background:#f6f9f8;margin:0}
main{max-width:72rem;margin:auto;padding:1.5rem}
header{background:#163c52;color:white;padding:1.4rem 2rem;border-radius:1rem}
h1{margin:0;font-size:clamp(1.4rem,4vw,2rem)} h2{margin:1.5rem 0 .4rem}
section{overflow:auto} table{width:100%;border-collapse:collapse;min-width:54rem;background:white}
caption{text-align:left;padding:.4rem;font-size:.9rem} th{background:#e3eff0}
th,td{padding:.65rem;text-align:left;border-bottom:1px solid #cfdddd}
small{color:#42616b}
</style><main><header><h1>Olweus 中文修订版匿名群体汇总</h1>
<p>1999 小学与初中各自呈现。仅展示现成原始均分。</p></header>
<p>在同一版本与测查时间窗内阅读这些分项。跨学段不合并，缺少的数据用「—」表示。请结合学校实际情况讨论支持与防护措施。</p>''']
    parts.append(f'<p>按本次获准研究方案仅显示达到 {minimum} 人的群体。</p>')
    for title, (form, grades, item_count) in FORMS.items():
        rows = [row for row in report[title] if row[3] >= minimum]
        parts.append(f'<section><h2>{title} · {grades}</h2><table><caption>{form}。原题本{item_count}项，报告仅含匿名群体均分。</caption><thead><tr>')
        # The workbook retains a source evidence index for reconciliation. It
        # stays internal even when a cohort meets the approved display minimum.
        columns = (0, 1, 3, 4, 5, 6, 7)
        parts.extend(f'<th scope="col">{HEADER[index]}</th>' for index in columns)
        parts.append('</tr></thead><tbody>')
        if not rows:
            parts.append('<tr><td colspan="7">无达到显示条件的群体记录。</td></tr>')
        for row in rows:
            values = (row[index] for index in columns)
            parts.append('<tr>' + ''.join('<td>' + (escape(str(value)) if value is not None else '—') + '</td>' for value in values) + '</tr>')
        parts.append('</tbody></table></section>')
    parts.append('''<p><small>登记仅供项目研究复核。正式题本未纳入电子施测。群体原始均分不用于个体判断、事件核查或学校排名。</small></p>
<p><a href="https://devpsy.bnu.edu.cn/CN/Y1999/V15/I2/7">1999 年中文修订来源</a></p></main></html>''')
    output.write_text('\n'.join(parts), encoding='utf-8')


def main():
    parser = ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    create = commands.add_parser('create')
    create.add_argument('output', type=Path)
    show = commands.add_parser('render')
    show.add_argument('input', type=Path)
    show.add_argument('output', type=Path)
    show.add_argument('--minimum-group-size', type=int, required=True)
    args = parser.parse_args()
    try:
        if args.command == 'create':
            create_workbook(args.output)
        else:
            render(args.input, args.output, args.minimum_group_size)
    except ValueError as error:
        parser.exit(2, f'{error}\n')


if __name__ == '__main__':
    main()
