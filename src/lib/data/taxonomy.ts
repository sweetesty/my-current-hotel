import type { PropertyCategory, PropertyTypeKey, CancellationTier } from "./types";

/* --------------------------------------------------------------- amenities */

export type AmenityGroupKey =
  | "popular"
  | "bathroom"
  | "bedroom"
  | "kitchen"
  | "entertainment"
  | "outdoor"
  | "parking"
  | "services"
  | "safety"
  | "accessibility";

export type Amenity = {
  key: string;
  label: string;
  group: AmenityGroupKey;
  /** lucide-react icon name, resolved by <AmenityIcon /> */
  icon: string;
  isFilterable: boolean;
  isHighlight?: boolean;
};

export const AMENITY_GROUPS: { key: AmenityGroupKey; label: string }[] = [
  { key: "popular", label: "Most popular" },
  { key: "bathroom", label: "Bathroom" },
  { key: "bedroom", label: "Bedroom & laundry" },
  { key: "kitchen", label: "Kitchen & dining" },
  { key: "entertainment", label: "Entertainment" },
  { key: "outdoor", label: "Outdoors & views" },
  { key: "parking", label: "Parking & transport" },
  { key: "services", label: "Services" },
  { key: "safety", label: "Safety" },
  { key: "accessibility", label: "Accessibility" },
];

