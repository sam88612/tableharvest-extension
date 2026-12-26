#!/usr/bin/env python3
"""Generate crisp PNG icons (RGBA) and Chrome Web Store promo/screenshot assets (24-bit RGB) for TableHarvest."""

import math
import os
import struct
import zlib


def write_png(path, width, height, pixels, rgba=True):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    channels = 4 if rgba else 3
    color_type = 6 if rgba else 2
    raw = bytearray()
    stride = width * channels
    for y in range(height):
        raw.append(0)
        start = y * stride
        raw.extend(pixels[start : start + stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(png)


def clamp(v):
    return max(0, min(255, int(v)))


def rounded_rect_sdf(px, py, x0, y0, x1, y1, r):
    cx = (x0 + x1) / 2.0
    cy = (y0 + y1) / 2.0
    hx = (x1 - x0) / 2.0 - r
    hy = (y1 - y0) / 2.0 - r
    qx = abs(px - cx) - hx
    qy = abs(py - cy) - hy
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - r


def draw_icon(size):
    buf = bytearray(size * size * 4)
    for y in range(size):
        ny = y / size
        for x in range(size):
            nx = x / size
            d_outer = rounded_rect_sdf(nx, ny, 0.04, 0.04, 0.96, 0.96, 0.22)
            alpha = max(0.0, min(1.0, (0.015 - d_outer) * size * 0.85))
            if alpha <= 0:
                continue

            # Teal -> Emerald -> Cyan gradient
            t = (nx + ny) * 0.5
            r = 15 * (1 - t) + 14 * t
            g = 118 * (1 - t) + 165 * t
            b = 110 * (1 - t) + 233 * t

            # Clean white spreadsheet grid icon inside
            d_tbl = rounded_rect_sdf(nx, ny, 0.19, 0.20, 0.81, 0.80, 0.08)
            if d_tbl < 0:
                if ny < 0.34:
                    r, g, b = 240, 253, 250
                else:
                    r, g, b = 15, 23, 42
                    # Grid cells
                    for ry0, ry1 in [(0.38, 0.55), (0.59, 0.76)]:
                        for rx0, rx1 in [(0.23, 0.48), (0.52, 0.77)]:
                            if rounded_rect_sdf(nx, ny, rx0, ry0, rx1, ry1, 0.025) < 0:
                                r, g, b = (45, 212, 191) if rx0 < 0.4 else (56, 189, 248)

            idx = (y * size + x) * 4
            buf[idx] = clamp(r)
            buf[idx + 1] = clamp(g)
            buf[idx + 2] = clamp(b)
            buf[idx + 3] = clamp(alpha * 255)
    return buf


def draw_promo_tile(w=440, h=280):
    buf = bytearray(w * h * 3)
    for y in range(h):
        ny = y / h
        for x in range(w):
            nx = x / w
            t = nx * 0.7 + ny * 0.3
            r = 13 * (1 - t) + 14 * t
            g = 148 * (1 - t) + 116 * t
            b = 136 * (1 - t) + 184 * t

            # Spreadsheet card mockup
            d_card = rounded_rect_sdf(nx, ny, 0.12, 0.14, 0.88, 0.86, 0.05)
            if d_card < 0:
                r, g, b = 15, 23, 42
                if ny < 0.27:
                    r, g, b = 20, 184, 166
                else:
                    # 4 rows x 3 cols
                    for row_i in range(4):
                        ry0 = 0.31 + row_i * 0.125
                        ry1 = ry0 + 0.085
                        for col_i in range(3):
                            rx0 = 0.16 + col_i * 0.23
                            rx1 = rx0 + 0.20
                            if rounded_rect_sdf(nx, ny, rx0, ry0, rx1, ry1, 0.015) < 0:
                                r, g, b = (30, 41, 59) if row_i % 2 == 0 else (38, 52, 74)
                                if col_i == 2:
                                    r, g, b = 45, 212, 191

            idx = (y * w + x) * 3
            buf[idx] = clamp(r)
            buf[idx + 1] = clamp(g)
            buf[idx + 2] = clamp(b)
    return buf


def draw_store_screenshot(w=640, h=400):
    """24-bit RGB screenshot showing a webpage table highlighted + TableHarvest popup exporting to Excel/CSV."""
    buf = bytearray(w * h * 3)
    for y in range(h):
        ny = y / h
        for x in range(w):
            nx = x / w
            # Browser webpage backdrop (light clean page)
            r, g, b = 241, 245, 249
            if ny < 0.09:
                r, g, b = 30, 41, 59
            else:
                # Highlighted webpage table on the left
                d_wt = rounded_rect_sdf(nx, ny, 0.04, 0.16, 0.56, 0.88, 0.02)
                if d_wt < 0:
                    r, g, b = 255, 255, 255
                    if ny < 0.24:
                        r, g, b = 226, 232, 240
                    else:
                        for row_i in range(6):
                            ry0 = 0.27 + row_i * 0.095
                            if ry0 < ny < ry0 + 0.055 and 0.07 < nx < 0.53:
                                r, g, b = 203, 213, 225
                if abs(d_wt) < 0.006:
                    r, g, b = 20, 184, 166

                # TableHarvest dark popup overlaid on the right
                d_pop = rounded_rect_sdf(nx, ny, 0.44, 0.12, 0.96, 0.92, 0.025)
                if d_pop < 0:
                    r, g, b = 11, 17, 32
                    if ny < 0.21:
                        r, g, b = 17, 24, 39
                    # Filter & select bar
                    if rounded_rect_sdf(nx, ny, 0.47, 0.23, 0.93, 0.29, 0.01) < 0:
                        r, g, b = 30, 41, 59
                    # Preview grid inside popup
                    if rounded_rect_sdf(nx, ny, 0.47, 0.33, 0.93, 0.77, 0.012) < 0:
                        r, g, b = 15, 23, 42
                        if ny < 0.40:
                            r, g, b = 15, 118, 110
                        else:
                            for ri in range(5):
                                ry = 0.43 + ri * 0.065
                                if ry < ny < ry + 0.036:
                                    for ci in range(3):
                                        rx = 0.49 + ci * 0.145
                                        if rx < nx < rx + 0.12:
                                            r, g, b = (56, 189, 248) if ci == 0 else (148, 163, 184)
                    # Bottom Export Buttons (Copy for Sheets, Excel, CSV, JSON)
                    if rounded_rect_sdf(nx, ny, 0.47, 0.81, 0.67, 0.88, 0.012) < 0:
                        r, g, b = 20, 184, 166
                    if rounded_rect_sdf(nx, ny, 0.69, 0.81, 0.80, 0.88, 0.012) < 0:
                        r, g, b = 30, 41, 59
                    if rounded_rect_sdf(nx, ny, 0.82, 0.81, 0.93, 0.88, 0.012) < 0:
                        r, g, b = 30, 41, 59

            idx = (y * w + x) * 3
            buf[idx] = clamp(r)
            buf[idx + 1] = clamp(g)
            buf[idx + 2] = clamp(b)
    return buf


if __name__ == "__main__":
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for sz in (16, 32, 48, 128):
        write_png(os.path.join(root, "icons", f"icon-{sz}.png"), sz, sz, draw_icon(sz), rgba=True)
    write_png(os.path.join(root, "store-assets", "promo-440x280.png"), 440, 280, draw_promo_tile(440, 280), rgba=False)
    write_png(os.path.join(root, "store-assets", "screenshot-1280x800.png"), 640, 400, draw_store_screenshot(640, 400), rgba=False)
    print("Generated TableHarvest icons, 24-bit RGB promo tile, and store screenshot.")
