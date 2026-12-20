/* Data layer: Open-Meteo (forecast, air quality, geocoding, moon phase),
   Buienradar (2-hour precipitation nowcast), MET Norway (weather alerts),
   own moon calculation (Meeus). */

const OM = 'https://api.open-meteo.com/v1/forecast';
const OM_AIR = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const BUIEN = 'https://gadgets.buienradar.nl/data/raintext/';
const METALERTS = 'https://api.met.no/weatherapi/metalerts/2.0/current.json';

/* Fallback location, used when geolocation is unavailable or denied. */
export const DEFAULT_PLACE = { name: 'Leiden', latitude: 52.15833, longitude: 4.49306, admin1: 'South Holland', country: 'Netherlands' };

/* ---------- helpers ---------- */
export async function fetchJSON(url, { timeout = 12000, text = false } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return text ? await r.text() : await r.json();
  } finally { clearTimeout(t); }
}

export async function geocode(query) {
  const url = `${GEO}?name=${encodeURIComponent(query)}&count=6&language=en&format=json`;
  const d = await fetchJSON(url);
  return (d.results || []).map(r => ({
    name: r.name, latitude: r.latitude, longitude: r.longitude,
    admin1: r.admin1 || '', country: r.country || '', countryCode: r.country_code,
    population: r.population || 0, id: r.id
  }));
}

/* Open-Meteo: current + hourly (48h) + 15-min nowcast + daily (7d) */
export function forecastURL(place) {
  const p = `latitude=${place.latitude}&longitude=${place.longitude}&timezone=auto`;
  return `${OM}?${p}` +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,' +
    'cloud_cover,pressure_msl,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility' +
    '&minutely_15=precipitation,weather_code,visibility' +
    '&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,rain,snowfall,weather_code,cloud_cover,is_day,uv_index,wind_speed_10m,wind_gusts_10m,relative_humidity_2m,visibility' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,' +
    'sunrise,sunset,daylight_duration,uv_index_max,precipitation_sum,precipitation_hours,precipitation_probability_max,' +
    'wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant' +
    '&forecast_days=7&forecast_minutely_15=16&wind_speed_unit=kmh';
}

export function airURL(place) {
  return `${OM_AIR}?latitude=${place.latitude}&longitude=${place.longitude}&timezone=auto` +
    '&current=european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide' +
    '&hourly=pm2_5&forecast_days=1';
}

export async function loadAll(place, onPartial) {
  const out = { place };
  const tasks = [
    fetchJSON(forecastURL(place)).then(d => { out.forecast = d; onPartial && onPartial(out); }),
    fetchJSON(airURL(place)).then(d => { out.air = d; }).catch(() => {}),
    loadRainNowcast(place).then(d => { out.rain = d; onPartial && onPartial(out); }).catch(() => {}),
    loadAlerts(place).then(d => { out.alerts = d; onPartial && onPartial(out); }).catch(() => {})
  ];
  await Promise.allSettled(tasks);
  if (!out.forecast) throw new Error('Weather data could not be fetched');
  out.fetchedAt = new Date();
  return out;
}

/* Buienradar 2-hour nowcast as text (5-minute blocks, value 0..255 → mm/h via 10^((v-109)/32)).
   Netherlands only; callers should fall back to Open-Meteo elsewhere. */
export async function loadRainNowcast(place) {
  const url = `${BUIEN}?lat=${place.latitude.toFixed(2)}&lon=${place.longitude.toFixed(2)}`;
  const txt = await fetchJSON(url, { text: true });
  const blocks = txt.trim().split('\n').map(line => {
    const [v, hm] = line.trim().split('|');
    const raw = Number(v);
    const mmh = raw === 0 ? 0 : Math.pow(10, (raw - 109) / 32);
    return { time: hm, mmh: +mmh.toFixed(2), raw };
  }).filter(b => b.time && isFinite(b.mmh));
  if (!blocks.length) throw new Error('no radar data');
  return { blocks, source: 'Buienradar' };
}

export async function loadAlerts(place) {
  const d = await fetchJSON(`${METALERTS}?lat=${place.latitude.toFixed(3)}&lon=${place.longitude.toFixed(3)}`);
  const feats = (d.features || []).map(f => {
    const p = f.properties || {};
    return {
      title: p.title || p.event || 'Weather alert',
      area: p.area || '', severity: p.severity || '', awareness: p.awareness_level || '',
      event: p.event || '', description: (p.description || '').replace(/\r/g, ''),
      instruction: p.instruction || '', link: (f.properties && f.properties.links && f.properties.links[0] && f.properties.links[0].href) || ''
    };
  });
  return feats.slice(0, 4);
}

