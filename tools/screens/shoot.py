"""Shoots an SVG or HTML file to a PNG in headless Chromium, the engine the panel is shown in (resvg, used before,
placed end-anchored text with spacing wrongly and cut it off).

Needs Python Playwright with its Chromium (pip install playwright; playwright install chromium).
  python3 shoot.py IN OUT WIDTH HEIGHT [ZOOM] [SECONDS]
SECONDS pauses every animation at that time (default 0: the first frame). An HTML page is shot to its body's size.
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

src, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
width, height = int(sys.argv[3]), int(sys.argv[4])
zoom = float(sys.argv[5]) if len(sys.argv) > 5 else 1
at = float(sys.argv[6]) if len(sys.argv) > 6 else 0

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': width, 'height': height}, device_scale_factor=zoom)
    page.goto(src.as_uri())
    page.wait_for_timeout(300)
    page.evaluate(f"document.querySelectorAll('svg').forEach(s => {{ s.pauseAnimations(); s.setCurrentTime({at}) }})")
    page.wait_for_timeout(200)
    if src.suffix == '.html':
        page.locator('body').screenshot(path=str(out))
    else:
        page.screenshot(path=str(out), omit_background=True)
    browser.close()
