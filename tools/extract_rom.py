#!/usr/bin/env python3
"""Extract Comix Zone (EU) graphics, sprites, samples and music from the ROM.

The raw .gen file is never copied into public/. Pass its path as argv[1].
"""

from __future__ import annotations

import json
import math
import shutil
import struct
import sys
import wave
from pathlib import Path

from PIL import Image, ImageEnhance
from unicorn import UC_ARCH_M68K, UC_MODE_BIG_ENDIAN, Uc
from unicorn.m68k_const import (
    UC_CPU_M68K_M68000,
    UC_M68K_REG_A0,
    UC_M68K_REG_A1,
    UC_M68K_REG_A7,
    UC_M68K_REG_D0,
    UC_M68K_REG_SR,
)

ROOT = Path(__file__).resolve().parents[1]
ORIG = ROOT / "public" / "assets" / "original"
MOD = ROOT / "public" / "assets" / "modern"
ART = Path("/opt/cursor/artifacts")

# EU ROM addresses confirmed from the cartridge header and boot code.
SEGA_TILES = 0x11C98E
STI_TILES = 0x11D51C
TITLE_TILES = 0x11E482
TITLE_PAL = 0x1250CA
TITLE_LOGO_MAP = 0x124E98
MENU_TILES = 0x12514A
MENU_MAP_A = 0x127DE4
MENU_MAP_B = 0x128134
MENU_PAL = 0x1285B2
FONT_TILES = 0x67098
LEVEL_TABLE = 0x1A7E32
SPRITE_BANK = 0x6D564
FRAME_PTRS = 0x0CE6
FRAME_COUNT = 1252
SCRIPT_BASE = 0x130631
GEMS_Z80 = 0x37E8
GEMS_PATCHES = 0x5058
GEMS_SEQ = 0x62AC
GEMS_SAMPLES = 0x194E1
EP1_PAL = 0x143FA0
# Live Episode 1 CRAM, matched to Mednafen savestates.
# Line 3: Sketch, Alissa portrait, Mortus's hand, crates and most props.
SKETCH_PAL = 0x66A8E
# Line 2: Strigil, rats, mutants and Gravis.
ENEMY_PAL = 0x66A6E
# Line 1, used by mappings whose palette bits are 0x2000.
LINE1_PAL = 0x144000
# Exit arrows are drawn with the yellow UI line.
ARROW_PAL = 0x1FFDC0
TITLE_MAP = None  # nametable is the compressed map immediately after TITLE_TILES


def be16(rom: bytes, off: int) -> int:
    return int.from_bytes(rom[off : off + 2], "big")


def be32(rom: bytes, off: int) -> int:
    return int.from_bytes(rom[off : off + 4], "big")


def s16(v: int) -> int:
    return v - 65536 if v > 32767 else v


def md_color(word: int) -> tuple[int, int, int]:
    r = ((word >> 1) & 7) * 36
    g = ((word >> 5) & 7) * 36
    b = ((word >> 9) & 7) * 36
    return r, g, b


def palette(rom: bytes, off: int, count: int = 16) -> list[tuple[int, int, int]]:
    return [md_color(be16(rom, off + i * 2)) for i in range(count)]


class BitReader:
    """68000 LZSTI reader: bits come from big-endian words, MSB first."""

    def __init__(self, data: bytes, pos: int):
        self.data = data
        self.pos = pos
        self.bits = 0
        self.left = 0

    def bit(self) -> int:
        if self.left == 0:
            if self.pos + 1 >= len(self.data):
                word = self.data[self.pos] << 8 if self.pos < len(self.data) else 0
                self.pos += 1
            else:
                word = (self.data[self.pos] << 8) | self.data[self.pos + 1]
                self.pos += 2
            self.bits = word
            self.left = 16
        self.left -= 1
        return (self.bits >> self.left) & 1

    def bits_n(self, n: int) -> int:
        v = 0
        for _ in range(n):
            v = (v << 1) | self.bit()
        return v


