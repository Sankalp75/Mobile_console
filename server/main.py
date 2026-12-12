"""
Mobile Console — Main Server (Zero-dependency HTTP + WebSocket)
Works with ONLY Python stdlib + websockets + evdev. No aiohttp needed.

Architecture:
  - Python's built-in http.server serves the client files (HTML/CSS/JS)
  - websockets library handles the real-time WebSocket connection
  - Both run concurrently via asyncio
  - The HTTP server runs in a thread (it's synchronous but that's fine for
    serving static files — the hot path is WebSocket, not HTTP)
"""

import asyncio
import concurrent.futures
import subprocess
import sys
import os
import platform
import threading
import json
import secrets
import hmac
import time
import socket
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial

import websockets

from config import (
    PORT,
    WS_PORT,
    BIND_ADDRESS,
    LAN_MODE,
    ADB_COMMAND,
    ADB_PORT,
    ADB_WS_PORT,
    CLIENT_DIR,
    MSG_BUTTON,
    MSG_STICK,
    MSG_GYRO,
    MSG_GYRO_ON,
    MSG_GYRO_OFF,
    BTN_PRESSED,
    BTN_RELEASED,
    LOG_INPUTS,
    MAX_BUTTON_ID,
    MAX_STICK_ID,
    MIN_AXIS_VALUE,
    MAX_AXIS_VALUE,
    MAX_CONNECT_ATTEMPTS,
    CENTER_AXIS_VALUE,
    VALID_MSG_TYPES,
)
from gamepad import create_gamepad


# ─── BANNER ──────────────────────────────────────────────────────────

BANNER = """
╔══════════════════════════════════════════════════╗
║                                                  ║
║   📱  M O B I L E   C O N S O L E  🎮           ║
║                                                  ║
║   Your phone is the controller.                  ║
║                                                  ║
╚══════════════════════════════════════════════════╝
"""


# ─── ADB SETUP ───────────────────────────────────────────────────────


