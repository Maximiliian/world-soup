"""T1/T3: офлайн-подготовка слоя рельефа для карт v2.

Модуль используется из build_maps.py и требует numpy, Pillow (сохранение PNG),
tifffile + zarr + imagecodecs (ленивое чтение тайлов Köppen-Geiger GeoTIFF).
В рантайм игры ничего из этого не попадает: на выходе — PNG-подложка и числа.
"""
from __future__ import annotations

import struct
import zlib
from pathlib import Path

import numpy as np

# Классы Köppen-Geiger (Beck et al. 2018) -> игровые биомы:
# 0 вода, 1 равнины, 2 леса, 3 пустыня, 4 горы, 5 тундра/лёд,
# 6 джунгли, 7 саванна, 8 тайга.
KG_TO_BIOME = np.zeros(31, dtype=np.uint8)
for _cls, _b in {
    1: 6, 2: 6, 3: 7,            # A: тропики
    4: 3, 5: 3, 6: 7, 7: 1,      # B: сухой климат
    8: 1, 9: 2, 10: 2,           # C: средиземноморский
    11: 2, 12: 2, 13: 8,         # C: сухая зима
    14: 2, 15: 2, 16: 8,         # C: без сухого сезона
    17: 1, 18: 2, 19: 8, 20: 8,  # D: сухое лето
    21: 2, 22: 2, 23: 8, 24: 8,  # D: сухая зима
    25: 2, 26: 2, 27: 8, 28: 8,  # D: без сухого сезона
    29: 5, 30: 5,                # E: полярный
}.items():
    KG_TO_BIOME[_cls] = _b


def kg_biome(kg: np.ndarray) -> np.ndarray:
    return KG_TO_BIOME[np.clip(kg, 0, 30)]


# ------------------------------------------------------------------ Köppen raster

class KgReader:
    """Ленивое чтение классов Köppen-Geiger из тайлового GeoTIFF (тайлы 2160x4320)."""

    def __init__(self, path):
        import tifffile
        import zarr
        store = tifffile.TiffFile(str(path)).aszarr()
        self._z = zarr.open(store, mode="r")
        self.H, self.W = self._z.shape
        self.th, self.tw = self._z.chunks
        self._cache = {}

    def _tile(self, ty, tx):
        key = (ty, tx)
        arr = self._cache.get(key)
        if arr is None:
            if len(self._cache) >= 12:
                self._cache.pop(next(iter(self._cache)))
            arr = np.asarray(self._z[ty * self.th:(ty + 1) * self.th, tx * self.tw:(tx + 1) * self.tw])
            self._cache[key] = arr
        return arr

    def sample(self, lon, lat):
        """lon, lat — 2D массивы одинаковой формы (равномерная equirect-сетка)."""
        lon = np.asarray(lon, dtype=np.float64)
        lat = np.asarray(lat, dtype=np.float64)
        H, W = lon.shape
        cols1 = np.clip(((lon[0] + 180.0) / 360.0 * self.W).astype(np.int32), 0, self.W - 1)
        rows1 = np.clip(((90.0 - lat[:, 0]) / 180.0 * self.H).astype(np.int32), 0, self.H - 1)
        out = np.zeros((H, W), dtype=np.uint8)
        ty0, ty1 = rows1[0] // self.th, rows1[-1] // self.th
        tx0, tx1 = cols1[0] // self.tw, cols1[-1] // self.tw
        for ty in range(ty0, ty1 + 1):
            r_lo, r_hi = ty * self.th, min(self.H, (ty + 1) * self.th)
            ri = np.nonzero((rows1 >= r_lo) & (rows1 < r_hi))[0]
            if len(ri) == 0:
                continue
            for tx in range(tx0, tx1 + 1):
                c_lo, c_hi = tx * self.tw, min(self.W, (tx + 1) * self.tw)
                ci = np.nonzero((cols1 >= c_lo) & (cols1 < c_hi))[0]
                if len(ci) == 0:
                    continue
                tile = self._tile(ty, tx)
                vals = tile[rows1[ri] - r_lo][:, cols1[ci] - c_lo]
                out[np.ix_(ri, ci)] = vals
        return out


