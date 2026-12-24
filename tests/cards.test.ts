import assert from 'node:assert/strict'
import test from 'node:test'
import { fitCards } from '../client/src/fitCards'
test('standard cards fit every table from mobile portrait to UHD including gaps', () => {
  for (const [w, h, gap] of [
    [315, 385, 4],
    [374, 704, 4],
    [853, 337, 7],
    [1532, 682, 9],
    [3820, 2053, 9],
  ]) {
    for (let n = 1; n <= 16; n++) {
      const size = fitCards(n, w, h, gap)
      const cols = Math.floor((w + gap) / (size.width + gap))
      const rows = Math.floor((h + gap) / (size.height + gap))
      assert.ok(cols * rows >= n)
      assert.ok(Math.abs(size.width / size.height - 4 / 3) < 0.001)
      for (let c = 1; c <= n; c++) {
        const r = Math.ceil(n / c)
        assert.ok((size.width + 0.05 + gap) * c > w + gap || (size.height + 0.03 + gap) * r > h + gap)
      }
    }
  }
})
