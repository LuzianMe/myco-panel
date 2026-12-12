"""Records demo.html (made by demo.mts) in headless Chromium and turns it into demo.gif; or another page with the
same contract (window.demoEnd, window.play()), such as pal.html from pal.mts.

Needs Python Playwright with its Chromium (pip install playwright; playwright install chromium) and ffmpeg.
  python3 record-demo.py [folder] [out gif] [page] [gif width] [view width] [view height]
  (defaults: this folder, ../../assets/demo.gif, demo.html, 800, 1000, 700)
"""
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

here = Path(__file__).resolve().parent
folder = Path(sys.argv[1] if len(sys.argv) > 1 else here).resolve()
out = Path(sys.argv[2] if len(sys.argv) > 2 else here / '../../assets/demo.gif').resolve()
page_name = sys.argv[3] if len(sys.argv) > 3 else 'demo.html'
WIDTH = int(sys.argv[4]) if len(sys.argv) > 4 else 800
VIEW = {'width': int(sys.argv[5]) if len(sys.argv) > 5 else 1000, 'height': int(sys.argv[6]) if len(sys.argv) > 6 else 700}
FPS = 10

with tempfile.TemporaryDirectory() as tmp:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport=VIEW, record_video_dir=tmp, record_video_size=VIEW)
        page = context.new_page()
        opened = time.monotonic()
        page.goto((folder / page_name).as_uri())
        page.wait_for_timeout(1500)
        end = page.evaluate('window.demoEnd')
        skip = time.monotonic() - opened
        page.evaluate('window.play()')
        page.wait_for_timeout(end)
        video = page.video.path()
        context.close()
        browser.close()
    palette = Path(tmp) / 'palette.png'
    scale = f'fps={FPS},scale={WIDTH}:-1:flags=lanczos'
    trim = ['-ss', f'{skip:.2f}', '-t', f'{end / 1000:.2f}', '-i', video]
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *trim, '-vf', f'{scale},palettegen=max_colors=96:stats_mode=diff', palette], check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *trim, '-i', palette, '-lavfi', f'{scale}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle', out], check=True)
print(f'wrote {out} ({out.stat().st_size // 1024} KB)')