/* ---------- WMO weather codes ---------- */
export const WMO = {
  0:  { label: 'Sunny',                 night: 'Clear night',           kind: 'clear',   icon: 'sun' },
  1:  { label: 'Mostly sunny',          night: 'Mostly clear',          kind: 'mostly-clear', icon: 'sun-cloud' },
  2:  { label: 'Partly cloudy',         night: 'Partly cloudy',         kind: 'partly',  icon: 'sun-cloud' },
  3:  { label: 'Overcast',              night: 'Overcast',              kind: 'cloudy',  icon: 'cloud' },
  45: { label: 'Fog',                   night: 'Fog',                   kind: 'fog',     icon: 'fog' },
  48: { label: 'Freezing fog',          night: 'Freezing fog',          kind: 'fog',     icon: 'fog' },
  51: { label: 'Light drizzle',         night: 'Light drizzle',         kind: 'drizzle', icon: 'drizzle' },
  53: { label: 'Drizzle',               night: 'Drizzle',               kind: 'drizzle', icon: 'drizzle' },
  55: { label: 'Heavy drizzle',         night: 'Heavy drizzle',         kind: 'drizzle', icon: 'drizzle' },
  56: { label: 'Light freezing drizzle', night: 'Light freezing drizzle', kind: 'sleet', icon: 'sleet' },
  57: { label: 'Freezing drizzle',      night: 'Freezing drizzle',      kind: 'sleet',   icon: 'sleet' },
  61: { label: 'Light rain',            night: 'Light rain',            kind: 'rain',    icon: 'rain' },
  63: { label: 'Rain',                  night: 'Rain',                  kind: 'rain',    icon: 'rain' },
  65: { label: 'Heavy rain',            night: 'Heavy rain',            kind: 'rain',    icon: 'rain-heavy' },
  66: { label: 'Light freezing rain',   night: 'Light freezing rain',   kind: 'sleet',   icon: 'sleet' },
  67: { label: 'Freezing rain',         night: 'Freezing rain',         kind: 'sleet',   icon: 'sleet' },
  71: { label: 'Light snowfall',        night: 'Light snowfall',        kind: 'snow',    icon: 'snow' },
  73: { label: 'Snowfall',              night: 'Snowfall',              kind: 'snow',    icon: 'snow' },
  75: { label: 'Heavy snowfall',        night: 'Heavy snowfall',        kind: 'snow',    icon: 'snow-heavy' },
  77: { label: 'Snow grains',           night: 'Snow grains',           kind: 'snow',    icon: 'snow' },
  80: { label: 'Light showers',         night: 'Light showers',         kind: 'rain',    icon: 'rain' },
  81: { label: 'Showers',               night: 'Showers',               kind: 'rain',    icon: 'rain' },
  82: { label: 'Heavy showers',         night: 'Heavy showers',         kind: 'rain',    icon: 'rain-heavy' },
  85: { label: 'Light snow showers',    night: 'Light snow showers',    kind: 'snow',    icon: 'snow' },
  86: { label: 'Snow showers',          night: 'Snow showers',          kind: 'snow',    icon: 'snow-heavy' },
  95: { label: 'Thunderstorm',          night: 'Thunderstorm',          kind: 'storm',   icon: 'storm' },
  96: { label: 'Thunderstorm with hail', night: 'Thunderstorm with hail', kind: 'storm', icon: 'storm' },
  99: { label: 'Severe thunderstorm with hail', night: 'Severe thunderstorm with hail', kind: 'storm', icon: 'storm' }
};
export function wmo(code) { return WMO[code] || { label: 'Unknown', night: 'Unknown', kind: 'cloudy', icon: 'cloud', unknown: true }; }
export function describe(code, isDay = 1) {
  const w = wmo(code);
  return { ...w, text: isDay ? w.label : w.night };
}

/* ---------- formatting ---------- */
export const LOCALE = 'en-GB';
export const fmtTemp = v => (v == null || !isFinite(v)) ? '–' : Math.round(v) + '°';
export const fmtTemp1 = v => (v == null || !isFinite(v)) ? '–' : v.toFixed(1) + '°';
export const fmtHour = iso => new Date(iso).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
export const fmtDay = iso => new Date(iso).toLocaleDateString(LOCALE, { weekday: 'short' });
export const fmtDayLong = iso => new Date(iso).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtNum = (v, d = 0) => v == null || !isFinite(v) ? '–' : v.toFixed(d);

