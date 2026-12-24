import { GAME_CONFIG } from '../shared/config.js';
import {
  SwingDetector,
  generateSyntheticSwingTrace,
  replayRecording,
  type SyntheticGestureKind,
} from '../shared/swingDetector.js';
import type {
  DeviceInfoSnapshot,
  MotionSample,
  ProcessedMotionSample,
  SwingEvent,
  SwingRecording,
} from '../shared/types.js';

export interface DebugViewCallbacks {
  onInjectReplaySwing: (swing: SwingEvent) => void;
  onForceStreamChange: (enabled: boolean) => void;
  getDeviceInfo: () => DeviceInfoSnapshot;
}

const GESTURE_LABELS: Array<{ id: SyntheticGestureKind; label: string }> = [
  { id: 'left_drive', label: 'Left Drive' },
  { id: 'right_drive', label: 'Right Drive' },
  { id: 'straight_drive', label: 'Straight Drive' },
  { id: 'left_slice', label: 'Left Slice' },
  { id: 'right_slice', label: 'Right Slice' },
  { id: 'topspin', label: 'Topspin' },
  { id: 'lob', label: 'Lob' },
  { id: 'dink', label: 'Dink' },
  { id: 'drop', label: 'Drop' },
  { id: 'smash', label: 'Smash' },
  { id: 'forehand', label: 'Forehand' },
  { id: 'backhand', label: 'Backhand' },
  { id: 'tilted_grip', label: 'Tilted Grip' },
  { id: 'stationary', label: 'Stationary' },
];

export class SensorDebugView {
  readonly root: HTMLElement;
  private body: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private statsEl: HTMLElement;
  private dirBarMarkerEl: HTMLElement;
  private dirBarLabelEl: HTMLElement;
  private lastSwingEl: HTMLElement;
  private replayStatusEl: HTMLElement;
  private gestureSelect: HTMLSelectElement;
  private recordBtn: HTMLButtonElement;
  private replayBtn: HTMLButtonElement;
  private injectBtn: HTMLButtonElement;
  private streamCheckbox: HTMLInputElement;
  private toggleBtn: HTMLButtonElement;

  get capturing() { return this.open || this.recording; }
  private open = false;
  private processedHistory: ProcessedMotionSample[] = [];
  private velHistory: Array<{ x: number; y: number; z: number }> = [];
  private recording = false;
  private recordedRaw: MotionSample[] = [];
  private recordedProcessed: ProcessedMotionSample[] = [];
  private recordedSwings: SwingEvent[] = [];
  private swingCount = 0;
  private lastReplaySwings: SwingEvent[] = [];
  private lastRecording: SwingRecording | null = null;
  private rafPending = false;
  private lastDrawMs = 0;

