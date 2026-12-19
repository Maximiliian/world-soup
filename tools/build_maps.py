#!/usr/bin/env python3
"""T2/T3 (v2): convert open map sources into the unified game map layer format.

Outputs maps/processed/<id>.json with:
  * vector land contours (projected world coordinates, closed rings, evenodd holes)
  * logical grid: biome per cell (digit string, 0 = water)
  * visual terrain layer: maps/processed/<id>.terrain.png (2x world resolution)
  * rivers / lakes vectors (Natural Earth 1:10m, equirect maps)
  * metadata: bbox, grid size, region labels (lon/lat + projected x/y)

Needs numpy + Pillow + tifffile + zarr + imagecodecs (offline only, see tools/terrain.py).
Run:  python tools/build_maps.py [map_id ...]
Raw inputs (maps/raw/): ne_50m_land.geojson, ETOPO_2022_v1_60s_N90W180_surface.tif,
Beck_KG_V1_present_0p0083.tif, ne_10m_rivers_lake_centerlines.geojson, ne_10m_lakes.geojson
(see maps/SOURCES.md). If ETOPO is missing, equirect maps fall back to a procedural biome look.
"""
from __future__ import annotations

import array
import json
import math
import struct
import sys
import time
import zlib
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import terrain as tr  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "maps" / "raw"
DERIVED = ROOT / "maps" / "derived"
OUT = ROOT / "maps" / "processed"

KG_PATH = RAW / "Beck_KG_V1_present_0p0083.tif"
RIVERS_PATH = RAW / "ne_10m_rivers_lake_centerlines.geojson"
LAKES_PATH = RAW / "ne_10m_lakes.geojson"
LAND10_PATH = RAW / "ne_10m_land.geojson"  # Natural Earth 1:10m land (PD) — чётче берега
MAX_RIVER_RANK = 7  # scalerank Natural Earth: 1 — самые крупные, 10 — ручьи (для 1000px карты не нужны)

# Biome ids: 0 water, 1 plains, 2 forest, 3 desert, 4 mountains, 5 tundra/ice,
# 6 jungle, 7 savanna, 8 taiga
BIOME_NAMES = {
    0: "water", 1: "plains", 2: "forest", 3: "desert", 4: "mountains",
    5: "tundra", 6: "jungle", 7: "savanna", 8: "taiga",
}

MAP_SPECS = [
    {"id": "earth", "title": "Earth", "source": "ne", "bbox": [-180, -90, 180, 90], "width": 1000, "seed": 11},
    {"id": "europe", "title": "Europe", "source": "ne", "bbox": [-25, 33, 48, 72], "width": 1000, "seed": 17},
    {"id": "flooded_earth", "title": "Flooded Earth +70m", "source": "etopo", "bbox": [-180, -90, 180, 90], "width": 1000, "seed": 23},
    {"id": "afro_eurasia", "title": "Afro-Eurasia", "source": "ne", "bbox": [-25, -40, 150, 75], "width": 1000, "seed": 37},
    {"id": "east_asia", "title": "East Asia", "source": "ne", "bbox": [95, 5, 150, 55], "width": 1000, "seed": 41},
    {"id": "north_sea", "title": "North Sea", "source": "ne", "bbox": [-5, 49, 12, 62], "width": 1000, "seed": 53},
    {"id": "pangea", "title": "Pangea", "source": "pangea", "width": 1000, "seed": 67},
    {"id": "west_africa", "title": "West Africa", "source": "ne", "bbox": [-20, 0, 20, 30], "width": 1000, "seed": 71},
    {"id": "north_america", "title": "North America", "source": "ne", "bbox": [-170, 5, -50, 75], "width": 1000, "seed": 83},
    # --- Phase 2: Europe close-ups, macro-regions, continents (Natural Earth 1:10m, Public Domain)
    {"id": "mediterranean", "title": "Mediterranean", "source": "ne", "bbox": [-11, 28.5, 42, 47.5], "width": 1000, "seed": 97},
    {"id": "british_isles", "title": "British Isles", "source": "ne", "bbox": [-12, 48.5, 3.5, 61.5], "width": 1000, "seed": 101},
    {"id": "scandinavia", "title": "Scandinavia", "source": "ne", "bbox": [3, 53.5, 33, 72], "width": 1000, "seed": 103},
    {"id": "iberia", "title": "Iberia", "source": "ne", "bbox": [-10.5, 34.5, 4.5, 44.5], "width": 1000, "seed": 107},
    {"id": "italy", "title": "Italy", "source": "ne", "bbox": [6, 36, 19, 47.5], "width": 1000, "seed": 109},
    {"id": "balkans", "title": "Balkans", "source": "ne", "bbox": [12, 34, 31, 49.5], "width": 1000, "seed": 113},
    {"id": "anatolia", "title": "Anatolia & Levant", "source": "ne", "bbox": [24, 28, 46, 43.5], "width": 1000, "seed": 127},
    {"id": "middle_east", "title": "Middle East", "source": "ne", "bbox": [25, 11, 64, 42], "width": 1000, "seed": 131},
    {"id": "africa", "title": "Africa", "source": "ne", "bbox": [-20, -37, 54, 38], "width": 1000, "seed": 137},
    {"id": "south_asia", "title": "South Asia", "source": "ne", "bbox": [60, 5, 98, 37], "width": 1000, "seed": 139},
    {"id": "southeast_asia", "title": "Southeast Asia", "source": "ne", "bbox": [91, -11.5, 142, 24], "width": 1000, "seed": 149},
    {"id": "china", "title": "China", "source": "ne", "bbox": [72, 16, 136, 55], "width": 1000, "seed": 151},
    {"id": "japan_korea", "title": "Japan & Korea", "source": "ne", "bbox": [122, 24, 148, 47], "width": 1000, "seed": 157},
    {"id": "central_asia", "title": "Central Asia", "source": "ne", "bbox": [46, 30, 88, 50], "width": 1000, "seed": 163},
    {"id": "south_america", "title": "South America", "source": "ne", "bbox": [-83, -57, -33, 14], "width": 900, "seed": 167},
    {"id": "central_america", "title": "Central America", "source": "ne", "bbox": [-120, 5, -77, 33], "width": 1000, "seed": 173},
    {"id": "caribbean", "title": "Caribbean", "source": "ne", "bbox": [-90, 8, -58, 28], "width": 1000, "seed": 179},
    {"id": "australia", "title": "Australia & New Zealand", "source": "ne", "bbox": [110, -48, 180, -8], "width": 1000, "seed": 181},
    {"id": "greenland_arctic", "title": "Greenland & Arctic", "source": "ne", "bbox": [-75, 55, 5, 85], "width": 1000, "seed": 191},
    {"id": "himalaya", "title": "Himalaya & Tibet", "source": "ne", "bbox": [64, 20, 100, 41], "width": 1000, "seed": 193},
    {"id": "doggerland", "title": "Doggerland -70m", "source": "etopo", "bbox": [-8, 49, 12, 62], "width": 1000, "seed": 197, "iso": -70.0},
    {"id": "sundaland", "title": "Sundaland -70m", "source": "etopo", "bbox": [95, -10, 140, 23], "width": 1000, "seed": 199, "iso": -70.0},
    # --- п. 133: речные цивилизации (небольшие плотные карты с реками в фокусе)
    {"id": "nile", "title": "Nile & Delta", "source": "ne", "bbox": [24, 21, 36.5, 33], "width": 700, "seed": 211},
    {"id": "mesopotamia", "title": "Mesopotamia", "source": "ne", "bbox": [36, 28.5, 50.5, 39], "width": 700, "seed": 223},
    {"id": "indus", "title": "Indus Valley", "source": "ne", "bbox": [62, 21, 78, 36], "width": 700, "seed": 227},
    {"id": "huanghe", "title": "Huang He & Yangtze", "source": "ne", "bbox": [97, 21, 123, 42], "width": 760, "seed": 229},
    {"id": "danube_rhine", "title": "Danube & Rhine", "source": "ne", "bbox": [2, 43.5, 32, 52.5], "width": 1000, "seed": 233},
    # --- п. 134: архипелаги и моря
    {"id": "aegean", "title": "Aegean Sea", "source": "ne", "bbox": [19, 33, 31, 42], "width": 760, "seed": 239},
    {"id": "indonesia_philippines", "title": "Indonesia & Philippines", "source": "ne", "bbox": [94, -11, 142, 22], "width": 1000, "seed": 241},
    {"id": "iceland_atlantic", "title": "Iceland & North Atlantic", "source": "ne", "bbox": [-32, 58, 4, 72], "width": 900, "seed": 251},
    {"id": "japan_archipelago", "title": "Japan Archipelago", "source": "ne", "bbox": [127, 24, 147, 46.5], "width": 800, "seed": 257},
    # --- п. 135: Шёлковый путь, полярные карты и «+70 м» / «−120 м»
    {"id": "silk_road", "title": "Silk Road", "source": "ne", "bbox": [26, 24, 122, 48], "width": 1000, "seed": 263},
    {"id": "arctic", "title": "Arctic", "source": "ne", "bbox": [-180, 60, 180, 90], "width": 1000, "seed": 269},
    {"id": "antarctica", "title": "Antarctica", "source": "ne", "bbox": [-180, -90, 180, -60], "width": 1000, "seed": 271},
    {"id": "europe_70m", "title": "Europe +70m", "source": "etopo", "bbox": [-25, 33, 48, 72], "width": 1000, "seed": 277, "iso": 70.0},
    {"id": "europe_iceage", "title": "Europe Ice Age -120m", "source": "etopo", "bbox": [-25, 33, 48, 72], "width": 1000, "seed": 281, "iso": -120.0},
    {"id": "mediterranean_70m", "title": "Mediterranean +70m", "source": "etopo", "bbox": [-11, 28.5, 42, 47.5], "width": 1000, "seed": 283, "iso": 70.0},
]

