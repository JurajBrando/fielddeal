import { expect, it, vi } from "vitest";
vi.mock("maplibre-gl", () => ({ default: {} }));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
import { pastPhotos, tileAt } from "../src/features/measure/PastPhotos";

it("lists only the releases where the picture of the spot changed", async () => {
  const releases = Object.fromEntries([10, 11, 12, 13].map((id) => [id, { itemTitle: `World Imagery (Wayback 20${id}-01-15)`, itemURL: `https://x/${id}/{level}/{row}/{col}` }]));
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    if (String(url).endsWith("waybackconfig.json")) return new Response(JSON.stringify(releases));
    asked.push(/tilemap\/(\d+)/.exec(String(url))![1]!);
    // 13's picture came in with 12; 11 is its own; 10 has none here.
    return new Response(JSON.stringify(/tilemap\/13/.test(String(url)) ? { data: [1], select: [12] } : /tilemap\/11/.test(String(url)) ? { data: [1] } : { data: [0] }));
  }) as unknown as typeof fetch;
  const found = await pastPhotos(18.08, 48.31, fetcher);
  expect(found.map((p) => p.date)).toEqual(["2012-01-15", "2011-01-15"]);
  expect(found[0]!.tiles).toBe("https://x/12/{z}/{y}/{x}");
  expect(asked).toEqual(["13", "11", "10"]);
  expect(tileAt(0, 0, 1)).toEqual({ x: 1, y: 1 });
});
