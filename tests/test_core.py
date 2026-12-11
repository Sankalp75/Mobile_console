"""
Mobile Console — Unit Tests
"""

import pytest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "server"))

from config import (
    VALID_MSG_TYPES,
    MAX_BUTTON_ID,
    MAX_STICK_ID,
    MIN_AXIS_VALUE,
    MAX_AXIS_VALUE,
    CENTER_AXIS_VALUE,
)


class TestConfig:
    """Test configuration constants."""

    def test_valid_msg_types(self):
        assert 0x01 in VALID_MSG_TYPES
        assert 0x02 in VALID_MSG_TYPES
        assert 0x03 in VALID_MSG_TYPES
        assert 0x00 not in VALID_MSG_TYPES

    def test_button_id_bounds(self):
        assert MAX_BUTTON_ID == 13
        assert 0 <= MAX_BUTTON_ID

    def test_axis_bounds(self):
        assert MIN_AXIS_VALUE == 0
        assert MAX_AXIS_VALUE == 255
        assert CENTER_AXIS_VALUE == 128
        assert MIN_AXIS_VALUE < CENTER_AXIS_VALUE < MAX_AXIS_VALUE




class TestBinaryProtocol:
    """Test binary message handling."""

    def test_button_values(self):
        from config import BTN_PRESSED, BTN_RELEASED

        assert BTN_PRESSED == 1
        assert BTN_RELEASED == 0

    def test_message_types_distinct(self):
        from config import MSG_BUTTON, MSG_STICK, MSG_GYRO, MSG_GYRO_ON, MSG_GYRO_OFF

        types = [MSG_BUTTON, MSG_STICK, MSG_GYRO, MSG_GYRO_ON, MSG_GYRO_OFF]
        assert len(types) == len(set(types))


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
