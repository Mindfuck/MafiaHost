"""Build Windows/Linux ZIPs on Linux or a native application archive on macOS. Run npm ci and npm run build first."""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
CACHE = Path(os.environ.get('DOWNLOAD_DIR', ROOT / '.tmp'))
CACHE.mkdir(exist_ok=True)
RELEASE = ROOT / 'release'
RELEASE.mkdir(exist_ok=True)

def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def download(url, filename, sha):
    target = CACHE / filename
    if not target.exists():
        subprocess.run(['curl', '-fsSL', '--retry', '3', '-o', target, url], check=True)
    if checksum(target) != sha:
        raise ValueError(f'Checksum mismatch for {filename}')
    return target

def fetch(repo, version, filename, sha):
    url = f'https://github.com/{repo}/releases/download/{version}/{filename}'
    return download(url, filename, sha)

def copy_resources(out):
    shutil.copytree('client/dist',out/'client/dist')
    for filename in ['README.md','README.en.md','LICENSE','THIRD_PARTY.md']:
        shutil.copy(filename, out)
    notices = out/'licenses'
    notices.mkdir()
    for pkg in Path('node_modules').glob('**/package.json'):
        if 'node_modules' not in pkg.parts or pkg.parent.name in ['dist','lib','src']:
            continue
        for lic in pkg.parent.glob('LICEN[SC]E*'):
            if lic.is_file():
                shutil.copy(lic,notices/('-'.join(lic.parts[1:])))
    for filename in ['launcher/go-LICENSE','infra/Bun-LICENSE.md','infra/Apache-2.0.txt','infra/DeepFilterNet-LICENSE','launcher/systray-LICENSE','launcher/sys-LICENSE']:
        shutil.copy(filename,notices)

def portable_guides(out):
    # Existing Windows/Linux launchers reject unknown top-level files during
    # updates. Keep docs out of client/dist, which is served to guests.
    readme = out / 'README.md'
    translation = out / 'README.en.md'
    readme.write_text(readme.read_text().replace('](README.en.md)', '](client/README.en.md)')
                      .replace('](client/public/', '](client/dist/'))
    text = translation.read_text().replace('](client/public/', '](dist/')
    for name in ['README.md', 'THIRD_PARTY.md', 'LICENSE']:
        text = text.replace(f']({name})', f'](../{name})')
    (out / 'client' / 'README.en.md').write_text(text)
    translation.unlink()

def build(platform):
    win = platform == 'win'
    osname = 'windows' if win else 'linux'
    ext = '.exe' if win else ''
    out = RELEASE / platform
    if out.exists():
        shutil.rmtree(out)
    binaries = out / 'bin'
    binaries.mkdir(parents=True)
    live = fetch('livekit/livekit', 'v1.14.1', 'livekit_1.14.1_windows_amd64.zip' if win else 'livekit_1.14.1_linux_amd64.tar.gz',
                 'e97e314cde8907ed0a99aebca43f569f9e1ddb0a04e995c37bd04c4acf202734' if win else
                 '29343c0fec9fd0ef87e68fd339eb7aae4b8c9c22217db7b5695bb0290f91eb54')
    cloud = fetch('cloudflare/cloudflared', '2026.12.2', 'cloudflared-windows-amd64.exe' if win else 'cloudflared-linux-amd64',
                  '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264' if win else
                  '758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2')
    shutil.copyfile(cloud, binaries / ('cloudflared'+ext))
    lk = 'livekit-server'+ext
    if win:
        with zipfile.ZipFile(live) as f:
            (binaries/lk).write_bytes(f.read(lk))
    else:
        with tarfile.open(live) as f:
            (binaries/lk).write_bytes(f.extractfile(lk).read())
    for f in binaries.iterdir():
        f.chmod(0o755)
    subprocess.run(['go','build','-ldflags=-s -w'+(' -H windowsgui' if win else ''),
                    '-o',out/('MafiaHost'+ext),'.'], cwd='launcher', check=True,
                    env={**os.environ,'GOOS':osname,'GOARCH':'amd64','CGO_ENABLED':'0'})
    subprocess.run(['node_modules/.bin/bun','build','server/index.ts','--compile',
                    '--target=bun-'+osname+'-x64','--outfile',binaries/('mafia-server'+ext)],check=True)
    copy_resources(out)
    portable_guides(out)
    version = json.loads((ROOT / 'package.json').read_text())['version']
    name = RELEASE / f'MafiaHost-v{version}-{platform}.zip'
    with zipfile.ZipFile(name,'w',zipfile.ZIP_DEFLATED,compresslevel=5) as f:
        for item in sorted(out.rglob('*')):
            f.write(item,Path('MafiaHost')/item.relative_to(out))
    print(name,checksum(name))

if __name__=='__main__':
    defaults = ['macos'] if sys.platform == 'darwin' else ['linux', 'win']
    for arg in sys.argv[1:] or defaults:
        if arg == 'macos':
            from macos import build_app
            build_app(ROOT, RELEASE, download, copy_resources)
            continue
        if arg not in ['win','linux']:
            raise ValueError(arg)
        build(arg)
