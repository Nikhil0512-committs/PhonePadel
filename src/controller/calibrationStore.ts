import { GAME_CONFIG } from '../shared/config.js';
import { validateCalibration } from '../shared/protocol.js';
import type { CalibrationData } from '../shared/types.js';

export function loadSavedCalibration(): CalibrationData | null {
  try {
    const raw=localStorage.getItem(GAME_CONFIG.calibration.storageKey);
    if(!raw) return null;
    const data:unknown=JSON.parse(raw);
    if(!validateCalibration(data) || data.version!==GAME_CONFIG.calibration.version ||
      (data.practiceCount!==0 && data.practiceCount<GAME_CONFIG.swingDetection.practiceSwingsRequired) ||
      (data.screenAngleDeg!==undefined && !Number.isFinite(data.screenAngleDeg))) return null;
    return data;
  } catch { return null; }
}

export function saveCalibration(cal: CalibrationData) {
  try {
    localStorage.setItem(GAME_CONFIG.calibration.storageKey,JSON.stringify(cal));
    return true;
  } catch { return false; }
}
