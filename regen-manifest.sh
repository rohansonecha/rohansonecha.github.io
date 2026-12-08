#!/usr/bin/env bash
# Regenerate images-manifest.json (used by debug.html to list every photo on disk)
# and the resized WebP copies in images-sized/ that the lightbox serves
# (regen-variants.py, needs Pillow), and the travel pages (build-travel.py).
# Run this whenever you add or remove image files or places.
set -euo pipefail
cd "$(dirname "$0")"
find images -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' -o -iname '*.webp' -o -iname '*.gif' \) \
  | sort \
  | python3 -c "import sys, json; print(json.dumps(sorted(l.strip() for l in sys.stdin if l.strip()), indent=2))" \
  > images-manifest.json
echo "wrote images-manifest.json ($(grep -c '\"images/' images-manifest.json) files)"
python3 regen-variants.py
python3 build-travel.py
