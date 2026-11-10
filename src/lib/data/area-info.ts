/**
 * Area information — what's near a property.
 *
 * Keyed by city rather than stored per listing: the distance from a Victoria
 * Island flat to Lagos airport is a fact about Lagos, not about the flat, and
 * making every host re-enter it would guarantee inconsistency.
 *
 * Distances are straight-line kilometres from the city anchor. The UI says so,
 * because quoting a walking time you have not actually computed is the kind of
 * small dishonesty guests notice on arrival.
 */

export type NearbyCategory =
  | "landmarks"
  | "restaurants"
  | "nature"
  | "transit"
  | "airports";

export type NearbyPlace = {
  name: string;
  distanceKm: number;
  /** Transit only: how you'd actually travel. */
  mode?: "bus" | "train" | "ferry" | "metro";
};

export type AreaInfo = Record<NearbyCategory, NearbyPlace[]>;

export const CATEGORY_META: {
  key: NearbyCategory;
  label: string;
  icon: string;
}[] = [
  { key: "landmarks", label: "What's nearby", icon: "Landmark" },
  { key: "restaurants", label: "Restaurants & cafés", icon: "UtensilsCrossed" },
  { key: "nature", label: "Natural beauty", icon: "Trees" },
  { key: "transit", label: "Public transport", icon: "TramFront" },
  { key: "airports", label: "Closest airports", icon: "PlaneTakeoff" },
];

