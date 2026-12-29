"""AI 1인 스타트업(OPC) 노트 화면 시험: python3 -m unittest tests.test_opc_note"""
import json, os, subprocess, unittest

R = os.path.join(os.path.dirname(__file__), '..')
SCRIPT = os.path.join(os.path.dirname(__file__), 'opc_note_e2e.js')


def read(*p):
    with open(os.path.join(R, *p), encoding='utf-8') as f:
        return f.read()


class OpcNote(unittest.TestCase):
    def test_route_and_files(self):
        reg = read('js', 'registry.js')
        self.assertIn("id: 'opc-note'", reg)
        self.assertIn("href: '#/opc-note'", reg)
        self.assertIn("name: 'AI 1인 스타트업(OPC) 노트'", reg)
        self.assertIn("tabOf: 'more'", reg)
        self.assertTrue(os.path.isfile(os.path.join(R, 'js', 'modules', 'opc-note.js')))
        self.assertTrue(os.path.isfile(os.path.join(R, 'js', 'opc-note-core.js')))
        self.assertIn('js/opc-note-core.js?v=2', read('js', 'modules', 'opc-note.js'))
        self.assertIn("if (!card.id)", read('js', 'modules', 'opc-note.js'))
        self.assertIn("api.go('#/opc-note')", read('js', 'modules', 'opc-note.js'))
        self.assertIn("ShellModules['opc-note']", read('js', 'modules', 'opc-note.js'))
        self.assertIn("var CACHE = 'hj-v105';", read('sw.js'))

    def test_seed_text_and_no_secret(self):
        core = read('js', 'opc-note-core.js')
        self.assertIn('DeepSeek-V4.1-Flash-1214', core)
        self.assertIn('https://api-docs.deepseek.com/updates.md', core)
        self.assertIn('https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1', core)
        self.assertIn('https://cnbizinsight.com', core)
        self.assertIn('https://emergent.sh', core)
        self.assertIn('대장 정리(2026-12-29)', core)
        self.assertIn('법령 검증 앱·부지 스크리닝 앱·고마진 단건 리포트 백엔드에 deepseek-flash 연결.', core)
        blob = core + read('js', 'modules', 'opc-note.js')
        self.assertNotIn('api_key', blob.lower())
        self.assertNotIn('sk-', blob)
        self.assertIn("confirm('이 카드를 지울까요?')", read('js', 'modules', 'opc-note.js'))
        self.assertIn('localStorage', read('js', 'modules', 'opc-note.js'))
        ui = read('js', 'modules', 'opc-note.js')
        self.assertIn('stillHere(el, api, seq)', ui)
        self.assertIn("api.route().parts[1]", ui)
        self.assertIn("editHref(b.getAttribute('data-edit'))", ui)
        self.assertIn("file.value = ''", ui)
        self.assertIn('이미 있는 카테고리예요.', ui)
        self.assertIn('api.go(listHref())', ui)
        self.assertIn("dateOk ? 'date' : 'text'", ui)
        self.assertIn('분류 없음', ui)
        self.assertIn('saved.ok', ui)

    def test_core_unit(self):
        r = subprocess.run(
            ['node', '--test', os.path.join(R, 'tests', 'opc_note_core.test.js')],
            cwd=R, capture_output=True, text=True, timeout=30,
        )
        if r.returncode != 0:
            self.fail('core failed rc=%s\n%s\n%s' % (r.returncode, r.stdout[-2000:], r.stderr[-2000:]))

    def test_screen_e2e(self):
        r = subprocess.run(
            ['node', SCRIPT],
            cwd=R, capture_output=True, text=True, timeout=90,
        )
        if r.returncode != 0:
            self.fail('e2e failed rc=%s\nstdout=%s\nstderr=%s' % (r.returncode, r.stdout[-2000:], r.stderr[-2000:]))
        data = json.loads(r.stdout)
        self.assertTrue(data.get('ok'), data)
        self.assertEqual(data.get('fails'), [])


if __name__ == '__main__':
    unittest.main()
