/**
 * MedFit Fatigue Detection System
 * ─────────────────────────────────────────────────────────────────
 * Tracks joint angle quality across reps using MediaPipe landmarks.
 * Fires a fatigue warning when angle error drifts >15% over last 3 reps.
 * Logs fatigue events to session data with timestamp + rep index.
 *
 * DROP-IN USAGE:
 *   Import this file in live_exercise.html after MediaPipe is loaded.
 *   Call FatigueDetector.init() once on page load.
 *   Call FatigueDetector.recordRep(angle) after each rep completes.
 *   Call FatigueDetector.reset() when starting a new exercise set.
 *   Call FatigueDetector.getLog() to retrieve fatigue events for session save.
 * ─────────────────────────────────────────────────────────────────
 */

// ── CONFIGURATION ──────────────────────────────────────────────────────────

const FATIGUE_CONFIG = {
  // Minimum reps before fatigue analysis can trigger
  MIN_REPS_BEFORE_CHECK: 3,

  // If average angle error of last 3 reps is >15% worse than baseline, warn
  DRIFT_THRESHOLD_PERCENT: 15,

  // Baseline is computed from the first N clean reps
  BASELINE_REP_COUNT: 3,

  // Cooldown in ms between consecutive warnings (avoid spam)
  WARNING_COOLDOWN_MS: 8000,

  // Per-exercise: which joint defines "ideal" angle at peak contraction
  // These match your EXERCISE_CONFIG landmarks
  EXERCISE_IDEAL_ANGLES: {
    squat:          { peak: 90,  valley: 170 },   // knee angle
    pushup:         { peak: 90,  valley: 160 },   // elbow angle
    overhead_press: { peak: 180, valley: 90  },   // shoulder extension
    burpees:        { peak: 90,  valley: 170 },   // hip/knee composite
    russian_twists: { peak: 30,  valley: 150 },   // torso rotation
    dumbbell_rows:  { peak: 50,  valley: 160 },   // elbow angle
    plank:          { peak: 175, valley: 175 },   // spine neutrality (hold)
  },

  // Colour tokens — match MedFit palette
  COLORS: {
    teal:       '#00543b',
    tealLight:  '#83d7b1',
    tealPale:   '#f4f2ff',
    amber:      '#EF9F27',
    amberPale:  '#FAEEDA',
    red:        '#E24B4A',
    redPale:    '#FCEBEB',
    dark:       '#0D2A1E',
    white:      '#FFFFFF',
  },
};


// ── MATH UTILITIES ──────────────────────────────────────────────────────────

const MathUtils = {
  /**
   * Calculates the angle (degrees) at joint B formed by points A–B–C.
   * Pass raw MediaPipe NormalizedLandmark objects.
   */
  angleBetween(A, B, C) {
    const radians = Math.atan2(C.y - B.y, C.x - B.x)
                  - Math.atan2(A.y - B.y, A.x - B.x);
    let deg = Math.abs(radians * (180 / Math.PI));
    if (deg > 180) deg = 360 - deg;
    return deg;
  },

  /**
   * Returns percentage drift between two values.
   * Positive = degradation (angle error increased).
   */
  percentDrift(baseline, current) {
    if (baseline === 0) return 0;
    return ((current - baseline) / baseline) * 100;
  },

  /**
   * Simple mean of an array.
   */
  mean(arr) {
    if (!arr.length) return 0;
    return arr.reduce((s, v) => s + v, 0) / arr.length;
  },

  /**
   * Compute how far a measured angle deviates from the ideal target angle.
   * Returns absolute degrees of error.
   */
  angleError(measured, ideal) {
    return Math.abs(measured - ideal);
  },
};


// ── SESSION LOG ─────────────────────────────────────────────────────────────

const SessionLog = {
  _events: [],

  /**
   * Append a fatigue event.
   * @param {object} event - { repIndex, exercise, driftPercent, timestamp, severity }
   */
  push(event) {
    this._events.push({
      ...event,
      timestamp: new Date().toISOString(),
      type: 'fatigue_detected',
    });
    console.warn('[MedFit Fatigue]', event);
  },

  /**
   * Retrieve all logged events (call before POSTing session to backend).
   */
  getAll() {
    return [...this._events];
  },

  /**
   * Clear log between sessions.
   */
  clear() {
    this._events = [];
  },

  /**
   * Serialise to JSON string for backend POST body.
   */
  toJSON() {
    return JSON.stringify(this._events);
  },
};


