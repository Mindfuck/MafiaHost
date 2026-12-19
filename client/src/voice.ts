import { useEffect, useState } from 'react'

// A dedicated context lets us release the WASM model on disable. Keep the
// original track available during loading and never chain two denoisers.
export function useDeepVoice(
  input: MediaStreamTrack | undefined,
  enabled: boolean,
  fallback: () => void,
) {
  const [output, set] = useState<{ input: MediaStreamTrack; track: MediaStreamTrack }>()
  useEffect(() => {
    if (!input || !enabled) return
    let dead = false
    let context: AudioContext | undefined
    let dispose: (() => void) | undefined
    let sink: MediaStreamAudioDestinationNode | undefined
    const fail = () => {
      if (!dead) fallback()
    }
    const resume = () => void context?.resume().catch(fail)
    const timer = window.setTimeout(fail, 45000)
    async function setup() {
      const ctx = (context = new AudioContext({ sampleRate: 48000 }))
      resume()
      const { createDeepFilterNetAudioWorklet } =
        await import('@workadventure/noise-suppression/deepfilternet')
      if (dead) return
      const processor = await createDeepFilterNetAudioWorklet(ctx, {
        postGain: true,
        onOverload: fail,
        pauseGateLookaheadFrames: 2,
      })
      if (dead) {
        processor.dispose()
        void processor.ready.catch(() => {})
        return
      }
      dispose = processor.dispose
      processor.node.addEventListener('processorerror', fail)
      sink = ctx.createMediaStreamDestination()
      ctx
        .createMediaStreamSource(new MediaStream([input!]))
        .connect(processor.node)
        .connect(sink)
      await processor.ready
      await ctx.resume()
      if (dead) return
      clearTimeout(timer)
      ctx.onstatechange = () => {
        if (ctx.state !== 'running' && !document.hidden) fail()
      }
      set({ input: input!, track: sink.stream.getAudioTracks()[0] })
    }
    window.addEventListener('pointerdown', resume)
    document.addEventListener('visibilitychange', resume)
    void setup().catch(fail)
    return () => {
      dead = true
      clearTimeout(timer)
      window.removeEventListener('pointerdown', resume)
      document.removeEventListener('visibilitychange', resume)
      sink?.stream.getTracks().forEach((t) => t.stop())
      dispose?.()
      void context?.close().catch(() => {})
      set(undefined)
    }
  }, [input, enabled])
  return enabled && output && output.input === input ? output.track : undefined
}