export function windDirection(deg) {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(((deg % 360) / 22.5)) % 16];
}
export function beaufort(kmh) {
  const lim = [1, 5, 11, 19, 28, 38, 49, 61, 74, 88, 102, 117];
  let b = 0; for (const l of lim) if (kmh >= l) b++; else break;
  return b;
}
export function aqiLabel(aqi) {
  if (aqi == null) return { label: '–', color: '#8b93a7' };
  if (aqi <= 20) return { label: 'Good', color: '#4ade80' };
  if (aqi <= 40) return { label: 'Fair', color: '#a3e635' };
  if (aqi <= 60) return { label: 'Moderate', color: '#facc15' };
  if (aqi <= 80) return { label: 'Poor', color: '#fb923c' };
  if (aqi <= 100) return { label: 'Very poor', color: '#f87171' };
  return { label: 'Extremely poor', color: '#c084fc' };
}
export function uvLabel(uv) {
  if (uv == null) return { label: '–', color: '#8b93a7' };
  if (uv < 3) return { label: 'Low', color: '#4ade80' };
  if (uv < 6) return { label: 'Moderate', color: '#facc15' };
  if (uv < 8) return { label: 'High', color: '#fb923c' };
  if (uv < 11) return { label: 'Very high', color: '#f87171' };
  return { label: 'Extreme', color: '#c084fc' };
}
export function humidityLabel(h) {
  if (h == null) return '–';
  if (h < 30) return 'Dry';
  if (h < 60) return 'Comfortable';
  if (h < 80) return 'Humid';
  return 'Very humid';
}
export function pressureLabel(p) {
  if (p == null) return '–';
  if (p < 1000) return 'Low';
  if (p < 1013) return 'Rather low';
  if (p < 1022) return 'Normal';
  return 'High';
}
export function visibilityLabel(m) {
  if (m == null) return '–';
  const km = m / 1000;
  if (km < 1) return `${Math.round(m)} m`;
  if (km < 10) return `${fmtNum(km, 1)} km`;
  return `${Math.round(km)} km`;
}

/* ---------- Moon (Meeus, accurate enough for phase + position) ---------- */
const rad = d => d * Math.PI / 180;
const deg = r => r * 180 / Math.PI;
export function moonIllumination(date) {
  const JD = date.getTime() / 86400000 + 2440587.5;
  const T = (JD - 2451545.0) / 36525;
  // Sun mean anomaly & longitude
  const M = (357.5291 + 35999.0503 * T) % 360;
  const L0 = (280.46646 + 36000.76983 * T) % 360;
  const C = 1.914602 * Math.sin(rad(M)) + 0.019993 * Math.sin(rad(2 * M)) + 0.000289 * Math.sin(rad(3 * M));
  const sunLon = L0 + C;
  // Moon
  const Lp = (218.3164477 + 481267.88123421 * T) % 360;   // mean longitude
  const D = (297.8501921 + 445267.1114034 * T) % 360;     // mean elongation
  const Mp = (134.9633964 + 477198.8675055 * T) % 360;    // mean anomaly moon
  const F = (93.2720950 + 483202.0175233 * T) % 360;      // argument of latitude
  // main periodic terms (elongation in degrees)
  const elong = 6.289 * Math.sin(rad(Mp)) +
    1.274 * Math.sin(rad(2 * D - Mp)) + 0.658 * Math.sin(rad(2 * D)) +
    0.214 * Math.sin(rad(2 * Mp)) - 0.186 * Math.sin(rad(M)) -
    0.114 * Math.sin(rad(2 * F));
  const moonLon = Lp + elong;
  let phaseAngle = (moonLon - sunLon + 360) % 360; // 0 = new moon, 180 = full moon
  const illum = (1 - Math.cos(rad(phaseAngle))) / 2;
  // Approximate waxing if phase increases
  const nextHour = moonIlluminationRawPhase(new Date(date.getTime() + 3600000));
  const waxing = ((nextHour - phaseAngle + 360) % 360) < 180;
  let name, emoji;
  if (phaseAngle < 12 || phaseAngle > 348) { name = 'New moon'; emoji = '🌑'; }
  else if (phaseAngle < 78) { name = 'Waxing crescent'; emoji = '🌒'; }
  else if (phaseAngle < 102) { name = 'First quarter'; emoji = '🌓'; }
  else if (phaseAngle < 168) { name = 'Waxing gibbous'; emoji = '🌔'; }
  else if (phaseAngle < 192) { name = 'Full moon'; emoji = '🌕'; }
  else if (phaseAngle < 258) { name = 'Waning gibbous'; emoji = '🌖'; }
  else if (phaseAngle < 282) { name = 'Last quarter'; emoji = '🌗'; }
  else { name = 'Waning crescent'; emoji = '🌘'; }
  return { phaseAngle, illum: Math.max(0, Math.min(1, illum)), name, emoji, waxing };
}
function moonIlluminationRawPhase(date) {
  const JD = date.getTime() / 86400000 + 2440587.5;
  const T = (JD - 2451545.0) / 36525;
  const M = (357.5291 + 35999.0503 * T) % 360;
  const L0 = (280.46646 + 36000.76983 * T) % 360;
  const C = 1.914602 * Math.sin(rad(M)) + 0.019993 * Math.sin(rad(2 * M)) + 0.000289 * Math.sin(rad(3 * M));
  const sunLon = L0 + C;
  const Lp = (218.3164477 + 481267.88123421 * T) % 360;
  const D = (297.8501921 + 445267.1114034 * T) % 360;
  const Mp = (134.9633964 + 477198.8675055 * T) % 360;
  const F = (93.2720950 + 483202.0175233 * T) % 360;
  const elong = 6.289 * Math.sin(rad(Mp)) + 1.274 * Math.sin(rad(2 * D - Mp)) +
    0.658 * Math.sin(rad(2 * D)) + 0.214 * Math.sin(rad(2 * Mp)) -
    0.186 * Math.sin(rad(M)) - 0.114 * Math.sin(rad(2 * F));
  return (Lp + elong - sunLon + 720) % 360;
}

