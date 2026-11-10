/**
 * Curated Unsplash photo sets used for demo listings.
 *
 * All imagery is Unsplash-licensed stock. No Booking.com or Airbnb assets are
 * used anywhere in this project. If a remote image ever fails to load, the
 * <SafeImage> component degrades to a branded gradient rather than a broken box.
 */

const U = (id: string, w = 1600) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=80`;

export type PhotoSeed = { id: string; tag: string; alt: string };

export const PHOTO_SETS: Record<string, PhotoSeed[]> = {
  lagosPenthouse: [
    { id: "1560448204-e02f11c3d0e2", tag: "living", alt: "Open-plan living room with floor-to-ceiling windows" },
    { id: "1502672260266-1c1ef2d93688", tag: "living", alt: "Seating area with pale linen sofa and timber floors" },
    { id: "1540518614846-7eded433c457", tag: "bedroom", alt: "Main bedroom with upholstered headboard" },
    { id: "1584622650111-993a426fbf0a", tag: "bathroom", alt: "Marble bathroom with walk-in shower" },
    { id: "1556911220-bff31c812dba", tag: "kitchen", alt: "Galley kitchen with island seating" },
    { id: "1545324418-cc1a3fa10c00", tag: "view", alt: "Balcony overlooking the lagoon at dusk" },
  ],
  lekkiVilla: [
    { id: "1613490493576-7fde63acd811", tag: "exterior", alt: "Modern villa exterior with landscaped drive" },
    { id: "1600596542815-ffad4c1539a9", tag: "exterior", alt: "White villa facade with palm planting" },
    { id: "1600607687920-4e2a09cf159d", tag: "living", alt: "Double-height living space with gallery landing" },
    { id: "1600566753086-00f18fb6b3ea", tag: "bedroom", alt: "Guest bedroom with wide windows" },
    { id: "1566073771259-6a8506099945", tag: "bathroom", alt: "Family bathroom with twin basins" },
    { id: "1572331165267-854da2b10ccc", tag: "amenity", alt: "Private pool and terrace" },
  ],
  ikoyiHotel: [
    { id: "1566073771259-6a8506099945", tag: "bedroom", alt: "Deluxe king room with city outlook" },
    { id: "1631049307264-da0ec9d70304", tag: "bedroom", alt: "Twin room with writing desk" },
    { id: "1590490360182-c33d57733427", tag: "bathroom", alt: "Hotel bathroom in dark stone" },
    { id: "1551882547-ff40c63fe5fa", tag: "amenity", alt: "Rooftop pool deck at sunset" },
    { id: "1578683010236-d716f9a3f461", tag: "amenity", alt: "Hotel lobby lounge with warm lighting" },
    { id: "1414235077428-338989a2e8c0", tag: "amenity", alt: "Restaurant dining room" },
  ],
  abujaApartment: [
    { id: "1522708323590-d24dbb6b0267", tag: "living", alt: "Bright living room with rattan accents" },
    { id: "1586023492125-27b2c045efd7", tag: "living", alt: "Sofa and coffee table by the window" },
    { id: "1505693416388-ac5ce068fe85", tag: "bedroom", alt: "Bedroom with linen bedding" },
    { id: "1507652313519-d4e9174996dd", tag: "kitchen", alt: "Compact fitted kitchen" },
    { id: "1600210492486-724fe5c67fb0", tag: "bathroom", alt: "Shower room with patterned tile" },
  ],
  calabarResort: [
    { id: "1582719508461-905c673771fd", tag: "amenity", alt: "Resort pool framed by palms" },
    { id: "1520250497591-112f2f40a3f4", tag: "bedroom", alt: "Garden-view room with four-poster bed" },
    { id: "1540541338287-41700207dee6", tag: "exterior", alt: "Low-rise resort buildings among greenery" },
    { id: "1571003123894-1f0594d2b5d9", tag: "bathroom", alt: "Open bathroom with rain shower" },
    { id: "1439130490301-25e322d88054", tag: "view", alt: "Rainforest canopy behind the property" },
  ],
  capeTownLoft: [
    { id: "1512917774080-9991f1c4c750", tag: "exterior", alt: "Converted warehouse exterior" },
    { id: "1600585154340-be6161a56a0c", tag: "living", alt: "Loft living area with exposed brick" },
    { id: "1616486338812-3dadae4b4ace", tag: "bedroom", alt: "Mezzanine bedroom" },
    { id: "1584622781564-1d987f7333c1", tag: "bathroom", alt: "Concrete bathroom with black fittings" },
    { id: "1507525428034-b723cf961d3e", tag: "view", alt: "Beach a short walk from the loft" },
  ],
  zanzibarBeach: [
    { id: "1573843981267-be1999ff37cd", tag: "exterior", alt: "Thatched beach bungalow" },
    { id: "1540202404-a2f29016b523", tag: "bedroom", alt: "Bedroom with mosquito net and sea breeze" },
    { id: "1506929562872-bb421503ef21", tag: "view", alt: "White sand and turquoise water" },
    { id: "1544551763-46a013bb70d5", tag: "amenity", alt: "Shaded deck with loungers" },
    { id: "1551918120-9739cb430c6d", tag: "bathroom", alt: "Outdoor shower" },
  ],
  marrakechRiad: [
    { id: "1539020140153-e479b8c22e70", tag: "exterior", alt: "Riad courtyard with plunge pool" },
    { id: "1548013146-72479768bada", tag: "living", alt: "Tiled salon with low seating" },
    { id: "1578683010236-d716f9a3f461", tag: "bedroom", alt: "Bedroom with carved timber screen" },
    { id: "1527853787696-f7be74f2e39a", tag: "view", alt: "Rooftop terrace over the medina" },
    { id: "1596394516093-501ba68a0ba6", tag: "amenity", alt: "Breakfast laid out in the courtyard" },
  ],
  accraGuesthouse: [
    { id: "1555854877-bab0e564b8d5", tag: "exterior", alt: "Guesthouse garden frontage" },
    { id: "1598928506311-c55ded91a20c", tag: "living", alt: "Shared sitting room" },
    { id: "1560185007-cde436f6a4d0", tag: "bedroom", alt: "Private room with ensuite" },
    { id: "1595576508898-0ad5c879a061", tag: "bathroom", alt: "Ensuite bathroom" },
  ],
  nairobiStudio: [
    { id: "1536376072261-38c75010e6c9", tag: "living", alt: "Studio with city view" },
    { id: "1598928636135-d146006ff4be", tag: "bedroom", alt: "Sleeping area with blackout blinds" },
    { id: "1556909114-f6e7ad7d3136", tag: "living", alt: "Work desk by the window" },
    { id: "1484154218962-a197022b5858", tag: "kitchen", alt: "Kitchenette" },
  ],
  josCabin: [
    { id: "1449158743715-0a90ebb6d2d8", tag: "exterior", alt: "Timber cabin on the plateau" },
    { id: "1518732714860-b62714ce0c59", tag: "living", alt: "Wood-lined living room with stove" },
    { id: "1560185893-a55cbc8c57e8", tag: "bedroom", alt: "Loft bedroom under the eaves" },
    { id: "1509316785289-025f5b846b35", tag: "view", alt: "Hills at sunrise" },
  ],
  lisbonApartment: [
    { id: "1555636222-cae831e670b3", tag: "exterior", alt: "Tiled Lisbon facade" },
    { id: "1493809842364-78817add7ffb", tag: "living", alt: "Living room with parquet and tall windows" },
    { id: "1617103996702-96ff29b1c467", tag: "bedroom", alt: "Bedroom with wrought-iron balcony" },
    { id: "1600566752355-35792bedcfea", tag: "kitchen", alt: "Compact kitchen with original tiles" },
    { id: "1513735492246-483525079686", tag: "view", alt: "Rooftops down to the river" },
  ],
  dubaiSuite: [
    { id: "1578683010236-d716f9a3f461", tag: "living", alt: "Suite lounge with skyline view" },
    { id: "1590490360182-c33d57733427", tag: "bathroom", alt: "Marble bathroom with soaking tub" },
    { id: "1551882547-ff40c63fe5fa", tag: "amenity", alt: "Infinity pool above the city" },
    { id: "1582719478250-c89cae4dc85b", tag: "bedroom", alt: "King bedroom with blackout drapes" },
  ],
  portHarcourtFlat: [
    { id: "1630699144867-37acec97df5a", tag: "living", alt: "Serviced flat lounge" },
    { id: "1586105251261-72a756497a11", tag: "bedroom", alt: "Bedroom with built-in wardrobes" },
    { id: "1600121848594-d8644e57abab", tag: "kitchen", alt: "Open kitchen with breakfast bar" },
    { id: "1604709177225-055f99402ea3", tag: "bathroom", alt: "Guest bathroom" },
  ],
};

export function photoUrl(id: string, w = 1600) {
  return U(id, w);
}

/** Destination hero imagery, keyed by city slug. */
export const DESTINATION_PHOTOS: Record<string, string> = {
  lagos: U("1618828665011-0abd973f7bb8", 1200),
  // Replaced: the previous Abuja and Accra IDs 404'd upstream.
  abuja: U("1523050854058-8df90110c9f1", 1200),
  "port-harcourt": U("1591604466107-ec97de577aff", 1200),
  calabar: U("1516026672322-bc52d61a55d5", 1200),
  jos: U("1464822759023-fed622ff2c3b", 1200),
  "cape-town": U("1580060839134-75a5edca2e99", 1200),
  accra: U("1504214208698-ea1916a2195a", 1200),
  nairobi: U("1611348586804-61bf6c080437", 1200),
  zanzibar: U("1518548419970-58e3b4079ab2", 1200),
  marrakech: U("1539020140153-e479b8c22e70", 1200),
  lisbon: U("1555881400-74d7acaacd8b", 1200),
  dubai: U("1512453979798-5ea266f8880c", 1200),
};

/** Demo avatars. */
export const AVATARS: Record<string, string> = {
  adaeze: U("1494790108377-be9c29b29330", 320),
  tunde: U("1500648767791-00dcc994a43e", 320),
  chidinma: U("1534528741775-53994a69daeb", 320),
  emeka: U("1506794778202-cad84cf45f1d", 320),
  fatima: U("1544005313-94ddf0286df2", 320),
  olumide: U("1472099645785-5658abf4ff4e", 320),
  zainab: U("1438761681033-6461ffad8d80", 320),
  kwame: U("1507003211169-0a1dd7228f2d", 320),
  sofia: U("1517841905240-472988babdf9", 320),
  daniel: U("1519085360753-af0119f7cbe7", 320),
  grace: U("1573496359142-b8d87734a5a2", 320),
  ibrahim: U("1552374196-c4e7ffc6e126", 320),
};