const AREA_INFO: Record<string, AreaInfo> = {
  Lagos: {
    landmarks: [
      { name: "Nike Art Gallery", distanceKm: 6.4 },
      { name: "Lekki Conservation Centre", distanceKm: 12.1 },
      { name: "Freedom Park", distanceKm: 5.8 },
      { name: "National Museum Lagos", distanceKm: 6.2 },
      { name: "Terra Kulture", distanceKm: 2.1 },
      { name: "Eko Atlantic", distanceKm: 3.4 },
    ],
    restaurants: [
      { name: "Nok by Alara", distanceKm: 1.2 },
      { name: "Shiro", distanceKm: 0.9 },
      { name: "RSVP", distanceKm: 1.4 },
      { name: "Cactus Restaurant", distanceKm: 2.3 },
    ],
    nature: [
      { name: "Lagos Lagoon", distanceKm: 0.4 },
      { name: "Elegushi Beach", distanceKm: 11.2 },
      { name: "Tarkwa Bay", distanceKm: 8.7 },
    ],
    transit: [
      { name: "Falomo Bus Stop", distanceKm: 1.1, mode: "bus" },
      { name: "CMS Ferry Terminal", distanceKm: 5.3, mode: "ferry" },
      { name: "Marina Blue Line Station", distanceKm: 6.1, mode: "train" },
    ],
    airports: [
      { name: "Murtala Muhammed International (LOS)", distanceKm: 22.4 },
      { name: "Murtala Muhammed Domestic (Terminal 2)", distanceKm: 21.8 },
    ],
  },

  Abuja: {
    landmarks: [
      { name: "Abuja National Mosque", distanceKm: 3.1 },
      { name: "National Christian Centre", distanceKm: 3.4 },
      { name: "Millennium Park", distanceKm: 2.2 },
      { name: "Jabi Lake Mall", distanceKm: 5.6 },
      { name: "Aso Rock", distanceKm: 6.8 },
    ],
    restaurants: [
      { name: "Nkoyo", distanceKm: 0.8 },
      { name: "Bukka Hut Wuse", distanceKm: 0.6 },
      { name: "Salamander Café", distanceKm: 1.9 },
    ],
    nature: [
      { name: "Jabi Lake", distanceKm: 5.4 },
      { name: "Zuma Rock", distanceKm: 42.0 },
      { name: "Usuma Dam", distanceKm: 14.3 },
    ],
    transit: [
      { name: "Wuse Market Bus Terminal", distanceKm: 1.3, mode: "bus" },
      { name: "Abuja Metro — Kukwaba", distanceKm: 6.2, mode: "metro" },
    ],
    airports: [{ name: "Nnamdi Azikiwe International (ABV)", distanceKm: 33.5 }],
  },

  Calabar: {
    landmarks: [
      { name: "Calabar Slave History Museum", distanceKm: 23.1 },
      { name: "Marina Resort", distanceKm: 24.6 },
      { name: "Tinapa Resort", distanceKm: 18.9 },
    ],
    restaurants: [
      { name: "Freddy's Restaurant", distanceKm: 22.8 },
      { name: "Lodge Restaurant", distanceKm: 0.1 },
    ],
    nature: [
      { name: "Cross River National Park", distanceKm: 4.2 },
      { name: "Agbokim Waterfalls", distanceKm: 68.0 },
      { name: "Kwa Falls", distanceKm: 31.5 },
    ],
    transit: [{ name: "Calabar Motor Park", distanceKm: 23.4, mode: "bus" }],
    airports: [{ name: "Margaret Ekpo International (CBQ)", distanceKm: 26.2 }],
  },

  Jos: {
    landmarks: [
      { name: "Jos Museum", distanceKm: 37.8 },
      { name: "Jos Wildlife Park", distanceKm: 34.1 },
      { name: "Riyom Rock Formation", distanceKm: 18.6 },
    ],
    restaurants: [{ name: "Cedar Tree Restaurant", distanceKm: 38.2 }],
    nature: [
      { name: "Kurra Falls", distanceKm: 22.4 },
      { name: "Shere Hills", distanceKm: 41.3 },
      { name: "Assop Falls", distanceKm: 29.7 },
    ],
    transit: [{ name: "Jos Main Motor Park", distanceKm: 38.9, mode: "bus" }],
    airports: [{ name: "Yakubu Gowon Airport (JOS)", distanceKm: 16.2 }],
  },

  "Cape Town": {
    landmarks: [
      { name: "V&A Waterfront", distanceKm: 3.9 },
      { name: "Zeitz MOCAA", distanceKm: 3.6 },
      { name: "Table Mountain Cableway", distanceKm: 6.1 },
      { name: "Bo-Kaap", distanceKm: 3.2 },
      { name: "District Six Museum", distanceKm: 2.4 },
    ],
    restaurants: [
      { name: "The Pot Luck Club", distanceKm: 0.3 },
      { name: "Test Kitchen Fledgelings", distanceKm: 0.3 },
      { name: "Woodstock Exchange", distanceKm: 0.2 },
    ],
    nature: [
      { name: "Table Mountain National Park", distanceKm: 5.8 },
      { name: "Lion's Head", distanceKm: 6.4 },
      { name: "Clifton Beaches", distanceKm: 9.2 },
    ],
    transit: [
      { name: "Woodstock Station", distanceKm: 0.6, mode: "train" },
      { name: "MyCiTi Victoria Road", distanceKm: 0.4, mode: "bus" },
    ],
    airports: [{ name: "Cape Town International (CPT)", distanceKm: 17.3 }],
  },

  Marrakech: {
    landmarks: [
      { name: "Jemaa el-Fnaa", distanceKm: 0.3 },
      { name: "Bahia Palace", distanceKm: 0.6 },
      { name: "Koutoubia Mosque", distanceKm: 0.7 },
      { name: "Saadian Tombs", distanceKm: 0.9 },
      { name: "Le Jardin Secret", distanceKm: 0.8 },
    ],
    restaurants: [
      { name: "Nomad", distanceKm: 0.4 },
      { name: "Le Jardin", distanceKm: 0.5 },
      { name: "Café des Épices", distanceKm: 0.4 },
    ],
    nature: [
      { name: "Jardin Majorelle", distanceKm: 2.1 },
      { name: "Menara Gardens", distanceKm: 3.4 },
      { name: "Atlas Mountains", distanceKm: 38.0 },
    ],
    transit: [{ name: "Place Youssef Ben Tachfine", distanceKm: 0.9, mode: "bus" }],
    airports: [{ name: "Marrakech Menara (RAK)", distanceKm: 5.2 }],
  },

  Zanzibar: {
    landmarks: [
      { name: "Stone Town", distanceKm: 48.2 },
      { name: "House of Wonders", distanceKm: 48.4 },
      { name: "Jozani Forest", distanceKm: 16.1 },
    ],
    restaurants: [
      { name: "The Rock Restaurant", distanceKm: 4.8 },
      { name: "Paje by Night", distanceKm: 0.4 },
    ],
    nature: [
      { name: "Paje Beach", distanceKm: 0.03 },
      { name: "Jozani Chwaka Bay National Park", distanceKm: 16.1 },
      { name: "Blue Lagoon", distanceKm: 11.4 },
    ],
    transit: [{ name: "Paje Village Daladala Stop", distanceKm: 0.5, mode: "bus" }],
    airports: [{ name: "Abeid Amani Karume International (ZNZ)", distanceKm: 46.8 }],
  },

  Accra: {
    landmarks: [
      { name: "A&C Mall", distanceKm: 1.2 },
      { name: "Kwame Nkrumah Memorial Park", distanceKm: 10.8 },
      { name: "Independence Square", distanceKm: 11.4 },
      { name: "Accra Arts Centre", distanceKm: 11.9 },
    ],
    restaurants: [
      { name: "Santoku", distanceKm: 1.4 },
      { name: "Buka Restaurant", distanceKm: 2.6 },
      { name: "Coco Lounge", distanceKm: 1.8 },
    ],
    nature: [
      { name: "Legon Botanical Gardens", distanceKm: 3.7 },
      { name: "Labadi Beach", distanceKm: 8.9 },
    ],
    transit: [{ name: "East Legon Trotro Station", distanceKm: 0.8, mode: "bus" }],
    airports: [{ name: "Kotoka International (ACC)", distanceKm: 7.4 }],
  },

  Nairobi: {
    landmarks: [
      { name: "Yaya Centre", distanceKm: 1.1 },
      { name: "Nairobi National Museum", distanceKm: 4.3 },
      { name: "Karen Blixen Museum", distanceKm: 12.6 },
      { name: "Giraffe Centre", distanceKm: 14.2 },
    ],
    restaurants: [
      { name: "Talisman", distanceKm: 11.8 },
      { name: "Mama Rocks", distanceKm: 1.6 },
      { name: "About Thyme", distanceKm: 2.2 },
    ],
    nature: [
      { name: "Nairobi Arboretum", distanceKm: 2.8 },
      { name: "Nairobi National Park", distanceKm: 8.1 },
      { name: "Ngong Hills", distanceKm: 22.4 },
    ],
    transit: [{ name: "Kilimani Matatu Stage", distanceKm: 0.5, mode: "bus" }],
    airports: [
      { name: "Jomo Kenyatta International (NBO)", distanceKm: 17.9 },
      { name: "Wilson Airport", distanceKm: 6.3 },
    ],
  },

  "Port Harcourt": {
    landmarks: [
      { name: "Port Harcourt Pleasure Park", distanceKm: 3.2 },
      { name: "Isaac Boro Park", distanceKm: 4.1 },
      { name: "Port Harcourt Tourist Beach", distanceKm: 6.8 },
    ],
    restaurants: [
      { name: "Genesis Restaurant", distanceKm: 1.9 },
      { name: "Cilantro", distanceKm: 2.4 },
    ],
    nature: [{ name: "Bonny River", distanceKm: 7.2 }],
    transit: [{ name: "Garrison Bus Stop", distanceKm: 2.1, mode: "bus" }],
    airports: [{ name: "Port Harcourt International (PHC)", distanceKm: 38.4 }],
  },
};

export function areaInfoFor(city: string): AreaInfo | null {
  return AREA_INFO[city] ?? null;
}

/** Sub-1km reads better in metres; above that, one decimal of a kilometre. */
export function formatDistance(km: number): string {
  if (km < 0.1) return `${Math.round(km * 1000)} m`;
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}
