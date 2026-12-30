"""Stage the static site and live sample from the exact popup shipped in the zip."""
import json
from pathlib import Path
from shutil import copyfile, copytree
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'website'
DEST = ROOT / 'output' / 'site'
DEMO = DEST / 'demo'
version = json.loads((ROOT / 'chrome/manifest.json').read_text())['version']
copytree(SOURCE, DEST, dirs_exist_ok=True)
DEMO.mkdir(exist_ok=True)
with ZipFile(SOURCE / 'downloads' / f'citation-tracker-{version}.zip') as archive:
    for name in archive.namelist():
        if name in ('popup.css', 'popup.js', 'startup.js', 'i18n.js', 'scholar-config.js', 'portrait.js', 'comparison.js', 'paper-utils.js', 'LICENSE') or name.startswith(('fonts/', 'icons/')):
            archive.extract(name, DEMO)
    html = archive.read('popup.html').decode('utf-8')
    html = html.replace('<html lang="en"', f'<html data-sample="true" data-version="{version}" lang="en"')
    html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n    <meta name="robots" content="noindex">')
    html = html.replace('<script src="i18n.js">', '<script src="sample.js"></script>\n    <script src="i18n.js">')
    (DEMO / 'index.html').write_text(html)
copyfile(ROOT / 'tests/popup-preview.js', DEMO / 'sample.js')
index = DEST / 'index.html'
index.write_text(index.read_text().replace('../tests/popup-preview.html', 'demo/index.html'))
print(f'Prepared {DEST.relative_to(ROOT)} with the v{version} interactive demo')


def create_portable_demo():
    """Bundle a standalone offline workspace with sample data for local review."""
    import base64
    import re
    from html import escape

    def embed(asset, mime):
        encoded = base64.b64encode((DEMO / asset).read_bytes()).decode('ascii')
        return f'data:{mime};base64,{encoded}'

    page = (DEMO / 'index.html').read_text()
    page = page.replace('icons/logo.svg', embed('icons/logo.svg', 'image/svg+xml'))
    fonts = (DEMO / 'fonts/fonts.css').read_text()
    fonts = re.sub(r'url\(([^)]+\.woff2)\)', lambda match: 'url(' + embed('fonts/' + match[1], 'font/woff2') + ')', fonts)
    styles = (DEMO / 'popup.css').read_text().replace('@import url("fonts/fonts.css");', fonts)
    page = page.replace('<link rel="stylesheet" href="popup.css">', '<style>' + styles + '</style>')
    sprite = (DEMO / 'icons/interface.svg').read_text().replace('<svg ', '<svg style="position:absolute" width="0" height="0" aria-hidden="true" ', 1)
    # Namespace inline symbols so they cannot shadow the view container IDs.
    sprite = sprite.replace('<symbol id="', '<symbol id="glyph-')
    page = page.replace('<body>', '<body>' + sprite)
    licenses = ['LICENSE', 'fonts/Roboto-OFL.txt', 'fonts/NotoSansSC-OFL.txt']
    notices = '\n'.join((DEMO / license_file).read_text() for license_file in licenses)
    page = page.replace('</body>', '<pre hidden>' + escape(notices) + '</pre>\n  </body>')
    page = re.sub(r'<script src="([\w.-]+\.js)"></script>',
                  lambda match: '<script>\n' + (DEMO / match[1]).read_text() + '\n</script>', page)
    page = page.replace('icons/interface.svg#', '#glyph-')
    for layout, filename in [('workspace', 'demo'), ('popup', 'popup')]:
        target = DEST.parent / f'citation-tracker-{filename}.html'
        target.write_text(page.replace('<html ', f'<html data-layout="{layout}" ', 1))
        print(f'Prepared {target.relative_to(ROOT)} for offline review')


create_portable_demo()
