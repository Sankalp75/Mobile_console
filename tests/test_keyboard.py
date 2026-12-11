"""
Mobile Console — Virtual Keyboard Backend Tests
(arrow-key mapping used by the NFS/Wine quickplay script)
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent / "server"))

evdev = pytest.importorskip("evdev")
from evdev import ecodes  # noqa: E402

from gamepad_keyboard import KEY_MAP  # noqa: E402


class TestKeyboardMap:
    """The 4 driving buttons must be distinct arrow keys."""

    def test_driving_buttons_are_arrow_keys(self):
        assert KEY_MAP["DPAD_UP"] == ecodes.KEY_UP
        assert KEY_MAP["DPAD_DOWN"] == ecodes.KEY_DOWN
        assert KEY_MAP["DPAD_LEFT"] == ecodes.KEY_LEFT
        assert KEY_MAP["DPAD_RIGHT"] == ecodes.KEY_RIGHT

    def test_menu_and_handbrake_keys(self):
        assert KEY_MAP["START"] == ecodes.KEY_ENTER
        assert KEY_MAP["BACK"] == ecodes.KEY_ESC
        assert KEY_MAP["A"] == ecodes.KEY_SPACE

    def test_desktop_navigation_keys(self):
        # Generic/desktop mode: scroll + navigate from the phone.
        assert KEY_MAP["Y"] == ecodes.KEY_PAGEUP
        assert KEY_MAP["X"] == ecodes.KEY_PAGEDOWN
        assert KEY_MAP["B"] == ecodes.KEY_TAB
        assert KEY_MAP["L_THUMB"] == ecodes.KEY_HOME
        assert KEY_MAP["R_THUMB"] == ecodes.KEY_END

    def test_keys_are_distinct(self):
        assert len(set(KEY_MAP.values())) == len(KEY_MAP)
