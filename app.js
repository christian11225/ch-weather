import * as W from './weather.js?v=6';
import { SkyScene } from './scene.js?v=6';
import { icon } from './icons.js?v=6';
import { kindFromCode, intensityFrom, sunPosition, nextSunEvent, fmtDuration } from './derive.js?v=6';
import { loadAstro, moonPhaseFromOpenMeteo } from './astro.js?v=6';

const $ = id => document.getElementById(id);
const scene = new SkyScene($('sky'));

/* Location consent: 'geo' (use browser location) or 'manual' (enter a place
   yourself). Asked via an in-page dialog on the first visit — never a bare
   browser permission popup — and remembered across visits. */
const CONSENT_KEY = 'weather.locationConsent';
const getConsent = () => localStorage.getItem(CONSENT_KEY);
const setConsent = v => localStorage.setItem(CONSENT_KEY, v);

let unit = localStorage.getItem('weather.unit') || 'C';
let place = JSON.parse(localStorage.getItem('weather.place') || 'null') || W.DEFAULT_PLACE;
let data = null;
let lastRender = 0;
let searching = null;

/* ---------- units ---------- */
const toTemp = c => unit === 'F' ? c * 9 / 5 + 32 : c;
const t = c => W.fmtTemp(c == null ? null : toTemp(c));
const t1 = c => W.fmtTemp1(c == null ? null : toTemp(c));
const uSym = () => unit === 'F' ? '°F' : '°C';

/* ---------- small icons used in lists ---------- */
function icoFor(code, isDay, cls = '') {
  const d = W.describe(code, isDay);
  return `<span class="ico-wrap ${cls}">${icon(d.icon, isDay)}</span>`;
}

/* ---------- render ---------- */
function render() {
  if (!data || !data.forecast) return;
  const f = data.forecast;
  const cur = f.current;
  const now = new Date();
  const isDay = computeIsDay(f, now);

  /* place */
  $('placeName').textContent = place.name;
  const sub = [place.admin1, place.country].filter(Boolean).join(', ');
  $('placeSub').textContent = sub || `${place.latitude.toFixed(2)}°, ${place.longitude.toFixed(2)}°`;
  document.title = `${t(cur.temperature_2m)} — ${place.name}`;

  /* temperature & condition */
  const desc = W.describe(cur.weather_code, isDay);
  $('temp').innerHTML = `${t(cur.temperature_2m)}`.replace('°', '<sup>°</sup>');
  $('condIcon').innerHTML = icon(desc.icon, isDay);
  $('cond').textContent = desc.text;
  $('feels').textContent = t1(cur.apparent_temperature) + uSym();

  const extras = [];
  if (cur.precipitation > 0) extras.push(`<b>${W.fmtNum(cur.precipitation, 1)} mm</b> precipitation in the last hour`);
  if (cur.snowfall > 0) extras.push(`<b>${W.fmtNum(cur.snowfall, 1)} cm</b> of snow`);
  if (cur.visibility != null && cur.visibility < 5000) extras.push(`Visibility <b>${W.visibilityLabel(cur.visibility)}</b>`);
  const ev = nextSunEvent(now, f.daily);
  if (ev) extras.push(`${ev.type === 'sunset' ? 'Sunset' : 'Sunrise'} in <b>${fmtDuration(ev.at - now)}</b>`);
  $('nowLine').innerHTML = extras.join(' · ');

  /* UV now (interpolated from hourly values) */
  const uvNow = interpHourly(f, now, 'uv_index');
  const uvl = W.uvLabel(uvNow);
  $('uv').textContent = uvNow == null ? '–' : W.fmtNum(uvNow, 1);
  $('uvLbl').textContent = uvl.label;
  $('uvLbl').style.color = uvl.color;

  /* wind */
  const bft = W.beaufort(cur.wind_speed_10m);
  $('wind').textContent = `${Math.round(cur.wind_speed_10m)} km/h`;
  $('windLbl').textContent = `from ${W.windDirection(cur.wind_direction_10m)} · ${bft} Bft`;

  /* humidity */
  $('hum').textContent = Math.round(cur.relative_humidity_2m) + '%';
  $('humLbl').textContent = W.humidityLabel(cur.relative_humidity_2m);

  /* air quality */
  const aqi = data.air && data.air.current ? data.air.current.european_aqi : null;
  const al = W.aqiLabel(aqi);
  $('aqi').textContent = aqi == null ? '–' : Math.round(aqi);
  $('aqiLbl').textContent = 'EAQI · ' + al.label;
  $('aqiLbl').style.color = al.color;

  renderSun(f, now, cur);
  renderAlerts();
  renderRain(f, now);
  renderHourly(f, now, isDay);
  renderDaily(f);
  renderDetails(f, cur);
  renderMoon(f, now);
  renderUV(f, now);

  $('updated').textContent = `Updated ${data.fetchedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · ${W.fmtDayLong(new Date().toISOString())}`;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', isDay ? '#1c4a7a' : '#0b1020');

  /* scene */
  updateScene(f, cur, now, isDay);
  lastRender = Date.now();
  document.body.dataset.loaded = '1';
}

