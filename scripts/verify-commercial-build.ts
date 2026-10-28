import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const assetsDirectory = path.resolve('dist/assets');
const applicationScripts = readdirSync(assetsDirectory)
  .filter(file => file.endsWith('.js') && !file.startsWith('map-engine-'))
  .map(file => ({ file, content: readFileSync(path.join(assetsDirectory, file), 'utf8') }));
const forbidden = ['虚拟天气', '虚拟预警', '未来 7 天天气', 'risk/claims'];
const failures = applicationScripts.flatMap(({ file, content }) => forbidden
  .filter(value => content.includes(value))
  .map(value => `${file}: ${value}`));

if (failures.length) throw new Error(`商业版构建包含不应发布的演示功能或案件明细接口：\n${failures.join('\n')}`);
console.log('商业版构建检查通过：未包含天气/预警演示文案或案件明细 API。');