  constructor(
    private detector: SwingDetector,
    private callbacks: DebugViewCallbacks,
  ) {
    this.root = document.createElement('div');

    this.toggleBtn = document.createElement('button');
    this.toggleBtn.type = 'button';
    this.toggleBtn.className = 'debug-toggle';
    this.toggleBtn.textContent = 'Sensor Diagnostics & Replay  ▾';
    this.toggleBtn.addEventListener('click', () => {
      this.open = !this.open;
      this.body.classList.toggle('hidden', !this.open);
      this.toggleBtn.textContent = this.open
        ? 'Sensor Diagnostics & Replay  ▴'
        : 'Sensor Diagnostics & Replay  ▾';
      if (this.open) this.scheduleDraw();
    });

    this.body = document.createElement('div');
    this.body.className = 'debug-panel hidden';

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'debug-canvas';
    this.canvas.width = 480;
    this.canvas.height = 190;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;

    // Direction meter: LEFT / CENTER / RIGHT
    const dirWrap = document.createElement('div');
    dirWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;margin:4px 0';
    const dirTrack = document.createElement('div');
    dirTrack.style.cssText =
      'position:relative;height:14px;border-radius:999px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.16);overflow:hidden';
    const centerTick = document.createElement('div');
    centerTick.style.cssText =
      'position:absolute;left:50%;top:0;bottom:0;width:2px;background:rgba(255,255,255,0.4);transform:translateX(-1px)';
    this.dirBarMarkerEl = document.createElement('div');
    this.dirBarMarkerEl.style.cssText =
      'position:absolute;left:50%;top:1px;width:12px;height:12px;border-radius:999px;background:#38e29d;transform:translateX(-50%);transition:left 90ms ease';
    dirTrack.append(centerTick, this.dirBarMarkerEl);
    this.dirBarLabelEl = document.createElement('div');
    this.dirBarLabelEl.style.cssText =
      'display:flex;justify-content:space-between;font-size:0.72rem;color:#9ac0d6;font-weight:700';
    this.dirBarLabelEl.innerHTML = '<span>← LEFT</span><span id="dbg-dir-val">CENTER (0.00)</span><span>RIGHT →</span>';
    dirWrap.append(dirTrack, this.dirBarLabelEl);

    this.statsEl = document.createElement('div');
    this.statsEl.className = 'debug-grid';

    this.lastSwingEl = document.createElement('div');
    this.lastSwingEl.className = 'debug-stat';
    this.lastSwingEl.style.cssText =
      'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:0.73rem;line-height:1.4;white-space:pre-wrap';
    this.lastSwingEl.textContent = 'Last swing: none yet';

    this.replayStatusEl = document.createElement('div');
    this.replayStatusEl.style.cssText = 'font-size:0.74rem;color:#ffd34e;min-height:16px';

    const labelRow = document.createElement('div');
    labelRow.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:0.78rem;color:#b7d7ea';
    labelRow.textContent = 'Label:';
    this.gestureSelect = document.createElement('select');
    this.gestureSelect.style.cssText =
      'flex:1;background:#0b2333;color:#f3fbff;border:1px solid rgba(255,255,255,0.22);border-radius:8px;padding:6px 8px;font-size:0.8rem';
    for (const g of GESTURE_LABELS) {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.label;
      this.gestureSelect.appendChild(opt);
    }
    labelRow.appendChild(this.gestureSelect);

    const streamRow = document.createElement('label');
    streamRow.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:0.8rem;color:#b7d7ea';
    this.streamCheckbox = document.createElement('input');
    this.streamCheckbox.type = 'checkbox';
    this.streamCheckbox.addEventListener('change', () => {
      this.callbacks.onForceStreamChange(this.streamCheckbox.checked);
    });
    streamRow.append(this.streamCheckbox, 'Stream live sensors during match');

    const ctrlRow = document.createElement('div');
    ctrlRow.className = 'btn-row';
    this.recordBtn = document.createElement('button');
    this.recordBtn.type = 'button';
    this.recordBtn.className = 'btn btn-sm btn-outline';
    this.recordBtn.textContent = 'Record Trace';
    this.recordBtn.addEventListener('click', () => this.toggleRecording());

    this.replayBtn = document.createElement('button');
    this.replayBtn.type = 'button';
    this.replayBtn.className = 'btn btn-sm btn-sun';
    this.replayBtn.textContent = 'Isolated Replay (0)';
    this.replayBtn.disabled = true;
    this.replayBtn.addEventListener('click', () => {
      if (this.lastRecording) {
        this.runIsolatedReplay(this.lastRecording);
      }
    });
    ctrlRow.append(this.recordBtn, this.replayBtn);

    const exportRow = document.createElement('div');
    exportRow.className = 'btn-row-3';
    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'btn btn-sm btn-outline';
    exportBtn.textContent = 'Save JSON';
    exportBtn.addEventListener('click', () => this.downloadRecordedJson());

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-sm btn-outline';
    copyBtn.textContent = 'Copy JSON';
    copyBtn.addEventListener('click', () => {
      if (!this.lastRecording) return;
      void navigator.clipboard?.writeText(JSON.stringify(this.lastRecording)).then(() => {
        copyBtn.textContent = 'Copied!';
        window.setTimeout(() => (copyBtn.textContent = 'Copy JSON'), 1400);
      });
    });

    const demoBtn = document.createElement('button');
    demoBtn.type = 'button';
    demoBtn.className = 'btn btn-sm btn-outline';
    demoBtn.textContent = 'Test Label';
    demoBtn.addEventListener('click', () => {
      const kind = this.gestureSelect.value as SyntheticGestureKind;
      const trace = generateSyntheticSwingTrace(kind, performance.now(), {
        includeBackswing: kind !== 'stationary' && kind !== 'tilted_grip',
        includeOrientation: true,
      });
      const rec = this.buildRecording(trace, [], []);
      rec.expectedGesture = kind;
      this.lastRecording = rec;
      this.replayBtn.disabled = false;
      this.replayBtn.textContent = `Isolated Replay (${trace.length})`;
      this.runIsolatedReplay(rec);
    });
    exportRow.append(exportBtn, copyBtn, demoBtn);

    this.injectBtn = document.createElement('button');
    this.injectBtn.type = 'button';
    this.injectBtn.className = 'btn btn-sm btn-outline';
    this.injectBtn.textContent = 'Inject Last Replay Swing (Test Lab Only)';
    this.injectBtn.disabled = true;
    this.injectBtn.addEventListener('click', () => {
      const last = this.lastReplaySwings[this.lastReplaySwings.length - 1];
      if (!last) return;
      this.callbacks.onInjectReplaySwing({ ...last, source: 'replay' });
    });

    this.body.append(
      this.canvas,
      dirWrap,
      this.statsEl,
      this.lastSwingEl,
      this.replayStatusEl,
      labelRow,
      streamRow,
      ctrlRow,
      exportRow,
      this.injectBtn,
    );
    this.root.append(this.toggleBtn, this.body);
  }