function computeIsDay(f, now) {
  const d = f.daily;
  const i = d.time.findIndex(x => new Date(x).toDateString() === now.toDateString());
  const k = i >= 0 ? i : 0;
  const rise = new Date(d.sunrise[k]).getTime(), set = new Date(d.sunset[k]).getTime();
  const tm = now.getTime();
  return (tm >= rise && tm <= set) ? 1 : 0;
}

function interpHourly(f, now, key) {
  const h = f.hourly;
  const tm = now.getTime();
  for (let i = 0; i < h.time.length - 1; i++) {
    const a = new Date(h.time[i]).getTime(), b = new Date(h.time[i + 1]).getTime();
    if (tm >= a && tm < b) {
      const va = h[key][i], vb = h[key][i + 1];
      if (va == null || vb == null) return va ?? vb;
      const r = (tm - a) / (b - a);
      return va + (vb - va) * r;
    }
  }
  return h[key][0];
}

function renderSun(f, now, cur) {
  const d = f.daily;
  const i = Math.max(0, d.time.findIndex(x => new Date(x).toDateString() === now.toDateString()));
  const rise = new Date(d.sunrise[i]), set = new Date(d.sunset[i]);
  const dayLen = set - rise;
  const frac = Math.min(1, Math.max(0, (now - rise) / dayLen));
  const isDay = now >= rise && now <= set;
  const ev = nextSunEvent(now, d);
  const iconSun = `<svg viewBox="0 0 24 24"><path d="M12 18V9m0 0-3.2 3.2M12 9l3.2 3.2M3 20h18"/></svg>`;
  const iconSet = `<svg viewBox="0 0 24 24"><path d="M12 6v9m0 0-3.2-3.2M12 15l3.2-3.2M3 20h18"/></svg>`;
  $('sunInfo').innerHTML = `
    <div class="sun-arc">
      <svg viewBox="0 0 200 44" preserveAspectRatio="none">
        <path d="M6 38 A 94 30 0 0 1 194 38" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="1.4" stroke-dasharray="3 4"/>
        <path d="M6 38 A 94 30 0 0 1 ${6 + 188 * frac} ${38 - Math.sin(frac * Math.PI) * 30}" fill="none" stroke="rgba(255,214,130,.85)" stroke-width="2"/>
        <circle cx="${6 + 188 * frac}" cy="${38 - Math.sin(frac * Math.PI) * 30}" r="4.2" fill="${isDay ? '#ffd166' : '#a9b8d8'}"/>
      </svg>
    </div>
    <div class="sun-row"><span class="k">${iconSun}Sunrise</span><span class="v">${W.fmtHour(d.sunrise[i])}</span></div>
    <div class="sun-row"><span class="k">${iconSet}Sunset</span><span class="v">${W.fmtHour(d.sunset[i])}</span></div>
    <div class="countdown">Daylight: <b>${Math.floor((dayLen / 3600000))}h ${Math.round((dayLen % 3600000) / 60000)}m</b>${ev ? ` · <b>${fmtDuration(ev.at - now)}</b> until ${ev.type === 'sunset' ? 'sunset' : 'sunrise'}` : ''}</div>`;
}

