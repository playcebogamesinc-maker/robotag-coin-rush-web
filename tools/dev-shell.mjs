// Turns the Android project into the Coin Rush Dev shell: the app holds no game, it loads the
// GitHub Pages build (whatever was pushed last, from any branch), with shell/offline.html and
// a Retry button when the page can't load. Run before `npx cap sync android`; the Dev APK is
// built with the gradle `dev` build type (own app id ...coinrush.dev, name "Coin Rush Dev").
//
//   node tools/dev-shell.mjs && npx cap sync android && (cd android && ./gradlew assembleDev)
import { readFileSync, writeFileSync } from 'node:fs';

const DEV_URL = 'https://playcebogamesinc-maker.github.io/robotag-coin-rush-web/';
const config = JSON.parse(readFileSync('capacitor.config.json', 'utf8'));
config.webDir = 'shell';
config.server = { url: DEV_URL, errorPath: 'offline.html', cleartext: false };
writeFileSync('capacitor.config.json', JSON.stringify(config, null, 2) + '\n');
console.log(`Dev shell: loads ${DEV_URL}`);
