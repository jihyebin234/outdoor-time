import { estimateDistance, recommendTimes, seoulNow, timezone, weatherRows } from './recommend.js';

const neighborhoods = [
  { name: '성동구 성수동', lat: 37.5446, lon: 127.0559 },
  { name: '영등포구 여의도', lat: 37.5216, lon: 126.9242 },
  { name: '마포구 상암동', lat: 37.5781, lon: 126.8890 },
  { name: '광진구 능동', lat: 37.5532, lon: 127.0809 },
  { name: '용산구 이촌동', lat: 37.5227, lon: 126.9749 },
  { name: '강북구 번동', lat: 37.6322, lon: 127.0327 }
];

const elements = Object.fromEntries([
  'neighborhood', 'park-list', 'park-list-status', 'map', 'map-status', 'details',
  'park-name', 'park-address', 'crowd-status', 'weather-status', 'retry-weather',
  'recommendations', 'hourly', 'hourly-rows'
].map(id => [id, document.getElementById(id)]));

let parkData = [];
let visibleParks = [];
let selectedPark;
let map;
let markers = [];
let latestRequest;

async function json(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('요청에 실패했습니다.');
  return response.json();
}

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function pickNeighborhood() {
  const origin = neighborhoods[Number(elements.neighborhood.value)];
  visibleParks = parkData.map(park => ({ ...park, distance: estimateDistance(origin, park) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 6);
  elements['park-list-status'].textContent = origin.name + ' 기준 직선거리순';
  elements['park-list'].replaceChildren(...visibleParks.map(park => {
    const button = element('button', '', 'park-option');
    button.type = 'button';
    button.dataset.park = park.id;
    const info = element('span');
    const distance = park.distance < 1
      ? Math.round(park.distance * 1000) + ' m'
      : park.distance.toFixed(1) + ' km';
    info.append(element('strong', park.name), element('small', park.address));
    button.append(info, element('span', distance, 'distance'));
    button.addEventListener('click', () => selectPark(park));
    return button;
  }));
  drawMarkers();
  if (visibleParks.length) selectPark(visibleParks[0]);
}

function markSelection() {
  for (const button of elements['park-list'].querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.park === selectedPark.id));
  }
  for (const marker of markers) {
    const selected = marker.park.id === selectedPark.id;
    marker.button.setAttribute('aria-pressed', String(selected));
    marker.overlay.setZIndex?.(selected ? 2 : 1);
  }
}

function drawMarkers() {
  if (!map || !visibleParks.length) return;
  for (const marker of markers) marker.overlay.remove();
  markers = visibleParks.map(park => {
    const button = element('button', park.name, 'map-label');
    button.type = 'button';
    button.addEventListener('click', () => selectPark(park));
    return { park, button, overlay: map.add(park, button) };
  });
  map.fit(visibleParks);
  if (selectedPark) markSelection();
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(() => {
      script.remove();
      reject(new Error('지도 스크립트 로드 지연'));
    }, 6000);
    script.src = src;
    script.onerror = () => {
      clearTimeout(timeout);
      reject(new Error('지도 스크립트 요청 실패'));
    };
    script.onload = () => {
      clearTimeout(timeout);
      resolve();
    };
    document.head.append(script);
  });
}

async function kakaoMap(key, origin) {
  if (!key) throw new Error('카카오맵 키 미설정');
  await loadScript('https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey=' + encodeURIComponent(key));
  const maps = window.kakao?.maps;
  if (!maps?.load) throw new Error('카카오맵 초기화 실패');
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('지도 초기화 지연')), 6000);
    maps.load(() => {
      clearTimeout(timeout);
      resolve();
    });
  });
  const point = park => new maps.LatLng(park.lat, park.lon);
  const view = new maps.Map(elements.map, { center: point(origin), level: 6 });
  view.addControl(new maps.ZoomControl(), maps.ControlPosition.RIGHT);
  return {
    add(park, button) {
      const overlay = new maps.CustomOverlay({ map: view, position: point(park), content: button, yAnchor: 1 });
      return { remove: () => overlay.setMap(null), setZIndex: level => overlay.setZIndex(level) };
    },
    fit(parks) {
      const bounds = new maps.LatLngBounds();
      for (const park of parks) bounds.extend(point(park));
      view.setBounds(bounds, 48, 65, 42, 65);
    }
  };
}