function renderAlerts() {
  const el = $('alerts');
  const list = (data.alerts || []).filter(a => a.title);
  if (!list.length) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  el.innerHTML = list.map(a => {
    const sev = /red|orange/i.test(a.awareness) || /severe|extreme/i.test(a.severity) ? (a.severity === 'Extreme' || /red/i.test(a.awareness) ? 'sev-high' : 'sev-moderate') : '';
    return `<div class="alert ${sev}"><div class="b">⚠️</div><div>
      <h3>${esc(a.title)}</h3>
      <p>${esc((a.description || '').split('\n')[0].slice(0, 240))}</p></div></div>`;
  }).join('');
}

function renderRain(f, now) {
  const el = $('rainChart');
  const blocks = data.rain ? data.rain.blocks : null;
  if (blocks && blocks.length) {
    const max = Math.max(0.4, ...blocks.map(b => b.mmh));
    const snow = ['snow', 'sleet'].includes(kindFromCode(f.current.weather_code));
    el.innerHTML = blocks.map(b => {
      const h = Math.max(3, Math.round((b.mmh / max) * 100));
      const cls = b.mmh <= 0 ? 'dry' : b.mmh > 2 ? 'heavy' : snow ? 'snow' : '';
      return `<div class="rain-bar-wrap" title="${b.time} · ${W.fmtNum(b.mmh, 2)} mm/h"><div class="rain-bar ${cls}" style="height:${h}%"></div></div>`;
    }).join('');
    const next = blocks.filter(b => b.mmh >= 0.08);
    const dry = blocks.every(b => b.mmh < 0.08);
    let summary;
    if (dry) summary = 'Dry — no precipitation in the next 2 hours';
    else {
      const first = next[0];
      const peak = next.reduce((a, b) => b.mmh > a.mmh ? b : a, next[0]);
      const heavy = next.some(b => b.mmh >= 2.5);
      summary = `${first.time === blocks[0].time ? 'Now' : `From ${first.time}`} ${snow ? 'snow' : 'rain'} · peak ${W.fmtNum(peak.mmh, 1)} mm/h${heavy ? ' (heavy)' : ''}`;
    }
    $('rainSummary').textContent = summary;
  } else {
    // fallback: 15-min data from Open-Meteo over 2 hours
    const m = f.minutely_15;
    if (m && m.precipitation) {
      const pts = m.precipitation.slice(0, 8).map((p, i) => ({ time: W.fmtHour(m.time[i]), mmh: p * 4 }));
      const max = Math.max(0.4, ...pts.map(p => p.mmh));
      el.innerHTML = pts.map(b => `<div class="rain-bar-wrap" title="${b.time} · ${W.fmtNum(b.mmh, 2)} mm/h"><div class="rain-bar ${b.mmh <= 0 ? 'dry' : ''}" style="height:${Math.max(3, Math.round((b.mmh / max) * 100))}%"></div></div>`).join('');
      const dry = pts.every(p => p.mmh < 0.08);
      $('rainSummary').textContent = dry ? 'Dry — no precipitation in the next 2 hours' : 'Precipitation expected (Open-Meteo nowcast)';
    } else {
      el.innerHTML = '<span class="hint">Precipitation forecast not available.</span>';
      $('rainSummary').textContent = '–';
    }
  }
}

