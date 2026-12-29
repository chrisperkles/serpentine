import * as THREE from 'three';
import { lanePoint } from '../geo/lane.ts';
import { type Route, type RoutePoint } from '../geo/route.ts';

export type CameraMode = 'chase' | 'drone' | 'side' | 'first' | 'cinematic';
export const CAMERA_MODES: { id: CameraMode; label: string; key: string }[] = [
  { id: 'chase', label: 'Chase', key: '1' },
  { id: 'drone', label: 'Drone', key: '2' },
  { id: 'side', label: 'Moto', key: '3' },
  { id: 'first', label: 'Rider', key: '4' },
  { id: 'cinematic', label: 'Cinematic', key: '5' },
];

type Shot = 'chase' | 'drone' | 'side' | 'first' | 'heli' | 'ahead';
const CINE: Shot[] = ['chase', 'heli', 'side', 'drone', 'ahead'];

const tmp: Partial<RoutePoint> = {};

export class CameraRig {
  mode: CameraMode = 'chase';
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private init = false;
  private cineT = 0;
  private cineIdx = 0;
  private heliA = 0;
  private wasTunnelShot = false;

  snap() {
    this.init = false;
  }

  update(
    cam: THREE.PerspectiveCamera,
    dt: number,
    route: Route,
    s: number,
    dir: 1 | -1,
    lateral: number,
    heightAt: (x: number, z: number) => number,
    inTunnel = false,
  ) {
    let shot: Shot = this.mode === 'cinematic' ? CINE[this.cineIdx] : this.mode;
    // inside a tunnel only the cameras that stay in the bore make sense
    const tunnelShot = inTunnel && shot !== 'chase' && shot !== 'first';
    if (tunnelShot) shot = 'chase';
    if (tunnelShot !== this.wasTunnelShot) this.init = false;
    this.wasTunnelShot = tunnelShot;
    if (this.mode === 'cinematic') {
      this.cineT += dt;
      if (this.cineT > 13) {
        this.cineT = 0;
        this.cineIdx = (this.cineIdx + 1) % CINE.length;
        shot = CINE[this.cineIdx];
        this.init = false;
        this.heliA = Math.random() * Math.PI * 2;
      }
    }
    // `extra`: metres to the right of the bike
    const at = (ds: number, extra = 0) => {
      const p = lanePoint(route, s + ds * dir, dir, lateral, tmp);
      const h = p.heading;
      return {
        x: p.x + Math.cos(h) * extra,
        y: p.ele,
        z: p.z + Math.sin(h) * extra,
        fx: Math.sin(h),
        fz: -Math.cos(h),
        rx: Math.cos(h),
        rz: Math.sin(h),
      };
    };
    const r = at(0);
    const wantPos = new THREE.Vector3();
    const wantLook = new THREE.Vector3();
    let posK = 3.2;
    let lookK = 6;
    switch (shot) {
      case 'chase': {
        // Keep the rider framed on a climb, and leave room to see through the next switchback.
        const climb = route.category === 'climb';
        const b = at(climb ? -5.55 : -5.15);
        // an upright phone sees little to the sides: look closer to the bike, or a hairpin hides it
        const ahead = at(cam.aspect < 1 ? 1 : 4);
        wantPos.set(b.x, b.y + (climb ? 2.04 : 1.92), b.z);
        if (route.id === 'central-park') wantLook.set(r.x + r.fx * 4, r.y + 1.05, r.z + r.fz * 4);
        else wantLook.set(ahead.x, ahead.y + 1.05, ahead.z);
        break;
      }
      case 'drone': {
        // Leave room above the canopy for Midtown while keeping the bike in the lower third.
        const skyline = route.category === 'city';
        const b = at(skyline ? -56 : -42, skyline ? 3 : 6);
        wantPos.set(b.x, b.y + (skyline ? 28 : 30), b.z);
        const f = at(22);
        wantLook.set(f.x, f.y + (skyline ? 13 : 0), f.z);
        posK = 1.4;
        lookK = 2.5;
        break;
      }
      case 'side': {
        wantPos.set(r.x + r.rx * 4.2 + r.fx * 2.5, r.y + 1.25, r.z + r.rz * 4.2 + r.fz * 2.5);
        wantLook.set(r.x, r.y + 0.95, r.z);
        posK = 5;
        break;
      }
      case 'first': {
        const f = at(26);
        wantPos.set(r.x + r.fx * 0.3, r.y + 1.62, r.z + r.fz * 0.3);
        wantLook.set(f.x, f.y + 1.3, f.z);
        posK = 30;
        lookK = 5;
        break;
      }
      case 'ahead': {
        const f = at(9);
        wantPos.set(f.x - f.rx * 1.2, f.y + 1.1, f.z - f.rz * 1.2);
        wantLook.set(r.x, r.y + 1.0, r.z);
        posK = 4;
        break;
      }
      case 'heli': {
        this.heliA += dt * 0.09;
        wantPos.set(r.x + Math.cos(this.heliA) * 38, r.y + 16, r.z + Math.sin(this.heliA) * 38);
        wantLook.set(r.x, r.y + 1, r.z);
        posK = 2;
        lookK = 4;
        break;
      }
    }
    const ground = heightAt(wantPos.x, wantPos.z);
    // The floor is the rendered ground (road cut included). Raw DEM beside a cliff, a hillside or a tile that is still
    // coarse stands metres above the road under the camera and used to lift the chase view into a top-down shot of
    // the rider (Rio), so behind the rider the floor may raise the camera by a metre or so, never more.
    if (Number.isFinite(ground)) {
      const lift = shot === 'chase' || shot === 'first' ? Math.min(ground + 1.3, wantPos.y + 1.2) : ground + 1.3;
      wantPos.y = Math.max(wantPos.y, lift);
    }
    if (!this.init) {
      this.pos.copy(wantPos);
      this.look.copy(wantLook);
      this.init = true;
    } else {
      this.pos.lerp(wantPos, 1 - Math.exp(-dt * posK));
      this.look.lerp(wantLook, 1 - Math.exp(-dt * lookK));
    }
    const zoom = shot === 'drone' && route.category === 'city' ? 0.76 : 1;
    if (cam.zoom !== zoom) {
      cam.zoom = zoom;
      cam.updateProjectionMatrix();
    }
    cam.position.copy(this.pos);
    cam.lookAt(this.look);
  }
}
