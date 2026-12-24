"""Exercise the extracted app, including the native menu bar event loop."""
import hashlib
import shutil
import json
import os
import plistlib
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path


def request(base, path, body=None):
    req = urllib.request.Request(
        base + path, headers={'x-mafia': 'setup', 'Content-Type': 'application/json'},
        data=None if body is None else json.dumps(body).encode(),
    )
    with urllib.request.urlopen(req, timeout=5) as response:
        return response.read()


def run_app(app, home, previous):
    data = home / 'Library/Application Support/MafiaHost'
    log = data / 'launcher.log'
    env = dict(os.environ, HOME=str(home), NO_BROWSER='1', LOCAL_ONLY='1')
    env.pop('DATA_DIR', None)
    proc = subprocess.Popen([app / 'Contents/MacOS/MafiaHost'], cwd=home, env=env)
    try:
        for _ in range(120):
            if proc.poll() is not None:
                raise RuntimeError(f'Launcher exited early with {proc.returncode}')
            time.sleep(0.25)
            if not log.exists():
                continue
            match = re.search(r'MafiaHost (http://127[.]0[.]0[.]1:\d+)/setup', log.read_text())
            if match:
                base = match.group(1)
                try:
                    info = json.loads(request(base, '/api/setup'))
                    if info['live']:
                        break
                except urllib.error.URLError:
                    pass
        else:
            raise RuntimeError('Timed out waiting for the application and LiveKit')
        assert info['localOnly'] and not info['tunnel']
        assert b'<!doctype html>' in request(base, '/setup')
        if previous:
            assert previous['id'] == info['recent']['id']
            links = info['recent']
        else:
            links = json.loads(request(base, '/api/create', info['settings']))
        assert b'<!doctype html>' in request(base, '/play/' + links['id'])
        if previous:
            # The second start uses the saved room and the exact signed application.
            subprocess.run(['node', 'tests/duplex.mjs'], check=True, timeout=210,
                           env=dict(os.environ, BASE_URL=base, DUPLEX_RECENT='1'))
            proc.terminate()
        else:
            request(base, '/api/stop', {})
        assert proc.wait(timeout=12) == 0
        return links
    except BaseException:
        if log.exists():
            print(log.read_text()[-2000:])
        raise
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()


with tempfile.TemporaryDirectory(prefix='MafiaHost test ') as tmp:
    folder = Path(tmp)
    subprocess.run(['ditto', '-x', '-k', sys.argv[1], folder], check=True)
    app = folder / 'MafiaHost.app'
    verify = ['codesign', '--verify', '--deep', '--strict', app]
    subprocess.run(verify, check=True)
    contents = app / 'Contents'
    info = plistlib.loads((contents / 'Info.plist').read_bytes())
    for locale in ('uk', 'en'):
        strings = contents / 'Resources' / f'{locale}.lproj' / 'InfoPlist.strings'
        subprocess.run(['plutil', '-lint', strings], check=True)
    minimum = tuple(map(int, info['LSMinimumSystemVersion'].split('.')))
    for binary in (contents / 'MacOS/MafiaHost', *(contents / 'Helpers').iterdir()):
        build = subprocess.check_output(['xcrun', 'vtool', '-show-build', binary], text=True)
        target = re.search(r'minos\s+(\d+)\.(\d+)', build)
        assert target and tuple(map(int, target.groups())) <= minimum, (binary, build)
    for name in ('cloudflared', 'livekit-server'):
        subprocess.run([app / 'Contents/Helpers' / name, '--version'], check=True)
    stage = folder / '.mafia-update-test'
    stage.mkdir()
    shutil.copyfile(sys.argv[1], stage / 'release.zip')
    with (stage / 'release.zip').open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    subprocess.run([contents.resolve() / 'MacOS/MafiaHost', '--prepare-update', digest],
                   env=dict(os.environ, MAFIA_UPDATE_DIR=str(stage.resolve())), check=True)
    assert (stage / 'prepared').read_text() == digest
    subprocess.run([*verify[:-1], stage / 'MafiaHost.app'], check=True)
    print('Verified native update extraction and staged app signature')
    room = run_app(app, folder, None)
    run_app(app, folder, room)
    subprocess.run(verify, check=True)
    print('Verified startup, LiveKit, room creation, restart, shutdown and intact app signature')