function renderHourly(f, now, isDay) {
  const h = f.hourly;
  const tm = now.getTime();
  let start = h.time.findIndex(x => new Date(x).getTime() >= tm);
  if (start < 0) start = 0;
  const rows = [];
  for (let i = start; i < Math.min(start + 24, h.time.length); i++) {
    const hour = new Date(h.time[i]).getHours();
    const isNow = i === start;
    const isDayHour = h.is_day ? h.is_day[i] : (hour >= 8 && hour < 17 ? 1 : 0);
    const d = W.describe(h.weather_code[i], isDayHour);
    const pop = h.precipitation_probability ? h.precipitation_probability[i] : null;
    const uv = h.uv_index ? h.uv_index[i] : null;
    rows.push(`<div class="hour ${isNow ? 'now' : ''}">
      <div class="h">${isNow ? 'Now' : String(hour).padStart(2, '0') + ':00'}</div>
      <div title="${d.text}">${icon(d.icon, isDayHour)}</div>
      <div class="t">${t(h.temperature_2m[i])}</div>
      <div class="p">${precipLabel(h, i)}</div>
      <div class="u">${uv != null && uv >= 0.5 ? `UV ${W.fmtNum(uv, 1)}` : (h.wind_speed_10m ? `${Math.round(h.wind_speed_10m[i])} km/h` : '')}</div>
    </div>`);
  }
  $('hourly').innerHTML = rows.join('');
}

/* "💧 40%" = probability, "🌧 1.2 mm" = expected amount — only shown when it matters */
function precipLabel(h, i) {
  const pop = h.precipitation_probability ? h.precipitation_probability[i] : null;
  const amt = h.precipitation ? h.precipitation[i] : 0;
  const sn = h.snowfall ? h.snowfall[i] : 0;
  if (amt > 0.05) return sn > 0.05 ? `❄ ${W.fmtNum(amt, 1)}` : `🌧 ${W.fmtNum(amt, 1)}`;
  if (pop != null && pop >= 20) return `💧 ${Math.round(pop)}%`;
  return '';
}

function renderDaily(f) {
  const d = f.daily;
  const days = d.time.length;
  const lo = Math.min(...d.temperature_2m_min.slice(0, days));
  const hi = Math.max(...d.temperature_2m_max.slice(0, days));
  const range = Math.max(1, hi - lo);
  const dayName = (iso, idx) => {
    if (idx === 0) return 'Today';
    if (idx === 1) return 'Tomorrow';
    return W.fmtDay(iso).replace('.', '').replace(/^./, c => c.toUpperCase());
  };
  $('dailyRange').textContent = `${W.fmtNum(toTemp(lo), 0)}° – ${W.fmtNum(toTemp(hi), 0)}° ${uSym()}`;
  $('daily').innerHTML = d.time.slice(0, 5).map((iso, i) => {
    const dsc = W.describe(d.weather_code[i], 1);
    const left = ((d.temperature_2m_min[i] - lo) / range) * 100;
    const width = Math.max(6, ((d.temperature_2m_max[i] - d.temperature_2m_min[i]) / range) * 100);
    const pop = d.precipitation_probability_max ? d.precipitation_probability_max[i] : null;
    const dateLbl = new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return `<div class="day">
      <div class="d">${dayName(iso, i)}<small>${dateLbl}</small></div>
      <div title="${dsc.text}">${icon(dsc.icon, 1)}</div>
      <div class="bar"><i style="left:${left}%;width:${width}%"></i></div>
      <div class="temps"><b>${t(d.temperature_2m_max[i])}</b><span>${t(d.temperature_2m_min[i])}</span></div>
      <div class="rain">${pop != null && pop >= 10 ? `💧 ${Math.round(pop)}%` : ''}</div>
    </div>`;
  }).join('');
}

function renderDetails(f, cur) {
  const d = f.daily;
  const i = Math.max(0, d.time.findIndex(x => new Date(x).toDateString() === new Date().toDateString()));
  const pm = data.air && data.air.current ? data.air.current.pm2_5 : null;
  const items = [
    ['Feels like', `${t1(cur.apparent_temperature)} <small>(${feelsText(cur)})</small>`],
    ['Wind', `${W.windDirection(cur.wind_direction_10m)} ${Math.round(cur.wind_speed_10m)} km/h <small>${W.beaufort(cur.wind_speed_10m)} Bft</small>`],
    ['Gusts', `${Math.round(cur.wind_gusts_10m)} km/h`],
    ['Cloud cover', `${Math.round(cur.cloud_cover)}%`],
    ['Pressure', `${Math.round(cur.pressure_msl)} hPa <small>${W.pressureLabel(cur.pressure_msl)}</small>`],
    ['Visibility', W.visibilityLabel(cur.visibility)],
    ['Dew point', `${t1(cur.temperature_2m - (100 - cur.relative_humidity_2m) / 5)}`],
    ['Precipitation today', `${W.fmtNum(d.precipitation_sum[i], 1)} mm`],
    ['PM2.5', pm != null ? `${W.fmtNum(pm, 1)} µg/m³` : '–'],
    ['UV max today', d.uv_index_max ? W.fmtNum(d.uv_index_max[i], 1) : '–']
  ];
  $('details').innerHTML = items.map(([k, v]) => `<div class="det"><span class="k">${k}</span><span class="v">${v}</span></div>`).join('');
}

