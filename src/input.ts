export interface Buttons {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  punch: boolean;
  kick: boolean;
  jump: boolean;
  item: boolean;
  block: boolean;
  plane: boolean;
  start: boolean;
  help: boolean;
}

const empty = (): Buttons => ({
  left: false,
  right: false,
  up: false,
  down: false,
  punch: false,
  kick: false,
  jump: false,
  item: false,
  block: false,
  plane: false,
  start: false,
  help: false,
});

export class Input {
  held = empty();
  pressed = empty();
  private prev = empty();
  private keys = new Set<string>();

  constructor() {
    window.addEventListener("keydown", (e) => {
      this.keys.add(e.code);
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.keys.clear());
  }

  poll(): void {
    const next = empty();
    const k = this.keys;
    next.left = k.has("ArrowLeft") || k.has("KeyA");
    next.right = k.has("ArrowRight") || k.has("KeyD");
    next.up = k.has("ArrowUp") || k.has("KeyW");
    next.down = k.has("ArrowDown") || k.has("KeyS");
    next.punch = k.has("KeyJ") || k.has("KeyZ");
    next.kick = k.has("KeyK") || k.has("KeyX");
    next.jump = k.has("KeyL") || k.has("KeyC") || k.has("Space");
    next.item = k.has("KeyU") || k.has("ShiftLeft");
    next.block = k.has("KeyI") || k.has("KeyQ");
    next.plane = k.has("KeyO") || k.has("KeyE");
    next.start = k.has("Enter") || k.has("NumpadEnter");
    next.help = k.has("KeyH") || k.has("F1");

    const pad = navigator.getGamepads?.()[0];
    if (pad) {
      const ax = pad.axes[0] ?? 0;
      const ay = pad.axes[1] ?? 0;
      next.left ||= ax < -0.4 || !!pad.buttons[14]?.pressed;
      next.right ||= ax > 0.4 || !!pad.buttons[15]?.pressed;
      next.up ||= ay < -0.4 || !!pad.buttons[12]?.pressed;
      next.down ||= ay > 0.4 || !!pad.buttons[13]?.pressed;
      next.punch ||= !!pad.buttons[0]?.pressed; // A / Cross-like
      next.kick ||= !!pad.buttons[2]?.pressed || !!pad.buttons[1]?.pressed;
      next.jump ||= !!pad.buttons[1]?.pressed || !!pad.buttons[3]?.pressed;
      next.block ||= !!pad.buttons[4]?.pressed;
      next.item ||= !!pad.buttons[5]?.pressed;
      next.plane ||= !!pad.buttons[7]?.pressed || !!pad.buttons[6]?.pressed;
      next.start ||= !!pad.buttons[9]?.pressed;
    }

    this.pressed = empty();
    (Object.keys(next) as Array<keyof Buttons>).forEach((key) => {
      this.pressed[key] = next[key] && !this.prev[key];
    });
    this.held = next;
    this.prev = { ...next };
  }
}