/* Rough position of the moon in the sky (azimuth/elevation in degrees) — used to place the moon in the scene */
export function moonPosition(date, lat, lon) {
  const JD = date.getTime() / 86400000 + 2440587.5;
  const T = (JD - 2451545.0) / 36525;
  const Lp = (218.3164477 + 481267.88123421 * T) % 360;
  const D = (297.8501921 + 445267.1114034 * T) % 360;
  const Mp = (134.9633964 + 477198.8675055 * T) % 360;
  const F = (93.2720950 + 483202.0175233 * T) % 360;
  let lambda = Lp + 6.289 * Math.sin(rad(Mp)) + 1.274 * Math.sin(rad(2 * D - Mp)) +
    0.658 * Math.sin(rad(2 * D)) + 0.214 * Math.sin(rad(2 * Mp)) -
    0.114 * Math.sin(rad(2 * F));
  const beta = 5.128 * Math.sin(rad(F)) + 0.281 * Math.sin(rad(Mp + F)) - 0.28 * Math.sin(rad(F - Mp)) -
    0.173 * Math.sin(rad(2 * D - F));
  const eps = 23.439 - 0.0000004 * (JD - 2451545);
  const ra = deg(Math.atan2(Math.sin(rad(lambda)) * Math.cos(rad(eps)) - Math.tan(rad(beta)) * Math.sin(rad(eps)), Math.cos(rad(lambda))));
  const dec = deg(Math.asin(Math.sin(rad(beta)) * Math.cos(rad(eps)) + Math.cos(rad(beta)) * Math.sin(rad(eps)) * Math.sin(rad(lambda))));
  // Greenwich mean sidereal time
  const d = JD - 2451545.0;
  const gmst = (280.46061837 + 360.98564736629 * d) % 360;
  const lst = (gmst + lon) % 360;
  const H = (lst - ra + 360) % 360;
  const sinAlt = Math.sin(rad(lat)) * Math.sin(rad(dec)) + Math.cos(rad(lat)) * Math.cos(rad(dec)) * Math.cos(rad(H));
  const alt = deg(Math.asin(sinAlt));
  let az = deg(Math.atan2(Math.sin(rad(H)), Math.cos(rad(H)) * Math.sin(rad(lat)) - Math.tan(rad(dec)) * Math.cos(rad(lat))));
  az = (az + 180) % 360; // from north, clockwise
  return { alt, az };
}