function feelsText(cur) {
  const diff = cur.apparent_temperature - cur.temperature_2m;
  if (diff <= -6) return 'much colder';
  if (diff <= -2) return 'colder';
  if (diff >= 6) return 'much warmer';
  if (diff >= 2) return 'warmer';
  return 'as measured';
}

/* Open-Meteo moon phase (exact) with own Meeus calculation as fallback */
let moonCache = { at: 0, key: '', v: null };
async function refreshMoon(placeObj) {
  const key = `${placeObj.latitude},${placeObj.longitude}`;
  if (moonCache.key === key && Date.now() - moonCache.at < 30 * 60 * 1000) return moonCache.v;
  try {
    const h = await loadAstro(placeObj);
    moonCache = { at: Date.now(), key, v: h };
    return h;
  } catch { moonCache = { at: Date.now(), key, v: null }; return null; }
}
function moonFor(now) {
  if (moonCache.v && moonCache.key === `${place.latitude},${place.longitude}`) {
    return moonPhaseFromOpenMeteo(moonCache.v, now);
  }
  return W.moonIllumination(now);
}

function renderMoon(f, now) {
  const m = moonFor(now);
  const dir = m.phaseAngle <= 180 ? 'waxing' : 'waning';
  $('moonCard').innerHTML = `
    <div class="moon-vis">${moonSVG(m)}</div>
    <div class="moon-info">
      <div class="big">${m.emoji} ${m.name}</div>
      <div>Illuminated: <b>${Math.round(m.illum * 100)}%</b> · ${dir}</div>
      <div>Sunset today: <b>${W.fmtHour(f.daily.sunset[0])}</b></div>
      <div>After sunset you can see the moon's current position in the sky here.</div>
    </div>`;
}

function moonSVG(m) {
  const R = 46, cx = 52, cy = 52;
  const k = Math.cos((m.phaseAngle * Math.PI) / 180);
  // draw terminator
  const sweep = m.waxing ? 1 : 0;
  const lit = k >= 0 ? 1 : 0;
  const rx = Math.abs(k) * R;
  const path = `M ${cx} ${cy - R} A ${R} ${R} 0 0 ${lit ? 1 : 0} ${cx} ${cy + R} A ${rx} ${R} 0 0 ${lit ? (sweep ? 0 : 1) : (sweep ? 1 : 0)} ${cx} ${cy - R} Z`;
  return `<svg viewBox="0 0 104 104">
    <circle cx="${cx}" cy="${cy}" r="${R}" fill="#1b2338" stroke="rgba(255,255,255,.12)"/>
    <path d="${path}" fill="#f3f5fb"/>
    <circle cx="${cx - 12}" cy="${cy - 16}" r="7" fill="rgba(160,170,195,.35)"/>
    <circle cx="${cx + 8}" cy="${cy + 10}" r="10" fill="rgba(160,170,195,.3)"/>
    <circle cx="${cx + 18}" cy="${cy - 18}" r="4" fill="rgba(160,170,195,.3)"/>
  </svg>`;
}

