import { Component, effect, signal } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { IconComponent } from '../ui/icon.component';
import { PlacePhotoComponent } from '../ui/place-photo.component';
import { ItineraryPlace, PlacePhoto } from '../models/osm-place';
import { DEFAULT_TRIP_COVER, firstTripPlace, tripDisplayTitle } from '../models/trip';
import { PlacePhotoService } from '../services/place-photo.service';
import { TripStore } from '../store/trip.store';

@Component({
  selector: 'trip-list',
  standalone: true,
  imports: [RouterModule, IconComponent, PlacePhotoComponent],
  template: `
    <section class="projects-page">
      <header class="projects-header">
        <div>
          <h1>Moje cesty</h1>
        </div>
        <button class="primary-button with-icon" (click)="create()" [disabled]="store.loading() || isCreating">
          <app-icon name="plus" /> {{ isCreating ? 'Vytvářím…' : 'Nová cesta' }}
        </button>
      </header>

      @if (storageError || store.error()) {
        <p role="alert" class="project-error">{{ storageError || store.error() }}</p>
      }
      @if (store.loading()) {
        <p role="status">Načítám projekty…</p>
      } @else if (store.hasTrips()) {
        <div class="project-grid">
          @for (trip of store.trips(); track trip.id) {
            @let firstPlace = firstPlaceIn(trip);
            @let title = titleOf(trip);
            <article class="project-card">
              <app-place-photo class="project-card-photo" [photo]="coverOf(firstPlace)"
                [placeName]="firstPlace?.name ?? title" [fallbackSrc]="defaultCover" />
              <div class="project-card-content">
                <h2>{{ title }}</h2>
                <p class="project-dates">
                  {{ formatDate(trip.startDate) }} – {{ formatDate(trip.endDate) }}
                </p>
                <p class="project-description">
                  {{ trip.description || 'Krátký popis zatím nebyl přidán.' }}
                </p>
                <div class="project-actions">
                  <a class="primary-button with-icon" [routerLink]="['/trip', trip.id]"><app-icon name="plan" /> Otevřít plán</a>
                  <button
                    class="secondary-button with-icon quiet-danger"
                    (click)="del(trip.id)"
                    [disabled]="store.loading()"
                    [attr.aria-label]="'Odstranit projekt ' + title"
                  ><app-icon name="remove" /> Odstranit</button>
                </div>
              </div>
            </article>
          }
        </div>
      } @else {
        <div class="projects-empty">
          <div class="empty-illustration" aria-hidden="true"><app-icon name="plan" /></div>
          <h2>Začněte plánovat svou další cestu</h2>
          <p>Založte projekt a přidejte termín, popis i místa, která chcete navštívit.</p>
          <button class="primary-button with-icon" (click)="create()" [disabled]="isCreating">
            <app-icon name="plus" /> {{ isCreating ? 'Vytvářím…' : 'Vytvořit první projekt' }}
          </button>
        </div>
      }
    </section>
  `,
})
export class TripListComponent {
  readonly defaultCover = DEFAULT_TRIP_COVER;
  readonly firstPlaceIn = firstTripPlace;
  readonly titleOf = tripDisplayTitle;
  private readonly loadedCovers = signal(new Map<ItineraryPlace, PlacePhoto>());
  storageError = '';
  isCreating = false;

  constructor(public store: TripStore, private router: Router, private placePhotos: PlacePhotoService) {
    effect(onCleanup => {
      const missing = this.store.trips().flatMap(trip => {
        const first = firstTripPlace(trip);
        return first && !first.photo ? [first] : [];
      });
      this.loadedCovers.set(new Map());
      const request = this.placePhotos.loadSaved(missing).subscribe(photos => {
        this.loadedCovers.update(covers => new Map([...covers, ...photos]));
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  coverOf(place?: ItineraryPlace): PlacePhoto | null | undefined {
    return place && (place.photo ?? this.loadedCovers().get(place));
  }

  async create() {
    if (this.isCreating) return;
    this.isCreating = true;
    try {
      const trip = await this.store.addEmpty();
      const navigated = await this.router.navigate(['/trip', trip.id]);
      if (!navigated) throw new Error('Editor projektu se nepodařilo otevřít.');
    } catch (error) {
      this.storageError = error instanceof Error ? error.message : 'Projekt se nepodařilo vytvořit.';
    } finally {
      this.isCreating = false;
    }
  }

  async del(id: string) {
    try {
      await this.store.remove(id);
      this.storageError = '';
    } catch (error) {
      this.storageError = error instanceof Error ? error.message : 'Projekt se nepodařilo odstranit.';
    }
  }

  formatDate(value: string): string {
    const [year, month, day] = value.split('-').map(Number);
    if (!year || !month || !day) return value;
    return new Date(year, month - 1, day).toLocaleDateString('cs-CZ');
  }
}