  pushProcessedSample(processed: ProcessedMotionSample, velocity: { x: number; y: number; z: number }): void {
    // Skip copying & history storage during normal play when diagnostics are closed and not recording.
    if (!this.open && !this.recording) return;

    if (this.open) {
      this.processedHistory.push(processed);
      this.velHistory.push({ ...velocity });
      const maxLen = GAME_CONFIG.swingDetection.graphHistorySamples;
      if (this.processedHistory.length > maxLen) {
        this.processedHistory.splice(0, this.processedHistory.length - maxLen);
        this.velHistory.splice(0, this.velHistory.length - maxLen);
      }
    }

    if (this.recording) {
      if (this.recordedRaw.length < GAME_CONFIG.swingDetection.maxRecordSamples) {
        this.recordedRaw.push(processed.raw);
        this.recordedProcessed.push(processed);
        this.replayBtn.textContent = `Recording (${this.recordedRaw.length})...`;
      } else {
        this.toggleRecording();
      }
    }

    if (this.open) {
      this.scheduleDraw();
    }
  }

  recordSwingDetected(swing: SwingEvent): void {
    this.swingCount += 1;
    if (this.recording) this.recordedSwings.push(swing);

    const aim = swing.aimX ?? swing.faceAngle;
    const delayMs =
      swing.emitTime !== undefined && swing.strikeTime !== undefined
        ? Math.round(swing.emitTime - swing.strikeTime)
        : 0;
    const dirLabel = aim < -0.08 ? 'LEFT' : aim > 0.08 ? 'RIGHT' : 'CENTER';
    this.dirBarMarkerEl.style.left = `${((Math.max(-1, Math.min(1, aim)) + 1) * 0.5) * 100}%`;
    this.dirBarMarkerEl.style.background =
      dirLabel === 'LEFT' ? '#ff6b4a' : dirLabel === 'RIGHT' ? '#55c4ff' : '#38e29d';
    const valSpan = this.dirBarLabelEl.querySelector('#dbg-dir-val');
    if (valSpan) valSpan.textContent = `${dirLabel} (${aim.toFixed(2)})`;

    this.lastSwingEl.textContent = [
      `#${swing.seq} [${swing.source ?? 'sensor'}] ${swing.side.toUpperCase()}  dir=${dirLabel} (${aim.toFixed(2)}) conf=${(swing.aimConfidence ?? 0).toFixed(2)}`,
      `pwr=${Math.round(swing.power * 100)}%  lift=${swing.lift.toFixed(2)}  spin=${(swing.spinIntent ?? 0).toFixed(2)}  yaw=${(swing.faceYaw ?? 0).toFixed(2)}`,
      `peakA=${swing.peakAccel ?? 0} m/s²  peakR=${swing.peakRot ?? 0}°/s  dur=${swing.durationMs ?? 0}ms  delay=${delayMs}ms`,
    ].join('\n');

    if (this.open) this.scheduleDraw();
  }