REGION_LABELS = {
    "earth": [
        ("North America", -100, 48), ("South America", -58, -12), ("Europe", 18, 50),
        ("Africa", 20, 5), ("Asia", 95, 48), ("Australia", 134, -25), ("Antarctica", 0, -80),
    ],
    "flooded_earth": [
        ("North America", -100, 48), ("South America", -58, -12), ("Europe", 18, 50),
        ("Africa", 20, 5), ("Asia", 95, 48), ("Australia", 134, -25),
    ],
    "afro_eurasia": [
        ("Europe", 15, 50), ("North Africa", 10, 28), ("West Africa", -5, 12),
        ("Central Africa", 20, 0), ("East Africa", 38, 5), ("Southern Africa", 25, -25),
        ("Middle East", 45, 28), ("Central Asia", 65, 42), ("South Asia", 78, 22),
        ("East Asia", 110, 33), ("South-East Asia", 105, 14), ("Siberia", 100, 62),
    ],
    "east_asia": [
        ("China", 105, 34), ("Japan", 138, 37), ("Korea", 127, 38),
        ("Mongolia", 103, 46), ("Tibet", 88, 32), ("Vietnam", 106, 16),
    ],
    "north_sea": [
        ("United Kingdom", -2, 54), ("Norway", 7, 61), ("Denmark", 9, 56),
        ("Netherlands", 5, 52.3), ("Germany", 10, 51), ("France", 2, 49.5),
    ],
    "west_africa": [
        ("Senegal", -14, 14), ("Mali", -4, 17), ("Nigeria", 8, 9),
        ("Ghana", -1, 7), ("Niger", 9, 17), ("Guinea Coast", -5, 5),
    ],
    "north_america": [
        ("Canada", -100, 58), ("United States", -98, 38), ("Mexico", -102, 23),
        ("Alaska", -150, 64), ("Greenland", -42, 72), ("Central America", -88, 14),
    ],
    "pangea": [("Panthalassa", 500, 60), ("Tethys", 610, 470)],
    # --- Phase 2
    "europe": [
        ("Iceland", -18.5, 64.8), ("British Isles", -2.5, 54), ("Iberia", -3.8, 40.2),
        ("France", 2.5, 46.5), ("Central Europe", 12, 50), ("Italy", 12.5, 42.8),
        ("Scandinavia", 15, 62), ("Balkans", 21, 43), ("Eastern Europe", 30, 52),
        ("Anatolia", 33, 39),
    ],
    "mediterranean": [
        ("Iberia", -3, 40), ("Maghreb", -2, 32), ("Italy", 12.5, 42.8), ("Greece", 22.5, 39),
        ("Anatolia", 33, 39), ("Levant", 36, 33), ("Egypt", 30, 27), ("North Africa", 9, 32),
    ],
    "british_isles": [
        ("Scotland", -4, 57), ("England", -1.5, 52.8), ("Wales", -3.8, 52.3), ("Ireland", -8, 53.3),
        ("Ulster", -6.7, 54.6), ("Hebrides", -7, 57.5), ("Cornwall", -4.8, 50.5),
    ],
    "scandinavia": [
        ("Norway", 8.5, 61.3), ("Sweden", 15.5, 62), ("Finland", 26, 63), ("Denmark", 9.3, 56),
        ("Lapland", 26, 68), ("Baltic", 20, 57.3),
    ],
    "iberia": [
        ("Portugal", -8.1, 39.6), ("Spain", -3.7, 40.2), ("Catalonia", 1.7, 41.7),
        ("Andalusia", -4.5, 37.5), ("Galicia", -8, 42.8), ("Balearic Islands", 2.9, 39.6),
    ],
    "italy": [
        ("Italy", 12.3, 42.8), ("Sicily", 14, 37.5), ("Sardinia", 9, 40), ("Corsica", 9.1, 42.1),
        ("Alps", 10.5, 46.2), ("Cap Bon", 10.8, 36.8),
    ],
    "balkans": [
        ("Greece", 22.3, 39), ("Bulgaria", 25, 42.7), ("Romania", 25, 46), ("Serbia", 20.8, 44),
        ("Croatia", 15.5, 45.2), ("Hungary", 19.5, 47), ("Bosnia", 17.8, 44), ("Albania", 20, 41),
        ("Moldova", 28.5, 47.2),
    ],
    "anatolia": [
        ("Anatolia", 33, 39), ("Cyprus", 33.2, 35.1), ("Syria", 38, 35), ("Lebanon", 35.8, 34),
        ("Mesopotamia", 43, 33.5), ("Black Sea", 34, 42.8), ("Armenian Highlands", 41.5, 39.3),
    ],
    "middle_east": [
        ("Arabian Peninsula", 45, 23), ("Iran", 54, 33), ("Mesopotamia", 44, 33), ("Levant", 36, 32.5),
        ("Anatolia", 33, 39), ("Egypt", 30, 27), ("Caucasus", 44.5, 41.8), ("Persian Gulf", 51, 27),
    ],
    "africa": [
        ("North Africa", 10, 28), ("West Africa", -4, 12), ("Central Africa", 20, 0),
        ("East Africa", 38, 5), ("Southern Africa", 25, -27), ("Sahel", 5, 15),
        ("Madagascar", 46.8, -19), ("Congo", 22, -3), ("Ethiopia", 39, 9),
    ],
    "south_asia": [
        ("India", 78.5, 22), ("Pakistan", 68.5, 29), ("Bangladesh", 90.3, 23.7), ("Sri Lanka", 80.7, 7.8),
        ("Himalaya", 84, 29.5), ("Ganges", 85, 25), ("Deccan", 77, 18), ("Indus", 69, 26.5),
        ("Nepal", 84, 28),
    ],
    "southeast_asia": [
        ("Indochina", 104, 17), ("Malay Peninsula", 102, 4), ("Sumatra", 101, -1), ("Java", 110, -7.3),
        ("Borneo", 114, 1), ("Sulawesi", 121, -2), ("Philippines", 122, 13), ("New Guinea", 137, -4.5),
        ("Thailand", 101, 15), ("Vietnam", 106, 16),
    ],
    "china": [
        ("China", 105, 34), ("Manchuria", 126, 45), ("Mongolia", 103, 46), ("Tibet", 88, 32),
        ("Xinjiang", 84, 41), ("Gobi", 103, 42.5), ("Sichuan", 103, 30.5), ("Shandong", 118.5, 36.3),
        ("Korea", 127, 38.5),
    ],
    "japan_korea": [
        ("Honshu", 138.5, 36.5), ("Hokkaido", 142.8, 43.3), ("Kyushu", 131, 32.5), ("Shikoku", 133.5, 33.7),
        ("Korea", 127.5, 37.5), ("Jeju", 126.5, 33.4),
    ],
    "central_asia": [
        ("Kazakhstan", 67, 48), ("Uzbekistan", 64, 42), ("Turkmenistan", 59, 39), ("Kyrgyzstan", 74, 41.5),
        ("Tajikistan", 71, 38.5), ("Caspian Sea", 50.5, 41.5), ("Aral Sea", 59.5, 45),
        ("Tian Shan", 78, 42), ("Steppe", 68, 50),
    ],
    "south_america": [
        ("Brazil", -52, -10), ("Amazon", -61, -4), ("Andes", -70, -20), ("Argentina", -64, -34),
        ("Pampas", -60, -35), ("Patagonia", -69, -46), ("Colombia", -73, 4), ("Venezuela", -66, 7),
        ("Peru", -75, -10), ("Bolivia", -64, -17), ("Guiana", -58, 4), ("Tierra del Fuego", -68.5, -53.5),
    ],
    "central_america": [
        ("Mexico", -102, 23), ("Yucatan", -88.5, 20), ("Central America", -87, 14), ("Panama", -80, 8.5),
        ("Cuba", -79, 21.8), ("Hispaniola", -71, 19), ("Jamaica", -77.3, 18.1),
        ("Baja California", -113, 27), ("Gulf of Mexico", -90, 25), ("Florida", -81.5, 28.5),
    ],
    "caribbean": [
        ("Cuba", -79, 21.8), ("Hispaniola", -71, 19), ("Jamaica", -77.3, 18.1), ("Puerto Rico", -66.5, 18.2),
        ("Lesser Antilles", -61.5, 15), ("Bahamas", -76.5, 24), ("Trinidad", -61.3, 10.4),
        ("Yucatan", -88.5, 20),
    ],
    "australia": [
        ("Australia", 134, -25), ("Western Australia", 121, -26), ("Queensland", 144, -20),
        ("New South Wales", 147, -32.5), ("Victoria", 144, -37), ("Tasmania", 146.5, -42),
        ("New Zealand", 172.5, -41.5), ("North Island", 175.5, -38.5), ("South Island", 170.5, -43.5),
        ("Great Sandy Desert", 124, -21),
    ],
    "greenland_arctic": [
        ("Greenland", -42, 72), ("Iceland", -18.5, 64.8), ("Svalbard", 16, 78.5), ("Jan Mayen", -8.5, 71),
        ("Arctic Ocean", -10, 84), ("Baffin Bay", -62, 74), ("Denmark Strait", -28, 67),
    ],
    "himalaya": [
        ("Tibet", 88, 32), ("Himalaya", 84, 28.8), ("Nepal", 84, 28), ("Bhutan", 90.4, 27.5),
        ("Lhasa", 91, 29.7), ("Everest", 86.9, 27.99), ("Kashmir", 75.5, 34), ("Assam", 92.5, 26.2),
        ("Tarim Basin", 83, 39),
    ],
    "doggerland": [
        ("Britain", -2, 53), ("Doggerland", 1.5, 54.5), ("Denmark", 9.3, 56), ("Netherlands", 5.5, 52.3),
        ("France", 2.5, 49.5), ("Norway", 7, 60.5), ("Germany", 10, 51), ("Channel River", -2, 50),
    ],
    "sundaland": [
        ("Sumatra", 101, -1), ("Java", 110, -7.3), ("Borneo", 114, 1), ("Malay Peninsula", 102, 4),
        ("Sundaland", 106, 3), ("Indochina", 104, 14), ("Philippines", 122, 13), ("Sulawesi", 121, -2),
        ("New Guinea", 137, -5),
    ],
    # --- п. 133: речные цивилизации (подписи латиницей, как на остальных картах)
    "nile": [
        ("Nile Delta", 31.0, 30.8), ("Lower Nile", 31.2, 27.5), ("Upper Nile", 32.5, 22.5),
        ("Sinai", 33.8, 29.5), ("Red Sea", 35.2, 25), ("Libyan Desert", 27, 26.5),
        ("Levant", 35.3, 32.2), ("Mediterranean", 30, 33),
    ],
    "mesopotamia": [
        ("Tigris", 44.6, 33.6), ("Euphrates", 41.2, 34.6), ("Sumer", 46.2, 31.2), ("Akkad", 44.2, 33.2),
        ("Babylonia", 44.8, 32.2), ("Assyria", 43.2, 36.0), ("Zagros", 47.5, 34.5), ("Syrian Desert", 39.5, 33),
        ("Persian Gulf", 49.5, 29.2), ("Elam", 48.2, 31.5),
    ],
    "indus": [
        ("Indus", 68.6, 27.2), ("Punjab", 74.5, 31.2), ("Sindh", 68.4, 25.6), ("Kashmir", 75.3, 34.2),
        ("Gujarat", 71.5, 22.5), ("Thar Desert", 71.5, 27), ("Hindu Kush", 69.5, 35.2), ("Arabian Sea", 65.5, 22),
    ],
    "huanghe": [
        ("Yellow River", 110.5, 36.5), ("Yangtze", 112.5, 30.4), ("North China Plain", 116, 36),
        ("Wei Valley", 108.5, 34.5), ("Sichuan", 103.8, 30.6), ("Pearl River", 112.8, 23.4),
        ("East China Sea", 122, 29), ("Mongolian Steppe", 108, 42), ("Tibet", 99, 32),
    ],
    "danube_rhine": [
        ("Rhine", 7.2, 49.2), ("Danube", 19.5, 46.2), ("Alps", 10.5, 46.6), ("Bavaria", 11.5, 48.6),
        ("Bohemia", 14.5, 50), ("Carpathians", 24, 47.5), ("Balkans", 21, 44.2), ("Black Sea", 30.5, 44.5),
        ("Gaul", 3.5, 46.2), ("North Sea", 4.5, 54),
    ],
    # --- п. 134: архипелаги и моря
    "aegean": [
        ("Crete", 24.9, 35.2), ("Cyclades", 25.2, 37.2), ("Rhodes", 28.0, 36.2), ("Cyprus", 33.0, 35.1),
        ("Attica", 23.8, 38.0), ("Peloponnese", 22.3, 37.5), ("Anatolia", 27.5, 38.2), ("Thrace", 26, 41.2),
        ("Aegean Sea", 25, 39), ("Black Sea", 30.5, 41.8),
    ],
    "indonesia_philippines": [
        ("Sumatra", 101.5, -0.8), ("Java", 110, -7.4), ("Borneo", 114, 0.8), ("Sulawesi", 121, -2),
        ("Luzon", 121, 16.5), ("Mindanao", 124.5, 7.8), ("Visayas", 124, 11), ("Maluku", 127.5, -1.5),
        ("New Guinea", 137, -4.5), ("Malay Peninsula", 102, 4), ("Sunda Strait", 105.3, -6.0), ("Celebes Sea", 122, 3.5),
    ],
    "iceland_atlantic": [
        ("Iceland", -18.8, 64.9), ("Reykjavik", -21.9, 64.1), ("Greenland", -28, 69), ("Faroe Islands", -6.9, 62),
        ("Jan Mayen", -8.5, 71), ("Norwegian Sea", -2, 67), ("Denmark Strait", -28, 66), ("North Atlantic", -12, 60.5),
    ],
    "japan_archipelago": [
        ("Hokkaido", 142.8, 43.3), ("Honshu", 139.5, 36.8), ("Kyushu", 131, 32.6), ("Shikoku", 133.5, 33.7),
        ("Tokyo", 139.7, 35.7), ("Kyoto", 135.8, 35.0), ("Satsuma", 130.5, 31.6), ("Ryukyu", 127.5, 26.3),
        ("Sea of Japan", 134.5, 39.5), ("Pacific Ocean", 143, 33), ("Tsugaru Strait", 140.8, 41.6),
    ],
    # --- п. 135: Шёлковый путь, Арктика, Антарктика, затопления/оледенения
    "silk_road": [
        ("Chang'an", 108.9, 34.3), ("Dunhuang", 94.7, 40.1), ("Taklamakan", 83.5, 39), ("Kashgar", 75.9, 39.5),
        ("Samarkand", 66.9, 39.6), ("Merv", 62.2, 37.6), ("Baghdad", 44.4, 33.3), ("Constantinople", 28.9, 41),
        ("Antioch", 36.2, 36.2), ("Persia", 54, 33), ("Tarim Basin", 84, 40.5), ("Steppe", 72, 47),
    ],
    "arctic": [
        ("North Pole", 0, 89.5), ("Greenland", -42, 74), ("Svalbard", 16, 78.5), ("Northern Canada", -100, 70),
        ("Alaska", -152, 68), ("Siberia", 100, 70), ("Novaya Zemlya", 56, 74), ("Taymyr", 100, 76),
        ("Baffin Island", -68, 68), ("Laptev Sea", 125, 76), ("Beaufort Sea", -140, 74),
    ],
    "antarctica": [
        ("Antarctic Peninsula", -63, -66), ("West Antarctica", -110, -77), ("East Antarctica", 80, -75),
        ("Ross Ice Shelf", 180, -80), ("Weddell Sea", -42, -73), ("South Pole", 0, -89.5),
        ("Marie Byrd Land", -130, -78), ("Queen Maud Land", 10, -73), ("Vinson Massif", -85.6, -78.5),
    ],
    "europe_70m": [
        ("Britain", -2, 53), ("Ireland", -8, 53.3), ("Doggerland", 2.5, 54.5), ("Denmark", 9.2, 56.2),
        ("France", 2.5, 47), ("Iberia", -3.5, 40), ("Italy", 12.5, 42), ("Balkans", 21, 44),
        ("Scandinavia", 15, 62), ("Baltic", 20, 57), ("Eastern Europe", 32, 50), ("North Africa", 10, 34),
    ],
    "europe_iceage": [
        ("Ice Sheet", 14, 63), ("Doggerland", 1.5, 54.5), ("Britain", -2.5, 53), ("Ireland", -8, 53.3),
        ("Caribou Land", 5, 50), ("France", 2.5, 46), ("Iberia", -3.5, 40), ("Italy", 12.5, 42),
        ("Balkans", 21, 43), ("Black Sea Steppe", 33, 47), ("Peloponnese", 22.3, 37.5), ("North Africa", 10, 34),
    ],
    "mediterranean_70m": [
        ("Iberia", -3.5, 40), ("France", 2.5, 47), ("Italy", 12.5, 42), ("Greece", 22, 39),
        ("Anatolia", 33, 39), ("Levant", 36, 33), ("Egypt", 30, 29), ("Nile Delta", 31, 30.8),
        ("North Africa", 9, 33), ("Adriatic", 15, 43), ("Aegean", 25, 39), ("Sicily", 14, 37.5),
    ],
}


