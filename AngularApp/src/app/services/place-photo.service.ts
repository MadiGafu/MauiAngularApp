import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { catchError, concatMap, forkJoin, from, map, Observable, of, switchMap, timeout } from 'rxjs';
import { ItineraryPlace, OsmSearchResult, PlacePhoto } from '../models/osm-place';

interface PhotoReference<T> {
  place: T;
  file?: string | null;
  wikidata: string;
  article?: string | null;
}

interface WikiPage {
  title: string;
  pageimage?: string;
  imageinfo?: {
    thumburl?: string;
    extmetadata?: Record<string, { value: string }>;
  }[];
}

interface WikiResponse {
  query?: {
    pages?: WikiPage[];
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
  };
}

interface ImageClaim {
  rank: 'preferred' | 'normal' | 'deprecated';
  mainsnak?: { datavalue?: { value?: string } };
}

@Injectable({ providedIn: 'root' })
export class PlacePhotoService {
  constructor(private readonly http: HttpClient) {}

  load(places: OsmSearchResult[]): Observable<Map<OsmSearchResult, PlacePhoto>> {
    const references = places.map(place => {
      const tags = place.extratags;
      return {
        place,
        file: this.commonsFile(place),
        wikidata: wikidataReference(tags?.wikidata),
        article: tags?.wikipedia?.trim().match(/^cs:\s*(.+)$/i)?.[1]?.replaceAll('_', ' ').trim(),
      };
    });
    return this.loadReferences(references);
  }

  commonsFile(result: OsmSearchResult): string | undefined {
    return [result.extratags?.wikimedia_commons, result.extratags?.image]
      .find(value => /^File:\s*\S/i.test(value?.trim() ?? ''))?.trim().slice(5).trim();
  }

  loadSaved(places: ItineraryPlace[]): Observable<Map<ItineraryPlace, PlacePhoto>> {
    const references = places.map(place => ({
      place,
      file: place.wikimediaFile,
      wikidata: wikidataReference(place.wikidataId),
      article: place.wikipediaPageTitle || place.wikipedia?.title,
    })).filter(reference => reference.file || reference.wikidata || reference.article);
    const batches = [];
    for (let index = 0; index < references.length; index += 10) {
      batches.push(references.slice(index, index + 10));
    }
    return from(batches).pipe(concatMap(batch => this.loadReferences(batch)));
  }

  private loadReferences<T>(references: PhotoReference<T>[]): Observable<Map<T, PlacePhoto>> {
    const unresolved = references.filter(reference => !reference.file);

    return forkJoin({
      wikidata: this.wikidataFiles(unresolved.map(reference => reference.wikidata).filter(Boolean)),
      wikipedia: this.wikipediaFiles(unresolved.flatMap(reference => reference.article ? [reference.article] : [])),
    }).pipe(switchMap(({ wikidata, wikipedia }) => {
      const candidates = references.map(reference => ({
        place: reference.place,
        files: [reference.file, wikidata.get(reference.wikidata), wikipedia.get(reference.article ?? '')]
          .filter((name): name is string => !!name && !name.includes('|'))
          .map(name => `File:${name.replaceAll('_', ' ')}`),
      }));

      return this.commonsPhotos(candidates.flatMap(candidate => candidate.files)).pipe(map(photos => {
        const result = new Map<T, PlacePhoto>();
        for (const { place, files } of candidates) {
          const photo = files.map(file => photos.get(file)).find(Boolean);
          if (photo) result.set(place, photo);
        }
        return result;
      }));
    }));
  }

  private wikidataFiles(ids: string[]) {
    if (!ids.length) return of(new Map<string, string>());
    return this.request<{ entities?: Record<string, { claims?: { P18?: ImageClaim[] } }> }>(
      'www.wikidata.org', { action: 'wbgetentities', ids: [...new Set(ids)].join('|'), props: 'claims' },
    ).pipe(map(response => {
      const files = new Map<string, string>();
      for (const [id, entity] of Object.entries(response?.entities ?? {})) {
        const claims = entity.claims?.P18 ?? [];
        const image = claims.find(claim => claim.rank === 'preferred' && claim.mainsnak?.datavalue?.value)
          ?? claims.find(claim => claim.rank === 'normal' && claim.mainsnak?.datavalue?.value);
        const name = image?.mainsnak?.datavalue?.value;
        if (typeof name === 'string') files.set(id, name);
      }
      return files;
    }));
  }

