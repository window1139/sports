"""
FitRoutine FastAPI backend with SQLite.
"""
from __future__ import annotations
import csv, math, os, sqlite3
from contextlib import contextmanager
from datetime import datetime
from typing import Any, Dict, List, Optional

import requests
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = os.path.dirname(__file__)
DB_PATH = os.path.join(BASE_DIR, "fitroutine.db")
DATASET_PATH = os.path.join(BASE_DIR, "KS_PUBLIC_ALSFC_PROGRM_INFO_202510.csv")
KSPO_BASE_URL = "https://apis.data.go.kr/B551014/SRVC_API_SFMS_FACI"
DEFAULT_RADIUS_KM = 3.0
INMEM_FACILITIES: List[Dict[str, Any]] = []


def init_db():
    conn = sqlite3.connect(DB_PATH)
    try:
        cur = conn.cursor()
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS facilities (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                faci_cd TEXT UNIQUE,
                faci_nm TEXT,
                ftype_nm TEXT,
                fcob_nm TEXT,
                addr_ctpv_nm TEXT,
                addr_cp_nm TEXT,
                faci_addr TEXT,
                faci_lat REAL,
                faci_lot REAL,
                faci_stat_nm TEXT,
                inout_gbn_nm TEXT,
                faci_tel_no TEXT
            );
            """
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS user_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_lat REAL,
                user_lon REAL,
                goal TEXT,
                duration INTEGER,
                intensity TEXT,
                created_at DATETIME
            );
            """
        )
        conn.commit()
    finally:
        conn.close()


@contextmanager
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def try_float(value: Any) -> Optional[float]:
    try:
        if value is None or value == "":
            return None
        return float(value)
    except (ValueError, TypeError):
        return None


