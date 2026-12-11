"""
Mobile Console — Security Tests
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
    MAX_CONNECT_ATTEMPTS,
)
from main import (
    _constant_time_compare,
    PersistentRateLimiter,
    ALLOWED_ORIGINS,
    build_allowed_origins,
    local_ipv4_addresses,
    _is_private_lan_ip,
)


class TestConstantTimeCompare:
    def test_equal_strings(self):
        assert _constant_time_compare("123456", "123456") is True

    def test_unequal_strings(self):
        assert _constant_time_compare("123456", "654321") is False

    def test_different_lengths(self):
        assert _constant_time_compare("123456", "12345") is False
        assert _constant_time_compare("12345", "123456") is False

    def test_empty_strings(self):
        assert _constant_time_compare("", "") is True


class TestPersistentRateLimiter:
    def test_first_attempt_allowed(self):
        r = PersistentRateLimiter(max_attempts=5, window_seconds=300)
        r._state_file = r._state_file.with_suffix('.test1.json')
        r._attempts = {}  # Clear any loaded state
        assert r.is_allowed("127.0.0.1") is True

    def test_respects_max_attempts(self):
        r = PersistentRateLimiter(max_attempts=3, window_seconds=300)
        r._state_file = r._state_file.with_suffix('.test2.json')
        r._attempts = {}  # Clear any loaded state
        for _ in range(3):
            assert r.is_allowed("127.0.0.1") is True

    def test_blocks_after_max_attempts(self):
        # is_allowed is check-only; only record_failure counts an attempt.
        r = PersistentRateLimiter(max_attempts=3, window_seconds=300)
        r._state_file = r._state_file.with_suffix('.test3.json')
        r._attempts = {}  # Clear any loaded state
        for _ in range(3):
            r.record_failure("127.0.0.1")
        assert r.is_allowed("127.0.0.1") is False

    def test_handler_flow_counts_each_failure_once(self):
        # Mirrors server/main.py: is_allowed() then record_failure() per
        # wrong code — 5 failures allowed, the 6th attempt blocked.
        r = PersistentRateLimiter(max_attempts=5, window_seconds=300)
        r._state_file = r._state_file.with_suffix('.test5.json')
        r._attempts = {}
        for _ in range(5):
            assert r.is_allowed("10.0.0.9") is True
            r.record_failure("10.0.0.9")
        assert r.is_allowed("10.0.0.9") is False

    def test_different_ips_independent(self):
        r = PersistentRateLimiter(max_attempts=2, window_seconds=300)
        r._state_file = r._state_file.with_suffix('.test4.json')
        r._attempts = {}  # Clear any loaded state
        r.record_failure("127.0.0.1")
        r.record_failure("127.0.0.1")
        assert r.is_allowed("127.0.0.1") is False
        assert r.is_allowed("127.0.0.2") is True


class TestAllowedOrigins:
    def test_localhost_allowed(self):
        assert "http://localhost:3000" in ALLOWED_ORIGINS

    def test_127_allowed(self):
        assert "http://127.0.0.1:3000" in ALLOWED_ORIGINS


class TestConfig:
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

    def test_max_connect_attempts(self):
        assert MAX_CONNECT_ATTEMPTS == 5




class TestBinaryProtocol:
    def test_button_values(self):
        from config import BTN_PRESSED, BTN_RELEASED

        assert BTN_PRESSED == 1
        assert BTN_RELEASED == 0

    def test_message_types_distinct(self):
        from config import MSG_BUTTON, MSG_STICK, MSG_GYRO, MSG_GYRO_ON, MSG_GYRO_OFF

        types = [MSG_BUTTON, MSG_STICK, MSG_GYRO, MSG_GYRO_ON, MSG_GYRO_OFF]
        assert len(types) == len(set(types))

    def test_gyro_on_off(self):
        from config import MSG_GYRO_ON, MSG_GYRO_OFF
        assert MSG_GYRO_ON != MSG_GYRO_OFF
        assert MSG_GYRO_ON not in (MSG_GYRO_OFF,)


if __name__ == "__main__":
    pytest.main([__file__, "-v"])




class TestLanOrigins:
    """WiFi fallback: LAN IPs are allowlisted only when passed in (LAN mode)."""

    def test_default_origins_are_localhost_only(self):
        origins = build_allowed_origins()
        assert "http://localhost:3000" in origins
        assert "http://192.168.1.5:3000" not in origins

    def test_lan_ip_added_when_listed(self):
        origins = build_allowed_origins(["192.168.1.5"])
        assert "http://192.168.1.5:3000" in origins
        assert "http://192.168.1.6:3000" not in origins

    def test_local_ipv4_excludes_loopback(self):
        for ip in local_ipv4_addresses():
            assert not ip.startswith("127.")

    def test_private_lan_ip_ranges(self):
        assert _is_private_lan_ip("192.168.1.5") is True
        assert _is_private_lan_ip("10.0.0.5") is True
        assert _is_private_lan_ip("172.20.0.5") is True
        assert _is_private_lan_ip("100.78.67.112") is False  # Tailscale/CGNAT
        assert _is_private_lan_ip("127.0.0.1") is False
        assert _is_private_lan_ip("8.8.8.8") is False