def hash01(x, y, seed):
    n = (x * 374761393 + y * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = (n ^ (n >> 13)) * 1274126177 & 0xFFFFFFFF
    n = n ^ (n >> 16)
    return (n & 0xFFFFFF) / float(0xFFFFFF)


# ---------------------------------------------------------------- geometry

def clip_ring_bbox(ring, bbox):
    """Sutherland-Hodgman clipping of a closed/open ring to a lon/lat bbox."""
    lon_min, lat_min, lon_max, lat_max = bbox

    def clip(points, inside, intersect):
        out = []
        if not points:
            return out
        prev = points[-1]
        prev_in = inside(prev)
        for cur in points:
            cur_in = inside(cur)
            if cur_in:
                if not prev_in:
                    out.append(intersect(prev, cur))
                out.append(cur)
            elif prev_in:
                out.append(intersect(prev, cur))
            prev, prev_in = cur, cur_in
        return out

    def ix(lon):
        return lambda p, q: (lon, p[1] + (q[1] - p[1]) * (lon - p[0]) / ((q[0] - p[0]) or 1e-12))

    def iy(lat):
        return lambda p, q: (p[0] + (q[0] - p[0]) * (lat - p[1]) / ((q[1] - p[1]) or 1e-12), lat)

    pts = list(ring)
    pts = clip(pts, lambda p: p[0] >= lon_min, ix(lon_min))
    pts = clip(pts, lambda p: p[0] <= lon_max, ix(lon_max))
    pts = clip(pts, lambda p: p[1] >= lat_min, iy(lat_min))
    pts = clip(pts, lambda p: p[1] <= lat_max, iy(lat_max))
    return pts


def ring_area(pts):
    s = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        s += x1 * y2 - x2 * y1
    return abs(s) * 0.5


def rdp_open(points, eps):
    n = len(points)
    if n < 3:
        return points[:]
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        ax, ay = points[i]
        bx, by = points[j]
        dx, dy = bx - ax, by - ay
        den = dx * dx + dy * dy
        max_d = -1.0
        max_k = -1
        for k in range(i + 1, j):
            px, py = points[k]
            if den == 0.0:
                dd = math.hypot(px - ax, py - ay)
            else:
                dd = abs(dy * px - dx * py + bx * ay - by * ax) / math.sqrt(den)
            if dd > max_d:
                max_d, max_k = dd, k
        if max_d > eps:
            keep[max_k] = True
            stack.append((i, max_k))
            stack.append((max_k, j))
    return [points[i] for i in range(n) if keep[i]]


def simplify_ring(points, eps):
    n = len(points)
    if n < 8 or eps <= 0:
        return points
    ia = 0
    ib = max(range(n), key=lambda i: (points[i][0] - points[ia][0]) ** 2 + (points[i][1] - points[ia][1]) ** 2)
    ia = max(range(n), key=lambda i: (points[i][0] - points[ib][0]) ** 2 + (points[i][1] - points[ib][1]) ** 2)
    if ia == ib:
        return points
    c1 = [points[(ia + k) % n] for k in range((ib - ia) % n + 1)]
    c2 = [points[(ib + k) % n] for k in range((ia - ib) % n + 1)]
    s1 = rdp_open(c1, eps)
    s2 = rdp_open(c2, eps)
    return s1[:-1] + s2[:-1]


def point_in_ring(pt, ring):
    x, y = pt
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y):
            if x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                inside = not inside
        j = i
    return inside