  private buildRecording(
    rawSamples: MotionSample[],
    processedSamples: ProcessedMotionSample[],
    detectedSwings: SwingEvent[],
  ): SwingRecording {
    return {
      version: 1,
      configVersion: GAME_CONFIG.configVersion,
      deviceInfo: this.callbacks.getDeviceInfo(),
      calibration: structuredClone(this.detector.getCalibration()),
      expectedGesture: this.gestureSelect.value,
      sensitivity: this.detector.getSensitivityMultiplier(),
      rawSamples,
      processedSamples,
      detectedSwings,
      plannedShots: [],
      actualLandings: [],
    };
  }

  private toggleRecording(): void {
    this.recording = !this.recording;
    if (this.recording) {
      this.recordedRaw = [];
      this.recordedProcessed = [];
      this.recordedSwings = [];
      this.recordBtn.textContent = 'Stop Recording ●';
      this.recordBtn.classList.add('btn-danger');
      this.replayBtn.disabled = true;
      this.replayBtn.textContent = 'Recording...';
    } else {
      this.recordBtn.textContent = 'Record Trace';
      this.recordBtn.classList.remove('btn-danger');
      this.lastRecording = this.buildRecording(
        this.recordedRaw,
        this.recordedProcessed,
        this.recordedSwings,
      );
      this.replayBtn.disabled = this.recordedRaw.length === 0;
      this.replayBtn.textContent = `Isolated Replay (${this.recordedRaw.length})`;
    }
  }

  private runIsolatedReplay(rec: SwingRecording): void {
    // Runs on a completely isolated SwingDetector — NEVER mutates the live detector or sends shots!
    const result = replayRecording(rec);
    this.lastReplaySwings = result.swings;
    this.injectBtn.disabled = result.swings.length === 0;

    const warn = result.legacyWarning ? ' (legacy trace: no orientation angles)' : '';
    const last = result.swings[result.swings.length - 1];
    if (last) {
      const aim = last.aimX ?? last.faceAngle;
      const dir = aim < -0.08 ? 'LEFT' : aim > 0.08 ? 'RIGHT' : 'CENTER';
      this.replayStatusEl.textContent = `Isolated replay [${rec.expectedGesture}]: ${result.swings.length} swing(s) -> ${dir} (aimX=${aim.toFixed(2)}, pwr=${Math.round(last.power * 100)}%, lift=${last.lift.toFixed(2)})${warn}`;
      // Update readouts without sending anything over the network
      this.dirBarMarkerEl.style.left = `${((Math.max(-1, Math.min(1, aim)) + 1) * 0.5) * 100}%`;
      const valSpan = this.dirBarLabelEl.querySelector('#dbg-dir-val');
      if (valSpan) valSpan.textContent = `REPLAY ${dir} (${aim.toFixed(2)})`;
    } else {
      this.replayStatusEl.textContent = `Isolated replay [${rec.expectedGesture}]: 0 swings detected${warn}`;
    }
  }

