import {
  framePath,
  imageSize,
  loadImage,
  loadManifest,
  panelBox,
  peekImage,
  preloadCore,
  type FrameImage,
  type AssetManifest,
  type GraphicsMode,
} from "./assets";
import { AudioEngine, SFX } from "./audio";
import { ANIM, HUD_H, ITEM_FRAME, PHYS, VIEW_H, VIEW_W, type ItemId } from "./const";
import type { Input } from "./input";

type Scene =
  | "boot"
  | "sega"
  | "sti"
  | "title"
  | "options"
  | "animated_intro"
  | "episode_card"
  | "opening_cutscene"
  | "play"
  | "panel_vault"
  | "gameover"
  | "victory";

type EnemyKind = "mutant" | "strigil" | "gravis";
type Dir = "left" | "right" | "up" | "down";
type AttackKind = "punch1" | "punch2" | "punch3" | "kick" | "lowKick" | "jumpKick" | "uppercut" | "sweep" | "ram" | "plane";

interface Actor {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  hurt: number;
}

interface Player extends Actor {
  onGround: boolean;
  crouch: boolean;
  blocking: boolean;
  attack: AttackKind | null;
  attackT: number;
  combo: number;
  comboT: number;
  invuln: number;
  anim: number;
  animT: number;
  run: boolean;
  lastDir: number;
  lastDirT: number;
  down: number;
}

interface Enemy extends Actor {
  kind: EnemyKind;
  state: "walk" | "attack" | "hurt" | "fall" | "dead";
  think: number;
  anim: number;
  animT: number;
  hitstun: number;
}

interface Prop {
  x: number;
  y: number;
  kind: "crate" | "barrel";
  hp: number;
  broken: boolean;
}

interface WorldItem {
  x: number;
  y: number;
  id: ItemId;
  taken: boolean;
}

interface Shot {
  x: number;
  y: number;
  px: number;
  vx: number;
  life: number;
  facing: 1 | -1;
}

interface Spark {
  x: number;
  y: number;
  life: number;
  frame: number;
}

interface Bubble {
  text: string;
  x: number;
  y: number;
  life: number;
}

interface Exit {
  dir: Dir;
  to: number;
}

interface PanelState {
  cleared: boolean;
  enemies: Enemy[];
  props: Prop[];
  items: WorldItem[];
  spawned: boolean;
}

interface Vault {
  dir: Dir;
  to: number;
  t: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  cam0x: number;
  cam0y: number;
  cam1x: number;
  cam1y: number;
}

const INTRO_FRAMES = 13;
const ATTACK_LEN: Record<AttackKind, number> = {
  punch1: 12,
  punch2: 12,
  punch3: 16,
  kick: 16,
  lowKick: 14,
  jumpKick: 18,
  uppercut: 16,
  sweep: 16,
  ram: 18,
  plane: 14,
};

const ATTACK_DMG: Record<AttackKind, number> = {
  punch1: 2,
  punch2: 2,
  punch3: 4,
  kick: 3,
  lowKick: 2,
  jumpKick: 4,
  uppercut: 4,
  sweep: 3,
  ram: 4,
  plane: 3,
};

export class Game {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly input: Input;
  readonly audio = new AudioEngine();
  mode: GraphicsMode = "original";
  fpsLimit = 50;
  manifest!: AssetManifest;
  modernManifest!: AssetManifest;
  scene: Scene = "boot";
  sceneT = 0;
  pageIndex = 0;
  panelIndex = 0;
  panels: PanelState[] = [];
  player!: Player;
  shots: Shot[] = [];
  sparks: Spark[] = [];
  bubble: Bubble | null = null;
  loadError = "";
  hitstop = 0;
  shake = 0;
  menuChoice = 0;
  cutStep = 0;
  handT = 0;
  score = 0;
  vault: Vault | null = null;
  camX = 0;
  camY = 0;
  private modeToken = 0;
  private scale = 3;

