export const KINDS = ['clear', 'mostly-clear', 'partly', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'sleet', 'storm'];

/* Pick the dominant "kind" for the scene */
export function kindFromCode(code) {
  if (code >= 95) return 'storm';
  if ([56, 57, 66, 67].includes(code)) return 'sleet';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if ([51, 53, 55].includes(code)) return 'drizzle';
  if ([61, 63, 65, 80, 81, 82].includes(code)) return 'rain';
  if ([45, 48].includes(code)) return 'fog';
  if (code === 3) return 'cloudy';
  if (code === 2) return 'partly';
  if (code === 1) return 'mostly-clear';
  return 'clear';
}

/* Intensity 0..1 for the precipitation animation */
export function intensityFrom(precipNow, code) {
  if (code >= 95) return 1;
  if (code >= 80) return Math.min(1, 0.55 + precipNow / 3);
  if ([65, 82, 55].includes(code)) return 0.9;
  if ([63, 81, 53, 73, 85].includes(code)) return 0.6;
  if (precipNow > 0.1) return Math.min(1, 0.35 + precipNow / 4);
  return 0.45;
}

export function sunPosition(now, sunriseISO, sunsetISO) {
  const rise = new Date(sunriseISO).getTime();
  const set = new Date(sunsetISO).getTime();
  const t = now.getTime();
  const dayMs = set - rise;
  // altitude estimate via cosine over the day arc (max 60°), negative at night
  if (t >= rise && t <= set) {
    const f = (t - rise) / dayMs; // 0..1
    const alt = Math.sin(f * Math.PI) * 58;
    const az = 90 + f * 180; // E → W
    return { alt, az };
  }
  const nightMs = 86400000 - dayMs;
  const nt = t > set ? t - set : t - (rise - 86400000);
  const f = Math.min(1, nt / nightMs);
  const alt = -6 - Math.sin(f * Math.PI) * 44;
  return { alt, az: f < 0.5 ? 270 + f * 180 : 90 + (f - 0.5) * 180 };
}

export function nextSunEvent(now, daily) {
  for (let i = 0; i < daily.time.length; i++) {
    const sunrise = new Date(daily.sunrise[i]);
    const sunset = new Date(daily.sunset[i]);
    if (sunset > now) {
      if (sunrise > now && sunrise < sunset) return { type: 'sunrise', at: sunrise };
      return { type: 'sunset', at: sunset };
    }
  }
  return null;
}

export function fmtDuration(ms) {
  if (ms < 0) ms = 0;
  const mins = Math.round(ms / 60000);
  const h = Math.floor(mins / 60), m = mins % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}
