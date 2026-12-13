import { Component, HostListener } from '@angular/core';
import { RouterModule } from '@angular/router';
import { MauiBridgeService } from './services/maui-bridge.service';

@Component({
  selector: 'app-root',
  standalone: true,
  templateUrl: './app.html',
  imports: [RouterModule],
})
export class AppComponent {
  linkError = '';

  constructor(private readonly maui: MauiBridgeService) {}

  @HostListener('document:click', ['$event'])
  @HostListener('document:auxclick', ['$event'])
  async onLinkClick(event: MouseEvent) {
    if (!this.maui.isMaui || event.defaultPrevented || event.button === 2) return;
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(link instanceof HTMLAnchorElement) || !/^https?:$/.test(link.protocol)) return;
    if (link.origin === window.location.origin) return;

    event.preventDefault();
    this.linkError = '';
    try {
      if (await this.maui.openExternal(link.href)) return;
    } catch (error) {
      console.error('Otevření odkazu selhalo.', error);
    }
    this.linkError = 'Odkaz se nepodařilo otevřít v prohlížeči.';
  }
}

export const App = AppComponent;