function renderUV(f, now) {
  const h = f.hourly;
  const today = now.toDateString();
  const idx = h.time.map((x, i) => ({ x, i })).filter(o => new Date(o.x).toDateString() === today && h.uv_index[o.i] != null);
  const max = Math.max(1, ...idx.map(o => h.uv_index[o.i]));
  $('uvChart').innerHTML = idx.map(o => {
    const v = h.uv_index[o.i];
    const c = W.uvLabel(v).color;
    const hh = Math.max(2, Math.round((v / max) * 100));
    return `<div class="uv-bar-wrap" title="${W.fmtHour(o.x)} · UV ${W.fmtNum(v, 1)}"><div class="uv-bar" style="height:${hh}%;background:${c}"></div></div>`;
  }).join('');
  const peak = idx.reduce((a, o) => (h.uv_index[o.i] > (a ? h.uv_index[a.i] : -1) ? o : a), null);
  $('uvPeak').textContent = peak ? `Peak ${W.fmtNum(h.uv_index[peak.i], 1)} at ${W.fmtHour(peak.x)}` : '–';
  uvArcLabel();
}
function uvArcLabel() {
  if (!data || !data.forecast) return;
  const f = data.forecast, now = new Date();
  const h = f.hourly;
  const idx = h.time.map((x, i) => ({ x, i })).filter(o => new Date(o.x).toDateString() === now.toDateString() && h.uv_index[o.i] != null);
  if (!idx.length) return;
  const peak = idx.reduce((a, o) => (h.uv_index[o.i] > h.uv_index[a.i] ? o : a), idx[0]);
  const uvl = W.uvLabel(h.uv_index[peak.i]);
  $('uvHint').textContent = h.uv_index[peak.i] >= 3
    ? `UV radiation is ${uvl.label.toLowerCase()} today — apply sunscreen and seek shade around noon.`
    : 'UV radiation is low today — no extra protection needed.';
}

/* ---------- scene control ---------- */
function updateScene(f, cur, now, isDay) {
  const dayIdx = Math.max(0, f.daily.time.findIndex(x => new Date(x).toDateString() === now.toDateString()));
  const sp = sunPosition(now, f.daily.sunrise[dayIdx], f.daily.sunset[dayIdx]);
  const mp = W.moonPosition(now, place.latitude, place.longitude);
  const mm = moonFor(now);
  const kind = kindFromCode(cur.weather_code);
  const intensity = intensityFrom(cur.precipitation || 0, cur.weather_code);
  scene.setState({
    kind, isDay, intensity,
    cloudCover: cur.cloud_cover ?? 50,
    wind: cur.wind_speed_10m ?? 10,
    sunAlt: sp.alt, sunAz: sp.az,
    moonAlt: mp.alt, moonAz: mp.az,
    moonIllum: mm.illum, moonWaxing: mm.waxing, moonPhaseAngle: mm.phaseAngle
  });
}

/* ---------- loading ---------- */
async function load(placeObj, { silent = false, persist = true } = {}) {
  if (!silent) toast(`Loading weather for ${placeObj.name}…`, 1200);
  try {
    refreshMoon(placeObj).then(() => { if (data && data.forecast) { renderMoon(data.forecast, new Date()); updateScene(data.forecast, data.forecast.current, new Date(), computeIsDay(data.forecast, new Date())); } });
    const res = await W.loadAll(placeObj, partial => { data = partial; if (partial.forecast) render(); });
    data = res;
    if (persist) localStorage.setItem('weather.place', JSON.stringify(placeObj));
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', res.forecast.current.is_day ? '#1c4a7a' : '#0b1020');
    render();
  } catch (e) {
    console.error(e);
    toast('Failed to fetch weather data — please try again.', 4000);
  }
}

/* ---------- search ---------- */
const input = $('searchInput');
const sug = $('suggestions');
let sugTimer = null, cands = [], selIdx = -1;

input.addEventListener('input', () => {
  const q = input.value.trim();
  clearTimeout(sugTimer);
  if (q.length < 2) { sug.hidden = true; return; }
  sugTimer = setTimeout(async () => {
    try {
      cands = await W.geocode(q);
      selIdx = -1;
      if (!cands.length) { sug.innerHTML = '<li><span>No places found</span></li>'; sug.hidden = false; return; }
      sug.innerHTML = cands.map((c, i) => `<li role="option" data-i="${i}" aria-selected="false"><b>${esc(c.name)}</b><span>${esc([c.admin1, c.country].filter(Boolean).join(', '))}</span></li>`).join('');
      sug.hidden = false;
    } catch { }
  }, 220);
});

