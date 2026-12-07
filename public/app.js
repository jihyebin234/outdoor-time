import { estimateDistance, nextHourWeather, rainWarning, recommendTimes, seoulNow, timezone, weatherRows } from './recommend.js';

const defaultOrigin = { name: '성동구 성수동', lat: 37.5446, lon: 127.0559 };
const neighborhoodsByDistrict = new Map();

const elements = Object.fromEntries([
  'district', 'neighborhood', 'use-location', 'pick-map', 'location-status',
  'park-list', 'park-list-status', 'crowd-filter', 'recommendation-link',
  'map', 'map-status', 'map-legend', 'details',
  'park-name', 'park-address', 'crowd-status', 'visit-time-title', 'weather-status', 'retry-weather',
  'recommendations', 'hourly', 'hourly-rows', 'rain-notice',
  'compare-toggle', 'comparison', 'comparison-period', 'comparison-status', 'comparison-cards',
  'events', 'events-toggle', 'event-area', 'event-period', 'event-cards', 'event-status', 'event-more', 'event-retry',
  'walking-route', 'favorite-park', 'favorite-status', 'favorites-filter'
].map(id => [id, document.getElementById(id)]));

let parkData = [];
let visibleParks = [];
let selectedPark;
let map;
let markers = [];
let latestRequest;
let comparisonRequest;
let origin = defaultOrigin;
let originMarker;
let pickingMap = false;
let locationRequest = 0;
const mobileLayout = window.matchMedia('(max-width: 760px)');
const favoritesKey = 'outdoor-time.favorites';
const favoriteParks = new Set();
const eventPageSize = 6;
let eventLimit = eventPageSize;
let eventData;
let eventsLoadedAt = 0;
let eventRequest;
try {
  const saved = JSON.parse(localStorage.getItem(favoritesKey));
  if (Array.isArray(saved)) {
    for (const id of saved) favoriteParks.add(id);
  }
} catch {
  // The app still works when storage is unavailable.
}

function refreshMap() {
  if (!map || !elements.map.clientWidth || !elements.map.clientHeight) return;
  map.refresh();
  if (visibleParks.length) map.fit([origin, ...visibleParks]);
}

async function json(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('요청에 실패했습니다.');
  return response.json();
}

async function loadWeather(parks, signal) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: parks.map(park => park.lat).join(','),
    longitude: parks.map(park => park.lon).join(','),
    hourly: 'temperature_2m,precipitation_probability,precipitation,wind_speed_10m',
    timezone, forecast_days: 2
  });
  const payload = await json(url, signal);
  return (Array.isArray(payload) ? payload : [payload]).map(item => weatherRows(item.hourly));
}

function loadCrowd(park, signal) {
  return json('/api/crowd?park=' + encodeURIComponent(park.id), signal);
}

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function chooseOrigin(nextOrigin) {
  locationRequest++;
  setMapPicking(false);
  origin = nextOrigin;
  elements['location-status'].textContent = '검색 기준 · ' + origin.name;
  updateParks();
  if (!elements.events.hidden) resetEvents();
}

function setMapPicking(active) {
  pickingMap = active;
  elements['pick-map'].setAttribute('aria-pressed', String(active));
  elements.map.classList.toggle('map-picking', active);
  elements['location-status'].textContent = active
    ? '지도에서 공원을 찾을 기준점을 눌러 주세요.'
    : '검색 기준 · ' + origin.name;
}

function chooseCoordinates(lat, lon, name) {
  if (lat < 37.4 || lat > 37.72 || lon < 126.75 || lon > 127.2) {
    elements['location-status'].textContent = '서울 인근의 위치를 선택해 주세요.';
    return;
  }
  elements.district.value = '';
  changeDistrict();
  chooseOrigin({ name, lat, lon });
}

function changeDistrict() {
  const entries = neighborhoodsByDistrict.get(elements.district.value) || [];
  elements.neighborhood.replaceChildren(...(entries.length
    ? entries.map(area => new Option(area.name, area.id))
    : [new Option('행정동 선택', '')]));
  elements.neighborhood.disabled = entries.length === 0;
}

