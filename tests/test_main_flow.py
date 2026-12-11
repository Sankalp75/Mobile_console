"""
Mobile Console — Main Flow Tests
(_process_binary validation + gyro ownership, axis conversion, script syntax)
"""

import shutil
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent / "server"))

from config import axis_to_int16  # noqa: E402
from main import WebSocketServer  # noqa: E402

REPO_ROOT = Path(__file__).parent.parent


class FakeGamepad:
    def __init__(self):
        self.calls = []

    def press_button(self, button_id):
        self.calls.append(("press", button_id))

    def release_button(self, button_id):
        self.calls.append(("release", button_id))

    def set_left_stick(self, x, y):
        self.calls.append(("left", x, y))

    def set_right_stick(self, x, y):
        self.calls.append(("right", x, y))

    def reset(self):
        self.calls.append(("reset",))


class TestProcessBinary:
    def setup_method(self):
        self.pad = FakeGamepad()
        self.server = WebSocketServer(self.pad)
        self.ws = object()  # identity token; handler never calls methods on it here

    def test_valid_button_press_and_release(self):
        self.server._process_binary(bytes([0x01, 0, 1]), self.ws)
        self.server._process_binary(bytes([0x01, 0, 0]), self.ws)
        assert self.pad.calls == [("press", 0), ("release", 0)]

    def test_invalid_messages_are_dropped(self):
        self.server._process_binary(bytes([0x01, 99, 1]), self.ws)   # bad button id
        self.server._process_binary(bytes([0x01, 0, 7]), self.ws)    # bad value
        self.server._process_binary(bytes([0x7F, 0, 1]), self.ws)    # unknown type
        self.server._process_binary(bytes([0x01, 0]), self.ws)       # too short
        self.server._process_binary(bytes([0x02, 0, 10]), self.ws)   # stick needs 4 bytes
        assert self.pad.calls == []

    def test_stick_routing(self):
        self.server._process_binary(bytes([0x02, 0, 200, 30]), self.ws)
        self.server._process_binary(bytes([0x02, 1, 128, 128]), self.ws)
        assert self.pad.calls == [("left", 200, 30), ("right", 128, 128)]

    def test_gyro_only_from_owner_and_blocks_right_stick(self):
        other = object()
        self.server._process_binary(bytes([0x04]), self.ws)  # gyro on (owner = ws)
        self.server._process_binary(bytes([0x03, 0, 255, 0]), other)  # non-owner: dropped
        self.server._process_binary(bytes([0x03, 0, 255, 0]), self.ws)  # owner: applied
        self.server._process_binary(bytes([0x02, 1, 10, 10]), self.ws)  # right stick blocked
        self.server._process_binary(bytes([0x05]), other)  # non-owner off: ignored
        self.server._process_binary(bytes([0x05]), self.ws)  # owner off: centers + frees stick
        self.server._process_binary(bytes([0x02, 1, 10, 10]), self.ws)
        assert self.pad.calls == [
            ("right", 255, 0),
            ("right", 128, 128),  # centered on gyro off
            ("right", 10, 10),    # stick allowed again
        ]


class TestAxisConversion:
    def test_endpoints_and_center(self):
        assert axis_to_int16(0) == -32768
        assert axis_to_int16(255) == 32767
        assert axis_to_int16(128) == 128  # 128*257 - 32768


def test_launcher_script_syntax():
    bash = shutil.which("bash")
    if not bash:
        pytest.skip("bash not available")
    result = subprocess.run(
        [bash, "-n", str(REPO_ROOT / "scripts" / "play-nfs.sh")],
        capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stderr