export const AMENITIES: Amenity[] = [
  // popular
  { key: "wifi", label: "Fast Wi-Fi", group: "popular", icon: "Wifi", isFilterable: true, isHighlight: true },
  { key: "air_conditioning", label: "Air conditioning", group: "popular", icon: "Wind", isFilterable: true, isHighlight: true },
  { key: "pool", label: "Swimming pool", group: "popular", icon: "Waves", isFilterable: true, isHighlight: true },
  { key: "kitchen", label: "Kitchen", group: "popular", icon: "CookingPot", isFilterable: true, isHighlight: true },
  { key: "free_parking", label: "Free parking", group: "popular", icon: "CircleParking", isFilterable: true, isHighlight: true },
  { key: "workspace", label: "Dedicated workspace", group: "popular", icon: "Laptop", isFilterable: true, isHighlight: true },
  { key: "generator", label: "Backup power / generator", group: "popular", icon: "Zap", isFilterable: true, isHighlight: true },
  { key: "gym", label: "Gym", group: "popular", icon: "Dumbbell", isFilterable: true },
  { key: "breakfast", label: "Breakfast included", group: "popular", icon: "Croissant", isFilterable: true },
  { key: "pet_friendly", label: "Pets allowed", group: "popular", icon: "PawPrint", isFilterable: true },

  // bathroom
  { key: "hot_water", label: "Hot water", group: "bathroom", icon: "Droplets", isFilterable: false },
  { key: "bathtub", label: "Bathtub", group: "bathroom", icon: "Bath", isFilterable: true },
  { key: "hair_dryer", label: "Hair dryer", group: "bathroom", icon: "Wind", isFilterable: false },
  { key: "toiletries", label: "Toiletries", group: "bathroom", icon: "SprayCan", isFilterable: false },

  // bedroom
  { key: "washer", label: "Washing machine", group: "bedroom", icon: "WashingMachine", isFilterable: true },
  { key: "dryer", label: "Dryer", group: "bedroom", icon: "Shirt", isFilterable: false },
  { key: "iron", label: "Iron", group: "bedroom", icon: "Shirt", isFilterable: false },
  { key: "bed_linen", label: "Bed linen & towels", group: "bedroom", icon: "BedDouble", isFilterable: false },
  { key: "blackout", label: "Blackout curtains", group: "bedroom", icon: "Moon", isFilterable: false },

  // kitchen
  { key: "fridge", label: "Refrigerator", group: "kitchen", icon: "Refrigerator", isFilterable: false },
  { key: "microwave", label: "Microwave", group: "kitchen", icon: "Microwave", isFilterable: false },
  { key: "cooker", label: "Gas cooker", group: "kitchen", icon: "Flame", isFilterable: false },
  { key: "dishwasher", label: "Dishwasher", group: "kitchen", icon: "Utensils", isFilterable: true },
  { key: "coffee", label: "Coffee maker", group: "kitchen", icon: "Coffee", isFilterable: false },
  { key: "dining_table", label: "Dining table", group: "kitchen", icon: "Armchair", isFilterable: false },

  // entertainment
  { key: "tv", label: "Smart TV", group: "entertainment", icon: "Tv", isFilterable: true },
  { key: "streaming", label: "Netflix / streaming", group: "entertainment", icon: "MonitorPlay", isFilterable: false },
  { key: "sound_system", label: "Sound system", group: "entertainment", icon: "Speaker", isFilterable: false },
  { key: "books", label: "Books & games", group: "entertainment", icon: "BookOpen", isFilterable: false },

  // outdoor
  { key: "balcony", label: "Balcony", group: "outdoor", icon: "Building2", isFilterable: true },
  { key: "garden", label: "Garden", group: "outdoor", icon: "Trees", isFilterable: true },
  { key: "bbq", label: "Barbecue", group: "outdoor", icon: "Flame", isFilterable: false },
  { key: "beach_access", label: "Beach access", group: "outdoor", icon: "Umbrella", isFilterable: true },
  { key: "terrace", label: "Rooftop terrace", group: "outdoor", icon: "Sun", isFilterable: true },
  { key: "sea_view", label: "Sea view", group: "outdoor", icon: "Waves", isFilterable: true },

  // parking
  { key: "secure_parking", label: "Secure parking", group: "parking", icon: "ShieldCheck", isFilterable: true },
  { key: "ev_charger", label: "EV charger", group: "parking", icon: "BatteryCharging", isFilterable: true },
  { key: "airport_shuttle", label: "Airport shuttle", group: "parking", icon: "PlaneTakeoff", isFilterable: true },

  // services
  { key: "self_checkin", label: "Self check-in", group: "services", icon: "KeyRound", isFilterable: true },
  { key: "24h_reception", label: "24-hour reception", group: "services", icon: "Clock", isFilterable: true },
  { key: "daily_housekeeping", label: "Daily housekeeping", group: "services", icon: "Sparkles", isFilterable: true },
  { key: "concierge", label: "Concierge", group: "services", icon: "ConciergeBell", isFilterable: false },
  { key: "room_service", label: "Room service", group: "services", icon: "UtensilsCrossed", isFilterable: false },
  { key: "long_stay", label: "Long-stay friendly", group: "services", icon: "CalendarRange", isFilterable: false },

  // safety
  { key: "smoke_alarm", label: "Smoke alarm", group: "safety", icon: "AlarmSmoke", isFilterable: false },
  { key: "fire_extinguisher", label: "Fire extinguisher", group: "safety", icon: "FireExtinguisher", isFilterable: false },
  { key: "first_aid", label: "First aid kit", group: "safety", icon: "BriefcaseMedical", isFilterable: false },
  { key: "security_24h", label: "24-hour security", group: "safety", icon: "ShieldCheck", isFilterable: true },
  { key: "cctv", label: "CCTV in common areas", group: "safety", icon: "Cctv", isFilterable: false },
  { key: "safe", label: "In-room safe", group: "safety", icon: "Lock", isFilterable: false },

  // accessibility
  { key: "step_free", label: "Step-free access", group: "accessibility", icon: "Accessibility", isFilterable: true },
  { key: "lift", label: "Lift", group: "accessibility", icon: "ArrowUpDown", isFilterable: true },
  { key: "wide_doorway", label: "Wide doorways", group: "accessibility", icon: "DoorOpen", isFilterable: true },
  { key: "grab_rails", label: "Bathroom grab rails", group: "accessibility", icon: "Grip", isFilterable: true },

  // Added in 0104 — read against Booking.com's own list.
  //
  // Their kitchen granularity is right: a counter with a kettle is not a
  // kitchen, and a guest booking a month on "Kitchen" who finds a
  // kitchenette has been mis-sold.
  { key: "kitchenette", label: "Kitchenette", group: "kitchen", icon: "CookingPot", isFilterable: false },
  { key: "kitchenware", label: "Pots, pans & crockery", group: "kitchen", icon: "Utensils", isFilterable: false },
  { key: "electric_kettle", label: "Electric kettle", group: "kitchen", icon: "CupSoda", isFilterable: false },

  // Their list has no word for any of these, and on this market they are
  // among the first things a guest checks.
  { key: "inverter", label: "Inverter / solar backup", group: "popular", icon: "BatteryCharging", isFilterable: true },
  { key: "borehole", label: "Borehole / running water", group: "services", icon: "Droplets", isFilterable: true },
  { key: "prepaid_meter", label: "Prepaid electricity meter", group: "services", icon: "Gauge", isFilterable: false },
  { key: "water_heater", label: "Water heater", group: "bathroom", icon: "Flame", isFilterable: false },

  // "24-hour security" reads as a hotel desk. These are the questions people
  // actually ask about a compound.
  { key: "gated_compound", label: "Gated compound", group: "safety", icon: "DoorClosed", isFilterable: false },
  { key: "estate_security", label: "Estate security / gatemen", group: "safety", icon: "ShieldCheck", isFilterable: false },
];

export const AMENITY_BY_KEY = Object.fromEntries(AMENITIES.map((a) => [a.key, a])) as Record<string, Amenity>;

