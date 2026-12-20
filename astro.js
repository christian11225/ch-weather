/* Moon position via Open-Meteo (hourly moon_phase), so the moon shown in the
   scene really is in the sky. Own Meeus calculation in weather.js is the fallback. */
import * as W from './weather.js?v=5';

export async function loadAstro(place) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
    '&hourly=moon_phase&forecast_days=2&timezone=auto';
  const d = await W.fetchJSON(url);
  return d.hourly; // { time:[], moon_phase:[0..1] }
}

export function moonPhaseFromOpenMeteo(hourly, now) {
  const t = now.getTime();
  let v = null;
  for (let i = 0; i < hourly.time.length; i++) {
    if (new Date(hourly.time[i]).getTime() <= t) v = hourly.moon_phase[i];
  }
  if (v == null) v = hourly.moon_phase[0];
  const phaseAngle = v * 360;          // 0 = new moon, 180 = full moon
  const illum = (1 - Math.cos((phaseAngle * Math.PI) / 180)) / 2;
  const waxing = v < 0.5;
  let name, emoji;
  if (phaseAngle < 12 || phaseAngle > 348) { name = 'New moon'; emoji = '🌑'; }
  else if (phaseAngle < 78) { name = 'Waxing crescent'; emoji = '🌒'; }
  else if (phaseAngle < 102) { name = 'First quarter'; emoji = '🌓'; }
  else if (phaseAngle < 168) { name = 'Waxing gibbous'; emoji = '🌔'; }
  else if (phaseAngle < 192) { name = 'Full moon'; emoji = '🌕'; }
  else if (phaseAngle < 258) { name = 'Waning gibbous'; emoji = '🌖'; }
  else if (phaseAngle < 282) { name = 'Last quarter'; emoji = '🌗'; }
  else { name = 'Waning crescent'; emoji = '🌘'; }
  return { phase: v, phaseAngle, illum, waxing, name, emoji };
}
