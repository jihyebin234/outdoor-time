const rules = { minTemp: 5, maxTemp: 30, maxRain: 35, maxWind: 25 };
const crowdRank = new Map(['여유', '보통', '약간 붐빔', '붐빔'].map((level, index) => [level, index]));
export const timezone = 'Asia/Seoul';
const hourMs = 60 * 60 * 1000;
const seoulTimestamp = time => Date.parse(time + '+09:00');

export function seoulNow(date = new Date()) {
  const format = new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone, dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23'
  });
  return format.format(date).replace(' ', 'T');
}

export function estimateDistance(origin, point) {
  const radians = Math.PI / 180;
  const a = Math.sin((point.lat - origin.lat) * radians / 2) ** 2
    + Math.cos(origin.lat * radians) * Math.cos(point.lat * radians)
    * Math.sin((point.lon - origin.lon) * radians / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function weatherRows(hourly) {
  if (!Array.isArray(hourly?.time) || !Array.isArray(hourly.temperature_2m)
    || !Array.isArray(hourly.precipitation_probability) || !Array.isArray(hourly.wind_speed_10m)) {
    throw new Error('시간대별 예보 형식이 올바르지 않습니다.');
  }
  return hourly.time.slice(0, -1).map((time, index) => ({
    time,
    temperature: hourly.temperature_2m[index],
    // Open-Meteo reports precipitation for the hour ending at the next timestamp.
    rain: hourly.precipitation_probability[index + 1],
    precipitation: hourly.precipitation?.[index + 1] ?? null,
    wind: hourly.wind_speed_10m[index]
  })).filter(row => typeof row.time === 'string'
    && [row.temperature, row.rain, row.wind].every(Number.isFinite));
}

export function nextHourWeather(rows, start) {
  const end = start + hourMs;
  let covered = 0;
  let rain = 0;
  let precipitation = 0;
  let current;
  for (const row of rows) {
    const time = seoulTimestamp(row.time);
    const overlap = Math.min(time + hourMs, end) - Math.max(time, start);
    if (!(overlap > 0)) continue;
    current ??= row;
    covered += overlap;
    rain = Math.max(rain, row.rain);
    precipitation += Number.isFinite(row.precipitation) ? row.precipitation * overlap / hourMs : NaN;
  }
  if (covered !== hourMs) return null;
  return {
    ...current, rain, precipitation: Number.isFinite(precipitation) ? precipitation : null
  };
}

export function rainWarning({ rain, precipitation }) {
  if (rain <= rules.maxRain || precipitation < 1 || !Number.isFinite(precipitation)) return '';
  return '강수확률이 ' + rain + '%이고 예상 강수량이 ' + precipitation.toFixed(1)
    + ' mm라, 비로 인해 야외활동을 추천하기 어려워요.';
}

function missedConditions({ temperature, rain, wind }) {
  const reasons = [];
  if (temperature < rules.minTemp) reasons.push('기온 ' + rules.minTemp + '°C 미만');
  if (temperature > rules.maxTemp) reasons.push('기온 ' + rules.maxTemp + '°C 초과');
  if (rain > rules.maxRain) reasons.push('강수확률 ' + rules.maxRain + '% 초과');
  if (wind > rules.maxWind) reasons.push('풍속 ' + rules.maxWind + ' km/h 초과');
  return reasons;
}

export function recommendTimes(rows, forecast = [], now = seoulNow(), { includeOutsideLimits = false } = {}) {
  const forecastByTime = new Map(forecast.map(item => [item.time, item.level]));
  const buckets = new Map();
  const candidates = rows.filter(({ time }) => {
    const hour = Number(time.slice(11, 13));
    return time >= now && hour >= 7 && hour < 20;
  }).map(row => ({
    ...row,
    missedConditions: missedConditions(row),
    weatherScore: Math.abs(row.temperature - 20) * 2 + row.rain * 1.2 + row.wind,
    level: forecastByTime.get(row.time)
  })).filter(row => includeOutsideLimits || row.missedConditions.length === 0)
    .sort((a, b) => a.weatherScore - b.weatherScore || a.time.localeCompare(b.time));

  for (const row of candidates) {
    const band = Math.floor(row.weatherScore / 8);
    if (!buckets.has(band)) buckets.set(band, []);
    buckets.get(band).push(row);
  }

  const ranked = [];
  for (const bucket of buckets.values()) {
    // Compare crowd forecasts only among nearby weather scores with published forecasts.
    const known = bucket.filter(row => crowdRank.has(row.level))
      .sort((a, b) => crowdRank.get(a.level) - crowdRank.get(b.level) || a.weatherScore - b.weatherScore);
    let next = 0;
    ranked.push(...bucket.map(row => crowdRank.has(row.level) ? known[next++] : row));
  }
  return ranked.slice(0, 3);
}
