import { Component, input, signal } from '@angular/core';
import { PlacePhoto } from '../models/osm-place';
import { IconComponent } from './icon.component';

@Component({
  selector: 'app-place-photo',
  standalone: true,
  imports: [IconComponent],
  template: `
    @let image = photo();
    <figure class="place-photo">
      @if (image && image.url !== failedUrl()) {
        <a class="photo-frame" [href]="image.source" target="_blank" rel="noopener noreferrer"
           [attr.aria-label]="'Zdroj fotografie: ' + placeName()">
          <img [src]="image.url" alt="" width="96" height="82" loading="lazy" decoding="async"
               (error)="failedUrl.set(image.url)" />
        </a>
        <figcaption>
          @if (image.author) { <span>{{ image.author }}</span> }
          <a [href]="image.licenseUrl || image.source" target="_blank" rel="noopener noreferrer">
            {{ image.license }}
          </a>
        </figcaption>
      } @else if (fallbackSrc(); as fallback) {
        <img class="project-cover" [src]="fallback" alt="" loading="lazy" />
      } @else {
        <div class="photo-frame photo-placeholder" aria-hidden="true"><app-icon name="pin" /></div>
      }
    </figure>
  `,
})
export class PlacePhotoComponent {
  readonly photo = input<PlacePhoto | null>();
  readonly placeName = input.required<string>();
  readonly fallbackSrc = input<string>();
  readonly failedUrl = signal<string | null>(null);
}
