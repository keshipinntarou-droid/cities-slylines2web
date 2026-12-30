// === [MODULE: Rendering] ===
// Cities: Skylines II 準拠カメラコントローラ（WASD/矢印パン・Q/E/中ドラッグ回転・ホイールズーム・右ドラッグチルト/パン・リバインド対応）

import * as THREE from 'three';
import { sampleTerrainHeight, WORLD_HALF } from '../engine/terrain';
import { KeyBindings } from '../engine/types';

export class CameraController {
  public readonly target = new THREE.Vector3(0, 8, 52);
  public yaw = THREE.MathUtils.degToRad(22);
  public pitch = THREE.MathUtils.degToRad(22);
  public distance = 225;

  private targetGoal = new THREE.Vector3(0, 8, 52);
  private yawGoal = THREE.MathUtils.degToRad(22);
  private pitchGoal = THREE.MathUtils.degToRad(22);
  private distanceGoal = 225;

  private keysPressed = new Set<string>();
  private keyBindings: KeyBindings;
  private domElement: HTMLElement;

  private dragMode: 'none' | 'orbit' | 'rightPanTilt' = 'none';
  private lastPointerX = 0;
  private lastPointerY = 0;
  private rightDownX = 0;
  private rightDownY = 0;
  private rightDragged = false;

  public onRightClickCancel?: () => void;
  public onDirty?: () => void;