input.addEventListener('keydown', e => {
  if (sug.hidden) return;
  const items = [...sug.querySelectorAll('li[data-i]')];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    selIdx = e.key === 'ArrowDown' ? Math.min(items.length - 1, selIdx + 1) : Math.max(0, selIdx - 1);
    items.forEach((li, i) => li.setAttribute('aria-selected', i === selIdx ? 'true' : 'false'));
  } else if (e.key === 'Enter') {
    if (selIdx >= 0 && cands[selIdx]) { e.preventDefault(); pick(cands[selIdx]); }
  } else if (e.key === 'Escape') { sug.hidden = true; }
});

sug.addEventListener('click', e => {
  const li = e.target.closest('li[data-i]');
  if (li) pick(cands[+li.dataset.i]);
});
document.addEventListener('click', e => { if (!e.target.closest('.search')) sug.hidden = true; });

$('searchForm').addEventListener('submit', async e => {
  e.preventDefault();
  await userSearch(input.value);
});

async function userSearch(raw) {
  const q = (raw || '').trim();
  if (!q) return;
  if (selIdx >= 0 && cands[selIdx]) return pick(cands[selIdx]);
  if (cands.length && cands[0].name.toLowerCase().startsWith(q.toLowerCase())) return pick(cands[0]);
  try {
    const found = await W.geocode(q);
    if (found.length) pick(found[0]); else toast('Place not found.', 2500);
  } catch { toast('Search failed — check your connection.', 3000); }
}

function pick(c) {
  place = { name: c.name, latitude: c.latitude, longitude: c.longitude, admin1: c.admin1, country: c.country };
  setConsent('manual');
  input.value = '';
  sug.hidden = true;
  const u = new URL(location.href);
  u.searchParams.set('lat', c.latitude.toFixed(3));
  u.searchParams.set('lon', c.longitude.toFixed(3));
  u.searchParams.set('name', c.name);
  history.replaceState(null, '', u);
  load(place);
}

/* ---------- geolocation ---------- */
async function reverseGeocode(latitude, longitude) {
  let name = 'My location', admin1 = '', country = '';
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=&latitude=${latitude}&longitude=${longitude}&count=1&language=en&format=json`);
    const j = await r.json();
    const c = j.results && j.results[0];
    if (c) { name = c.name; admin1 = c.admin1 || ''; country = c.country || ''; }
  } catch { }
  if (name === 'My location') {
    try {
      const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`);
      const j = await r.json();
      name = j.city || j.locality || j.principalSubdivision || 'My location';
      admin1 = j.principalSubdivision || ''; country = j.countryName || '';
    } catch { }
  }
  return { name, admin1, country };
}

/* Default location: the browser's geolocation, but only after the visitor
   explicitly chose it (consent dialog on first visit, GPS button later).
   Falls back to DEFAULT_PLACE (without persisting it, so the choice is
   asked again on the next visit). */
function locateAndLoad(initial = false) {
  if (!navigator.geolocation || !window.isSecureContext) {
    if (getConsent() === 'geo') localStorage.removeItem(CONSENT_KEY);
    if (initial) load(W.DEFAULT_PLACE, { persist: false, silent: true });
    else toast('Geolocation is not supported by this browser.', 2500);
    return;
  }
  if (!initial) toast('Fetching location…', 1500);
  navigator.geolocation.getCurrentPosition(async pos => {
    const { latitude, longitude } = pos.coords;
    const geo = await reverseGeocode(latitude, longitude);
    place = { name: geo.name, latitude, longitude, admin1: geo.admin1, country: geo.country };
    load(place);
  }, () => {
    /* Failed or denied at browser level: forget the 'geo' choice so the
       consent dialog returns on the next visit. */
    if (getConsent() === 'geo') localStorage.removeItem(CONSENT_KEY);
    if (initial) {
      load(W.DEFAULT_PLACE, { persist: false, silent: true });
      toast('Location unavailable — showing the default location. You can choose again via the location button.', 4000);
    } else {
      toast('Location unavailable or denied.', 3000);
    }
  }, { timeout: 9000, maximumAge: 600000 });
}

