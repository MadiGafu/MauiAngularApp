import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { ItineraryPlace } from '../models/osm-place';

interface OsrmRouteResponse {
  code: string;
  routes?: {
    distance: number;
    duration: number;
    geometry: {
      coordinates: [number, number][];
    };
  }[];
}

interface OsrmTableResponse {
  code: string;
  durations?: (number | null)[][];
}

export interface PlannedRoute {
  distanceMeters: number;
  durationSeconds: number;
  coordinates: [number, number][];
}

export interface RouteComparison {
  before: RouteOrder;
  after: RouteOrder;
  canApply: boolean;
}

interface RouteOrder {
  places: ItineraryPlace[];
  durationSeconds: number | null;
}

export const MAX_OPTIMIZED_STOPS = 12;

@Injectable({ providedIn: 'root' })
export class OpenRouteService {
  private readonly osrmUrl = 'https://routing.openstreetmap.de/routed-car';
  private nextRequestTime = 0;

  constructor(private readonly http: HttpClient) {}

  async calculate(places: ItineraryPlace[]): Promise<PlannedRoute> {
    if (places.length < 2) {
      throw new Error('Pro výpočet trasy jsou potřeba alespoň dvě místa.');
    }

    const response = await this.request<OsrmRouteResponse>(
      `/route/v1/driving/${this.coordinates(places)}?overview=full&geometries=geojson&steps=false&continue_straight=false`,
    );

    const route = response.routes?.[0];
    if (response.code !== 'Ok' || !route) {
      throw new Error(`Služba OSRM nevrátila trasu (${response.code}).`);
    }

    return {
      distanceMeters: route.distance,
      durationSeconds: route.duration,
      coordinates: route.geometry.coordinates,
    };
  }

  async optimize(places: ItineraryPlace[]): Promise<RouteComparison> {
    if (places.length < 2 || places.length > MAX_OPTIMIZED_STOPS) {
      throw new Error(`Pro optimalizaci vyberte 2 až ${MAX_OPTIMIZED_STOPS} míst.`);
    }

    const table = await this.request<OsrmTableResponse>(
      `/table/v1/driving/${this.coordinates(places)}?annotations=duration`,
    );
    if (table.code !== 'Ok' || table.durations?.length !== places.length ||
        table.durations.some(row => row?.length !== places.length)) {
      throw new Error('Doby jízdy mezi místy se nepodařilo načíst.');
    }

    const before: RouteOrder = { places, durationSeconds: travelTime(table.durations, places.map((_, index) => index)) };
    const best = shortestOrder(table.durations, places);
    if (!best || (before.durationSeconds !== null && best.durationSeconds >= before.durationSeconds)) {
      return { before, after: before, canApply: false };
    }

    return {
      before,
      after: { places: best.order.map(index => places[index]), durationSeconds: best.durationSeconds },
      canApply: true,
    };
  }

  private async request<T>(path: string): Promise<T> {
    // The public OSRM server allows one request per second.
    const now = performance.now();
    const start = Math.max(now, this.nextRequestTime);
    this.nextRequestTime = start + 1000;
    if (start > now) await new Promise<void>(resolve => setTimeout(resolve, Math.ceil(start - now)));
    return firstValueFrom(this.http.get<T>(this.osrmUrl + path).pipe(timeout(12000)));
  }

  private coordinates(places: ItineraryPlace[]): string {
    return places.map(place => `${place.longitude},${place.latitude}`).join(';');
  }
}

function travelTime(durations: (number | null)[][], order: number[]): number | null {
  let total = 0;
  for (let index = 1; index < order.length; index++) {
    const duration = durations[order[index - 1]][order[index]];
    if (!validDuration(duration)) return null;
    total += duration;
  }
  return total;
}

function validDuration(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0;
}

// For each set of visited stops, keep the shortest known path ending at each stop.
function shortestOrder(durations: (number | null)[][], places: ItineraryPlace[]) {
  const count = places.length;
  const finalMask = (1 << count) - 1;
  const costs = new Float64Array((finalMask + 1) * count).fill(Infinity);
  const previous = new Int8Array(costs.length).fill(-1);
  const fixed = places.map(place => !!place.visitTime);
  for (let index = 0; index < count; index++) {
    if (index === 0 || (!fixed[0] && !fixed[index])) costs[(1 << index) * count + index] = 0;
  }

  for (let mask = 1; mask < finalMask; mask++) {
    let position = 0;
    for (let bits = mask; bits; bits &= bits - 1) position++;

    for (let last = 0; last < count; last++) {
      const current = costs[mask * count + last];
      if (!Number.isFinite(current)) continue;

      for (let next = 0; next < count; next++) {
        const bit = 1 << next;
        if ((mask & bit) || (next !== position && (fixed[next] || fixed[position]))) continue;
        const duration = durations[last][next];
        if (!validDuration(duration)) continue;
        const key = (mask | bit) * count + next;
        if (current + duration < costs[key]) {
          costs[key] = current + duration;
          previous[key] = last;
        }
      }
    }
  }

  let last = -1;
  let durationSeconds = Infinity;
  for (let index = 0; index < count; index++) {
    const cost = costs[finalMask * count + index];
    if (cost < durationSeconds) {
      durationSeconds = cost;
      last = index;
    }
  }
  if (last < 0) return undefined;

  let mask = finalMask;
  const order: number[] = [];
  while (last >= 0) {
    order.push(last);
    const parent = previous[mask * count + last];
    mask ^= 1 << last;
    last = parent;
  }
  return { order: order.reverse(), durationSeconds };
}
