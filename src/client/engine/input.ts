// Keyboard, mouse (pointer lock), gamepad and touch input with per-frame edge detection.

export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private mdx = 0;
  private mdy = 0;
  private wheel = 0;
  enabled = true;
  locked = false;
  sens = 1;
  invertY = false;
  private pad: Gamepad | null = null;
  private padPrev: boolean[] = [];
  touchMove = { x: 0, y: 0 };
  private touchLook = { x: 0, y: 0 };
  isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (this.isTyping(e)) return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
    canvas.addEventListener('mousedown', (e) => {
      const code = `Mouse${e.button}`;
      this.pressed.add(code);
      this.down.add(code);
    });
    window.addEventListener('mouseup', (e) => this.down.delete(`Mouse${e.button}`));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (this.locked || this.down.has('Mouse2')) {
        this.mdx += e.movementX;
        this.mdy += e.movementY;
      }
    });
    canvas.addEventListener('wheel', (e) => (this.wheel += Math.sign(e.deltaY)), { passive: true });
    document.addEventListener('pointerlockchange', () => (this.locked = document.pointerLockElement === canvas));
  }

  private isTyping(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }

  requestLock(): void {
    if (this.isTouch || this.locked) return;
    try {
      const r = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => {});
    } catch {
      /* pointer lock not allowed here */
    }
  }
  exitLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Held down (gameplay input; false while typing/menus). */
  held(code: string): boolean {
    return this.enabled && this.down.has(code);
  }
  /** Pressed this frame (gameplay input). */
  hit(code: string): boolean {
    return this.enabled && this.pressed.has(code);
  }
  /** Pressed this frame regardless of `enabled` (UI hotkeys). */
  hitAny(code: string): boolean {
    return this.pressed.has(code);
  }
  heldAny(code: string): boolean {
    return this.down.has(code);
  }

  pollGamepad(): void {
    const pads = navigator.getGamepads?.() || [];
    this.pad = null;
    for (const p of pads)
      if (p && p.connected) {
        this.pad = p;
        break;
      }
    if (!this.pad) return;
    const b = this.pad.buttons.map((x) => x.pressed);
    const map: Record<number, string> = { 0: 'Space', 1: 'ShiftLeft', 2: 'KeyE', 3: 'KeyR', 9: 'Escape', 8: 'Tab', 12: 'Digit1', 13: 'Digit2', 14: 'Digit3', 15: 'Digit4' };
    for (const [i, code] of Object.entries(map)) {
      const idx = Number(i);
      if (b[idx] && !this.padPrev[idx]) this.pressed.add(code);
      if (b[idx]) this.down.add(code);
      else if (this.padPrev[idx]) this.down.delete(code);
    }
    this.padPrev = b;
  }

  /** Movement vector: x = right, y = forward. */
  move(): { x: number; y: number } {
    if (!this.enabled) return { x: 0, y: 0 };
    let x = 0, y = 0;
    if (this.down.has('KeyW') || this.down.has('ArrowUp')) y += 1;
    if (this.down.has('KeyS') || this.down.has('ArrowDown')) y -= 1;
    if (this.down.has('KeyD') || this.down.has('ArrowRight')) x += 1;
    if (this.down.has('KeyA') || this.down.has('ArrowLeft')) x -= 1;
    if (this.pad) {
      const ax = this.pad.axes[0] || 0, ay = this.pad.axes[1] || 0;
      if (Math.hypot(ax, ay) > 0.18) {
        x += ax;
        y -= ay;
      }
    }
    x += this.touchMove.x;
    y += this.touchMove.y;
    const l = Math.hypot(x, y);
    return l > 1 ? { x: x / l, y: y / l } : { x, y };
  }

  look(): { dx: number; dy: number } {
    let dx = this.mdx * 0.0026 * this.sens, dy = this.mdy * 0.0022 * this.sens;
    if (this.pad) {
      const rx = this.pad.axes[2] || 0, ry = this.pad.axes[3] || 0;
      if (Math.abs(rx) > 0.15) dx += rx * 0.05 * this.sens;
      if (Math.abs(ry) > 0.15) dy += ry * 0.035 * this.sens;
    }
    dx += this.touchLook.x;
    dy += this.touchLook.y;
    if (this.invertY) dy = -dy;
    return { dx, dy };
  }

  wheelDelta(): number {
    return this.wheel;
  }

  endFrame(): void {
    this.pressed.clear();
    this.mdx = 0;
    this.mdy = 0;
    this.wheel = 0;
    this.touchLook.x = 0;
    this.touchLook.y = 0;
  }

  /** Virtual joystick + buttons for touch devices. */
  mountTouch(root: HTMLElement): void {
    if (!this.isTouch) return;
    const wrap = document.createElement('div');
    wrap.className = 'touch';
    const stick = document.createElement('div');
    stick.className = 'stick';
    const knob = document.createElement('div');
    knob.className = 'knob';
    stick.appendChild(knob);
    wrap.appendChild(stick);
    let sid: number | null = null;
    const setStick = (t: Touch) => {
      const r = stick.getBoundingClientRect();
      let x = (t.clientX - (r.left + r.width / 2)) / (r.width / 2);
      let y = (t.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const l = Math.hypot(x, y);
      if (l > 1) {
        x /= l;
        y /= l;
      }
      this.touchMove.x = x;
      this.touchMove.y = -y;
      knob.style.transform = `translate(${x * 45}px, ${y * 45}px)`;
    };
    stick.addEventListener('touchstart', (e) => {
      sid = e.changedTouches[0].identifier;
      setStick(e.changedTouches[0]);
      e.preventDefault();
    });
    stick.addEventListener('touchmove', (e) => {
      for (const t of Array.from(e.changedTouches)) if (t.identifier === sid) setStick(t);
      e.preventDefault();
    });
    const endStick = () => {
      sid = null;
      this.touchMove.x = 0;
      this.touchMove.y = 0;
      knob.style.transform = '';
    };
    stick.addEventListener('touchend', endStick);
    stick.addEventListener('touchcancel', endStick);
    const btn = (label: string, code: string, right: number, bottom: number) => {
      const b = document.createElement('div');
      b.className = 'tbtn';
      b.textContent = label;
      b.style.right = `${right}px`;
      b.style.bottom = `${bottom}px`;
      b.addEventListener('touchstart', (e) => {
        this.pressed.add(code);
        this.down.add(code);
        e.preventDefault();
      });
      b.addEventListener('touchend', () => this.down.delete(code));
      wrap.appendChild(b);
    };
    btn('ПРЫЖОК', 'Space', 30, 40);
    btn('РЫВОК', 'ShiftLeft', 120, 30);
    btn('ТОЛЧОК', 'KeyE', 40, 130);
    btn('ОСОБОЕ', 'KeyR', 130, 120);
    let lid: number | null = null, lx = 0, ly = 0;
    this.canvas.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      if (t.clientX > window.innerWidth * 0.4) {
        lid = t.identifier;
        lx = t.clientX;
        ly = t.clientY;
      }
    });
    this.canvas.addEventListener('touchmove', (e) => {
      for (const t of Array.from(e.changedTouches))
        if (t.identifier === lid) {
          this.touchLook.x += (t.clientX - lx) * 0.006;
          this.touchLook.y += (t.clientY - ly) * 0.005;
          lx = t.clientX;
          ly = t.clientY;
        }
    });
    this.canvas.addEventListener('touchend', () => (lid = null));
    root.appendChild(wrap);
  }
}
