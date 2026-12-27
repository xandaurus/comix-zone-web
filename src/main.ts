import { Game } from "./game";
import { Input } from "./input";
import { SIM_DT } from "./const";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const status = document.getElementById("status") as HTMLDivElement;
const help = document.getElementById("help") as HTMLDivElement;
const input = new Input();
const game = new Game(canvas, input);

help.innerHTML = `
  <h2>Управление</h2>
  <p>Клавиатура и геймпад. Игра идёт автономно, без эмулятора Mega Drive.</p>
  <ul>
    <li>Стрелки / WASD — ходьба, присед, взгляд вверх; вниз у предмета — подобрать</li>
    <li>Двойное нажатие влево/вправо — бег</li>
    <li>J / Z — удар рукой, комбо из трёх ударов; вверх+удар — апперкот; бег+удар — таран</li>
    <li>K / X — удар ногой; вниз+нога — низкий удар или подсечка; в прыжке — удар ногой</li>
    <li>L / C / Пробел — прыжок</li>
    <li>I / Q — блок</li>
    <li>O / E — бумажный самолётик (тратит немного здоровья)</li>
    <li>U / Shift — использовать предмет; вверх — выбрать слот</li>
    <li>Enter — Start</li>
    <li>H / F1 — эта справка</li>
  </ul>
  <p>Предметы: Roadkill, динамит, нож, холодный чай, сила кулака. Ящики и бочки разбиваются.</p>
  <p>После зачистки панели появляется жёлтая стрелка. Подойдите к ней, чтобы перелезть в следующую рамку.</p>
  <p>Start / Enter пропускает заставку и начинает игру.</p>
`;

function syncButtons(): void {
  document.getElementById("btn-original")?.classList.toggle("active", game.mode === "original");
  document.getElementById("btn-modern")?.classList.toggle("active", game.mode === "modern");
  document.getElementById("btn-fps-50")?.classList.toggle("active", game.fpsLimit === 50);
  document.getElementById("btn-fps-60")?.classList.toggle("active", game.fpsLimit === 60);
  const mute = document.getElementById("btn-mute");
  if (mute) mute.textContent = game.audio.muted ? "Звук выкл." : "Звук";
}

document.getElementById("btn-original")?.addEventListener("click", () => {
  void game.setMode("original").then(syncButtons);
});
document.getElementById("btn-modern")?.addEventListener("click", () => {
  void game.setMode("modern").then(syncButtons);
});
document.getElementById("btn-fps-50")?.addEventListener("click", () => {
  game.setFps(50);
  syncButtons();
});
document.getElementById("btn-fps-60")?.addEventListener("click", () => {
  game.setFps(60);
  syncButtons();
});
document.getElementById("btn-mute")?.addEventListener("click", () => {
  void game.audio.unlock();
  game.audio.setMuted(!game.audio.muted);
  syncButtons();
});
document.getElementById("volume")?.addEventListener("input", (e) => {
  const value = Number((e.target as HTMLInputElement).value) / 100;
  game.audio.setVolume(value);
});
document.getElementById("btn-help")?.addEventListener("click", () => help.classList.toggle("hidden"));

window.addEventListener("pointerdown", () => {
  void game.audio.unlock();
});

declare global {
  interface Window {
    __CZ?: {
      game: Game;
      setMode: (mode: "original" | "modern") => Promise<void>;
      setFps: (fps: number) => void;
    };
  }
}

window.__CZ = {
  game,
  setMode: async (mode) => {
    await game.setMode(mode);
    syncButtons();
  },
  setFps: (fps) => {
    game.setFps(fps);
    syncButtons();
  },
};

let last = performance.now();
let acc = 0;
let lastDraw = 0;

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  while (acc >= SIM_DT) {
    game.tick();
    acc -= SIM_DT;
  }
  const minDelta = 1000 / game.fpsLimit;
  if (now - lastDraw >= minDelta - 0.5) {
    game.draw(acc / SIM_DT);
    lastDraw = now;
    syncButtons();
  }
  requestAnimationFrame(frame);
}

game
  .boot()
  .then(() => {
    status.classList.add("hidden");
    requestAnimationFrame(frame);
  })
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    game.loadError = message;
    status.textContent = `Ошибка загрузки: ${message}`;
    game.draw(1);
  });