  constructor(canvas: HTMLCanvasElement, input: Input) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    this.ctx = ctx;
    this.input = input;
    this.applyRenderScale();
  }

  async boot(): Promise<void> {
    this.manifest = await loadManifest("original");
    this.modernManifest = await loadManifest("modern");
    await preloadCore("original", this.manifest);
    this.resetPlayer();
    this.goto("sega");
    void this.audio.playMusic("audio/music_00.wav");
  }

  async setMode(mode: GraphicsMode): Promise<void> {
    if (this.mode === mode) return;
    const token = ++this.modeToken;
    this.mode = mode;
    this.audio.setMode(mode);
    this.canvas.classList.toggle("modern", mode === "modern");
    this.applyRenderScale();
    this.fpsLimit = mode === "modern" ? 60 : 50;
    const man = mode === "modern" ? this.modernManifest : this.manifest;
    await preloadCore(mode, man);
    if (token !== this.modeToken) return;
    if (this.audio.currentMusic) {
      const track = this.audio.currentMusic;
      this.audio.stopMusic();
      await this.audio.playMusic(track);
    }
  }

  setFps(fps: number): void {
    this.fpsLimit = fps;
  }

  tick(): void {
    this.input.poll();
    const btn = this.input;
    if (btn.pressed.help) document.getElementById("help")?.classList.toggle("hidden");
    this.sceneT += 1;
    if (this.shake > 0) this.shake -= 1;

    if (this.scene === "sega" && (this.sceneT > 80 || btn.pressed.start || btn.pressed.jump)) this.goto("sti");
    else if (this.scene === "sti" && (this.sceneT > 80 || btn.pressed.start || btn.pressed.jump)) this.goto("title");
    else if (this.scene === "title") this.tickTitle(btn);
    else if (this.scene === "options" && (btn.pressed.start || btn.pressed.jump || btn.pressed.punch)) this.goto("title");
    else if (this.scene === "animated_intro") this.tickIntro(btn);
    else if (this.scene === "episode_card" && (this.sceneT > 140 || btn.pressed.start)) this.beginOpening();
    else if (this.scene === "opening_cutscene") this.tickOpening(btn);
    else if (this.scene === "play") this.tickPlay(btn);
    else if (this.scene === "panel_vault") this.tickVault();
    else if ((this.scene === "gameover" || this.scene === "victory") && btn.pressed.start) this.goto("title");
  }

  draw(_alpha: number): void {
    const ctx = this.ctx;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.imageSmoothingEnabled = this.mode === "modern";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    if (this.loadError) {
      ctx.fillStyle = "#fff";
      ctx.font = "8px monospace";
      ctx.fillText(this.loadError.slice(0, 42), 8, 20);
      return;
    }
    if (this.scene === "sega") this.drawScreen("sega.png");
    else if (this.scene === "sti") this.drawScreen("sti.png");
    else if (this.scene === "title") this.drawTitle();
    else if (this.scene === "options") this.drawScreen("menu_options.png");
    else if (this.scene === "animated_intro") this.drawIntro();
    else if (this.scene === "episode_card") this.drawScreen("episode1.png");
    else if (this.scene === "opening_cutscene" || this.scene === "play" || this.scene === "panel_vault") this.drawPlay();
    else if (this.scene === "gameover" || this.scene === "victory") this.drawEnd();
    else this.drawScreen("sega.png");
  }

  private tickTitle(btn: Input): void {
    if (btn.pressed.up || btn.pressed.down) {
      this.menuChoice = this.menuChoice === 0 ? 1 : 0;
      void this.audio.playSample(SFX.menu, 0.5);
    }
    if (btn.pressed.start || btn.pressed.jump || btn.pressed.punch) {
      void this.audio.playSample(SFX.menu, 0.7);
      if (this.menuChoice === 1) this.goto("options");
      else this.goto("animated_intro");
    }
  }

  private tickIntro(btn: Input): void {
    if (btn.pressed.start || btn.pressed.jump) {
      this.goto("episode_card");
      return;
    }
    if (this.sceneT > INTRO_FRAMES * 28) this.goto("episode_card");
  }

  private beginOpening(): void {
    this.pageIndex = 0;
    this.panelIndex = 0;
    this.buildPage();
    this.resetPlayer();
    this.player.x = 70;
    this.player.y = this.floorY();
    this.cutStep = 0;
    this.handT = 0;
    this.goto("opening_cutscene");
    void this.audio.playMusic("audio/music_01.wav");
  }

  private tickOpening(btn: Input): void {
    if (btn.pressed.start) {
      this.finishOpening();
      return;
    }
    const t = this.sceneT;
    if (this.cutStep === 0 && t > 36) {
      this.cutStep = 1;
      this.say("OH, HERE YOU ARE!", 150, 48, 80);
    } else if (this.cutStep === 1 && t > 120) {
      this.cutStep = 2;
      this.say("YOU MUST BE THE CHOSEN ONE...", 150, 48, 90);
    } else if (this.cutStep === 2 && t > 210) {
      this.cutStep = 3;
      this.say("MAN, THIS IS FOR REAL!!!", this.player.x, this.player.y - 62, 80);
    } else if (this.cutStep === 3 && t > 290) {
      this.cutStep = 4;
      this.handT = 0;
      this.bubble = null;
      const panel = this.panels[this.panelIndex];
      if (panel && panel.enemies.length === 0) panel.enemies.push(this.makeEnemy("strigil", 176));
    } else if (this.cutStep === 4) {
      this.handT += 1;
      if (this.handT === 40) void this.audio.playSample(SFX.enemy, 0.7);
      if (this.handT > 90) this.finishOpening();
    }
    if (this.bubble) {
      this.bubble.life -= 1;
      if (this.bubble.life <= 0) this.bubble = null;
    }
  }

  private finishOpening(): void {
    const panel = this.panels[this.panelIndex];
    if (panel && panel.enemies.length === 0) {
      panel.enemies.push(this.makeEnemy("strigil", 176));
    }
    this.bubble = null;
    this.goto("play");
  }

  private tickPlay(btn: ButtonsHolder): void {
    if (this.hitstop > 0) {
      this.hitstop -= 1;
      this.decayFx();
      return;
    }
    this.updatePlayer(btn);
    this.updateEnemies();
    this.updateShots();
    this.decayFx();
    this.tryPickup(btn);
    this.checkExit(btn);
    this.checkPageEnd();
    if (this.player.hp <= 0 && this.player.down <= 0) this.goto("gameover");
  }

  private tickVault(): void {
    const v = this.vault;
    if (!v) {
      this.goto("play");
      return;
    }
    v.t += 1;
    const u = Math.min(1, v.t / 42);
    const ease = u * u * (3 - 2 * u);
    this.player.x = v.fromX + (v.toX - v.fromX) * ease;
    this.player.y = v.fromY + (v.toY - v.fromY) * ease - Math.sin(u * Math.PI) * 18;
    this.camX = v.cam0x + (v.cam1x - v.cam0x) * ease;
    this.camY = v.cam0y + (v.cam1y - v.cam0y) * ease;
    if (v.t >= 42) {
      this.panelIndex = v.to;
      this.player.x = this.entryX(v.dir);
      this.player.y = this.floorY();
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.onGround = true;
      this.vault = null;
      this.frameCamera(true);
      const panel = this.panels[this.panelIndex];
      if (panel && !panel.spawned) this.spawnPanel(this.panelIndex);
      this.goto("play");
    }
  }

  private updatePlayer(btn: ButtonsHolder): void {
    const p = this.player;
    const box = this.box();
    const floor = this.floorY();
    p.px = p.x;
    p.py = p.y;
    if (p.invuln > 0) p.invuln -= 1;
    if (p.hurt > 0) p.hurt -= 1;
    if (p.comboT > 0) p.comboT -= 1;
    else p.combo = 0;
    if (p.down > 0) {
      p.down -= 1;
      p.y = floor;
      return;
    }

    p.crouch = p.onGround && btn.held.down && !p.attack;
    p.blocking = p.onGround && btn.held.block && !p.attack;
    if (btn.pressed.left) this.noteDir(-1);
    if (btn.pressed.right) this.noteDir(1);

    if (!p.attack && btn.pressed.punch) this.startAttack(this.punchKind(btn));
    else if (!p.attack && btn.pressed.kick) this.startAttack(this.kickKind(btn));
    else if (!p.attack && btn.pressed.plane) this.throwPlane();
    else if (!p.attack && btn.pressed.item) this.useItem();

    if (btn.pressed.jump && p.onGround && !p.crouch && !p.attack) {
      p.vy = PHYS.jumpVy;
      p.onGround = false;
      void this.audio.playSample(SFX.jump, 0.45);
    }

    if (p.attack) {
      p.attackT += 1;
      if (p.attackT === 4) this.resolveAttack();
      if (p.attackT >= ATTACK_LEN[p.attack]) p.attack = null;
    }

    let ax = 0;
    if (!p.attack && !p.blocking && !p.crouch) {
      if (btn.held.left) ax -= 1;
      if (btn.held.right) ax += 1;
    } else if (p.crouch && !p.attack) {
      if (btn.held.left) ax -= 0.45;
      if (btn.held.right) ax += 0.45;
    }
    if (ax !== 0) p.facing = ax < 0 ? -1 : 1;
    const speed = p.run ? PHYS.run : p.crouch ? PHYS.crouchWalk : PHYS.walk;
    if (p.onGround) p.vx = ax * speed;
    else p.vx = ax * speed * PHYS.airControl + p.vx * (1 - PHYS.airControl);

    if (p.attack === "ram") p.vx = p.facing * PHYS.run;

    p.vy = Math.min(PHYS.maxFall, p.vy + PHYS.gravity);
    p.x += p.vx;
    p.y += p.vy;
    if (p.y >= floor) {
      p.y = floor;
      p.vy = 0;
      p.onGround = true;
    } else p.onGround = false;

    const panel = this.panels[this.panelIndex];
    const open = panel?.cleared;
    const minX = open ? 8 : 16;
    const maxX = open ? box.w - 8 : box.w - 16;
    p.x = Math.max(minX, Math.min(maxX, p.x));
    this.frameCamera(false);
    p.animT += 1;
  }

  private punchKind(btn: ButtonsHolder): AttackKind {
    if (btn.held.up) return "uppercut";
    if (this.player.run) return "ram";
    if (this.player.combo === 1 && this.player.comboT > 0) return "punch2";
    if (this.player.combo === 2 && this.player.comboT > 0) return "punch3";
    return "punch1";
  }

  private kickKind(btn: ButtonsHolder): AttackKind {
    if (!this.player.onGround) return "jumpKick";
    if (btn.held.down) return this.player.run ? "sweep" : "lowKick";
    return "kick";
  }

  private startAttack(kind: AttackKind): void {
    const p = this.player;
    p.attack = kind;
    p.attackT = 0;
    if (kind === "punch1") p.combo = 1;
    else if (kind === "punch2") p.combo = 2;
    else if (kind === "punch3") p.combo = 0;
    p.comboT = 18;
    void this.audio.playSample(kind.includes("kick") || kind === "sweep" ? SFX.kick : SFX.punch, 0.55);
  }

  private resolveAttack(): void {
    const p = this.player;
    if (!p.attack) return;
    const reach = p.attack.includes("kick") || p.attack === "sweep" || p.attack === "ram" ? PHYS.kickReach : PHYS.punchReach;
    const dmg = ATTACK_DMG[p.attack];
    let hit = false;
    for (const e of this.panels[this.panelIndex]?.enemies ?? []) {
      if (e.state === "dead" || e.state === "fall") continue;
      const dx = (e.x - p.x) * p.facing;
      if (dx < -4 || dx > reach || Math.abs(e.y - p.y) > 28) continue;
      this.hurtEnemy(e, dmg, p.facing);
      hit = true;
    }
    for (const prop of this.panels[this.panelIndex]?.props ?? []) {
      if (prop.broken) continue;
      if (Math.abs(prop.x - p.x) < reach && Math.abs(prop.y - p.y) < 24) {
        prop.hp -= dmg;
        hit = true;
        this.impact(prop.x, prop.y - 16, p.attack);
        if (prop.hp <= 0) {
          prop.broken = true;
          void this.audio.playSample(SFX.break, 0.7);
          this.maybeDrop(prop.x, prop.y);
        }
      }
    }
    if (hit) this.refreshClear();
  }

  private hurtEnemy(e: Enemy, dmg: number, dir: 1 | -1): void {
    e.hp -= dmg;
    e.hitstun = 16;
    if (e.hp <= 0 && e.state !== "fall" && e.state !== "dead") this.score += e.kind === "gravis" ? 500 : e.kind === "strigil" ? 200 : 100;
    e.state = e.hp <= 0 ? "fall" : "hurt";
    e.vx = dir * 2.4;
    e.hurt = 12;
    this.impact(e.x, e.y - 28, this.player.attack ?? "punch1");
  }

  private impact(x: number, y: number, kind: AttackKind): void {
    this.hitstop = kind === "punch3" || kind === "uppercut" || kind === "ram" ? 6 : 5;
    this.shake = 4;
    const frame = ANIM.sfx[(this.sceneT + Math.floor(x)) % ANIM.sfx.length];
    this.sparks.push({ x, y, life: 16, frame });
    void this.audio.playSample(SFX.hit, 0.7);
  }

  private updateEnemies(): void {
    const panel = this.panels[this.panelIndex];
    if (!panel) return;
    const floor = this.floorY();
    const box = this.box();
    for (const e of panel.enemies) {
      e.px = e.x;
      e.py = e.y;
      e.animT += 1;
      if (e.state === "dead") continue;
      if (e.state === "fall") {
        e.x += e.vx;
        e.vx *= 0.86;
        if (e.animT > 28) e.state = "dead";
        continue;
      }
      if (e.hitstun > 0) {
        e.hitstun -= 1;
        e.x += e.vx;
        e.vx *= 0.8;
        e.state = "hurt";
        e.x = Math.max(16, Math.min(box.w - 16, e.x));
        continue;
      }
      const dist = this.player.x - e.x;
      e.facing = dist < 0 ? -1 : 1;
      if (Math.abs(dist) > 26) {
        e.state = "walk";
        e.vx = e.facing * (e.kind === "strigil" ? 0.7 : e.kind === "gravis" ? 0.42 : 0.62);
        e.x += e.vx;
      } else if (e.think <= 0) {
        e.state = "attack";
        e.think = 46;
        this.enemyStrike(e);
      } else {
        e.think -= 1;
        e.state = "walk";
      }
      if (e.think > 0) e.think -= 1;
      e.y = floor;
      e.x = Math.max(16, Math.min(box.w - 16, e.x));
    }
  }

  private enemyStrike(e: Enemy): void {
    const p = this.player;
    if (p.invuln > 0 || p.down > 0 || p.hp <= 0) return;
    if (Math.abs(p.x - e.x) > 28 || Math.abs(p.y - e.y) > 26) return;
    if (p.blocking && p.facing !== e.facing) {
      void this.audio.playSample(SFX.hit, 0.35);
      this.hitstop = 3;
      return;
    }
    p.hp = Math.max(0, p.hp - (e.kind === "gravis" ? 5 : e.kind === "strigil" ? 4 : 3));
    p.invuln = PHYS.hurtInvuln;
    p.hurt = 14;
    p.vx = e.facing * 2.2;
    p.x += p.vx;
    this.shake = 5;
    this.hitstop = 5;
    void this.audio.playSample(SFX.hurt, 0.7);
    if (p.hp <= 0) p.down = 40;
  }

  private updateShots(): void {
    for (const s of this.shots) {
      s.px = s.x;
      s.x += s.vx;
      s.life -= 1;
      for (const e of this.panels[this.panelIndex]?.enemies ?? []) {
        if (e.state === "dead" || e.state === "fall") continue;
        if (Math.abs(e.x - s.x) < 14 && Math.abs(e.y - 24 - s.y) < 28) {
          this.hurtEnemy(e, 3, s.facing);
          s.life = 0;
        }
      }
    }
    this.shots = this.shots.filter((s) => s.life > 0);
    this.refreshClear();
  }

  private throwPlane(): void {
    const p = this.player;
    if (p.hp <= PHYS.planeCost) return;
    p.hp -= PHYS.planeCost;
    p.attack = "plane";
    p.attackT = 0;
    this.shots.push({ x: p.x + p.facing * 12, y: p.y - 28, px: p.x, vx: p.facing * 3.2, life: 50, facing: p.facing });
    void this.audio.playSample(SFX.plane, 0.6);
  }

  private tryPickup(btn: ButtonsHolder): void {
    if (!btn.pressed.down) return;
    const panel = this.panels[this.panelIndex];
    if (!panel) return;
    for (const item of panel.items) {
      if (item.taken) continue;
      if (Math.abs(item.x - this.player.x) < 16 && Math.abs(item.y - this.player.y) < 18) {
        item.taken = true;
        this.inventoryPush(item.id);
        void this.audio.playSample(SFX.item, 0.6);
      }
    }
  }

  private inventory: ItemId[] = [];

  private inventoryPush(id: ItemId): void {
    if (this.inventory.length < 3) this.inventory.push(id);
  }

  private useItem(): void {
    const id = this.inventory.shift();
    if (!id) return;
    if (id === "tea") this.player.hp = Math.min(PHYS.maxHealth, this.player.hp + 12);
    else if (id === "fist") this.player.invuln = 80;
    else if (id === "dynamite") {
      for (const e of this.panels[this.panelIndex]?.enemies ?? []) this.hurtEnemy(e, 8, this.player.facing);
      void this.audio.playSample(SFX.explode, 0.8);
    } else if (id === "roadkill") {
      for (const e of this.panels[this.panelIndex]?.enemies ?? []) {
        if (Math.abs(e.x - this.player.x) < 70) this.hurtEnemy(e, 3, this.player.facing);
      }
    } else if (id === "knife") {
      this.shots.push({
        x: this.player.x,
        y: this.player.y - 24,
        px: this.player.x,
        vx: this.player.facing * 3.4,
        life: 40,
        facing: this.player.facing,
      });
    }
    void this.audio.playSample(SFX.item, 0.55);
    this.refreshClear();
  }

  private maybeDrop(x: number, y: number): void {
    const ids: ItemId[] = ["knife", "tea", "dynamite", "roadkill", "fist"];
    const id = ids[(Math.floor(x) + this.panelIndex) % ids.length];
    this.panels[this.panelIndex]?.items.push({ x, y, id, taken: false });
  }

  private checkExit(btn: ButtonsHolder): void {
    const panel = this.panels[this.panelIndex];
    if (!panel?.cleared) return;
    const box = this.box();
    for (const exit of this.exits(this.panelIndex)) {
      const near =
        (exit.dir === "right" && this.player.x > box.w - 18) ||
        (exit.dir === "left" && this.player.x < 18) ||
        (exit.dir === "down" && btn.held.down && this.player.x > box.w * 0.45) ||
        (exit.dir === "up" && btn.held.up && this.player.y < this.floorY() - 8);
      if (near) {
        this.startVault(exit);
        return;
      }
    }
  }

  private checkPageEnd(): void {
    const panel = this.panels[this.panelIndex];
    if (!panel?.cleared) return;
    if (this.exits(this.panelIndex).length > 0) return;
    if (this.player.x < this.box().w - 18) return;
    if (this.pageIndex === 0) {
      this.pageIndex = 1;
      this.panelIndex = 0;
      this.buildPage();
      this.player.x = 36;
      this.player.y = this.floorY();
      void this.audio.playMusic("audio/music_02.wav");
    } else {
      this.goto("victory");
    }
  }

  private startVault(exit: Exit): void {
    const from = this.box();
    const destPanel = this.page().panels[exit.to];
    const dest = panelBox(destPanel);
    this.frameCamera(true);
    const cam0x = this.camX;
    const cam0y = this.camY;
    const saved = this.panelIndex;
    this.panelIndex = exit.to;
    this.frameCamera(true);
    const cam1x = this.camX;
    const cam1y = this.camY;
    this.panelIndex = saved;
    this.camX = cam0x;
    this.camY = cam0y;
    const fromX = this.player.x;
    const fromY = this.player.y;
    let toX = fromX;
    let toY = fromY;
    if (exit.dir === "right") toX = from.w + (dest.x - (from.x + from.w)) + 28;
    if (exit.dir === "left") toX = -(from.x - dest.x - dest.w) - 28;
    if (exit.dir === "down") toY = from.h + 24;
    if (exit.dir === "up") toY = -16;
    this.vault = { dir: exit.dir, to: exit.to, t: 0, fromX, fromY, toX, toY, cam0x, cam0y, cam1x, cam1y };
    this.player.facing = exit.dir === "left" ? -1 : 1;
    this.goto("panel_vault");
    void this.audio.playSample(SFX.jump, 0.5);
  }

  private entryX(dir: Dir): number {
    const box = this.box();
    if (dir === "right") return 28;
    if (dir === "left") return box.w - 28;
    return Math.min(box.w - 36, Math.max(36, box.w * 0.5));
  }

  private refreshClear(): void {
    const panel = this.panels[this.panelIndex];
    if (!panel || !panel.spawned) return;
    const enemiesGone = panel.enemies.every((e) => e.state === "dead");
    const propsGone = panel.props.every((p) => p.broken || p.kind === "barrel");
    if (enemiesGone && (this.panelIndex === 0 || propsGone || panel.props.length === 0)) panel.cleared = true;
  }

  private decayFx(): void {
    for (const s of this.sparks) s.life -= 1;
    this.sparks = this.sparks.filter((s) => s.life > 0);
    if (this.bubble) {
      this.bubble.life -= 1;
      if (this.bubble.life <= 0) this.bubble = null;
    }
  }

  private noteDir(dir: number): void {
    const p = this.player;
    if (p.lastDir === dir && p.lastDirT < 12) p.run = true;
    p.lastDir = dir;
    p.lastDirT = 0;
  }

  private buildPage(): void {
    const page = this.page();
    this.panels = page.panels.map(() => ({ cleared: false, enemies: [], props: [], items: [], spawned: false }));
    this.spawnPanel(0);
    this.frameCamera(true);
  }

  private spawnPanel(index: number): void {
    const panel = this.panels[index];
    const box = panelBox(this.page().panels[index]);
    panel.spawned = true;
    const floor = box.h - 16;
    if (index === 0) {
      panel.props.push({ x: box.w * 0.42, y: floor, kind: "barrel", hp: 3, broken: false });
      panel.items.push({ x: box.w * 0.28, y: floor, id: "knife", taken: false });
      return;
    }
    const count = index % 3 === 0 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const kind: EnemyKind = index >= 6 && i === 0 ? "gravis" : index % 2 === 0 ? "strigil" : "mutant";
      panel.enemies.push(this.makeEnemy(kind, box.w * (0.62 + i * 0.16)));
    }
    panel.props.push({ x: box.w * 0.38, y: floor, kind: index % 2 === 0 ? "crate" : "barrel", hp: 3, broken: false });
    if (index === this.page().panels.length - 1) panel.cleared = false;
  }

  private makeEnemy(kind: EnemyKind, x: number): Enemy {
    return {
      kind,
      x,
      y: this.floorY(),
      px: x,
      py: this.floorY(),
      vx: 0,
      vy: 0,
      facing: -1,
      hp: kind === "gravis" ? 10 : kind === "strigil" ? 8 : 5,
      hurt: 0,
      state: "walk",
      think: 20,
      anim: 0,
      animT: 0,
      hitstun: 0,
    };
  }

  private resetPlayer(): void {
    this.player = {
      x: 64,
      y: 160,
      px: 64,
      py: 160,
      vx: 0,
      vy: 0,
      facing: 1,
      hp: PHYS.maxHealth,
      hurt: 0,
      onGround: true,
      crouch: false,
      blocking: false,
      attack: null,
      attackT: 0,
      combo: 0,
      comboT: 0,
      invuln: 0,
      anim: 0,
      animT: 0,
      run: false,
      lastDir: 0,
      lastDirT: 99,
      down: 0,
    };
    this.inventory = [];
    this.shots = [];
    this.sparks = [];
    this.score = 0;
  }

  private exits(index: number): Exit[] {
    const panels = this.page().panels.map(panelBox);
    const a = panels[index];
    const out: Exit[] = [];
    panels.forEach((b, j) => {
      if (j === index) return;
      const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      if (Math.abs(a.x + a.w - b.x) <= 16 && overlapY > 36) out.push({ dir: "right", to: j });
      if (Math.abs(b.x + b.w - a.x) <= 16 && overlapY > 36) out.push({ dir: "left", to: j });
      if (Math.abs(a.y + a.h - b.y) <= 20 && overlapX > 36) out.push({ dir: "down", to: j });
      if (Math.abs(b.y + b.h - a.y) <= 20 && overlapX > 36) out.push({ dir: "up", to: j });
    });
    return out;
  }

  private page() {
    return this.manifest.pages[Math.min(this.pageIndex, this.manifest.pages.length - 1)];
  }

  private box() {
    return panelBox(this.page().panels[this.panelIndex]);
  }

  private floorY(): number {
    return this.box().h - 16;
  }

  private frameCamera(snap: boolean): void {
    const page = this.page();
    const box = this.box();
    const viewH = VIEW_H - HUD_H;
    let tx = box.x + box.w / 2 - VIEW_W / 2;
    let ty = box.y + box.h / 2 - viewH / 2;
    tx = Math.max(0, Math.min(page.width - VIEW_W, tx));
    ty = Math.max(0, Math.min(page.height - viewH, ty));
    if (snap) {
      this.camX = tx;
      this.camY = ty;
    } else {
      this.camX += (tx - this.camX) * 0.2;
      this.camY += (ty - this.camY) * 0.2;
    }
  }

  private goto(scene: Scene): void {
    this.scene = scene;
    this.sceneT = 0;
  }

  private say(text: string, x: number, y: number, life: number): void {
    this.bubble = { text, x, y, life };
  }

  private applyRenderScale(): void {
    this.scale = this.mode === "modern" ? 3 : 3;
    this.canvas.width = VIEW_W * this.scale;
    this.canvas.height = VIEW_H * this.scale;
  }

  private drawScreen(name: string): void {
    const image = this.img(name);
    if (!image) {
      this.ensure(name);
      return;
    }
    this.ctx.drawImage(image, 0, 0, VIEW_W, VIEW_H);
  }

  private drawTitle(): void {
    this.drawScreen("title.png");
    const ctx = this.ctx;
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(108, 168, 104, 36);
    ctx.font = "8px monospace";
    ctx.fillStyle = this.menuChoice === 0 ? "#ffe14a" : "#f4f4f4";
    ctx.fillText("START", 142, 182);
    ctx.fillStyle = this.menuChoice === 1 ? "#ffe14a" : "#f4f4f4";
    ctx.fillText("OPTIONS", 136, 196);
    if ((this.sceneT >> 4) % 2 === 0) {
      ctx.fillStyle = "#fff";
      ctx.fillText(this.menuChoice === 0 ? ">" : " ", 128, 182);
      ctx.fillText(this.menuChoice === 1 ? ">" : " ", 128, 196);
    }
  }

  private drawIntro(): void {
    const idx = Math.min(INTRO_FRAMES - 1, Math.floor(this.sceneT / 28));
    const name = `intro_${idx.toString().padStart(2, "0")}.png`;
    this.drawScreen(name);
    if ((this.sceneT >> 4) % 2 === 0) {
      this.ctx.fillStyle = "#fff";
      this.ctx.font = "7px monospace";
      this.ctx.fillText("START", 268, 214);
    }
  }

  private drawPlay(): void {
    const ctx = this.ctx;
    const shakeX = this.shake ? ((this.sceneT & 1) === 0 ? 1 : -1) : 0;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, HUD_H, VIEW_W, VIEW_H - HUD_H);
    ctx.clip();
    ctx.translate(shakeX, HUD_H);
    this.drawPage();
    this.drawWorld();
    ctx.restore();
    this.drawHud();
  }

  private drawPage(): void {
    const pageMeta = this.page();
    const image = this.img(`page_${this.pageIndex}.png`);
    if (!image) {
      this.ensure(`page_${this.pageIndex}.png`);
      this.ctx.fillStyle = "#1a1020";
      this.ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      return;
    }
    const pageSize = imageSize(image);
    const sx = pageSize.w / pageMeta.width;
    const sy = pageSize.h / pageMeta.height;
    this.ctx.drawImage(
      image,
      this.camX * sx,
      this.camY * sy,
      VIEW_W * sx,
      (VIEW_H - HUD_H) * sy,
      0,
      0,
      VIEW_W,
      VIEW_H - HUD_H,
    );
  }

  private drawWorld(): void {
    const box = this.box();
    const panel = this.panels[this.panelIndex];
    if (!panel) return;
    for (const prop of panel.props) {
      if (prop.broken) continue;
      this.sprite(prop.kind === "crate" ? ANIM.crate : ANIM.barrel, box.x + prop.x, box.y + prop.y, 1);
    }
    for (const item of panel.items) {
      if (!item.taken) this.sprite(ITEM_FRAME[item.id], box.x + item.x, box.y + item.y, 1);
    }
    for (const e of panel.enemies) {
      if (e.state === "dead") continue;
      this.sprite(this.enemyFrame(e), box.x + e.x, box.y + e.y, e.facing);
    }
    const flash = this.player.invuln > 0 && (this.sceneT & 2) === 0;
    if (!flash) {
      const frame =
        this.scene === "opening_cutscene" && this.cutStep === 0
          ? ANIM.arrive[Math.min(ANIM.arrive.length - 1, Math.floor(this.sceneT / 4))]
          : this.playerFrame();
      this.sprite(frame, box.x + this.player.x, box.y + this.playerDrawY(frame), this.player.facing);
    }
    if (this.scene === "opening_cutscene" && this.cutStep === 4) this.drawHand(box);
    for (const s of this.shots) this.sprite(ANIM.paper[this.sceneT % ANIM.paper.length], box.x + s.x, box.y + s.y, s.facing);
    for (const spark of this.sparks) this.sprite(spark.frame, box.x + spark.x, box.y + spark.y, 1);
    if (panel.cleared && this.scene === "play") this.drawArrows(box);
    if (this.bubble) this.drawBubble(box);
  }

  private drawHand(box: { x: number; y: number; w: number; h: number }): void {
    const frame = this.handT < 24 ? ANIM.hand[Math.min(5, Math.floor(this.handT / 4))] : 1007;
    const x = box.x + box.w * 0.62;
    const y = box.y + 36 + Math.min(40, this.handT);
    this.sprite(frame, x, y, 1);
  }

  private drawArrows(box: { x: number; y: number; w: number; h: number }): void {
    const pulse = 1 + ((this.sceneT >> 3) % 2);
    const drawn = new Set<string>();
    for (const exit of this.exits(this.panelIndex)) {
      if (drawn.has(exit.dir)) continue;
      drawn.add(exit.dir);
      let x = box.x + box.w / 2;
      let y = box.y + box.h / 2;
      let frame = ANIM.arrowRight;
      let facing: 1 | -1 = 1;
      if (exit.dir === "right") {
        x = box.x + box.w - 10;
        y = box.y + box.h - 36;
      } else if (exit.dir === "left") {
        x = box.x + 10;
        y = box.y + box.h - 36;
        facing = -1;
      } else if (exit.dir === "down") {
        x = box.x + box.w - 28;
        y = box.y + box.h - 8;
        frame = ANIM.arrowDown;
      } else {
        x = box.x + box.w / 2;
        y = box.y + 16;
        frame = ANIM.arrowDown;
      }
      const placed = this.clampArrow(x, y - pulse, frame, facing);
      this.sprite(frame, placed.x, placed.y, facing);
    }
  }

  /** Keep the whole exit arrow inside the camera so the head is not clipped into a block. */
  private clampArrow(x: number, y: number, frame: number, facing: 1 | -1): { x: number; y: number } {
    const meta = this.manifest.frames[frame];
    if (!meta) return { x, y };
    const left = facing === 1 ? meta.ox : meta.w - meta.ox;
    const right = facing === 1 ? meta.w - meta.ox : meta.ox;
    const minX = this.camX + 4 + left;
    const maxX = this.camX + VIEW_W - 4 - right;
    const minY = this.camY + 4 + meta.oy;
    const maxY = this.camY + (VIEW_H - HUD_H) - 4 - (meta.h - meta.oy);
    return {
      x: Math.min(maxX, Math.max(minX, x)),
      y: Math.min(maxY, Math.max(minY, y)),
    };
  }

  private drawBubble(box: { x: number; y: number }): void {
    if (!this.bubble) return;
    const ctx = this.ctx;
    const x = this.bubble.x - this.camX;
    const y = this.bubble.y - this.camY;
    ctx.font = "6px monospace";
    const w = Math.min(150, ctx.measureText(this.bubble.text).width + 10);
    ctx.fillStyle = "#f7f7f2";
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(x - w / 2, y - 12, w, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#111";
    ctx.fillText(this.bubble.text, x - w / 2 + 4, y);
    void box;
  }

  private drawHud(): void {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, VIEW_W, HUD_H);
    ctx.fillStyle = "#eeeeee";
    ctx.fillRect(0, HUD_H - 1, VIEW_W, 1);

    const faceId = ANIM.idle[0];
    const face = this.img(framePath(faceId));
    const faceMeta = this.manifest.frames[faceId];
    if (face && faceMeta) {
      const faceSize = imageSize(face);
      const sx = faceSize.w / faceMeta.w;
      const sy = faceSize.h / faceMeta.h;
      ctx.save();
      ctx.beginPath();
      ctx.arc(17, 17, 13, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = "#201018";
      ctx.fillRect(4, 4, 26, 26);
      ctx.drawImage(face, 10 * sx, 0, 34 * sx, 26 * sy, 2, 3, 30, 26);
      ctx.restore();
      ctx.strokeStyle = "#f4f4f8";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(17, 17, 13.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#2a2a32";
      ctx.beginPath();
      ctx.arc(17, 17, 14.5, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      this.ensure(framePath(faceId));
    }

    ctx.fillStyle = "#f2f2f6";
    ctx.font = "8px monospace";
    ctx.fillText(`P${this.pageIndex + 1}-${this.panelIndex + 1}`, 38, 15);
    ctx.fillStyle = "#fcee00";
    ctx.fillText(this.score.toString().padStart(6, "0"), 38, 28);

    const slot = 26;
    const gap = 2;
    const slotY = 1;
    const slot0 = VIEW_W - 4 - slot * 3 - gap * 2;
    const slotImg = this.img(framePath(ANIM.itemSlot));
    if (!slotImg) this.ensure(framePath(ANIM.itemSlot));
    for (let i = 0; i < 3; i++) {
      const x = slot0 + i * (slot + gap);
      if (slotImg) {
        ctx.drawImage(slotImg, x, slotY, slot, slot);
      } else {
        ctx.fillStyle = "#eeeeee";
        ctx.fillRect(x, slotY, slot, slot);
        ctx.fillStyle = "#111111";
        ctx.fillRect(x + 2, slotY + 2, slot - 4, slot - 4);
        ctx.fillStyle = "#fcee00";
        ctx.fillRect(x + 4, slotY + 4, slot - 8, slot - 8);
      }
      const id = this.inventory[i];
      if (!id) continue;
      const itemImg = this.img(framePath(ITEM_FRAME[id]));
      if (itemImg) ctx.drawImage(itemImg, x + 4, slotY + 4, slot - 8, slot - 8);
      else this.ensure(framePath(ITEM_FRAME[id]));
    }

    const barX = slot0;
    const barY = 28;
    const barW = slot * 3 + gap * 2;
    const barH = 7;
    ctx.fillStyle = "#eeeeee";
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = "#111111";
    ctx.fillRect(barX + 1, barY + 1, barW - 2, barH - 2);
    const innerW = barW - 4;
    const hpRatio = Math.max(0, Math.min(1, this.player.hp / PHYS.maxHealth));
    const fill = Math.round(innerW * hpRatio);
    const hp = this.player.hp;
    ctx.fillStyle = hp > 12 ? "#008800" : hp > 6 ? "#cccc00" : "#cc2222";
    ctx.fillRect(barX + 2, barY + 2, fill, barH - 4);
    ctx.fillStyle = "#111111";
    for (let s = 1; s < 8; s++) {
      ctx.fillRect(barX + 2 + Math.round((innerW * s) / 8), barY + 2, 1, barH - 4);
    }
  }

  private drawEnd(): void {
    this.drawPlay();
    this.ctx.fillStyle = "rgba(0,0,0,0.55)";
    this.ctx.fillRect(40, 90, 240, 40);
    this.ctx.fillStyle = "#fff";
    this.ctx.font = "10px monospace";
    this.ctx.fillText(this.scene === "victory" ? "COMIC COMPLETE" : "SKETCH IS DOWN", 78, 114);
  }

  /** Vault frames hang below the ROM anchor; keep their lowest pixel on Sketch's feet. */
  private playerDrawY(frame: number): number {
    if (this.scene !== "panel_vault") return this.player.y;
    const meta = this.manifest.frames[frame];
    const stand = this.manifest.frames[ANIM.idle[0]];
    if (!meta || !stand) return this.player.y;
    const standBelow = stand.h - stand.oy;
    const below = meta.h - meta.oy;
    return this.player.y - Math.max(0, below - standBelow);
  }

  private playerFrame(): number {
    const p = this.player;
    if (this.scene === "panel_vault") return ANIM.vault[Math.min(ANIM.vault.length - 1, Math.floor((this.vault?.t ?? 0) / 4))];
    if (p.down > 0 || p.hp <= 0) return ANIM.down[Math.min(ANIM.down.length - 1, Math.floor(p.animT / 8))];
    if (p.hurt > 0) return ANIM.hurt[Math.floor(p.animT / 4) % ANIM.hurt.length];
    if (p.attack) {
      const seq = ANIM[p.attack === "punch1" || p.attack === "punch2" || p.attack === "punch3" || p.attack === "kick" || p.attack === "lowKick" || p.attack === "jumpKick" || p.attack === "uppercut" || p.attack === "sweep" || p.attack === "ram" || p.attack === "plane" ? p.attack : "idle"];
      return seq[Math.min(seq.length - 1, Math.floor(p.attackT / 3))];
    }
    if (p.blocking) return ANIM.block[Math.floor(p.animT / 6) % ANIM.block.length];
    if (p.crouch) return ANIM.crouch[Math.floor(p.animT / 6) % ANIM.crouch.length];
    if (!p.onGround) return ANIM.jump[Math.min(ANIM.jump.length - 1, Math.floor(p.animT / 4))];
    if (Math.abs(p.vx) > 0.2) {
      const seq = p.run ? ANIM.run : ANIM.walk;
      return seq[Math.floor(p.animT / 4) % seq.length];
    }
    return ANIM.idle[Math.floor(p.animT / 8) % ANIM.idle.length];
  }

  private enemyFrame(e: Enemy): number {
    if (e.kind === "strigil") {
      if (e.state === "fall" || e.state === "dead") return ANIM.strigilFall[Math.min(ANIM.strigilFall.length - 1, Math.floor(e.animT / 5))];
      if (e.state === "hurt") return ANIM.strigilHurt[Math.floor(e.animT / 4) % ANIM.strigilHurt.length];
      if (e.state === "attack") return ANIM.strigilAttack[Math.floor(e.animT / 4) % ANIM.strigilAttack.length];
      return ANIM.strigilWalk[Math.floor(e.animT / 5) % ANIM.strigilWalk.length];
    }
    if (e.kind === "gravis") {
      if (e.state === "fall" || e.state === "dead") return ANIM.gravisFall[Math.min(ANIM.gravisFall.length - 1, Math.floor(e.animT / 5))];
      if (e.state === "hurt") return ANIM.gravisHurt[Math.floor(e.animT / 4) % ANIM.gravisHurt.length];
      if (e.state === "attack") return ANIM.gravisAttack[Math.floor(e.animT / 4) % ANIM.gravisAttack.length];
      return ANIM.gravisWalk[Math.floor(e.animT / 5) % ANIM.gravisWalk.length];
    }
    if (e.state === "fall" || e.state === "dead") return ANIM.mutantFall[Math.min(ANIM.mutantFall.length - 1, Math.floor(e.animT / 5))];
    if (e.state === "hurt") return ANIM.mutantHurt[Math.floor(e.animT / 4) % ANIM.mutantHurt.length];
    if (e.state === "attack") return ANIM.mutantAttack[Math.floor(e.animT / 4) % ANIM.mutantAttack.length];
    return ANIM.mutantWalk[Math.floor(e.animT / 5) % ANIM.mutantWalk.length];
  }

  private sprite(id: number, pageX: number, pageY: number, facing: 1 | -1): void {
    const image = this.img(framePath(id));
    const meta = this.manifest.frames[id];
    if (!image || !meta) {
      this.ensure(framePath(id));
      return;
    }
    const x = pageX - this.camX;
    const y = pageY - this.camY;
    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(x, y);
    ctx.scale(facing, 1);
    ctx.drawImage(image, -meta.ox, -meta.oy, meta.w, meta.h);
    ctx.restore();
  }

  private img(rel: string): FrameImage | undefined {
    return peekImage(this.mode, rel) ?? peekImage("original", rel);
  }

  private ensure(rel: string): void {
    if (!peekImage(this.mode, rel)) void loadImage(this.mode, rel).catch(() => undefined);
    if (this.mode === "modern" && !peekImage("original", rel)) void loadImage("original", rel).catch(() => undefined);
  }
}

type ButtonsHolder = Input;
