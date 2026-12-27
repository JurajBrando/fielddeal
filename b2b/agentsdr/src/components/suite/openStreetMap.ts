/** Businesses from OpenStreetMap, through its free public search servers. The tags for each trade are Lead Studio's. */
const SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

/** What people call it, in English and Slovak, and the tags that mean it. */
export const TRADES: Array<{ name: string; words: string; tags: string[] }> = [
  { name: "Roofers", words: "roof gutter strech", tags: ["craft=roofer"] },
  { name: "Plumbers", words: "plumb instalater vodoinstal", tags: ["craft=plumber"] },
  { name: "Electricians", words: "electric elektrik", tags: ["craft=electrician"] },
  { name: "Builders", words: "build construct stavb", tags: ["craft=builder", "office=construction_company"] },
  { name: "Metalworkers", words: "metal steel zamoc fence gate plot bran", tags: ["craft=metal_construction", "craft=blacksmith", "craft=locksmith", "shop=fencing"] },
  { name: "Painters", words: "paint maliar", tags: ["craft=painter"] },
  { name: "Carpenters", words: "carpent joiner stolar tesar", tags: ["craft=carpenter", "craft=joiner"] },
  { name: "Heating and air conditioning", words: "hvac heating kuren klimatiz", tags: ["craft=hvac", "craft=heating_engineer"] },
  { name: "Window makers", words: "window okn", tags: ["craft=window_construction", "shop=windows"] },
  { name: "Gardeners", words: "garden landscap zahrad", tags: ["craft=gardener", "shop=garden_centre"] },
  { name: "Cleaning companies", words: "clean uprat", tags: ["craft=cleaning", "office=cleaning", "shop=cleaning"] },
  { name: "Dentists", words: "dentist dental zubar stomatolog", tags: ["amenity=dentist", "healthcare=dentist"] },
  { name: "Doctors and clinics", words: "doctor clinic lekar ambulanc", tags: ["amenity=doctors", "amenity=clinic"] },
  { name: "Vets", words: "vet veterin", tags: ["amenity=veterinary"] },
  { name: "Restaurants", words: "restaurant restaurac", tags: ["amenity=restaurant"] },
  { name: "Cafés and bars", words: "cafe coffee bar pub kaviar", tags: ["amenity=cafe", "amenity=bar", "amenity=pub"] },
  { name: "Hotels and guest houses", words: "hotel guest penzion", tags: ["tourism=hotel", "tourism=guest_house"] },
  { name: "Hairdressers", words: "hair barber kadern", tags: ["shop=hairdresser"] },
  { name: "Beauty and massage", words: "beauty spa massage kozmet masaz", tags: ["shop=beauty", "shop=massage", "leisure=spa"] },
  { name: "Gyms", words: "gym fitness posilnov", tags: ["leisure=fitness_centre"] },
  { name: "Accountants", words: "account tax bookkeep uctov", tags: ["office=accountant", "office=tax_advisor"] },
  { name: "Lawyers", words: "law legal advokat pravnik", tags: ["office=lawyer", "office=notary"] },
  { name: "Estate agents", words: "estate realit", tags: ["office=estate_agent"] },
  { name: "Insurance", words: "insur poist", tags: ["office=insurance"] },
  { name: "Marketing and software", words: "marketing advertis software web it", tags: ["office=advertising_agency", "office=marketing", "office=it"] },
  { name: "Car repair and tyres", words: "car mechanic tyre autoservis pneu", tags: ["shop=car_repair", "shop=tyres"] },
  { name: "Car dealers", words: "dealer autobazar", tags: ["shop=car"] },
  { name: "Hardware and building shops", words: "hardware doityourself stavebnin zelez", tags: ["shop=doityourself", "shop=hardware", "shop=trade", "shop=building_materials"] },
  { name: "Furniture shops", words: "furniture nabyt", tags: ["shop=furniture"] },
];
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function tagsFor(text: string): string[] {
  const typed = plain(text).split(/[^a-z0-9]+/).filter(Boolean);
  const found = TRADES.filter((trade) => plain(trade.name) === plain(text.trim()) || trade.words.split(" ").some((word) => typed.some((part) => (word.length > 3 ? part.startsWith(word) : part === word)))).flatMap((trade) => trade.tags);
  if (found.length) return [...new Set(found)];
  const word = text.trim().replace(/[^\p{L}\p{N} -]/gu, "").slice(0, 40); // anything else: in the name, or the trade's own tag
  return word ? ["name", "craft", "shop", "office"].map((key) => `${key}~${word}`) : [];
}

