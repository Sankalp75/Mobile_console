#!/usr/bin/env bash
# Mobile Console — NFS quickplay (Linux + Wine, phone over USB or WiFi)
#
# Starts the Mobile Console server in keyboard mode (phone buttons act as
# arrow keys), waits for the connect code, then launches the game under
# Wine. Everything is cleaned up when the game exits or you press Ctrl+C.
#
# Connection: USB first (lowest latency, via ADB tunnel). If no Android
# device is detected, falls back to WiFi: the server binds its LAN IP
# (MOBILECONSOLE_LAN=1) and the phone opens http://<laptop-IP>:8888/?layout=nfs
# on the same WiFi network. Bluetooth is NOT used — browsers can't reach
# this app over Bluetooth without a native app / PAN setup (see docs).
#
# Usage:
#   ./scripts/play-nfs.sh                        # connect phone first; general
#                                                #   desktop pad (scroll, keys,
#                                                #   navigation in any app)
#   ./scripts/play-nfs.sh --wifi                 # same, but force WiFi even if
#                                                #   a USB device is detected
#   ./scripts/play-nfs.sh [--wifi] /path/to/Game.exe   # connect, then launch
#                                                #   a Wine game (NFS)
#   NFS_EXE=/path/to/Game.exe ./scripts/play-nfs.sh
#   WINEPREFIX=~/.wine-nfs ./scripts/play-nfs.sh /path/to/Game.exe [game args...]
#
# Flow: this script starts the server and prints the phone URL + code.
# Connect the phone, then use it however you like — the script just keeps
# the server running until the game exits (game mode) or you press Ctrl+C.
# Launch games yourself whenever, from any terminal.
#
# Phone: USB cable attached + USB debugging on → http://localhost:8888/?layout=general
#   or, with no cable, same WiFi as the laptop → http://<laptop-IP>:8888/?layout=general
#   (game mode uses ?layout=nfs, the 4-button driving pad)
# Enter the 6-digit code printed below. Buttons (keyboard backend):
#   ▲▼ scroll/accelerate · ◀▶ steer/navigate · Space
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FORCE_WIFI=0
QUIET=0
while [[ "${1:-}" == --* ]]; do
    case "$1" in
        --wifi)  FORCE_WIFI=1 ;;
        --quiet) QUIET=1 ;;
        *) break ;;
    esac
    shift
