import { fetchAsset, type GraphicsMode } from "./assets";

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private music: AudioBufferSourceNode | null = null;
  private mode: GraphicsMode = "original";
  muted = false;
  volume = 0.8;
  currentMusic = "";

  setMode(mode: GraphicsMode): void {
    this.mode = mode;
  }

  async unlock(): Promise<void> {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.applyGain();
    }
    if (this.ctx.state === "suspended") await this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  setVolume(volume: number): void {
    this.volume = volume;
    this.applyGain();
  }

  private applyGain(): void {
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  private async buffer(rel: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    const key = `${this.mode}:${rel}`;
    const hit = this.buffers.get(key);
    if (hit) return hit;
    let res: Response;
    try {
      res = await fetchAsset(this.mode, rel);
    } catch {
      return null;
    }
    const data = await res.arrayBuffer();
    const decoded = await this.ctx.decodeAudioData(data.slice(0));
    this.buffers.set(key, decoded);
    return decoded;
  }

  async playSample(id: number, gain = 0.9): Promise<void> {
    await this.unlock();
    if (!this.ctx || !this.master) return;
    const buf = await this.buffer(`audio/sample_${id.toString().padStart(2, "0")}.wav`);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.buffer = buf;
    src.connect(g);
    g.connect(this.master);
    src.start();
  }

  async playMusic(file: string): Promise<void> {
    await this.unlock();
    if (!this.ctx || !this.master) return;
    if (this.currentMusic === file && this.music) return;
    this.stopMusic();
    const rel = file.startsWith("audio/") ? file : `audio/${file}`;
    const buf = await this.buffer(rel);
    if (!buf || !this.ctx || !this.master) return;
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    g.gain.value = 0.45;
    src.buffer = buf;
    src.loop = true;
    src.connect(g);
    g.connect(this.master);
    src.start();
    this.music = src;
    this.currentMusic = file;
  }

  stopMusic(): void {
    try {
      this.music?.stop();
    } catch {
      /* already stopped */
    }
    this.music = null;
    this.currentMusic = "";
  }
}

/** Sample ids chosen from extracted GEMS PCM lengths and in-game roles. */
export const SFX = {
  punch: 0,
  kick: 4,
  jump: 8,
  hit: 5,
  hurt: 12,
  break: 11,
  item: 7,
  plane: 6,
  explode: 17,
  menu: 36,
  ohYeah: 15,
  enemy: 1,
  splash: 14,
} as const;
