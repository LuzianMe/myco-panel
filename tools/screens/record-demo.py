"""Records demo.html (made by demo.mts) in headless Chromium and turns it into demo.gif.

Needs Python Playwright with its Chromium (pip install playwright; playwright install chromium) and ffmpeg.
  python3 record-demo.py [folder with demo.html] [out gif]   (default: this folder, ../../assets/demo.gif)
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
FPS = 10
WIDTH = 800

with tempfile.TemporaryDirectory() as tmp:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={'width': 1000, 'height': 700}, record_video_dir=tmp, record_video_size={'width': 1000, 'height': 700})
        page = context.new_page()
        opened = time.monotonic()
        page.goto((folder / 'demo.html').as_uri())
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
