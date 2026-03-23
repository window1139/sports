import fs from "fs";
import path from "path";

const JSON_DATA_PATH = path.join(process.cwd(), "app/api/_data/facilities.json");
const CSV_DATA_PATH = path.join(process.cwd(), "KS_PUBLIC_ALSFC_PROGRM_INFO_202510.csv");
const DEFAULT_RADIUS_KM = 10;

let facilitiesCache = null;

function parseCsv(text) {
  const rows = [];
  let current = "";
  let row = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      row.push(current);
      current = "";
    } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (current !== "" || row.length) row.push(current);
      if (row.length) rows.push(row);
      current = "";
      row = [];
    } else {
      current += ch;
    }
  }
  if (current !== "" || row.length) {
    row.push(current);
    rows.push(row);
  }
  return rows;
}

function tryFloat(value) {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function loadFromJson() {
  if (!fs.existsSync(JSON_DATA_PATH)) return null;
  const data = fs.readFileSync(JSON_DATA_PATH, "utf-8");
  return JSON.parse(data);
}

function loadFromCsv() {
  if (!fs.existsSync(CSV_DATA_PATH)) return null;
  const text = fs.readFileSync(CSV_DATA_PATH, "utf-8");
  const rows = parseCsv(text);
  const header = rows.shift() || [];
  const idx = (name) => header.indexOf(name);
  const nameIdx = idx("FCLTY_NM");
  const addrIdx = idx("FCLTY_ADDR");
  const latIdx = idx("FCLTY_LA");
  const lonIdx = idx("FCLTY_LO");
  const typeIdx = idx("FCLTY_TY_NM");
  const indutyIdx = idx("INDUTY_NM");
  const codeIdx = idx("INDUTY_CD");

  const seen = new Set();
  return rows.reduce((acc, row, i) => {
    const lat = tryFloat(row[latIdx]);
    const lon = tryFloat(row[lonIdx]);
    if (lat === null || lon === null) return acc;
    const key = `${row[nameIdx]}|${lat}|${lon}`;
    if (seen.has(key)) return acc;
    seen.add(key);
    acc.push({
      faci_cd: row[codeIdx] || `LOCAL_${i}`,
      faci_nm: row[nameIdx] || "이름 미상",
      ftype_nm: row[typeIdx] || row[indutyIdx] || "",
      addr: row[addrIdx] || "",
      faci_lat: lat,
      faci_lot: lon,
    });
    return acc;
  }, []);
}

function loadFacilities() {
  if (facilitiesCache) return facilitiesCache;
  facilitiesCache = loadFromJson();
  if (facilitiesCache && facilitiesCache.length) return facilitiesCache;
  facilitiesCache = loadFromCsv() || [];
  return facilitiesCache;
}

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371.0;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function getFacilitiesNearby(lat, lon, radiusKm = DEFAULT_RADIUS_KM) {
  const facilities = loadFacilities();
  const result = facilities
    .map((f) => ({
      ...f,
      distance_km: Math.round(haversine(lat, lon, f.faci_lat, f.faci_lot) * 100) / 100,
    }))
    .filter((f) => f.distance_km <= radiusKm)
    .sort((a, b) => (a.distance_km ?? 0) - (b.distance_km ?? 0));
  return result;
}

export function estimateCalories(goal, duration, intensity) {
  let base = 6;
  if (goal === "근력") base = 7;
  if (intensity === "강") base += 2;
  else if (intensity === "중") base += 1;
  return Math.round(base * duration);
}

export function generateRoutine(goal, duration, intensity) {
  const routine = [];
  const warmup = duration <= 40 ? 5 : 10;
  const stretch = 5;
  const mainTime = Math.max(duration - warmup - stretch, 10);
  const interval = intensity === "강" ? " (인터벌)" : "";
  let main = `${mainTime}분 유산소${interval}`;
  if (goal === "근력") main = `${mainTime}분 근력/코어${interval}`;
  else if (goal === "다이어트") main = `${mainTime}분 러닝머신/사이클 유산소${interval}`;
  routine.push(`${warmup}분 가벼운 걷기/워밍업`);
  routine.push(main);
  routine.push(`${stretch}분 전신 스트레칭`);
  return routine;
}

export function DEFAULT_RADIUS() {
  return DEFAULT_RADIUS_KM;
}