export function amenityLabel(key: string) {
  return AMENITY_BY_KEY[key]?.label ?? key;
}

/* ---------------------------------------------------------- property types */

export const PROPERTY_TYPES: {
  key: PropertyTypeKey;
  label: string;
  category: PropertyCategory;
  icon: string;
  description: string;
}[] = [
  { key: "apartment", label: "Apartment", category: "entire_place", icon: "Building2", description: "A self-contained flat, yours for the stay" },
  { key: "villa", label: "Villa", category: "entire_place", icon: "Home", description: "A standalone house, usually with outdoor space" },
  { key: "serviced_apartment", label: "Serviced apartment", category: "entire_place", icon: "BellRing", description: "Apartment living with hotel-style housekeeping" },
  { key: "hotel_room", label: "Hotel room", category: "hotel", icon: "Hotel", description: "A room in a staffed hotel" },
  { key: "boutique_hotel", label: "Boutique hotel", category: "hotel", icon: "Gem", description: "Small, design-led, individually run" },
  { key: "resort", label: "Resort", category: "hotel", icon: "Palmtree", description: "Full-service property with on-site leisure" },
  { key: "guesthouse", label: "Guesthouse", category: "private_room", icon: "DoorOpen", description: "A private room in a small, hosted property" },
  { key: "cabin", label: "Cabin & lodge", category: "entire_place", icon: "TreePine", description: "Rural or nature-side, built for quiet" },
  { key: "hostel_bed", label: "Hostel bed", category: "shared_room", icon: "BedSingle", description: "A bed in a shared dorm room" },
  { key: "unique_stay", label: "Unique stay", category: "entire_place", icon: "Sparkles", description: "Boats, treehouses, domes and other one-offs" },
];

export const PROPERTY_TYPE_BY_KEY = Object.fromEntries(
  PROPERTY_TYPES.map((t) => [t.key, t]),
) as Record<PropertyTypeKey, (typeof PROPERTY_TYPES)[number]>;

export const PROPERTY_CATEGORIES: { key: PropertyCategory; label: string; description: string }[] = [
  { key: "entire_place", label: "Entire place", description: "You get the whole property to yourself" },
  { key: "private_room", label: "Private room", description: "Your own room, some shared spaces" },
  { key: "shared_room", label: "Shared room", description: "A bed in a room shared with others" },
  { key: "hotel", label: "Hotel", description: "A room in a professionally staffed hotel" },
];

/* --------------------------------------------------- cancellation policies */

export const CANCELLATION_POLICIES: Record<
  CancellationTier,
  { label: string; summary: string; rules: { cutoffHoursBefore: number; refundPct: number }[] }
> = {
  flexible: {
    label: "Flexible",
    summary: "Full refund up to 24 hours before check-in.",
    rules: [
      { cutoffHoursBefore: 24, refundPct: 100 },
      { cutoffHoursBefore: 0, refundPct: 0 },
    ],
  },
  moderate: {
    label: "Moderate",
    summary: "Full refund up to 5 days before check-in, then 50% up to 24 hours before.",
    rules: [
      { cutoffHoursBefore: 120, refundPct: 100 },
      { cutoffHoursBefore: 24, refundPct: 50 },
      { cutoffHoursBefore: 0, refundPct: 0 },
    ],
  },
  firm: {
    label: "Firm",
    summary: "Full refund up to 14 days before check-in, then 50% up to 7 days before.",
    rules: [
      { cutoffHoursBefore: 336, refundPct: 100 },
      { cutoffHoursBefore: 168, refundPct: 50 },
      { cutoffHoursBefore: 0, refundPct: 0 },
    ],
  },
  strict: {
    label: "Strict",
    summary: "50% refund up to 7 days before check-in. No refund after that.",
    rules: [
      { cutoffHoursBefore: 168, refundPct: 50 },
      { cutoffHoursBefore: 0, refundPct: 0 },
    ],
  },
  non_refundable: {
    label: "Non-refundable",
    summary: "This rate cannot be refunded or changed after booking.",
    rules: [{ cutoffHoursBefore: 0, refundPct: 0 }],
  },
};

/* --------------------------------------------------------------- languages */

export const LANGUAGES = [
  { code: "en", label: "English", native: "English" },
  { code: "fr", label: "French", native: "Français" },
  { code: "pt", label: "Portuguese", native: "Português" },
  { code: "es", label: "Spanish", native: "Español" },
  { code: "ar", label: "Arabic", native: "العربية", rtl: true },
  { code: "sw", label: "Swahili", native: "Kiswahili" },
  { code: "yo", label: "Yoruba", native: "Yorùbá" },
  { code: "ha", label: "Hausa", native: "Hausa" },
  { code: "ig", label: "Igbo", native: "Igbo" },
] as const;
