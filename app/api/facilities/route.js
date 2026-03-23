import { NextResponse } from "next/server";
import { getFacilitiesNearby, DEFAULT_RADIUS } from "../_lib/facilityData";

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const lat = Number(searchParams.get("lat"));
  const lon = Number(searchParams.get("lon"));
  const radius = Number(searchParams.get("radius_km")) || DEFAULT_RADIUS();

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return NextResponse.json({ error: "lat, lon 쿼리 파라미터가 필요합니다." }, { status: 400 });
  }

  const facilities = getFacilitiesNearby(lat, lon, radius);
  return NextResponse.json(facilities);
}