# ---------------------------------------------------------------- biomes

MOUNTAIN_BOXES = [
    (-80, -64, -56, 12), (-128, -104, 25, 63), (68, 102, 25, 41), (4, 17, 43, 49),
    (-12, 12, 27, 37), (54, 67, 50, 69), (32, 43, 4, 16), (41, 56, 24, 39),
]

SEA_NAMES = {"north_sea"}


def biome_for(lon, lat, seed):
    a = abs(lat)
    r = hash01(int((lon + 180) * 4), int((lat + 90) * 4), seed)
    if a > 71:
        b = 5
    elif a > 60:
        b = 8 if r < 0.45 else 5
    elif a > 48:
        b = 2 if r < 0.65 else 1
    elif a > 34:
        b = 1 if r < 0.55 else (2 if r < 0.82 else 4)
    elif a > 18:
        b = 3 if r < 0.55 else 7
    else:
        b = 6 if r < 0.45 else 7
    for lon0, lon1, lat0, lat1 in MOUNTAIN_BOXES:
        if lon0 <= lon <= lon1 and lat0 <= lat <= lat1:
            rr = hash01(int(lon * 2), int(lat * 2), seed + 7)
            if rr < 0.55:
                b = 4
            elif rr < 0.75:
                b = 1
            break
    return b


def biome_pangea(nx, ny, seed):
    """Pangea: dry belt in the middle, jungles near the equator, temperate poles."""
    d = abs(ny - 0.52)
    r = hash01(int(nx * 120), int(ny * 120), seed)
    if d < 0.10:
        return 3 if r < 0.6 else 7
    if d < 0.22:
        return 6 if r < 0.5 else 7
    if d < 0.34:
        return 2 if r < 0.6 else 1
    if d < 0.42:
        return 8 if r < 0.6 else 5
    return 5


# ---------------------------------------------------------------- ETOPO TIFF

class EtopoTiff:
    """Minimal decoder for the tiled float32 deflate ETOPO 2022 GeoTIFF."""

    def __init__(self, path):
        self.data = Path(path).read_bytes()
        d = self.data
        bo = "<" if d[:2] == b"II" else ">"
        self.bo = bo
        ifd = struct.unpack(bo + "I", d[4:8])[0]
        n = struct.unpack(bo + "H", d[ifd:ifd + 2])[0]
        typesz = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8}
        tags = {}
        for i in range(n):
            e = d[ifd + 2 + i * 12: ifd + 2 + (i + 1) * 12]
            tag, typ, cnt = struct.unpack(bo + "HHI", e[:8])
            if tag not in (256, 257, 322, 323, 324, 325):
                continue
            total = typesz.get(typ, 1) * cnt
            raw = e[8:8 + total] if total <= 4 else d[struct.unpack(bo + "I", e[8:12])[0]:struct.unpack(bo + "I", e[8:12])[0] + total]
            if typ == 3:
                vals = list(struct.unpack(bo + "H" * cnt, raw))
            elif typ == 4:
                vals = list(struct.unpack(bo + "I" * cnt, raw))
            else:
                vals = [int.from_bytes(raw[:typesz.get(typ, 1)], "big")]
            tags[tag] = vals
        self.width = tags[256][0]
        self.height = tags[257][0]
        self.tw = tags[322][0]
        self.th = tags[323][0]
        self.offsets = tags[324]
        self.counts = tags[325]
        self.tiles_x = (self.width + self.tw - 1) // self.tw
        self.tiles_y = (self.height + self.th - 1) // self.th
        self.cache = {}
        self.order = []

    def tile(self, tx, ty):
        key = ty * self.tiles_x + tx
        if key in self.cache:
            return self.cache[key]
        off = self.offsets[key]
        cnt = self.counts[key]
        raw = zlib.decompress(self.data[off:off + cnt])
        arr = array.array("f")
        arr.frombytes(raw)
        if (self.bo == "<") != (sys.byteorder == "little"):
            arr.byteswap()
        if len(self.cache) >= 12:
            old = self.order.pop(0)
            self.cache.pop(old, None)
        self.cache[key] = arr
        self.order.append(key)
        return arr

    def sample_px(self, col, row):
        tx, ty = col // self.tw, row // self.th
        arr = self.tile(tx, ty)
        lx, ly = col - tx * self.tw, row - ty * self.th
        return arr[ly * self.tw + lx]

    def sample_lonlat(self, lon, lat, n=3):
        """Mean elevation over an n x n stencil around lon/lat (cell centre)."""
        total = 0.0
        valid = 0
        for sy in range(n):
            for sx in range(n):
                fx = (sx + 0.5) / n
                fy = (sy + 0.5) / n
                lon_s = lon + (fx - 0.5) / 60.0 * n * 0.45
                lat_s = lat + (fy - 0.5) / 60.0 * n * 0.45
                col = int((lon_s + 180.0) * 60.0)
                row = int((90.0 - lat_s) * 60.0)
                col = 0 if col < 0 else (self.width - 1 if col >= self.width else col)
                row = 0 if row < 0 else (self.height - 1 if row >= self.height else row)
                v = self.sample_px(col, row)
                if v > -90000:
                    total += v
                    valid += 1
        return total / valid if valid else -99999.0


# ---------------------------------------------------------------- build helpers

def project_factory(spec, height):
    lon_min, lat_min, lon_max, lat_max = spec["bbox"]
    w = float(spec["width"])

    def proj(lon, lat):
        x = (lon - lon_min) / (lon_max - lon_min) * w
        y = (lat_max - lat) / (lat_max - lat_min) * height
        return x, y

    return proj


def lonlat_cell(spec, height, gx, gy, grid_w, grid_h):
    lon_min, lat_min, lon_max, lat_max = spec["bbox"]
    lon = lon_min + (gx + 0.5) / grid_w * (lon_max - lon_min)
    lat = lat_max - (gy + 0.5) / grid_h * (lat_max - lat_min)
    return lon, lat


def rasterize_polygons(polygons, width, height, grid_w, grid_h):
    """Even-odd scanline fill. polygons: list of [outer, hole...] in world coords.
    Returns a bytearray grid (1 = land) of grid_w x grid_h."""
    from collections import defaultdict
    rows = defaultdict(list)
    sx = grid_w / float(width)
    sy = grid_h / float(height)
    for rings in polygons:
        for ring in rings:
            n = len(ring)
            if n < 3:
                continue
            for i in range(n):
                x1, y1 = ring[i]
                x2, y2 = ring[(i + 1) % n]
                gx1, gy1 = x1 * sx, y1 * sy
                gx2, gy2 = x2 * sx, y2 * sy
                if gy1 == gy2:
                    continue
                lo, hi = (gy1, gy2) if gy1 < gy2 else (gy2, gy1)
                r0 = max(0, int(math.ceil(lo - 0.5)))
                r1 = min(grid_h - 1, int(math.ceil(hi - 0.5)) - 1)
                inv = (gx2 - gx1) / (gy2 - gy1)
                for r in range(r0, r1 + 1):
                    cy = r + 0.5
                    if cy < lo or cy >= hi:
                        continue
                    rows[r].append(gx1 + (cy - gy1) * inv)
    land = bytearray(grid_w * grid_h)
    for r, xs in rows.items():
        xs.sort()
        base = r * grid_w
        for k in range(0, len(xs) - 1, 2):
            a = max(0, int(math.ceil(xs[k] - 0.5)))
            b = min(grid_w - 1, int(math.floor(xs[k + 1] - 0.5)))
            for gx in range(a, b + 1):
                land[base + gx] ^= 1
    return land


# ---------------------------------------------------------------- water vectors (T5)

def clip_segment_bbox(p, q, bbox):
    """Liang-Barsky: отрезок p-q по bbox lon/lat. Возвращает (a, b) или None."""
    lon_min, lat_min, lon_max, lat_max = bbox
    x0, y0 = p
    x1, y1 = q
    dx, dy = x1 - x0, y1 - y0
    t0, t1 = 0.0, 1.0
    for pp, qq in ((-dx, x0 - lon_min), (dx, lon_max - x0), (-dy, y0 - lat_min), (dy, lat_max - y0)):
        if pp == 0.0:
            if qq < 0.0:
                return None
        else:
            r = qq / pp
            if pp < 0.0:
                if r > t1:
                    return None
                if r > t0:
                    t0 = r
            else:
                if r < t0:
                    return None
                if r < t1:
                    t1 = r
    return (x0 + t0 * dx, y0 + t0 * dy), (x0 + t1 * dx, y0 + t1 * dy)


