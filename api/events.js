import { seoulNow } from '../public/recommend.js';

const endpoint = 'http://openapi.seoul.go.kr:8088';
const pageSize = 1000;
const pageCount = 5;

function dateOnly(value) {
  return /^\d{4}-\d{2}-\d{2}/.exec(value ?? '')?.[0];
}

function officialDetail(value) {
  try {
    const url = new URL(value);
    return url.origin === 'https://culture.seoul.go.kr' ? url.href : null;
  } catch {
    return null;
  }
}

function normalizeEvents(rows, today) {
  const events = new Map();
  for (const row of rows) {
    const start = dateOnly(row.STRTDATE);
    const end = dateOnly(row.END_DATE);
    const title = row.TITLE?.trim();
    const place = row.PLACE?.trim();
    if (!start || !end || end < today || end < start || !title || !place) continue;
    // A mistyped end year can otherwise keep an expired event in every future search.
    if (Number(end.slice(0, 4)) - Number(start.slice(0, 4)) > 10) continue;
    const lat = Number(row.LAT);
    const lon = Number(row.LOT);
    const hasLocation = lat >= 37.4 && lat <= 37.72 && lon >= 126.75 && lon <= 127.2;
    const detail = officialDetail(row.HMPG_ADDR);
    events.set(detail ?? JSON.stringify([title, place, start, end]), {
      title, place, start, end, detail,
      district: row.GUNAME?.trim() ?? '',
      category: row.CODENAME?.trim() ?? '',
      hours: row.PRO_TIME?.trim() ?? '',
      lat: hasLocation ? lat : null,
      lon: hasLocation ? lon : null
    });
  }
  return [...events.values()];
}

async function loadPage(key, page, signal) {
  const first = page * pageSize + 1;
  const last = (page + 1) * pageSize;
  const url = [endpoint, encodeURIComponent(key), 'json/culturalEventInfo', first, last].join('/');
  const upstream = await fetch(url, { signal, redirect: 'error' });
  if (!upstream.ok) throw new Error('문화행사 API 오류');
  const data = await upstream.json();
  if (data.RESULT?.CODE === 'INFO-200') return { row: [], list_total_count: 0 };
  const result = data.culturalEventInfo;
  if (!Array.isArray(result?.row) || result.RESULT?.CODE !== 'INFO-000') throw new Error('문화행사 응답 형식 오류');
  return result;
}

export default async function events(request, response) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({ error: 'GET 요청만 사용할 수 있습니다.' });
  }
  const key = process.env.SEOUL_API_KEY;
  if (!key) return response.status(503).json({ error: '문화행사 정보 연동을 설정하는 중입니다.' });

  try {
    const signal = AbortSignal.timeout(7500);
    const first = await loadPage(key, 0, signal);
    const remaining = Math.min(pageCount, Math.ceil(first.list_total_count / pageSize)) - 1;
    const pages = await Promise.all(Array.from({ length: remaining }, (_, index) => loadPage(key, index + 1, signal)));
    const rows = [first, ...pages].flatMap(page => page.row);
    response.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=600');
    return response.json({ events: normalizeEvents(rows, seoulNow().slice(0, 10)) });
  } catch {
    return response.status(502).json({ error: '문화행사 정보를 불러오지 못했습니다.' });
  }
}