def setup_adb():
    """
    Set up the USB tunnel using ADB reverse port forwarding.
    After this, localhost:8888 on the phone reaches the PC.
    """
    print("Setting up USB tunnel...")

    try:
        result = subprocess.run(
            [ADB_COMMAND, "devices", "-l"], capture_output=True, text=True, timeout=10
        )

        devices = []
        for line in result.stdout.splitlines():
            line = line.strip()
            if not line or line.startswith("List of devices") or line.startswith("* "):
                continue
            parts = line.split(None, 2)
            if len(parts) >= 2 and parts[1] == "device":
                devices.append(parts[0])

        if not devices:
            print("⚠️  No Android device detected!")
            print("   Make sure:")
            print("   1. Your phone is plugged in via USB")
            print("   2. USB debugging is enabled on your phone")
            print("   3. You've authorized this PC on your phone")
            print()
            print("   Continuing anyway — WiFi mode or later USB connection will work.")
            return False

        print(f"   ✓ Found {len(devices)} device(s)")

        # Forward HTTP port
        subprocess.run(
            [ADB_COMMAND, "reverse", f"tcp:{ADB_PORT}", f"tcp:{ADB_PORT}"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        # Forward WebSocket port
        subprocess.run(
            [ADB_COMMAND, "reverse", f"tcp:{ADB_WS_PORT}", f"tcp:{ADB_WS_PORT}"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        print(f"   ✓ USB tunnel active: HTTP :{ADB_PORT} + WS :{ADB_WS_PORT}")
        return True

    except FileNotFoundError:
        os_name = platform.system()
        print("⚠️  ADB not found!")
        if os_name == "Linux":
            print("   Install with:")
            print("     Ubuntu/Debian: sudo apt install android-tools-adb")
            print("     Fedora:        sudo dnf install android-tools")
            print("     Arch:          sudo pacman -S android-tools")
        else:
            print("   Install Android SDK Platform Tools:")
            print("   https://developer.android.com/tools/releases/platform-tools")
        print()
        print("   Continuing without USB tunnel.")
        return False

    except subprocess.TimeoutExpired:
        print("⚠️  ADB timed out. Is your phone connected?")
        return False


def _is_private_lan_ip(ip: str) -> bool:
    """True for RFC1918 LAN addresses only (excludes loopback and the
    100.64.0.0/10 CGNAT range used by VPNs incl. Tailscale)."""
    parts = ip.split(".")
    if len(parts) != 4:
        return False
    try:
        a, b = int(parts[0]), int(parts[1])
    except ValueError:
        return False
    return a == 10 or (a == 172 and 16 <= b <= 31) or (a == 192 and b == 168)


def local_ipv4_addresses():
    """This machine's private LAN IPv4s, default-route address first."""
    addresses = set()
    route_ip = None
    try:
        # UDP "connect" only picks the outbound route/interface; no traffic sent.
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            route_ip = s.getsockname()[0]
            addresses.add(route_ip)
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addresses.add(info[4][0])
    except OSError:
        pass
    lan = sorted(a for a in addresses if _is_private_lan_ip(a))
    if route_ip in lan:
        lan.remove(route_ip)
        lan.insert(0, route_ip)
    return lan


def build_allowed_origins(ips=()):
    """Localhost origins always; LAN IPs only in LAN mode (passed in)."""
    origins = {
        "http://localhost:8888",
        "http://127.0.0.1:8888",
        f"http://localhost:{PORT}",
        f"http://127.0.0.1:{PORT}",
    }
    for ip in ips:
        origins.add(f"http://{ip}:{PORT}")
    return frozenset(origins)


LAN_IPS = local_ipv4_addresses() if LAN_MODE else []
# Bind only the primary LAN IP in LAN mode (never all interfaces), so the
# server is not reachable via VPN/bridge interfaces.
SERVER_BIND = LAN_IPS[0] if LAN_IPS else BIND_ADDRESS
ALLOWED_ORIGINS = build_allowed_origins(LAN_IPS)
# Extra CSP connect-src entries for LAN IPs, e.g. "ws://192.168.1.5:8889"
LAN_WS_SOURCES = " ".join(
    f"ws://{ip}:{WS_PORT} ws://{ip}:{PORT}" for ip in LAN_IPS
)


class PersistentRateLimiter:
    """Rate limiter with file-based persistence to survive server restarts."""
    
    def __init__(self, max_attempts=MAX_CONNECT_ATTEMPTS, window_seconds=300):
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts = {}
        self._state_file = Path.home() / ".mobile_console" / "rate_limit.json"
        self._load_state()

    def _load_state(self):
        """Load rate limit state from file."""
        try:
            self._state_file.parent.mkdir(parents=True, exist_ok=True)
            if self._state_file.exists():
                with open(self._state_file, 'r') as f:
                    data = json.load(f)
                    now = time.time()
                    # Filter out old entries
                    self._attempts = {
                        ip: [t for t in attempts if now - t < self.window_seconds]
                        for ip, attempts in data.get('attempts', {}).items()
                    }
        except (json.JSONDecodeError, IOError, OSError):
            self._attempts = {}

    def _save_state(self):
        """Save rate limit state to file."""
        try:
            self._state_file.parent.mkdir(parents=True, exist_ok=True)
            # Use atomic write with temp file
            tmp_file = self._state_file.with_suffix('.tmp')
            with open(tmp_file, 'w') as f:
                json.dump({'attempts': self._attempts}, f)
            tmp_file.replace(self._state_file)
        except (IOError, OSError):
            pass  # Best effort - don't crash if we can't write

    def is_allowed(self, client_ip: str) -> bool:
        now = time.time()
        if client_ip not in self._attempts:
            self._attempts[client_ip] = []

        self._attempts[client_ip] = [
            t for t in self._attempts[client_ip]
            if now - t < self.window_seconds
        ]

        if len(self._attempts[client_ip]) >= self.max_attempts:
            return False

        # Check-only: attempts are counted by record_failure(), so one
        # failed verify counts exactly once (5 tries means 5 tries).
        return True

    def record_failure(self, client_ip: str) -> bool:
        now = time.time()
        if client_ip not in self._attempts:
            self._attempts[client_ip] = []

        self._attempts[client_ip] = [
            t for t in self._attempts[client_ip]
            if now - t < self.window_seconds
        ]

        self._attempts[client_ip].append(now)
        self._save_state()

        if len(self._attempts[client_ip]) >= self.max_attempts:
            return False
        return True

    def clear(self, client_ip: str):
        """Clear rate limit state for a client (after successful auth)."""
        self._attempts.pop(client_ip, None)
        self._save_state()


def _constant_time_compare(a: str, b: str) -> bool:
    if len(a) != len(b):
        return False
    result = 0
    for x, y in zip(a, b):
        result |= ord(x) ^ ord(y)
    return result == 0


# ─── HTTP SERVER (serves client files) ───────────────────────────────


class QuietHTTPHandler(SimpleHTTPRequestHandler):
    ws_port = None
    connect_code = None
    _rate_limiter = PersistentRateLimiter()
    # IP -> expiry (monotonic). Verified IPs expire so a later device that
    # reuses the IP (DHCP) cannot skip the connect code forever.
    _verified_clients = {}
    VERIFIED_TTL_SECONDS = 600

    def log_message(self, format, *args):
        pass

    def end_headers(self):
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
        elif not origin:
            self.send_header("Access-Control-Allow-Origin", "null")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy",
            f"default-src 'self'; "
            f"script-src 'self'; "
            f"style-src 'self' 'unsafe-inline'; "
            f"connect-src 'self' ws://localhost:{PORT} ws://127.0.0.1:{PORT} ws://localhost:{WS_PORT} ws://127.0.0.1:{WS_PORT} {LAN_WS_SOURCES}; "
            f"img-src 'self' data:; "
            f"frame-ancestors 'none'")
        if QuietHTTPHandler.ws_port is not None:
            self.send_header("X-WS-Port", str(QuietHTTPHandler.ws_port))
        super().end_headers()

    def do_GET(self):
        # Check origin for all requests - reject unauthorized origins
        origin = self.headers.get("Origin", "")
        if origin and origin not in ALLOWED_ORIGINS:
            self.send_response(403)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "Forbidden"}).encode())
            return

        if self.path == "/api/config":
            config = {
                "wsPort": QuietHTTPHandler.ws_port,
                "connectCode": None,
            }
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(config).encode())
            return
        if self.path.startswith("/api/verify/"):
            code = self.path.split("/")[-1]
            if not code.isdigit() or len(code) != 6:
                self.send_response(400)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"valid": False, "error": "Invalid code format"}).encode())
                return

            client_ip = self.client_address[0]
            if not QuietHTTPHandler._rate_limiter.is_allowed(client_ip):
                self.send_response(429)
                self.send_header("Content-Type", "application/json")
                self.send_header("Retry-After", "300")
                self.end_headers()
                self.wfile.write(json.dumps({"valid": False, "error": "Too many attempts"}).encode())
                return

            if _constant_time_compare(code, QuietHTTPHandler.connect_code):
                QuietHTTPHandler._rate_limiter.clear(client_ip)
                QuietHTTPHandler._verified_clients[client_ip] = (
                    time.monotonic() + QuietHTTPHandler.VERIFIED_TTL_SECONDS
                )
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(
                    json.dumps(
                        {"valid": True, "wsPort": QuietHTTPHandler.ws_port}
                    ).encode()
                )
            else:
                QuietHTTPHandler._rate_limiter.record_failure(client_ip)
                self.send_response(401)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"valid": False}).encode())
            return
        super().do_GET()


