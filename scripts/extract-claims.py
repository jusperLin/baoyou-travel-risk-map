"""Read XLS locally. Only approved source fields leave this process; never execute cells."""
import sys
import os
import json
import re
import hashlib
import datetime
import decimal
import tempfile
import csv
import io
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.environ.get('CLAIMS_XLRD_PATH', str(Path(tempfile.gettempdir()) / 'travel-claims-audit-libs')))
import xlrd


def date_value(value):
    if not str(value).strip():
        return None
    parts = re.findall(r'\d+', str(value))
    return datetime.datetime(*map(int, parts)).isoformat()


def minor(value):
    scaled = decimal.Decimal(str(value)) * 100
    if not scaled.is_finite() or scaled != scaled.to_integral_value() or abs(scaled) > 9007199254740991:
        raise ValueError('金额须为最多两位小数的有限数值，且在安全整数范围内')
    return int(scaled)


def extract(source):
    if source.suffix.lower() == '.csv':
        data = source.read_bytes()
        try:
            text = data.decode('utf-8-sig')
        except UnicodeDecodeError:
            text = data.decode('gb18030')
        table = list(csv.reader(io.StringIO(text)))
        if not table:
            raise ValueError('CSV 文件为空')
        headers = [h.strip() for h in table[0]]
        source_rows = [(r + 2, dict(zip(headers, row)), False) for r, row in enumerate(table[1:])]
        sheet_name = 'CSV'
    else:
        book = xlrd.open_workbook(str(source), formatting_info=True)
        if book.nsheets != 1:
            raise ValueError('预期一个工作表，请明确导出范围')
        sheet = book.sheet_by_index(0)
        headers = [str(sheet.cell_value(0, c)).strip() for c in range(sheet.ncols)]
        source_rows = [(r + 1, dict(zip(headers, sheet.row_values(r))), bool(sheet.rowinfo_map.get(r) and sheet.rowinfo_map[r].hidden)) for r in range(1, sheet.nrows)]
        sheet_name = sheet.name
    required = ['理赔案件编号', '产品', '计划', '预估理赔金额', '理赔金额', '案件类型', '理赔进程', '出险原因', '活动类型', '出险城市', '报案时间', '结案时间']
    if any(h not in headers for h in required) or len(set(headers)) != len(headers):
        raise ValueError('导出表头缺失或重复')
    rows, totals, hidden = [], [], 0
    for row_number, values, is_hidden in source_rows:
        if not any(str(v).strip() for v in values.values()):
            continue
        if str(values['理赔案件编号']).strip() in ['合计：', '合计:', '合计']:
            totals.append(minor(values['理赔金额']))
            continue
        try:
            rows.append({
                'sourceRow': row_number, 'sourceId': str(values['理赔案件编号']).strip(),
                'product': str(values['产品']).strip(), 'plan': str(values['计划']).strip(),
                'typeRaw': str(values['案件类型']).strip(), 'statusRaw': str(values['理赔进程']),
                'reason': str(values['出险原因']).strip(), 'activity': str(values['活动类型']).strip(),
                'locationRaw': str(values['出险城市']).strip(),
                'reportedAt': date_value(values['报案时间']), 'closedAt': date_value(values['结案时间']),
                'amountMinor': minor(values['理赔金额']), 'estimatedMinor': minor(values['预估理赔金额']),
                **({'adcode': str(values['行政区划代码']).strip()} if '行政区划代码' in values else {}),
            })
        except (ValueError, TypeError, decimal.InvalidOperation) as error:
            raise ValueError(f'第 {row_number} 行日期或金额无效') from error
        hidden += is_hidden
    if totals and (len(totals) != 1 or totals[0] != sum(row['amountMinor'] for row in rows)):
        raise ValueError('源文件合计与全部明细不一致，请先确认筛选及导出范围')
    source_system = os.environ.get('CLAIMS_SOURCE_SYSTEM', 'travel-claims').strip()
    if not source_system:
        raise ValueError('CLAIMS_SOURCE_SYSTEM must identify the upstream business system')
    return {'fileSha256': hashlib.sha256(source.read_bytes()).hexdigest(), 'sourceName': source.name,
            'sourceSystem': source_system,
            'sheet': sheet_name, 'hiddenCount': hidden, 'summaryRowCount': len(totals), 'rows': rows}


if __name__ == '__main__':
    try:
        print(json.dumps(extract(Path(sys.argv[1])), ensure_ascii=False))
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