// ── FATIGUE WARNING UI ───────────────────────────────────────────────────────

const FatigueUI = {
  _overlay: null,
  _hideTimer: null,

  /**
   * Inject the overlay DOM once into live_exercise.html.
   * Call during init().
   */
  inject() {
    if (document.getElementById('medfit-fatigue-overlay')) return;

    const overlay = document.createElement('div');
    overlay.id = 'medfit-fatigue-overlay';
    overlay.setAttribute('role', 'alert');
    overlay.setAttribute('aria-live', 'assertive');

    overlay.innerHTML = `
      <div class="mf-fatigue-inner">
        <div class="mf-fatigue-icon">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none"
               stroke="currentColor" stroke-width="2.5" stroke-linecap="round"
               stroke-linejoin="round">
            <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
            <line x1="12" y1="9" x2="12" y2="13"/>
            <line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
        </div>
        <div class="mf-fatigue-body">
          <div class="mf-fatigue-title">Fatigue Detected</div>
          <div class="mf-fatigue-message" id="mf-fatigue-msg">
            Form degrading — consider resting.
          </div>
        </div>
        <button class="mf-fatigue-dismiss" id="mf-fatigue-dismiss"
                aria-label="Dismiss warning">✕</button>
      </div>
      <div class="mf-fatigue-bar" id="mf-fatigue-bar"></div>
    `;

    // ── STYLES ──
    const style = document.createElement('style');
    style.textContent = `
      #medfit-fatigue-overlay {
        position: fixed;
        top: 24px;
        left: 50%;
        transform: translateX(-50%) translateY(-140%);
        z-index: 9999;
        width: min(560px, 92vw);
        background: #fff;
        border-radius: 16px;
        border: 1.5px solid #EF9F27;
        box-shadow: 0 8px 40px rgba(239,159,39,0.18);
        overflow: hidden;
        transition: transform 0.38s cubic-bezier(0.34, 1.56, 0.64, 1),
                    opacity 0.28s ease;
        opacity: 0;
        font-family: 'DM Sans', sans-serif;
      }
      #medfit-fatigue-overlay.mf-visible {
        transform: translateX(-50%) translateY(0);
        opacity: 1;
      }
      #medfit-fatigue-overlay.mf-critical {
        border-color: #E24B4A;
        box-shadow: 0 8px 40px rgba(226,75,74,0.20);
      }
      .mf-fatigue-inner {
        display: flex;
        align-items: center;
        gap: 16px;
        padding: 18px 20px;
      }
      .mf-fatigue-icon {
        width: 48px;
        height: 48px;
        border-radius: 12px;
        background: #FAEEDA;
        color: #EF9F27;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: background 0.2s, color 0.2s;
      }
      .mf-critical .mf-fatigue-icon {
        background: #FCEBEB;
        color: #E24B4A;
      }
      .mf-fatigue-body { flex: 1; }
      .mf-fatigue-title {
        font-weight: 700;
        font-size: 15px;
        color: #0D2A1E;
        margin-bottom: 3px;
      }
      .mf-fatigue-message {
        font-size: 13px;
        color: #5a7a6a;
        line-height: 1.45;
      }
      .mf-fatigue-drift {
        display: inline-block;
        margin-top: 5px;
        font-size: 12px;
        font-weight: 700;
        padding: 2px 10px;
        border-radius: 999px;
        background: #FAEEDA;
        color: #854F0B;
      }
      .mf-critical .mf-fatigue-drift {
        background: #FCEBEB;
        color: #A32D2D;
      }
      .mf-fatigue-dismiss {
        width: 32px; height: 32px;
        border-radius: 8px;
        border: 1px solid #e0ece7;
        background: transparent;
        color: #8aaa99;
        font-size: 14px;
        cursor: pointer;
        display: flex; align-items: center; justify-content: center;
        flex-shrink: 0;
        transition: background 0.15s;
      }
      .mf-fatigue-dismiss:hover { background: #f4f6f5; }

      /* countdown bar */
      .mf-fatigue-bar {
        height: 3px;
        background: #EF9F27;
        width: 100%;
        transform-origin: left;
        animation: none;
      }
      .mf-critical .mf-fatigue-bar { background: #E24B4A; }
      @keyframes mf-bar-drain {
        from { transform: scaleX(1); }
        to   { transform: scaleX(0); }
      }

      /* Rep quality graph */
      #mf-quality-graph {
        position: fixed;
        bottom: 24px;
        right: 24px;
        z-index: 9998;
        background: rgba(255,255,255,0.96);
        border-radius: 16px;
        border: 1px solid #e0ece7;
        padding: 16px 20px 14px;
        width: 220px;
        font-family: 'DM Sans', sans-serif;
        box-shadow: 0 4px 24px rgba(0,0,0,0.08);
      }
      .mf-graph-title {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 1px;
        color: #8aaa99;
        margin-bottom: 12px;
      }
      .mf-bars {
        display: flex;
        align-items: flex-end;
        gap: 5px;
        height: 60px;
      }
      .mf-bar-col {
        flex: 1;
        border-radius: 4px 4px 0 0;
        transition: height 0.3s ease, background 0.3s ease;
        min-height: 4px;
      }
      .mf-graph-footer {
        display: flex;
        justify-content: space-between;
        margin-top: 8px;
        font-size: 10px;
        color: #8aaa99;
      }
      .mf-current-drift {
        margin-top: 10px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-top: 1px solid #f0f4f2;
        padding-top: 10px;
      }
      .mf-drift-label { font-size: 11px; color: #8aaa99; }
      .mf-drift-value { font-size: 18px; font-weight: 800; color: #1D9E75; }
    `;

    document.head.appendChild(style);
    document.body.appendChild(overlay);
    this._overlay = overlay;

    document.getElementById('mf-fatigue-dismiss').addEventListener('click', () => {
      this.hide();
    });
  },

  /**
   * Show the fatigue warning banner.
   * @param {string} message  - human-readable warning text
   * @param {number} drift    - drift percentage to display
   * @param {boolean} critical - true when drift > 30% (severe)
   */
  show(message, drift, critical = false) {
    if (!this._overlay) return;

    document.getElementById('mf-fatigue-msg').innerHTML = `
      ${message}
      <span class="mf-fatigue-drift">+${drift.toFixed(1)}% form drift</span>
    `;

    this._overlay.classList.toggle('mf-critical', critical);
    this._overlay.classList.add('mf-visible');

    // Animate the drain bar
    const bar = document.getElementById('mf-fatigue-bar');
    bar.style.animation = 'none';
    bar.offsetHeight; // reflow
    bar.style.animation = `mf-bar-drain ${FATIGUE_CONFIG.WARNING_COOLDOWN_MS}ms linear forwards`;

    // Auto-hide
    clearTimeout(this._hideTimer);
    this._hideTimer = setTimeout(() => this.hide(), FATIGUE_CONFIG.WARNING_COOLDOWN_MS);
  },

  hide() {
    if (!this._overlay) return;
    this._overlay.classList.remove('mf-visible');
    clearTimeout(this._hideTimer);
  },

  /**
   * Inject + update the small rep quality bar chart (bottom-right corner).
   */
  injectGraph() {
    if (document.getElementById('mf-quality-graph')) return;
    const g = document.createElement('div');
    g.id = 'mf-quality-graph';
    g.innerHTML = `
      <div class="mf-graph-title">Rep Quality</div>
      <div class="mf-bars" id="mf-bar-area"></div>
      <div class="mf-graph-footer">
        <span>Earlier</span><span>Latest</span>
      </div>
      <div class="mf-current-drift">
        <span class="mf-drift-label">Form drift</span>
        <span class="mf-drift-value" id="mf-drift-val">—</span>
      </div>
    `;
    document.body.appendChild(g);
  },

  /**
   * Re-render the bar chart with latest error history.
   * @param {number[]} errors  - array of per-rep angle errors (degrees)
   * @param {number}   drift   - current drift %
   */
  updateGraph(errors, drift) {
    const area = document.getElementById('mf-bar-area');
    const driftEl = document.getElementById('mf-drift-val');
    if (!area || !driftEl) return;

    // Keep last 10 reps in view
    const slice = errors.slice(-10);
    const max = Math.max(...slice, 1);

    area.innerHTML = '';
    slice.forEach((err, i) => {
      const pct = (err / max) * 100;
      // Colour: green → amber → red as error grows
      const color = err < 15 ? '#1D9E75'
                  : err < 30 ? '#EF9F27'
                  :            '#E24B4A';
      const col = document.createElement('div');
      col.className = 'mf-bar-col';
      col.style.height = `${Math.max(pct, 4)}%`;
      col.style.background = color;
      col.title = `Rep ${i + 1}: ${err.toFixed(1)}°`;
      area.appendChild(col);
    });

    // Drift label
    const driftColor = drift < 10 ? '#1D9E75'
                     : drift < 20 ? '#EF9F27'
                     :              '#E24B4A';
    driftEl.textContent = drift >= 0 ? `+${drift.toFixed(1)}%` : `${drift.toFixed(1)}%`;
    driftEl.style.color = driftColor;
  },
};


