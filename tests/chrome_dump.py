"""Headless Chrome --dump-dom helper.

Chrome 157 writes the dumped DOM, then sometimes does not exit. If the process
hangs after HTML is already on stdout, keep that HTML instead of failing.
"""
import subprocess
import tempfile
import shutil


def dump_dom(chrome, url, extra=None, timeout=25):
    extra = list(extra or [])
    prof = tempfile.mkdtemp()
    cmd = [
        chrome, '--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox',
        '--user-data-dir=' + prof,
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    ] + extra + ['--dump-dom', url]
    try:
        try:
            r = subprocess.run(cmd, capture_output=True, timeout=timeout)
            out = r.stdout or b''
        except subprocess.TimeoutExpired as e:
            out = e.stdout or b''
            if b'<html' not in out.lower() and b'<!doctype' not in out.lower():
                raise
        return out.decode('utf-8', 'replace')
    finally:
        shutil.rmtree(prof, ignore_errors=True)