$('geoBtn')?.addEventListener('click', () => { setConsent('geo'); locateAndLoad(false); });

/* ---------- location consent dialog (first visit) ---------- */
function showLocationDialog() {
  const dlg = $('locationDialog');
  if (!dlg) return;
  dlg.hidden = false;
  $('locationAllow')?.focus();
}
function hideLocationDialog() {
  const dlg = $('locationDialog');
  if (dlg) dlg.hidden = true;
}
$('locationAllow')?.addEventListener('click', () => {
  setConsent('geo');
  hideLocationDialog();
  locateAndLoad(false);
});
$('locationManual')?.addEventListener('click', () => {
  setConsent('manual');
  hideLocationDialog();
  input.focus();
});

/* ---------- sky animation preference: auto / full / off ---------- */
const animBtn = $('animBtn');
const ANIM_PREFS = ['auto', 'full', 'off'];
function refreshAnimBtn() {
  if (!animBtn) return;
  const label = `Sky animations: ${scene.pref}` + (scene.pref === 'auto' ? ` (${scene.mode} on this device)` : '');
  animBtn.title = label;
  animBtn.setAttribute('aria-label', label);
  animBtn.classList.toggle('anim-off', scene.mode === 'off');
  document.body.dataset.anim = scene.mode;
}
animBtn?.addEventListener('click', () => {
  const next = ANIM_PREFS[(ANIM_PREFS.indexOf(scene.pref) + 1) % ANIM_PREFS.length];
  localStorage.setItem('weather.anim', next);
  scene.setPreference(next);
  refreshAnimBtn();
});
refreshAnimBtn();

/* ---------- units ---------- */
$('unitBtn').addEventListener('click', () => {
  unit = unit === 'C' ? 'F' : 'C';
  localStorage.setItem('weather.unit', unit);
  $('unitBtn').textContent = '°' + unit;
  render();
});
$('unitBtn').textContent = '°' + unit;

/* ---------- toast ---------- */
let toastTimer = null;
function toast(msg, ms = 2500) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); setTimeout(() => { el.hidden = true; }, 300); }, ms);
}
function esc(s = '') { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

window.addEventListener('unhandledrejection', e => {
  console.error('unexpected error', e.reason);
  toast('Something went wrong while fetching the weather. Please try again.', 3500);
});

/* ---------- start ---------- */
const qs = new URLSearchParams(location.search);
const savedPlace = JSON.parse(localStorage.getItem('weather.place') || 'null');
const consent = getConsent();
if (qs.get('lat') && qs.get('lon')) {
  place = { name: qs.get('name') || 'Selected location', latitude: +qs.get('lat'), longitude: +qs.get('lon'), admin1: '', country: '' };
  load(place);
} else if (consent === 'geo') {
  /* Returning visitor who chose location: use it automatically. */
  locateAndLoad(true);
} else if (savedPlace && typeof savedPlace.latitude === 'number') {
  place = savedPlace;
  load(place);
} else if (consent === 'manual') {
  /* Returning visitor who chose manual entry: no dialog, no geolocation. */
  load(W.DEFAULT_PLACE, { persist: false, silent: true });
} else {
  /* First visit: ask via the in-page dialog before any browser permission
     popup. The default location loads behind it so the page is never empty. */
  load(W.DEFAULT_PLACE, { persist: false, silent: true });
  showLocationDialog();
}

/* periodic refresh (5 min) + recompute sun/moon every minute */
setInterval(() => { if (document.visibilityState === 'visible') load(place, { silent: true }); }, 5 * 60 * 1000);
setInterval(() => {
  if (!data || !data.forecast || Date.now() - lastRender < 20000) return;
  const now = new Date();
  renderSun(data.forecast, now);
  renderMoon(data.forecast, now);
  updateScene(data.forecast, data.forecast.current, now, computeIsDay(data.forecast, now));
}, 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(place, { silent: true }); });

/* for tests */
window.__weather = { get data() { return data; }, get place() { return place; }, scene, render, search: (q) => userSearch(q) };