// ── FATIGUE DETECTOR — MAIN MODULE ──────────────────────────────────────────

const FatigueDetector = (() => {
  // Internal state
  let _currentExercise = 'squat';
  let _repErrors       = [];        // angle error per completed rep
  let _baselineError   = null;      // mean error of first N reps
  let _lastWarnTime    = 0;
  let _repCount        = 0;
  let _fatigueLogged   = false;     // prevent duplicate log per set

  // ── PUBLIC API ────────────────────────────────────────────────

  /**
   * Call once on page load.
   * @param {string} exercise - key from EXERCISE_IDEAL_ANGLES
   */
  function init(exercise = 'squat') {
    _currentExercise = exercise;
    FatigueUI.inject();
    FatigueUI.injectGraph();
    reset();
    console.log(`[MedFit Fatigue] Initialised for exercise: ${exercise}`);
  }

  /**
   * Call this after EVERY completed rep with the peak joint angle measured.
   * @param {number} measuredAngle - joint angle at peak contraction (degrees)
   */
  function recordRep(measuredAngle) {
    _repCount++;
    const ideal = _getIdealAngle();
    const error = MathUtils.angleError(measuredAngle, ideal);

    _repErrors.push(error);

    // Establish baseline from first N clean reps
    if (_repCount === FATIGUE_CONFIG.BASELINE_REP_COUNT) {
      _baselineError = MathUtils.mean(_repErrors.slice(0, FATIGUE_CONFIG.BASELINE_REP_COUNT));
      console.log(`[MedFit Fatigue] Baseline set: ${_baselineError.toFixed(2)}°`);
    }

    // Run analysis only once baseline is established
    if (_baselineError !== null && _repCount > FATIGUE_CONFIG.BASELINE_REP_COUNT) {
      _analyse();
    }

    // Always refresh the graph
    const currentDrift = _baselineError
      ? MathUtils.percentDrift(_baselineError, MathUtils.mean(_repErrors.slice(-3)))
      : 0;
    FatigueUI.updateGraph(_repErrors, currentDrift);
  }

  /**
   * Alternative: call on EVERY video frame with raw MediaPipe landmarks.
   * Internally buffers angles and auto-detects rep completion via state machine.
   *
   * @param {object} landmarks - MediaPipe pose_landmarks result
   * @param {string[]} jointKeys - e.g. ['left_hip', 'left_knee', 'left_ankle']
   */
  function processFrame(landmarks, jointKeys) {
    if (!landmarks || !jointKeys || jointKeys.length < 3) return;

    const [kA, kB, kC] = jointKeys;
    const A = _getLandmark(landmarks, kA);
    const B = _getLandmark(landmarks, kB);
    const C = _getLandmark(landmarks, kC);

    if (!A || !B || !C) return;

    const angle = MathUtils.angleBetween(A, B, C);
    FrameRepDetector.feed(angle, recordRep);
  }

  /**
   * Reset between sets or exercises.
   */
  function reset() {
    _repErrors     = [];
    _baselineError = null;
    _repCount      = 0;
    _lastWarnTime  = 0;
    _fatigueLogged = false;
    FrameRepDetector.reset();
    FatigueUI.hide();
    FatigueUI.updateGraph([], 0);
    console.log('[MedFit Fatigue] Reset.');
  }

  /**
   * Get all session fatigue events for logging.
   * Call before POSTing session data to /api/log_session.
   */
  function getLog() {
    return SessionLog.getAll();
  }

  // ── PRIVATE ───────────────────────────────────────────────────

  function _analyse() {
    const lastThree = _repErrors.slice(-FATIGUE_CONFIG.MIN_REPS_BEFORE_CHECK);
    if (lastThree.length < FATIGUE_CONFIG.MIN_REPS_BEFORE_CHECK) return;

    const recentMeanError = MathUtils.mean(lastThree);
    const drift = MathUtils.percentDrift(_baselineError, recentMeanError);

    if (drift >= FATIGUE_CONFIG.DRIFT_THRESHOLD_PERCENT) {
      _triggerWarning(drift, recentMeanError);
    }
  }

  function _triggerWarning(drift, recentError) {
    const now = Date.now();
    if (now - _lastWarnTime < FATIGUE_CONFIG.WARNING_COOLDOWN_MS) return;
    _lastWarnTime = now;

    const critical = drift >= 30;
    const message  = critical
      ? 'Significant form breakdown detected. Rest now to avoid injury.'
      : 'Form degrading over last 3 reps. Consider a short rest.';

    FatigueUI.show(message, drift, critical);

    // Log once per severity upgrade per set
    if (!_fatigueLogged || (critical && !_criticalLogged)) {
      SessionLog.push({
        exercise:     _currentExercise,
        repIndex:     _repCount,
        driftPercent: parseFloat(drift.toFixed(2)),
        baselineError: parseFloat(_baselineError.toFixed(2)),
        recentError:  parseFloat(recentError.toFixed(2)),
        severity:     critical ? 'critical' : 'warning',
      });
      _fatigueLogged   = true;
      if (critical) _criticalLogged = true;
    }
  }

  let _criticalLogged = false;

  function _getIdealAngle() {
    const cfg = FATIGUE_CONFIG.EXERCISE_IDEAL_ANGLES[_currentExercise];
    // Use peak angle (bottom of movement) as the quality reference
    return cfg ? cfg.peak : 90;
  }

  function _getLandmark(landmarks, key) {
    // MediaPipe landmark index map
    const INDEX_MAP = {
      nose: 0,
      left_shoulder: 11, right_shoulder: 12,
      left_elbow: 13,    right_elbow: 14,
      left_wrist: 15,    right_wrist: 16,
      left_hip: 23,      right_hip: 24,
      left_knee: 25,     right_knee: 26,
      left_ankle: 27,    right_ankle: 28,
    };
    const idx = INDEX_MAP[key];
    return (idx !== undefined) ? landmarks[idx] : null;
  }

  return { init, recordRep, processFrame, reset, getLog };
})();