# ------------------------------------------------------------------ ETOPO raster

class EtopoReader:
    """ETOPO 2022 60" GeoTIFF (10800x21600, тайлы 256x256 float32).
    Ленивое чтение тайлов через tifffile.aszarr + zarr (как и KgReader), билинейная выборка."""

    def __init__(self, path, cache_tiles=96):
        import tifffile
        import zarr
        self._z = zarr.open(tifffile.TiffFile(str(path)).aszarr(), mode="r")
        self.H, self.W = self._z.shape
        self.th, self.tw = self._z.chunks
        self.cache = {}
        self.order = []
        self.max_cache = cache_tiles

    def _tile(self, ty, tx):
        key = (ty, tx)
        t = self.cache.get(key)
        if t is None:
            r0, r1 = ty * self.th, min(self.H, (ty + 1) * self.th)
            c0, c1 = tx * self.tw, min(self.W, (tx + 1) * self.tw)
            t = np.asarray(self._z[r0:r1, c0:c1], dtype=np.float32)
            if len(self.cache) >= self.max_cache:
                self.cache.pop(self.order.pop(0), None)
            self.cache[key] = t
            self.order.append(key)
        return t

    def sample_grid(self, lon_line, lat_line, chunk_rows=128):
        """Билинейная выборка высот на равномерной сетке (lat_line по строкам, lon_line по столбцам).
        Тайлы декодируются по одному разу за проход (один проход по тайловым строкам)."""
        lon_line = np.asarray(lon_line, dtype=np.float64)
        lat_line = np.asarray(lat_line, dtype=np.float64)
        nrows, ncols = len(lat_line), len(lon_line)
        col_f = (lon_line + 180.0) * 60.0 - 0.5
        row_f = (90.0 - lat_line) * 60.0 - 0.5
        c0 = np.clip(np.floor(col_f).astype(np.int32), 0, self.W - 1)
        r0 = np.clip(np.floor(row_f).astype(np.int32), 0, self.H - 1)
        fx = np.clip(col_f - c0, 0.0, 1.0).astype(np.float32)
        fy = np.clip(row_f - r0, 0.0, 1.0).astype(np.float32)
        out = np.empty((nrows, ncols), dtype=np.float32)
        col_groups = []
        for tx in range(c0[0] // self.tw, c0[-1] // self.tw + 1):
            c_lo = tx * self.tw
            ci = np.nonzero((c0 >= c_lo) & (c0 < c_lo + self.tw))[0]
            if len(ci):
                loc = c0[ci] - c_lo
                col_groups.append((tx, ci, loc, np.minimum(loc + 1, self.tw - 1), fx[ci]))
        for ty in range(r0[0] // self.th, r0[-1] // self.th + 1):
            r_lo = ty * self.th
            ri = np.nonzero((r0 >= r_lo) & (r0 < r_lo + self.th))[0]
            if len(ri) == 0:
                continue
            for s in range(0, len(ri), chunk_rows):
                rs = ri[s:s + chunk_rows]
                loc_r = r0[rs] - r_lo
                loc_r1 = np.minimum(loc_r + 1, self.th - 1)
                wy = fy[rs]
                row_out = np.empty((len(rs), ncols), dtype=np.float32)
                for tx, ci, cl, cl1, wx in col_groups:
                    tile = self._tile(ty, tx)
                    v00 = tile[np.ix_(loc_r, cl)]
                    v01 = tile[np.ix_(loc_r, cl1)]
                    v10 = tile[np.ix_(loc_r1, cl)]
                    v11 = tile[np.ix_(loc_r1, cl1)]
                    top = v00 * (1.0 - wx) + v01 * wx
                    bot = v10 * (1.0 - wx) + v11 * wx
                    row_out[:, ci] = top * (1.0 - wy[:, None]) + bot * wy[:, None]
                out[rs] = row_out
        out = np.where((out > -9500.0) & np.isfinite(out), out, np.float32(-12000.0))
        return out

    def sample_nearest(self, rows1, cols1, out):
        """out[i, j] = ETOPO[rows1[i], cols1[j]] (ближайший пиксель; rows1/cols1 — 1D int-массивы)."""
        rows1 = np.asarray(rows1, dtype=np.int32)
        cols1 = np.asarray(cols1, dtype=np.int32)
        col_groups = []
        for tx in range(cols1[0] // self.tw, cols1[-1] // self.tw + 1):
            c_lo = tx * self.tw
            ci = np.nonzero((cols1 >= c_lo) & (cols1 < c_lo + self.tw))[0]
            if len(ci):
                col_groups.append((tx, ci, cols1[ci] - c_lo))
        for ty in range(rows1[0] // self.th, rows1[-1] // self.th + 1):
            r_lo = ty * self.th
            ri = np.nonzero((rows1 >= r_lo) & (rows1 < r_lo + self.th))[0]
            if len(ri) == 0:
                continue
            lr = rows1[ri] - r_lo
            for tx, ci, lc in col_groups:
                tile = self._tile(ty, tx)
                out[np.ix_(ri, ci)] = tile[np.ix_(lr, lc)]


# ------------------------------------------------------------------ helpers

def blur(a, passes=2):
    """Мягкое сглаживание [1,2,1]/4 по обеим осям (edge padding)."""
    a = a.astype(np.float32, copy=True)
    for _ in range(passes):
        p = np.pad(a, ((0, 0), (1, 1)), mode="edge")
        a = (p[:, :-2] + 2.0 * p[:, 1:-1] + p[:, 2:]) * 0.25
        p = np.pad(a, ((1, 1), (0, 0)), mode="edge")
        a = (p[:-2] + 2.0 * p[1:-1] + p[2:]) * 0.25
    return a


def value_noise(shape, cell, seed):
    """Детерминированный билинейный value-noise в диапазоне [0, 1]."""
    H, W = shape
    cell = max(2, int(cell))
    gy, gx = H // cell + 3, W // cell + 3
    rng = np.random.default_rng(seed)
    grid = rng.random((gy, gx), dtype=np.float32)
    ys = np.arange(H, dtype=np.float32) / cell
    xs = np.arange(W, dtype=np.float32) / cell
    y0 = ys.astype(np.int32)
    x0 = xs.astype(np.int32)
    fy = (ys - y0)[:, None]
    fx = (xs - x0)[None, :]
    fy = fy * fy * (3.0 - 2.0 * fy)
    fx = fx * fx * (3.0 - 2.0 * fx)
    a = grid[y0][:, x0]
    b = grid[y0][:, x0 + 1]
    c = grid[y0 + 1][:, x0]
    d = grid[y0 + 1][:, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def downsample4(arr, gh, gw):
    """Привести массив terrain-разрешения к сетке (gh*4, gw*4) ближайшей выборкой."""
    H, W = arr.shape
    iy = np.minimum(H - 1, ((np.arange(gh * 4) + 0.5) * (H / (gh * 4.0))).astype(np.int32))
    ix = np.minimum(W - 1, ((np.arange(gw * 4) + 0.5) * (W / (gw * 4.0))).astype(np.int32))
    return arr[iy][:, ix]


# ------------------------------------------------------------------ colours / shading

BIOME_RGB = {
    1: (152, 186, 112),  # равнины
    2: (96, 144, 88),    # леса
    3: (224, 203, 150),  # пустыня
    4: (150, 140, 128),  # горы (скала)
    5: (202, 214, 212),  # тундра
    6: (64, 138, 82),    # джунгли
    7: (204, 194, 110),  # саванна
    8: (80, 120, 100),   # тайга
}
SNOW_RGB = (242, 247, 251)
ICE_RGB = (230, 241, 248)
OCEAN_RGB = (30, 62, 104)


def render_rgb(elev, biome, kg, lat_abs, px_x, px_y, seed):
    """Гипсометрическая окраска + снег/лёд + отмывка рельефа (hillshade). Возвращает uint8 (H, W, 3)."""
    H, W = elev.shape
    e = blur(elev, 2)

    rgb = np.empty((H, W, 3), dtype=np.float32)
    for k, col in BIOME_RGB.items():
        m = biome == k
        if m.any():
            rgb[m] = col
    # на всякий случай (неизвестный биом) — равнины
    m0 = rgb[:, :, 0] == 0
    if m0.any():
        rgb[m0] = BIOME_RGB[1]

    # Высотная тонировка: низины чуть темнее/насыщеннее, высокогорья светлее
    t = np.clip(e / 3200.0, 0.0, 1.0)
    n1 = value_noise((H, W), max(6, W // 150), seed)
    n2 = value_noise((H, W), max(3, W // 520), seed + 17)
    tint = 0.87 + 0.21 * t + (n1 - 0.5) * 0.055 + (n2 - 0.5) * 0.035
    rgb *= tint[:, :, None]

    # Снег по высоте/широте; лёд (EF) — всегда снежно-голубой
    snow = smoothstep(-140.0, 260.0, e - np.maximum(280.0, 4900.0 - lat_abs * 50.0))
    ice = kg == 30
    snow = np.where(ice, 1.0, snow)
    snow = np.clip(snow, 0.0, 1.0)
    snow_col = np.empty((H, W, 3), dtype=np.float32)
    snow_col[:, :, 0] = ICE_RGB[0] * 0.3 + SNOW_RGB[0] * 0.7
    snow_col[:, :, 1] = ICE_RGB[1] * 0.3 + SNOW_RGB[1] * 0.7
    snow_col[:, :, 2] = ICE_RGB[2] * 0.3 + SNOW_RGB[2] * 0.7
    snow_col *= (0.94 + 0.10 * n1)[:, :, None]
    rgb = rgb * (1.0 - snow[:, :, None]) + snow_col * snow[:, :, None]

    # Отмывка: наклон по высотам (по blur-полю), свет с северо-запада
    ex = np.pad(e, ((0, 0), (2, 2)), mode="edge")
    dzdx = (ex[:, 4:] - ex[:, :-4]) / (4.0 * px_x)
    ey = np.pad(e, ((2, 2), (0, 0)), mode="edge")
    dzdy = (ey[4:, :] - ey[:-4, :]) / (4.0 * px_y)
    gx = np.clip(dzdx, -1.8, 1.8)
    gy = np.clip(dzdy, -1.8, 1.8)
    norm = np.sqrt(gx * gx + gy * gy + 1.0)
    dot = (0.5 * gx + 0.5 * gy + 0.70710678) / norm
    rel = dot / 0.70710678
    shade = np.where(rel >= 1.0, 1.0 + 0.40 * (rel - 1.0), 1.0 - 0.60 * (1.0 - rel))
    shade = np.clip(shade, 0.40, 1.42)
    rgb *= shade[:, :, None]

    return np.clip(rgb + 0.5, 0, 255).astype(np.uint8)


def save_png(rgb, path):
    from PIL import Image
    Image.fromarray(rgb, "RGB").save(path, optimize=True)


# ------------------------------------------------------------------ Pangea / procedural

def procedural_pangea(land_hi, seed):
    """Процедурный рельеф для Pangea: внутриконтинентальное плато + связные горные пояса (ridged noise)."""
    H, W = land_hi.shape
    m = land_hi.astype(np.float32)
    # приближение «расстояния до берега»: многократное размытие маски
    c = blur(blur(blur(m, 8), 8), 8)
    inland = smoothstep(0.50, 0.78, c)

    n_lo = value_noise((H, W), max(90, W // 10), seed + 9)       # ~200 px: расположение поясов
    n_big = value_noise((H, W), max(40, W // 26), seed)          # ~77 px
    n_mid = value_noise((H, W), max(20, W // 60), seed + 3)      # ~33 px
    n_hi = value_noise((H, W), max(10, W // 120), seed + 5)      # ~17 px: гребни
    belt = smoothstep(0.52, 0.74, 0.62 * n_lo + 0.38 * n_big)
    r = 0.60 * n_mid + 0.40 * n_hi
    ridge = (1.0 - np.abs(2.0 * r - 1.0)) ** 2.2
    hills = 110.0 + inland * 480.0 + (n_big - 0.5) * 300.0 * inland
    elev = hills + inland * belt * (ridge * 2350.0 + 250.0)
    elev = np.where(land_hi, np.maximum(elev, 15.0), -100.0).astype(np.float32)
    return elev, inland


# ------------------------------------------------------------------ conversion

def biome_override_mountains(biome, elev, kg, thresh=1500.0):
    return np.where((elev > thresh) & (kg != 30), np.uint8(4), biome).astype(np.uint8)


def fill_water_biome(biome, lat_abs):
    """Пиксели, где KG говорит «вода», а суша по контуру есть (расхождение берега): прибрежный биом."""
    fallback = np.where(lat_abs > 66.0, np.uint8(5), np.where(lat_abs > 55.0, np.uint8(8), np.uint8(1)))
    return np.where(biome == 0, fallback, biome).astype(np.uint8)


def logical_grid(land_hi, biome_px, elev, gh, gw):
    """Логическая сетка: суша (покрытие > 0), биом большинством, горы по высоте.
    Возвращает (biomes bytearray, land_cells set, elev_mean)."""
    l4 = downsample4(land_hi.astype(np.uint8), gh, gw).reshape(gh, 4, gw, 4)
    cell_land = l4.any(axis=(1, 3))
    b4 = downsample4(biome_px, gh, gw).reshape(gh, 4, gw, 4)
    l4f = l4.astype(np.float32)
    best = np.zeros((gh, gw), dtype=np.uint8)
    best_cnt = np.zeros((gh, gw), dtype=np.float32)
    for k in range(1, 9):
        cnt = ((b4 == k) * l4f).sum(axis=(1, 3))
        if k == 4:
            cnt = cnt * 1.6  # горы чуть охотнее попадают в логический биом
        upd = cnt > best_cnt
        best = np.where(upd, np.uint8(k), best)
        best_cnt = np.where(upd, cnt, best_cnt)
    best = np.where(best == 0, np.uint8(1), best)
    best = np.where(cell_land, best, np.uint8(0)).astype(np.uint8)
    e4 = downsample4(elev.astype(np.float32), gh, gw).reshape(gh, 4, gw, 4)
    elev_mean = e4.mean(axis=(1, 3))
    # высокие плато/хребты, которые не набрали большинство пикселей, тоже горы
    best = np.where(cell_land & (elev_mean > 1350.0) & (best != 5), np.uint8(4), best).astype(np.uint8)
    return bytearray(best.reshape(-1).tobytes()), cell_land, elev_mean


def ensure_polygon_cells(cell_land, polygons, width, height, gw, gh):
    """Каждый векторный полигон (остров) должен иметь хотя бы одну логическую клетку."""
    cw, ch = width / gw, height / gh
    forced = 0
    for poly in polygons:
        if not poly:
            continue
        ring = poly[0]
        if len(ring) < 3:
            continue
        mnx = min(p[0] for p in ring); mxx = max(p[0] for p in ring)
        mny = min(p[1] for p in ring); mxy = max(p[1] for p in ring)
        gx0 = max(0, int(mnx / cw)); gx1 = min(gw - 1, int(mxx / cw))
        gy0 = max(0, int(mny / ch)); gy1 = min(gh - 1, int(mxy / ch))
        if gx0 <= gx1 and gy0 <= gy1 and cell_land[gy0:gy1 + 1, gx0:gx1 + 1].any():
            continue
        # берём клетку, ближайшую к центру масс контура
        sx = sum(p[0] for p in ring) / len(ring)
        sy = sum(p[1] for p in ring) / len(ring)
        gx = min(gw - 1, max(0, int(sx / cw)))
        gy = min(gh - 1, max(0, int(sy / ch)))
        cell_land[gy, gx] = True
        forced += 1
    return forced
