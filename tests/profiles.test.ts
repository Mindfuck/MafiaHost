import test from 'node:test'
import assert from 'node:assert/strict'
import { SignalRequest, VideoQuality } from '@livekit/protocol'
import { filterSignal } from '../server/media'
import { encodings, receiveLayer } from '../client/src/videoProfile'
import { canReact, preset, phases, type Phase, type Player } from '../shared/model'

const { LOW, MEDIUM, HIGH } = VideoQuality

test('only living players can react in daytime phases', () => {
  const p: Player = { name: 'Віра', seat: 2, fouls: 0, status: 'ALIVE' }
  for (const phase of Object.keys(phases) as Phase[]) {
    assert.equal(
      canReact(phase, p),
      [
        'DAY',
        'SPEECH',
        'BEFORE_DEFENSE',
        'DEFENSE',
        'FAREWELL',
        'BUZZ',
        'DECIDE',
        'VOTE',
        'RESULTS',
        'DUEL',
      ].includes(phase),
      phase,
    )
    assert.ok(!canReact(phase, { ...p, status: 'ELIMINATED_VOTE' }))
    assert.ok(!canReact(phase, { ...p, seat: 0 }))
    assert.ok(!canReact(phase, undefined))
  }
})
test('the camera ladder is independent of scene resolution', () => {
  const s = preset()
  assert.equal(s.quality, 'balance')
  assert.equal(s.obsBar, 'large')
  assert.equal(s.obsHeight, 1080)
  assert.equal(s.obsOnly1080, true)
  assert.deepEqual(
    encodings(s.quality, false).videoSimulcastLayers.map((p) => p.height),
    [180, 480],
  )
  for (const q of ['stream', 'ultra'] as const) {
    for (const mobile of [true, false]) {
      assert.deepEqual(
        encodings(q, mobile).videoSimulcastLayers.map((p) => p.height),
        [480, 720],
      )
    }
    for (const compact of [false, true]) {
      assert.equal(receiveLayer(q, false, false, 0, compact), LOW)
      assert.equal(receiveLayer(q, true, false, 0, compact), MEDIUM)
      assert.equal(receiveLayer(q, false, true, 0, compact), q === 'ultra' ? MEDIUM : LOW)
      assert.equal(receiveLayer(q, true, true, 0, compact), HIGH)
      assert.equal(receiveLayer(q, true, true, 1, compact), MEDIUM)
      assert.equal(receiveLayer(q, true, true, 2, compact), LOW)
    }
  }
  assert.equal(receiveLayer('balance', false, true, 0, false), MEDIUM)
  assert.equal(receiveLayer('balance', true, false, 0, false), HIGH)
  assert.equal(receiveLayer('low', false, false, 0, false), LOW)
  assert.equal(receiveLayer('high', false, false, 0, false), HIGH)
})
test('OBS-only 1080p caps table requests by quality or dimensions', () => {
  function request(quality: VideoQuality, limit: boolean, width = 0, height = 0) {
    const signal = new SignalRequest({
      message: { case: 'trackSetting', value: { quality, width, height, trackSids: ['TR_test'] } },
    })
    const m = SignalRequest.fromBinary(filterSignal(signal.toBinary(), true, true, limit)!).message
    assert.equal(m.case, 'trackSetting')
    return m.value
  }
  assert.equal(request(HIGH, false).quality, HIGH)
  assert.equal(request(HIGH, true).quality, MEDIUM)
  assert.equal(request(LOW, true).quality, LOW)
  const bySize = request(LOW, true, 1920, 1080)
  assert.equal(bySize.width, 0)
  assert.equal(bySize.height, 0)
  assert.equal(bySize.quality, MEDIUM)
})
