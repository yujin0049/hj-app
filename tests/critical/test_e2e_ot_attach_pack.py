"""핵심 경로 ot-attach-pack-cli: 업무 PC 「원인행위_붙임_원클릭.bat」 → tools/ot_attach_pack.py 로 붙임 묶음 PDF 생성.
실제로 PDF 를 만든 뒤 파일을 열어 쪽 수·금지 낱말을 확인. 시드 = 테스트 전용 가짜 그림 파일(실명·개인정보 없음)."""
import os
import re
import shutil
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import ot_attach_pack as P  # noqa: E402

JPG = os.path.join(ROOT, 'tests', 'fixtures', 'otattach', 'tiny.jpg')
SEED = ('지급내역표.jpg', '신분증.jpg', '재직증명서.jpg', '통장사본.jpg')


class E2E(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix='e2e-otpack-')
        for n in SEED:
            shutil.copy(JPG, os.path.join(self.d, n))

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)

    def test_four_slots_make_one_clean_pdf(self):
        code = P.main(['--src', self.d])
        self.assertEqual(code, 0)
        out = os.path.join(self.d, P.OUT_NAME)
        self.assertTrue(os.path.isfile(out), '붙임 PDF 가 만들어져야 함')
        with open(out, 'rb') as fh:
            data = fh.read()
        self.assertTrue(data.startswith(b'%PDF'))
        pages = len(re.findall(rb'/Type\s*/Page(?!s)', data))
        self.assertEqual(pages, 4, '네 칸 = 네 쪽')
        self.assertFalse(P.bytes_have_forbidden(data), '공식 PDF 에 봇 표기·볼트 경로가 있으면 안 됨')

    def test_missing_slot_makes_no_pdf(self):
        os.rename(os.path.join(self.d, '통장사본.jpg'), os.path.join(self.d, '참고.bin'))
        code = P.main(['--src', self.d])
        self.assertNotEqual(code, 0, '빠진 칸이 있으면 실패 코드')
        self.assertFalse(os.path.exists(os.path.join(self.d, P.OUT_NAME)), '빠진 칸이 있으면 PDF 를 만들지 않음')


if __name__ == '__main__':
    unittest.main(verbosity=2)