def start_http_server(port, ws_port, directory):
    """
    Start the HTTP file server in a background thread.
    Serves the client/ directory so the phone can load the controller UI.
    """
    QuietHTTPHandler.ws_port = ws_port
    QuietHTTPHandler.connect_code = "".join(
        secrets.choice("0123456789") for _ in range(6)
    )
    handler = partial(QuietHTTPHandler, directory=str(directory))
    httpd = ThreadingHTTPServer((SERVER_BIND, port), handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd


# ─── WEBSOCKET SERVER (real-time input) ──────────────────────────────


class WebSocketServer:
    def __init__(self, gamepad):
        self.gamepad = gamepad
        self.connected_clients = set()
        self._gyro_owner = None
        self._gyro_last_active = 0.0
        self._gyro_timeout = 3.0  # seconds
        self._lock = threading.Lock()

    async def gyro_watchdog(self):
        """Center the right stick if the gyro owner goes silent (dead
        battery, closed tab). The in-message check in _process_binary
        only runs when traffic arrives, which may never happen again."""
        while True:
            await asyncio.sleep(1)
            if (
                self._gyro_owner is not None
                and time.monotonic() - self._gyro_last_active > self._gyro_timeout
            ):
                self._gyro_owner = None
                self.gamepad.set_right_stick(CENTER_AXIS_VALUE, CENTER_AXIS_VALUE)

    async def handler(self, websocket):
        origin = websocket.request.headers.get("Origin", "")
        if origin not in ALLOWED_ORIGINS:
            await websocket.close(1008, "Forbidden")
            return

        # Enforce connect code verification (with expiry)
        client_ip = websocket.remote_address[0]
        verified_until = QuietHTTPHandler._verified_clients.get(client_ip, 0.0)
        if time.monotonic() >= verified_until:
            QuietHTTPHandler._verified_clients.pop(client_ip, None)
            await websocket.close(1008, "Connect code not verified")
            return

        # One controller at a time: a second phone/tab must not drive the
        # same pad (its disconnect would also reset the first client's input).
        with self._lock:
            already_connected = bool(self.connected_clients)
            if not already_connected:
                self.connected_clients.add(websocket)
        if already_connected:
            await websocket.close(1008, "Another controller is already connected")
            return
        client = websocket.remote_address
        print(f"📱 Phone connected! ({client[0]}:{client[1]})")
        print(f"   → {len(self.connected_clients)} client(s) active")

        try:
            async for message in websocket:
                if isinstance(message, bytes):
                    self._process_binary(message, websocket)
        except websockets.exceptions.ConnectionClosed:
            pass
        finally:
            with self._lock:
                self.connected_clients.discard(websocket)
            if self._gyro_owner is websocket:
                self._gyro_owner = None
                self.gamepad.set_right_stick(CENTER_AXIS_VALUE, CENTER_AXIS_VALUE)
            self.gamepad.reset()
            print(f"📱 Phone disconnected. ({len(self.connected_clients)} remaining)")

    def _process_binary(self, data: bytes, websocket):
        """
        Parse binary messages from the phone.

        Protocol:
            Byte 0: type  (1=button, 2=stick, 3=gyro, 4=gyro_on, 5=gyro_off)
            Byte 1: id    (which button/stick)
            Byte 2: value (pressed/released, or axis position)
            Byte 3: (stick only) second axis value
        """
        if not data:
            return

        # Gyro on/off are 1-2 byte messages (client sends 2) — handle them
        # before the 3-byte minimum below, or they would never take effect.
        if data[0] == MSG_GYRO_ON:
            self._gyro_owner = websocket
            self._gyro_last_active = time.monotonic()
            return
        if data[0] == MSG_GYRO_OFF:
            if self._gyro_owner is websocket:
                self._gyro_owner = None
                self.gamepad.set_right_stick(CENTER_AXIS_VALUE, CENTER_AXIS_VALUE)
            return

        if len(data) < 3:
            return

        # Check gyro timeout: auto-disable if owner hasn't sent data recently
        if self._gyro_owner is not None and time.monotonic() - self._gyro_last_active > self._gyro_timeout:
            self._gyro_owner = None
            self.gamepad.set_right_stick(CENTER_AXIS_VALUE, CENTER_AXIS_VALUE)

        # Explicitly validate byte ranges (defense in depth)
        msg_type = data[0]
        msg_id = data[1]
        msg_value = data[2]

        # Validate message type - must be one of the defined constants
        if msg_type not in VALID_MSG_TYPES:
            return

        if msg_type == MSG_BUTTON:
            # Validate button ID is within valid range
            if msg_id > MAX_BUTTON_ID:
                return
            # Validate button value is exactly pressed or released
            if msg_value not in (BTN_PRESSED, BTN_RELEASED):
                return
            if msg_value == BTN_PRESSED:
                self.gamepad.press_button(msg_id)
            else:
                self.gamepad.release_button(msg_id)

        elif msg_type == MSG_STICK:
            if len(data) < 4:
                return
            # Validate stick ID is within valid range
            if msg_id > MAX_STICK_ID:
                return
            # Validate axis values are within bounds
            x_value = data[2]
            y_value = data[3]
            if not (MIN_AXIS_VALUE <= x_value <= MAX_AXIS_VALUE):
                return
            if not (MIN_AXIS_VALUE <= y_value <= MAX_AXIS_VALUE):
                return
            x_value = max(MIN_AXIS_VALUE, min(MAX_AXIS_VALUE, x_value))
            y_value = max(MIN_AXIS_VALUE, min(MAX_AXIS_VALUE, y_value))
            if msg_id == 0:
                self.gamepad.set_left_stick(x_value, y_value)
            elif msg_id == 1 and self._gyro_owner is not websocket:
                self.gamepad.set_right_stick(x_value, y_value)

        elif msg_type == MSG_GYRO:
            if self._gyro_owner is not websocket:
                return
            if len(data) < 4:
                return
            # Validate axis values are within bounds
            x_value = data[2]
            y_value = data[3]
            if not (MIN_AXIS_VALUE <= x_value <= MAX_AXIS_VALUE):
                return
            if not (MIN_AXIS_VALUE <= y_value <= MAX_AXIS_VALUE):
                return
            x_value = max(MIN_AXIS_VALUE, min(MAX_AXIS_VALUE, x_value))
            y_value = max(MIN_AXIS_VALUE, min(MAX_AXIS_VALUE, y_value))
            self._gyro_last_active = time.monotonic()
            self.gamepad.set_right_stick(x_value, y_value)



# ─── MAIN ───────────────────────────────────────────────────────────


async def main():
    """Start everything."""
    print(BANNER)

    os_name = platform.system()
    print(f"🖥️  Platform: {os_name} ({platform.machine()})")
    print()

    # Step 1: ADB tunnel
    adb_ok = setup_adb()

    # Step 2: Virtual gamepad
    try:
        gamepad = create_gamepad()
    except (PermissionError, RuntimeError) as e:
        sys.exit(1)
    except Exception as e:
        print(f"❌ Failed to create virtual gamepad: {e}")
        if os_name == "Linux":
            print("\n   Fix: add a udev rule for /dev/uinput (see docs/setup.md), or run with sudo")
            print("   Install: pip install evdev")
        sys.exit(1)

    # Step 3: Start HTTP server (serves client files)
    client_dir = Path(__file__).parent.parent / CLIENT_DIR
    if not client_dir.exists():
        print(f"❌ Client directory not found: {client_dir}")
        sys.exit(1)

    httpd = start_http_server(PORT, WS_PORT, client_dir)
    connect_code = QuietHTTPHandler.connect_code
    print(f"🌐 HTTP server running on port {PORT}")
    print(f"🔐 Connect Code: {connect_code}")
    if LAN_MODE:
        for ip in LAN_IPS:
            print(f"📶 WiFi/LAN: http://{ip}:{PORT}/?layout=nfs (phone on same WiFi)")
        print("⚠️  LAN mode is plain HTTP on your private network only — never expose ports 8888/8889 to the internet.")
    print()

    # Step 4: Start WebSocket server
    ws_server = WebSocketServer(gamepad)
    asyncio.create_task(ws_server.gyro_watchdog())

    async with websockets.serve(
        ws_server.handler,
        SERVER_BIND,
        WS_PORT,
        max_size=1024,  # We only send tiny binary messages
        ping_interval=20,  # Keep-alive pings every 20s
        ping_timeout=10,
    ) as server:
        print(f"🔌 WebSocket server running on port {WS_PORT}")
        print()
        print("   ┌───────────────────────────────────────────────┐")
        print(f"   │  On your phone, open Chrome and go to:        │")
        print(f"   │  → http://localhost:{PORT}                     │")
        print("   └───────────────────────────────────────────────┘")
        print()

        if adb_ok:
            print("   ✅ USB tunnel is active — connection will be instant!")
        else:
            print("   ⚠️  No USB tunnel — connect your phone and restart.")
        print()

        if os_name == "Linux":
            print("   💡 Test with: jstest /dev/input/js* or evtest")
            print()

        print("   Press Ctrl+C to stop.\n")

        # Keep running
        try:
            await asyncio.Future()  # Run forever
        except asyncio.CancelledError:
            pass
        finally:
            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                f = pool.submit(httpd.shutdown)
                try:
                    f.result(timeout=5)
                except concurrent.futures.TimeoutError:
                    httpd.server_close()
            gamepad.close()
            print("\n👋 Server stopped. See you next time!")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