done
# --quiet: suppress startup/info chatter (errors still go to stderr);
# the phone block below collapses to a single connect line.
say() { if [[ "${QUIET}" == "0" ]]; then echo "$@"; fi; }
EXE="${1:-${NFS_EXE:-}}"
if [[ $# -ge 1 ]]; then shift; fi
GAME_ARGS=("$@")

# Game is optional: no exe = connect-first general mode (server only).
GAME_MODE=0
if [[ -n "$EXE" ]]; then
    [[ -f "$EXE" ]] || { echo "❌ Game executable not found: $EXE" >&2; exit 1; }
    GAME_MODE=1
fi
command -v python3 >/dev/null || { echo "❌ python3 not found in PATH" >&2; exit 1; }
if [[ "${GAME_MODE}" == "1" ]]; then
    command -v wine >/dev/null || { echo "❌ wine not found in PATH" >&2; exit 1; }
fi

# --- /dev/uinput (virtual keyboard device) ---
# Never chmod 666 (world-writable input injection). Load the module, then
# require a udev rule granting your user/group access (see docs/setup.md).
if [[ ! -w /dev/uinput ]]; then
    sudo modprobe uinput 2>/dev/null || true
fi
if [[ ! -w /dev/uinput ]]; then
    echo "❌ Cannot access /dev/uinput. One-time fix (see docs/setup.md):" >&2
    echo '     echo "uinput" | sudo tee /etc/modules-load.d/uinput.conf' >&2
    echo '     echo '\''KERNEL=="uinput", GROUP="input", MODE="0660", TAG+="uaccess"'\'' | sudo tee /etc/udev/rules.d/99-uinput.rules' >&2
    echo "     sudo udevadm control --reload-rules && sudo udevadm trigger" >&2
    echo "   then log out/in (or reboot) so group access applies." >&2
    exit 1
fi

# --- Phone connection: USB first (lowest latency), WiFi fallback ---
LAYOUT="general"
[[ "${GAME_MODE}" == "1" ]] && LAYOUT="nfs"
PHONE_URL="http://localhost:8888/?layout=${LAYOUT}"
LAN_MODE=0
LAN_IP=""
ALT_URLS=""
if [[ "${FORCE_WIFI}" != "1" ]] && command -v adb >/dev/null && adb devices 2>/dev/null | awk '$2 == "device" { found=1 } END { exit !found }'; then
    say "✅ Android device detected over USB"
else
    # No USB tunnel (or --wifi forced) → WiFi fallback.
    # Prefer the default-route source IP (the real WiFi/Ethernet interface);
    # `hostname -I` often lists VPN/bridge IPs first, which phones can't reach.
    LAN_IP="$(ip route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
    if [[ -z "$LAN_IP" ]]; then
        LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
    fi
    # Other IPv4 candidates, printed as fallbacks if the primary is unreachable.
    for cand in $(hostname -I 2>/dev/null); do
        [[ "$cand" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || continue
        [[ "$cand" == "$LAN_IP" ]] && continue
        ALT_URLS="${ALT_URLS} http://${cand}:8888/?layout=${LAYOUT}"
    done
    if [[ -n "$LAN_IP" ]]; then
        LAN_MODE=1
        PHONE_URL="http://${LAN_IP}:8888/?layout=${LAYOUT}"
        say "⚠️  No Android device over USB — falling back to WiFi (LAN mode)."
        say "   Keep the phone on the same WiFi network as this laptop."
        say "   (For USB instead: plug in, enable USB debugging, tap 'Allow', re-run.)"
    else
        echo "⚠️  No Android device over USB and no LAN IP found — WiFi fallback" >&2
        echo "   unavailable. Connect the laptop to WiFi/Ethernet or plug in USB." >&2
    fi
fi

# --- Firewall: in LAN mode the phone must reach ports 8888/8889 ---
# Print the command only — this script never opens firewall ports itself.
if [[ "${LAN_MODE}" == "1" ]] && command -v firewall-cmd >/dev/null \
   && [[ "$(firewall-cmd --state 2>/dev/null)" == "running" ]] \
   && ! firewall-cmd --query-port=8888/tcp >/dev/null 2>&1; then
    echo "🧱 firewalld is on and port 8888 is closed — the phone will NOT reach this server until you run:" >&2
    echo "     sudo firewall-cmd --add-port=8888/tcp --add-port=8889/tcp" >&2
    echo "   (permanent: add --permanent, then: sudo firewall-cmd --reload)" >&2
    echo "   (ufw: sudo ufw allow 8888/tcp; sudo ufw allow 8889/tcp)" >&2
fi

SERVER_LOG="$(mktemp /tmp/mobileconsole-server.XXXXXX.log)"
SERVER_PID=""
GAME_PID=""

cleanup() {
    [[ -n "${GAME_PID}" ]]   && kill "${GAME_PID}"   2>/dev/null || true
    [[ -n "${SERVER_PID}" ]] && kill "${SERVER_PID}" 2>/dev/null || true
    wait 2>/dev/null || true
    rm -f "${SERVER_LOG}"
}
trap cleanup EXIT INT TERM

# --- Start the server in keyboard mode ---
say "🚀 Starting Mobile Console server (keyboard mode)..."
(cd "${REPO_ROOT}/server" && MOBILECONSOLE_BACKEND=keyboard MOBILECONSOLE_LAN="${LAN_MODE}" exec python3 -u main.py) \
    >"${SERVER_LOG}" 2>&1 &
SERVER_PID=$!

CODE=""
for _ in $(seq 1 60); do
    if ! kill -0 "${SERVER_PID}" 2>/dev/null; then
        echo "❌ Server exited early. Log:" >&2
        cat "${SERVER_LOG}" >&2
        exit 1
    fi
    if grep -q "Connect Code:" "${SERVER_LOG}"; then
        CODE="$(grep "Connect Code:" "${SERVER_LOG}" | tail -1 | sed 's/.*Connect Code:[^0-9]*//;s/[^0-9].*//')"
        break
    fi
    sleep 0.5
done
[[ -n "$CODE" ]] || { echo "❌ Timed out waiting for connect code. Log:" >&2; cat "${SERVER_LOG}" >&2; exit 1; }

# Self-check: can this laptop reach its own server via the LAN IP?
if [[ "${LAN_MODE}" == "1" ]]; then
    if python3 -c "import urllib.request,sys; urllib.request.urlopen('http://${LAN_IP}:8888/api/config', timeout=3)" 2>/dev/null; then
        say "✅ Self-check: server reachable at http://${LAN_IP}:8888"
    else
        echo "⚠️  Self-check FAILED: http://${LAN_IP}:8888 not reachable even locally." >&2
        echo "   Server log tail:" >&2; tail -5 "${SERVER_LOG}" >&2
    fi
fi

if [[ "${LAN_MODE}" == "1" ]]; then
    MODE_LINE="WiFi fallback (no USB device) — same WiFi as this laptop"
else
    MODE_LINE="USB cable connected"
fi

if [[ "${GAME_MODE}" == "1" ]]; then
    GAME_LINE="🎮 Launching game: ${EXE}"
else
    GAME_LINE="🖥️  General mode: no game launched — use the phone as a keyboard/scroll pad for anything. Ctrl+C to stop."
fi

if [[ "${QUIET}" == "1" ]]; then
    echo "📱 ${PHONE_URL} code ${CODE}" >&2
else
cat <<EOF

📱 On your phone (${MODE_LINE}):
     1. Open Chrome → ${PHONE_URL}
     2. Enter connect code: ${CODE}
     3. Tap to Start — ▲▼◀▶ + Space
${ALT_URLS:+     If unreachable, try these other IPs:${ALT_URLS}}
     Still unreachable? Check: same WiFi (not guest), VPN off on both
     devices, router AP/client isolation OFF (common on college/office
     WiFi — use USB or your phone hotspot instead), firewall ports open.

${GAME_LINE}
   Server log: ${SERVER_LOG} · Ctrl+C stops the server${GAME_MODE:+$( [[ "${GAME_MODE}" == "1" ]] && echo " and game")}
EOF
fi

if [[ "${GAME_MODE}" == "1" ]]; then
    # --- Launch the game under Wine ---
    if [[ -n "${WINEPREFIX:-}" ]]; then
        WINEPREFIX="${WINEPREFIX}" wine "${EXE}" "${GAME_ARGS[@]+"${GAME_ARGS[@]}"}" &
    else
        wine "${EXE}" "${GAME_ARGS[@]+"${GAME_ARGS[@]}"}" &
    fi
    GAME_PID=$!

    wait "${GAME_PID}" || GAME_STATUS=$?
    say "🏁 Game exited (status ${GAME_STATUS:-0}). Stopping server..."
    exit "${GAME_STATUS:-0}"
fi

# --- General mode: keep serving until Ctrl+C (cleanup trap handles it) ---
say "✅ Phone pad ready — connect now, then use it for scrolling, navigation, or launch any app/game yourself."
SERVER_STATUS=0
wait "${SERVER_PID}" || SERVER_STATUS=$?
exit "${SERVER_STATUS}"
