import { NextResponse } from "next/server";
import {
  getFacilitiesNearby,
  generateRoutine,
  estimateCalories,
  DEFAULT_RADIUS,
} from "../_lib/facilityData";

export async function POST(request) {
  const body = await request.json();
  const { lat, lon, goal, duration, intensity } = body || {};

  if (![lat, lon, goal, duration, intensity].every((v) => v !== undefined && v !== null)) {
    return NextResponse.json({ error: "lat, lon, goal, duration, intensity가 모두 필요합니다." }, { status: 400 });
  }

  const radius = DEFAULT_RADIUS();
  const nearby = getFacilitiesNearby(Number(lat), Number(lon), radius);
  const selected = nearby[0] || null;
  const routine = generateRoutine(goal, Number(duration), intensity);
  const estimated_calories = estimateCalories(goal, Number(duration), intensity);

  return NextResponse.json({
    selected_facility: selected,
    routine,
    estimated_calories,
  });
}
