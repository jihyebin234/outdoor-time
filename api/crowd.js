import { readFileSync } from 'node:fs';

const parks = JSON.parse(readFileSync(new URL('../public/data/parks.json', import.meta.url)));
const supportedAreas = new Map(parks.filter(park => park.crowdArea).map(park => [park.id, park.crowdArea]));
const levels = new Set(['여유', '보통', '약간 붐빔', '붐빔']);
const endpoint = 'http://openapi.seoul.go.kr:8088';

export function normalizeCrowd(data) {
  const row = data['SeoulRtd.citydata_ppltn']?.[0];
  if (!row) return null;
  const forecast = Array.isArray(row.FCST_PPLTN) ? row.FCST_PPLTN : [];
  return {
    level: levels.has(row.AREA_CONGEST_LVL) ? row.AREA_CONGEST_LVL : null,
    updatedAt: typeof row.PPLTN_TIME === 'string' ? row.PPLTN_TIME : null,
    forecast: forecast
      .filter(item => item && levels.has(item.FCST_CONGEST_LVL) && typeof item.FCST_TIME === 'string')
      .map(item => ({ time: item.FCST_TIME.replace(' ', 'T').slice(0, 16), level: item.FCST_CONGEST_LVL }))
  };
}

export default async function crowd(request, response) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({ error: 'GET 요청만 사용할 수 있습니다.' });
  }
  if (typeof request.query.park !== 'string' || !supportedAreas.has(request.query.park)) {
    return response.status(404).json({ error: '혼잡도 정보를 제공하지 않는 공원입니다.' });
  }
  const key = process.env.SEOUL_API_KEY;
  if (!key) return response.status(503).json({ error: '혼잡도 연동을 설정하는 중입니다.' });

  const area = supportedAreas.get(request.query.park);
  const url = [endpoint, encodeURIComponent(key), 'json/citydata_ppltn/1/1', encodeURIComponent(area)].join('/');
  try {
    const upstream = await fetch(url, { signal: AbortSignal.timeout(5500), redirect: 'error' });
    const result = upstream.ok ? normalizeCrowd(await upstream.json()) : null;
    if (!result) return response.status(502).json({ error: '서울시 혼잡도 정보를 불러오지 못했습니다.' });
    response.setHeader('Cache-Control', 'public, max-age=60, s-maxage=180');
    return response.json(result);
  } catch {
    return response.status(502).json({ error: '서울시 혼잡도 정보를 불러오지 못했습니다.' });
  }
}
