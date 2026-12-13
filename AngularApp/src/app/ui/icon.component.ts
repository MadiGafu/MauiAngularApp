import { Component, input } from '@angular/core';

@Component({
  selector: 'app-icon',
  standalone: true,
  template: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      @switch (name()) {
        @case ('plan') { <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15" /> }
        @case ('settings') { <path d="M4 6h7m4 0h5M4 12h3m4 0h9M4 18h11m4 0h1" /><circle cx="13" cy="6" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="18" r="2" /> }
        @case ('tasks') { <rect x="5" y="4" width="14" height="17" rx="2" /><path d="m8 10 1.5 1.5L12 9m2 2h2m-8 5h8" /> }
        @case ('budget') { <rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3 9h18m-6 5h3" /> }
        @case ('back') { <path d="m10 6-6 6 6 6M4 12h16" /> }
        @case ('save') { <path d="M5 4h12l3 3v13H4V5a1 1 0 0 1 1-1Zm3 0v6h8V4M8 20v-6h8v6" /> }
        @case ('search') { <circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.4 15.4 4.4 4.4" /> }
        @case ('calendar') { <rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4m8-4v4M4 10h16m-12 5h2m4 0h2" /> }
        @case ('pin') { <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z" /><circle cx="12" cy="10" r="2.3" /> }
        @case ('plus') { <path d="M12 5v14M5 12h14" /> }
        @case ('edit') { <path d="m15 6 3 3M5 19l4-.8 10-10a2.1 2.1 0 0 0-3-3l-10 10L5 19Z" /> }
        @case ('remove') { <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" /> }
        @case ('route') { <circle cx="6" cy="6" r="2" /><circle cx="18" cy="18" r="2" /><path d="M8 6h8a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h8" /> }
        @case ('sort') { <path d="M8 5v14M4 9l4-4 4 4m4 10V5m-4 10 4 4 4-4" /> }
        @case ('layers') { <path d="m3 8 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5M3 16l9 5 9-5" /> }
        @case ('photo') { <rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="9" r="1.5" /><path d="m4 16 4-3 3 2 4-4 5 5" /> }
        @case ('close') { <path d="m6 6 12 12M6 18 18 6" /> }
        @case ('check') { <path d="m5 12 4 4 10-10" /> }
      }
    </svg>
  `,
  styles: `
    :host { display: inline-flex; flex: none; width: 1.1em; height: 1.1em; vertical-align: middle; }
    svg { width: 100%; height: 100%; }
  `,
})
export class IconComponent {
  readonly name = input.required<string>();
}
