# ch-weather

A lightweight, dependency-free weather dashboard with a live, dynamic sky that mirrors the actual weather, sun and moon position at your location. Built with vanilla HTML/CSS/JS — no frameworks, no build step, no tracking.

## Features

- **Current conditions** — temperature, feels-like, condition, wind, humidity, UV index and air quality (EAQI)
- **Next 2 hours** — precipitation nowcast (Buienradar, with an Open-Meteo fallback outside the Netherlands)
- **Hourly forecast** — 24 hours with temperature, precipitation probability and UV/wind
- **5-day forecast** — with temperature range bars and precipitation probability
- **Sun & moon** — sunrise/sunset arc, daylight countdown, real-time moon phase and position
- **UV index chart** for today, with protection advice
- **Weather alerts** (MET Norway)
- **Dynamic canvas sky** — day/night cycle with real sun and moon positions, drifting clouds, rain, snow, thunderstorms with lightning, fog, rainbows and birds
- **Search any place** in the world, or use **browser geolocation**
- **Privacy-friendly location consent** — on the first visit an in-page dialog asks whether to use your location or enter a place manually (no bare browser permission popup). The choice is remembered; the GPS and search buttons in the header let you change it anytime
- **°C / °F** toggle

## Performance & mobile

The animated sky is by far the heaviest part of the page. Three modes are available via the sparkle button in the header (persisted in `localStorage`):

| Mode | Description |
|---|---|
| **Auto** (default) | `lite` on mobile/coarse pointers, `full` on desktop |
| **Full** | 60 fps, devicePixelRatio up to 2, all effects |
| **Off** | Static sky image, redrawn only when the weather changes |

`lite` mode runs at ~20 fps with a lower render resolution, fewer particles and pre-rendered cloud sprites (the expensive per-frame blur is baked once). The animation **pauses while you scroll**, and on mobile the costly `backdrop-filter` glass blurs are replaced by opaque backgrounds. `prefers-reduced-motion` is respected and defaults to **Off**.

## Data sources

- [Open-Meteo](https://open-meteo.com) — forecast, air quality, geocoding, moon phase (CC BY 4.0)
- [Buienradar](https://www.buienradar.nl) — 2-hour precipitation nowcast (Netherlands only; falls back to Open-Meteo elsewhere)
- [MET Norway](https://www.met.no) — weather alerts
- [BigDataCloud](https://www.bigdatacloud.net) — reverse geocoding fallback

## Run locally

No build step. Serve this folder over HTTP(S) — geolocation requires a secure context (HTTPS or localhost):

```bash
python3 -m http.server 8080
```

Then open <http://localhost:8080>. To deploy, upload the files to any static web server (nginx, Caddy, GitHub Pages, ...).

## Tech

- Vanilla JS ES modules, Canvas 2D, inline SVG icons
- Moon position/phase calculated with Meeus astronomical algorithms (with Open-Meteo data as primary source)
- State persisted in `localStorage` (`weather.unit`, `weather.place`, `weather.anim`, `weather.locationConsent`)
- Location can be shared via URL parameters: `?lat=52.16&lon=4.49&name=Leiden`
- Coordinates are only sent to the weather APIs listed above to fetch the forecast; nothing is sent to the app author

## License

MIT — see [LICENSE](LICENSE).
