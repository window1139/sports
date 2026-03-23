"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";

const API_BASE = "/api";
const GOOGLE_KEY =
  process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "YOUR_GOOGLE_MAPS_API_KEY";
const FACILITY_RADIUS_KM = 10;
// 서울 종로구 중심 좌표 (지오로케이션 실패 시 기본값)
const DEFAULT_CENTER = { lat: 37.5729, lon: 126.9794 };

const sanitizeGemini = (text) => {
  if (!text) return "";
  // remove markdown-like bold/headers/list markers for cleaner display
  const withoutBold = text.replace(/\*\*/g, "");
  const lines = withoutBold
    .split("\n")
    .map((line) => line.replace(/^\s*[#>*-]+\s*/, "").trim());
  return lines.join("\n").trim();
};

const splitGemini = (text) => {
  const clean = sanitizeGemini(text);
  if (!clean) return [];
  const sections = clean
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return sections.length ? sections : [clean];
};

const emphasizeCalorie = (text) => {
  if (!text) return text;
  const regex = /(\d[\d.,]*\s*kcal|칼로리[^)\s]*)/gi;
  const parts = [];
  let lastIndex = 0;
  let key = 0;
  let m;
  while ((m = regex.exec(text))) {
    if (m.index > lastIndex) {
      parts.push(
        <span key={`txt-${key++}`}>{text.slice(lastIndex, m.index)}</span>
      );
    }
    parts.push(
      <span key={`cal-${key++}`} className="calorie-red">
        {m[0]}
      </span>
    );
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(<span key={`txt-${key++}`}>{text.slice(lastIndex)}</span>);
  }
  return parts.length ? parts : text;
};

const renderGeminiChunk = (chunk) => {
  const clean = chunk.trim();
  const match = clean.match(/^(.{1,40}?)[：:]\s*(.*)$/);
  if (match) {
    const [, label, rest] = match;
    return (
      <span className="gemini-strong">
        <strong className="gemini-label">{label}</strong>
        {rest ? ": " : ""}
        {rest ? emphasizeCalorie(rest) : null}
      </span>
    );
  }
  const highlightSummary = /(kcal|칼로리|소모 예상|분 .*운동)/i;
  if (highlightSummary.test(clean)) {
    const isCalorie = /(kcal|칼로리|소모 예상)/i.test(clean);
    if (isCalorie) {
      return <span className="gemini-strong">{emphasizeCalorie(clean)}</span>;
    }
    return <span className="gemini-strong">{clean}</span>;
  }
  return clean;
};

export default function HomePage() {
  const mapRef = useRef(null);
  const mapInstance = useRef(null);
  const facilityMarkers = useRef([]);
  const selectedMarker = useRef(null);
  const userMarker = useRef(null);

  const [status, setStatus] = useState("주변 체육시설을 불러오는 중입니다...");
  const [coords, setCoords] = useState(null);
  const [form, setForm] = useState({
    goal: "다이어트",
    duration: 30,
    intensity: "중",
  });
  const [selectedFacility, setSelectedFacility] = useState(null);
  const [facilities, setFacilities] = useState([]);
  const [routine, setRoutine] = useState([]);
  const [calories, setCalories] = useState(null);
  const [geminiText, setGeminiText] = useState("");
  const [geminiStatus, setGeminiStatus] = useState(
    "맞춤 코멘트를 생성하려면 폼을 제출하세요."
  );

  useEffect(() => {
    if (!window.google || !mapRef.current) return;
    if (!navigator.geolocation) {
      setStatus(
        "위치 정보를 가져올 수 없습니다. 서울 종로구 기준으로 표시합니다."
      );
      initializeMap(DEFAULT_CENTER.lat, DEFAULT_CENTER.lon);
      loadFacilities(DEFAULT_CENTER.lat, DEFAULT_CENTER.lon);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setCoords({ lat: latitude, lon: longitude });
        initializeMap(latitude, longitude);
        loadFacilities(latitude, longitude);
      },
      () => {
        setStatus("위치 권한을 허용해주세요. 서울 종로구 기준으로 표시합니다.");
        initializeMap(DEFAULT_CENTER.lat, DEFAULT_CENTER.lon);
        loadFacilities(DEFAULT_CENTER.lat, DEFAULT_CENTER.lon);
      }
    );
  }, [mapRef.current]);

  const initializeMap = (lat, lon) => {
    if (!window.google || !mapRef.current) {
      setStatus("Google Maps 로드 실패: 키/도메인/빌링 설정을 확인하세요.");
      return;
    }
    const center = new google.maps.LatLng(lat, lon);
    mapInstance.current = new google.maps.Map(mapRef.current, {
      center,
      zoom: 14,
    });
    userMarker.current = new google.maps.Marker({
      position: center,
      map: mapInstance.current,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 8,
        fillColor: "#0c6cf2",
        fillOpacity: 1,
        strokeWeight: 2,
        strokeColor: "#fff",
      },
      title: "내 위치",
    });
  };

  const clearMarkers = () => {
    facilityMarkers.current.forEach((m) => m.setMap(null));
    facilityMarkers.current = [];
    if (selectedMarker.current) {
      selectedMarker.current.setMap(null);
      selectedMarker.current = null;
    }
  };

  const placeFacilities = (list) => {
    if (!mapInstance.current || !window.google) return;
    clearMarkers();
    list.forEach((faci) => {
      const marker = new google.maps.Marker({
        position: { lat: faci.faci_lat, lng: faci.faci_lot },
        map: mapInstance.current,
        title: faci.faci_nm,
      });
      const info = new google.maps.InfoWindow({
        content: `<strong>${faci.faci_nm}</strong><br>${faci.addr || ""}<br>${
          faci.distance_km
        } km`,
      });
      marker.addListener("click", () => info.open(mapInstance.current, marker));
      facilityMarkers.current.push(marker);
    });
  };

  const highlightSelected = (faci) => {
    if (!mapInstance.current || !window.google || !faci) return;
    if (selectedMarker.current) selectedMarker.current.setMap(null);
    selectedMarker.current = new google.maps.Marker({
      position: { lat: faci.faci_lat, lng: faci.faci_lot },
      map: mapInstance.current,
      icon: "http://maps.google.com/mapfiles/ms/icons/blue-dot.png",
      title: faci.faci_nm,
    });
    mapInstance.current.panTo({ lat: faci.faci_lat, lng: faci.faci_lot });
  };

  const loadFacilities = async (lat, lon) => {
    try {
      const res = await fetch(
        `${API_BASE}/facilities?lat=${lat}&lon=${lon}&radius_km=${FACILITY_RADIUS_KM}`
      );
      if (!res.ok) throw new Error("시설 정보를 불러오지 못했습니다.");
      const data = await res.json();
      setStatus(
        data.length
          ? `반경 ${FACILITY_RADIUS_KM}km 내 시설 ${data.length}곳을 표시합니다.`
          : "주변 시설이 없습니다. 위치를 옮기거나 반경을 넓혀보세요."
      );
      setFacilities(data);
      placeFacilities(data);
    } catch (e) {
      console.error(e);
      setStatus("시설 정보를 불러오지 못했습니다.");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const target = coords || DEFAULT_CENTER;
    const payload = {
      lat: target.lat,
      lon: target.lon,
      ...form,
      duration: Number(form.duration),
    };
    try {
      setGeminiStatus("AI 맞춤 코멘트를 생성 중입니다...");
      setGeminiText("");
      const res = await fetch(`${API_BASE}/recommend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("추천 요청 실패");
      const data = await res.json();
      setSelectedFacility(data.selected_facility);
      setRoutine(data.routine);
      setCalories(data.estimated_calories);
      if (data.selected_facility) highlightSelected(data.selected_facility);

      // Gemini를 통한 맞춤 설명 요청
      const facilityText = data.selected_facility
        ? `${data.selected_facility.faci_nm} (${
            data.selected_facility.distance_km
          }km, ${data.selected_facility.addr || "주소 없음"})`
        : "선택된 시설 없음";
      const calorieText = data.estimated_calories
        ? `예상 소모 칼로리: ${data.estimated_calories} kcal`
        : "칼로리 정보 없음";
      const prompt = [
        "당신은 한국어로 답하는 전문 피트니스 코치입니다.",
        `사용자 목표: ${form.goal}, 시간: ${payload.duration}분, 강도: ${form.intensity}`,
        `추천된 시설: ${facilityText}`,
        calorieText,
        "추천 포맷: 3~5줄로 핵심만, 준비/본운동/마무리 요약, 해당 시설을 활용한 팁 1줄, 부상 주의 1줄.",
      ].join("\n");

      const geminiResp = await fetch("/api/gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      const geminiData = await geminiResp.json();
      if (!geminiResp.ok || geminiData?.error) {
        throw new Error(geminiData?.error || "Gemini 응답 실패");
      }
      setGeminiText(
        sanitizeGemini(geminiData.text) || "요약을 생성하지 못했습니다."
      );
      setGeminiStatus("AI 코멘트를 생성했습니다.");
    } catch (err) {
      console.error(err);
      alert("추천 요청 중 오류가 발생했습니다.");
      setGeminiStatus("AI 코멘트를 생성하지 못했습니다. 다시 시도하세요.");
    }
  };

  return (
    <>
      <Script
        src={`https://maps.googleapis.com/maps/api/js?key=${GOOGLE_KEY}`}
        strategy="beforeInteractive"
        onError={() =>
          setStatus(
            "Google Maps 스크립트 로드 오류: 키 또는 도메인 제한을 확인하세요."
          )
        }
      />
      <header className="hero">
        <div className="hero-text">
          <h1>핏루틴</h1>
        </div>
      </header>

      <main className="layout">
        <section className="map-panel">
          <div id="map" ref={mapRef}></div>
          <div className="map-caption">{status}</div>
          <div className="facility-list">
            <div className="facility-list-header">
              <h3>반경 {FACILITY_RADIUS_KM}km 시설 목록</h3>
              <span>{facilities.length}곳</span>
            </div>
            <div className="facility-list-body">
              {facilities.length ? (
                facilities.map((faci, idx) => (
                  <button
                    key={`${faci.faci_cd || "FAC"}-${idx}`}
                    className={`facility-row ${
                      selectedFacility?.faci_cd === faci.faci_cd ? "active" : ""
                    }`}
                    onClick={() => {
                      setSelectedFacility(faci);
                      highlightSelected(faci);
                    }}
                  >
                    <div className="facility-row-main">
                      <strong>{faci.faci_nm}</strong>
                      <span className="distance">
                        {faci.distance_km ?? "?"} km
                      </span>
                    </div>
                    <div className="facility-row-sub">
                      <span>{faci.ftype_nm || "유형 정보 없음"}</span>
                      <span className="addr">
                        {faci.addr || "주소 정보 없음"}
                      </span>
                    </div>
                  </button>
                ))
              ) : (
                <div className="facility-empty">표시할 시설이 없습니다.</div>
              )}
            </div>
          </div>
        </section>

        <section className="control-panel">
          <form onSubmit={handleSubmit}>
            <h2>운동 설정</h2>
            <label htmlFor="goal">목표</label>
            <select
              id="goal"
              name="goal"
              value={form.goal}
              onChange={(e) => setForm({ ...form, goal: e.target.value })}
            >
              <option value="다이어트">다이어트</option>
              <option value="근력">근력</option>
              <option value="유산소">유산소</option>
              <option value="기분전환">기분전환</option>
            </select>

            <label htmlFor="duration">
              운동 시간 (분): <span>{form.duration}</span>
            </label>
            <input
              type="range"
              id="duration"
              min="15"
              max="90"
              step="5"
              value={form.duration}
              onChange={(e) =>
                setForm({ ...form, duration: Number(e.target.value) })
              }
            />

            <fieldset>
              <legend>강도</legend>
              {["약", "중", "강"].map((level) => (
                <label key={level}>
                  <input
                    type="radio"
                    name="intensity"
                    value={level}
                    checked={form.intensity === level}
                    onChange={(e) =>
                      setForm({ ...form, intensity: e.target.value })
                    }
                  />
                  {level}
                </label>
              ))}
            </fieldset>

            <button type="submit">운동 추천 받기</button>
          </form>

          <div className="result card">
            <h2>추천 루틴</h2>
            {geminiText ? (
              <div className="gemini-list">
                {splitGemini(geminiText).map((chunk, idx) => (
                  <div key={idx} className="gemini-line">
                    {renderGeminiChunk(chunk)}
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">{geminiStatus}</p>
            )}
          </div>
        </section>
      </main>
    </>
  );
}
