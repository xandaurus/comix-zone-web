export type GraphicsMode = "original" | "modern";

export interface PanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PageMeta {
  width: number;
  height: number;
  panels: PanelRect[];
}

export interface AssetManifest {
  screens: Record<string, string>;
  pages: PageMeta[];
  frames: Array<{ file: string; w: number; h: number; ox: number; oy: number } | null>;
  samples: Array<{ id: number; file: string }>;
  music: string[];
  nativeFps: number;
  resolution: [number, number];
}

export type FrameImage = HTMLImageElement | HTMLCanvasElement;

interface AtlasFile {
  atlases: string[];
  frames: Record<string, { atlas: number; x: number; y: number; w: number; h: number }>;
}

const imageCache = new Map<string, FrameImage>();
const atlasReady = new Map<GraphicsMode, Promise<void>>();

/** Resolve against the page URL so the build works at `/` and under a GitHub Pages subpath. */
const ASSET_BASE = import.meta.env.BASE_URL.endsWith("/")
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

/** Files ship in `public/assets`. Published app storage is a fallback for large media. */
const ASSET_ROOTS = ["assets", "__cursor/assets"] as const;

export function assetUrl(mode: GraphicsMode, rel: string, root: string = ASSET_ROOTS[0]): string {
  return `${ASSET_BASE}${root}/${mode}/${rel}`;
}

function usable(res: Response): boolean {
  const type = res.headers.get("content-type") || "";
  return res.ok && !type.includes("text/html");
}

export async function fetchAsset(mode: GraphicsMode, rel: string): Promise<Response> {
  let lastStatus = 0;
  for (const root of ASSET_ROOTS) {
    const res = await fetch(assetUrl(mode, rel, root));
    if (usable(res)) return res;
    lastStatus = res.status;
  }
  throw new Error(`asset ${mode}/${rel} ${lastStatus}`);
}

export async function loadManifest(mode: GraphicsMode): Promise<AssetManifest> {
  const res = await fetchAsset(mode, "manifest.json");
  return (await res.json()) as AssetManifest;
}

function loadImageUrl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });
}

function imageReady(image: FrameImage): boolean {
  if (image instanceof HTMLCanvasElement) return image.width > 0;
  return image.complete && image.naturalWidth > 0;
}

async function loadAtlas(mode: GraphicsMode): Promise<void> {
  const existing = atlasReady.get(mode);
  if (existing) return existing;
  const job = (async () => {
    const res = await fetchAsset(mode, "frames_atlas.json");
    const atlas = (await res.json()) as AtlasFile;
    const sheets = await Promise.all(atlas.atlases.map((file) => loadImage(mode, file)));
    for (const [file, place] of Object.entries(atlas.frames)) {
      const sheet = sheets[place.atlas];
      if (!sheet) continue;
      const canvas = document.createElement("canvas");
      canvas.width = place.w;
      canvas.height = place.h;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sheet, place.x, place.y, place.w, place.h, 0, 0, place.w, place.h);
      imageCache.set(`${mode}:frames/${file}`, canvas);
    }
  })();
  atlasReady.set(mode, job);
  try {
    await job;
  } catch (err) {
    atlasReady.delete(mode);
    throw err;
  }
}

export async function loadImage(mode: GraphicsMode, rel: string): Promise<FrameImage> {
  const key = `${mode}:${rel}`;
  const hit = imageCache.get(key);
  if (hit && imageReady(hit)) return hit;
  if (rel.startsWith("frames/")) {
    try {
      await loadAtlas(mode);
      const packed = imageCache.get(key);
      if (packed && imageReady(packed)) return packed;
    } catch {
      // Fall back to the individual frame when the atlas is not published yet.
    }
  }
  let lastError: unknown;
  for (const root of ASSET_ROOTS) {
    try {
      const img = await loadImageUrl(assetUrl(mode, rel, root));
      imageCache.set(key, img);
      return img;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`image ${key}`);
}

export function peekImage(mode: GraphicsMode, rel: string): FrameImage | undefined {
  return imageCache.get(`${mode}:${rel}`);
}

export function imageSize(image: FrameImage): { w: number; h: number } {
  if (image instanceof HTMLCanvasElement) return { w: image.width, h: image.height };
  return { w: image.naturalWidth, h: image.naturalHeight };
}

export function framePath(id: number): string {
  return `frames/${id.toString().padStart(4, "0")}.png`;
}

export async function preloadCore(mode: GraphicsMode, manifest: AssetManifest): Promise<void> {
  const jobs: Promise<unknown>[] = [
    loadImage(mode, "sega.png"),
    loadImage(mode, "sti.png"),
    loadImage(mode, "title.png"),
    loadImage(mode, "menu.png"),
    loadImage(mode, "menu_options.png"),
    loadImage(mode, "logo.png"),
    loadImage(mode, "episode1.png"),
    loadImage(mode, "page_0.png"),
    loadImage(mode, "page_1.png"),
    loadAtlas(mode).catch(() => undefined),
  ];
  for (let i = 0; i <= 12; i++) {
    jobs.push(loadImage(mode, `intro_${i.toString().padStart(2, "0")}.png`).catch(() => undefined));
  }
  await Promise.all(jobs);
  if (atlasReady.has(mode)) return;
  const frames = [
    ...range(0, 128),
    ...range(128, 360),
    ...range(512, 760),
    ...range(736, 860),
    ...range(1000, 1120),
    592, 593, 594, 595, 596, 597,
  ];
  await Promise.all(
    frames.filter((id) => manifest.frames[id]).map((id) => loadImage(mode, framePath(id)).catch(() => undefined)),
  );
}

function range(a: number, b: number): number[] {
  const out: number[] = [];
  for (let i = a; i < b; i++) out.push(i);
  return out;
}

/** ROM panel records store right/bottom in the w/h fields. */
export function panelBox(panel: PanelRect): { x: number; y: number; w: number; h: number } {
  return { x: panel.x, y: panel.y, w: panel.w - panel.x, h: panel.h - panel.y };
}
