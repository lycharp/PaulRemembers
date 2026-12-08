/**
 * Named places near you (shops, cafés, restaurants, offices, churches, parks…),
 * from OpenStreetMap's free Overpass service. Volunteers keep that map, so small
 * or new businesses can be missing. If the service is slow or busy we just
 * return nothing and the entry keeps the area name.
 */

export interface NearbyPlace {
  name: string;
  /** Plain words for what it is, e.g. "Café" or "Supermarket". */
  kind: string;
  lat: number;
  lng: number;
  /** Metres from where you are. */
  metres: number;
}

const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const KEYS = ['shop', 'amenity', 'tourism', 'leisure', 'office', 'craft', 'healthcare', 'club', 'sport', 'historic'];

/** Things with names that nobody would call "where I am". */
const SKIP = new Set([
  'bench', 'parking', 'parking_space', 'parking_entrance', 'bicycle_parking', 'motorcycle_parking', 'waste_basket', 'waste_disposal',
  'recycling', 'toilets', 'post_box', 'atm', 'vending_machine', 'telephone', 'fountain', 'drinking_water', 'charging_station',
  'bicycle_rental', 'taxi', 'bus_station', 'clock', 'shelter', 'grit_bin', 'loading_dock', 'compressed_air', 'water_point',
  'picnic_table', 'information', 'yes', 'no', 'vacant', 'disused', 'memorial', 'boundary_stone', 'milestone', 'track', 'pitch',
  'swimming_pool', 'garden', 'playground', 'dog_park', 'fitness_station', 'outdoor_seating', 'bleachers', 'slipway',
]);

const WORDS: Record<string, string> = {
  cafe: 'Café', fast_food: 'Fast food', ice_cream: 'Ice cream', pub: 'Pub', bar: 'Bar', restaurant: 'Restaurant',
  place_of_worship: 'Place of worship', doctors: 'Doctor', dentist: 'Dentist', pharmacy: 'Pharmacy', chemist: 'Pharmacy',
  hairdresser: 'Hair salon', beauty: 'Beauty salon', supermarket: 'Supermarket', convenience: 'Convenience store',
  department_store: 'Department store', mall: 'Shopping mall', bakery: 'Bakery', fuel: 'Gas station', bank: 'Bank',
  cinema: 'Movie theatre', theatre: 'Theatre', library: 'Library', school: 'School', kindergarten: 'Kindergarten',
  college: 'College', university: 'University', hospital: 'Hospital', clinic: 'Clinic', fitness_centre: 'Gym',
  sports_centre: 'Sports centre', park: 'Park', hotel: 'Hotel', motel: 'Motel', museum: 'Museum', attraction: 'Attraction',
  post_office: 'Post office', car_repair: 'Car repair', car_wash: 'Car wash', community_centre: 'Community centre',
  townhall: 'Town hall', marketplace: 'Market', veterinary: 'Vet', company: 'Office', golf_course: 'Golf course',
};

function kindOf(tags: Record<string, string>) {
  for (const k of KEYS) {
    const v = tags[k];
    if (!v) continue;
    if (SKIP.has(v)) return null;
    const word = WORDS[v] ?? v.replace(/_/g, ' ').replace(/;.*/, '');
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  return null;
}

/** Straight-line distance in metres. */
export function metresBetween(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = 6371000, rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return Math.round(2 * r * Math.asin(Math.sqrt(a)));
}

interface Element { lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }

async function ask(lat: number, lng: number, radius: number): Promise<Element[] | null> {
  const around = `(around:${radius},${lat},${lng})`;
  const query = `[out:json][timeout:8];(${KEYS.map((k) => `nwr${around}["name"]["${k}"];`).join('')});out tags center 150;`;
  for (const url of SERVERS) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 9000);
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: stop.signal });
      if (r.ok) return ((await r.json()).elements ?? []) as Element[];
    } catch { /* busy, slow or offline: try the next server */ } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function tidy(els: Element[], lat: number, lng: number): NearbyPlace[] {
  const byName = new Map<string, NearbyPlace>();
  for (const e of els) {
    const tags = e.tags ?? {};
    const name = tags.name?.trim();
    const at = e.center ?? (e.lat != null ? { lat: e.lat, lon: e.lon! } : null);
    const kind = kindOf(tags);
    if (!name || !at || !kind) continue;
    const p = { name, kind, lat: at.lat, lng: at.lon, metres: metresBetween(lat, lng, at.lat, at.lon) };
    const seen = byName.get(name.toLowerCase());
    if (!seen || p.metres < seen.metres) byName.set(name.toLowerCase(), p);
  }
  return [...byName.values()].sort((a, b) => a.metres - b.metres);
}

/**
 * Closest named places, nearest first. Looks within 100 m, or 300 m if almost
 * nothing is that close. null means the service didn't answer.
 */
export async function nearbyPlaces(lat: number, lng: number, max = 8): Promise<NearbyPlace[] | null> {
  const close = await ask(lat, lng, 100);
  if (!close) return null; // don't make you wait for a second try
  let list = tidy(close, lat, lng);
  if (list.length < 3) list = tidy((await ask(lat, lng, 300)) ?? close, lat, lng);
  return list.slice(0, max);
}

/** "Tim Hortons, Toronto": the city keeps two branches of a chain apart. */
export const withTown = (name: string, town?: string) =>
  town && !name.toLowerCase().includes(town.toLowerCase()) ? `${name}, ${town}` : name;
