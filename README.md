# 핏루틴 (FitRoutine)

FastAPI + SQLite 백엔드와 Next.js 프론트로 위치/시설/루틴 추천을 제공하는 예제입니다.

## 백엔드 (FastAPI)
1) 의존성 설치
```
pip install fastapi uvicorn[standard] requests
```
2) 실행
```
uvicorn main:app --reload
```
3) 초기 동기화
```
curl "http://localhost:8000/sync/facilities?cp_nm=서울특별시&cpb_nm=중구"
```
4) 주의: `main.py`의 `YOUR_KSPO_SERVICE_KEY`를 본인 키로 교체하세요.
5) 루트에 `KS_PUBLIC_ALSFC_PROGRM_INFO_202510.csv`가 있으면 서버 시작 시 자동으로 좌표가 있는 시설(중복 제거) 331곳을 메모리에 적재합니다. 실시간 KSPO 호출이 없어도 `/facilities`와 `/recommend`에서 이 데이터를 사용하므로 지도에 바로 마커가 표시됩니다.

## 프론트 (Next.js)
1) `.env.local` 예시
```
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=YOUR_GOOGLE_MAPS_API_KEY
NEXT_PUBLIC_API_BASE=http://localhost:8000
```
2) 실행
```
npm install
npm run dev -- --hostname 127.0.0.1 --port 3000
```
브라우저: http://127.0.0.1:3000

## 주요 기능
- /sync/facilities: KSPO API 호출 후 upsert
- /facilities: 하버사인으로 반경 내 시설 조회
- /environment: 모의 데이터 반환
- /recommend: 시설/환경 기반 루틴 생성, 칼로리 추정, 로그 기록
- 프론트: 구글 지도 표시, 위치 기반 시설 마커, 추천 결과/루틴/칼로리 렌더링
