/**
 * Chooses which of the screen's refreshes to draw, so that a frame rate limit is met on average on any screen. Counting
 * from the last frame instead loses the rest of every wait: 60 fps came out as 48 at 144 Hz and as 37.5 at 75 Hz.
 */
export class FrameLimit {
  private refresh = -Infinity;
  /** The screen's refresh interval: the shortest one seen lately. */
  private tick = Infinity;
  /** When the last frame was due: never later than it was drawn. */
  private beat = -Infinity;

  /** At a refresh (ms): is it time to draw the next frame? */
  due(now: number, fps: number): boolean {
    this.tick = Math.min(this.tick + 0.05, now - this.refresh);
    this.refresh = now;
    const late = now - this.beat - 1000 / fps;
    // 2 ms of slack so a 60 fps cap on a 120 Hz display renders every second frame, not every third
    if (late < -2) return false;
    // Late by less than a refresh is the screen's own step, and the next frame comes that much sooner. Later than that the
    // computer was busy: hurrying the next frame would only make it late too. The 2 % let go of each time stop a screen
    // at 119.88 Hz from drifting into an extra frame every few seconds.
    this.beat = late > 0 && late < this.tick - 1 ? now - late * 0.98 : now;
    return true;
  }
}
