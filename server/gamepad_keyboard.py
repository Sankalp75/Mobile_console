"""
Mobile Console — Linux Virtual Keyboard

Emulates a physical keyboard (arrow keys) instead of an Xbox pad.
Some games (e.g. Need for Speed under Wine) are simplest to drive with
their keyboard defaults: Up = accelerate, Down = brake, Left/Right = steer.
Wine/SDL read this uinput keyboard exactly like real hardware keys.

Same interface as the gamepad backends:
  .press_button(id)  .release_button(id)  .set_left_stick(x, y)
  .set_right_stick(x, y)  .reset()  .close()
Sticks are no-ops (digital layout sends no stick messages).

Enable with: MOBILECONSOLE_BACKEND=keyboard python main.py
"""

import logging

import evdev
from evdev import UInput, ecodes

from config import BUTTON_MAP, LOG_INPUTS

logger = logging.getLogger(__name__)

# Phone button name -> Linux keyboard key.
# DPAD_* are the driving controls; START/BACK drive game menus;
# A (space) is handbrake in most NFS titles.
# The extra face/stick buttons make the same keyboard useful on the desktop:
# arrows + PgUp/PgDn scroll, Tab/Space/Enter/Esc navigate, Home/End jump.
KEY_MAP = {
    "DPAD_UP": ecodes.KEY_UP,        # Accelerate / scroll up
    "DPAD_DOWN": ecodes.KEY_DOWN,    # Brake / scroll down
    "DPAD_LEFT": ecodes.KEY_LEFT,    # Steer left / navigate left
    "DPAD_RIGHT": ecodes.KEY_RIGHT,  # Steer right / navigate right
    "START": ecodes.KEY_ENTER,       # Menu confirm
    "BACK": ecodes.KEY_ESC,           # Menu back / pause
    "A": ecodes.KEY_SPACE,           # Handbrake / space
    "B": ecodes.KEY_TAB,
    "X": ecodes.KEY_PAGEDOWN,
    "Y": ecodes.KEY_PAGEUP,
    "L_THUMB": ecodes.KEY_HOME,
    "R_THUMB": ecodes.KEY_END,
}


class VirtualKeyboard:
    """Linux virtual keyboard; phone buttons act as arrow keys."""

    def __init__(self):
        capabilities = {ecodes.EV_KEY: list(KEY_MAP.values())}
        try:
            self.device = UInput(capabilities, name="Mobile Console Keyboard")
        except PermissionError:
            raise PermissionError(
                "Cannot access /dev/uinput. Fix with one of:\n"
                "  1. Add a udev rule granting your user/group access (see docs/setup.md)\n"
                "  2. Run this server with sudo"
            )
        print("⌨️  Virtual keyboard created! (Linux/uinput)")
        print(f"   → Device: {self.device.device.path}")

    def _key_for(self, button_id):
        button_name = BUTTON_MAP.get(button_id)
        if button_name is None:
            logger.warning("Unknown button ID %s — not in BUTTON_MAP", button_id)
            return None, None
        key = KEY_MAP.get(button_name)
        if key is None:
            logger.warning(
                "Button %r has no keyboard mapping — ignored", button_name
            )
        return button_name, key

    def press_button(self, button_id: int):
        button_name, key = self._key_for(button_id)
        if key is None:
            return
        self.device.write(ecodes.EV_KEY, key, 1)  # 1 = pressed
        self.device.syn()
        if LOG_INPUTS:
            print(f"   ▶ {button_name} PRESSED")

    def release_button(self, button_id: int):
        button_name, key = self._key_for(button_id)
        if key is None:
            return
        self.device.write(ecodes.EV_KEY, key, 0)  # 0 = released
        self.device.syn()
        if LOG_INPUTS:
            print(f"   ■ {button_name} released")

    def set_left_stick(self, x: int, y: int):
        """No-op — keyboard backend is digital-only."""
        pass

    def set_right_stick(self, x: int, y: int):
        """No-op — keyboard backend is digital-only."""
        pass

    def reset(self):
        """Release all keys."""
        for key in KEY_MAP.values():
            self.device.write(ecodes.EV_KEY, key, 0)
        self.device.syn()

    def close(self):
        """Clean up — destroy the virtual keyboard."""
        self.reset()
        self.device.close()
        print("⌨️  Virtual keyboard disconnected.")
