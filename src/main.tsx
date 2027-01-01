import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800-italic.css';
import { createRoot } from 'react-dom/client';
import { registerTileCache } from './geo/tileCache.ts';
import { setRecording } from './devices/btrace.ts';
import { loadSettings } from './sim/storage.ts';
import { isIosApp } from './native/host.ts';
import { watchProblems } from './problems.ts';
import { App } from './ui/App.tsx';
import './ui/styles.css';
import './ui/touch.css';

watchProblems();
void registerTileCache();
// before anything can connect: a trace that starts after the trainer is paired misses the handshake, the part to study
setRecording(loadSettings().recordBluetooth);
const render = () => createRoot(document.getElementById('root')!).render(<App />);
// the iOS app patches navigator.bluetooth before anything asks for it
if (isIosApp()) void import('./native/ios.ts').then((ios) => ios.installIos()).catch((e: unknown) => console.error(e)).finally(render);
else render();