export function overpassQuery(tags: string[], area: { type: string; id: number; box: number[] }, limit: number): string {
  const parts = tags.map((tag) => {
    const like = tag.includes("~");
    const [key, value] = tag.split(like ? "~" : "=");
    return `nwr["${key}"${like ? "~" : "="}"${value}"${like ? ",i" : ""}][name]`;
  });
  // A country, region or town has an outline of its own; anything smaller has only a box around it.
  const outline = area.type === "relation";
  const where = outline ? "(area.a)" : `(${area.box.join(",")})`;
  return `[out:json][timeout:120];${outline ? `area(${3_600_000_000 + area.id})->.a;` : ""}(${parts.map((part) => `${part}${where};`).join("")});out center tags ${limit};`;
}

export type OsmRow = { name: string; category: string; street: string; city: string; phone: string; email: string; website: string; map: string };
type Element = { type: string; id: number; tags?: Record<string, string> };

export function osmRows(elements: Element[]): OsmRow[] {
  const seen = new Set<string>();
  return elements.flatMap(({ type, id, tags = {} }) => {
    const first = (...keys: string[]) => keys.map((key) => tags[key]?.split(";")[0].trim()).find(Boolean) ?? "";
    const row = { name: first("name"), category: first("craft", "office", "shop", "amenity", "tourism", "healthcare", "leisure").replace(/_/g, " "), street: [tags["addr:street"] ?? tags["addr:place"], tags["addr:housenumber"] ?? tags["addr:conscriptionnumber"]].filter(Boolean).join(" "), city: first("addr:city"), phone: first("phone", "contact:phone", "contact:mobile", "mobile"), email: first("email", "contact:email").toLowerCase(), website: first("website", "contact:website", "url"), map: `https://www.openstreetmap.org/${type}/${id}` };
    const key = `${row.name}|${row.street}|${row.city}`.toLowerCase();
    if (!row.name || seen.has(key)) return [];
    seen.add(key);
    return [row];
  });
}

export async function searchOsm(what: string, where: string, limit: number, signal: AbortSignal): Promise<{ place: string; rows: OsmRow[] }> {
  const found = await fetch(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: where, format: "json", limit: "1" })}`, { signal });
  if (!found.ok) throw new Error("The map's place search is busy. Try again in a minute.");
  const [place] = (await found.json()) as Array<{ osm_type: string; osm_id: number; display_name: string; boundingbox: string[] }>;
  if (!place) throw new Error(`OpenStreetMap doesn't know a place called “${where}”.`);
  const [south, north, west, east] = place.boundingbox.map(Number);
  const query = overpassQuery(tagsFor(what), { type: place.osm_type, id: place.osm_id, box: [south, west, north, east] }, limit);
  for (const server of SERVERS) {
    signal.throwIfAborted();
    try {
      const response = await fetch(server, { method: "POST", body: new URLSearchParams({ data: query }), signal: AbortSignal.any([signal, AbortSignal.timeout(130_000)]) });
      if (!response.ok) continue;
      const data = (await response.json()) as { elements: Element[]; remark?: string };
      if (data.remark && !data.elements.length) continue; // it ran out of time
      return { place: place.display_name, rows: osmRows(data.elements) };
    } catch {
      signal.throwIfAborted();
    }
  }
  throw new Error("OpenStreetMap's free search servers are busy. Try again in a minute, or a smaller area.");
}