  private readonly _fwd = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    initialBindings: KeyBindings
  ) {
    this.domElement = domElement;
    this.keyBindings = { ...initialBindings };
    this.bindEvents();
    this.applyTransformImmediate();
  }

  public setKeyBindings(bindings: KeyBindings): void {
    this.keyBindings = { ...bindings };
  }

  public resetView(): void {
    this.targetGoal.set(0, 8, 52);
    this.yawGoal = THREE.MathUtils.degToRad(22);
    this.pitchGoal = THREE.MathUtils.degToRad(22);
    this.distanceGoal = 225;
    this.onDirty?.();
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.domElement.addEventListener('wheel', this.handleWheel, { passive: false });
    this.domElement.addEventListener('contextmenu', this.handleContextMenu);
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (
      document.activeElement &&
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
    ) {
      return;
    }
    this.keysPressed.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysPressed.delete(e.code);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    if (e.button === 1) {
      e.preventDefault();
      this.dragMode = 'orbit';
    } else if (e.button === 2) {
      this.dragMode = 'rightPanTilt';
      this.rightDownX = e.clientX;
      this.rightDownY = e.clientY;
      this.rightDragged = false;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.dragMode === 'none') return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    if (this.dragMode === 'orbit') {
      this.yawGoal -= dx * 0.0055;
      this.pitchGoal = THREE.MathUtils.clamp(
        this.pitchGoal + dy * 0.0045,
        THREE.MathUtils.degToRad(14),
        THREE.MathUtils.degToRad(84)
      );
      this.onDirty?.();
    } else if (this.dragMode === 'rightPanTilt') {
      if (Math.hypot(e.clientX - this.rightDownX, e.clientY - this.rightDownY) > 5) {
        this.rightDragged = true;
      }
      if (this.rightDragged) {
        // 右ドラッグ：上下でチルト、横またはShift+ドラッグでパン
        if (e.shiftKey) {
          this.panByPixels(dx, dy);
        } else {
          this.panByPixels(dx * 0.65, 0);
          this.pitchGoal = THREE.MathUtils.clamp(
            this.pitchGoal + dy * 0.0045,
            THREE.MathUtils.degToRad(14),
            THREE.MathUtils.degToRad(84)
          );
        }
        this.onDirty?.();
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 2 && this.dragMode === 'rightPanTilt') {
      if (!this.rightDragged) {
        this.onRightClickCancel?.();
      }
      this.dragMode = 'none';
    } else if (e.button === 1 && this.dragMode === 'orbit') {
      this.dragMode = 'none';
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const factor = 1 + Math.sign(e.deltaY) * Math.min(0.25, Math.abs(e.deltaY) * 0.0012);
    this.distanceGoal = THREE.MathUtils.clamp(this.distanceGoal * factor, 24, 520);
    this.onDirty?.();
  };

  private panByPixels(dx: number, dy: number): void {
    const scale = this.distance * 0.0018;
    const sinY = Math.sin(this.yawGoal);
    const cosY = Math.cos(this.yawGoal);
    this._right.set(cosY, 0, -sinY);
    this._fwd.set(-sinY, 0, -cosY);
    this.targetGoal.addScaledVector(this._right, -dx * scale);
    this.targetGoal.addScaledVector(this._fwd, dy * scale);
    this.clampTarget();
  }

  private clampTarget(): void {
    const limit = WORLD_HALF - 120;
    this.targetGoal.x = THREE.MathUtils.clamp(this.targetGoal.x, -limit, limit);
    this.targetGoal.z = THREE.MathUtils.clamp(this.targetGoal.z, -limit, limit);
    this.targetGoal.y = Math.max(0, sampleTerrainHeight(this.targetGoal.x, this.targetGoal.z));
  }

  public update(delta: number): boolean {
    const kb = this.keyBindings;
    const moveSpeed = Math.max(45, this.distance * 0.72) * delta;
    let moved = false;

    const sinY = Math.sin(this.yawGoal);
    const cosY = Math.cos(this.yawGoal);
    this._fwd.set(-sinY, 0, -cosY);
    this._right.set(cosY, 0, -sinY);

    if (this.keysPressed.has(kb.panForward) || this.keysPressed.has('ArrowUp')) {
      this.targetGoal.addScaledVector(this._fwd, moveSpeed);
      moved = true;
    }
    if (this.keysPressed.has(kb.panBackward) || this.keysPressed.has('ArrowDown')) {
      this.targetGoal.addScaledVector(this._fwd, -moveSpeed);
      moved = true;
    }
    if (this.keysPressed.has(kb.panLeft) || this.keysPressed.has('ArrowLeft')) {
      this.targetGoal.addScaledVector(this._right, -moveSpeed);
      moved = true;
    }
    if (this.keysPressed.has(kb.panRight) || this.keysPressed.has('ArrowRight')) {
      this.targetGoal.addScaledVector(this._right, moveSpeed);
      moved = true;
    }
    if (this.keysPressed.has(kb.rotateLeft)) {
      this.yawGoal += 1.65 * delta;
      moved = true;
    }
    if (this.keysPressed.has(kb.rotateRight)) {
      this.yawGoal -= 1.65 * delta;
      moved = true;
    }

    if (moved) this.clampTarget();

    // 指数ダンピングで滑らかに追従
    const lambda = 11;
    this.target.x = THREE.MathUtils.damp(this.target.x, this.targetGoal.x, lambda, delta);
    this.target.y = THREE.MathUtils.damp(this.target.y, this.targetGoal.y, lambda, delta);
    this.target.z = THREE.MathUtils.damp(this.target.z, this.targetGoal.z, lambda, delta);
    this.yaw = THREE.MathUtils.damp(this.yaw, this.yawGoal, lambda, delta);
    this.pitch = THREE.MathUtils.damp(this.pitch, this.pitchGoal, lambda, delta);
    this.distance = THREE.MathUtils.damp(this.distance, this.distanceGoal, lambda, delta);

    this.applyTransformImmediate();

    const activeDelta =
      Math.abs(this.target.x - this.targetGoal.x) +
      Math.abs(this.target.z - this.targetGoal.z) +
      Math.abs(this.yaw - this.yawGoal) +
      Math.abs(this.pitch - this.pitchGoal) +
      Math.abs(this.distance - this.distanceGoal);
    return moved || activeDelta > 0.02;
  }

  private applyTransformImmediate(): void {
    const horiz = Math.cos(this.pitch) * this.distance;
    const vert = Math.sin(this.pitch) * this.distance;
    const cx = this.target.x + Math.sin(this.yaw) * horiz;
    const cz = this.target.z + Math.cos(this.yaw) * horiz;
    const groundClearance = Math.max(2, sampleTerrainHeight(cx, cz) + 6);
    const cy = Math.max(groundClearance, this.target.y + vert);

    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(this.target);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.domElement.removeEventListener('wheel', this.handleWheel);
    this.domElement.removeEventListener('contextmenu', this.handleContextMenu);
  }
}
