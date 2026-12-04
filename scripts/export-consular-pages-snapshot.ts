import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ConsularSafetyFeedService } from '../server/consular-safety.js';
import { projectConsularPublicSnapshot } from '../server/consular-public-snapshot.js';

const output = path.resolve('functions/data/consular-safety-snapshot.json');
const feed = new ConsularSafetyFeedService().getSnapshot();
const snapshot = projectConsularPublicSnapshot(feed);
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ output, bytes: Buffer.byteLength(JSON.stringify(snapshot)), publishedCount: feed.publishedCount, sourceCount: feed.sourceCount, lastSuccessAt: feed.lastSuccessAt }));