async function openStreetMap(origin) {
  const base = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet';
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = base + '.css';
  document.head.append(style);
  await loadScript(base + '.js');

  const L = window.L;
  const point = park => [park.lat, park.lon];
  const view = L.map(elements.map, { scrollWheelZoom: false }).setView(point(origin), 13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(view);
  return {
    add(park, button) {
      const icon = L.divIcon({ html: button, className: 'leaflet-park-label', iconSize: [0, 0] });
      const pin = L.marker(point(park), { icon, keyboard: false }).addTo(view);
      return { remove: () => pin.remove(), setZIndex: level => pin.setZIndexOffset(level * 100) };
    },
    fit(parks) {
      view.fitBounds(parks.map(point), { padding: [60, 36], maxZoom: 15 });
    }
  };
}

async function setupMap() {
  const origin = neighborhoods[Number(elements.neighborhood.value) || 0];
  try {
    const { kakaoKey } = await json('/api/config', AbortSignal.timeout(5000));
    map = await kakaoMap(kakaoKey, origin);
  } catch {
    try {
      map = await openStreetMap(origin);
    } catch {
      elements['map-status'].textContent = '지도를 불러오지 못했어요. 공원 목록에서 선택할 수 있어요.';
      return;
    }
  }
  elements['map-status'].hidden = true;
  drawMarkers();
}

function timeText(time, range = false) {
  const today = seoulNow().slice(0, 10);
  const [day, clock] = time.split('T');
  const hour = Number(clock.slice(0, 2));
  const start = String(hour).padStart(2, '0') + ':00';
  const end = String(hour + 1).padStart(2, '0') + ':00';
  return (day === today ? '오늘 ' : '내일 ') + start + (range ? '–' + end : '');
}

function showWeather(rows, forecast) {
  const recommendations = recommendTimes(rows, forecast);
  const knownForecast = new Map(forecast.map(item => [item.time, item.level]));
  elements.recommendations.replaceChildren(...recommendations.map(row => {
    const card = element('article', '', 'time-card');
    card.append(
      element('h4', timeText(row.time, true)),
      element('p', '기온 ' + row.temperature + '°C · 강수확률 ' + row.rain + '%'),
      element('p', '풍속 ' + row.wind + ' km/h'),
      element('p', row.level ? '혼잡도 전망 ' + row.level : '혼잡도 전망 정보 없음', 'forecast')
    );
    return card;
  }));
  elements['weather-status'].textContent = recommendations.length
    ? ''
    : '조건에 맞는 추천 시간대가 없어요. 시간대별 예보를 확인해 보세요.';
  elements['hourly-rows'].replaceChildren(...rows.map(row => {
    const tr = element('tr');
    for (const value of [
      timeText(row.time), row.temperature + '°C', row.rain + '%',
      row.wind + ' km/h', knownForecast.get(row.time) || '—'
    ]) tr.append(element('td', value));
    return tr;
  }));
  elements.hourly.hidden = false;
}

async function selectPark(park) {
  latestRequest?.abort();
  const controller = new AbortController();
  latestRequest = controller;
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
  selectedPark = park;
  markSelection();
  elements.details.hidden = false;
  elements['park-name'].textContent = park.name;
  elements['park-address'].textContent = park.address;
  elements['crowd-status'].textContent = park.crowdArea ? '혼잡도를 확인 중이에요.' : '혼잡도 정보 없음';
  elements['weather-status'].textContent = '시간대별 날씨를 불러오는 중이에요.';
  elements['retry-weather'].hidden = true;
  elements.recommendations.replaceChildren();
  elements.hourly.hidden = true;
  elements.hourly.open = false;

  const weatherUrl = new URL('https://api.open-meteo.com/v1/forecast');
  weatherUrl.search = new URLSearchParams({
    latitude: park.lat, longitude: park.lon,
    hourly: 'temperature_2m,precipitation_probability,wind_speed_10m',
    timezone, forecast_days: 2
  });
  let rows;
  let forecast = [];
  const weatherRequest = json(weatherUrl, signal).then(payload => {
    rows = weatherRows(payload.hourly);
    if (!controller.signal.aborted) showWeather(rows, forecast);
  }).catch(() => {
    if (controller.signal.aborted) return;
    elements['weather-status'].textContent = '날씨 정보를 불러오지 못했어요.';
    elements['retry-weather'].hidden = false;
  });

  const crowdRequest = park.crowdArea && json('/api/crowd?park=' + encodeURIComponent(park.id), signal).then(data => {
    if (controller.signal.aborted) return;
    forecast = data.forecast;
    elements['crowd-status'].textContent = data.level
      ? '현재 혼잡도 ' + data.level + (data.updatedAt ? ' · ' + data.updatedAt.slice(11, 16) + ' 기준' : '')
      : '현재 혼잡도 정보 없음';
    if (rows) showWeather(rows, forecast);
  }).catch(() => {
    if (!controller.signal.aborted) {
      elements['crowd-status'].textContent = '현재 혼잡도를 불러오지 못했어요.';
    }
  });
  await Promise.all([weatherRequest, crowdRequest]);
}

elements.neighborhood.replaceChildren(...neighborhoods.map((area, index) => new Option(area.name, index)));
elements.neighborhood.addEventListener('change', pickNeighborhood);
elements['retry-weather'].addEventListener('click', () => selectPark(selectedPark));
setupMap();
json('/data/parks.json', AbortSignal.timeout(6000)).then(data => {
  parkData = data;
  elements.neighborhood.disabled = false;
  pickNeighborhood();
}).catch(() => {
  elements['park-list-status'].textContent = '공원 목록을 불러오지 못했어요. 페이지를 새로고침해 주세요.';
});
