import { createApp } from './app.js';
import { createDemoSnapshot } from './data.js';
import { ConsularSafetyFeedService } from './consular-safety.js';
import { createQWeatherAlert, createQWeatherForecast } from './qweather.js';
import { createNationalWeatherForecast } from './national-weather.js';

let snapshot = createDemoSnapshot();
let consularSafetyFeed: ConsularSafetyFeedService | undefined;
if (process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'preview') {
  process.env.SHOWCASE_DEMO_ENABLED = '1';
  consularSafetyFeed = new ConsularSafetyFeedService({ filePath: '/tmp/consular-safety-notices.json', requestDelayMs: 0 });
}

const weatherForecast = createQWeatherForecast();
const weatherAlert = createQWeatherAlert();
const nationalWeatherForecast = weatherForecast && weatherAlert
  ? createNationalWeatherForecast(async code => weatherForecast(code), async code => weatherAlert(code))
  : undefined;
export default createApp({ snapshot, consularSafetyFeed, weatherForecast, nationalWeatherForecast });
