import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { UpdateBar } from './components/UpdateBar';
import { DailyBackupBar } from './components/DailyBackupBar';
import { startCloud } from './cloud/cloud';
import './styles.css';
import { startTextSize } from './textSize';
import { convertOldFiles, sweepFiles } from './mediaStore';
import { withoutSync } from './cloud/sync';

startCloud();
// iPhone/iPad: move photos saved the old way into the safer table (once), then tidy up files left by deletes.
void convertOldFiles(withoutSync)
  .then(() => sweepFiles())
  .catch((e) => console.warn('Could not tidy stored files', e));
startTextSize();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <UpdateBar />
    <DailyBackupBar />
  </StrictMode>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
