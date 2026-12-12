# Mobile Console — Setup Guide

Mobile Console works on **Linux** and **Windows**. Follow the section for your OS.

---

## 🐧 Linux Setup

### 1. Python 3.10+
Most distros ship with Python. Check:
```bash
python3 --version    # Should show 3.10+
```

### 2. Install Dependencies
```bash
cd Mobile_console
pip install -r requirements.txt
```
This installs `websockets` and `evdev` (the Linux virtual gamepad library).

### 3. Load the uinput Kernel Module
The `uinput` module lets us create virtual input devices. It's built into every modern Linux kernel but may not be loaded by default:

```bash
# Load it now
sudo modprobe uinput

# Allow non-root access via a udev rule (never chmod 666: world-writable
# /dev/uinput lets any local process inject keystrokes)
echo 'KERNEL=="uinput", GROUP="input", MODE="0660", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/99-uinput.rules
sudo udevadm control --reload-rules && sudo udevadm trigger
# then log out/in so group access applies
```

**To make it permanent** (loads on every boot):
```bash
# Add to modules list
echo "uinput" | sudo tee /etc/modules-load.d/uinput.conf

# (the udev rule above already covers this; reload after changes)
sudo udevadm control --reload-rules && sudo udevadm trigger
```

### 4. Install ADB
```bash
# Ubuntu / Debian
sudo apt install android-tools-adb

# Fedora
sudo dnf install android-tools

# Arch
sudo pacman -S android-tools
```

### 5. Enable USB Debugging on Your Phone
1. **Settings → About Phone** → Tap **Build Number** 7 times
2. **Settings → Developer Options** → Enable **USB Debugging**
3. Plug phone in → Tap **Allow** on the popup

### 6. Run!
```bash
cd server
python3 main.py
```

### 7. Open on Phone
1. Open **Chrome** on your phone
2. Go to: `http://localhost:8888`
3. Tap **"Tap to Start"** → Controller appears! 🎮

### 8. Verify
```bash
# Check the virtual controller exists
cat /proc/bus/input/devices | grep -A5 "Mobile Console"

# Test button presses  (install: sudo apt install joystick)
jstest /dev/input/js0

# Or use evtest  (install: sudo apt install evtest)
sudo evtest
```

### 9. Game Compatibility (Linux)
| Platform | Works? | Notes |
|----------|--------|-------|
| **Steam** (Proton) | ✅ | Auto-detected. Enable "Xbox controller" in Steam settings |
| **Native SDL2 games** | ✅ | Auto-detected |
| **Lutris** | ✅ | May need to select controller in settings |
| **RetroArch** | ✅ | Configure input in Settings → Input |
| **Wine/Proton** | ✅ | Shows as Xbox 360 controller |
| **Flatpak games** | ⚠️ | May need `--device=all` permission |

---

## 🪟 Windows Setup

