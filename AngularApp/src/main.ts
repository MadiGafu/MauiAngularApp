import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';

async function start() {
  if (window.location.hostname === '0.0.0.1') {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '_framework/hybridwebview.js';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Nepodařilo se načíst rozhraní MAUI.'));
      document.head.append(script);
    });
  }
  await bootstrapApplication(App, appConfig);
}

start().catch(error => {
  console.error(error);
  document.querySelector('app-root')!.textContent = 'Rozhraní aplikace se nepodařilo spustit.';
});