  private downloadRecordedJson(): void {
    if (!this.lastRecording) return;
    const blob = new Blob([JSON.stringify(this.lastRecording, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `phonepadel-${this.lastRecording.expectedGesture}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private scheduleDraw(): void {
    if (this.rafPending) return;
    const now = performance.now();
    if (now - this.lastDrawMs < 50) return; // throttle debug DOM/canvas to ~20 Hz
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      this.lastDrawMs = performance.now();
      this.draw();
    });
  }

  private draw(): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    const splitY = Math.round(h * 0.54);
    const accelMid = splitY * 0.5;
    const velMid = splitY + (h - splitY) * 0.5;

    // Divider & zero baselines
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, splitY);
    ctx.lineTo(w, splitY);
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(0, accelMid);
    ctx.lineTo(w, accelMid);
    ctx.moveTo(0, velMid);
    ctx.lineTo(w, velMid);
    ctx.stroke();
    ctx.restore();

    const list = this.processedHistory;
    if (list.length > 1) {
      const maxLen = GAME_CONFIG.swingDetection.graphHistorySamples;
      const stepX = w / (maxLen - 1);
      const startX = w - (list.length - 1) * stepX;

      const drawSeries = (
        midY: number,
        amp: number,
        scale: number,
        color: string,
        pick: (idx: number) => number,
      ) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const val = Math.max(-1, Math.min(1, pick(i) / scale));
          const x = startX + i * stepX;
          const y = midY - val * amp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };

      // Player-relative Acceleration (±25 m/s²)
      drawSeries(accelMid, splitY * 0.44, 25, '#ff6b4a', (i) => list[i]?.linearPlayer.x ?? 0); // Lateral
      drawSeries(accelMid, splitY * 0.44, 25, '#55c4ff', (i) => list[i]?.linearPlayer.y ?? 0); // Vertical
      drawSeries(accelMid, splitY * 0.44, 25, '#38e29d', (i) => list[i]?.linearPlayer.z ?? 0); // Forward

      // Player-relative Velocity (±3.5 m/s)
      const vAmp = (h - splitY) * 0.42;
      drawSeries(velMid, vAmp, 3.5, '#ff6b4a', (i) => this.velHistory[i]?.x ?? 0);
      drawSeries(velMid, vAmp, 3.5, '#55c4ff', (i) => this.velHistory[i]?.y ?? 0);
      drawSeries(velMid, vAmp, 3.5, '#38e29d', (i) => this.velHistory[i]?.z ?? 0);
    }

    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = '#d6f1ff';
    ctx.fillText('PLAYER ACCEL (m/s²):', 6, 12);
    ctx.fillStyle = '#ff6b4a';
    ctx.fillText('L(x)', 128, 12);
    ctx.fillStyle = '#55c4ff';
    ctx.fillText('V(y)', 156, 12);
    ctx.fillStyle = '#38e29d';
    ctx.fillText('F(z)', 184, 12);

    ctx.fillStyle = '#d6f1ff';
    ctx.fillText('PLAYER VELOCITY (m/s):', 6, splitY + 12);

    const diag = this.detector.getDiagnostics();
    const last = diag.lastProcessed;
    const avail = diag.availability;
    const cal = this.detector.getCalibration();

    if (last) {
      this.statsEl.innerHTML = `
        <div class="debug-stat">phase: <b>${diag.phase}</b> · ${avail.sampleRateHz}Hz · ${avail.orientationMode}</div>
        <div class="debug-stat">cal: v${cal.version ?? 2} ${cal.practiceCount > 0 ? 'OK' : 'DEF'} · sens=${this.detector.getSensitivityMultiplier().toFixed(2)}</div>
        <div class="debug-stat">pAcc: (${last.linearPlayer.x.toFixed(1)}, ${last.linearPlayer.y.toFixed(1)}, ${last.linearPlayer.z.toFixed(1)})</div>
        <div class="debug-stat">pVel: (${diag.liveVelocity.x.toFixed(2)}, ${diag.liveVelocity.y.toFixed(2)}, ${diag.liveVelocity.z.toFixed(2)})</div>
        <div class="debug-stat">rawA: (${last.raw.ax.toFixed(1)}, ${last.raw.ay.toFixed(1)}, ${last.raw.az.toFixed(1)})</div>
        <div class="debug-stat">rawG: (${last.gyroDevice.x.toFixed(0)}, ${last.gyroDevice.y.toFixed(0)}, ${last.gyroDevice.z.toFixed(0)})</div>
        <div class="debug-stat">grav: (${last.gravityDevice.x.toFixed(1)}, ${last.gravityDevice.y.toFixed(1)}, ${last.gravityDevice.z.toFixed(1)})</div>
        <div class="debug-stat">ok: L=${avail.hasLinearAccel ? 1 : 0} G=${avail.hasGravity ? 1 : 0} Gy=${avail.hasGyro ? 1 : 0} Or=${avail.hasOrientation ? 1 : 0}</div>
      `;
    } else {
      this.statsEl.innerHTML = `<div class="debug-stat">Waiting for DeviceMotion...</div><div class="debug-stat">phase: ${diag.phase}</div>`;
    }
  }
}
