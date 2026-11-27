import csv
import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('extract_claims', Path(__file__).parents[1] / 'scripts/extract-claims.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ExtractTests(unittest.TestCase):
    def write_csv(self, directory, actual='12.34', estimated='0', actual_total=None, estimated_total=None):
        source = Path(directory) / 'test.csv'
        headers = ['理赔案件编号', '预估理赔金额', '理赔金额', '案件类型', '活动类型', '案件经过', '出险城市', '报案时间', '出险人', '渠道Id', '理赔客服']
        row = ['TEST-1', estimated, actual, '意外医疗', '徒步', '', '浙江省-杭州市', '2026-1-2 3:04:05', 'PRIVATE-NAME', 'PRIVATE-CHANNEL', 'PRIVATE-STAFF']
        with source.open('w', encoding='utf-8-sig', newline='') as stream:
            writer = csv.writer(stream)
            writer.writerow(headers)
            writer.writerow(row)
            if actual_total is not False:
                writer.writerow(['合计：', estimated if estimated_total is None else estimated_total,
                                 actual if actual_total is None else actual_total] + [''] * (len(headers) - 3))
        return source

    def test_csv_extracts_only_approved_fields_and_ignores_removed_columns(self):
        with tempfile.TemporaryDirectory() as directory:
            result = module.extract(self.write_csv(directory))
            row = result['rows'][0]
            self.assertEqual(row['amountMinor'], 1234)
            self.assertEqual(row['estimatedMinor'], 0)
            self.assertEqual(row['reportedAt'], '2026-01-02T03:04:05')
            self.assertEqual(row['activityRaw'], '徒步')
            self.assertEqual(row['narrativeRaw'], '')
            self.assertEqual(set(row), {'sourceRow', 'sourceId', 'typeRaw', 'activityRaw', 'narrativeRaw', 'locationRaw', 'reportedAt', 'amountMinor', 'estimatedMinor'})
            self.assertNotIn('PRIVATE-NAME', str(result))
            self.assertNotIn('PRIVATE-CHANNEL', str(result))
            self.assertNotIn('PRIVATE-STAFF', str(result))
            self.assertEqual(result['summaryRowCount'], 1)

    def test_mismatched_actual_total_stops_import(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, '合计'):
                module.extract(self.write_csv(directory, actual_total='99'))

    def test_mismatched_estimated_total_stops_import(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, '合计'):
                module.extract(self.write_csv(directory, estimated_total='99'))

    def test_zero_amount_is_valid_and_negative_amount_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            result = module.extract(self.write_csv(directory, actual='0', estimated='0'))
            self.assertEqual(result['rows'][0]['amountMinor'], 0)
            self.assertEqual(result['rows'][0]['estimatedMinor'], 0)
        with self.assertRaises(ValueError):
            module.minor('-0.01')

    def test_fractional_minor_units_are_not_silently_rounded(self):
        with self.assertRaises(ValueError):
            module.minor('1.001')


if __name__ == '__main__':
    unittest.main()
