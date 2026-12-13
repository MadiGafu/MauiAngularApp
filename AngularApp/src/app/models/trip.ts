import { ItineraryPlace, TripCity } from './osm-place';

export const DEFAULT_TRIP_TITLE = 'Nový itinerář';
export const DEFAULT_TRIP_COVER = 'trip-cover.svg';

export interface Trip {
  id: string;
  title: string;
  startDate: string;  // ISO yyyy-mm-dd
  endDate: string;    // ISO
  description?: string;
  imageUrl?: string;
  city?: TripCity;
  destinations: string[]; // города/локации
  places?: ItineraryPlace[];
  notes?: string;
  tasks: { id: string; text: string; done: boolean }[];
  budget?: { currency: string; planned: number; spent: number };
}

export function firstTripPlace(trip: Trip): ItineraryPlace | undefined {
  let firstScheduled: ItineraryPlace | undefined;
  for (const place of trip.places ?? []) {
    const date = place.visitDate;
    const firstDate = firstScheduled?.visitDate;
    if (date && date >= trip.startDate && date <= trip.endDate &&
        (!firstDate || date < firstDate)) {
      firstScheduled = place;
    }
  }
  return firstScheduled ?? trip.places?.[0];
}

export function tripDisplayTitle(trip: Trip): string {
  const title = trip.title.trim();
  if (title && title !== DEFAULT_TRIP_TITLE) return title;
  const firstPlace = firstTripPlace(trip);
  return firstPlace ? `Itinerář do ${firstPlace.name}` : DEFAULT_TRIP_TITLE;
}
