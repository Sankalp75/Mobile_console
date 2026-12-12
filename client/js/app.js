/**
 * Mobile Console — App Initialization
 * Fully dynamic, Layout-driven controller
 */

const App = (() => {
    const MSG_BUTTON = 0x01;

    // Set by the start-screen Edit button; consumed by startController().
    let startInEditMode = false;

    // Action to button ID mapping
    const ACTION_TO_ID = {
        A: 0, B: 1, X: 2, Y: 3,
        LB: 4, RB: 5, BACK: 6, START: 7,
        L_THUMB: 8, R_THUMB: 9,
        DPAD_UP: 10, DPAD_DOWN: 11, DPAD_LEFT: 12, DPAD_RIGHT: 13
    };

    function init() {
        console.log('[App] Mobile Console loading...');

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', setup);
        } else {
            setup();
        }
    }

    function setup() {
        const connectScreen = document.getElementById('connect-screen');
        const connectBtn = document.getElementById('connect-btn');
        const connectCode = document.getElementById('connect-code');
        const connectError = document.getElementById('connect-error');
        const overlay = document.getElementById('start-overlay');
        const startBtn = document.getElementById('start-btn');
        const controller = document.getElementById('controller');

        // Connect screen
        connectBtn.addEventListener('click', async () => {
            const code = connectCode.value.trim();
            if (code.length !== 6) {
                connectError.textContent = 'Please enter a 6-digit code';
                connectError.classList.add('show');
                return;
            }

            if (connectBtn.disabled) return;
            connectBtn.disabled = true;
            connectBtn.textContent = 'Connecting...';

            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 10000);

            try {
                const resp = await fetch('/api/verify/' + code, { signal: controller.signal });
                clearTimeout(timeout);

                if (!resp.ok) {
                    throw new Error('Server returned ' + resp.status);
                }

                const data = await resp.json();

                if (data.valid) {
                    try { localStorage.setItem('wsPort', data.wsPort); } catch (e) {}
                    connectScreen.style.display = 'none';
                    overlay.classList.remove('hidden');
                } else {
                    connectError.textContent = 'Invalid code';
                    connectError.classList.add('show');
                    connectBtn.disabled = false;
                    connectBtn.textContent = 'Connect';
                }
            } catch (e) {
                clearTimeout(timeout);
                connectError.textContent = 'Connection failed';
                connectError.classList.add('show');
                connectBtn.disabled = false;
                connectBtn.textContent = 'Connect';
            }
        });

        connectCode.addEventListener('input', (e) => {
            e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
            connectError.classList.remove('show');
        });

        connectCode.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') connectBtn.click();
        });

        // Theme selection
        document.querySelectorAll('.theme-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.theme-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                document.body.className = 'theme-' + btn.dataset.theme;
            });
        });

        // Start / Edit buttons — Edit enters the controller in layout-edit mode
        const enterController = async (edit) => {
            startInEditMode = edit;
            await startController();
            overlay.classList.add('hidden');
            controller.classList.remove('hidden');
            document.getElementById('home-fab')?.classList.remove('hidden');
        };

        startBtn.addEventListener('click', () => enterController(false));
        document.getElementById('edit-btn')?.addEventListener('click', () => enterController(true));

        // Layout editor toolbar / fab
        document.getElementById('edit-add-button')?.addEventListener('click', () => {
            Layout.addButton({ type: 'button', action: 'A', x: 45, y: 40, w: 56, h: 56, label: 'A', style: 'circle' });
        });
        document.getElementById('edit-add-stick')?.addEventListener('click', () => {
            Layout.addButton({ type: 'joystick', action: 'L_STICK', x: 40, y: 35, w: 110, h: 110 });
        });
        document.getElementById('edit-settings')?.addEventListener('click', () => {
            document.getElementById('settings-panel')?.classList.remove('hidden');
        });
        document.getElementById('edit-done')?.addEventListener('click', () => setEditMode(false));
        document.getElementById('home-fab')?.addEventListener('click', showStartScreen);

        console.log('[App] Setup complete');
    }

    async function startController() {
        // Fullscreen
        try {
            await document.documentElement.requestFullscreen();
        } catch (e) {}

        // Landscape
        try {
            await screen.orientation.lock('landscape');
        } catch (e) {}

        // Wake lock
        let wakeLock = null;
        try {
            if ('wakeLock' in navigator) {
                wakeLock = await navigator.wakeLock.request('screen');
            }
        } catch (e) {}

        // WebSocket
        WS.connect();

        // Initialize Layout engine with action handler
        Layout.init();
        Layout.onSetAction((type, action, x, y) => {
            handleAction(type, action, x, y);
        });

        // Load saved layout
        Layout.loadLayout();

        // ?layout=nfs|general — session-only presets (saved layout kept)
        const layoutParam = new URLSearchParams(location.search).get('layout');
        if (layoutParam === 'nfs') {
            Layout.loadPresetLayout('nfs', Layout.createNfsLayout);
        } else if (layoutParam === 'general') {
            Layout.loadPresetLayout('general', Layout.createGeneralLayout);
        }

        // Home-screen tilt toggle ON: steering comes from tilting the phone,
        // so the ◀ ▶ buttons are removed from the pad for this session.
        // Clone first so a later save in this session doesn't persist the
        // finger-friendly arrows away from the stored preset.
        const gyroStart = document.getElementById('gyro-toggle-start');
        if (gyroStart && gyroStart.checked && (layoutParam === 'nfs' || layoutParam === 'general')) {
            const current = Layout.getLayout();
            Layout.previewLayout({
                ...current,
                buttons: current.buttons.filter(
                    (b) => b.action !== 'DPAD_LEFT' && b.action !== 'DPAD_RIGHT'
                ),
            });
        }

        // Initialize sensors
        await Sensors.init();

        // Home-screen tilt toggle ON: activate gyro once the socket is up
        // (activateGyro captures the current orientation as zero).
        if (gyroStart && gyroStart.checked) {
            for (let i = 0; i < 20 && !WS.isConnected(); i++) {
                await new Promise((r) => setTimeout(r, 100));
            }
            setGyro(true);
        }

        // Setup settings panel
        setupSettingsPanel();

        // Layout editor: tap a control in edit mode to open its editor.
        // Entered immediately when coming from the start-screen Edit button.
        Layout.onEditSelection((btn) => showButtonEditor(btn));
        if (startInEditMode) {
            startInEditMode = false;
            setEditMode(true);
        }

        console.log('[App] 🎮 Controller ready!');
    }

    // Layout edit mode: toolbar while editing. Re-entry is via the
    // start-screen Edit button (E, top-right, returns there).
    function setEditMode(on) {
        const toolbar = document.getElementById('edit-toolbar');
        if (on) {
            if (gyroOn) setGyro(false); // no steering while rearranging controls
            Layout.enterEditMode();
            toolbar?.classList.remove('hidden');
        } else {
            Layout.exitEditMode();
            toolbar?.classList.add('hidden');
        }
    }

    // E button (top-right on the controller): back to the themes/start screen.
    function showStartScreen() {
        setEditMode(false);
        document.getElementById('home-fab')?.classList.add('hidden');
        document.getElementById('controller')?.classList.add('hidden');
        document.getElementById('start-overlay')?.classList.remove('hidden');
    }

    // Gyro (tilt steer) state shared by the GYRO button and settings toggle.
    // On: current phone orientation becomes zero; tilt left/right steers.
    let gyroOn = false;
    function setGyro(on) {
        gyroOn = on;
        if (on) {
            Sensors.activateGyro();
        } else {
            Sensors.deactivateGyro();
        }
        const toggle = document.getElementById('setting-gyro');
        if (toggle) toggle.checked = on;
        const startToggle = document.getElementById('gyro-toggle-start');
        if (startToggle) startToggle.checked = on;
        Layout.updateSetting('gyroEnabled', on);
    }

    function handleAction(type, action, x, y) {
        if (action === 'GYRO_TOGGLE') {
            if (type === 'press') setGyro(!gyroOn);
            return;
        }
        if (!WS.isConnected()) return;

        if (type === 'press') {
            const btnId = ACTION_TO_ID[action];
            if (btnId !== undefined) {
                WS.send(MSG_BUTTON, btnId, 1);
            }
        } else if (type === 'release') {
            const btnId = ACTION_TO_ID[action];
            if (btnId !== undefined) {
                WS.send(MSG_BUTTON, btnId, 0);
            }
        } else if (type === 'stick') {
            const stickId = action === 'L_STICK' ? 0 : 1;
            WS.sendStick(0x02, stickId, x || 128, y || 128);
        }
    }

    /**
     * Sanitize a profile name: alphanumeric, spaces, hyphens, underscores, periods only.
     * Prevents XSS, prototype pollution, and localStorage key corruption.
     * @param {string} raw
     * @returns {string|null} sanitized name, or null if empty/invalid
     */
    function sanitizeName(raw) {
        if (typeof raw !== 'string') return null;
        const trimmed = raw.trim().substring(0, 64);
        if (!trimmed) return null;
        const sanitized = trimmed.replace(/[^\w\s.\-]/g, '');
        return sanitized || null;
    }

    /**
     * Show a secure modal dialog for text input
     * @param {string} title - Dialog title
     * @param {string} placeholder - Input placeholder
     * @param {string} initialValue - Initial input value (optional)
     * @returns {Promise<string|null>} - User input or null if cancelled
     */
    function showInputDialog(title, placeholder, initialValue = '') {
        return new Promise((resolve) => {
            // Create modal elements
            const modal = document.createElement('div');
            modal.className = 'input-dialog-modal';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-labelledby', 'dialog-title');

            const overlay = document.createElement('div');
            overlay.className = 'input-dialog-overlay';

            const dialog = document.createElement('div');
            dialog.className = 'input-dialog';

            const titleEl = document.createElement('h2');
            titleEl.id = 'dialog-title';
            titleEl.textContent = title;

            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'input-dialog-input';
            input.placeholder = placeholder;
            input.value = initialValue;
            input.maxLength = '64'; // Prevent extremely long inputs

            const buttonContainer = document.createElement('div');
            buttonContainer.className = 'input-dialog-buttons';

            const cancelBtn = document.createElement('button');
            cancelBtn.textContent = 'Cancel';
            cancelBtn.className = 'input-dialog-btn cancel-btn';

            const okBtn = document.createElement('button');
            okBtn.textContent = 'OK';
            okBtn.className = 'input-dialog-btn ok-btn';

            // Event handlers
            function closeDialog(value) {
                modal.remove();
                resolve(value);
            }

            okBtn.addEventListener('click', () => {
                closeDialog(input.value.trim());
            });

            cancelBtn.addEventListener('click', () => {
                closeDialog(null);
            });

            input.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') {
                    closeDialog(input.value.trim());
                }
                if (e.key === 'Escape') {
                    closeDialog(null);
                }
            });

            // Assemble dialog
            buttonContainer.appendChild(cancelBtn);
            buttonContainer.appendChild(okBtn);

            dialog.appendChild(titleEl);
            dialog.appendChild(input);
            dialog.appendChild(buttonContainer);

            modal.appendChild(overlay);
            modal.appendChild(dialog);
            document.body.appendChild(modal);

            // Focus input
            input.focus();
        });
    }

    /**
     * Show a secure modal dialog for confirmation
     * @param {string} message - Confirmation message
     * @returns {Promise<boolean>} - User choice
     */
    function showConfirmDialog(message) {
        return new Promise((resolve) => {
            const modal = document.createElement('div');
            modal.className = 'input-dialog-modal';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');

            const overlay = document.createElement('div');
            overlay.className = 'input-dialog-overlay';

            const dialog = document.createElement('div');
            dialog.className = 'input-dialog';

            const messageEl = document.createElement('p');
            messageEl.textContent = message;
            messageEl.style.marginBottom = '1.5rem';

            const buttonContainer = document.createElement('div');
            buttonContainer.className = 'input-dialog-buttons';

            const noBtn = document.createElement('button');
            noBtn.textContent = 'No';
            noBtn.className = 'input-dialog-btn cancel-btn';

            const yesBtn = document.createElement('button');
            yesBtn.textContent = 'Yes';
            yesBtn.className = 'input-dialog-btn ok-btn';

            function closeDialog(result) {
                modal.remove();
                resolve(result);
            }

            yesBtn.addEventListener('click', () => {
                closeDialog(true);
            });

            noBtn.addEventListener('click', () => {
                closeDialog(false);
            });

            buttonContainer.appendChild(noBtn);
            buttonContainer.appendChild(yesBtn);

            dialog.appendChild(messageEl);
            dialog.appendChild(buttonContainer);

            modal.appendChild(overlay);
            modal.appendChild(dialog);
            document.body.appendChild(modal);
        });
    }

    /**
     * Show a secure modal alert dialog
     * @param {string} message - Alert message
     * @returns {Promise<void>}
     */
    function showAlertDialog(message) {
        return new Promise((resolve) => {
            const modal = document.createElement('div');
            modal.className = 'input-dialog-modal';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');

            const overlay = document.createElement('div');
            overlay.className = 'input-dialog-overlay';

            const dialog = document.createElement('div');
            dialog.className = 'input-dialog';

            const messageEl = document.createElement('p');
            messageEl.textContent = message;
            messageEl.style.marginBottom = '1.5rem';

            const btn = document.createElement('button');
            btn.textContent = 'OK';
            btn.className = 'input-dialog-btn ok-btn';
            btn.addEventListener('click', () => {
                modal.remove();
                resolve();
            });

            dialog.appendChild(messageEl);
            dialog.appendChild(btn);
            modal.appendChild(overlay);
            modal.appendChild(dialog);
            document.body.appendChild(modal);
        });
    }

    /**
     * Editor dialog for one tapped control: remap action, rename/resize
     * buttons, resize sticks, or delete. All values go through
     * Layout.updateButton/removeButton (sanitized + saved there).
     */
    function showButtonEditor(btn) {
        const isJoystick = btn.type === 'joystick';

        const modal = document.createElement('div');
        modal.className = 'input-dialog-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');

        const overlay = document.createElement('div');
        overlay.className = 'input-dialog-overlay';

        const dialog = document.createElement('div');
        dialog.className = 'input-dialog';

        const titleEl = document.createElement('h2');
        titleEl.textContent = isJoystick ? 'Edit Stick' : 'Edit Button';
        dialog.appendChild(titleEl);

        function makeField(labelText, control) {
            const field = document.createElement('div');
            field.className = 'edit-field';
            const label = document.createElement('label');
            label.textContent = labelText;
            field.appendChild(label);
            field.appendChild(control);
            dialog.appendChild(field);
            return control;
        }

        let labelInput = null;
        if (!isJoystick) {
            labelInput = document.createElement('input');
            labelInput.type = 'text';
            labelInput.maxLength = 10;
            labelInput.value = btn.label || '';
            labelInput.placeholder = 'Label';
            makeField('Label', labelInput);
        }

        const actionSelect = document.createElement('select');
        if (isJoystick) {
            [['L_STICK', 'Left Stick'], ['R_STICK', 'Right Stick']].forEach(([value, text]) => {
                const opt = document.createElement('option');
                opt.value = value;
                opt.textContent = text;
                opt.selected = btn.action === value;
                actionSelect.appendChild(opt);
            });
        } else {
            Object.entries(Layout.getActionsByCategory()).forEach(([category, actions]) => {
                const group = document.createElement('optgroup');
                group.label = category;
                actions.forEach((a) => {
                    const opt = document.createElement('option');
                    opt.value = a.id;
                    opt.textContent = a.name;
                    opt.selected = btn.action === a.id;
                    group.appendChild(opt);
                });
                actionSelect.appendChild(group);
            });
        }
        makeField('Action', actionSelect);

        const widthRange = document.createElement('input');
        widthRange.type = 'range';
        widthRange.min = '28';
        widthRange.max = '150';
        widthRange.step = '2';
        widthRange.value = String(Math.round(btn.w) || 56);
        makeField('Width', widthRange);

        let heightRange = null;
        if (!isJoystick) {
            heightRange = document.createElement('input');
            heightRange.type = 'range';
            heightRange.min = '28';
            heightRange.max = '150';
            heightRange.step = '2';
            heightRange.value = String(Math.round(btn.h) || 56);
            makeField('Height', heightRange);
        }

        const buttonContainer = document.createElement('div');
        buttonContainer.className = 'input-dialog-buttons';

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'input-dialog-btn delete-btn';
        deleteBtn.textContent = 'Delete';

        const cancelBtn = document.createElement('button');
        cancelBtn.className = 'input-dialog-btn cancel-btn';
        cancelBtn.textContent = 'Cancel';

        const saveBtn = document.createElement('button');
        saveBtn.className = 'input-dialog-btn ok-btn';
        saveBtn.textContent = 'Save';

        function close() {
            modal.remove();
        }

        deleteBtn.addEventListener('click', async () => {
            const ok = await showConfirmDialog(`Delete "${btn.label || btn.action || 'this control'}"?`);
            if (ok) {
                Layout.removeButton(btn.id);
                close();
            }
        });
        cancelBtn.addEventListener('click', close);
        overlay.addEventListener('click', close);
        saveBtn.addEventListener('click', () => {
            const props = { action: actionSelect.value, w: parseInt(widthRange.value, 10) };
            if (isJoystick) {
                props.h = props.w;
            } else {
                props.h = parseInt(heightRange.value, 10);
                const lbl = labelInput.value.trim().slice(0, 10);
                if (lbl) props.label = lbl;
            }
            Layout.updateButton(btn.id, props);
            close();
        });

        dialog.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') close();
        });

        buttonContainer.appendChild(deleteBtn);
        buttonContainer.appendChild(cancelBtn);
        buttonContainer.appendChild(saveBtn);
        dialog.appendChild(buttonContainer);

        modal.appendChild(overlay);
        modal.appendChild(dialog);
        document.body.appendChild(modal);

        (labelInput || actionSelect).focus();
    }

    function setupSettingsPanel() {
        const panel = document.getElementById('settings-panel');
        const closeBtn = document.getElementById('settings-close');
        
        if (closeBtn) {
            closeBtn.addEventListener('click', () => {
                panel.classList.add('hidden');
            });
        }

        // Gyro toggle
        const gyroToggle = document.getElementById('setting-gyro');
        if (gyroToggle) {
            gyroToggle.addEventListener('change', (e) => {
                setGyro(e.target.checked);
            });
        }

        // Gyro sensitivity
        const gyroSens = document.getElementById('setting-gyro-sens');
        if (gyroSens) {
            gyroSens.addEventListener('change', (e) => {
                Layout.updateSetting('gyroSensitivity', parseFloat(e.target.value));
                Sensors.setGyroSensitivity(parseFloat(e.target.value));
            });
        }

        // Haptic toggle
        const hapticToggle = document.getElementById('setting-haptic');
        if (hapticToggle) {
            hapticToggle.addEventListener('change', (e) => {
                Layout.updateSetting('hapticFeedback', e.target.checked);
            });
        }

        // Profile buttons
        document.getElementById('save-profile')?.addEventListener('click', async () => {
            const raw = await showInputDialog('Save Profile', 'Enter profile name:');
            if (raw === null) return;
            const safeName = sanitizeName(raw);
            if (!safeName) {
                await showAlertDialog('Invalid name — use letters, numbers, spaces, hyphens, underscores, or periods.');
                return;
            }
            Layout.saveProfile(safeName);
            await showAlertDialog('Saved: ' + safeName);
        });

        document.getElementById('load-profile')?.addEventListener('click', async () => {
            const profiles = Layout.getProfileList();
            if (profiles.length === 0) {
                await showAlertDialog('No saved profiles');
                return;
            }
            const raw = await showInputDialog('Load Profile', 'Select profile:', profiles[0]);
            if (raw === null) return;
            const name = sanitizeName(raw);
            if (!name || !profiles.includes(name)) {
                await showAlertDialog('Profile not found.');
                return;
            }
            Layout.loadProfile(name);
        });

        document.getElementById('reset-profile')?.addEventListener('click', async () => {
            const confirmed = await showConfirmDialog('Reset to default layout?');
            if (confirmed) {
                Layout.resetLayout();
            }
        });

        // Add button handlers
        document.querySelectorAll('.add-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const type = btn.dataset.add;
                Layout.addButton({
                    type: type,
                    x: 50, y: 50,
                    w: type === 'joystick' ? 100 : 50,
                    h: type === 'joystick' ? 100 : 50,
                    label: type === 'button' ? '?' : 'S',
                    action: 'A'
                });
            });
        });
    }

    return { init };
})();

App.init();