import { mkdirSync, writeFileSync } from 'node:fs';
import { loadClaimsSnapshot } from '../server/claims-store.js';

const snapshot = await loadClaimsSnapshot();
mkdirSync('data', { recursive: true });
writeFileSync('data/preview-pilot.snapshot.json', JSON.stringify(snapshot));
console.log(`Exported ${snapshot.claims.length} sanitized claims through ${snapshot.dataset?.latestDate}.`);
