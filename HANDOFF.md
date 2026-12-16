# Fan project: WBR2 → ESP32-C3 (ESPHome) handoff, 2026-12-16

## Goal
Replace the dead Tuya WBR2 WiFi module in a ceiling fan with light with an ESP32-C3 Super Mini
running ESPHome (local control, later web page/API, maybe Home Assistant/Google Home).
The 433 MHz remote is handled by the fan's own MCU and still works.

## Current state
- Firmware: /home/uanve/projects/fan/fan.yaml. Secrets in secrets.yaml (git-ignored, BACK IT UP:
  it holds the API/OTA key, so losing it means no more WiFi updates).
- ESPHome 2026.12.0 in venv: ~/.esphome-venv/bin/esphome
- ESP is soldered in the fan, NO USB access anymore. Everything goes over WiFi:
  - update: `~/.esphome-venv/bin/esphome run fan.yaml --device fan.local --no-logs`
  - logs:   `~/.esphome-venv/bin/esphome logs fan.yaml --device fan.local`
- Device: fan.local / 192.168.1.145, WiFi RSSI about -71 dB, web page at http://fan.local (web_server v3).
- Config: esp-idf, output_power 8.5dB, fallback AP "Fan Fallback" + captive_portal (improv_ble removed 2026-12-17 to free RAM),
  api + ota with encryption, uart debug (direction BOTH), tuya component.
- UART: tx_pin GPIO4, rx_pin GPIO3, 9600 baud (pins swapped in software; see below).
- First build takes about 20 min; adding new components triggers a near-full IDF rebuild.
  The Pi SD card is tight on space (about 2.6 GB free).

## Removed part: the WiFi adapter board (not the fan's controller)
- Small green PCB marked TY001, dated 2023.3.15, carrying a Tuya WBR2 (WiFi+BT; its WiFi was dead).
- Plugged into the fan main board by 4 pins, in order TX, RX, GND, 3.3V (row marked A05020-IOT).
- Second row A02028-IOT was unused and has 3.3V/GND SWAPPED: not a wiring reference.
- So the ESP is wired to the main board's header, not to WBR2 module pads (ignore WBR2 pin numbers).