def load_local_dataset(path: str = DATASET_PATH) -> List[Dict[str, Any]]:
    """
    Load facility rows from the provided KSPO CSV so we can serve facilities without a live API.
    """
    if not os.path.exists(path):
        return []
    facilities: List[Dict[str, Any]] = []
    seen_keys = set()
    with open(path, encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for idx, row in enumerate(reader):
            lat = try_float(row.get("FCLTY_LA"))
            lon = try_float(row.get("FCLTY_LO"))
            if lat is None or lon is None:
                continue
            key = (row.get("FCLTY_NM"), lat, lon)
            if key in seen_keys:
                continue
            seen_keys.add(key)
            facilities.append(
                {
                    "faci_cd": row.get("INDUTY_CD") or f"LOCAL_{idx}",
                    "faci_nm": row.get("FCLTY_NM") or "이름 미상",
                    "ftype_nm": row.get("FCLTY_TY_NM") or row.get("INDUTY_NM"),
                    "addr": row.get("FCLTY_ADDR") or row.get("SIGNGU_NM"),
                    "faci_lat": lat,
                    "faci_lot": lon,
                }
            )
    return facilities


class FacilityOut(BaseModel):
    faci_cd: str
    faci_nm: str
    ftype_nm: Optional[str] = None
    addr: Optional[str] = None
    lat: Optional[float] = Field(None, alias="faci_lat")
    lon: Optional[float] = Field(None, alias="faci_lot")
    distance_km: Optional[float] = None

    class Config:
        allow_population_by_field_name = True


class RecommendRequest(BaseModel):
    lat: float
    lon: float
    goal: str
    duration: int
    intensity: str


class EnvironmentResponse(BaseModel):
    weather: str
    temperature: float
    pm10: float
    pm25: float
    outdoor_ok: bool


app = FastAPI(title="FitRoutine API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory=BASE_DIR), name="static")


def haversine(lat1, lon1, lat2, lon2):
    R = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return R * c


def upsert_facility(conn, item):
    conn.execute(
        """
        INSERT INTO facilities (
            faci_cd, faci_nm, ftype_nm, fcob_nm, addr_ctpv_nm, addr_cp_nm, faci_addr,
            faci_lat, faci_lot, faci_stat_nm, inout_gbn_nm, faci_tel_no
        ) VALUES (
            :faci_cd, :faci_nm, :ftype_nm, :fcob_nm, :addr_ctpv_nm, :addr_cp_nm,
            :faci_addr, :faci_lat, :faci_lot, :faci_stat_nm, :inout_gbn_nm, :faci_tel_no
        )
        ON CONFLICT(faci_cd) DO UPDATE SET
            faci_nm=excluded.faci_nm,
            ftype_nm=excluded.ftype_nm,
            fcob_nm=excluded.fcob_nm,
            addr_ctpv_nm=excluded.addr_ctpv_nm,
            addr_cp_nm=excluded.addr_cp_nm,
            faci_addr=excluded.faci_addr,
            faci_lat=excluded.faci_lat,
            faci_lot=excluded.faci_lot,
            faci_stat_nm=excluded.faci_stat_nm,
            inout_gbn_nm=excluded.inout_gbn_nm,
            faci_tel_no=excluded.faci_tel_no;
        """,
        {
            "faci_cd": item.get("faci_cd"),
            "faci_nm": item.get("faci_nm"),
            "ftype_nm": item.get("ftype_nm"),
            "fcob_nm": item.get("fcob_nm"),
            "addr_ctpv_nm": item.get("addr_ctpv_nm"),
            "addr_cp_nm": item.get("addr_cp_nm"),
            "faci_addr": item.get("faci_addr"),
            "faci_lat": item.get("faci_lat"),
            "faci_lot": item.get("faci_lot"),
            "faci_stat_nm": item.get("faci_stat_nm"),
            "inout_gbn_nm": item.get("inout_gbn_nm"),
            "faci_tel_no": item.get("faci_tel_no"),
        },
    )


def fetch_kspo_facilities(cp_nm: Optional[str], cpb_nm: Optional[str]) -> List[Dict[str, Any]]:
    facilities: List[Dict[str, Any]] = []
    page, per_page = 1, 100
    service_key = "YOUR_KSPO_SERVICE_KEY"  # replace with actual key
    while True:
        params = {
            "serviceKey": service_key,
            "pageNo": page,
            "numOfRows": per_page,
            "resultType": "json",
        }
        if cp_nm:
            params["cp_nm"] = cp_nm
        if cpb_nm:
            params["cpb_nm"] = cpb_nm
        try:
            resp = requests.get(KSPO_BASE_URL, params=params, timeout=10)
            resp.raise_for_status()
            data = resp.json()
            items = data.get("body", {}).get("items", [])
        except Exception:
            raise HTTPException(status_code=502, detail="KSPO API 요청 실패")
        if not items:
            break
        facilities.extend(items)
        if len(items) < per_page:
            break
        page += 1
    return facilities


def get_facilities_nearby(conn, lat, lon, radius_km):
    rows = conn.execute("SELECT * FROM facilities").fetchall()
    out: List[FacilityOut] = []
    for row in rows:
        if row["faci_lat"] is None or row["faci_lot"] is None:
            continue
        dist = haversine(lat, lon, row["faci_lat"], row["faci_lot"])
        if dist <= radius_km:
            out.append(
                FacilityOut(
                    faci_cd=row["faci_cd"],
                    faci_nm=row["faci_nm"],
                    ftype_nm=row["ftype_nm"],
                    addr=row["faci_addr"],
                    faci_lat=row["faci_lat"],
                    faci_lot=row["faci_lot"],
                    distance_km=round(dist, 2),
                )
            )
    out.sort(key=lambda x: x.distance_km or 0)
    return out


def get_facilities_nearby_inmem(lat, lon, radius_km):
    out: List[FacilityOut] = []
    for item in INMEM_FACILITIES:
        dist = haversine(lat, lon, item["faci_lat"], item["faci_lot"])
        if dist <= radius_km:
            out.append(
                FacilityOut(
                    faci_cd=item["faci_cd"],
                    faci_nm=item["faci_nm"],
                    ftype_nm=item.get("ftype_nm"),
                    addr=item.get("addr"),
                    faci_lat=item["faci_lat"],
                    faci_lot=item["faci_lot"],
                    distance_km=round(dist, 2),
                )
            )
    out.sort(key=lambda x: x.distance_km or 0)
    return out


def mock_environment(lat: float, lon: float) -> EnvironmentResponse:
    return EnvironmentResponse(weather="맑음", temperature=22.0, pm10=30.0, pm25=15.0, outdoor_ok=True)


def generate_routine(goal: str, duration: int, intensity: str, outdoor_ok: bool):
    routine = []
    warmup = 5 if duration <= 40 else 10
    stretch = 5
    main_time = max(duration - warmup - stretch, 10)
    interval = " (인터벌)" if intensity == "강" else ""
    if goal == "근력":
        main = f"{main_time}분 근력/코어{interval}"
    elif goal == "다이어트":
        main = f"{main_time}분 러닝머신/사이클 유산소{interval}"
    elif goal == "유산소":
        main = f"{main_time}분 유산소{interval}"
    else:
        main = f"{main_time}분 가벼운 혼합운동{interval}"
    main += " (실내 추천)" if not outdoor_ok else " (실내/야외 가능)"
    routine.append(f"{warmup}분 가벼운 걷기/워밍업")
    routine.append(main)
    routine.append(f"{stretch}분 전신 스트레칭")
    return routine


def estimate_calories(goal: str, duration: int, intensity: str) -> int:
    base = 6
    if goal == "근력":
        base = 7
    if intensity == "강":
        base += 2
    elif intensity == "중":
        base += 1
    return int(base * duration)


def log_user_request(conn, payload: RecommendRequest):
    conn.execute(
        """
        INSERT INTO user_logs (user_lat, user_lon, goal, duration, intensity, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (payload.lat, payload.lon, payload.goal, payload.duration, payload.intensity, datetime.utcnow().isoformat()),
    )


@app.on_event("startup")
def on_startup():
    init_db()
    global INMEM_FACILITIES
    INMEM_FACILITIES = load_local_dataset()
    if INMEM_FACILITIES:
        print(f"[startup] Loaded {len(INMEM_FACILITIES)} facilities from local CSV dataset.")


@app.get("/", include_in_schema=False)
def root():
    return FileResponse(os.path.join(BASE_DIR, "index.html"))


@app.get("/sync/facilities")
def sync_facilities(cp_nm: Optional[str] = Query(None), cpb_nm: Optional[str] = Query(None)):
    with get_db() as conn:
        try:
            items = fetch_kspo_facilities(cp_nm, cpb_nm)
        except HTTPException as e:
            return JSONResponse(status_code=e.status_code, content={"detail": e.detail})
        for item in items:
            upsert_facility(conn, item)
    return {"synced": len(items)}


@app.get("/facilities", response_model=List[FacilityOut])
def facilities(lat: float = Query(...), lon: float = Query(...), radius_km: float = Query(DEFAULT_RADIUS_KM)):
    if INMEM_FACILITIES:
        return get_facilities_nearby_inmem(lat, lon, radius_km)
    with get_db() as conn:
        return get_facilities_nearby(conn, lat, lon, radius_km)


@app.get("/environment", response_model=EnvironmentResponse)
def environment(lat: float, lon: float):
    return mock_environment(lat, lon)


@app.post("/recommend")
def recommend(payload: RecommendRequest):
    with get_db() as conn:
        nearby = (
            get_facilities_nearby_inmem(payload.lat, payload.lon, DEFAULT_RADIUS_KM)
            if INMEM_FACILITIES
            else get_facilities_nearby(conn, payload.lat, payload.lon, DEFAULT_RADIUS_KM)
        )
        env = mock_environment(payload.lat, payload.lon)
        selected = nearby[0] if nearby else None
        routine = generate_routine(payload.goal, payload.duration, payload.intensity, env.outdoor_ok)
        calories = estimate_calories(payload.goal, payload.duration, payload.intensity)
        log_user_request(conn, payload)
    return {
        "selected_facility": selected.dict(by_alias=True) if selected else None,
        "environment": env.dict(),
        "routine": routine,
        "estimated_calories": calories,
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