function pickNeighborhood() {
  const area = neighborhoodsByDistrict.get(elements.district.value)
    ?.find(item => item.id === elements.neighborhood.value);
  if (area) chooseOrigin({ ...area, name: area.district + ' ' + area.name + ' 기준점' });
}

function setupNeighborhoods(neighborhoods) {
  for (const area of neighborhoods) {
    if (!neighborhoodsByDistrict.has(area.district)) neighborhoodsByDistrict.set(area.district, []);
    neighborhoodsByDistrict.get(area.district).push(area);
  }
  const districts = [...neighborhoodsByDistrict.keys()];
  elements.district.replaceChildren(new Option('자치구 선택', ''), ...districts.map(district => new Option(district, district)));
  elements.district.value = '성동구';
  changeDistrict();
  const seongsu = neighborhoodsByDistrict.get('성동구').filter(area => area.name.startsWith('성수'));
  const initialArea = seongsu.sort((a, b) => estimateDistance(defaultOrigin, a) - estimateDistance(defaultOrigin, b))[0];
  if (initialArea) elements.neighborhood.value = initialArea.id;
  elements.district.disabled = false;
  pickNeighborhood();
}

function useCurrentLocation() {
  if (!navigator.geolocation) {
    elements['location-status'].textContent = '이 브라우저에서는 현재 위치를 사용할 수 없어요.';
    return;
  }
  setMapPicking(false);
  elements['use-location'].disabled = true;
  elements['location-status'].textContent = '현재 위치를 확인 중이에요.';
  const request = ++locationRequest;
  const finish = () => {
    elements['use-location'].disabled = false;
    return request === locationRequest;
  };
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    if (finish()) chooseCoordinates(coords.latitude, coords.longitude, '내 현재 위치');
  }, error => {
    if (finish()) {
      elements['location-status'].textContent = error.code === 1
        ? '위치 권한을 허용하거나 지도에서 직접 위치를 선택해 주세요.'
        : '현재 위치를 확인하지 못했어요. 지도에서 직접 선택할 수 있어요.';
    }
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
}

