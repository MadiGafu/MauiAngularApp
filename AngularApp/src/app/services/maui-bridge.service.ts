import { createId } from '../models/id';
import { Injectable } from '@angular/core';
import { Trip } from '../models/trip';
import { ItineraryPlace, OsmSearchResult, WikipediaSummary } from '../models/osm-place';

declare global {
  interface Window {
    __IS_MAUI_WEBVIEW__?: boolean;
    HybridWebView?: { SendRawMessage(message: string): void };
    chrome?: {
      webview?: EventTarget & { postMessage(message: string): void };
    };
  }
}

interface BridgeResponse<T> {
  result?: T;
  error?: string;
}

@Injectable({ providedIn: 'root' })
export class MauiBridgeService {
  private readonly pendingRequests = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (error: Error) => void; timeout: number }
  >();

  constructor() {
    if (typeof window === 'undefined') return;

    window.chrome?.webview?.addEventListener('message', event => {
      this.receive((event as MessageEvent<string>).data);
    });
    window.addEventListener('HybridWebViewMessageReceived', event => {
      this.receive((event as CustomEvent<{ message: string }>).detail.message);
    });
  }

  private receive(message: string) {
    const response = JSON.parse(message) as { id?: string; payload?: BridgeResponse<unknown> };
    if (!response.id) return;
    const pending = this.pendingRequests.get(response.id);
    if (!pending) return;
    window.clearTimeout(pending.timeout);
    this.pendingRequests.delete(response.id);

    if (response.payload?.error) {
      pending.reject(new Error(response.payload.error));
    } else {
      pending.resolve(response.payload?.result);
    }
  }

  get isMaui(): boolean {
    return typeof window !== 'undefined' && (
      window.__IS_MAUI_WEBVIEW__ === true || !!window.HybridWebView ||
      window.location.hostname === 'appassets.example'
    );
  }

  initialize(legacyTrips: Trip[]): Promise<Trip[]> {
    return this.request<Trip[]>('initialize', {
      legacyTripsJson: JSON.stringify(legacyTrips),
    });
  }

  saveTrips(trips: Trip[]): Promise<boolean> {
    return this.request<boolean>('saveTrips', { trips });
  }

  deleteTrip(tripId: string): Promise<boolean> {
    return this.request<boolean>('deleteTrip', { tripId });
  }

  pickTripImage(): Promise<string | null> {
    return this.request<string | null>('pickTripImage', {}, 120000);
  }

  searchPlaces(query: string): Promise<OsmSearchResult[]> {
    return this.request('searchPlaces', { query }, 15000);
  }

  openExternal(url: string): Promise<boolean> {
    return this.request('openExternal', { url });
  }

  findPlaceWikipedia(place: ItineraryPlace): Promise<WikipediaSummary | null> {
    return this.request('findPlaceWikipedia', {
      name: place.name,
      wikipediaPageTitle: place.wikipediaPageTitle,
      osmType: place.osmType,
      osmId: place.osmId,
    }, 50000);
  }

  findLinkedWikipediaTitle(osmType: string, osmId: number): Promise<string | null> {
    return this.request('findLinkedWikipediaTitle', { osmType, osmId }, 30000);
  }

  findWikipediaSummary(
    placeName: string,
    linkedPageTitle?: string,
  ): Promise<WikipediaSummary | null> {
    return this.request('findWikipediaSummary', { placeName, linkedPageTitle });
  }

  private request<T>(action: string, data: object, timeoutMs = 15000): Promise<T> {
    if (!this.isMaui || typeof window === 'undefined') {
      return Promise.reject(new Error('Požadavek je dostupný pouze v aplikaci MAUI.'));
    }

    const id = createId();
    const message = JSON.stringify({ id, payload: { action, ...data } });
    return new Promise<T>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error('Most MAUI neodpověděl včas.'));
      }, timeoutMs);
      this.pendingRequests.set(id, {
        resolve: value => resolve(value as T),
        reject,
        timeout,
      });

      try {
        if (window.HybridWebView) {
          window.HybridWebView.SendRawMessage(message);
        } else if (window.chrome?.webview) {
          window.chrome.webview.postMessage(message);
        } else {
          throw new Error('Most MAUI není dostupný.');
        }
      } catch (error) {
        window.clearTimeout(timeout);
        this.pendingRequests.delete(id);
        reject(error instanceof Error ? error : new Error('Požadavek databázi MAUI se nepodařilo odeslat.'));
      }
    });
  }
}