def clip_polyline_bbox(pts, bbox):
    parts, cur = [], []
    for i in range(len(pts) - 1):
        seg = clip_segment_bbox(pts[i], pts[i + 1], bbox)
        if seg is None:
            if len(cur) >= 2:
                parts.append(cur)
            cur = []
            continue
        a, b = seg
        if cur and abs(cur[-1][0] - a[0]) < 1e-9 and abs(cur[-1][1] - a[1]) < 1e-9:
            cur.append(b)
        else:
            if len(cur) >= 2:
                parts.append(cur)
            cur = [a, b]
    if len(cur) >= 2:
        parts.append(cur)
    return parts


def build_water_vectors(spec, proj, rivers_feats, lakes_feats):
    """Реки (осевые линии) и озёра Natural Earth 1:10m в мировых координатах карты."""
    bbox = spec["bbox"]
    rivers = []
    for f in (rivers_feats or []):
        geom = f.get("geometry")
        if not geom:
            continue
        pr = f.get("properties") or {}
        rank = pr.get("scalerank")
        rank = 9 if rank is None else int(rank)
        if rank > MAX_RIVER_RANK:
            continue
        cla = pr.get("featurecla") or ""
        gt = geom.get("type")
        if gt == "LineString":
            lines = [geom["coordinates"]]
        elif gt == "MultiLineString":
            lines = geom["coordinates"]
        else:
            continue
        for line in lines:
            for part in clip_polyline_bbox(line, bbox):
                pts = [proj(lon, lat) for lon, lat in part]
                pts = rdp_open(pts, 0.4)
                flat = []
                for x, y in pts:
                    rx, ry = round(x, 1), round(y, 1)
                    if flat and abs(flat[-2] - rx) < 0.05 and abs(flat[-1] - ry) < 0.05:
                        continue
                    flat.extend([rx, ry])
                if len(flat) >= 4:
                    rivers.append({"r": rank, "l": 1 if "Centerline" in cla else 0, "p": flat})
    lakes = []
    for f in (lakes_feats or []):
        geom = f.get("geometry")
        if not geom:
            continue
        gt = geom.get("type")
        if gt == "Polygon":
            polys = [geom["coordinates"]]
        elif gt == "MultiPolygon":
            polys = geom["coordinates"]
        else:
            continue
        for poly in polys:
            rings_out = []
            for ri, ring in enumerate(poly):
                c = clip_ring_bbox(ring, bbox)
                if len(c) < 3:
                    continue
                pts = [proj(lon, lat) for lon, lat in c]
                pts = simplify_ring(pts, 0.4)
                flat = []
                for x, y in pts:
                    flat.extend([round(x, 1), round(y, 1)])
                if len(flat) < 6:
                    continue
                ar = ring_area([(flat[i], flat[i + 1]) for i in range(0, len(flat), 2)])
                if ri == 0 and ar < 1.0:
                    continue
                if ri > 0 and ar < 0.4:
                    continue
                rings_out.append(flat)
            if rings_out:
                lakes.append(rings_out)
    return rivers, lakes


# ---------------------------------------------------------------- terrain (T1/T3/T4)

def terrain_dims(width, height):
    return int(round(width * 2)), int(round(height * 2))


def raster_land_hi(polygons, width, height, RW, RH):
    buf = rasterize_polygons(polygons, width, height, RW, RH)
    return np.frombuffer(bytes(buf), dtype=np.uint8).reshape(RH, RW).astype(bool)


def _finalize_grid(biome_grid, cell_land, polygons, width, height, gw, gh):
    forced = tr.ensure_polygon_cells(cell_land, polygons, width, height, gw, gh)
    if forced:
        for gy, gx in zip(*np.nonzero(cell_land)):
            idx = gy * gw + gx
            if biome_grid[idx] == 0:
                biome_grid[idx] = 1
    return forced


def equirect_terrain(spec, width, height, polygons, kg, elev, rivers_feats=None, lakes_feats=None):
    """PNG-подложка рельефа + логическая сетка + векторы рек/озёр для карт с bbox (equirect)."""
    lon_min, lat_min, lon_max, lat_max = spec["bbox"]
    RW, RH = terrain_dims(width, height)
    lon_line = lon_min + (np.arange(RW) + 0.5) / RW * (lon_max - lon_min)
    lat_line = lat_max - (np.arange(RH) + 0.5) / RH * (lat_max - lat_min)
    lat2 = np.broadcast_to(lat_line[:, None], (RH, RW)).astype(np.float32)
    lat_abs = np.abs(lat2)
    kg_arr = kg.sample(np.broadcast_to(lon_line[None, :], (RH, RW)), lat2)
    lat_fill = lat_abs
    if float(spec.get("iso", 70.0)) < 0:
        # осушенный шельф: без ровной широтной границы биомов — «волнистый» край шумом
        lat_fill = np.zeros_like(lat_abs)  # осушенный шельф — ровные равнины, без широтной полосы
    biome_px = tr.fill_water_biome(tr.kg_biome(kg_arr), lat_fill)
    biome_px = tr.biome_override_mountains(biome_px, elev, kg_arr)
    dx_m = (lon_max - lon_min) / RW * 111320.0 * np.maximum(0.05, np.cos(np.radians(lat2)))
    dy_m = (lat_max - lat_min) / RH * 111320.0
    EXAG = 0.5  # вертикальное усиление для выразительной отмывки
    rgb = tr.render_rgb(elev, biome_px, kg_arr, lat_abs,
                        (dx_m * EXAG).astype(np.float32), np.float32(dy_m * EXAG), spec["seed"])
    land_hi = raster_land_hi(polygons, width, height, RW, RH)
    # океан (вне векторного контура) заливаем цветом моря — подложка режется по контуру,
    # и на сглаженном крае берега не будет ореола чужого цвета
    rgb[~land_hi] = tr.OCEAN_RGB
    terrain_name = f"{spec['id']}.terrain.png"
    tr.save_png(rgb, OUT / terrain_name)

    gw = min(512, max(64, round(width / 2)))
    gh = max(64, round(height / 2))
    biome_grid, cell_land, _ = tr.logical_grid(land_hi, biome_px, elev, gh, gw)
    forced = _finalize_grid(biome_grid, cell_land, polygons, width, height, gw, gh)
    proj = project_factory(spec, height)
    rivers, lakes = build_water_vectors(spec, proj, rivers_feats, lakes_feats)
    extra = {
        "terrain": {"src": terrain_name, "w": RW, "h": RH},
        "rivers": rivers, "lakes": lakes,
    }
    print(f"  terrain {RW}x{RH}, rivers {len(rivers)}, lakes {len(lakes)}, forced cells {forced}", flush=True)
    return biome_grid, gw, gh, extra


