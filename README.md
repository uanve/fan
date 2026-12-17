# Fan (ESPHome)

An ESP32-C3 Super Mini replaces the ceiling fan's dead Tuya WBR2 WiFi board, for local
control of the fan and light. The 433 MHz remote keeps working as before.

- Web page: http://fan.local (custom page, `fan_ui.js`)
- Firmware config: `fan.yaml`; secrets in `secrets.yaml` (not in git; back it up,
  it holds the OTA key). Template: `secrets.yaml.example`.
- Progress, wiring and findings: `HANDOFF.md`

## Safety

The ESP is soldered into the fan. **Never connect USB to it**: the fan's low-voltage side may
not be isolated from mains. All updates go over WiFi.

## Update and logs

```sh
~/.esphome-venv/bin/esphome run  fan.yaml --device fan.local --no-logs   # build + flash over WiFi
~/.esphome-venv/bin/esphome logs fan.yaml --device fan.local             # live logs
```

The first build is slow on the Pi (up to ~20 min).

## Troubleshooting

- `Initialization failed at init_state 0` in the logs is **expected**: the fan's controller never
  answers heartbeats, but it obeys commands and reports every change.
- If commands stop working: unplug the fan for a few seconds and plug it back in.
- Fan board beeping at random: the ESP restarting (each restart re-announces the network state to
  the fan's MCU). `api: reboot_timeout: 0s` stops ESPHome's restart every 15 min when no Home
  Assistant is connected. "Reset reason" / "Free heap" sensors (debug component) show why it restarted:
  `curl http://fan.local/text_sensor/Reset%20reason`
- WiFi change: no Bluetooth (removed to save RAM); use the "Fan Fallback" hotspot.

## Datapoints (Tuya)

| DP | What | Values |
|----|------|--------|
| 20 | Light on/off | bool |
| 22 | Brightness | 100–1000 (MCU raises lower values to 100; remote dimmer steps ~155) |
| 23 | Colour | 0 yellow/warm, 500 grey/neutral, 1000 blue/cool |
| 60 | Fan on/off | bool |
| 62 | Fan speed | 1–6 |
| 63 | Direction (summer/winter) | enum 0/1 (which is summer: not yet checked) |
| 64 | Timer (1H/4H) | int, values not yet known |

## HTTP API (local network only)

| Action | Request |
|--------|---------|
| Fan on/off | `POST /fan/Fan/toggle` (or `turn_on` / `turn_off`) |
| Fan speed | `POST /fan/Fan/turn_on?speed_level=1..6` |
| Light on/off | `POST /light/Light/toggle` |
| Brightness | `POST /light/Light/turn_on?brightness=0..255` |
| Colour | `POST /light/Light/turn_on?color_temp=370` (warm) / `262` / `154` (cool) |
| Direction | `POST /select/Direction/set?option=Summer` or `Winter` |
| State | `GET /fan/Fan`, `GET /light/Light`, `GET /select/Direction` |
| Live updates | `GET /events` (server-sent events) |

The ESP has no authentication: never expose it to the internet.

## Remote control (AC service on Render)

The ESP polls the AC service every 3 s over HTTPS (`interval` + `http_request` in `fan.yaml`):
it reports its state and picks up commands queued from the service's Fan page. It only makes
outgoing requests, like the AC's ESP, so no ports are opened at home.

- `service_url` / `service_device_id`: substitutions at the top of `fan.yaml`.
- `service_token` in `secrets.yaml`: the service's `DEVICE_API_TOKEN` (falls back to `INDOOR_INGEST_TOKEN`).
- In the service: room settings → Pages → tick **Fan**, then Fan ESP → enter the device ID (`fan`).
