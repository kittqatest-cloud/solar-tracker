// Camera for missions: circles a moving point in that point's own frame (x forward, y up from the
// planet), so the horizon stays level wherever on the globe the action is. One finger or the mouse
// turns, a wheel or a pinch zooms; the suggested distance keeps changing underneath the user's zoom.
import * as THREE from "three";

export class MissionCamera {
  active = false;
  private yaw = 0;
  private pitch = 0;
  private zoom = 1;
  private velYaw = 0;
  private velPitch = 0;
  private min = -1.3;
  private pointers = new Map<number, { x: number; y: number }>();
  private spread = 0;

  constructor(private camera: THREE.PerspectiveCamera, el: HTMLElement) {
    el.addEventListener("pointerdown", (e) => {
      if (!this.active) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
      this.spread = this.gap();
    });
    el.addEventListener("pointermove", (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!this.active || !p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (this.pointers.size === 1) {
        const k = (2 * Math.PI) / el.clientHeight;
        this.velYaw = -dx * k;
        this.velPitch = dy * k;
        this.yaw += this.velYaw;
        this.tilt(this.velPitch);
      } else {
        const now = this.gap();
        if (this.spread > 0 && now > 0) this.zoomBy(this.spread / now);
        this.spread = now;
      }
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.spread = this.gap();
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", (e) => {
      if (this.active) this.zoomBy(Math.exp(Math.sign(e.deltaY) * Math.min(0.25, Math.abs(e.deltaY) / 500)));
    }, { passive: true });
  }

  /** Take over: yaw 0 looks from behind (-x), positive turns toward +z; pitch up from the horizon. */
  start(yaw: number, pitch: number, minPitch = -1.3): void {
    this.active = true;
    this.yaw = yaw;
    this.pitch = pitch;
    this.min = minPitch;
    this.zoom = 1;
    this.velYaw = this.velPitch = 0;
    this.pointers.clear();
  }

  stop(): void {
    this.active = false;
    this.pointers.clear();
    this.camera.up.set(0, 1, 0);
  }

  private tilt(d: number): void {
    this.pitch = Math.min(1.45, Math.max(this.min, this.pitch + d));
  }
  private zoomBy(k: number): void {
    this.zoom = Math.min(30, Math.max(0.25, this.zoom * k));
  }
  private gap(): number {
    const [a, b] = [...this.pointers.values()];
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  place(look: THREE.Vector3, frame: THREE.Quaternion, dist: number): void {
    if (this.pointers.size === 0) { // a flick glides to a stop
      this.yaw += this.velYaw *= 0.92;
      this.tilt((this.velPitch *= 0.92));
    }
    const c = Math.cos(this.pitch);
    const off = new THREE.Vector3(-Math.cos(this.yaw) * c, Math.sin(this.pitch), Math.sin(this.yaw) * c).applyQuaternion(frame);
    this.camera.position.copy(look).addScaledVector(off, dist * this.zoom);
    this.camera.up.set(0, 1, 0).applyQuaternion(frame);
    this.camera.lookAt(look);
  }
}
