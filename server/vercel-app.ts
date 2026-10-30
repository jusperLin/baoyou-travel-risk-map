import { createApp } from './app.js';
import { createDemoSnapshot } from './data.js';

export default createApp({ snapshot: createDemoSnapshot() });
