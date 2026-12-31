// The ride's buttons for a rider with no keyboard: a row under the HUD, in the place of the key hints.
// Only what can do something right now is shown, and while riding the row leaves after a few seconds. A tap brings it back.

import { useEffect, useState, type ReactNode } from 'react';
import type { LiveState } from '../sim/session.ts';
import type { RideActions } from './rideActions.ts';

// U+FE0E asks for the plain glyph: iOS draws these two as blue emoji otherwise
const STEER_LEFT = '◀\uFE0E';
const STEER_RIGHT = '▶\uFE0E';

/** Seconds without a touch until the buttons leave the picture. */
const STAY = 5;

function useShown(riding: boolean): boolean {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    setShown(true);
    if (!riding) return;
    let timer = 0, soon = 0;
    const stay = () => {
      setShown(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setShown(false), STAY * 1000);
    };
    // iOS sends the click after the finger is up: the buttons come later, so that the same tap can't press one
    const touched = () => {
      clearTimeout(soon);
      soon = window.setTimeout(stay, 80);
    };
    stay();
    window.addEventListener('pointerup', touched);
    window.addEventListener('focusin', stay);
    return () => {
      clearTimeout(timer);
      clearTimeout(soon);
      window.removeEventListener('pointerup', touched);
      window.removeEventListener('focusin', stay);
    };
  }, [riding]);
  return shown;
}

export function TouchControls({
  actions,
  status,
  camera,
  gears,
  holding,
  slope,
  workout,
  erg,
  simulator,
  group,
  onDevices,
}: {
  actions: RideActions;
  status: LiveState['status'];
  camera: string;
  /** Virtual gears are in play. */
  gears: boolean;
  /** Hold watts: the shifters move the target. */
  holding: boolean;
  /** ERG is off, so difficulty matters. Not the trainer's momentary mode: the row must not reshuffle on a pause. */
  slope: boolean;
  /** A workout with intervals left. */
  workout: boolean;
  /** ERG on or off, null where there is no target to hold. */
  erg: boolean | null;
  simulator: boolean;
  group: boolean;
  onDevices: () => void;
}) {
  const shown = useShown(status === 'riding');
  if (!shown) return <p className="touch-hint">Tap for the buttons</p>;
  return (
    <div className="touch-controls">
      <Button className="main" onClick={actions.startPause}>
        {status === 'ready' ? 'Start' : status === 'paused' ? 'Continue' : 'Pause'}
      </Button>
      {(gears || holding || workout) && (
        <Pair label={holding ? '10 W' : workout && erg ? 'Effort' : 'Gear'} down={() => actions.shift(-1)} up={() => actions.shift(1)} />
      )}
      {slope && <Pair label="Difficulty" down={() => actions.difficulty(-1)} up={() => actions.difficulty(1)} />}
      {erg !== null && <Button onClick={actions.toggleErg}>{erg ? 'ERG on' : 'ERG off'}</Button>}
      {workout && <Button onClick={actions.skipInterval}>Skip</Button>}
      {simulator && <Pair label="Sim watts" down={() => actions.nudgeWatts(-10)} up={() => actions.nudgeWatts(10)} />}
      <span className="touch-pair steer">
        <Button label="Steer left" onClick={() => actions.steer(-1)}>
          {STEER_LEFT}
        </Button>
        <Button label="Steer right" onClick={() => actions.steer(1)}>
          {STEER_RIGHT}
        </Button>
      </span>
      <Button className="camera" label="Change camera" onClick={() => actions.cycleCamera(1)}>
        <small>Camera</small>
        {camera}
      </Button>
      {group && <Button onClick={actions.rideOn}>Ride on</Button>}
      <span className="touch-pair leave">
        <Button className="quiet" onClick={onDevices}>
          Devices
        </Button>
        <Button className="quiet" onClick={actions.toggleHud}>
          Hide HUD
        </Button>
        <Button className="quiet" onClick={actions.toggleEnd}>
          End ride
        </Button>
      </span>
    </div>
  );
}

function Button({ children, onClick, className, label }: { children: ReactNode; onClick: () => void; className?: string; label?: string }) {
  return (
    <button type="button" className={`touch-btn${className ? ` ${className}` : ''}`} aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}

function Pair({ label, down, up }: { label: string; down: () => void; up: () => void }) {
  return (
    <span className="touch-pair">
      <Button label={`${label} down`} onClick={down}>
        −
      </Button>
      <span className="touch-label">{label}</span>
      <Button label={`${label} up`} onClick={up}>
        +
      </Button>
    </span>
  );
}