def lzsti(rom: bytes, pos: int) -> tuple[bytes, int]:
    reader = BitReader(rom, pos)
    window = bytearray(0x400)
    cursor = 0
    out = bytearray()
    while True:
        if reader.bit():
            value = reader.bits_n(8)
            out.append(value)
            window[cursor] = value
            cursor = (cursor + 1) & 0x3FF
        else:
            offset = reader.bits_n(10)
            if offset == 0:
                break
            length = reader.bits_n(4) + 2
            for _ in range(length):
                value = window[offset]
                out.append(value)
                window[cursor] = value
                cursor = (cursor + 1) & 0x3FF
                offset = (offset + 1) & 0x3FF
    # The reader may have consumed a padding byte of the last word.
    return bytes(out), reader.pos


def decompress_tiles(rom: bytes, off: int) -> tuple[bytes, int]:
    size = be16(rom, off)
    data, end = lzsti(rom, off + 2)
    if len(data) < size:
        data = data + bytes(size - len(data))
    return data[:size], end


def decompress_map(rom: bytes, off: int) -> tuple[int, int, list[int], int]:
    width = be16(rom, off)
    height = be16(rom, off + 2)
    raw, end = lzsti(rom, off + 4)
    words = [be16(raw, i) for i in range(0, width * height * 2, 2)]
    return width, height, words, end


def raw_map(rom: bytes, off: int) -> tuple[int, int, list[int]]:
    width = be16(rom, off)
    height = be16(rom, off + 2)
    words = [be16(rom, off + 4 + i * 2) for i in range(width * height)]
    return width, height, words


