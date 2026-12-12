"""
Mobile Console — Configuration
All constants and settings live here. One place to change everything.
"""

import os

# ─── SERVER ──────────────────────────────────────────────────────────
PORT = 8888  # HTTP server — serves the controller UI
WS_PORT = PORT + 1  # WebSocket server — real-time input (port 8889)
# LAN (WiFi) mode: MOBILECONSOLE_LAN=1 binds the machine's primary LAN IP
# (chosen in main.py) so a phone on the same WiFi can connect directly.
# Default stays localhost-only (USB). LAN mode is plain HTTP — trusted
# private networks only, never expose to the internet.
LAN_MODE = os.environ.get("MOBILECONSOLE_LAN", "").lower() in ("1", "true", "yes")
BIND_ADDRESS = "127.0.0.1"
CLIENT_DIR = "client"  # Folder with HTML/CSS/JS files served to phone

# ─── ADB ─────────────────────────────────────────────────────────────
ADB_COMMAND = "adb"  # Path to ADB executable (assumes it's in PATH)
ADB_PORT = PORT  # HTTP port forwarded over USB
ADB_WS_PORT = WS_PORT  # WebSocket port also forwarded over USB

# ─── BINARY PROTOCOL ────────────────────────────────────────────────
# Message types (byte 0)
MSG_BUTTON = 0x01  # A button was pressed or released
MSG_STICK = 0x02  # A joystick was moved (Phase 2)
MSG_GYRO = 0x03  # Gyroscope data (Phase 2)
MSG_GYRO_ON = 0x04  # Gyroscope aiming activated
MSG_GYRO_OFF = 0x05  # Gyroscope aiming deactivated

# Valid message types
VALID_MSG_TYPES = {MSG_BUTTON, MSG_STICK, MSG_GYRO, MSG_GYRO_ON, MSG_GYRO_OFF}

# Button IDs (byte 1) — maps to Xbox 360 controller buttons
# These numbers match what the phone sends in byte 1
BUTTON_MAP = {
    0: "A",
    1: "B",
    2: "X",
    3: "Y",
    4: "LB",  # Left bumper
    5: "RB",  # Right bumper
    6: "BACK",  # Back / Select
    7: "START",  # Start / Menu
    8: "L_THUMB",  # Left stick click
    9: "R_THUMB",  # Right stick click
    10: "DPAD_UP",
    11: "DPAD_DOWN",
    12: "DPAD_LEFT",
    13: "DPAD_RIGHT",
}

# Validation bounds
MAX_BUTTON_ID = max(BUTTON_MAP.keys())
MAX_STICK_ID = 1  # Left (0) and right (1) sticks
MIN_AXIS_VALUE = 0
MAX_AXIS_VALUE = 255
CENTER_AXIS_VALUE = 128

# Button values (byte 2)
BTN_PRESSED = 1
BTN_RELEASED = 0

# ─── SECURITY ────────────────────────────────────────────────────────
CONNECT_CODE_LENGTH = 6  # 6-digit code
MAX_CONNECT_ATTEMPTS = 5  # Max failed attempts before rate limiting

# ─── LOGGING ─────────────────────────────────────────────────────────
LOG_INPUTS = False  # Set True to print every button press (debug)


def axis_to_int16(value: int) -> int:
    """Protocol axis 0-255 (128 = center) -> virtual pad -32768..32767."""
    return int((value / 255.0) * 65535 - 32768)
