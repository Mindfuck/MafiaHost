import { VideoPreset, VideoQuality } from 'livekit-client'
import { fullHD, type Quality } from '../../shared/model'

// The highest layer comes from the camera track itself. Dynacast can pause
// each lower encoding or the full layer when nobody subscribes to it.
export function encodings(quality: Quality, mobile: boolean) {
  const hd = fullHD(quality)
  const background = new VideoPreset(854, 480, 700000, 30)
  const low = new VideoPreset(320, 180, 170000, 15)
  return {
    videoEncoding: {
      maxBitrate: hd ? (mobile ? 3200000 : 4800000) : mobile ? 1400000 : 2500000,
      maxFramerate: mobile ? 24 : 30,
    },
    videoSimulcastLayers: hd
      ? [background, new VideoPreset(1280, 720, 1900000, 30)]
      : quality === 'low'
        ? [low]
        : [low, background],
  }
}

export function receiveLayer(
  quality: Quality,
  speaker: boolean,
  allow1080: boolean,
  budget: number,
  compact: boolean,
) {
  if (budget >= 2) return VideoQuality.LOW
  if (budget === 1) return speaker && quality !== 'low' ? VideoQuality.MEDIUM : VideoQuality.LOW
  if (fullHD(quality)) {
    // LOW/MEDIUM/HIGH are 480/720/1080 in these profiles. In OBS-only
    // mode even Ultra uses 480/720 at the table.
    if (speaker) return allow1080 ? VideoQuality.HIGH : VideoQuality.MEDIUM
    return quality === 'ultra' && allow1080 ? VideoQuality.MEDIUM : VideoQuality.LOW
  }
  if (speaker || quality === 'high') return VideoQuality.HIGH
  return quality === 'low' || compact ? VideoQuality.LOW : VideoQuality.MEDIUM
}
