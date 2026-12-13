import { createId } from '../models/id';
import { Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import * as L from 'leaflet';
import { Subscription } from 'rxjs';
import { TripStore } from '../store/trip.store';
import { Trip } from '../models/trip';
import { ItineraryPlace, OsmSearchResult, PlacePhoto } from '../models/osm-place';
import { MauiBridgeService } from '../services/maui-bridge.service';
import { OpenStreetMapService } from '../services/openstreetmap.service';
import { MAX_OPTIMIZED_STOPS, OpenRouteService, PlannedRoute, RouteComparison } from '../services/open-route.service';
import { WikipediaService } from '../services/wikipedia.service';
import { PlacePhotoService } from '../services/place-photo.service';
import { IconComponent } from '../ui/icon.component';
import { PlacePhotoComponent } from '../ui/place-photo.component';

interface PlaceDraft {
  id?: string;
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
}

@Component({
  selector: 'trip-editor',
  standalone: true,
  imports: [RouterModule, FormsModule, IconComponent, PlacePhotoComponent],
  templateUrl: './trip-editor.component.html',
})
export class TripEditorComponent implements OnInit, OnDestroy {
  private routeMapElement?: ElementRef<HTMLDivElement>;

  @ViewChild('routeMap')
  set routeMap(element: ElementRef<HTMLDivElement> | undefined) {
    this.routeMapElement = element;
    if (!element) {
      this.map?.remove();
      this.map = undefined;
      this.routeLine = undefined;
      this.closePlaceForm();
      this.cancelDrag();
      return;
    }
    this.initializeMap();
  }

  @ViewChild('placeForm')
  set placeForm(element: ElementRef<HTMLFormElement> | undefined) {
    element?.nativeElement.scrollIntoView({ block: 'nearest' });
  }

  readonly defaultCover = 'trip-cover.svg';
  trip?: Trip;
  readonly tabs = [
    { id: 'plan', label: 'Plán cesty' },
    { id: 'settings', label: 'Nastavení' },
    { id: 'tasks', label: 'Úkoly' },
    { id: 'budget', label: 'Rozpočet' },
  ];
  section = 'plan';
  selectedDay = '';
  tripDays: string[] = [];
  readonly maxOptimizedStops = MAX_OPTIMIZED_STOPS;
  private readonly shortDay = new Intl.DateTimeFormat('cs-CZ', {
    weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC',
  });
  private routeRevision = 0;
  routeComparison?: RouteComparison;
  routeMessage = '';
  isOptimizing = false;
  saveMessage = '';
  mapLayer = 'street';
  placeDraft?: PlaceDraft;
  placeError = '';
  pickingCoordinates = false;
  dropTarget?: string;
  private draggedPlaceId?: string;
  private dragScroll?: number;
  private baseLayer?: L.TileLayer;
  newTask = '';
  placeQuery = '';
  searchResults: OsmSearchResult[] = [];
  searchPhotos = new Map<OsmSearchResult, PlacePhoto>();
  private photoRequest?: Subscription;
  private savedPhotoRequest?: Subscription;
  private checkedPhotoIds = new Set<string>();
  private destroyed = false;
  private readonly placeTypeLabels: Record<string, string> = {
    museum: 'Muzeum', gallery: 'Galerie', castle: 'Hrad nebo zámek', zoo: 'Zoo',
    peak: 'Vrchol', park: 'Park', viewpoint: 'Vyhlídka', monument: 'Památka',
    restaurant: 'Restaurace', hotel: 'Hotel', theatre: 'Divadlo',
  };
  searchMessage = '';
  searchError = '';
  isSearching = false;
  routeSummary?: PlannedRoute;
  routeError = '';
  isCalculatingRoute = false;
  wikiLoadingPlaceId: string | null = null;
  wikiMessages: Record<string, string> = {};
  collapsedWikipediaPlaceIds = new Set<string>();
  isSaving = false;
  storageError = '';
  formError = '';
  imageError = '';
  isChoosingImage = false;

  private map?: L.Map;
  private placeMarkers?: L.LayerGroup;
  private routeLine?: L.GeoJSON;

  get isStoreLoading(): boolean {
    return this.store.loading();
  }

  constructor(
    private route: ActivatedRoute,
    private store: TripStore,
    private database: MauiBridgeService,
    private openStreetMap: OpenStreetMapService,
    private openRoute: OpenRouteService,
    private wikipedia: WikipediaService,
    private placePhotos: PlacePhotoService,
  ) {}

  ngOnInit() {
    if (!this.store.loading()) {
      this.loadTrip();
      return;
    }

    void this.store.ready
      .then(() => this.loadTrip())
      .catch(error => {
        this.storageError = error instanceof Error ? error.message : 'Itineráře se nepodařilo načíst.';
      });
  }

  private loadTrip() {
    const id = this.route.snapshot.paramMap.get('id')!;
    const trip = this.store.byId(id);
    if (trip) {
      this.trip = JSON.parse(JSON.stringify(trip)) as Trip;
      this.trip.description ??= this.trip.notes ?? '';
      this.trip.imageUrl ||= this.defaultCover;
      this.trip.destinations ||= [];
      this.trip.places ||= [];
      this.trip.tasks ||= [];
      this.trip.budget ||= { currency: 'EUR', planned: 0, spent: 0 };
      this.refreshTripDays();
      if (!this.dayPlaceCount('')) {
        this.selectDay(this.tripDays.find(day => this.dayPlaceCount(day) > 0) ?? '');
      }
      this.initializeMap();
    }
  }

  get visiblePlaces(): ItineraryPlace[] {
    return (this.trip?.places ?? []).filter(place => this.dayForPlace(place) === this.selectedDay);
  }

  get selectedDayLabel(): string {
    return this.selectedDay ? this.formatDay(this.selectedDay) : 'Bez termínu';
  }

  formatDay(date: string): string {
    const day = new Date(date + 'T00:00:00Z');
    return Number.isFinite(day.getTime()) ? this.shortDay.format(day) : '';
  }

  dayPlaceCount(day: string): number {
    return (this.trip?.places ?? []).filter(place => this.dayForPlace(place) === day).length;
  }

  private dayForPlace(place: ItineraryPlace): string {
    const date = place.visitDate ?? '';
    return this.trip && date >= this.trip.startDate && date <= this.trip.endDate ? date : '';
  }

  refreshTripDays() {
    if (!this.trip) return;
    const start = Date.parse(this.trip.startDate + 'T00:00:00Z');
    const end = Date.parse(this.trip.endDate + 'T00:00:00Z');
    const days: string[] = [];
    for (let date = start; date <= end; date += 86_400_000) {
      days.push(new Date(date).toISOString().slice(0, 10));
    }
    this.tripDays = days;
    if (!days.includes(this.selectedDay)) this.selectedDay = '';
    this.invalidateRoute();
    this.updateMapMarkers();
  }

  selectDay(date: string) {
    if (date === this.selectedDay) return;
    this.selectedDay = date;
    this.closePlaceForm();
    this.invalidateRoute();
    this.updateMapMarkers();
    this.loadSavedPhotos();
  }

  private loadSavedPhotos() {
    this.savedPhotoRequest?.unsubscribe();
    const places = this.visiblePlaces.filter(place => !place.photo && !this.checkedPhotoIds.has(place.id));
    this.savedPhotoRequest = this.placePhotos.loadSaved(places).subscribe({
      next: photos => {
        for (const [place, photo] of photos) {
          const current = this.trip?.places?.find(item => item.id === place.id);
          if (current && !current.photo) current.photo = photo;
        }
      },
      complete: () => {
        for (const place of places) this.checkedPhotoIds.add(place.id);
      },
    });
  }

  assignPlace(place: ItineraryPlace, date: string) {
    if (!this.trip || (date && !this.tripDays.includes(date)) || this.dayForPlace(place) === date) return;
    const updated = { ...place, visitDate: date || null, visitTime: date ? place.visitTime : null };
    this.trip.places = [...(this.trip.places ?? []).filter(item => item.id !== place.id), updated];
    this.invalidateRoute();
    this.updateMapMarkers();
    this.searchMessage = date ? 'Místo bylo přesunuto na ' + this.formatDay(date) + '.' : 'Místo je bez termínu.';
  }

  setVisitTime(place: ItineraryPlace, time: string) {
    if (!this.trip || !this.dayForPlace(place) || (time && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time))) return;
    place.visitTime = time || null;
    this.invalidateRoute();
  }

  private initializeMap() {
    if (!this.trip || !this.routeMapElement || this.map) return;

    this.map = L.map(this.routeMapElement.nativeElement).setView([49.8, 15.5], 7);
    this.baseLayer = undefined;
    this.changeMapLayer(this.mapLayer);
    this.map.on('click', (event: L.LeafletMouseEvent) => {
      if (!this.pickingCoordinates || !this.placeDraft) return;
      this.placeDraft.latitude = Number(event.latlng.lat.toFixed(6));
      this.placeDraft.longitude = Number(event.latlng.wrap().lng.toFixed(6));
      this.pickingCoordinates = false;
    });
    this.placeMarkers = L.layerGroup().addTo(this.map);
    this.updateMapMarkers();
    this.loadSavedPhotos();
    if (this.routeSummary) this.drawRoute(this.routeSummary);
  }

  useFallbackImage(event: Event) {
    const image = event.currentTarget;
    if (image instanceof HTMLImageElement && !image.src.endsWith(this.defaultCover)) {
      image.src = this.defaultCover;
    }
  }

  async chooseImage(fileInput: HTMLInputElement) {
    this.imageError = '';
    if (!this.trip || this.isChoosingImage) return;

    if (!this.database.isMaui) {
      fileInput.click();
      return;
    }

    this.isChoosingImage = true;
    try {
      const imageUrl = await this.database.pickTripImage();
      if (imageUrl) this.trip.imageUrl = imageUrl;
    } catch (error) {
      this.imageError = error instanceof Error ? error.message : 'Obrázek se nepodařilo načíst.';
    } finally {
      this.isChoosingImage = false;
    }
  }

  async onImageSelected(event: Event) {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) return;
    const file = input.files?.[0];
    input.value = '';
    this.imageError = '';
    if (!file || !this.trip) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      this.imageError = 'Vyberte obrázek ve formátu JPG, PNG nebo WebP.';
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      this.imageError = 'Soubor je příliš velký. Maximální velikost je 20 MB.';
      return;
    }

    this.isChoosingImage = true;
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1200 / bitmap.width, 800 / bitmap.height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Obrázek se nepodařilo zpracovat.');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();

      let blob = await canvasToJpeg(canvas, 0.82);
      if (blob.size > 750 * 1024) blob = await canvasToJpeg(canvas, 0.65);
      if (blob.size > 750 * 1024) {
        throw new Error('Obrázek je příliš velký i po zmenšení. Vyberte menší obrázek.');
      }

      this.trip.imageUrl = await readAsDataUrl(blob);
    } catch (error) {
      console.error('Zpracování obrázku projektu selhalo.', error);
      this.imageError = error instanceof Error ? error.message : 'Obrázek se nepodařilo načíst.';
    } finally {
      this.isChoosingImage = false;
    }
  }

  removeImage() {
    if (this.trip) this.trip.imageUrl = this.defaultCover;
    this.imageError = '';
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.routeRevision++;
    this.photoRequest?.unsubscribe();
    this.savedPhotoRequest?.unsubscribe();
    this.cancelDrag();
    this.map?.remove();
  }


  addTask() {
    const text = this.newTask.trim();
    if (!text || !this.trip) return;
    this.trip.tasks.push({ id: createId(), text, done: false });
    this.newTask = '';
  }

  removeTask(id: string) {
    if (!this.trip) return;
    this.trip.tasks = this.trip.tasks.filter(t => t.id !== id);
  }

  async searchPlaces() {
    const query = this.placeQuery.trim();
    if (this.isSearching) return;
    this.photoRequest?.unsubscribe();
    this.searchPhotos = new Map();
    if (!query) {
      this.searchError = 'Zadejte název nebo adresu místa.';
      this.searchMessage = '';
      this.searchResults = [];
      return;
    }

    this.isSearching = true;
    this.searchError = '';
    this.searchMessage = 'Hledám v OpenStreetMap…';
    this.searchResults = [];

    try {
      const results = await this.openStreetMap.search(query);
      if (this.destroyed) return;
      this.searchResults = results;
      if (this.searchResults.length) {
        this.photoRequest = this.placePhotos.load(this.searchResults).subscribe(photos => {
          this.searchPhotos = photos;
          for (const [result, photo] of photos) {
            const place = this.trip?.places?.find(item =>
              item.osmType === result.osm_type && item.osmId === result.osm_id);
            if (place && !place.photo) place.photo = photo;
          }
        });
      }
      this.searchMessage = this.searchResults.length
        ? `Nalezeno míst: ${this.searchResults.length}.`
        : 'Pro zadaný dotaz nebyla nalezena žádná místa.';
    } catch (error) {
      console.error('Vyhledávání míst v OpenStreetMap selhalo.', error);
      this.searchMessage = '';
      this.searchError = error instanceof Error
        ? error.message
        : 'Vyhledávání míst se nepodařilo dokončit. Zkuste to prosím znovu.';
    } finally {
      this.isSearching = false;
    }
  }

  resultName(result: OsmSearchResult): string {
    return result.namedetails?.['name:cs']?.trim() || result.name?.trim() || result.display_name.split(',')[0];
  }

  resultType(result: OsmSearchResult): string | undefined {
    return this.placeTypeLabels[result.type];
  }

  addPlace(result: OsmSearchResult) {
    if (!this.trip) return;

    const latitude = Number(result.lat);
    const longitude = Number(result.lon);
    if (!result.lat?.trim() || !result.lon?.trim() || !validCoordinates(latitude, longitude)) {
      this.searchError = 'Výsledek nemá platné souřadnice.';
      return;
    }

    const id = `${result.osm_type}/${result.osm_id}`;
    const wikidataId = result.extratags?.wikidata?.trim();
    if (this.trip.places?.some(place => place.id === id || (wikidataId && place.wikidataId === wikidataId))) {
      this.searchMessage = 'Toto místo už v itineráři je.';
      return;
    }

    const wikipediaTag = result.extratags?.wikipedia?.trim();
    const wikipediaPageTitle = wikipediaTag?.match(/^cs:(.+)$/i)?.[1]?.replace(/_/g, ' ').trim();
    const place: ItineraryPlace = {
      id,
      osmType: result.osm_type,
      osmId: result.osm_id,
      name: this.resultName(result),
      category: `${result.category} · ${result.type}`,
      address: result.display_name,
      latitude,
      longitude,
      ...(wikipediaPageTitle ? { wikipediaPageTitle } : {}),
      ...(wikidataId ? { wikidataId } : {}),
      ...(result.wikipedia ? { wikipedia: result.wikipedia } : {}),
      wikimediaFile: this.placePhotos.commonsFile(result),
      photo: this.searchPhotos.get(result),
      visitDate: this.selectedDay || null,
    };

    if (place.wikipedia) this.collapsedWikipediaPlaceIds.add(place.id);
    this.trip.places = [...(this.trip.places ?? []), place];
    this.invalidateRoute();
    this.updateMapMarkers();
    this.searchResults = this.searchResults.filter(item => item !== result);
    this.searchMessage = 'Místo bylo přidáno.';
  }

  removePlace(id: string) {
    if (!this.trip) return;
    if (this.placeDraft?.id === id) this.closePlaceForm();
    this.trip.places = (this.trip.places ?? []).filter(place => place.id !== id);
    this.invalidateRoute();
    this.updateMapMarkers();
    this.searchMessage = 'Místo bylo odebráno.';
  }

  changeMapLayer(layer: string) {
    this.mapLayer = layer;
    if (!this.map) return;
    this.baseLayer?.remove();
    const terrain = layer === 'terrain';
    this.baseLayer = L.tileLayer(
      terrain ? 'https://tile.opentopomap.org/{z}/{x}/{y}.png' : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        maxZoom: 19,
        maxNativeZoom: terrain ? 15 : 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
          + (terrain ? ' · <a href="https://opentopomap.org/about" target="_blank" rel="noopener">OpenTopoMap</a> (CC BY-SA)' : ''),
      },
    ).addTo(this.map);
  }

  addFromMap() {
    this.placeError = '';
    this.placeDraft = { name: '', address: '', latitude: null, longitude: null };
    this.pickingCoordinates = true;
  }

  editPlace(place: ItineraryPlace) {
    this.placeError = '';
    this.pickingCoordinates = false;
    this.placeDraft = { ...place };
    this.map?.closePopup();
  }

  closePlaceForm() {
    this.pickingCoordinates = false;
    this.placeDraft = undefined;
    this.placeError = '';
  }

  savePlace() {
    const draft = this.placeDraft;
    if (!draft || !this.trip) return;

    const { latitude, longitude } = draft;
    if (!draft.name.trim() || latitude === null || longitude === null || !validCoordinates(latitude, longitude)) {
      this.placeError = 'Zadejte název a platné souřadnice místa.';
      return;
    }

    const places = this.trip.places ?? [];
    const place = { name: draft.name.trim(), address: draft.address.trim(), latitude, longitude };
    this.trip.places = draft.id
      ? places.map(item => item.id === draft.id ? { ...item, ...place } : item)
      : [...places, { ...place, id: createId(), category: 'Vlastní místo', visitDate: this.selectedDay || null }];
    this.closePlaceForm();
    this.invalidateRoute();
    this.updateMapMarkers();
  }

  focusPlace(place: ItineraryPlace) {
    this.routeMapElement?.nativeElement.scrollIntoView({ block: 'nearest' });
    this.map?.setView([place.latitude, place.longitude], 15);
    const marker = this.placeMarkers?.getLayers().find(layer =>
      layer instanceof L.Marker && layer.options.title === place.id);
    if (marker instanceof L.Marker) marker.openPopup();
  }

  startDrag(event: PointerEvent, placeId: string) {
    if (event.button !== 0 || this.visiblePlaces.length < 2) return;
    this.draggedPlaceId = placeId;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  dragOver(event: PointerEvent) {
    if (!this.draggedPlaceId) return;
    const showTarget = () => {
      const target = this.placeAtPointer(event);
      this.dropTarget = target === this.draggedPlaceId ? undefined : target;
    };
    showTarget();

    clearInterval(this.dragScroll);
    const speed = event.clientY < 55 ? -18 : event.clientY > window.innerHeight - 55 ? 18 : 0;
    if (speed) {
      this.dragScroll = window.setInterval(() => {
        window.scrollBy(0, speed);
        showTarget();
      }, 25);
    }
  }

  endDrag(event: PointerEvent) {
    const places = this.visiblePlaces;
    if (this.draggedPlaceId) {
      const target = this.placeAtPointer(event);
      this.movePlace(this.draggedPlaceId, places.findIndex(place => place.id === target));
    }
    this.cancelDrag();
  }

  cancelDrag() {
    clearInterval(this.dragScroll);
    this.draggedPlaceId = undefined;
    this.dropTarget = undefined;
  }

  private placeAtPointer(event: PointerEvent) {
    return document.elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-place-id]')?.dataset['placeId'];
  }

  movePlace(id: string, targetIndex: number) {
    const places = this.visiblePlaces;
    const currentIndex = places.findIndex(place => place.id === id);
    if (currentIndex < 0 || currentIndex === targetIndex || targetIndex < 0 || targetIndex >= places.length) return;
    const [place] = places.splice(currentIndex, 1);
    places.splice(targetIndex, 0, place);
    this.replaceVisibleOrder(places);
  }

  private replaceVisibleOrder(reordered: ItineraryPlace[]) {
    if (!this.trip?.places) return;
    let position = 0;
    this.trip.places = this.trip.places.map(place =>
      this.dayForPlace(place) === this.selectedDay ? reordered[position++] : place);
    this.invalidateRoute();
    this.updateMapMarkers(false);
  }

  async loadWikipediaSummary(place: ItineraryPlace) {
    if (!this.trip || this.wikiLoadingPlaceId) return;

    this.wikiLoadingPlaceId = place.id;
    this.wikiMessages[place.id] = '';

    try {
      const currentPlace = this.trip.places?.find(item => item.id === place.id);
      if (!currentPlace) return;

      if (!this.database.isMaui && !currentPlace.wikipediaPageTitle && currentPlace.osmId != null) {
        currentPlace.wikipediaPageTitle =
          await this.openStreetMap.findLinkedCzechWikipediaTitle(currentPlace) ?? undefined;
      }
      const summary = this.database.isMaui
        ? await this.database.findPlaceWikipedia(currentPlace)
        : await this.wikipedia.findSummary(currentPlace.name, currentPlace.wikipediaPageTitle);

      if (summary) {
        currentPlace.wikipedia = summary;
        this.trip.places = [...(this.trip.places ?? [])];
        this.wikiMessages[place.id] = 'Informace byly načteny. Uložte itinerář, aby se zachovaly.';
      } else {
        this.wikiMessages[place.id] = 'Český článek na Wikipedii nebyl nalezen.';
      }
    } catch (error) {
      console.error(`Načtení článku Wikipedie pro místo "${place.name}" selhalo.`, error);
      this.wikiMessages[place.id] = 'Informace z Wikipedie se nepodařilo načíst. Zkontrolujte připojení.';
    } finally {
      this.wikiLoadingPlaceId = null;
    }
  }

  toggleWikipediaSummary(placeId: string) {
    const collapsed = new Set(this.collapsedWikipediaPlaceIds);
    if (collapsed.has(placeId)) {
      collapsed.delete(placeId);
    } else {
      collapsed.add(placeId);
    }
    this.collapsedWikipediaPlaceIds = collapsed;
  }

  async calculateRoute() {
    const places = this.visiblePlaces;
    if (places.length < 2 || this.isCalculatingRoute || this.isOptimizing) return;

    this.invalidateRoute();
    const revision = this.routeRevision;
    this.isCalculatingRoute = true;
    try {
      const route = await this.openRoute.calculate(places);
      if (this.routeRevision !== revision) return;
      this.routeSummary = route;
      this.drawRoute(route);
    } catch (error) {
      if (this.routeRevision !== revision) return;
      console.error('Výpočet trasy pomocí OSRM selhal.', error);
      this.routeError = 'Trasu se nepodařilo vypočítat. Zkontrolujte připojení nebo zkuste jiná místa.';
    } finally {
      if (this.routeRevision === revision) this.isCalculatingRoute = false;
    }
  }

  get canOptimize(): boolean {
    const count = this.visiblePlaces.length;
    return !!this.selectedDay && count >= 2 && count <= this.maxOptimizedStops
      && !this.isCalculatingRoute && !this.isOptimizing;
  }

  async optimizeRoute() {
    if (!this.canOptimize) return;
    const revision = ++this.routeRevision;
    this.routeComparison = undefined;
    this.routeError = '';
    this.routeMessage = '';
    this.isOptimizing = true;

    try {
      const comparison = await this.openRoute.optimize(this.visiblePlaces);
      if (this.routeRevision !== revision) return;
      this.routeComparison = comparison;
    } catch (error) {
      if (this.routeRevision !== revision) return;
      console.error('Optimalizace trasy selhala.', error);
      this.routeError = 'Pořadí se nepodařilo optimalizovat. Zkontrolujte připojení nebo zkuste jiná místa.';
    } finally {
      if (this.routeRevision === revision) this.isOptimizing = false;
    }
  }

  applyRouteOrder() {
    const comparison = this.routeComparison;
    if (!comparison?.canApply) return;
    this.replaceVisibleOrder(comparison.after.places);
    this.saveMessage = '';
    const duration = this.formatComparisonDuration(comparison.after.durationSeconds);
    this.routeMessage = `Pořadí bylo změněno. Nová doba jízdy: ${duration}. Změnu uložíte tlačítkem Uložit itinerář.`;
  }

  openStreetMapUrl(place: ItineraryPlace): string | null {
    return place.osmId && /^(node|way|relation)$/.test(place.osmType ?? '')
      ? 'https://www.openstreetmap.org/' + place.osmType + '/' + place.osmId : null;
  }

  formatDistance(distanceMeters: number): string {
    return distanceMeters >= 1000
      ? `${(distanceMeters / 1000).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} km`
      : `${Math.round(distanceMeters)} m`;
  }

  formatDuration(durationSeconds: number): string {
    const minutes = Math.round(durationSeconds / 60);
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    return hours ? `${hours} h ${remainingMinutes} min` : `${remainingMinutes} min`;
  }

  formatComparisonDuration(durationSeconds: number | null): string {
    if (durationSeconds === null) return 'Trasa nenalezena';
    if (durationSeconds < 1) {
      return `${durationSeconds.toLocaleString('cs-CZ', { maximumFractionDigits: 2 })} s`;
    }
    const total = Math.round(durationSeconds);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total / 60) % 60;
    const seconds = total % 60;
    const parts: string[] = [];
    if (hours) parts.push(`${hours} h`);
    if (minutes) parts.push(`${minutes} min`);
    if (seconds) parts.push(`${seconds} s`);
    return parts.join(' ');
  }

  private updateMapMarkers(fitMap = true) {
    if (!this.map || !this.placeMarkers || !this.trip) return;

    this.placeMarkers.clearLayers();
    const places = this.visiblePlaces;
    places.forEach((place, index) => {
      L.marker([place.latitude, place.longitude], {
        title: place.id,
        alt: place.name,
        icon: L.divIcon({
          className: 'itinerary-map-marker',
          html: `<span>${index + 1}</span>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
      })
        .bindPopup(() => this.placePopup(place))
        .addTo(this.placeMarkers!);
    });

    if (!fitMap) return;
    if (places.length > 1) {
      this.map.fitBounds(
        L.latLngBounds(places.map(place => [place.latitude, place.longitude])),
        { padding: [24, 24], maxZoom: 15 },
      );
    } else if (places.length === 1) {
      this.map.setView([places[0].latitude, places[0].longitude], 14);
    } else {
      this.map.setView([49.8, 15.5], 7);
    }
  }

  private drawRoute(route: PlannedRoute) {
    if (!this.map) return;
    this.clearRouteLine();
    const geometry: GeoJSON.LineString = {
      type: 'LineString',
      coordinates: route.coordinates,
    };
    this.routeLine = L.geoJSON(geometry, {
      style: { color: '#1769aa', weight: 5, opacity: 0.8 },
    }).addTo(this.map);
    this.map.fitBounds(this.routeLine.getBounds(), { padding: [24, 24] });
  }

  private invalidateRoute() {
    this.routeRevision++;
    this.isCalculatingRoute = false;
    this.isOptimizing = false;
    this.routeComparison = undefined;
    this.routeSummary = undefined;
    this.routeError = '';
    this.routeMessage = '';
    this.clearRouteLine();
  }

  private clearRouteLine() {
    if (this.routeLine) {
      this.map?.removeLayer(this.routeLine);
      this.routeLine = undefined;
    }
  }

  private placePopup(place: ItineraryPlace) {
    const popup = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = place.name;
    const actions = document.createElement('div');
    actions.className = 'place-actions';
    const edit = document.createElement('button');
    edit.textContent = 'Upravit';
    edit.onclick = () => this.editPlace(place);
    const remove = document.createElement('button');
    remove.textContent = 'Odebrat';
    remove.onclick = () => this.removePlace(place.id);
    actions.append(edit, remove);
    popup.append(name, actions);
    return popup;
  }

  async save() {
    if (!this.trip || this.isSaving) return;
    this.saveMessage = '';
    const title = this.trip.title.trim();
    const description = this.trip.description?.trim() ?? '';
    if (!title) {
      this.formError = 'Zadejte název projektu.';
      return;
    }
    if (!description) {
      this.formError = 'Doplňte krátký popis projektu.';
      return;
    }
    if (!this.trip.startDate || !this.trip.endDate || this.trip.endDate < this.trip.startDate) {
      this.formError = 'Zkontrolujte datum od a datum do.';
      return;
    }
    const imageUrl = this.trip.imageUrl?.trim();
    const validImageUrl = /^https?:\/\/\S+$/i.test(imageUrl ?? '');
    const validLocalImage = /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(imageUrl ?? '');
    if (imageUrl && imageUrl !== this.defaultCover && !validImageUrl && !validLocalImage) {
      this.formError = 'Vyberte platný obrázek nebo zadejte adresu začínající na http:// či https://.';
      return;
    }

    this.isSaving = true;
    this.storageError = '';
    this.formError = '';
    try {
      this.trip.title = title;
      this.trip.description = description;
      this.trip.imageUrl = imageUrl || this.defaultCover;
      const savedTrip = JSON.parse(JSON.stringify(this.trip)) as Trip;
      const currentPlaces = this.trip.places;
      const revision = this.routeRevision;
      savedTrip.places = savedTrip.places?.map(place => this.dayForPlace(place) ? place
        : { ...place, visitDate: null, visitTime: null });
      await this.store.upsert(savedTrip);
      if (this.trip.places === currentPlaces && this.routeRevision === revision) {
        for (const place of currentPlaces ?? []) {
          if (!this.dayForPlace(place)) {
            place.visitDate = null;
            place.visitTime = null;
          }
        }
      }
      this.saveMessage = 'Itinerář byl uložen.';
      if (this.routeRevision === revision) this.routeMessage = '';
    } catch (error) {
      this.storageError = error instanceof Error ? error.message : 'Projekt se nepodařilo uložit.';
    } finally {
      this.isSaving = false;
    }
  }
}

function validCoordinates(latitude: number, longitude: number): boolean {
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('Obrázek se nepodařilo zpracovat.')),
      'image/jpeg',
      quality,
    );
  });
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Obrázek se nepodařilo načíst.'));
    };
    reader.onerror = () => reject(new Error('Obrázek se nepodařilo načíst.'));
    reader.readAsDataURL(blob);
  });
}