  private wikipediaFiles(titles: string[]) {
    return this.pages('cs.wikipedia.org', titles, {
      prop: 'pageimages', piprop: 'name', pilicense: 'free',
    }, page => page.pageimage);
  }

  private commonsPhotos(titles: string[]) {
    return this.pages('commons.wikimedia.org', titles, {
      prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '480',
      iiextmetadatafilter: 'Artist|Credit|LicenseShortName|LicenseUrl|AttributionRequired',
    }, page => {
      const info = page.imageinfo?.[0];
      const url = httpsUrl(info?.thumburl, 'upload.wikimedia.org', 'thumb.wikimedia.org');
      const license = info?.extmetadata?.['LicenseShortName']?.value ?? '';
      const licenseUrl = httpsUrl(info?.extmetadata?.['LicenseUrl']?.value, 'creativecommons.org');
      const isPublicDomain = /^public domain$|^cc0(?:\s|$)/i.test(license);
      const isCreativeCommons = !!licenseUrl && /^\/licenses\/(by|by-sa)\//.test(new URL(licenseUrl).pathname);
      const author = plainText(info?.extmetadata?.['Artist']?.value);
      const credit = plainText(info?.extmetadata?.['Credit']?.value);
      const attributionRequired = info?.extmetadata?.['AttributionRequired']?.value === 'true';
      if (!url || (!isPublicDomain && !isCreativeCommons) ||
          ((isCreativeCommons || attributionRequired) && !author && !credit)) return undefined;

      return {
        url,
        source: `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replaceAll(' ', '_'))}`,
        author: author || credit,
        license,
        licenseUrl,
      };
    });
  }

  private pages<T>(host: string, titles: string[], props: Record<string, string>, read: (page: WikiPage) => T | undefined) {
    const requested = [...new Set(titles.filter(title => !title.includes('|')))];
    if (!requested.length) return of(new Map<string, T>());

    return this.request<WikiResponse>(host, {
      action: 'query', titles: requested.join('|'), redirects: '1', formatversion: '2', ...props,
    }).pipe(map(response => {
      const pages = new Map(response?.query?.pages?.map(page => [page.title, page]));
      const aliases = new Map([
        ...(response?.query?.normalized ?? []), ...(response?.query?.redirects ?? []),
      ].map(({ from, to }) => [from, to]));
      const results = new Map<string, T>();
      for (const title of requested) {
        let canonical = title;
        const visited = new Set<string>();
        while (aliases.has(canonical) && !visited.has(canonical)) {
          visited.add(canonical);
          canonical = aliases.get(canonical)!;
        }
        const page = pages.get(canonical);
        const value = page ? read(page) : undefined;
        if (value !== undefined) results.set(title, value);
      }
      return results;
    }));
  }

  private request<T>(host: string, query: Record<string, string>) {
    const params = new HttpParams({ fromObject: { format: 'json', origin: '*', ...query } });
    return this.http.get<T>(`https://${host}/w/api.php`, { params }).pipe(
      timeout(6000), catchError(() => of(null)),
    );
  }
}

function wikidataReference(id?: string | null): string {
  const trimmed = id?.trim().toUpperCase() ?? '';
  return /^Q[1-9]\d*$/.test(trimmed) ? trimmed : '';
}

function httpsUrl(value: string | undefined, ...hosts: string[]): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value.replace(/^http:\/\//i, 'https://'));
    if (url.protocol === 'https:' && hosts.includes(url.hostname) && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function plainText(html?: string): string {
  if (!html || typeof document === 'undefined') return '';
  const template = document.createElement('template');
  template.innerHTML = html;
  return (template.content.textContent ?? '').replace(/\s+/g, ' ').trim();
}
