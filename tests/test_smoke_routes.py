"""핵심 화면 스모크: 레지스트리 라우트와 단독 HTML이 열리는지.
실행: python3 -m unittest tests.test_smoke_routes
"""
import json
import os
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
SCRIPT = os.path.join(os.path.dirname(__file__), 'smoke_routes_cdp.js')


class SmokeRoutes(unittest.TestCase):
    def test_registry_modules_exist(self):
        import re
        with open(os.path.join(ROOT, 'js', 'registry.js'), encoding='utf-8') as fh:
            reg = fh.read()
        ids = re.findall(r"id: '([\w-]+)'", reg)
        extras_skip = set()
        # module:false 하위 주소는 기존 모듈이 그림
        for mid in ids:
            if mid in ('attend', 'study-must', 'changelog', 'manual', 'budget', 'plan',
                       'roadmap', 'records', 'rules', 'month', 'settings', 'docreg-cal'):
                extras_skip.add(mid)
        missing = []
        for mid in ids:
            if mid in extras_skip:
                continue
            path = os.path.join(ROOT, 'js', 'modules', mid + '.js')
            if not os.path.isfile(path):
                missing.append(mid)
        self.assertEqual(missing, [])

    def test_standalone_pages_exist(self):
        for rel in (
            'index.html', '3d/index.html', '3d/v01/index.html', 'trainer3d.html',
            'motion-poster.html', 'public/motion-poster/index.html', 'banner/index.html',
            'sw.js', 'css/app.css', 'public-pack.json', 'dorm.json'
        ):
            self.assertTrue(os.path.isfile(os.path.join(ROOT, rel)), rel)

    def test_all_routes_render(self):
        r = subprocess.run(
            ['node', SCRIPT],
            cwd=ROOT,
            capture_output=True,
            text=True,
            timeout=180,
        )
        if r.returncode != 0:
            self.fail('smoke failed rc=%s\nstdout=%s\nstderr=%s' % (r.returncode, r.stdout[-2000:], r.stderr[-2000:]))
        data = json.loads(r.stdout)
        self.assertTrue(data.get('ok'), data)
        self.assertGreaterEqual(data.get('routes') or 0, 30)
        self.assertEqual(data.get('fails'), [])


if __name__ == '__main__':
    unittest.main()
