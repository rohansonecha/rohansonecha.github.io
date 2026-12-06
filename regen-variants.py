#!/usr/bin/env python3
"""Generate resized WebP copies of every photo in images/ for the lightbox.

For each images/<place>/<name>.jpg this writes
  images-sized/<place>/<name>-1000.webp   long edge 1000px
  images-sized/<place>/<name>-2000.webp   long edge 2000px (never upscaled)
and images-variants.json, which maps "images/<place>/<name>.jpg" to the
original's [width, height]. lightbox.js reads that JSON to build srcset/sizes.

Originals in images/ are never modified; they stay the JPEG fallback.
Variants that already exist are skipped, so re-running is fast and does not
change any file. Pass --force to re-encode every variant (needed after changing
QUALITY or SIZES, or after replacing a photo in place under the same name).
Variants whose original was deleted are removed.

Needs Pillow with WebP:  python3 -m pip install Pillow
Usage:                   python3 regen-variants.py [--force]
regen-manifest.sh runs this script, so ./regen-manifest.sh is the one command
to run after adding or removing photos.
"""
import argparse
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image, ImageOps, features

ROOT = Path(__file__).resolve().parent
SRC = ROOT / 'images'
OUT = ROOT / 'images-sized'
JSON_OUT = ROOT / 'images-variants.json'
SIZES = (1000, 2000)  # long-edge px; keep in sync with VARIANT_SIZES in lightbox.js
QUALITY = 82
EXTS = {'.jpg', '.jpeg'}


def variant_path(src, size):
    rel = src.relative_to(SRC)
    return OUT / rel.parent / f'{rel.stem}-{size}.webp'


def process(src_str, force):
    """Write missing variants of one photo; return (json key, [w, h])."""
    src = Path(src_str)
    todo = [s for s in SIZES if force or not variant_path(src, s).exists()]
    with Image.open(src) as im:
        # Browsers apply EXIF rotation, so report the displayed size.
        orientation = im.getexif().get(0x0112, 1)
        w, h = im.size if orientation < 5 else im.size[::-1]
        if todo:
            icc = im.info.get('icc_profile')
            im = ImageOps.exif_transpose(im).convert('RGB')
            for size in todo:
                out = variant_path(src, size)
                out.parent.mkdir(parents=True, exist_ok=True)
                v = im.copy()
                v.thumbnail((size, size), Image.LANCZOS)
                tmp = out.with_name(out.name + '.tmp')
                v.save(tmp, 'WEBP', quality=QUALITY, method=6, icc_profile=icc)
                os.replace(tmp, out)
    return src.relative_to(ROOT).as_posix(), [w, h]


def main():
    ap = argparse.ArgumentParser(description='Generate resized WebP copies of images/ into images-sized/.')
    ap.add_argument('--force', action='store_true', help='re-encode variants that already exist')
    args = ap.parse_args()
    if not features.check('webp'):
        sys.exit('Pillow was built without WebP support; reinstall: python3 -m pip install --force-reinstall Pillow')

    srcs = sorted(p for p in SRC.rglob('*') if p.is_file() and p.suffix.lower() in EXTS)
    with ProcessPoolExecutor() as pool:
        dims = dict(pool.map(process, [str(p) for p in srcs], [args.force] * len(srcs)))

    wanted = {variant_path(p, s) for p in srcs for s in SIZES}
    removed = 0
    if OUT.exists():
        for f in OUT.rglob('*'):
            if f.is_file() and f not in wanted:
                f.unlink()
                removed += 1
        for d in sorted((d for d in OUT.rglob('*') if d.is_dir()), reverse=True):
            if not any(d.iterdir()):
                d.rmdir()

    JSON_OUT.write_text(json.dumps(dict(sorted(dims.items())), indent=1) + '\n')
    print(f'images-sized/: {len(srcs)} photos, {len(wanted)} variants, '
          f'removed {removed} orphan(s); wrote {JSON_OUT.name}')


if __name__ == '__main__':
    main()
