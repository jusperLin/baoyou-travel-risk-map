import csv
import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('extract_claims', Path(__file__).parents[1] / 'scripts/extract-claims.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ExtractTests(unittest.TestCase):
    def write_csv(self, directory, total=None):
        source = Path(directory) / 'test.csv'
        headers = ['理赔案件编号', '产品', '计划', '预估理赔金额', '理赔金额', '案件类型', '理赔进程', '出险原因', '活动类型', '出险城市', '报案时间', '结案时间', '出险人', '渠道Id', '理赔客服']
        row = ['TEST-1', '旅行', 'A', '0', '12.34', '意外医疗', ' 已报案', '', '', '浙江省-杭州市', '2026-1-2 3:04:05', '', 'PRIVATE-NAME', 'PRIVATE-CHANNEL', 'PRIVATE-STAFF']
        with source.open('w', encoding='utf-8-sig', newline='') as stream:
            writer = csv.writer(stream)
            writer.writerow(headers)
            writer.writerow(row)
            if total is not None:
                writer.writerow(['合计：', '', '', '0', total] + [''] * (len(headers) - 5))
        return source

    def test_csv_extracts_only_approved_fields_and_keeps_original_status(self):
        with tempfile.TemporaryDirectory() as directory:
            result = module.extract(self.write_csv(directory, '12.34'))
            row = result['rows'][0]
            self.assertEqual(row['amountMinor'], 1234)
            self.assertEqual(row['reportedAt'], '2026-01-02T03:04:05')
            self.assertEqual(row['statusRaw'], ' 已报案')
            self.assertNotIn('PRIVATE-NAME', str(result))
            self.assertNotIn('PRIVATE-CHANNEL', str(result))
            self.assertNotIn('PRIVATE-STAFF', str(result))
            self.assertEqual(result['summaryRowCount'], 1)

    def test_mismatched_total_stops_import(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, '合计'):
                module.extract(self.write_csv(directory, '99'))

    def test_fractional_minor_units_are_not_silently_rounded(self):
        with self.assertRaises(ValueError):
            module.minor('1.001')


if __name__ == '__main__':
    unittest.main()
