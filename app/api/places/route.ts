import { NextResponse } from "next/server";
import type { PlaceCategory, SearchBounds } from "@/lib/overpass";
import { searchByKeyword, searchByTopic } from "@/lib/places";

const CATEGORIES: PlaceCategory[] = ["all", "cafe", "hotel", "restaurant", "sightseeing", "onsen", "convenience"];
/** 検索範囲の上限(度)。約150km四方 */
const MAX_SPAN = 1.5;

function readBounds(value: unknown): SearchBounds | "INVALID" | "TOO_WIDE" {
  const b = (value ?? {}) as Record<string, unknown>;
  const { south, west, north, east } = b;
  if (![south, west, north, east].every((v) => Number.isFinite(v))) return "INVALID";
  const box = { south, west, north, east } as SearchBounds;
  if (box.south < -90 || box.north > 90 || box.west < -180 || box.east > 180) return "INVALID";
  if (box.south >= box.north || box.west >= box.east) return "INVALID";
  if (box.north - box.south > MAX_SPAN || box.east - box.west > MAX_SPAN) return "TOO_WIDE";
  return box;
}

export async function POST(req: Request) {
  try {
    const { action, bounds, category, keyword } = (await req.json().catch(() => ({}))) ?? {};
    const box = readBounds(bounds);
    if (box === "INVALID") return NextResponse.json({ error: "Invalid bounds parameter" }, { status: 400 });
    if (box === "TOO_WIDE") return NextResponse.json({ places: [], error: "AREA_TOO_WIDE" });

    if (action === "keyword") {
      if (typeof keyword !== "string" || keyword.length > 50) {
        return NextResponse.json({ error: "Invalid keyword parameter" }, { status: 400 });
      }
      return NextResponse.json(await searchByKeyword(box, keyword));
    }

    const topic = CATEGORIES.includes(category) ? (category as PlaceCategory) : "all";
    return NextResponse.json(await searchByTopic(box, topic));
  } catch (error) {
    console.error("API /api/places error:", error);
    return NextResponse.json({ places: [], error: "Search failed" }, { status: 500 });
  }
}