def blit_tile(px, tile: bytes, pal, dx: int, dy: int, flipx=False, flipy=False, key=None):
    for y in range(8):
        sy = 7 - y if flipy else y
        for x in range(8):
            sx = 7 - x if flipx else x
            b = tile[sy * 4 + sx // 2]
            v = (b >> 4) if sx % 2 == 0 else (b & 0xF)
            if key is not None and v == key:
                continue
            px[dx + x, dy + y] = pal[v]


def render_map(tiles: bytes, width: int, height: int, words: list[int], pals, transparent=False) -> Image.Image:
    img = Image.new("RGBA", (width * 8, height * 8), (0, 0, 0, 0 if transparent else 255))
    px = img.load()
    tile_count = max(1, len(tiles) // 32)
    for ty in range(height):
        for tx in range(width):
            word = words[ty * width + tx]
            tid = word & 0x7FF
            if tid == 0 and transparent:
                continue
            tile = tiles[(tid % tile_count) * 32 : (tid % tile_count) * 32 + 32]
            if len(tile) < 32:
                continue
            pal = pals[(word >> 13) & 3]
            flipx = bool(word & 0x0800)
            flipy = bool(word & 0x1000)
            for y in range(8):
                sy = 7 - y if flipy else y
                for x in range(8):
                    sx = 7 - x if flipx else x
                    b = tile[sy * 4 + sx // 2]
                    v = (b >> 4) if sx % 2 == 0 else (b & 0xF)
                    if transparent and v == 0:
                        continue
                    px[tx * 8 + x, ty * 8 + y] = pal[v] + (255,)
    return img


class TileDecoder:
    def __init__(self, rom: bytes):
        self.rom = rom
        self.mu = Uc(UC_ARCH_M68K, UC_MODE_BIG_ENDIAN)
        self.mu.ctl_set_cpu_model(UC_CPU_M68K_M68000)
        self.mu.mem_map(0, 0x200000)
        self.mu.mem_write(0, rom)
        self.mu.mem_map(0xFF0000, 0x10000)
        self.cache: dict[tuple[int, int], bytes] = {}

    def decode(self, bank: int, index: int) -> bytes:
        key = (bank, index)
        if key in self.cache:
            return self.cache[key]
        out = 0xFF2000
        self.mu.mem_write(out, b"\x00" * 0x800)
        self.mu.reg_write(UC_M68K_REG_A0, bank)
        self.mu.reg_write(UC_M68K_REG_A1, out)
        self.mu.reg_write(UC_M68K_REG_D0, index & 0xFFFF)
        self.mu.reg_write(UC_M68K_REG_SR, 0x2700)
        sp = 0xFF8000
        self.mu.reg_write(UC_M68K_REG_A7, sp)
        self.mu.mem_write(sp, (0xABCDE0).to_bytes(4, "big"))
        self.mu.emu_start(0x27A2, 0xABCDE0, count=200000)
        end = self.mu.reg_read(UC_M68K_REG_A1)
        data = bytes(self.mu.mem_read(out, max(0, end - out)))
        self.cache[key] = data
        return data


def save_png(img: Image.Image, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)


def extract_screens(rom: bytes) -> dict[str, Image.Image]:
    images = {}

    sega_tiles, sega_end = decompress_tiles(rom, SEGA_TILES)
    # SEGA map follows the compressed tiles; palette sits just before STI tiles.
    sw, sh, swords, _ = decompress_map(rom, sega_end)
    sega_pal = [palette(rom, 0x11D49C + i * 32) for i in range(4)]
    images["sega"] = render_map(sega_tiles, sw, sh, swords, sega_pal).convert("RGB")

    sti_tiles, sti_end = decompress_tiles(rom, STI_TILES)
    # STI map is the compressed map immediately after its tiles.
    mw, mh, mwords, _ = decompress_map(rom, sti_end)
    sti_pal = [palette(rom, 0x11E402 + i * 32) for i in range(4)]
    images["sti"] = render_map(sti_tiles, mw, mh, mwords, sti_pal).convert("RGB")

    title_tiles, title_end = decompress_tiles(rom, TITLE_TILES)
    title_pal = [palette(rom, TITLE_PAL + i * 32) for i in range(4)]
    # The 40x28 title nametable is the compressed map that follows the tiles.
    # Laying the decompressed tiles out in reading order shears the picture.
    tw, th, twords, map_end = decompress_map(rom, title_end)
    title = render_map(title_tiles, tw, th, twords, title_pal).convert("RGBA")
    lw, lh, lwords = raw_map(rom, TITLE_LOGO_MAP if TITLE_LOGO_MAP else map_end)
    logo = render_map(title_tiles, lw, lh, lwords, title_pal, transparent=True)
    # Plane width 64 places the logo at tile (5, 14).
    title.alpha_composite(logo, (5 * 8, 14 * 8))
    images["title"] = title.convert("RGB")
    images["logo"] = logo

    menu_tiles, _ = decompress_tiles(rom, MENU_TILES)
    menu_pal = [palette(rom, MENU_PAL + i * 32) for i in range(4)]
    for name, addr in (("menu", MENU_MAP_A), ("menu_options", MENU_MAP_B)):
        w, h, words, _ = decompress_map(rom, addr)
        images[name] = render_map(menu_tiles, w, h, words, menu_pal).convert("RGB")

    font = rom[FONT_TILES : FONT_TILES + 2176]
    font_img = Image.new("RGBA", (16 * 8, 8 * 8), (0, 0, 0, 0))
    fpx = font_img.load()
    white = [(0, 0, 0), (255, 255, 255)] + [(200, 200, 200)] * 14
    for i in range(min(128, len(font) // 32)):
        blit_tile(fpx, font[i * 32 : i * 32 + 32], white, (i % 16) * 8, (i // 16) * 8, key=0)
    images["font"] = font_img
    return images


def render_page(rom: bytes, decoder: TileDecoder, header: int) -> tuple[Image.Image, dict]:
    map_addr = be32(rom, header)
    bank = be32(rom, header + 4)
    pal_addr = be32(rom, header + 16)
    width = be16(rom, map_addr)
    height = be16(rom, map_addr + 2)
    pals = [palette(rom, pal_addr + i * 32) for i in range(4)]
    tiles: dict[int, bytes] = {}
    records = max(1, (be16(rom, bank) - 2) // 6)
    for batch in range(records):
        try:
            data = decoder.decode(bank, batch)
        except Exception:
            break
        for t in range(len(data) // 32):
            tiles[batch * 32 + t] = data[t * 32 : t * 32 + 32]
    img = Image.new("RGB", (width * 8, height * 8), pals[0][0])
    px = img.load()
    base = map_addr + 4
    for ty in range(height):
        for tx in range(width):
            word = be16(rom, base + (ty * width + tx) * 2)
            # Custom page-map word, converted by the ROM at 0x1CE872:
            #   tile  = word & 0x0FFF
            #   flags = ((word - tile) >> 1) & 0xB800
            # which yields hflip=bit12, vflip=bit13, palette line=bit14.
            tid = word & 0x0FFF
            tile = tiles.get(tid)
            if not tile:
                continue
            pal = pals[1 if (word & 0x4000) else 0]
            blit_tile(
                px,
                tile,
                pal,
                tx * 8,
                ty * 8,
                flipx=bool(word & 0x1000),
                flipy=bool(word & 0x2000),
            )
    panel_count = be16(rom, header + 20)
    panels = []
    for i in range(panel_count):
        p = be32(rom, header + 22 + i * 4)
        panels.append(
            {
                "x": be16(rom, p),
                "y": be16(rom, p + 2),
                "w": be16(rom, p + 4),
                "h": be16(rom, p + 6),
            }
        )
    meta = {"width": width * 8, "height": height * 8, "panels": panels, "header": header}
    return img, meta


def sprite_palette(rom: bytes, flags: int, frame: int = -1) -> list[tuple[int, int, int]]:
    # Sprite mappings store the VDP palette line in bits 13-14. Episode 1 loads
    # those lines from the CRAM copies at SKETCH_PAL and ENEMY_PAL.
    if 1072 <= frame <= 1074:
        return palette(rom, ARROW_PAL)
    line = flags & 0x6000
    if line == 0x6000:
        return palette(rom, SKETCH_PAL)
    if line == 0x4000:
        return palette(rom, ENEMY_PAL)
    if line == 0x2000:
        return palette(rom, LINE1_PAL)
    return palette(rom, EP1_PAL)


def paint_exit_arrow(img: Image.Image) -> None:
    """Exit arrows pulse bright yellow with a black comic outline."""
    px = img.load()
    yellow = (252, 216, 36, 255)
    black = (0, 0, 0, 255)
    w, h = img.size
    solid = []
    for y in range(h):
        for x in range(w):
            if px[x, y][3] > 0:
                solid.append((x, y))
    solid_set = set(solid)
    for x, y in solid:
        edge = False
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            if (x + dx, y + dy) not in solid_set:
                edge = True
                break
        px[x, y] = black if edge else yellow


def make_sheet(frames: dict[int, Image.Image], ids, cols: int, cell: int = 96) -> Image.Image:
    ids = list(ids)
    rows = (len(ids) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * cell, rows * cell), (0, 0, 0, 0))
    for i, fi in enumerate(ids):
        img = frames.get(fi)
        if img is None:
            continue
        fitted = img.copy()
        fitted.thumbnail((cell - 4, cell - 4), Image.Resampling.NEAREST)
        x = (i % cols) * cell + (cell - fitted.width) // 2
        y = (i // cols) * cell + (cell - fitted.height) // 2
        sheet.paste(fitted, (x, y), fitted)
    return sheet


def assemble_frame(rom: bytes, decoder: TileDecoder, frame: int) -> tuple[Image.Image, dict] | None:
    """Assemble one mapping onto a canvas large enough for the ROM's piece offsets."""
    ptr = be32(rom, FRAME_PTRS + frame * 4)
    if ptr <= 0 or ptr + 8 >= len(rom):
        return None
    rel = rom[ptr]
    if rel < 6 or rel > 64:
        return None
    base = ptr + rel
    if base + 2 >= len(rom):
        return None
    count = be16(rom, base)
    if count > 24:
        return None
    pieces = []
    flags = 0x6000
    for i in range(count + 1):
        po = base + 2 + i * 10
        if po + 10 > len(rom):
            return None
        sp = be16(rom, po)
        y = s16(be16(rom, po + 2))
        tile = be16(rom, po + 4)
        flags = be16(rom, po + 6)
        x = s16(be16(rom, po + 8))
        if sp + 6 > len(rom):
            return None
        wp = be16(rom, sp + 2)
        hp = be16(rom, sp + 4)
        if not (0 < wp <= 64 and 0 < hp <= 64):
            return None
        pieces.append((x, y, tile, wp, hp))
    pal = sprite_palette(rom, flags, frame)
    # Measured mapping extents are about x -99..126, y -175..119.
    canvas_w, canvas_h = 256, 320
    ox, oy = 112, 192
    img = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    px = img.load()
    for x, y, tile, wp, hp in pieces:
        idx = tile >> 4
        sub = tile & 0x0F
        if idx >= 2626:
            continue
        data = decoder.decode(SPRITE_BANK, idx)
        wt, ht = wp // 8, hp // 8
        for col in range(wt):
            for row in range(ht):
                t = sub + col * ht + row
                if (t + 1) * 32 > len(data):
                    continue
                tileb = data[t * 32 : t * 32 + 32]
                for yy in range(8):
                    for xx in range(8):
                        b = tileb[yy * 4 + xx // 2]
                        v = (b >> 4) if xx % 2 == 0 else (b & 0xF)
                        if not v:
                            continue
                        X = ox + x + col * 8 + xx
                        Y = oy + y + row * 8 + yy
                        if 0 <= X < canvas_w and 0 <= Y < canvas_h:
                            px[X, Y] = pal[v] + (255,)
    if 1072 <= frame <= 1074:
        paint_exit_arrow(img)
    bbox = img.getbbox()
    if not bbox:
        return img, {"w": 1, "h": 1, "ox": 0, "oy": 0}
    pad = 1
    left = max(0, bbox[0] - pad)
    top = max(0, bbox[1] - pad)
    right = min(canvas_w, bbox[2] + pad)
    bottom = min(canvas_h, bbox[3] + pad)
    cropped = img.crop((left, top, right, bottom))
    return cropped, {"w": cropped.width, "h": cropped.height, "ox": ox - left, "oy": oy - top}


def write_wav(path: Path, samples: bytes, rate: int):
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "w") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(1)
        wav.setframerate(rate)
        wav.writeframes(samples)


def sample_rate(flag: int) -> int:
    # GEMS timer A setup from the Z80 driver, PAL YM clock.
    n = flag & 0x0F
    a = (-n) & 0xFF
    a = (a >> 1) | (0x80 if a & 0x80 else 0)  # placeholder replaced below
    # arithmetic shifts
    def sra(v):
        return (v >> 1) | (0x80 if v & 0x80 else 0)

    hi = sra(sra((-n) & 0xFF))
    lo = ((-n) & 0xFF) & 3
    timer = ((hi & 0xFF) << 2) | lo
    ym = 53203424 / 7
    period = max(1, 1024 - timer)
    return int(ym / (144 * period))


def decode_compressed(zrom: bytes, data: bytes) -> bytes:
    from z80mini import Z80

    mem = bytearray(65536)
    mem[0 : len(zrom)] = zrom
    mem[0x3000 : 0x3000 + len(data)] = data
    cpu = Z80(mem)
    cpu.d = 0x30
    cpu.e = 0
    cpu.b = 0x27
    mem[0x03E9] = 0x80
    mem[0x03EE] = 0x10
    cpu.a = data[0] if data else 0x80
    cpu.pc = 0x03E5
    prev_e = 0
    start = 0x3000
    try:
        while cpu.steps < len(data) * 120 + 2000:
            cpu.step()
            if cpu.e < prev_e:
                cpu.d = (cpu.d + 1) & 0xFF
            prev_e = cpu.e
            ptr = (cpu.d << 8) | cpu.e
            if ptr >= start + len(data) and cpu.dac:
                break
    except Exception:
        pass
    return bytes(cpu.dac)


def extract_samples(rom: bytes) -> list[dict]:
    zrom = rom[GEMS_Z80:0x5058]
    out = []
    bank = GEMS_SAMPLES
    audio = ORIG / "audio"
    audio.mkdir(parents=True, exist_ok=True)
    for i in range(86):
        h = rom[bank + i * 12 : bank + i * 12 + 12]
        flag = h[0]
        ptr = h[1] | (h[2] << 8) | (h[3] << 16)
        length = h[6] | (h[7] << 8)
        if length == 0:
            continue
        raw = rom[bank + ptr : bank + ptr + length]
        if flag & 0x80:
            pcm = decode_compressed(zrom, raw)
        else:
            pcm = raw
        if not pcm:
            continue
        rate = sample_rate(flag)
        name = f"sample_{i:02d}.wav"
        write_wav(audio / name, pcm, rate)
        out.append({"id": i, "file": name, "rate": rate, "flag": flag, "compressed": bool(flag & 0x80)})
    return out


CMD_LEN = {
    0x60: 0,
    0x61: 1,
    0x62: 1,
    0x63: 0,
    0x64: 1,
    0x65: 0,
    0x66: 1,
    0x67: 1,
    0x68: 1,
    0x69: 1,
    0x6A: 1,
    0x6B: 1,
    0x6C: 2,
    0x6D: 0,
    0x6E: 1,
    0x6F: 2,
    0x70: 2,
    0x71: 4,
    0x72: 2,
}


def parse_channel(rom: bytes, start: int, limit: int = 8000):
    events = []
    pos = start
    duration = 6
    delay = 6
    tempo = 120
    patch = 0
    steps = 0
    loops = []
    while steps < limit and pos < len(rom):
        steps += 1
        cmd = rom[pos]
        pos += 1
        if cmd < 0x60:
            events.append(("note", cmd, duration, delay, patch))
            continue
        if cmd >= 0xC0:
            delay = cmd & 0x3F
            while pos < len(rom) and (rom[pos] & 0xC0) == 0xC0:
                delay = (delay << 6) | (rom[pos] & 0x3F)
                pos += 1
            continue
        if cmd >= 0x80:
            duration = cmd & 0x3F
            while pos < len(rom) and (rom[pos] & 0xC0) == 0x80:
                duration = (duration << 6) | (rom[pos] & 0x3F)
                pos += 1
            continue
        if cmd == 0x60:
            break
        if cmd == 0x61:
            patch = rom[pos]
            pos += 1
            continue
        if cmd == 0x68:
            tempo = rom[pos] + 40
            pos += 1
            events.append(("tempo", tempo))
            continue
        if cmd == 0x64:
            loops.append([rom[pos], pos + 1])
            pos += 1
            continue
        if cmd == 0x65:
            if loops:
                loops[-1][0] -= 1
                if loops[-1][0] != 0:
                    pos = loops[-1][1]
                else:
                    loops.pop()
            continue
        if cmd == 0x6F:
            rel = rom[pos] | (rom[pos + 1] << 8)
            if rel >= 0x8000:
                rel -= 0x10000
            pos = pos + 2 + rel
            continue
        pos += CMD_LEN.get(cmd, 0)
    return events, tempo


def render_sequence(rom: bytes, seq_index: int, samples: dict[int, tuple[bytes, int]], seconds: float = 36.0) -> bytes | None:
    first = rom[GEMS_SEQ] | (rom[GEMS_SEQ + 1] << 8)
    count = first // 2
    if seq_index >= count:
        return None
    ptr = rom[GEMS_SEQ + seq_index * 2] | (rom[GEMS_SEQ + seq_index * 2 + 1] << 8)
    base = GEMS_SEQ + ptr
    channels = rom[base]
    if channels == 0 or channels > 16:
        return None
    streams = []
    for i in range(channels):
        off = base + 1 + i * 3
        cptr = rom[off] | (rom[off + 1] << 8) | (rom[off + 2] << 16)
        streams.append(GEMS_SEQ + cptr)
    rate = 22050
    total = int(seconds * rate)
    mix = [0.0] * total
    tempo = 120
    parsed = []
    for stream in streams:
        events, t = parse_channel(rom, stream)
        tempo = t or tempo
        parsed.append(events)
    tick = rate * 60 / (tempo * 24)
    for events in parsed:
        t = 0.0
        for ev in events:
            if ev[0] == "tempo":
                tempo = ev[1]
                tick = rate * 60 / (tempo * 24)
                continue
            _, note, duration, delay, patch = ev
            start = int(t)
            length = max(1, int(max(1, duration) * tick))
            if start >= total:
                break
            freq = 440.0 * (2 ** ((note - 45) / 12.0))
            # Slight patch colour so channels are distinguishable.
            harmonic = 1.0 + (patch % 5) * 0.15
            for i in range(length):
                idx = start + i
                if idx >= total:
                    break
                env = min(1.0, i / 80.0) * (1.0 - (i / length) * 0.45)
                phase = 2 * math.pi * freq * idx / rate
                mix[idx] += 0.11 * env * (math.sin(phase) + 0.25 * math.sin(phase * harmonic))
            t += max(1, delay) * tick
            if t >= total:
                break
    # Normalize to unsigned 8-bit.
    peak = max(0.001, max(abs(v) for v in mix))
    pcm = bytes(max(0, min(255, int(128 + (v / peak) * 110))) for v in mix)
    return pcm


def modernize(img: Image.Image, scale: int = 3) -> Image.Image:
    """Upscale colour while keeping sprite alpha binary, so edges stay free of halos."""
    rgba = img.convert("RGBA")
    alpha = rgba.getchannel("A").resize(
        (rgba.width * scale, rgba.height * scale), Image.Resampling.NEAREST
    )
    rgb = rgba.convert("RGB").resize(
        (rgba.width * scale, rgba.height * scale), Image.Resampling.LANCZOS
    )
    rgb = ImageEnhance.Color(rgb).enhance(1.12)
    rgb = ImageEnhance.Contrast(rgb).enhance(1.08)
    out = rgb.convert("RGBA")
    out.putalpha(alpha)
    return out


def export_pages(rom: bytes) -> list[dict]:
    decoder = TileDecoder(rom)
    pages = []
    for i in range(6):
        header = be32(rom, LEVEL_TABLE + i * 4)
        page, meta = render_page(rom, decoder, header)
        save_png(page, ORIG / f"page_{i}.png")
        modern = MOD / f"page_{i}.png"
        modern.parent.mkdir(parents=True, exist_ok=True)
        modernize(page).save(modern)
        pages.append(meta)
        print("page", i, page.size, "panels", len(meta["panels"]))
    for man_path in (ORIG / "manifest.json", MOD / "manifest.json"):
        if not man_path.exists():
            continue
        manifest = json.loads(man_path.read_text())
        manifest["pages"] = pages
        man_path.write_text(json.dumps(manifest))
    ART.mkdir(parents=True, exist_ok=True)
    for key in ("page_0.png", "page_1.png"):
        shutil.copy2(ORIG / key, ART / key)
    return pages


def export_frames(rom: bytes) -> None:
    """Rebuild sprite frames and sheets without touching page or screen art."""
    decoder = TileDecoder(rom)
    frames_dir = ORIG / "frames"
    frames_dir.mkdir(exist_ok=True)
    frame_meta = []
    assembled: dict[int, Image.Image] = {}
    for fi in range(FRAME_COUNT):
        packed = assemble_frame(rom, decoder, fi)
        if packed is None:
            frame_meta.append(None)
            continue
        img, meta = packed
        save_png(img, frames_dir / f"{fi:04d}.png")
        frame_meta.append({"file": f"frames/{fi:04d}.png", **meta})
        assembled[fi] = img
    save_png(make_sheet(assembled, range(128), 16), ORIG / "sketch_sheet.png")
    save_png(make_sheet(assembled, range(616, 680), 16), ORIG / "enemy_sheet.png")

    for man_path in (ORIG / "manifest.json", MOD / "manifest.json"):
        if not man_path.exists():
            continue
        manifest = json.loads(man_path.read_text())
        manifest["frames"] = frame_meta
        man_path.write_text(json.dumps(manifest))

    # Modern frames only. Photoreal page and screen art stays in place.
    modern_frames = MOD / "frames"
    modern_frames.mkdir(parents=True, exist_ok=True)
    for src in list(frames_dir.glob("*.png")) + [ORIG / "sketch_sheet.png", ORIG / "enemy_sheet.png"]:
        rel = src.relative_to(ORIG)
        dst = MOD / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        modernize(Image.open(src)).save(dst)

    published = ROOT / "public" / "__cursor" / "assets"
    if published.exists():
        for src in list(frames_dir.glob("*.png")) + [ORIG / "sketch_sheet.png", ORIG / "enemy_sheet.png"]:
            rel = src.relative_to(ORIG)
            for mode_root, image in (
                (published / "original", Image.open(src)),
                (published / "modern", Image.open(MOD / rel)),
            ):
                dst = mode_root / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                image.save(dst)
        for man in ("original", "modern"):
            src_man = (ORIG if man == "original" else MOD) / "manifest.json"
            dst_man = published / man / "manifest.json"
            if src_man.exists() and dst_man.parent.exists():
                shutil.copy2(src_man, dst_man)
    print("frames", sum(1 for item in frame_meta if item))


def main():
    args = [a for a in sys.argv[1:] if a not in ("--pages-only", "--frames-only")]
    pages_only = "--pages-only" in sys.argv[1:]
    frames_only = "--frames-only" in sys.argv[1:]
    rom_path = Path(args[0] if args else "/tmp/comix-rom/comix_zone_eu.gen")
    rom = rom_path.read_bytes()
    if rom[0x100:0x110] != b"SEGA MEGA DRIVE ":
        raise SystemExit("not a Mega Drive ROM")
    ORIG.mkdir(parents=True, exist_ok=True)
    MOD.mkdir(parents=True, exist_ok=True)
    ART.mkdir(parents=True, exist_ok=True)
    if pages_only:
        export_pages(rom)
        print("done")
        return
    if frames_only:
        export_frames(rom)
        print("done")
        return

    screens = extract_screens(rom)
    for name, img in screens.items():
        save_png(img, ORIG / f"{name}.png")

    pages = export_pages(rom)
    export_frames(rom)

    samples = extract_samples(rom)
    print("samples", len(samples))

    music_dir = ORIG / "audio"
    rendered = []
    for seq in range(0, 24):
        pcm = render_sequence(rom, seq, {})
        if not pcm:
            continue
        name = f"music_{seq:02d}.wav"
        write_wav(music_dir / name, pcm, 22050)
        rendered.append(name)
    print("music", rendered)

    manifest = {
        "screens": {k: f"{k}.png" for k in screens},
        "pages": pages,
        "frames": frame_meta,
        "samples": samples,
        "music": rendered,
        "nativeFps": 50,
        "resolution": [320, 224],
    }
    (ORIG / "manifest.json").write_text(json.dumps(manifest))

    # Modern placeholders: high-res versions of every original PNG.
    for src in ORIG.rglob("*.png"):
        rel = src.relative_to(ORIG)
        dst = MOD / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        modernize(Image.open(src)).save(dst)
    modern_audio = MOD / "audio"
    modern_audio.mkdir(parents=True, exist_ok=True)
    for wav in (ORIG / "audio").glob("*.wav"):
        shutil.copy2(wav, modern_audio / wav.name)
    shutil.copy2(ORIG / "manifest.json", MOD / "manifest.json")

    keys = [
        "title.png",
        "menu.png",
        "menu_options.png",
        "page_0.png",
        "page_1.png",
        "sketch_sheet.png",
        "enemy_sheet.png",
        "font.png",
        "logo.png",
        "sega.png",
    ]
    modern_manifest = {
        "note": "Placeholder modern art. Replace these files with photorealistic versions; keep the same relative paths.",
        "scale": 3,
        "assets": [],
    }
    for key in keys:
        src = ORIG / key
        if not src.exists():
            continue
        modern_manifest["assets"].append(
            {
                "key": key,
                "original": f"public/assets/original/{key}",
                "modern": f"public/assets/modern/{key}",
                "reference": key,
            }
        )
        shutil.copy2(src, ART / key)
    (ART / "modern-assets-manifest.json").write_text(json.dumps(modern_manifest, indent=2))
    (ROOT / "modern-assets-manifest.json").write_text(json.dumps(modern_manifest, indent=2))
    print("done")


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    main()
