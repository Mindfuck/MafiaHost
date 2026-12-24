"""Build and sign the application on its target architecture using Apple's tools."""
import json
import os
import platform
import plistlib
import subprocess
import tarfile
import tempfile
from pathlib import Path

# Upstream v1.14.1 ships Linux and Windows binaries only.
LIVEKIT_COMMIT = '8a74bad9688b94282ffb8f511a1f6645738886d1'
LIVEKIT_SHA = '260fb749115fdd6e51c0ca5727f2a45651261ac7c78dcc9bc60258413910d4ff'
# The prebuilt 2026.12.2 macOS binaries target macOS 15. Build the same release
# with the same deployment target as the launcher so the tunnel also works on 13/14.
CLOUD_COMMIT = '73fc76dfd2d2af8e9714d0b31fbb81b95e4f40df'
CLOUD_SHA = '27867a1032400efa3df42efdece0f86f1f46302066054501a1b4f7944e6e817a'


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


def build_app(root, release, download, copy_resources):
    arch = platform.machine()
    if platform.system() != 'Darwin' or arch not in ('arm64', 'x86_64'):
        raise SystemExit('Run the macOS build on an Apple Silicon or Intel Mac.')
    goarch = 'arm64' if arch == 'arm64' else 'amd64'
    name = 'arm64' if arch == 'arm64' else 'x64'
    version = json.loads((root / 'package.json').read_text())['version']
    archive = release / f'MafiaHost-v{version}-macos-{name}.zip'
    # Both the AppKit menu and LiveKit's go-osstat CPU monitor require CGo on Darwin.
    env = dict(os.environ, MACOSX_DEPLOYMENT_TARGET='13.0', GOARCH=goarch, CGO_ENABLED='1')

    def build_helper(repo, commit, sha, name, command, flags=''):
        folder = f'{repo.split("/")[-1]}-{commit}'
        archive = download(f'https://codeload.github.com/{repo}/tar.gz/{commit}',
                           folder + '.tar.gz', sha)
        with tarfile.open(archive) as tar:
            tar.extractall(tmp, filter='data')
        run('go', 'build', '-mod=readonly', '-trimpath', '-buildvcs=false',
            '-ldflags=-s -w ' + flags, '-o', helpers / name, command,
            cwd=tmp / folder, env=env)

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
            'CFBundleDevelopmentRegion': 'uk',
            'CFBundleName': 'Мафія',
            'CFBundleDisplayName': 'Мафія',
            'CFBundleExecutable': 'MafiaHost',
            'CFBundleIdentifier': 'com.github.mindfuck.mafiahost',
            'CFBundlePackageType': 'APPL',
            'CFBundleIconFile': 'MafiaHost.icns',
            'CFBundleShortVersionString': version,
            'CFBundleVersion': version,
            'LSMinimumSystemVersion': env['MACOSX_DEPLOYMENT_TARGET'],
            'LSUIElement': True,
            'NSLocalNetworkUsageDescription': 'Мафія підключає камери й мікрофони учасників гри.',
        }
        (contents / 'Info.plist').write_bytes(plistlib.dumps(info))
        # Finder and the network permission prompt use macOS language preferences.
        for locale, title, reason in [
            ('uk', info['CFBundleName'], info['NSLocalNetworkUsageDescription']),
            ('en', 'Mafia', 'Mafia connects players’ cameras and microphones over the local network.'),
        ]:
            folder = resources / f'{locale}.lproj'
            folder.mkdir()
            (folder / 'InfoPlist.strings').write_text(
                f'"CFBundleName" = "{title}";\n"CFBundleDisplayName" = "{title}";\n'
                f'"NSLocalNetworkUsageDescription" = "{reason}";\n', encoding='utf-16')

        build_helper('livekit/livekit', LIVEKIT_COMMIT, LIVEKIT_SHA,
                     'livekit-server', './cmd/server')
        build_helper('cloudflare/cloudflared', CLOUD_COMMIT, CLOUD_SHA,
                     'cloudflared', './cmd/cloudflared', '-X main.Version=2026.12.2')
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
