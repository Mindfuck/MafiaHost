"""Build and sign the application on its target architecture using Apple's tools."""
import json
import os
import platform
import plistlib
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

# Upstream v1.14.1 ships Linux and Windows binaries only.
LIVEKIT_COMMIT = '8a74bad9688b94282ffb8f511a1f6645738886d1'
LIVEKIT_SHA = '260fb749115fdd6e51c0ca5727f2a45651261ac7c78dcc9bc60258413910d4ff'
CLOUD_SHA = {
    'arm64': '9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3',
    'amd64': 'f64432dc7b116f78f70853900cc2bb2fd8bc2d9b38acd704b23dcdce2cacfa97',
}


def run(*cmd, **opts):
    subprocess.run(cmd, check=True, **opts)


def make_icon(resources, tmp):
    icons = tmp / 'MafiaHost.iconset'
    icons.mkdir()
    for size in (16, 32, 128, 256, 512):
        for scale in (1, 2):
            pixels = str(size * scale)
            suffix = '@2x' if scale == 2 else ''
            dest = icons / f'icon_{size}x{size}{suffix}.png'
            run('sips', '-z', pixels, pixels, 'launcher/hat.png', '--out', dest,
                stdout=subprocess.DEVNULL)
    run('iconutil', '-c', 'icns', icons, '-o', resources / 'MafiaHost.icns')


def build_app(root, release, download, fetch, copy_resources):
    arch = platform.machine()
    if platform.system() != 'Darwin' or arch not in ('arm64', 'x86_64'):
        raise SystemExit('Run the macOS build on an Apple Silicon or Intel Mac.')
    goarch = 'arm64' if arch == 'arm64' else 'amd64'
    name = 'arm64' if arch == 'arm64' else 'x64'
    archive = release / f'MafiaHost-macos-{name}.zip'
    version = json.loads((root / 'package.json').read_text())['version']
    # Both the AppKit menu and LiveKit's go-osstat CPU monitor require CGo on Darwin.
    env = dict(os.environ, MACOSX_DEPLOYMENT_TARGET='13.0', GOARCH=goarch, CGO_ENABLED='1')
    source = download(f'https://codeload.github.com/livekit/livekit/tar.gz/{LIVEKIT_COMMIT}',
                      f'livekit-{LIVEKIT_COMMIT}.tar.gz', LIVEKIT_SHA)
    cloud = fetch('cloudflare/cloudflared', '2026.12.2',
                  f'cloudflared-darwin-{goarch}.tgz', CLOUD_SHA[goarch])

    with tempfile.TemporaryDirectory(dir=release) as staging:
        tmp = Path(staging)
        app = tmp / 'MafiaHost.app'
        contents = app / 'Contents'
        helpers = contents / 'Helpers'
        resources = contents / 'Resources'
        executable = contents / 'MacOS' / 'MafiaHost'
        helpers.mkdir(parents=True)
        executable.parent.mkdir()
        copy_resources(resources)
        make_icon(resources, tmp)
        info = {
            'CFBundleName': 'MafiaHost',
            'CFBundleExecutable': 'MafiaHost',
            'CFBundleIdentifier': 'com.github.mindfuck.mafiahost',
            'CFBundlePackageType': 'APPL',
            'CFBundleIconFile': 'MafiaHost.icns',
            'CFBundleShortVersionString': version,
            'CFBundleVersion': version,
            'LSMinimumSystemVersion': env['MACOSX_DEPLOYMENT_TARGET'],
            'LSUIElement': True,
            'NSLocalNetworkUsageDescription': 'MafiaHost підключає камери й мікрофони учасників гри.',
        }
        (contents / 'Info.plist').write_bytes(plistlib.dumps(info))
        with tarfile.open(source) as tar:
            tar.extractall(tmp, filter='data')
        with tarfile.open(cloud) as tar, (helpers / 'cloudflared').open('wb') as fh:
            shutil.copyfileobj(tar.extractfile('cloudflared'), fh)
        (helpers / 'cloudflared').chmod(0o755)
        run('go', 'build', '-trimpath', '-ldflags=-s -w', '-o', helpers / 'livekit-server',
            './cmd/server', cwd=tmp / f'livekit-{LIVEKIT_COMMIT}', env=env)
        run('go', 'build', '-trimpath', '-ldflags=-s -w', '-o', executable, '.',
            cwd=root / 'launcher', env=env)
        run('node_modules/.bin/bun', 'build', 'server/index.ts', '--compile',
            '--target=bun-darwin-' + name, '--outfile', helpers / 'mafia-server')

        # Sign nested binaries first. Ad-hoc signatures do not provide notarization.
        for binary in helpers.iterdir():
            run('lipo', binary, '-verify_arch', arch)
            run('codesign', '--force', '--sign', '-', binary)
        run('lipo', executable, '-verify_arch', arch)
        run('codesign', '--force', '--sign', '-', app)
        run('codesign', '--verify', '--deep', '--strict', app)
        run('ditto', '-c', '-k', '--keepParent', '--norsrc', app, archive)
    print(archive)