// ── FRAME-LEVEL REP DETECTOR ────────────────────────────────────────────────
// Detects rep completion from continuous angle feed using a state machine.
// States: WAITING → DOWN → UP (= 1 completed rep)

const FrameRepDetector = (() => {
  const STATE = { WAITING: 0, DOWN: 1, UP: 2 };
  let _state      = STATE.WAITING;
  let _peakAngle  = null;

  // Thresholds — DOWN when angle falls below this, UP when it rises above
  const DOWN_THRESHOLD = 110; // degrees (customize per exercise if needed)
  const UP_THRESHOLD   = 150;

  function feed(angle, onRepComplete) {
    switch (_state) {
      case STATE.WAITING:
        if (angle < DOWN_THRESHOLD) {
          _state = STATE.DOWN;
          _peakAngle = angle;
        }
        break;

      case STATE.DOWN:
        // Track the lowest angle (deepest point)
        if (angle < _peakAngle) _peakAngle = angle;
        if (angle > UP_THRESHOLD) {
          _state = STATE.UP;
          // Rep is complete — report the peak angle
          if (typeof onRepComplete === 'function') onRepComplete(_peakAngle);
          _state = STATE.WAITING;
          _peakAngle = null;
        }
        break;
    }
  }

  function reset() {
    _state     = STATE.WAITING;
    _peakAngle = null;
  }

  return { feed, reset };
})();


// ── INTEGRATION HELPERS ─────────────────────────────────────────────────────

/**
 * SESSION SAVE HELPER
 * Call this when the session ends (all sets complete).
 * Merges fatigue events into your existing session payload.
 *
 * @param {object} sessionPayload - your existing /api/log_session body
 * @returns {object} - payload with fatigue_events appended
 */
function buildSessionPayload(sessionPayload) {
  return {
    ...sessionPayload,
    fatigue_events: FatigueDetector.getLog(),
    fatigue_detected: FatigueDetector.getLog().length > 0,
  };
}