function updateParks() {
  const filter = elements['crowd-filter'].querySelector('[aria-pressed="true"]').dataset.crowd;
  const favoritesOnly = elements['favorites-filter'].getAttribute('aria-pressed') === 'true';
  const matchingParks = parkData.filter(park => (!favoritesOnly || favoriteParks.has(park.id))
    && (filter === 'all' || Boolean(park.crowdArea) === (filter === 'provided')));
  visibleParks = matchingParks.map(park => ({ ...park, distance: estimateDistance(origin, park) }))
    .sort((a, b) => a.distance - b.distance);
  if (!favoritesOnly) visibleParks = visibleParks.slice(0, 6);
  elements['park-list-status'].textContent = visibleParks.length
    ? visibleParks.length + '곳 · 가까운 순 · 직선거리'
    : favoritesOnly && !favoriteParks.size ? '아직 즐겨찾기한 공원이 없어요.' : '이 필터에 해당하는 공원이 없어요.';
  elements['park-list'].replaceChildren(...visibleParks.map(park => {
    const button = element('button', '', 'park-option');
    button.type = 'button';
    button.dataset.park = park.id;
    const info = element('span');
    const distance = park.distance < 1
      ? Math.round(park.distance * 1000) + ' m'
      : park.distance.toFixed(1) + ' km';
    const badge = element('span', park.crowdArea ? '혼잡도 제공' : '혼잡도 미제공', 'crowd-badge');
    badge.classList.toggle('crowd-badge-available', Boolean(park.crowdArea));
    info.append(element('strong', park.name), element('small', park.address));
    const meta = element('span', '', 'park-meta');
    meta.append(element('span', distance, 'distance'), badge);
    button.append(info, meta);
    button.addEventListener('click', () => selectPark(park));
    return button;
  }));
  const previous = selectedPark?.id;
  const nextPark = visibleParks.find(park => park.id === previous) || visibleParks[0];
  if (!nextPark) {
    latestRequest?.abort();
    selectedPark = undefined;
    elements.details.hidden = true;
    elements['recommendation-link'].hidden = true;
  } else if (nextPark.id !== previous) {
    selectPark(nextPark);
  } else {
    markSelection();
    updateParkActions();
  }
  drawMarkers();
  if (!elements.comparison.hidden) refreshComparison();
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
  if (!map || !parkData.length) return;
  elements['pick-map'].disabled = false;
  for (const marker of markers) marker.overlay.remove();
  originMarker?.remove();
  const dot = element('span', '', 'origin-pin');
  dot.setAttribute('role', 'img');
  dot.setAttribute('aria-label', '공원 검색 기준 위치');
  dot.title = origin.name;
  originMarker = map.add(origin, dot);
  originMarker.setZIndex?.(3);
  markers = visibleParks.map(park => {
    const button = element('button', park.name, 'map-label');
    button.type = 'button';
    button.addEventListener('click', () => selectPark(park));
    return { park, button, overlay: map.add(park, button) };
  });
  refreshMap();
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
  maps.event.addListener(view, 'click', event => {
    if (pickingMap) chooseCoordinates(event.latLng.getLat(), event.latLng.getLng(), '지도에서 선택한 위치');
  });
  return {
    refresh() { view.relayout(); },
    add(park, button) {
      button.addEventListener('click', () => maps.event.preventMap());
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
  view.on('click', ({ latlng }) => {
    if (pickingMap) chooseCoordinates(latlng.lat, latlng.lng, '지도에서 선택한 위치');
  });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(view);
  return {
    refresh() { view.invalidateSize({ pan: false }); },
    add(park, button) {
      L.DomEvent.disableClickPropagation(button);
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
  elements['map-legend'].hidden = false;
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

function updateParkActions() {
  const saved = favoriteParks.has(selectedPark.id);
  elements['favorite-park'].setAttribute('aria-pressed', String(saved));
  elements['favorite-park'].textContent = (saved ? '★' : '☆') + ' 즐겨찾기';
  const location = point => encodeURIComponent(point.name) + ',' + point.lat + ',' + point.lon;
  elements['walking-route'].href = 'https://map.kakao.com/link/by/walk/' + location(origin) + '/' + location(selectedPark);
}

function toggleFavorite() {
  const id = selectedPark.id;
  const saved = favoriteParks.has(id);
  if (saved) favoriteParks.delete(id);
  else favoriteParks.add(id);
  try {
    localStorage.setItem(favoritesKey, JSON.stringify([...favoriteParks]));
  } catch {
    if (saved) favoriteParks.add(id);
    else favoriteParks.delete(id);
    elements['favorite-status'].textContent = '이 브라우저에 즐겨찾기를 저장할 수 없어요.';
    return;
  }
  elements['favorite-status'].textContent = saved ? '즐겨찾기에서 해제했어요.' : '즐겨찾기에 저장했어요.';
  if (saved && elements['favorites-filter'].getAttribute('aria-pressed') === 'true') {
    updateParks();
    elements['favorites-filter'].focus();
  } else {
    updateParkActions();
  }
}

function weatherMetrics(row) {
  const metrics = element('dl', '', 'time-metrics');
  for (const [label, value] of [
    ['기온', row.temperature + '°C'],
    ['강수확률', row.rain + '%'],
    ['예상 강수량', precipitationText(row)],
    ['풍속', row.wind + ' km/h']
  ]) {
    const metric = element('div');
    metric.append(element('dt', label), element('dd', value));
    metrics.append(metric);
  }
  return metrics;
}

function precipitationText(row) {
  return Number.isFinite(row.precipitation) ? row.precipitation.toFixed(1) + ' mm' : '—';
}

function eventCard(event) {
  const card = element('article', '', 'event-card');
  const tags = [event.category, event.district, event.distance === null ? '' : event.distance.toFixed(1) + ' km'].filter(Boolean);
  if (tags.length) card.append(element('p', tags.join(' · '), 'event-meta'));
  const heading = element('h3', event.title);
  heading.tabIndex = -1;
  card.append(heading);
  const info = element('dl', '', 'event-info');
  for (const [label, value] of [
    ['장소', event.place],
    ['날짜', event.start === event.end ? event.start : event.start + ' ~ ' + event.end],
    ['시간', event.hours && event.hours !== '-' ? event.hours : '등록된 시간 없음']
  ]) {
    info.append(element('dt', label), element('dd', value));
  }
  card.append(info);
  const actions = element('div', '', 'event-links');
  const search = [event.district, event.place].filter(Boolean).join(' ');
  for (const [label, url] of [
    ['장소 지도 보기', 'https://map.kakao.com/link/search/' + encodeURIComponent(search)],
    ['행사 상세', event.detail]
  ]) {
    if (!url) continue;
    const link = element('a', label);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    actions.append(link);
  }
  card.append(actions);
  return card;
}

function showEvents() {
  const now = new Date();
  const today = seoulNow(now).slice(0, 10);
  const days = Number(elements['event-period'].value);
  const end = seoulNow(new Date(now.getTime() + (days - 1) * 86400000)).slice(0, 10);
  const nearby = elements['event-area'].value === 'nearby';
  const matching = eventData.filter(event => event.end >= today && event.start <= end)
    .map(event => ({
      ...event, distance: event.lat === null ? null : estimateDistance(origin, event)
    })).filter(event => !nearby || (event.distance !== null && event.distance <= 5))
    .sort((a, b) => (nearby ? a.distance - b.distance : 0)
      || (a.start < today ? today : a.start).localeCompare(b.start < today ? today : b.start)
      || a.end.localeCompare(b.end));
  const shown = matching.slice(0, eventLimit);
  elements['event-cards'].replaceChildren(...shown.map(eventCard));
  elements['event-more'].hidden = shown.length >= matching.length;
  elements['event-status'].textContent = matching.length
    ? (nearby ? origin.name + '에서 가까운 순' : '서울 전체 · 일정순')
      + ' · ' + matching.length + '건 · 휴관일과 회차는 행사 상세에서 확인하세요.'
    : '선택한 지역과 기간에 표시할 행사가 없어요. 지역이나 기간을 바꿔 보세요.';
}

async function resetEvents() {
  eventLimit = eventPageSize;
  if (eventData && Date.now() - eventsLoadedAt < 300000) {
    showEvents();
    return;
  }
  if (eventRequest) return;
  elements['event-status'].textContent = '서울 문화행사 일정을 불러오는 중이에요.';
  elements['event-retry'].hidden = true;
  elements['event-more'].hidden = true;
  elements['event-cards'].replaceChildren();
  eventRequest = json('/api/events', AbortSignal.timeout(12000));
  try {
    const data = await eventRequest;
    if (!Array.isArray(data.events)) throw new Error('행사 목록 형식 오류');
    eventData = data.events;
    eventsLoadedAt = Date.now();
    showEvents();
  } catch {
    elements['event-status'].textContent = '행사 정보를 불러오지 못했어요.';
    elements['event-retry'].hidden = false;
  } finally {
    eventRequest = null;
  }
}

async function refreshComparison() {
  comparisonRequest?.abort();
  const controller = new AbortController();
  comparisonRequest = controller;
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
  const parks = visibleParks.slice(0, 6);
  const start = Date.now();
  const startText = seoulNow(new Date(start));
  const endText = seoulNow(new Date(start + 3600000));
  elements['comparison-period'].textContent = startText.slice(11) + '–'
    + (startText.slice(0, 10) !== endText.slice(0, 10) ? '내일 ' : '') + endText.slice(11);
  elements['comparison-cards'].replaceChildren();
  elements['comparison-status'].textContent = parks.length
    ? '주변 공원의 날씨와 혼잡도를 확인 중이에요.' : '비교할 공원이 없어요. 공원 필터를 바꿔 보세요.';
  if (!parks.length) return;

  const [weather, ...crowds] = await Promise.allSettled([
    loadWeather(parks, signal),
    ...parks.map(park => park.crowdArea ? loadCrowd(park, signal) : null)
  ]);
  if (controller.signal.aborted) return;
  const upcoming = parks.map((_, index) => nextHourWeather(weather.value?.[index] ?? [], start));
  elements['comparison-status'].textContent = upcoming.some(Boolean)
    ? '가까운 ' + parks.length + '곳 · 강수확률은 이 시간에 겹치는 예보 중 최댓값이에요.'
    : '지금부터 1시간의 날씨를 불러오지 못했어요. 비교를 열어 다시 확인할 수 있어요.';
  elements['comparison-cards'].replaceChildren(...parks.map((park, index) => {
    const card = element('article', '', 'time-card');
    const title = element('h4');
    const link = element('a', park.name);
    link.href = '#details';
    link.addEventListener('click', () => {
      if (selectedPark?.id !== park.id) selectPark(park);
    });
    title.append(link);
    card.append(title);
    const row = upcoming[index];
    if (row) {
      card.append(weatherMetrics(row));
      const warning = rainWarning(row);
      if (warning) card.append(element('p', warning, 'rain-notice'));
    } else {
      card.append(element('p', '1시간 날씨 정보 없음', 'comparison-missing'));
    }
    const crowd = crowds[index].value;
    card.append(element('p', crowd?.level
      ? '현재 혼잡도 ' + crowd.level + (crowd.updatedAt ? ' · ' + crowd.updatedAt.slice(11, 16) + ' 기준' : '')
      : '현재 혼잡도 정보 없음', 'forecast'));
    return card;
  }));
}

function showWeather(rows, forecast) {
  const now = seoulNow();
  const upcoming = nextHourWeather(rows, Date.now());
  const warning = upcoming && rainWarning(upcoming);
  elements['rain-notice'].hidden = !warning;
  elements['rain-notice'].textContent = warning ? '앞으로 1시간 ' + warning : '';
  const recommendations = recommendTimes(rows, forecast, now);
  const isReference = recommendations.length === 0;
  const shownTimes = isReference ? recommendTimes(rows, forecast, now, { includeOutsideLimits: true }) : recommendations;
  const knownForecast = new Map(forecast.map(item => [item.time, item.level]));
  const referenceOnly = isReference && shownTimes.length > 0;
  elements['visit-time-title'].textContent = referenceOnly ? '참고 시간대' : '추천 방문 시간';
  const shortcut = elements['recommendation-link'];
  shortcut.textContent = referenceOnly ? '참고 시간 보기' : '추천 시간 보기';
  shortcut.setAttribute('aria-label', selectedPark.name + ' ' + shortcut.textContent);
  elements.recommendations.replaceChildren(...shownTimes.map((row, index) => {
    const card = element('article', '', 'time-card');
    if (!isReference && index === 0) card.classList.add('time-card-best');
    card.append(element('h4', timeText(row.time, true)), weatherMetrics(row));
    if (isReference) {
      const warning = rainWarning(row);
      if (warning) card.append(element('p', warning, 'rain-notice'));
      const reasons = warning
        ? row.missedConditions.filter(reason => !reason.startsWith('강수확률'))
        : row.missedConditions;
      if (reasons.length) card.append(element('p', reasons.join(', '), 'weather-limit'));
    }
    card.append(element('p', row.level ? '혼잡도 전망 · ' + row.level
      : isReference ? '혼잡도 전망 정보 없음' : '날씨 기준 추천', 'forecast'));
    return card;
  }));
  elements['weather-status'].textContent = recommendations.length ? ''
    : shownTimes.length ? '추천 조건을 모두 충족하는 시간이 없어 비교용 예보를 표시해요.'
      : '오늘과 내일 중 비교할 수 있는 시간대별 예보가 없어요.';
  elements['hourly-rows'].replaceChildren(...rows.flatMap(row => {
    const tr = element('tr');
    for (const value of [
      timeText(row.time, true), row.temperature + '°C', row.rain + '%', precipitationText(row),
      row.wind + ' km/h', knownForecast.get(row.time) || '—'
    ]) tr.append(element('td', value));
    const warning = row.time >= now && rainWarning(row);
    if (!warning) return [tr];
    const warningRow = element('tr');
    const cell = element('td', warning, 'hourly-warning');
    cell.colSpan = 6;
    warningRow.append(cell);
    return [tr, warningRow];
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
  elements['recommendation-link'].hidden = false;
  elements['recommendation-link'].textContent = '추천 시간 보기';
  elements['recommendation-link'].setAttribute('aria-label', park.name + ' 추천 시간 보기');
  elements['park-name'].textContent = park.name;
  elements['park-address'].textContent = park.address;
  elements['favorite-status'].textContent = '';
  elements['rain-notice'].hidden = true;
  updateParkActions();
  elements['crowd-status'].textContent = park.crowdArea ? '혼잡도를 확인 중이에요.' : '혼잡도 정보 없음';
  elements['visit-time-title'].textContent = '추천 방문 시간';
  elements['weather-status'].textContent = '시간대별 날씨를 불러오는 중이에요.';
  elements['retry-weather'].hidden = true;
  elements.recommendations.replaceChildren();
  elements.hourly.hidden = true;
  elements.hourly.open = false;

  let rows;
  let forecast = [];
  const weatherRequest = loadWeather([park], signal).then(([forecastRows]) => {
    rows = forecastRows;
    if (!controller.signal.aborted) showWeather(rows, forecast);
  }).catch(() => {
    if (controller.signal.aborted) return;
    elements['weather-status'].textContent = '날씨 정보를 불러오지 못했어요.';
    elements['retry-weather'].hidden = false;
  });

  const crowdRequest = park.crowdArea && loadCrowd(park, signal).then(data => {
    if (controller.signal.aborted) return;
    forecast = data.forecast ?? [];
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

elements.district.addEventListener('change', () => {
  changeDistrict();
  pickNeighborhood();
});
elements.neighborhood.addEventListener('change', pickNeighborhood);
elements['crowd-filter'].addEventListener('click', event => {
  const button = event.target.closest('button[data-crowd]');
  if (!button || button.getAttribute('aria-pressed') === 'true') return;
  elements['crowd-filter'].querySelector('[aria-pressed="true"]').setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-pressed', 'true');
  updateParks();
});
elements['use-location'].addEventListener('click', useCurrentLocation);
elements['events-toggle'].addEventListener('click', () => {
  const open = elements.events.hidden;
  elements.events.hidden = !open;
  elements['events-toggle'].setAttribute('aria-expanded', String(open));
  elements['events-toggle'].textContent = open ? '행사 닫기' : '주변 행사 보기';
  if (open) resetEvents();
});
elements['event-area'].addEventListener('change', resetEvents);
elements['event-period'].addEventListener('change', resetEvents);
elements['event-retry'].addEventListener('click', resetEvents);
elements['event-more'].addEventListener('click', () => {
  const previousLimit = eventLimit;
  eventLimit += eventPageSize;
  showEvents();
  elements['event-cards'].querySelectorAll('h3')[previousLimit]?.focus();
});
elements['compare-toggle'].addEventListener('click', () => {
  const open = elements.comparison.hidden;
  elements.comparison.hidden = !open;
  elements['compare-toggle'].setAttribute('aria-expanded', String(open));
  elements['compare-toggle'].textContent = open ? '1시간 비교 닫기' : '지금부터 1시간 보기';
  if (open) refreshComparison();
  else comparisonRequest?.abort();
});
elements['favorite-park'].addEventListener('click', toggleFavorite);
elements['favorites-filter'].addEventListener('click', () => {
  const button = elements['favorites-filter'];
  button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
  updateParks();
});
mobileLayout.addEventListener('change', refreshMap);
elements['pick-map'].addEventListener('click', () => {
  locationRequest++;
  setMapPicking(!pickingMap);
  if (mobileLayout.matches && pickingMap) {
    elements.map.scrollIntoView({ block: 'nearest' });
  }
});
elements['retry-weather'].addEventListener('click', () => selectPark(selectedPark));
setupMap();
const neighborhoodRequest = json('/data/neighborhoods.json', AbortSignal.timeout(6000)).catch(() => null);
Promise.all([json('/data/parks.json', AbortSignal.timeout(6000)), neighborhoodRequest]).then(([parks, neighborhoods]) => {
  parkData = parks;
  elements['crowd-filter'].disabled = false;
  elements['use-location'].disabled = false;
  elements['compare-toggle'].disabled = false;
  elements['favorites-filter'].disabled = false;
  if (neighborhoods?.length) {
    setupNeighborhoods(neighborhoods);
  } else {
    updateParks();
    elements['location-status'].textContent = '행정동 목록을 불러오지 못했어요. 지도나 내 위치로 찾을 수 있어요.';
  }
}).catch(() => {
  elements['park-list-status'].textContent = '공원 목록을 불러오지 못했어요. 페이지를 새로고침해 주세요.';
});
