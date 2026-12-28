// What a rider can do mid-ride, whatever they do it with: keys, Zwift Ride buttons (Hud.tsx) or the
// on-screen buttons (TouchControls.tsx).

import type { RideAudio } from '../audio/RideAudio.ts';
import { hub } from '../devices/index.ts';
import { CAMERA_MODES, type CameraMode } from '../engine/CameraRig.ts';
import type { Engine } from '../engine/Engine.ts';
import type { RideSession } from '../sim/session.ts';

export function createRideActions({
  session,
  engine,
  audio,
  begin,
  rideOn,
  toggleHud,
  toggleEnd,
  cameraChanged,
}: {
  session: RideSession;
  engine: Engine;
  audio: RideAudio;
  /** Start before the ride runs (App: group-aware). */
  begin: () => void;
  rideOn: () => void;
  toggleHud: () => void;
  /** Ask whether to end the ride, or take the question back. */
  toggleEnd: () => void;
  cameraChanged: () => void;
}) {
  const setCamera = (m: CameraMode) => {
    engine.setCameraMode(m);
    cameraChanged();
  };
  return {
    rideOn,
    toggleHud,
    toggleEnd,
    setCamera,
    startPause() {
      if (session.state.status === 'ready') begin();
      else session.togglePause();
    },
    cycleCamera(dir: 1 | -1) {
      const i = CAMERA_MODES.findIndex((m) => m.id === engine.rig.mode);
      setCamera(CAMERA_MODES[(i + dir + CAMERA_MODES.length) % CAMERA_MODES.length]!.id);
    },
    steer(dir: 1 | -1) {
      engine.steer(dir * 1.3);
    },
    shift(dir: 1 | -1) {
      if (session.shift(dir) === 'limit') audio.shiftLimit();
      else audio.shift(dir);
      hub.vibrateController();
    },
    difficulty(dir: 1 | -1) {
      session.setDifficulty(session.settings.difficulty + dir * 0.1);
    },
    toggleErg() {
      session.toggleErg();
    },
    skipInterval() {
      session.skipInterval();
    },
    nudgeWatts(delta: number) {
      hub.simulator.nudge(delta);
    },
  };
}

export type RideActions = ReturnType<typeof createRideActions>;
