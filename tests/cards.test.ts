import assert from 'node:assert/strict'
import test from 'node:test'
import { arrange, fitCards } from '../client/src/fitCards'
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

test('no clipped or overlapping cards across panel, OBS, portrait and landscape', () => {
  for (const [w, h] of [
    [308, 224],
    [370, 535],
    [680, 315],
    [900, 630],
    [1170, 541],
    [1884, 976],
    [1904, 1024],
    [3210, 1002],
  ]) {
    for (let n = 5; n <= 16; n++)
      for (const [fixed, aspect] of [
        [true, 16 / 9],
        [true, 4 / 3],
        [false, 4 / 3],
      ] as const)
        for (const speaker of [true, false]) {
          const boxes = arrange(n, w, h, 9, fixed, speaker, aspect)
          const context = JSON.stringify({ n, w, h, fixed, speaker })
          assert.equal(boxes.length, n, context)
          const normal = boxes[1]
          for (const [i, b] of boxes.entries()) {
            assert.ok(
              b.width > 0 &&
                b.height > 0 &&
                b.left >= -0.01 &&
                b.top >= -0.01 &&
                b.left + b.width <= w + 0.01 &&
                b.top + b.height <= h + 0.01,
              context,
            )
            if (fixed) {
              assert.ok(Math.abs(b.width / b.height - aspect) < 0.002, context)
              if (!speaker || i > 0) assert.equal(b.width, normal.width, context)
            }
            if (!i && speaker) {
              assert.ok(
                b.width <= 2 * normal.width + 0.05 && b.height <= 2 * normal.height + 0.05,
                context,
              )
              assert.ok(b.width > normal.width && b.height > normal.height, context)
            }
            for (const other of boxes.slice(0, i)) {
              assert.ok(
                b.left + b.width <= other.left ||
                  other.left + other.width <= b.left ||
                  b.top + b.height <= other.top ||
                  other.top + other.height <= b.top,
                context,
              )
            }
          }
          if (!speaker) {
            const sizes = [...new Set(boxes.map((b) => b.top))].map(
              (top) => boxes.filter((b) => b.top === top).length,
            )
            assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, context)
          }
        }
  }
})