## Wiring (as soldered)
- GPIO3 → header "TX". MCU frames arrive here, so the labels are from the MAIN BOARD's view
  (TX = MCU's TX). The ESP uses GPIO3 as RX.
- GPIO4 → header "RX" (= MCU's RX). The ESP uses it as TX. Logically correct per the labels.
- 3V3, GND connected; 5V unconnected; 100 µF cap across 3V3/GND.

## Findings
- 9600 baud is correct: the MCU's frames decode cleanly (55 AA 03 07 ...).
- The MCU spontaneously sends full status (cmd 0x07) when the state changes (remote presses).
- Datapoints (Tuya ceiling fan with light layout, only DP20 confirmed):
  20 bool light on/off (CONFIRMED), 21 enum light mode, 22 int brightness (1000),
  23 int colour temperature, 25/28 string scene/control, 26 int light timer,
  60 bool fan on/off, 61 enum fan mode, 62 int fan speed (currently 3),
  63 enum direction, 64 int fan timer.
- Oddity: each light press is logged as ON then OFF about 0.5 s later. Unclear whether that is real.

## OPEN PROBLEM: MCU never answers the ESP
- 0 heartbeat replies (no `<<< 03:00` frames) across many heartbeats; tuya stuck at
  "Initialization failed at init_state 0". So RX works and TX from the ESP does not reach the MCU.
- Re-checked 2026-12-16: still 0 replies; ESP sends correct 55 AA 00 00 00 00 FF heartbeats.
  The MCU also sent an unsolicited 55 AA 03 25 00 00 27 frame.
- Since the labels say the wiring is right, suspects (in order):
  1. Bad joint/break between the GPIO4 pin and the header "RX" pin, or the wire on the wrong row.
  2. The TY001 board had parts in the RX path (resistor/transistor/level shifter) that the MCU
     relies on, e.g. a 5 V MCU. Check: idle voltage on header "TX" (should be ~3.3 V, NOT 5 V).
  3. Dead GPIO4 → diagnostic firmware: GPIO4 as a web switch, measure 0/3.3 V at the header.
- 2026-12-16 later: continuity GPIO4 ↔ header RX is OK. Added web buttons (fan.yaml `button:`)
  that write raw frames (DP20 on/off, product query 0x01, status query 0x08) to the UART,
  bypassing tuya init. Log shows them sent correctly; MCU did NOT react (no light change, no reply).
  The earlier status dumps were from remote presses, not replies. User won't measure live voltages.
  Suspect #2 now favoured: find the MCU part number / supply voltage (unpowered continuity from
  MCU VCC to header 3.3V) and look for parts between header RX and the MCU.
- Main board (from photo): BLDC driver, U1 = MCU (marking unread), 12-pin connector
  U V W GND 24V BZ RF 5V PW2 PW1 RX TX. Continuity GPIO4 → connector RX: OK.
  Conclusion: wiring fine; most likely the MCU runs at 5V and ignores the ESP's 3.3V TX.
  Fix chosen: 4-ch BSS138 level shifter (LV=ESP 3V3, HV=connector 5V, GND common,
  LV1 GPIO4→HV1 RX, LV2 GPIO3→HV2 TX). Then test with the "Raw light ON (DP20)" web button.
- Old next step (done): continuity GPIO4 ↔ header RX ↔ MCU pin (fan unplugged); photo of both sides of TY001.
  After fixing, verify heartbeat replies over several minutes, then test commands (DP20 light).

## SOLVED 2026-12-16
- After a fan power-cycle with the ESP connected, raw DP20 commands switched the light and the MCU
  confirmed each one. Wiring and voltage were fine all along; the MCU had apparently stopped
  listening. If commands stop working again: power-cycle the fan first.
- The MCU still never answers heartbeats (tuya "init_state 0" error is expected and harmless):
  ESPHome's tuya component sends datapoint commands regardless and learns DPs from 0x07 reports.
- The GPIO4 "self-test" (gpio_get_level readback) reported 0 edges even though TX works: that test
  method is invalid, don't trust it.
- fan.yaml is now the final config: tuya fan (60/62/63), tuya light (20/22/23), boot-time status
  query (cmd 0x08), "Refresh state" button. uart debug removed. speed_count: 6 is a GUESS.

- Remote values: colour DP23 yellow=0 / grey=500 / blue=1000 (→ color_temperature_invert: true);
  dimmer steps ~155 on DP22. Timer DP64 values for 1H/4H still unknown (not added yet).
- Custom web page: fan_ui.js via web_server js_include (js_url/css_url ""), served at http://fan.local.
  Direction is a tuya select "Direction" on DP63 (0 Summer / 1 Winter: GUESS) because the web API
  can't set fan direction.
- REST: POST /fan/Fan/toggle, /fan/Fan/turn_on?speed_level=N, /light/Light/toggle,
  /light/Light/turn_on?brightness=0-255&color_temp=370|262|154, /select/Direction/set?option=Winter;
  GET /fan/Fan, /light/Light, /select/Direction, /events (SSE).
- Remote access idea (not built): Pi API with token → fan.local, exposed via cloudflared tunnel
  (no open ports), or Tailscale. Never expose the ESP itself.

## After that (originally planned)
- Write the final config: tuya fan (switch 60, speed 62, maybe direction 63), tuya light
  (switch 20, brightness 22, maybe colour temperature 23), select for mode 61. Remove uart debug.
- Control: web page/REST at fan.local (e.g. POST /fan/<name>/turn_on?speed_level=2, live
  /events stream). Plan for web-triggered automation: a Pi script that polls a web source and
  calls fan.local (cloudflared already on this Pi). Do not expose the ESP to the internet.
- Google Home needs Home Assistant (Nabu Casa or a Matter bridge); HA is not installed.

## Safety
Never connect USB to the ESP while it is wired to the fan; the low-voltage side may not be isolated
from mains.
