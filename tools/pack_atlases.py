#!/usr/bin/env python3
"""Pack sprite frames into a few atlas PNGs so published storage stays under the file limit."""

from __future__ import annotations

import json
import os
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAX_SIZE = 4096
PAD = 1


def pack_mode(mode: str) -> None:
    frame_dir = os.path.join(ROOT, "public", "assets", mode, "frames")
    out_dir = os.path.join(ROOT, "public", "assets", mode)
    names = sorted(name for name in os.listdir(frame_dir) if name.endswith(".png"))
    sprites: list[tuple[str, Image.Image]] = []
    for name in names:
        image = Image.open(os.path.join(frame_dir, name)).convert("RGBA")
        sprites.append((name, image))
    sprites.sort(key=lambda item: (-item[1].size[1], -item[1].size[0], item[0]))

    atlases: list[Image.Image] = []
    placements: dict[str, dict[str, int]] = {}
    sheet = Image.new("RGBA", (MAX_SIZE, MAX_SIZE), (0, 0, 0, 0))
    atlas_index = 0
    x = y = row_h = 0

    def flush() -> None:
        nonlocal sheet, atlas_index, x, y, row_h
        # Crop unused rows so the stored atlas stays close to the packed art.
        used_h = min(MAX_SIZE, max(1, y + row_h))
        atlases.append(sheet.crop((0, 0, MAX_SIZE, used_h)))
        atlas_index += 1
        sheet = Image.new("RGBA", (MAX_SIZE, MAX_SIZE), (0, 0, 0, 0))
        x = y = row_h = 0

    for name, image in sprites:
        w, h = image.size
        if w > MAX_SIZE or h > MAX_SIZE:
            raise SystemExit(f"{mode}/{name} is larger than the atlas")
        if x + w > MAX_SIZE:
            x = 0
            y += row_h + PAD
            row_h = 0
        if y + h > MAX_SIZE:
            flush()
        sheet.paste(image, (x, y))
        placements[name] = {"atlas": atlas_index, "x": x, "y": y, "w": w, "h": h}
        x += w + PAD
        row_h = max(row_h, h)

    if placements and (not atlases or any(item["atlas"] == atlas_index for item in placements.values())):
        flush()

    for index, atlas in enumerate(atlases):
        path = os.path.join(out_dir, f"atlas_{index}.png")
        atlas.save(path, optimize=True)
        print(f"{mode} atlas_{index}.png {atlas.size[0]}x{atlas.size[1]} {os.path.getsize(path)} bytes")

    meta = {"atlases": [f"atlas_{index}.png" for index in range(len(atlases))], "frames": placements}
    with open(os.path.join(out_dir, "frames_atlas.json"), "w", encoding="utf-8") as handle:
        json.dump(meta, handle, separators=(",", ":"))
    print(f"{mode} packed {len(placements)} frames into {len(atlases)} atlases")


def main() -> None:
    for mode in ("original", "modern"):
        pack_mode(mode)


if __name__ == "__main__":
    main()