### 1. Python 3.10+
Download from [python.org](https://www.python.org/downloads/).

### 2. ViGEmBus Driver
Creates the virtual Xbox controller. Games think it's real hardware.

1. Download from [ViGEmBus Releases](https://github.com/nefarius/ViGEmBus/releases)
2. Run the installer
3. **Restart your PC**

### 3. Install Dependencies
```bash
cd Mobile_console
pip install -r requirements.txt
```

### 4. Install ADB
1. Download [Android SDK Platform Tools](https://developer.android.com/tools/releases/platform-tools)
2. Extract the ZIP (e.g., `C:\adb\`)
3. Add folder to system PATH

### 5. Enable USB Debugging
Same as Linux — see step 5 above.

### 6. Run!
```bash
cd server
python main.py
```

### 7. Verify
1. Press `Win + R` → type `joy.cpl` → Enter
2. You should see **"Xbox 360 Controller"**
3. Double-click → test buttons from phone

---

## Phone as keyboard/scroll pad (+ optional NFS quickplay)

One script starts the server in **keyboard mode** (phone buttons act as
real keys — arrows, Space). Run it
with **no arguments** to just connect the phone and use it as a general
scroll/navigation pad for any app; pass a game exe to also launch it
under Wine (NFS layout: ▲ accelerate, ▼ brake, ◀ ▶ steer — or tick
"Tilt steering (GYRO)" on the start screen next to the themes to steer
by tilting the phone; the ◀ ▶ buttons are then removed from the pad). The saved
full-controller layout is left untouched.

```bash
./scripts/play-nfs.sh                                  # connect phone only (general pad)
./scripts/play-nfs.sh /path/to/NeedForSpeed.exe        # connect + launch game
# or: NFS_EXE=/path/to/NeedForSpeed.exe WINEPREFIX=~/.wine-nfs ./scripts/play-nfs.sh
```

1. Plug the phone in via USB and enable USB debugging (lowest latency;
   the script sets up the ADB tunnel via the server).
   **No cable?** If no Android device is detected over USB, the script
   automatically falls back to WiFi: it starts the server with
   `MOBILECONSOLE_LAN=1` (binds all interfaces, allowlists the laptop's
   LAN IPs) and prints a `http://<laptop-IP>:8888/?layout=general` URL — keep
   the phone on the same WiFi network. Bluetooth is not used: browsers
   can't reach this app over Bluetooth (it would need a native app or a
   PAN network setup, which is less reliable than WiFi). Only run LAN
   mode on a trusted private network — never expose ports 8888/8889 to
   the internet. You can also run LAN mode manually:
   `MOBILECONSOLE_LAN=1 python main.py` in `server/`.
2. The script prints a 6-digit connect code. On the phone open Chrome at
   the printed URL (`?layout=general` over USB or the LAN-IP URL over
   WiFi; `?layout=nfs` in game mode), enter the code, tap **Tap to Start**.
   From then on the phone is just a wireless keyboard pad: click into any
   app/window first, then ▲▼ scroll or move, ◀▶ navigate,
   Space acts as the spacebar. In game mode:
   **▲** accelerate · **▼** brake · **◀ ▶** steer.
3. Ctrl+C stops the server (and the game too, in game mode). In general
   mode you can launch apps/games yourself from another terminal while
   the pad stays connected.

Prereqs: `wine` (game mode only), `adb` (USB), `pip install -r requirements.txt`, and writable
`/dev/uinput` (the script loads the module and prints the udev-rule fix if access is missing).

---

## Troubleshooting

### Linux
| Problem | Solution |
|---------|----------|
| `PermissionError: /dev/uinput` | add the udev rule in step 3 above, or run with `sudo` |
| `ModuleNotFoundError: evdev` | `pip install evdev` |
| `FATAL: Module uinput not found` | Your kernel doesn't have uinput. Try: `sudo apt install linux-modules-extra-$(uname -r)` |
| Controller not seen by Steam | Settings → Controller → General → Check "Xbox Configuration Support" |
| No Android device detected | `sudo adb kill-server && sudo adb start-server` |

### Windows
| Problem | Solution |
|---------|----------|
| `ModuleNotFoundError: vgamepad` | `pip install vgamepad` |
| Failed to create virtual gamepad | Install ViGEmBus and restart PC |
| ADB not found | Install Platform Tools and add to PATH |
| Phone shows "site can't be reached" | Run `adb reverse --list` to check tunnel |

### Both Platforms
| Problem | Solution |
|---------|----------|
| Buttons don't register | Check game supports Xbox controllers |
| Phone screen turns off | Make sure Wake Lock is working (check browser console) |
| High latency | Use USB, not WiFi. Close other apps on phone |
| WiFi URL "unreachable" on same network | 1) Wrong IP — use the default-route/WiFi-interface IP printed by the script, not a VPN/bridge IP (script also lists alternatives). 2) Firewall — open ports: `sudo firewall-cmd --add-port=8888/tcp --add-port=8889/tcp` (the script prints this command when firewalld is on; it does not open ports itself) or `sudo ufw allow 8888/tcp` + `8889/tcp`. 3) AP/client isolation on the router/guest WiFi blocks phone↔laptop traffic (very common on college/office WiFi) — disable isolation, join the non-guest SSID, or use USB/phone hotspot. 4) VPN on laptop or phone reroutes LAN traffic — turn it off. 5) Script/server exited — the printed URL only works while the script is running |
