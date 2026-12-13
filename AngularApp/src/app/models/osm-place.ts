export interface OsmSearchResult {
  osm_type: string;
  osm_id: number;
  name?: string;
  category: string;
  type: string;
  display_name: string;
  lat: string;
  lon: string;
  boundingbox?: [string, string, string, string];
  extratags?: {
    wikipedia?: string;
    wikidata?: string;
    wikimedia_commons?: string;
    image?: string;
  };
  namedetails?: Record<string, string>;
  osmUrl?: string;
  wikipedia?: WikipediaSummary | null;
}

export interface TripCity {
  osmType: string;
  osmId: number;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  boundingBox?: [number, number, number, number];
  wikipediaPageTitle?: string;
  wikidataId?: string;
  wikipedia?: WikipediaSummary;
}

export interface ItineraryPlace {
  id: string;
  osmType?: string | null;
  osmId?: number | null;
  name: string;
  category: string;
  address: string;
  latitude: number;
  longitude: number;
  visitDate?: string | null;
  visitTime?: string | null;
  wikipediaPageTitle?: string;
  wikidataId?: string;
  wikipedia?: WikipediaSummary;
  wikimediaFile?: string | null;
  photo?: PlacePhoto | null;
}

export interface PlacePhoto {
  url: string;
  source: string;
  author: string;
  license: string;
  licenseUrl?: string | null;
}

export interface WikipediaSummary {
  title: string;
  extract: string;
  url: string;
}
