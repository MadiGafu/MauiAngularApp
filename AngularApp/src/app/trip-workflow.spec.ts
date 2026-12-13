import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { LocationStrategy } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { IndexFileHashLocationStrategy } from './app-location.strategy';
import { routes } from './app.routes';
import { TripEditorComponent } from './pages/trip-editor.component';
import { TripListComponent } from './pages/trip-list.component';
import { MauiBridgeService } from './services/maui-bridge.service';
import { OpenStreetMapService } from './services/openstreetmap.service';
import { OpenRouteService, PlannedRoute } from './services/open-route.service';
import { WikipediaService } from './services/wikipedia.service';
import { TripStore } from './store/trip.store';

describe('Itinerary workflow', () => {
  const storageKey = 'itinerary.trips.v1';

  beforeEach(async () => {
    localStorage.removeItem(storageKey);
    await TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: LocationStrategy, useClass: IndexFileHashLocationStrategy },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    delete window.__IS_MAUI_WEBVIEW__;
    localStorage.removeItem(storageKey);
    TestBed.resetTestingModule();
  });

  it('creates a new itinerary from the list and navigates to its editor', async () => {
    const harness = await RouterTestingHarness.create();
    const list = await harness.navigateByUrl('/', TripListComponent);
    await list.store.ready;

    await list.create();

    expect(TestBed.inject(Router).url).toMatch(/^\/trip\/.+/);
    expect(list.store.trips().length).toBe(1);
  });

  it('uses the first scheduled place for the automatic title and cover after saving', async () => {
    const store = TestBed.inject(TripStore);
    const trip = await store.addEmpty();
    const firstDay = '2026-12-19';
    const secondDay = '2026-12-20';
    const colorImage = (color: string) => 'data:image/svg+xml,' + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="${color}"/></svg>`,
    );
    const red = colorImage('red');
    const green = colorImage('green');
    await store.upsert({ ...trip, startDate: firstDay, endDate: secondDay, places: [
      { id: 'later', name: 'Zoo Praha', category: '', address: '', latitude: 50, longitude: 14,
        visitDate: secondDay, photo: { url: red, author: 'Autor', source: 'https://example.test/red', license: 'CC BY 4.0' } },
      { id: 'earlier', name: 'Národní muzeum', category: '', address: '', latitude: 50, longitude: 15,
        visitDate: firstDay, photo: { url: green, author: 'Autor', source: 'https://example.test/green', license: 'CC BY 4.0' } },
    ] });
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Itinerář do Národní muzeum');

    editor.assignPlace(editor.visiblePlaces[0], secondDay);
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Itinerář do Zoo Praha');
    await editor.save();
    await harness.navigateByUrl('/', TripListComponent);
    const page = harness.routeNativeElement!;
    expect(page.querySelector('.project-card h2')?.textContent).toBe('Itinerář do Zoo Praha');
    expect(page.querySelector('.project-card-photo img')?.getAttribute('src')).toBe(red);
    expect(page.querySelector('.project-card-photo figcaption')?.textContent).toContain('CC BY 4.0');

    const reopened = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    reopened.trip!.title = 'Víkend v Praze';
    reopened.movePlace('earlier', 0);
    await reopened.save();
    await harness.navigateByUrl('/', TripListComponent);
    expect(harness.routeNativeElement?.querySelector('.project-card h2')?.textContent).toBe('Víkend v Praze');
    expect(harness.routeNativeElement?.querySelector('.project-card-photo img')?.getAttribute('src')).toBe(green);
  });

  it('keeps the same OSM place in separate itinerary records', async () => {
    const store = TestBed.inject(TripStore);
    const firstTrip = await store.addEmpty();
    const secondTrip = await store.addEmpty();
    const samePlace = {
      id: 'node/98765',
      osmType: 'node',
      osmId: 98765,
      name: 'Pražský hrad',
      category: 'tourism · castle',
      address: 'Pražský hrad, Praha, Česko',
      latitude: 50.091,
      longitude: 14.401,
    };

    await store.upsert({ ...firstTrip, places: [samePlace] });
    await store.upsert({ ...secondTrip, places: [samePlace] });

    expect(store.byId(firstTrip.id)?.places?.[0].id).toBe('node/98765');
    expect(store.byId(secondTrip.id)?.places?.[0].id).toBe('node/98765');
    const savedTrips = JSON.parse(localStorage.getItem(storageKey)!) as Array<{
      id: string;
      places: { id: string }[];
    }>;
    expect(savedTrips.filter(item => item.places.some(place => place.id === 'node/98765')).length)
      .toBe(2);
  });

  it('initializes Leaflet when a saved itinerary loads after the map view', async () => {
    const trip = {
      id: 'delayed-trip',
      title: 'Uložená cesta',
      startDate: '2026-11-03',
      endDate: '2026-11-04',
      destinations: [],
      places: [],
      tasks: [],
      budget: { currency: 'EUR', planned: 0, spent: 0 },
    };
    let resolveReady!: () => void;
    const ready = new Promise<void>(resolve => { resolveReady = resolve; });
    const delayedStore = {
      loading: signal(true),
      ready,
      byId: jasmine.createSpy('byId').and.returnValue(trip),
    };
    TestBed.overrideProvider(TripStore, { useValue: delayedStore });

    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    harness.fixture.detectChanges();
    expect(harness.routeNativeElement?.querySelector('.leaflet-container')).toBeNull();

    resolveReady();
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();

    expect(harness.routeNativeElement?.querySelector('.leaflet-container')).not.toBeNull();
  });

  it('routes place and Wikipedia searches through the MAUI bridge in the desktop app', async () => {
    window.__IS_MAUI_WEBVIEW__ = true;
    const bridge = TestBed.inject(MauiBridgeService);
    const place = {
      osm_type: 'node',
      osm_id: 98765,
      name: 'Pražský hrad',
      category: 'tourism',
      type: 'castle',
      display_name: 'Pražský hrad, Praha',
      lat: '50.091',
      lon: '14.401',
    };
    spyOn(bridge, 'searchPlaces').and.resolveTo([place]);
    spyOn(bridge, 'findWikipediaSummary').and.resolveTo({
      title: 'Pražský hrad',
      extract: 'Historický hrad.',
      url: 'https://cs.wikipedia.org/wiki/Pra%C5%BEsk%C3%BD_hrad',
    });

    const osm = TestBed.inject(OpenStreetMapService);
    expect(await osm.search('Pražský hrad')).toEqual([place]);
    expect(bridge.searchPlaces).toHaveBeenCalledWith('Pražský hrad');

    const summary = await TestBed.inject(WikipediaService).findSummary('Pražský hrad');
    expect(summary?.title).toBe('Pražský hrad');
    expect(bridge.findWikipediaSummary).toHaveBeenCalledWith('Pražský hrad', undefined);
  });

  it('shows search progress and a specific error while place search is unavailable', async () => {
    const store = TestBed.inject(TripStore);
    const trip = await store.addEmpty();
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    const places = TestBed.inject(OpenStreetMapService);
    spyOn(console, 'error');
    let rejectSearch!: (error: Error) => void;
    spyOn(places, 'search').and.returnValue(
      new Promise((_resolve, reject) => { rejectSearch = reject; }),
    );
    editor.placeQuery = 'hrad';
    const search = editor.searchPlaces();

    expect(editor.isSearching).toBeTrue();
    expect(editor.searchMessage).toContain('Hledám v OpenStreetMap');

    rejectSearch(new Error('Vyhledávání míst je momentálně přetížené. Zkuste to prosím za chvíli.'));
    await search;

    expect(editor.isSearching).toBeFalse();
    expect(editor.searchMessage).toBe('');
    expect(editor.searchError).toContain('přetížené');
  });

  it('shows a Wikimedia photo beside the matching result and keeps a result with no photo', async () => {
    const store = TestBed.inject(TripStore);
    const trip = await store.addEmpty();
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    const http = TestBed.inject(HttpTestingController);
    editor.placeQuery = 'muzeum Praha';
    const pending = editor.searchPlaces();
    const place = { osm_type: 'node', category: 'tourism', type: 'museum', lat: '50.08', lon: '14.4' };
    http.expectOne(request => request.url.includes('nominatim.openstreetmap.org/search')).flush([
      { ...place, osm_id: 1, name: 'Národní muzeum', display_name: 'Národní muzeum, Praha',
        extratags: { wikidata: 'Q123' } },
      { ...place, osm_id: 2, name: 'Malé muzeum', display_name: 'Malé muzeum, Praha' },
    ]);
    await pending;
    harness.fixture.detectChanges();
    expect(harness.routeNativeElement!.querySelectorAll('.photo-placeholder').length).toBe(2);

    http.expectOne(request => request.url.includes('www.wikidata.org/w/api.php') &&
      request.params.get('ids') === 'Q123').flush({ entities: { Q123: { claims: {
        P18: [{ rank: 'normal', mainsnak: { datavalue: { value: 'National Museum.jpg' } } }],
      } } } });
    const url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a0/National_Museum.jpg/240px-National_Museum.jpg';
    http.expectOne(request => request.url.includes('commons.wikimedia.org/w/api.php') &&
      request.params.get('titles') === 'File:National Museum.jpg').flush({ query: { pages: [{
        title: 'File:National Museum.jpg', imageinfo: [{ thumburl: url, extmetadata: {
          Artist: { value: '<a href="https://commons.wikimedia.org/">Author A</a>' },
          LicenseShortName: { value: 'CC BY-SA 4.0' },
          LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0/' },
        } }],
      }] } });
    harness.fixture.detectChanges();

    const cards = harness.routeNativeElement!.querySelectorAll('.search-result-card');
    expect(cards[0].querySelector('img')?.getAttribute('src')).toBe(url);
    expect(cards[0].querySelector('figcaption')?.textContent).toContain('Author A');
    expect(cards[0].querySelector('figcaption a')?.getAttribute('href'))
      .toBe('https://creativecommons.org/licenses/by-sa/4.0/');
    expect(cards[1].querySelector('.photo-placeholder')).not.toBeNull();
    cards[0].querySelector('img')!.dispatchEvent(new Event('error'));
    harness.fixture.detectChanges();
    expect(cards[0].querySelector('.photo-placeholder')).not.toBeNull();

    editor.addPlace(editor.searchResults[0]);
    harness.fixture.detectChanges();
    expect(harness.routeNativeElement!.querySelector('.plan-stop-card img')?.getAttribute('src')).toBe(url);
    await editor.save();
    await harness.navigateByUrl('/', TripListComponent);
    const reopened = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    expect(reopened.trip?.places?.[0].photo?.url).toBe(url);
    expect(harness.routeNativeElement!.querySelector('.plan-stop-card figcaption')?.textContent)
      .toContain('Author A');
    http.verify();
  });

  it('creates, saves, reloads, and deletes an itinerary', async () => {
    const harness = await RouterTestingHarness.create();
    const list = await harness.navigateByUrl('/', TripListComponent);
    await list.store.ready;
    harness.fixture.detectChanges();
    expect(list.store.hasTrips()).toBeFalse();
    expect(harness.routeNativeElement?.textContent).toContain('Začněte plánovat svou další cestu');

    const trip = await list.store.addEmpty();
    const tripId = trip.id;
    const editor = await harness.navigateByUrl(`/trip/${tripId}`, TripEditorComponent);
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    const editorElement = harness.routeNativeElement!;

    expect(editor.trip?.id).toBe(tripId);
    expect(editorElement.textContent).not.toContain('Destinace (oddělené čárkou)');
    editor.section = 'settings';
    harness.fixture.detectChanges();
    expect(editorElement.querySelector('input[type="file"], input[type="date"]')).toBeNull();
    const pagePath = document.location.pathname;
    const indexPath = pagePath.endsWith('/index.html')
      ? pagePath
      : `${pagePath.replace(/\/$/, '')}/index.html`;
    expect(TestBed.inject(LocationStrategy).prepareExternalUrl(`/trip/${tripId}`))
      .toBe(`${indexPath}#/trip/${tripId}`);
    const setValue = (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const titleInput = editorElement.querySelector<HTMLInputElement>('label input')!;
    const descriptionInput = Array.from(editorElement.querySelectorAll('label'))
      .find(label => label.textContent?.includes('Krátký popis'))!
      .querySelector<HTMLTextAreaElement>('textarea')!;
    const notesInput = Array.from(editorElement.querySelectorAll('label'))
      .find(label => label.textContent?.includes('Poznámky'))!
      .querySelector<HTMLTextAreaElement>('textarea')!;
    setValue(titleInput, 'Víkend v Praze');
    setValue(descriptionInput, 'Historické památky a dobré jídlo.');
    editor.trip!.imageUrl = 'https://example.test/prague.jpg';
    setValue(notesInput, 'Navštívit historické centrum');

    editor.section = 'tasks';
    harness.fixture.detectChanges();
    setValue(editorElement.querySelector<HTMLInputElement>('input[placeholder="Nový úkol"]')!, 'Rezervovat vlak');
    Array.from(editorElement.querySelectorAll('button'))
      .find(button => button.textContent?.trim() === 'Přidat')!.click();

    editor.section = 'budget';
    harness.fixture.detectChanges();
    setValue(editorElement.querySelector<HTMLInputElement>('input[type="number"]')!, '250');

    editor.section = 'plan';
    harness.fixture.detectChanges();
    await harness.fixture.whenStable();
    const http = TestBed.inject(HttpTestingController);
    const placeSearchInput = editorElement.querySelector<HTMLInputElement>('#place-search')!;
    const searchButton = editorElement.querySelector<HTMLButtonElement>('.place-search button')!;
    searchButton.click();
    harness.fixture.detectChanges();
    expect(editorElement.querySelector('[role="alert"]')?.textContent)
      .toContain('Zadejte název nebo adresu místa');
    setValue(placeSearchInput, 'Pražský hrad');
    harness.fixture.detectChanges();

    searchButton.click();
    const searchRequest = http.expectOne(request =>
      request.url === 'https://nominatim.openstreetmap.org/search' &&
      request.params.get('q') === 'Pražský hrad' &&
      request.params.get('format') === 'jsonv2' &&
      request.params.get('extratags') === '1' &&
      request.params.get('namedetails') === '1' &&
      !request.params.has('viewbox') && !request.params.has('featuretype'),
    );
    searchRequest.flush([
      {
        osm_type: 'node',
        osm_id: 123,
        name: 'Staroměstská radnice',
        category: 'tourism',
        type: 'museum',
        display_name: 'Staroměstská radnice, Praha, Česko',
        lat: '50.087',
        lon: '14.421',
      },
      {
        osm_type: 'node',
        osm_id: 456,
        name: 'Pražský hrad',
        category: 'tourism',
        type: 'castle',
        display_name: 'Pražský hrad, Praha, Česko',
        lat: '50.091',
        lon: '14.401',
        extratags: { wikipedia: 'cs:Pražský_hrad' },
      },
    ]);
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    http.expectOne(request => request.url === 'https://cs.wikipedia.org/w/api.php' &&
      request.params.get('prop') === 'pageimages').flush({ query: { pages: [{ title: 'Pražský hrad' }] } });
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    const addPlaceButtons = Array.from(editorElement.querySelectorAll('button'))
      .filter(button => button.textContent?.trim() === 'Přidat do itineráře');
    expect(editorElement.textContent).toContain('Staroměstská radnice');
    expect(addPlaceButtons.length).toBe(2);
    addPlaceButtons[0].click();
    addPlaceButtons[1].click();
    harness.fixture.detectChanges();

    const castlePosition =
      editorElement.querySelector<HTMLSelectElement>('[aria-label="Pořadí: Pražský hrad"]')!;
    castlePosition.selectedIndex = 0;
    castlePosition.dispatchEvent(new Event('change'));
    harness.fixture.detectChanges();
    expect(editor.trip?.places?.map(place => place.name)).toEqual([
      'Pražský hrad',
      'Staroměstská radnice',
    ]);

    const wikipediaButton = Array.from(editorElement.querySelectorAll('button'))
      .find(button => button.textContent?.includes('Informace z Wikipedie'))!;
    wikipediaButton.click();
    const wikipediaRequest = http.expectOne(request =>
      request.url === 'https://cs.wikipedia.org/w/api.php' &&
      request.params.get('titles') === 'Pražský hrad' &&
      request.params.get('prop') === 'extracts|info|pageprops',
    );
    wikipediaRequest.flush({
      query: {
        pages: {
          '6728': {
            title: 'Pražský hrad',
            extract: 'Pražský hrad je významná památka v Praze.',
            fullurl: 'https://cs.wikipedia.org/wiki/Pra%C5%BDsk%C3%BD_hrad',
          },
        },
      },
    });
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    expect(editor.trip?.places?.[0].wikipedia?.title).toBe('Pražský hrad');
    expect(editorElement.textContent).toContain('Skrýt informace');

    const collapseButton = Array.from(editorElement.querySelectorAll('button'))
      .find(button => button.textContent?.includes('Skrýt informace'))!;
    expect(collapseButton).toBeDefined();
    collapseButton.click();
    harness.fixture.detectChanges();
    expect(editorElement.textContent).not.toContain('Pražský hrad je významná památka');
    const expandButton = Array.from(editorElement.querySelectorAll('button'))
      .find(button => button.textContent?.includes('Zobrazit informace'))!;
    expandButton.click();
    harness.fixture.detectChanges();
    expect(editorElement.textContent).toContain('Pražský hrad je významná památka');

    Array.from(editorElement.querySelectorAll('button'))
      .find(button => button.textContent?.trim() === 'Uložit itinerář')!
      .click();
    await harness.fixture.whenStable();

      const savedTrip = TestBed.inject(TripStore).byId(tripId);
    expect(savedTrip).toEqual(jasmine.objectContaining({
      id: tripId,
      title: 'Víkend v Praze',
      description: 'Historické památky a dobré jídlo.',
      imageUrl: 'https://example.test/prague.jpg',
      notes: 'Navštívit historické centrum',
      destinations: [],
      places: [
        jasmine.objectContaining({
          id: 'node/456',
          name: 'Pražský hrad',
          latitude: 50.091,
          longitude: 14.401,
          wikipedia: jasmine.objectContaining({
            title: 'Pražský hrad',
            extract: 'Pražský hrad je významná památka v Praze.',
          }),
        }),
        jasmine.objectContaining({
          id: 'node/123',
          name: 'Staroměstská radnice',
          latitude: 50.087,
          longitude: 14.421,
        }),
      ],
      tasks: [jasmine.objectContaining({ text: 'Rezervovat vlak', done: false })],
      budget: jasmine.objectContaining({ planned: 250 }),
    }));

    await harness.navigateByUrl('/', TripListComponent);
    expect(harness.routeNativeElement?.textContent).toContain('Víkend v Praze');
    expect(harness.routeNativeElement?.textContent).toContain('Historické památky a dobré jídlo.');
    expect(harness.routeNativeElement?.querySelector('.project-cover')?.getAttribute('src'))
      .toBe('trip-cover.svg');

    const legacyPhotoUrl = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a0/Castle.jpg/240px-Castle.jpg';
    const respondWithCastlePhoto = () => {
      http.expectOne(request => request.url === 'https://cs.wikipedia.org/w/api.php' &&
        request.params.get('prop') === 'pageimages' && request.params.get('titles') === 'Pražský hrad')
        .flush({ query: { pages: [{ title: 'Pražský hrad', pageimage: 'Castle.jpg' }] } });
      http.expectOne(request => request.url.includes('commons.wikimedia.org/w/api.php') &&
        request.params.get('titles') === 'File:Castle.jpg').flush({ query: { pages: [{
          title: 'File:Castle.jpg', imageinfo: [{ thumburl: legacyPhotoUrl, extmetadata: {
            LicenseShortName: { value: 'Public domain' },
          } }],
        }] } });
    };
    respondWithCastlePhoto();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('.project-card-photo img')?.getAttribute('src'))
      .toBe(legacyPhotoUrl);

    const reopenedEditor = await harness.navigateByUrl(`/trip/${tripId}`, TripEditorComponent);
    respondWithCastlePhoto();
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    const reopenedEditorElement = harness.routeNativeElement!;
    expect(reopenedEditorElement.querySelector('.plan-stop-card img')?.getAttribute('src')).toBe(legacyPhotoUrl);
    reopenedEditor.section = 'settings';
    harness.fixture.detectChanges();
    await harness.fixture.whenStable();
    const reopenedTitleInput =
      reopenedEditorElement.querySelector<HTMLInputElement>('label input')!;
    expect(reopenedEditor.trip?.title).toBe('Víkend v Praze');
    expect(reopenedEditor.trip?.description).toBe('Historické památky a dobré jídlo.');
    expect(reopenedEditor.trip?.imageUrl).toBe('https://example.test/prague.jpg');
    expect(reopenedEditor.trip?.destinations).toEqual([]);
    expect(reopenedEditor.trip?.tasks[0].text).toBe('Rezervovat vlak');
    expect(reopenedEditor.trip?.places?.map(place => place.name)).toEqual([
      'Pražský hrad',
      'Staroměstská radnice',
    ]);
    expect(reopenedEditor.trip?.places?.[0].id).toBe('node/456');
    expect(reopenedEditor.trip?.places?.[0].wikipedia?.extract)
      .toBe('Pražský hrad je významná památka v Praze.');
    expect(reopenedEditor.trip?.budget?.planned).toBe(250);
    expect(reopenedTitleInput.value).toBe('Víkend v Praze');

    reopenedEditor.section = 'plan';
    harness.fixture.detectChanges();
    const calculateRouteButton = Array.from(reopenedEditorElement.querySelectorAll('button'))
      .find(button => button.textContent?.includes('Vypočítat trasu'))!;
    calculateRouteButton.click();
    const routeRequest = http.expectOne(request =>
      request.urlWithParams.startsWith(
        'https://routing.openstreetmap.de/routed-car/route/v1/driving/14.401,50.091;14.421,50.087?',
      ),
    );
    routeRequest.flush({
      code: 'Ok',
      routes: [{
        distance: 3330.4,
        duration: 434.2,
        geometry: {
          coordinates: [
            [14.401, 50.091],
            [14.421, 50.087],
          ],
        },
      }],
    });
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    expect(reopenedEditor.routeSummary?.distanceMeters).toBe(3330.4);
    expect(reopenedEditorElement.querySelector('[role="status"]')?.textContent)
      .toContain('3,3 km');

    await reopenedEditor.save();
    expect(TestBed.inject(TripStore).byId(tripId)?.places?.[0].photo?.url).toBe(legacyPhotoUrl);
    await harness.navigateByUrl('/', TripListComponent);
    harness.routeNativeElement?.querySelectorAll('button')[1].click();
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    expect(TestBed.inject(TripStore).byId(tripId)).toBeUndefined();
    expect(harness.routeNativeElement?.textContent).not.toContain('Víkend v Praze');

    http.verify();
  });

  it('keeps three results in the scroll area and the scheduled places below the map', async () => {
    const store = TestBed.inject(TripStore);
    const trip = await store.addEmpty();
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    const page = harness.routeNativeElement!;
    const dates = page.querySelectorAll<HTMLInputElement>('.trip-dates input');
    dates[1].value = '2026-12-20';
    dates[1].dispatchEvent(new Event('input'));
    dates[0].value = '2026-12-19';
    dates[0].dispatchEvent(new Event('input'));
    expect(editor.tripDays).toEqual(['2026-12-19', '2026-12-20']);

    editor.searchResults = Array.from({ length: 5 }, (_, index) => ({
      osm_type: 'node', osm_id: index + 1, name: `Místo ${index + 1}`, category: 'tourism',
      type: 'museum', display_name: `Dlouhá adresa pro výsledek ${index + 1}, Praha, Česko`, lat: '50', lon: '14',
    }));
    harness.detectChanges();
    const list = page.querySelector<HTMLElement>('.search-results')!;
    const cards = list.querySelectorAll('.search-result-card');
    expect(cards.length).toBe(5);
    expect(cards[2].getBoundingClientRect().bottom).toBeLessThan(list.getBoundingClientRect().bottom);
    expect(cards[3].getBoundingClientRect().top).toBeGreaterThanOrEqual(list.getBoundingClientRect().bottom);
    list.scrollTop = list.scrollHeight;
    expect(cards[4].getBoundingClientRect().bottom).toBeLessThan(list.getBoundingClientRect().bottom);

    const map = page.querySelector('.itinerary-map')!;
    const stops = page.querySelector('.selected-places-panel')!;
    expect(map.closest('.trip-workspace')).toBe(stops.closest('.trip-workspace'));
    expect(map.compareDocumentPosition(stops) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('adds a map point, edits it from its marker, and removes it from the map', async () => {
    const store = TestBed.inject(TripStore);
    const trip = await store.addEmpty();
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    const page = harness.routeNativeElement!;

    editor.addFromMap();
    harness.fixture.detectChanges();
    const map = page.querySelector<HTMLElement>('.itinerary-map')!;
    editor.changeMapLayer('terrain');
    expect(map.querySelector('img[src^="https://tile.opentopomap.org/"]')).not.toBeNull();
    const bounds = map.getBoundingClientRect();
    map.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      clientX: bounds.left + bounds.width / 2,
      clientY: bounds.top + bounds.height / 2,
    }));
    expect(editor.pickingCoordinates).toBeFalse();
    expect(editor.placeDraft?.latitude).toBeCloseTo(49.8, 1);
    expect(editor.placeDraft?.longitude).toBeCloseTo(15.5, 1);
    editor.placeDraft!.name = 'Místo na piknik';
    editor.savePlace();
    harness.fixture.detectChanges();
    const place = editor.trip!.places![0];
    expect(place.osmId).toBeUndefined();

    editor.focusPlace(place);
    page.querySelector<HTMLButtonElement>('.leaflet-popup button')!.click();
    editor.placeDraft!.name = 'Piknik u lesa';
    editor.savePlace();
    await editor.save();
    expect(store.byId(trip.id)?.places?.[0].name).toBe('Piknik u lesa');

    editor.focusPlace(editor.trip!.places![0]);
    page.querySelectorAll<HTMLButtonElement>('.leaflet-popup button')[1].click();
    expect(editor.trip!.places).toEqual([]);
    expect(page.querySelector('.itinerary-map-marker')).toBeNull();
  });

  it('drags the last place to the first position and saves that order', async () => {
    const store = TestBed.inject(TripStore);
    const trip = await store.addEmpty();
    await store.upsert({ ...trip, places: Array.from({ length: 10 }, (_, index) => ({
      id: `point-${index}`,
      name: `Místo ${index + 1}`,
      category: 'Vlastní místo',
      address: '',
      latitude: 50,
      longitude: 14 + index / 10,
    })) });
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    const rows = harness.routeNativeElement!.querySelectorAll('.selected-places-list li');
    const handle = rows[9].querySelector<HTMLButtonElement>('.drag-place')!;
    spyOn(handle, 'setPointerCapture');
    spyOn(document, 'elementFromPoint').and.returnValue(rows[0]);

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, button: 0 }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
    await editor.save();

    expect(store.byId(trip.id)?.places?.map(place => place.id))
      .toEqual(['point-9', ...Array.from({ length: 9 }, (_, index) => `point-${index}`)]);
  });

  it('assigns a saved place to a trip day and retains its local time after reopening', async () => {
    const store = TestBed.inject(TripStore);
    const trip = await store.addEmpty();
    await store.upsert({ ...trip, startDate: '2026-12-19', endDate: '2026-12-20', places: [{
      id: 'existing', name: 'Pražský hrad', category: '', address: '', latitude: 50.09, longitude: 14.4,
    }] });
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    expect(editor.visiblePlaces.map(place => place.id)).toEqual(['existing']);
    editor.assignPlace(editor.visiblePlaces[0], '2026-12-20');
    expect(editor.visiblePlaces).toEqual([]);
    editor.selectDay('2026-12-20');
    editor.setVisitTime(editor.visiblePlaces[0], '10:30');
    await editor.save();

    await harness.navigateByUrl('/', TripListComponent);
    const reopened = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    reopened.selectDay('2026-12-20');
    expect(reopened.visiblePlaces[0]).toEqual(jasmine.objectContaining({ id: 'existing', visitTime: '10:30' }));
    reopened.assignPlace(reopened.visiblePlaces[0], '');
    reopened.selectDay('');
    expect(reopened.visiblePlaces[0].visitTime).toBeNull();
  });

  it('compares day routes and applies the faster order only on confirmation', async () => {
    const store = TestBed.inject(TripStore);
    const trip = await store.addEmpty();
    const day = '2026-12-19';
    const tomorrow = '2026-12-20';
    await store.upsert({ ...trip, startDate: day, endDate: tomorrow, places: [0, 1, 2, 3, 4].map(index => ({
      id: String(index), name: `Místo ${index}`, category: '', address: '',
      latitude: 50, longitude: 14 + index,
      visitDate: index === 4 ? tomorrow : index === 3 ? null : day,
      visitTime: index === 1 ? '12:00' : null,
    })) });
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    editor.selectDay(day);
    harness.detectChanges();
    const page = harness.routeNativeElement!;
    page.querySelector<HTMLButtonElement>('.optimize-button')!.click();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(request => request.url.includes('/table/v1/driving/14,50;15,50;16,50?')).flush({ code: 'Ok', durations: [
      [0, 130, 10], [39, 0, 170], [10, 21, 0],
    ] });
    await harness.fixture.whenStable();
    harness.detectChanges();
    const before = page.querySelector('.route-option')!;
    const after = page.querySelector('.route-option-proposed')!;
    expect(before.querySelector('strong')?.textContent?.trim()).toBe('5 min');
    expect(after.querySelector('strong')?.textContent?.trim()).toBe('1 min');
    expect(page.querySelector('.route-saving')?.textContent).toContain('4 min');
    expect(Array.from(after.querySelectorAll('li'), item => item.textContent?.trim().replace(/\s+/g, ' ')))
      .toEqual(['Místo 2', 'Místo 1 12:00', 'Místo 0']);
    expect(editor.visiblePlaces.map(place => place.id)).toEqual(['0', '1', '2']);

    let finishOriginal!: (route: PlannedRoute) => void;
    const original = new Promise<PlannedRoute>(resolve => { finishOriginal = resolve; });
    const calculate = spyOn(TestBed.inject(OpenRouteService), 'calculate').and.callFake(async places =>
      places[0].id === '0' ? original : {
        distanceMeters: 800, durationSeconds: 60, coordinates: [[16, 50], [15, 50.2], [14, 50]],
      });
    const originalButton = before.querySelector<HTMLButtonElement>('.route-preview-button')!;
    const proposedButton = after.querySelector<HTMLButtonElement>('.route-preview-button')!;
    originalButton.click();
    proposedButton.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const lineColor = () => page.querySelector('.leaflet-overlay-pane path')?.getAttribute('stroke');
    expect(lineColor()).toBe('#15735b');
    expect(proposedButton.getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelector('.leaflet-marker-icon[title="2"]')?.textContent).toBe('1');
    expect(editor.visiblePlaces.map(place => place.id)).toEqual(['0', '1', '2']);

    finishOriginal({ distanceMeters: 3200, durationSeconds: 300, coordinates: [[14, 50], [15, 50], [16, 50]] });
    await harness.fixture.whenStable();
    expect(lineColor()).toBe('#15735b');
    originalButton.click();
    await harness.fixture.whenStable();
    expect(lineColor()).toBe('#1769aa');
    expect(page.querySelector('.leaflet-marker-icon[title="0"]')?.textContent).toBe('1');

    page.querySelector<HTMLButtonElement>('.route-comparison-actions .primary-button')!.click();
    expect(editor.visiblePlaces.map(place => place.id)).toEqual(['2', '1', '0']);
    expect(editor.visiblePlaces[1].visitTime).toBe('12:00');
    await harness.fixture.whenStable();
    expect(editor.routeSummary?.distanceMeters).toBe(800);
    expect(calculate).toHaveBeenCalledTimes(2);
    await editor.save();
    expect(store.byId(trip.id)?.places?.map(place => place.id)).toEqual(['2', '1', '0', '3', '4']);
    http.verify();
  });

  it('discards an optimization result after switching days', async () => {
    const store = TestBed.inject(TripStore);
    const trip = await store.addEmpty();
    const day = '2026-12-19';
    await store.upsert({ ...trip, startDate: day, endDate: '2026-12-20', places: [0, 1].map(index => ({
      id: String(index), name: `Místo ${index}`, category: '', address: '',
      latitude: 50, longitude: 14 + index, visitDate: day,
    })) });
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    const pending = editor.optimizeRoute();
    const http = TestBed.inject(HttpTestingController);
    const request = http.expectOne(candidate => candidate.url.includes('/table/v1/driving/'));
    editor.selectDay('2026-12-20');
    request.flush({ code: 'Ok', durations: [[0, 100], [20, 0]] });
    await pending;
    expect(editor.routeComparison).toBeUndefined();
    expect(editor.isOptimizing).toBeFalse();
    editor.selectDay(day);
    expect(editor.visiblePlaces.map(place => place.id)).toEqual(['0', '1']);
    http.verify();
  });

  it('does not show an unrelated Wikipedia article with a similar name', async () => {
    const wikipedia = TestBed.inject(WikipediaService);
    const lookup = wikipedia.findSummary('Praha');
    const request = TestBed.inject(HttpTestingController).expectOne(request =>
      request.params.get('titles') === 'Praha',
    );
    request.flush({
      query: {
        pages: {
          '98765': {
            title: 'Nová Praha',
            extract: 'Město ve Spojených státech amerických.',
            fullurl: 'https://cs.wikipedia.org/wiki/Nov%C3%A1_Praha',
          },
        },
      },
    });

    await expectAsync(lookup).toBeResolvedTo(null);
  });

  it('uses the Czech Wikipedia page linked from OpenStreetMap metadata', async () => {
    const trip = await TestBed.inject(TripStore).addEmpty();
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    editor.addPlace({
      osm_type: 'relation',
      osm_id: 435514,
      name: 'Prague',
      category: 'boundary',
      type: 'administrative',
      display_name: 'Prague, Czechia',
      lat: '50.087',
      lon: '14.421',
      extratags: { wikipedia: 'cs:Praha', wikidata: 'Q1085' },
      namedetails: { 'name:cs': 'Praha' },
    });

    const place = editor.trip!.places![0];
    expect(place.name).toBe('Praha');
    expect(place.wikipediaPageTitle).toBe('Praha');
    expect(place.wikidataId).toBe('Q1085');

    const lookup = editor.loadWikipediaSummary(place);
    const request = TestBed.inject(HttpTestingController).expectOne(request =>
      request.params.get('titles') === 'Praha' &&
      request.params.get('prop') === 'extracts|info|pageprops',
    );
    request.flush({
      query: {
        pages: {
          '123': {
            title: 'Praha',
            extract: 'Praha je hlavní město Česka.',
            fullurl: 'https://cs.wikipedia.org/wiki/Praha',
          },
        },
      },
    });
    await lookup;

    expect(place.wikipedia?.extract).toBe('Praha je hlavní město Česka.');
    await editor.save();
    expect(TestBed.inject(TripStore).byId(trip.id)?.places?.[0]).toEqual(jasmine.objectContaining({
      name: 'Praha',
      wikipediaPageTitle: 'Praha',
      wikidataId: 'Q1085',
      wikipedia: jasmine.objectContaining({ title: 'Praha' }),
    }));
    TestBed.inject(HttpTestingController).verify();
  });

  it('rejects a Wikipedia disambiguation page', async () => {
    const wikipedia = TestBed.inject(WikipediaService);
    const lookup = wikipedia.findSummary('Prague');
    const request = TestBed.inject(HttpTestingController).expectOne(request =>
      request.params.get('titles') === 'Prague' &&
      request.params.get('prop') === 'extracts|info|pageprops',
    );
    request.flush({
      query: {
        pages: {
          '456': {
            title: 'Prague',
            extract: 'Název Prague (česky Praha) může znamenat několik míst.',
            pageprops: { disambiguation: '' },
          },
        },
      },
    });

    await expectAsync(lookup).toBeResolvedTo(null);
  });

  it('resolves a Wikipedia link for a place saved before OSM metadata was available', async () => {
    const store = TestBed.inject(TripStore);
    const trip = await store.addEmpty();
    const legacyPlace = {
      id: 'relation/435514',
      osmType: 'relation',
      osmId: 435514,
      name: 'Prague',
      category: 'boundary · administrative',
      address: 'Prague, Czechia',
      latitude: 50.087,
      longitude: 14.421,
    };
    trip.places = [legacyPlace];
    await store.upsert(trip);

    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl(`/trip/${trip.id}`, TripEditorComponent);
    const lookup = editor.loadWikipediaSummary(legacyPlace);
    const http = TestBed.inject(HttpTestingController);
    const osmRequest = http.expectOne(request =>
      request.url === 'https://nominatim.openstreetmap.org/search' &&
      request.params.get('q') === 'Prague, Czechia' &&
      request.params.get('extratags') === '1',
    );
    osmRequest.flush([{
      osm_type: 'relation',
      osm_id: 435514,
      name: 'Praha',
      category: 'boundary',
      type: 'administrative',
      display_name: 'Praha, Česko',
      lat: '50.087',
      lon: '14.421',
      extratags: { wikipedia: 'cs:Praha' },
    }]);
    await harness.fixture.whenStable();

    const wikipediaRequest = http.expectOne(request =>
      request.url === 'https://cs.wikipedia.org/w/api.php' &&
      request.params.get('titles') === 'Praha',
    );
    wikipediaRequest.flush({
      query: {
        pages: {
          '123': {
            title: 'Praha',
            extract: 'Praha je hlavní město Česka.',
            fullurl: 'https://cs.wikipedia.org/wiki/Praha',
          },
        },
      },
    });
    await lookup;

    expect(editor.trip!.places![0]).toEqual(jasmine.objectContaining({
      wikipediaPageTitle: 'Praha',
      wikipedia: jasmine.objectContaining({ title: 'Praha' }),
    }));
    http.verify();
  });
});
