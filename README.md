# 동네 야외활동 시간대 추천 서비스

서울 25개 자치구와 427개 행정동에서 주변 공원을 찾아 오늘과 내일의 방문 시간을 추천합니다. 공원 데이터는 [서울시 주요 공원현황](https://data.seoul.go.kr/dataList/OA-394/S/1/datasetView.do)에서 좌표와 주소가 있는 서울 소재 공원을 추려 사용합니다.

검색 기준은 행정동의 대표점, 지도에서 고른 좌표, 브라우저에서 허용한 현재 위치 중 하나입니다. 공원과의 거리는 기준 위치에서 공원 좌표까지의 직선거리입니다. 현재 위치는 브라우저에서 거리 계산에 사용하며 서버에 저장하지 않습니다.

행정동 대표점은 2026-10-01 기준 [SGIS 행정동 경계](https://sgis.mods.go.kr/)를 가공한 [vuski/admdongkor 데이터](https://github.com/vuski/admdongkor/blob/3bc00489b76696db864bdbea4b19985cdfa8b403/ver20261001/HangJeongDong_ver20261001.geojson)에서 계산했습니다. [데이터 이용 조건](https://github.com/vuski/admdongkor/blob/master/LICENSE-DATA)

## 로컬 실행

Node.js 22 이상에서 `npm run dev`를 실행하고 `http://localhost:4173`을 엽니다. `.env.example`에서 환경변수 이름을 확인할 수 있습니다.

- `KAKAO_JS_KEY`에 카카오맵 JavaScript 키를 설정합니다. 카카오 개발자 설정의 허용 웹 도메인에 `http://localhost:4173`을 등록하면 카카오맵이 표시됩니다. 카카오맵을 사용할 수 없는 경우 OpenStreetMap을 표시합니다.
- `SEOUL_API_KEY`에 서울 열린데이터광장 일반 인증키를 설정합니다. 이 키는 서버에서 사용합니다.

## Vercel 배포 설정

GitHub 저장소를 Vercel Hobby 프로젝트에 연결합니다. 프로젝트 루트에 있는 `vercel.json`은 공개 파일 디렉터리를 `public`으로 지정합니다. 두 환경변수를 Vercel에 등록하고, 실제 Vercel 배포 도메인을 카카오 개발자 설정에 추가합니다. 운영 배포에서 공원 선택과 날씨·혼잡도 응답을 확인합니다.
