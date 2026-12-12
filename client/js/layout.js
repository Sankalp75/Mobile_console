/**
 * Mobile Console — Dynamic Layout Engine
 * Fully customizable: add, position, style, and map any button to any action
 */

const Layout = (() => {
    // All possible actions - dynamic, user-mappable
    const ACTIONS = {
        // Buttons
        A: { id: 'A', name: 'A Button', category: 'Face' },
        B: { id: 'B', name: 'B Button', category: 'Face' },
        X: { id: 'X', name: 'X Button', category: 'Face' },
        Y: { id: 'Y', name: 'Y Button', category: 'Face' },
        LB: { id: 'LB', name: 'Left Bumper', category: 'Shoulder' },
        RB: { id: 'RB', name: 'Right Bumper', category: 'Shoulder' },
        L_THUMB: { id: 'L_THUMB', name: 'L Stick Click', category: 'Stick' },
        R_THUMB: { id: 'R_THUMB', name: 'R Stick Click', category: 'Stick' },
        START: { id: 'START', name: 'Start', category: 'Meta' },
        BACK: { id: 'BACK', name: 'Back', category: 'Meta' },
        // D-Pad
        DPAD_UP: { id: 'DPAD_UP', name: 'D-Pad Up', category: 'DPad' },
        DPAD_DOWN: { id: 'DPAD_DOWN', name: 'D-Pad Down', category: 'DPad' },
        DPAD_LEFT: { id: 'DPAD_LEFT', name: 'D-Pad Left', category: 'DPad' },
        DPAD_RIGHT: { id: 'DPAD_RIGHT', name: 'D-Pad Right', category: 'DPad' },
        // Sensors — handled in app.js (not a server button id)
        GYRO_TOGGLE: { id: 'GYRO_TOGGLE', name: 'Gyro Toggle (tilt steer)', category: 'Sensor' },
    };

    const DEFAULT_LAYOUT = {
        version: 2,
        buttons: [],
        styles: {},
        settings: {
            gyroEnabled: true,
            gyroSensitivity: 1.0,
            gyroSmoothing: 4,
            hapticFeedback: true,
            deadZone: 0.08,
            responseCurve: 'linear'
        }
    };

    let currentLayout = null;
    // Active localStorage key: 'mc_layout' for the saved default layout,
    // 'mc_layout_<preset>' for session presets (nfs/general) so edits to a
    // preset persist across sessions instead of resetting to hardcoded.
    let storageKey = 'mc_layout';
    let editMode = false;
    let onLayoutChange = null;
    let onAction = null;
    let onEditSelect = null;

    function init() {
        loadLayout();
    }

    function loadLayout() {
        storageKey = 'mc_layout';
        try {
            const saved = localStorage.getItem(storageKey);
            if (saved) {
                const parsed = JSON.parse(saved);
                currentLayout = { ...DEFAULT_LAYOUT, ...parsed, buttons: parsed.buttons || [] };
            } else {
                currentLayout = createDefaultLayout();
            }
        } catch (e) {
            currentLayout = createDefaultLayout();
        }
        applyLayout();
    }

    function createDefaultLayout() {
        return {
            version: 2,
            // Sticks first (bottom), face cluster last (drawn on top, fully
            // on-screen): previously the right stick overlapped A/B/X/Y and
            // B/RB were clipped off the right edge, so face taps hit the stick.
            buttons: [
                { id: 'stick-l', type: 'joystick', action: 'L_STICK', x: 10, y: 52, w: 110, h: 110, deadZone: 0.08 },
                { id: 'stick-r', type: 'joystick', action: 'R_STICK', x: 60, y: 55, w: 100, h: 100, deadZone: 0.08 },
                { id: 'btn-y', type: 'button', action: 'Y', x: 81, y: 26, w: 52, h: 52, label: 'Y', style: 'circle', bg: '#eab308' },
                { id: 'btn-x', type: 'button', action: 'X', x: 73, y: 38, w: 52, h: 52, label: 'X', style: 'circle', bg: '#3b82f6' },
                { id: 'btn-b', type: 'button', action: 'B', x: 89, y: 38, w: 52, h: 52, label: 'B', style: 'circle', bg: '#ef4444' },
                { id: 'btn-a', type: 'button', action: 'A', x: 81, y: 50, w: 52, h: 52, label: 'A', style: 'circle', bg: '#22c55e' },
                { id: 'btn-lb', type: 'button', action: 'LB', x: 3, y: 18, w: 45, h: 28, label: 'LB', style: 'rect' },
                { id: 'btn-rb', type: 'button', action: 'RB', x: 90, y: 18, w: 45, h: 28, label: 'RB', style: 'rect' },
                { id: 'btn-back', type: 'button', action: 'BACK', x: 45, y: 18, w: 35, h: 25, label: '◁', style: 'rect' },
                { id: 'btn-start', type: 'button', action: 'START', x: 52, y: 18, w: 35, h: 25, label: '▷', style: 'rect' },
            ],
            styles: {
                buttonBg: 'rgba(255,255,255,0.1)',
                buttonBorder: 'rgba(255,255,255,0.15)',
                buttonActive: 'rgba(99,102,241,0.5)',
                buttonText: '#fff',
                joystickBg: 'rgba(255,255,255,0.05)',
                joystickBorder: 'rgba(255,255,255,0.1)',
                joystickActive: 'rgba(99,102,241,0.3)',
                background: 'rgba(0,0,0,0.8)'
            },
            settings: {
                gyroEnabled: true,
                gyroSensitivity: 1.0,
                gyroSmoothing: 4,
                hapticFeedback: true,
                deadZone: 0.08,
                responseCurve: 'linear'
            }
        };
    }

    // Minimal driving layout for keyboard-style games (e.g. NFS under Wine):
    // big on-screen steer/pedal buttons, no sticks; GYRO button enables
    // tilt steering (tap = set reference, tap again = off).
    // Buttons map to arrow keys via the server's keyboard backend.
    // Open with ?layout=nfs to use it without overwriting the saved layout.
    function createNfsLayout() {
        return {
            version: 2,
            buttons: [
                { id: 'nfs-left', type: 'button', action: 'DPAD_LEFT', x: 5, y: 60, w: 88, h: 88, label: '◀', style: 'circle', bg: '#3b82f6' },
                { id: 'nfs-right', type: 'button', action: 'DPAD_RIGHT', x: 20, y: 60, w: 88, h: 88, label: '▶', style: 'circle', bg: '#3b82f6' },
                { id: 'nfs-brake', type: 'button', action: 'DPAD_DOWN', x: 66, y: 66, w: 78, h: 78, label: '▼', style: 'circle', bg: '#ef4444' },
                { id: 'nfs-accel', type: 'button', action: 'DPAD_UP', x: 82, y: 46, w: 98, h: 98, label: '▲', style: 'circle', bg: '#22c55e' },
                { id: 'nfs-gyro', type: 'button', action: 'GYRO_TOGGLE', x: 36, y: 10, w: 58, h: 36, label: 'GYRO', style: 'rect' },
                { id: 'nfs-back', type: 'button', action: 'BACK', x: 44, y: 10, w: 52, h: 36, label: 'ESC', style: 'rect' },
                { id: 'nfs-start', type: 'button', action: 'START', x: 52, y: 10, w: 56, h: 36, label: 'OK', style: 'rect' },
                { id: 'nfs-y', type: 'button', action: 'Y', x: 68, y: 4, w: 40, h: 40, label: 'Y', style: 'circle', bg: '#eab308' },
                { id: 'nfs-x', type: 'button', action: 'X', x: 61, y: 12, w: 40, h: 40, label: 'X', style: 'circle', bg: '#3b82f6' },
                { id: 'nfs-b', type: 'button', action: 'B', x: 75, y: 12, w: 40, h: 40, label: 'B', style: 'circle', bg: '#ef4444' },
                { id: 'nfs-a', type: 'button', action: 'A', x: 68, y: 21, w: 40, h: 40, label: 'A', style: 'circle', bg: '#22c55e' },
            ],
            styles: {
                buttonBg: 'rgba(255,255,255,0.1)',
                buttonBorder: 'rgba(255,255,255,0.15)',
                buttonActive: 'rgba(99,102,241,0.5)',
                buttonText: '#fff',
                joystickBg: 'rgba(255,255,255,0.05)',
                joystickBorder: 'rgba(255,255,255,0.1)',
                joystickActive: 'rgba(99,102,241,0.3)',
                background: 'rgba(0,0,0,0.8)'
            },
            settings: {
                gyroEnabled: false,
                gyroSensitivity: 1.0,
                gyroSmoothing: 4,
                hapticFeedback: true,
                deadZone: 0.08,
                responseCurve: 'linear'
            }
        };
    }

    // General-purpose pad for desktop use (scrolling, navigation, any app):
    // big arrow cluster + Space.
    // Actions map to keyboard keys via the server's keyboard backend.
    // Open with ?layout=general; does not overwrite the saved layout.
    function createGeneralLayout() {
        const layout = createNfsLayout();
        layout.buttons = [
            { id: 'gen-left', type: 'button', action: 'DPAD_LEFT', x: 5, y: 60, w: 88, h: 88, label: '◀', style: 'circle', bg: '#3b82f6' },
            { id: 'gen-right', type: 'button', action: 'DPAD_RIGHT', x: 20, y: 60, w: 88, h: 88, label: '▶', style: 'circle', bg: '#3b82f6' },
            { id: 'gen-down', type: 'button', action: 'DPAD_DOWN', x: 66, y: 66, w: 78, h: 78, label: '▼', style: 'circle', bg: '#ef4444' },
            { id: 'gen-up', type: 'button', action: 'DPAD_UP', x: 82, y: 46, w: 98, h: 98, label: '▲', style: 'circle', bg: '#22c55e' },
            { id: 'gen-space', type: 'button', action: 'A', x: 40, y: 78, w: 84, h: 44, label: 'Space', style: 'rect' },
            { id: 'gen-y', type: 'button', action: 'Y', x: 84, y: 5, w: 44, h: 44, label: 'Y', style: 'circle', bg: '#eab308' },
            { id: 'gen-x', type: 'button', action: 'X', x: 76, y: 14, w: 44, h: 44, label: 'X', style: 'circle', bg: '#3b82f6' },
            { id: 'gen-b', type: 'button', action: 'B', x: 92, y: 14, w: 44, h: 44, label: 'B', style: 'circle', bg: '#ef4444' },
            { id: 'gen-a', type: 'button', action: 'A', x: 84, y: 23, w: 44, h: 44, label: 'A', style: 'circle', bg: '#22c55e' },
        ];
        return layout;
    }

    // Show a layout for this session only — does not overwrite the saved one.
    // Pass a storage key to make later edits save under that key instead.
    function previewLayout(layout, key) {
        if (key) storageKey = key;
        currentLayout = layout;
        applyLayout();
    }

    // Load a preset's saved (edited) layout if one exists, else the fresh
    // preset. Edits saved via saveLayout() go to mc_layout_<name>, so the
    // user's version is restored next session instead of resetting.
    function loadPresetLayout(name, createFn) {
        storageKey = 'mc_layout_' + name;
        const base = createFn();
        try {
            const saved = localStorage.getItem(storageKey);
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed && Array.isArray(parsed.buttons)) {
                    currentLayout = {
                        ...base,
                        ...parsed,
                        buttons: parsed.buttons,
                        styles: { ...base.styles, ...(parsed.styles || {}) },
                        settings: { ...base.settings, ...(parsed.settings || {}) },
                    };
                    applyLayout();
                    return currentLayout;
                }
            }
        } catch (e) {}
        currentLayout = base;
        applyLayout();
        return currentLayout;
    }

    function saveLayout() {
        try { localStorage.setItem(storageKey, JSON.stringify(currentLayout)); } catch (e) {}
        if (onLayoutChange) onLayoutChange(currentLayout);
    }

    function getLayout() {
        return currentLayout;
    }

    function setLayout(layout) {
        currentLayout = layout;
        saveLayout();
        applyLayout();
    }

    function resetLayout() {
        currentLayout = createDefaultLayout();
        saveLayout();
        applyLayout();
    }

    function applyLayout() {
        const container = document.getElementById('controller');
        if (!container) return;

        container.innerHTML = '';
        container.style.background = currentLayout.styles.background || 'transparent';

        currentLayout.buttons.forEach(btn => {
            const el = createButtonElement(btn);
            container.appendChild(el);
        });
    }

    // Edit-mode dragging: move = drag (saved on release), tap = select for
    // the editor dialog. Positions are left/top percentages of the
    // controller container, matching how elements are rendered.
    function attachEditDrag(el, btn) {
        let touchId = null;
        let startClientX = 0, startClientY = 0;
        let startX = 0, startY = 0;
        let moved = false;

        function findTouch(e) {
            for (const t of e.changedTouches) {
                if (t.identifier === touchId) return t;
            }
            return null;
        }

        el.addEventListener('touchstart', (e) => {
            e.preventDefault();
            const t = e.changedTouches[0];
            touchId = t.identifier;
            startClientX = t.clientX;
            startClientY = t.clientY;
            startX = btn.x;
            startY = btn.y;
            moved = false;
            el.classList.add('editing');
        }, { passive: false });

        el.addEventListener('touchmove', (e) => {
            const t = findTouch(e);
            if (!t) return;
            e.preventDefault();
            const rect = document.getElementById('controller').getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            btn.x = Math.max(0, Math.min(100, startX + (t.clientX - startClientX) / rect.width * 100));
            btn.y = Math.max(0, Math.min(100, startY + (t.clientY - startClientY) / rect.height * 100));
            if (Math.abs(btn.x - startX) > 0.5 || Math.abs(btn.y - startY) > 0.5) moved = true;
            el.style.left = btn.x + '%';
            el.style.top = btn.y + '%';
        }, { passive: false });

        function finishEditTouch(e, cancelled) {
            const t = findTouch(e);
            if (!t) return;
            e.preventDefault();
            el.classList.remove('editing');
            touchId = null;
            if (moved) {
                saveLayout();
            } else if (!cancelled && onEditSelect) {
                const current = currentLayout.buttons.find(b => b.id === btn.id);
                if (current) onEditSelect({ ...current });
            }
        }

        el.addEventListener('touchend', (e) => finishEditTouch(e, false), { passive: false });
        el.addEventListener('touchcancel', (e) => finishEditTouch(e, true), { passive: false });
    }

    function createButtonElement(btn) {
        if (btn.type === 'joystick') {
            return createJoystickElement(btn);
        }
        return createButtonEl(btn);
    }

    function createButtonEl(btn) {
        const el = document.createElement('button');
        el.id = btn.id;
        el.className = 'custom-btn';
        el.dataset.action = btn.action;
        el.dataset.id = btn.id;
        el.textContent = btn.label || '';

        el.style.position = 'absolute';
        el.style.left = btn.x + '%';
        el.style.top = btn.y + '%';
        el.style.width = btn.w + 'px';
        el.style.height = btn.h + 'px';
        el.style.borderRadius = btn.style === 'circle' ? '50%' : '8px';
        el.style.background = btn.bg || currentLayout.styles.buttonBg;
        el.style.border = `1px solid ${currentLayout.styles.buttonBorder}`;
        el.style.color = currentLayout.styles.buttonText || '#fff';
        el.style.fontSize = Math.min(btn.w, btn.h) * 0.4 + 'px';
        el.style.fontWeight = 'bold';

        if (editMode) {
            attachEditDrag(el, btn);
            return el;
        }

        el.addEventListener('touchstart', (e) => {
            e.preventDefault();
            el.classList.add('active');
            if (currentLayout.settings.hapticFeedback) Haptics.tap();
            if (onAction) onAction('press', btn.action);
        }, { passive: false });

        el.addEventListener('touchend', (e) => {
            e.preventDefault();
            el.classList.remove('active');
            if (onAction) onAction('release', btn.action);
        }, { passive: false });

        el.addEventListener('touchcancel', (e) => {
            el.classList.remove('active');
            if (onAction) onAction('release', btn.action);
        });

        return el;
    }

    function createJoystickElement(btn) {
        const canvas = document.createElement('canvas');
        canvas.id = btn.id;
        canvas.className = 'joystick-canvas';
        canvas.dataset.action = btn.action;
        canvas.dataset.id = btn.id;
        canvas.dataset.type = 'joystick';

        canvas.style.position = 'absolute';
        canvas.style.left = btn.x + '%';
        canvas.style.top = btn.y + '%';
        canvas.style.width = btn.w + 'px';
        canvas.style.height = btn.h + 'px';

        canvas.width = btn.w * 2;
        canvas.height = btn.h * 2;

        if (editMode) {
            attachEditDrag(canvas, btn);
        } else {
            setupJoystick(canvas, btn);
        }
        return canvas;
    }

    function setupJoystick(canvas, config) {
        const ctx = canvas.getContext('2d');
        const centerX = canvas.width / 2;
        const centerY = canvas.height / 2;
        const maxRadius = canvas.width / 2 - 20;
        let thumbX = centerX;
        let thumbY = centerY;
        let active = false;
        let touchId = null;

        function draw() {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.beginPath();
            ctx.arc(centerX, centerY, maxRadius, 0, Math.PI * 2);
            ctx.fillStyle = currentLayout.styles.joystickBg;
            ctx.fill();
            ctx.strokeStyle = currentLayout.styles.joystickBorder;
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(thumbX, thumbY, 30, 0, Math.PI * 2);
            ctx.fillStyle = active ? currentLayout.styles.joystickActive : 'rgba(255,255,255,0.15)';
            ctx.fill();
            ctx.strokeStyle = active ? 'rgba(99,102,241,0.8)' : 'rgba(255,255,255,0.25)';
            ctx.lineWidth = 2;
            ctx.stroke();

            requestAnimationFrame(draw);
        }
        draw();

        canvas.addEventListener('touchstart', (e) => {
            e.preventDefault();
            active = true;
            touchId = e.changedTouches[0].identifier;
            if (currentLayout.settings.hapticFeedback) Haptics.tap();
        }, { passive: false });

        canvas.addEventListener('touchmove', (e) => {
            e.preventDefault();
            if (!active) return;

            for (const touch of e.changedTouches) {
                if (touch.identifier === touchId) {
                    const rect = canvas.getBoundingClientRect();
                    let x = touch.clientX - rect.left;
                    let y = touch.clientY - rect.top;

                    const dx = x - centerX;
                    const dy = y - centerY;
                    const dist = Math.sqrt(dx * dx + dy * dy);

                    if (dist > maxRadius) {
                        const angle = Math.atan2(dy, dx);
                        x = centerX + Math.cos(angle) * maxRadius;
                        y = centerY + Math.sin(angle) * maxRadius;
                    }

                    thumbX = x;
                    thumbY = y;

                    const normX = (x - centerX) / maxRadius;
                    const normY = (y - centerY) / maxRadius;

                    const deadZone = config.deadZone || currentLayout.settings.deadZone || 0.08;
                    let finalX = normX;
                    let finalY = normY;

                    if (Math.abs(normX) < deadZone && Math.abs(normY) < deadZone) {
                        finalX = 0;
                        finalY = 0;
                    }

                    const x255 = Math.round((finalX + 1) * 127.5);
                    const y255 = Math.round((finalY + 1) * 127.5);

                    if (onAction) onAction('stick', config.action, x255, y255);
                }
            }
        }, { passive: false });

        canvas.addEventListener('touchend', (e) => {
            for (const touch of e.changedTouches) {
                if (touch.identifier === touchId) {
                    active = false;
                    touchId = null;
                    thumbX = centerX;
                    thumbY = centerY;
                    if (onAction) onAction('stick', config.action, 128, 128);
                }
            }
        }, { passive: false });
    }

    function getActions() {
        return ACTIONS;
    }

    function getActionsByCategory() {
        const cats = {};
        Object.values(ACTIONS).forEach(a => {
            if (!cats[a.category]) cats[a.category] = [];
            cats[a.category].push(a);
        });
        return cats;
    }

    function onSetAction(callback) {
        onAction = callback;
    }

    function onLayoutChangeCallback(callback) {
        onLayoutChange = callback;
    }

    function addButton(config) {
        const id = 'btn-' + Date.now();
        const btn = {
            id,
            type: config.type || 'button',
            action: config.action || 'A',
            x: config.x || 50,
            y: config.y || 50,
            w: config.w || 50,
            h: config.h || 50,
            label: config.label || '?',
            style: config.style || 'circle',
            bg: config.bg || null
        };
        currentLayout.buttons.push(btn);
        saveLayout();
        applyLayout();
        return id;
    }

    function removeButton(id) {
        currentLayout.buttons = currentLayout.buttons.filter(b => b.id !== id);
        saveLayout();
        applyLayout();
    }

    function updateButton(id, props) {
        const btn = currentLayout.buttons.find(b => b.id === id);
        if (btn) {
            Object.assign(btn, props);
            saveLayout();
            applyLayout();
        }
    }

    function updateStyle(key, value) {
        currentLayout.styles[key] = value;
        saveLayout();
        applyLayout();
    }

    function updateSetting(key, value) {
        currentLayout.settings[key] = value;
        saveLayout();
    }

    function getSettings() {
        return currentLayout.settings;
    }

    function getStyles() {
        return currentLayout.styles;
    }

    function exportProfile() {
        return JSON.stringify(currentLayout, null, 2);
    }

    function importProfile(json) {
        try {
            const layout = JSON.parse(json);
            if (!layout.buttons || !layout.styles) return false;

            const validTypes = new Set(['button', 'joystick']);
            const validActions = new Set(Object.keys(ACTIONS));
            const sanitized = {
                version: layout.version || 2,
                buttons: [],
                styles: typeof layout.styles === 'object' ? layout.styles : {},
                settings: (layout.settings && typeof layout.settings === 'object') ? layout.settings : {}
            };

            const MAX_BUTTONS = 50;
            for (const btn of layout.buttons) {
                if (sanitized.buttons.length >= MAX_BUTTONS) break;
                if (!btn || typeof btn !== 'object') continue;
                if (typeof btn.id !== 'string' || !btn.id) continue;
                if (btn.action && !validActions.has(btn.action)) continue;
                if (btn.type && !validTypes.has(btn.type)) continue;

                sanitized.buttons.push({
                    id: btn.id,
                    type: btn.type || 'button',
                    action: btn.action || 'A',
                    x: typeof btn.x === 'number' ? Math.max(0, Math.min(100, btn.x)) : 50,
                    y: typeof btn.y === 'number' ? Math.max(0, Math.min(100, btn.y)) : 50,
                    w: typeof btn.w === 'number' ? Math.max(20, Math.min(150, btn.w)) : 50,
                    h: typeof btn.h === 'number' ? Math.max(20, Math.min(150, btn.h)) : 50,
                    label: typeof btn.label === 'string' ? btn.label.slice(0, 10) : '',
                    style: btn.style === 'circle' ? 'circle' : 'rect',
                    bg: typeof btn.bg === 'string' ? btn.bg : null,
                    deadZone: typeof btn.deadZone === 'number' ? Math.max(0, Math.min(1, btn.deadZone)) : undefined
                });
            }

            currentLayout = sanitized;
            saveLayout();
            applyLayout();
            return true;
        } catch (e) {}
        return false;
    }

    function sanitizeKey(name) {
        if (typeof name !== 'string') return null;
        return name.replace(/[^\w\s.\-]/g, '').substring(0, 64) || null;
    }

    function saveProfile(name) {
        const key = sanitizeKey(name);
        if (!key) return;
        const profiles = JSON.parse(localStorage.getItem('mc_profiles') || '{}');
        profiles[key] = currentLayout;
        try { localStorage.setItem('mc_profiles', JSON.stringify(profiles)); } catch (e) {}
    }

    function loadProfile(name) {
        const key = sanitizeKey(name);
        if (!key) return false;
        const profiles = JSON.parse(localStorage.getItem('mc_profiles') || '{}');
        if (key in profiles) {
            currentLayout = profiles[key];
            saveLayout();
            applyLayout();
            return true;
        }
        return false;
    }

    function getProfileList() {
        return Object.keys(JSON.parse(localStorage.getItem('mc_profiles') || '{}'))
            .filter(k => k !== '__proto__' && k !== 'constructor' && k !== 'prototype');
    }

    function deleteProfile(name) {
        const key = sanitizeKey(name);
        if (!key) return;
        const profiles = JSON.parse(localStorage.getItem('mc_profiles') || '{}');
        delete profiles[key];
        try { localStorage.setItem('mc_profiles', JSON.stringify(profiles)); } catch (e) {}
    }

    function onEditSelection(callback) {
        onEditSelect = callback;
    }

    // Rebuilds elements in the new mode so play handlers and edit handlers
    // never coexist on the same element.
    function enterEditMode() {
        if (!currentLayout) return;
        editMode = true;
        document.body.classList.add('edit-mode');
        applyLayout();
    }

    function exitEditMode() {
        if (!currentLayout) return;
        editMode = false;
        document.body.classList.remove('edit-mode');
        applyLayout();
    }

    function isEditMode() {
        return editMode;
    }

    return {
        init, loadLayout, saveLayout, getLayout, setLayout, resetLayout,
        createNfsLayout, createGeneralLayout, previewLayout, loadPresetLayout,
        addButton, removeButton, updateButton, updateStyle, updateSetting,
        getActions, getActionsByCategory, getSettings, getStyles,
        onSetAction, onLayoutChangeCallback, onEditSelection,
        exportProfile, importProfile, saveProfile, loadProfile, getProfileList, deleteProfile,
        enterEditMode, exitEditMode, isEditMode
    };
})();