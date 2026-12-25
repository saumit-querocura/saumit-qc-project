import { createRoot } from 'react-dom/client';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource-variable/bricolage-grotesque/index.css';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import '@fontsource/lora/500.css';
import '@fontsource/lora/700.css';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import { applyEase } from './ease.js';
import { applyInitialAppearance } from './appearance.js';
import { isWindowsFoldlingDesktop } from './components/foldling-surface.js';
import { trackPhoneViewport } from './phone-viewport.js';

applyEase(); // before anything is drawn
applyInitialAppearance();
trackPhoneViewport();
document.documentElement.toggleAttribute('data-windows-foldlings', isWindowsFoldlingDesktop());
import './styles.css';
import './workspace-design.css';
import './workspace-finesse.css';
import './phone-workspace.css';
import './phone-arrival.css';
import './phone-editorial.css';
import './phone-board.css';
import './phone-play.css';
import './windows-foldlings.css';
import './phone-task-detail.css';
import './workspace-finish.css';
import './workspace-calm.css';
import './work-records.css';
import './board-ledger.css';
import './chat-studio.css';
import './workspace-audit-fixes.css';
import './workspace-premium.css'; // the premium refinements
import './workspace-cinema.css'; // corners, gradients and motion
import './workspace-glow.css'; // moving light in the sidebar and task panel
import './workspace-motion.css'; // moving between sections, and small finishing touches
import './task-aurora.css'; // moving light in the theme's colours: the task panel and phone menus
import './workspace-luxe.css'; // the premium finish: depth, grain, type and hairlines (desktop)
import './ui-touch.css'; // a ring of light where a button is pressed, a glow that follows the pointer over panels
import './workspace-soft.css'; // a softer page: light in the team's colour, gentle cards, friendlier help notes
import './experience-polish.css'; // finishing touches from the Dec 15 screen review: empty columns, quiet scrollbars, loading sheen
import './workspace-paper.css'; // one look for every screen: warm paper, one headline font, one set of corners and shadows
import './auth-fancy.css'; // last: the sign-in stage
import { startI18n } from './i18n.js';
import { StoreProvider } from './store.jsx';
import App from './App.jsx';
import ReminderAlarm from './components/ReminderAlarm.jsx';
import StudentVerificationLayer from './components/StudentVerification.jsx';
import { startAndroidTouches } from './android-notifications.js';
import { installUiTouch } from './ui-touch.js';

installUiTouch();

createRoot(document.getElementById('root')).render(
  <StoreProvider>
    <App />
    <ReminderAlarm />
    <StudentVerificationLayer />
  </StoreProvider>
);
startI18n();

// Keep the app itself on this device so it opens without internet (web and installed app)
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !window.qcDesktop) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

startAndroidTouches();