def pangea_terrain(spec, width, height, polygons):
    """Процедурный рельеф и биомы Пангеи (нет ETOPO/KG для 250 млн лет назад)."""
    RW, RH = terrain_dims(width, height)
    land_hi = raster_land_hi(polygons, width, height, RW, RH)
    elev, _inland = tr.procedural_pangea(land_hi, spec["seed"])
    ny = ((np.arange(RH) + 0.5) / RH).astype(np.float32)[:, None]
    d = np.abs(ny - 0.52) * np.ones((1, RW), dtype=np.float32)
    r = 0.78 * tr.value_noise((RH, RW), max(24, RW // 40), spec["seed"]) + \
        0.22 * tr.value_noise((RH, RW), max(8, RW // 160), spec["seed"] + 2)
    biome_px = np.where(d < 0.10, np.where(r < 0.6, 3, 7),
               np.where(d < 0.22, np.where(r < 0.5, 6, 7),
               np.where(d < 0.34, np.where(r < 0.6, 2, 1),
               np.where(d < 0.42, np.where(r < 0.6, 8, 5), 5)))).astype(np.uint8)
    kg_fake = np.ones((RH, RW), dtype=np.uint8)
    biome_px = tr.biome_override_mountains(biome_px, elev, kg_fake, thresh=1400.0)
    lat_abs = (d * 170.0).astype(np.float32)
    rgb = tr.render_rgb(elev, biome_px, kg_fake, lat_abs, np.float32(5000.0), np.float32(5000.0), spec["seed"])
    rgb[~land_hi] = tr.OCEAN_RGB
    terrain_name = f"{spec['id']}.terrain.png"
    tr.save_png(rgb, OUT / terrain_name)
    grid_w = 500
    grid_h = round(grid_w * height / width)
    biome_grid, cell_land, _ = tr.logical_grid(land_hi, biome_px, elev, grid_h, grid_w)
    forced = _finalize_grid(biome_grid, cell_land, polygons, width, height, grid_w, grid_h)
    print(f"  pangea terrain {RW}x{RH}, forced cells {forced}", flush=True)
    extra = {"terrain": {"src": terrain_name, "w": RW, "h": RH}, "rivers": [], "lakes": []}
    return biome_grid, grid_w, grid_h, extra


def build_ne_map(spec, ne_features, feature_bboxes, etopo=None, kg=None, rivers_feats=None, lakes_feats=None):
    lon_min, lat_min, lon_max, lat_max = spec["bbox"]
    aspect = (lon_max - lon_min) / (lat_max - lat_min)
    width = float(spec["width"])
    height = round(width / aspect, 2)
    proj = project_factory(spec, height)
    eps = float(spec.get("eps", 0.38 if spec.get("detail", "10m") == "10m" else 0.45))

    # clip polygons to bbox in lon/lat, then project
    clipped = []
    for feature, fb in zip(ne_features, feature_bboxes):
        if fb[2] < lon_min or fb[0] > lon_max or fb[3] < lat_min or fb[1] > lat_max:
            continue
        geom = feature["geometry"]
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        for poly in polys:
            rings_out = []
            for ri, ring in enumerate(poly):
                c = clip_ring_bbox(ring, spec["bbox"])
                if len(c) < 3:
                    continue
                if ri == 0 and ring_area(c) < 1e-4:
                    continue
                projected = [proj(lon, lat) for lon, lat in c]
                projected = simplify_ring(projected, eps)
                projected = [(round(x, 1), round(y, 1)) for x, y in projected]
                if len(projected) >= 3:
                    rings_out.append(projected)
            if rings_out:
                clipped.append(rings_out)

    RW, RH = terrain_dims(width, height)
    if etopo is not None and kg is not None:
        lon_line = lon_min + (np.arange(RW) + 0.5) / RW * (lon_max - lon_min)
        lat_line = lat_max - (np.arange(RH) + 0.5) / RH * (lat_max - lat_min)
        t0 = time.time()
        elev = etopo.sample_grid(lon_line, lat_line)
        print(f"  etopo sampled ({time.time() - t0:.1f}s)", flush=True)
        biomes, grid_w, grid_h, extra = equirect_terrain(spec, width, height, clipped, kg, elev, rivers_feats, lakes_feats)
        return assemble_map(spec, width, height, grid_w, grid_h, biomes, clipped, proj, extra)

    # fallback без ETOPO/KG: старая процедурная сетка биомов
    grid_w = min(512, max(64, round(width / 2)))
    grid_h = max(64, round(height / 2))
    land = rasterize_polygons(clipped, width, height, grid_w, grid_h)
    biomes = bytearray(grid_w * grid_h)
    seed = spec["seed"]
    for gy in range(grid_h):
        lat = lat_max - (gy + 0.5) / grid_h * (lat_max - lat_min)
        base = gy * grid_w
        for gx in range(grid_w):
            if land[base + gx]:
                lon = lon_min + (gx + 0.5) / grid_w * (lon_max - lon_min)
                biomes[base + gx] = biome_for(lon, lat, seed)
    return assemble_map(spec, width, height, grid_w, grid_h, biomes, clipped, proj)


def build_pangea_map(spec):
    pg = json.loads((DERIVED / "pangea_land.geojson").read_text(encoding="utf-8"))
    width = float(pg["pangea"]["width"])
    height = float(pg["pangea"]["height"])
    polygons = []
    for feature in pg["features"]:
        rings = [[(round(x, 1), round(y, 1)) for x, y in ring[:-1]] for ring in feature["geometry"]["coordinates"]]
        if rings and len(rings[0]) >= 3:
            polygons.append(rings)

    biomes, grid_w, grid_h, extra = pangea_terrain(spec, width, height, polygons)
    spec2 = dict(spec)
    spec2["bbox"] = [0, 0, width, height]
    return assemble_map(spec2, width, height, grid_w, grid_h, biomes, polygons, None, extra)


def build_flooded_map(spec, etopo, kg, rivers_feats=None, lakes_feats=None):
    """Flooded Earth +70m: downsample ETOPO 2022 (60") to a 1000x500 elevation field,
    threshold at 70 m, extract smooth contour + logical biome grid."""
    import numpy as np
    lon_min, lat_min, lon_max, lat_max = spec["bbox"]
    aspect = (lon_max - lon_min) / (lat_max - lat_min)
    width = float(spec["width"])
    height = round(width / aspect, 2)
    proj = project_factory(spec, height)
    hw, hh = int(width), int(round(height))
    t0 = time.time()

    et = etopo
    W, H = et.W, et.H
    SUB = 4  # sub-samples per world pixel side
    SW, SH = hw * SUB, hh * SUB
    # позиции суб-выборок в пикселях ETOPO (ближайший пиксель); учитывает bbox карты
    lon_s = lon_min + (np.arange(SW) + 0.5) / SW * (lon_max - lon_min)
    lat_s = lat_max - (np.arange(SH) + 0.5) / SH * (lat_max - lat_min)
    col_idx = np.clip(np.round((lon_s + 180.0) * 60.0 - 0.5), 0, W - 1).astype(np.int32)
    rows_idx = np.clip(np.round((90.0 - lat_s) * 60.0 - 0.5), 0, H - 1).astype(np.int32)
    samples = np.empty((SH, SW), dtype=np.float32)
    for r0 in range(0, SH, 200):
        r1 = min(SH, r0 + 200)
        et.sample_nearest(rows_idx[r0:r1], col_idx, samples[r0:r1])
        if (r0 // 200) % 2 == 0:
            print(f"  etopo rows {r1}/{SH} ({time.time() - t0:.1f}s)", flush=True)

    # NoData (-99999) и мусорные значения заменяем глубоким океаном, чтобы не портить сглаживание
    samples = np.where((samples > -9500) & np.isfinite(samples), samples, np.float32(-12000.0))
    # 4x4 sub-samples -> world pixel mean elevation; smooth with a small box blur
    elev = samples.reshape(hh, SUB, hw, SUB).mean(axis=(1, 3))
    pad = np.pad(elev, 1, mode="edge")
    smooth = (pad[:-2, :-2] + pad[:-2, 1:-1] + pad[:-2, 2:] + pad[1:-1, :-2] + 2 * pad[1:-1, 1:-1] +
              pad[1:-1, 2:] + pad[2:, :-2] + pad[2:, 1:-1] + pad[2:, 2:]) / 10.0
    land_np = (smooth > float(spec.get("iso", 70.0)))
    land_np &= (smooth > -9000)
    # поле высот для визуального слоя terrain (разрешение 2x мира = 2000x1000)
    RW2, RH2 = terrain_dims(width, height)
    elev_t = samples.reshape(hh * 2, 2, hw * 2, 2).mean(axis=(1, 3)).astype(np.float32)
    if elev_t.shape[0] < RH2:
        elev_t = np.pad(elev_t, ((0, RH2 - elev_t.shape[0]), (0, 0)), mode="edge")
    elif elev_t.shape[0] > RH2:
        elev_t = elev_t[:RH2]
    del samples
    print(f"  elevation field ready ({time.time() - t0:.1f}s), land fraction {land_np.mean():.4f}", flush=True)

    # marching squares iso 70 on the smoothed field (sub-pixel intersections).
    # Поле окружается рамкой воды (ниже iso), чтобы контуры, упирающиеся в край карты
    # (Антарктида, материки у границы региональных карт), замыкались по рамке, а не рвались.
    iso = float(spec.get("iso", 70.0))  # +70 = море поднято на 70 м; -70 = море ниже на 70 м (шельф — суша)
    f = np.full((hh + 2, hw + 2), -12000.0, dtype=np.float32)
    f[1:-1, 1:-1] = smooth
    hh1, hw1 = hh + 1, hw + 1
    a = f[:-1, :-1]
    b = f[:-1, 1:]
    c = f[1:, 1:]
    d = f[1:, :-1]
    ha, hb, hc, hd = a >= iso, b >= iso, c >= iso, d >= iso
    case = (ha.astype(np.int32) | (hb.astype(np.int32) << 1) | (hc.astype(np.int32) << 2) | (hd.astype(np.int32) << 3))
    ys, xs = np.nonzero((case != 0) & (case != 15))
    segs = []
    for y, x in zip(ys.tolist(), xs.tolist()):
        ca = int(case[y, x])
        va, vb, vc, vd = float(f[y, x]), float(f[y, x + 1]), float(f[y + 1, x + 1]), float(f[y + 1, x])
        T = R = B = L = None
        if ((ca & 1) != 0) != ((ca & 2) != 0):
            T = (x + 0.5 + (iso - va) / (vb - va), float(y))
        if ((ca & 2) != 0) != ((ca & 4) != 0):
            R = (float(x + 1), y + 0.5 + (iso - vb) / (vc - vb))
        if ((ca & 8) != 0) != ((ca & 4) != 0):
            B = (x + 0.5 + (iso - vd) / (vc - vd), float(y + 1))
        if ((ca & 1) != 0) != ((ca & 8) != 0):
            L = (float(x), y + 0.5 + (iso - va) / (vd - va))
        pairs = ()
        if ca == 1:
            pairs = ((L, T),)
        elif ca == 2:
            pairs = ((T, R),)
        elif ca == 3:
            pairs = ((L, R),)
        elif ca == 4:
            pairs = ((R, B),)
        elif ca == 5:
            pairs = ((T, R), (L, B)) if (va + vb + vc + vd) * 0.25 >= iso else ((L, T), (R, B))
        elif ca == 6:
            pairs = ((T, B),)
        elif ca == 7:
            pairs = ((L, B),)
        elif ca == 8:
            pairs = ((B, L),)
        elif ca == 9:
            pairs = ((T, B),)
        elif ca == 10:
            pairs = ((L, T), (R, B)) if (va + vb + vc + vd) * 0.25 >= iso else ((T, R), (L, B))
        elif ca == 11:
            pairs = ((R, B),)
        elif ca == 12:
            pairs = ((L, R),)
        elif ca == 13:
            pairs = ((T, R),)
        else:
            pairs = ((T, L),)
        for p, q in pairs:
            if p is not None and q is not None:
                segs.append((p, q))

    loops = stitch_loops(segs)
    sx, sy = width / hw, height / hh
    polygons = []
    frame = (0.0, 0.0, float(width), float(height))
    for pts in loops:
        # индексы поля с паддингом: узел p соответствует мировому (p - 0.5) * шаг
        pts = [((x - 0.5) * sx, (y - 0.5) * sy) for x, y in pts]
        if ring_area(pts) < 1.2:
            continue
        pts = simplify_ring(pts, 0.7)
        for _ in range(2):  # Chaikin smoothing
            new = []
            n2 = len(pts)
            for i in range(n2):
                ax, ay = pts[i]
                bx, by = pts[(i + 1) % n2]
                new.append((0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by))
                new.append((0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by))
            pts = new
        pts = clip_ring_bbox(pts, frame)
        pts = [(round(x, 1), round(y, 1)) for x, y in pts]
        if len(pts) >= 3 and ring_area(pts) >= 1.0:
            polygons.append([pts])

    print(f"  flooded contours done ({time.time() - t0:.1f}s): {len(polygons)} polygons", flush=True)
    biomes, grid_w, grid_h, extra = equirect_terrain(spec, width, height, polygons, kg, elev_t, rivers_feats, lakes_feats)
    return assemble_map(spec, width, height, grid_w, grid_h, biomes, polygons, proj, extra)


def stitch_loops(segments):
    from collections import defaultdict
    def key(p):
        return (round(p[0], 4), round(p[1], 4))
    adj = defaultdict(list)
    for i, (p, q) in enumerate(segments):
        adj[key(p)].append((i, q))
        adj[key(q)].append((i, p))
    used = [False] * len(segments)
    loops = []
    for si in range(len(segments)):
        if used[si]:
            continue
        p0, p1 = segments[si]
        used[si] = True
        sk = key(p0)
        pts = [p0]
        cur = p1
        while True:
            pts.append(cur)
            if key(cur) == sk:
                pts.pop()
                break
            nxt = None
            for j, other in adj[key(cur)]:
                if not used[j]:
                    nxt = (j, other)
                    break
            if nxt is None:
                break
            j, other = nxt
            used[j] = True
            cur = other
        if len(pts) >= 3:
            loops.append(pts)
    return loops


def assemble_map(spec, width, height, grid_w, grid_h, biomes, polygons, proj, extra=None):
    labels = []
    if proj is not None:
        for name, lon, lat in REGION_LABELS.get(spec["id"], []):
            x, y = proj(lon, lat)
            labels.append({"name": name, "lon": lon, "lat": lat, "x": round(x, 1), "y": round(y, 1)})
    else:
        for name, x, y in REGION_LABELS.get(spec["id"], []):
            labels.append({"name": name, "x": x, "y": y})
    vertices = sum(len(ring) for poly in polygons for ring in poly)
    land_cells = sum(1 for b in biomes if b)
    data = {
        "id": spec["id"],
        "title": spec["title"],
        "width": width,
        "height": height,
        "projection": "equirect" if spec["source"] in ("ne", "etopo") else "local",
        "bbox": spec["bbox"],
        "gridW": grid_w,
        "gridH": grid_h,
        "biomes": bytes(48 + b for b in biomes).decode("ascii"),
        "biomeNames": {str(k): v for k, v in BIOME_NAMES.items()},
        "landFraction": round(land_cells / float(grid_w * grid_h), 4),
        "polygons": polygons,
        "labels": labels,
        "stats": {"polygons": len(polygons), "vertices": vertices, "landCells": land_cells},
    }
    if extra:
        for k, v in extra.items():
            if v is not None:
                data[k] = v
        if "rivers" in data or "lakes" in data:
            data["stats"]["rivers"] = len(data.get("rivers") or [])
            data["stats"]["lakes"] = len(data.get("lakes") or [])
    return data


def feature_bboxes(features):
    out = []
    for feature in features:
        geom = feature["geometry"]
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        mnx = mny = 1e9
        mxx = mxy = -1e9
        for poly in polys:
            for ring in poly:
                for lon, lat in ring:
                    if lon < mnx:
                        mnx = lon
                    if lon > mxx:
                        mxx = lon
                    if lat < mny:
                        mny = lat
                    if lat > mxy:
                        mxy = lat
        out.append((mnx, mny, mxx, mxy))
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    args = [a for a in sys.argv[1:]]
    no_thumbs = "--no-thumbs" in args
    args = [a for a in args if not a.startswith("--")]
    if "--thumbs" in sys.argv[1:] or "--thumbs-only" in sys.argv[1:]:
        write_all_thumbs()
        if "--thumbs-only" in sys.argv[1:]:
            return
    if "--thumbs-only" in sys.argv[1:]:
        return
    ne = json.loads((RAW / "ne_50m_land.geojson").read_text(encoding="utf-8"))["features"]
    ne_boxes = feature_bboxes(ne)
    ne10 = None
    ne10_boxes = None
    etopo_path = RAW / "ETOPO_2022_v1_60s_N90W180_surface.tif"
    only = set(args)
    need_eq = [s for s in MAP_SPECS if (not only or s["id"] in only) and s["source"] in ("ne", "etopo")]
    etopo = None
    kg = None
    if need_eq and etopo_path.exists():
        print("opening ETOPO...", flush=True)
        etopo = tr.EtopoReader(etopo_path)
        if KG_PATH.exists():
            print("opening Koppen-Geiger...", flush=True)
            kg = tr.KgReader(KG_PATH)
        else:
            print("WARN: Koppen-Geiger raster missing, biomes fall back to latitude bands", flush=True)
    elif need_eq:
        print("WARN: ETOPO missing, equirect maps fall back to procedural biomes", flush=True)
    rivers_feats = json.loads(RIVERS_PATH.read_text(encoding="utf-8"))["features"] if RIVERS_PATH.exists() else []
    lakes_feats = json.loads(LAKES_PATH.read_text(encoding="utf-8"))["features"] if LAKES_PATH.exists() else []
    built = set()
    for spec in MAP_SPECS:
        if only and spec["id"] not in only:
            continue
        t0 = time.time()
        if spec["source"] == "ne":
            use10 = spec.get("detail", "10m") == "10m" and LAND10_PATH.exists()
            if use10:
                if ne10 is None:
                    print("loading Natural Earth 1:10m land...", flush=True)
                    ne10 = json.loads(LAND10_PATH.read_text(encoding="utf-8"))["features"]
                    ne10_boxes = feature_bboxes(ne10)
                data = build_ne_map(spec, ne10, ne10_boxes, etopo, kg, rivers_feats, lakes_feats)
            else:
                data = build_ne_map(spec, ne, ne_boxes, etopo, kg, rivers_feats, lakes_feats)
        elif spec["source"] == "pangea":
            data = build_pangea_map(spec)
        elif spec["source"] == "etopo":
            if etopo is None:
                print("SKIP flooded_earth: missing", etopo_path)
                continue
            data = build_flooded_map(spec, etopo, kg, rivers_feats, lakes_feats)
        else:
            continue
        path = OUT / f"{spec['id']}.json"
        path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        print(f"{spec['id']}: {data['width']}x{data['height']} grid {data['gridW']}x{data['gridH']} "
              f"land {data['landFraction']:.3f} polys {data['stats']['polygons']} verts {data['stats']['vertices']} "
              f"rivers {len(data.get('rivers') or [])} lakes {len(data.get('lakes') or [])} "
              f"size {path.stat().st_size // 1024} KB in {time.time() - t0:.1f}s", flush=True)
        built.add(spec["id"])
        if not no_thumbs:
            try:
                write_thumb(spec["id"])
            except Exception as exc:  # noqa: BLE001
                print(f"  WARN thumb {spec['id']}: {exc}", flush=True)
    write_index(built)


INDEX_META = {
    "earth": {
        "titleRu": "Земля",
        "desc": "Весь мир: рельеф и климатические биомы 2× разрешения, реки и озёра, 8 биомов, 500×250 логических клеток.",
        "source": "Natural Earth 1:50m (PD) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "flooded_earth": {
        "titleRu": "Затопленная Земля +70 м",
        "desc": "Земля после подъёма океана на 70 метров: рельеф, биомы, Антарктида до края карты (NOAA ETOPO 2022, CC0).",
        "source": "NOAA ETOPO 2022 (CC0-1.0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "afro_eurasia": {
        "titleRu": "Афро-Евразия",
        "desc": "Старый Свет с подписями регионов: Европа, Африка, Азия; рельеф, реки и озёра.",
        "source": "Natural Earth 1:50m (PD) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "east_asia": {
        "titleRu": "Восточная Азия",
        "desc": "Китай, Корея, Япония, Монголия, Тибет и Индокитай крупным планом; рельеф, реки и озёра.",
        "source": "Natural Earth 1:50m (PD) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "north_sea": {
        "titleRu": "Северное море",
        "desc": "Британия, Скандинавия и побережье Северного моря; рельеф, реки и озёра.",
        "source": "Natural Earth 1:50m (PD) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "west_africa": {
        "titleRu": "Западная Африка",
        "desc": "Западная Африка: Сахель, Гвинейский берег, Нигер; рельеф, реки и озёра.",
        "source": "Natural Earth 1:50m (PD) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "north_america": {
        "titleRu": "Северная Америка",
        "desc": "Канада, США, Мексика, Аляска и Гренландия; рельеф, реки и озёра.",
        "source": "Natural Earth 1:50m (PD) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "pangea": {
        "titleRu": "Пангея",
        "desc": "Суперконтинент с Панталассой и Тетисом (собственный сглаженный контур, процедурный рельеф).",
        "source": "собственный контур по CC0-растру",
    },

    "europe": {
        "titleRu": "Европа",
        "desc": "Европа крупным планом: Британские острова, Иберия, Италия, Скандинавия, Балканы, Восточная Европа и Анатолия; чёткие берега 1:10m, рельеф, реки и озёра.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "mediterranean": {
        "titleRu": "Средиземноморье",
        "desc": "Бассейн Средиземного моря: Иберия, Италия, Греция, Анатолия, Левант и Северная Африка.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "british_isles": {
        "titleRu": "Британские острова",
        "desc": "Великобритания и Ирландия крупным планом: Англия, Шотландия, Уэльс, Гебриды, Корнуолл.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "scandinavia": {
        "titleRu": "Скандинавия",
        "desc": "Норвегия, Швеция, Финляндия, Дания и Лапландия: фьорды, озёра, тайга и тундра.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "iberia": {
        "titleRu": "Иберия",
        "desc": "Пиренейский полуостров: Испания, Португалия, Каталония, Андалусия и Балеары.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "italy": {
        "titleRu": "Италия",
        "desc": "Апеннинский полуостров, Сицилия, Сардиния, Корсика, Альпы и мыс Бон в Тунисе.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "balkans": {
        "titleRu": "Балканы",
        "desc": "Балканский полуостров и Карпаты: Греция, Болгария, Румыния, Сербия, Хорватия, Венгрия.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "anatolia": {
        "titleRu": "Анатолия и Левант",
        "desc": "Малая Азия, Кипр, Левант, Северная Месопотамия и Армянское нагорье.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "middle_east": {
        "titleRu": "Ближний Восток",
        "desc": "Аравия, Иран, Месопотамия, Левант, Кавказ, Египет и Персидский залив.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "africa": {
        "titleRu": "Африка",
        "desc": "Континент целиком: Сахель, Конго, Эфиопия, Южная Африка и Мадагаскар.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "south_asia": {
        "titleRu": "Южная Азия",
        "desc": "Индостан: Индия, Пакистан, Бангладеш, Шри-Ланка, Гималаи и Непал.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "southeast_asia": {
        "titleRu": "Юго-Восточная Азия",
        "desc": "Индокитай, Малайский полуостров, Индонезия, Филиппины и Новая Гвинея.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "china": {
        "titleRu": "Китай",
        "desc": "Китай, Маньчжурия, Монголия, Тибет, Синьцзян, Гоби и Корея.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "japan_korea": {
        "titleRu": "Япония и Корея",
        "desc": "Японский архипелаг (Хонсю, Хоккайдо, Кюсю, Сикоку), Корейский полуостров и Чеджу.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "central_asia": {
        "titleRu": "Центральная Азия",
        "desc": "Казахстан, Узбекистан, Туркмения, Киргизия, Таджикистан, Каспий, Арал и Тянь-Шань.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "south_america": {
        "titleRu": "Южная Америка",
        "desc": "Амазония, Анды, Пампы, Патагония, Гвиана и Огненная Земля.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "central_america": {
        "titleRu": "Центральная Америка",
        "desc": "Мексика, Юкатан, Центральная Америка, Куба, Гаити, Ямайка и Флорида.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "caribbean": {
        "titleRu": "Карибы",
        "desc": "Большие и Малые Антильские острова, Багамы, Тринидад и Юкатан.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "australia": {
        "titleRu": "Австралия и Новая Зеландия",
        "desc": "Австралийский континент, Тасмания и обе части Новой Зеландии.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "greenland_arctic": {
        "titleRu": "Гренландия и Арктика",
        "desc": "Гренландия, Исландия, Свальбард, Ян-Майен и арктические проливы.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "himalaya": {
        "titleRu": "Гималаи и Тибет",
        "desc": "Тибет, Гималаи, Непал, Бутан, Кашмир, Эверест и Таримская впадина.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "doggerland": {
        "titleRu": "Доггерленд (−70 м)",
        "desc": "Северное море при уровне моря на 70 м ниже современного: Доггерленд — суша, Британия соединена с Европой (NOAA ETOPO 2022, CC0).",
        "source": "NOAA ETOPO 2022 (CC0-1.0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "sundaland": {
        "titleRu": "Сундаланд (−70 м)",
        "desc": "Юго-Восточная Азия при уровне моря на 70 м ниже современного: Суматра, Ява и Борнео — один полуостров (NOAA ETOPO 2022, CC0).",
        "source": "NOAA ETOPO 2022 (CC0-1.0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },

    # --- п. 133: речные цивилизации
    "nile": {
        "titleRu": "Нил и дельта",
        "desc": "Долина и дельта Нила, Синай, Левант и Красное море: плотная карта для коротких партий на 15–20 ходов.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "mesopotamia": {
        "titleRu": "Междуречье",
        "desc": "Тигр и Евфрат от Ассирии до Шумера, Загрос и Персидский залив — колыбель первых городов.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "indus": {
        "titleRu": "Инд",
        "desc": "Долина Инда, Пенджаб, Синд, Гуджарат и пустыня Тар: речная цивилизация Хараппы.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "huanghe": {
        "titleRu": "Хуанхэ и Янцзы",
        "desc": "Две великие реки Китая, Северо-Китайская равнина, Сычуань и Жемчужная река.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "danube_rhine": {
        "titleRu": "Дунай и Рейн",
        "desc": "Рейн, Дунай, Альпы, Богемия и Балканы — речные рубежи Европы.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    # --- п. 134: архипелаги и моря
    "aegean": {
        "titleRu": "Эгейское море",
        "desc": "Греция, Крит, Киклады, Родос, Кипр и берега Анатолии: архипелаг для морских переходов и колоний.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "indonesia_philippines": {
        "titleRu": "Индонезия и Филиппины",
        "desc": "Суматра, Ява, Борнео, Сулавеси, Лусон, Минданао, Молукки и Новая Гвинея — тысячи островов.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "iceland_atlantic": {
        "titleRu": "Исландия и Северная Атлантика",
        "desc": "Исландия, Фареры, Ян-Майен, восточная Гренландия и Норвежское море.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "japan_archipelago": {
        "titleRu": "Японский архипелаг",
        "desc": "Хоккайдо, Хонсю, Сикоку, Кюсю и Рюкю с морями вокруг — плотный архипелаг для коротких партий.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    # --- п. 135: Шёлковый путь, полярные карты, затопления и оледенения
    "silk_road": {
        "titleRu": "Шёлковый путь",
        "desc": "Коридор от Чанъаня и Дуньхуана через Тарим, Самарканд, Мерв и Багдад к Константинополю.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "arctic": {
        "titleRu": "Арктика",
        "desc": "Северный Ледовитый океан, Гренландия, Свальбард, север Канады, Аляска и Сибирь.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "antarctica": {
        "titleRu": "Антарктика",
        "desc": "Южный материк целиком: Антарктический полуостров, Земля Мэри Бэрд, Восточная Антарктида и шельф Росса.",
        "source": "Natural Earth 1:10m Land (Public Domain) + ETOPO 2022 (CC0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "europe_70m": {
        "titleRu": "Европа +70 м",
        "desc": "Европа после подъёма океана на 70 метров: Доггерленд и Северное море — вода, Британия — архипелаг, низменности затоплены (NOAA ETOPO 2022, CC0).",
        "source": "NOAA ETOPO 2022 (CC0-1.0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "europe_iceage": {
        "titleRu": "Европа ледникового периода",
        "desc": "Европа при уровне моря на 120 м ниже современного: ледниковый щит на севере, Доггерленд и суша вместо проливов (NOAA ETOPO 2022, CC0).",
        "source": "NOAA ETOPO 2022 (CC0-1.0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
    "mediterranean_70m": {
        "titleRu": "Средиземноморье +70 м",
        "desc": "Средиземное море после подъёма океана на 70 метров: дельты и прибрежные равнины под водой (NOAA ETOPO 2022, CC0).",
        "source": "NOAA ETOPO 2022 (CC0-1.0) + Köppen-Geiger, Beck et al. 2018 (CC BY 4.0)",
    },
}


THUMB_W, THUMB_H = 240, 120


def write_thumb(map_id):
    """Миниатюра карты 240x120 из terrain.png: вписать без обрезки, поля — цвет океана.
    Палитровая PNG (128 цветов) — лёгкая для меню."""
    from PIL import Image
    ter_path = OUT / f"{map_id}.terrain.png"
    if not ter_path.exists():
        return None
    im = Image.open(ter_path).convert("RGB")
    sw, sh = im.size
    scale = min(THUMB_W / float(sw), THUMB_H / float(sh))
    nw, nh = max(1, int(round(sw * scale))), max(1, int(round(sh * scale)))
    resample = getattr(Image, "Resampling", Image).LANCZOS
    small = im.resize((nw, nh), resample)
    canvas = Image.new("RGB", (THUMB_W, THUMB_H), tr.OCEAN_RGB)
    canvas.paste(small, ((THUMB_W - nw) // 2, (THUMB_H - nh) // 2))
    out = OUT / f"{map_id}.thumb.png"
    q = canvas.quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    q.save(out, optimize=True)
    return out.name


def write_all_thumbs():
    """Пересобрать миниатюры для всех карт в maps/processed (старых и новых)."""
    ids = []
    for spec in MAP_SPECS:
        ids.append(spec["id"])
    for pth in sorted(OUT.glob("*.terrain.png")):
        mid = pth.name[: -len(".terrain.png")]
        if mid not in ids:
            ids.append(mid)
    n = 0
    for mid in ids:
        if not (OUT / f"{mid}.terrain.png").exists():
            continue
        name = write_thumb(mid)
        if name:
            n += 1
            print(f"thumb {name}: {(OUT / name).stat().st_size // 1024} KB", flush=True)
    print(f"thumbs: {n}", flush=True)


def write_index(built):
    """Обновить maps/processed/index.json по фактически собранным картам."""
    index_path = OUT / "index.json"
    prev = {}
    if index_path.exists():
        try:
            for e in json.loads(index_path.read_text(encoding="utf-8")).get("maps", []):
                prev[e["id"]] = e
        except Exception:
            prev = {}
    items = []
    for spec in MAP_SPECS:
        mid = spec["id"]
        jpath = OUT / f"{mid}.json"
        if not jpath.exists():
            continue
        prev_entry = prev.get(mid, {})
        if mid not in built and prev_entry and prev_entry.get("version") == 2:
            prev_entry.setdefault("thumb", f"{mid}.thumb.png")
            items.append(prev_entry)
            continue
        d = json.loads(jpath.read_text(encoding="utf-8"))
        meta = INDEX_META.get(mid, {})
        st = d.get("stats", {})
        ter = d.get("terrain") or {}
        items.append({
            "id": mid,
            "version": 2,
            "title": spec["title"],
            "titleRu": meta.get("titleRu", spec["title"]),
            "desc": meta.get("desc", ""),
            "width": d["width"],
            "height": d["height"],
            "source": meta.get("source", ""),
            "terrain": ter.get("src") or "",
            "thumb": f"{mid}.thumb.png",
            "rivers": len(d.get("rivers") or []),
            "lakes": len(d.get("lakes") or []),
            "polygons": st.get("polygons", 0),
        })
    index_path.write_text(json.dumps({"version": 2, "maps": items}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"index.json: {len(items)} maps", flush=True)


if __name__ == "__main__":
    main()
