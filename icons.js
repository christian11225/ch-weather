/* Icons (inline SVG, stylised) */
const S = (body, extra = '') => `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" ${extra}>${body}</svg>`;
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315].map(a => `<line x1="32" y1="8" x2="32" y2="15" transform="rotate(${a} 32 32)"/>`).join('');
const SUN = `<circle cx="32" cy="32" r="11" fill="currentColor" stroke="none" opacity=".95"/>${RAYS}`;
const CLOUD_PATH = `M18 44h27a9 9 0 0 0 .5-18 13.5 13.5 0 0 0-25.6-2.5A9.5 9.5 0 0 0 18 44z`;
const CLOUD = `<path d="${CLOUD_PATH}" fill="currentColor" fill-opacity=".16"/>`;
const MOON = `<path d="M39 12a20 20 0 1 0 13 33 22 22 0 0 1-13-33z" fill="currentColor" fill-opacity=".92" stroke="none"/>`;
const SMALL_SUN = `<g transform="translate(8,-6) scale(.72)"><circle cx="32" cy="32" r="11" fill="currentColor" stroke="none"/>${RAYS}</g>`;
const SMALL_MOON = `<g transform="translate(10,-8) scale(.74)">${MOON}</g>`;

export function icon(kind, isDay = 1, size = 64) {
  switch (kind) {
    case 'sun': return S(isDay ? SUN : MOON);
    case 'sun-cloud':
      return S(`${isDay ? SMALL_SUN : SMALL_MOON}<path d="M22 48h23a8 8 0 0 0 .4-16 12 12 0 0 0-22.6-2.2A8.5 8.5 0 0 0 22 48z" fill="currentColor" fill-opacity=".22"/>`);
    case 'cloud': return S(CLOUD + `<path d="${CLOUD_PATH}"/>`);
    case 'fog': return S(`<path d="${CLOUD_PATH}"/><line x1="16" y1="52" x2="48" y2="52"/><line x1="22" y1="58" x2="44" y2="58"/>`);
    case 'drizzle': return S(`<path d="${CLOUD_PATH}" fill="currentColor" fill-opacity=".16"/><line x1="24" y1="49" x2="22" y2="56"/><line x1="33" y1="49" x2="31" y2="56"/><line x1="42" y1="49" x2="40" y2="56"/>`);
    case 'rain': return S(`<path d="${CLOUD_PATH}" fill="currentColor" fill-opacity=".16"/><line x1="23" y1="48" x2="19" y2="59"/><line x1="33" y1="48" x2="29" y2="59"/><line x1="43" y1="48" x2="39" y2="59"/>`);
    case 'rain-heavy': return S(`<path d="${CLOUD_PATH}" fill="currentColor" fill-opacity=".16"/><line x1="21" y1="47" x2="16" y2="60"/><line x1="29" y1="47" x2="24" y2="60"/><line x1="37" y1="47" x2="32" y2="60"/><line x1="45" y1="47" x2="40" y2="60"/>`);
    case 'snow': return S(`<path d="${CLOUD_PATH}" fill="currentColor" fill-opacity=".16"/><g stroke-width="2"><line x1="24" y1="50" x2="24" y2="58"/><line x1="20.5" y1="52" x2="27.5" y2="56"/><line x1="27.5" y1="52" x2="20.5" y2="56"/><line x1="40" y1="50" x2="40" y2="58"/><line x1="36.5" y1="52" x2="43.5" y2="56"/><line x1="43.5" y1="52" x2="36.5" y2="56"/></g>`);
    case 'snow-heavy': return S(`<path d="${CLOUD_PATH}" fill="currentColor" fill-opacity=".16"/><g stroke-width="2"><line x1="20" y1="50" x2="20" y2="57"/><line x1="17" y1="52" x2="23" y2="55"/><line x1="23" y1="52" x2="17" y2="55"/><line x1="32" y1="51" x2="32" y2="59"/><line x1="28.8" y1="53.2" x2="35.2" y2="56.8"/><line x1="35.2" y1="53.2" x2="28.8" y2="56.8"/><line x1="44" y1="50" x2="44" y2="57"/><line x1="41" y1="52" x2="47" y2="55"/><line x1="47" y1="52" x2="41" y2="55"/></g>`);
    case 'sleet': return S(`<path d="${CLOUD_PATH}" fill="currentColor" fill-opacity=".16"/><g stroke-width="2.2"><line x1="24" y1="49" x2="21" y2="57"/><line x1="33" y1="49" x2="30" y2="57"/></g><circle cx="43" cy="54" r="1.6" fill="currentColor"/>`);
    case 'storm': return S(`<path d="${CLOUD_PATH}" fill="currentColor" fill-opacity=".2"/><path d="M34 44l-7 11h6l-3 9 11-13h-6l4-7z" fill="#ffd166" stroke="#ffd166" stroke-width="1.4"/>`);
    default: return S(CLOUD);
  }
}
