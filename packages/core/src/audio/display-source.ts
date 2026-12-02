import type { DisplaySurface, SourceInfo } from '../types'
import { StreamSource } from './source'

const NO_AUDIO: Record<DisplaySurface, string> = {
  browser: 'No audio was shared. Pick the tab and tick "Share tab audio".',
  window: 'Window shares have no audio. Share the call tab, or the entire screen on Windows.',
  monitor: 'No system audio was shared. Entire-screen audio works on Windows and ChromeOS only. Share the call tab instead.',
}

const SURFACE_LABEL: Record<DisplaySurface, string> = { browser: 'Browser tab', window: 'Window', monitor: 'Entire screen' }

export class NoTabAudioError extends Error {
  constructor(readonly surface: DisplaySurface = 'browser') {
    super(NO_AUDIO[surface])
    this.name = 'NoTabAudioError'
  }
}

const surfaceOf = (stream: MediaStream, hint?: DisplaySurface): DisplaySurface =>
  (stream.getVideoTracks()[0]?.getSettings().displaySurface as DisplaySurface | undefined) ?? hint ?? 'browser'

/**
 * Hears whatever the user shares through the browser's picker. `surface` only pre-selects a picker tab; the user can pick anything,
 * so `info()` reports what was really shared. Audio exists for tabs (when ticked), and for the entire screen on Windows and ChromeOS.
 * The video track stays open because Chrome's "Share this tab instead" bar only exists while the capture has video.
 */
export class DisplaySource extends StreamSource {
  constructor(private opts: { surface?: DisplaySurface } = {}) {
    super('prospect')
  }

  protected async acquire(): Promise<MediaStream> {
    const { surface } = this.opts
    // Chrome refuses audio-only requests. lib.dom lacks some Chromium options, hence the intermediate object.
    // A hint, not a limit: all other options only reorder or decorate the picker.
    const options = {
      video: { ...(surface && { displaySurface: surface }), frameRate: { ideal: 1, max: 5 } },
      audio: true,
      selfBrowserSurface: 'exclude',
      systemAudio: 'include',
      surfaceSwitching: 'include',
      windowAudio: 'window',
    }
    const stream = await navigator.mediaDevices.getDisplayMedia(options)
    if (!stream.getAudioTracks().length) {
      const actual = surfaceOf(stream, surface)
      for (const track of stream.getTracks()) track.stop()
      throw new NoTabAudioError(actual)
    }
    return stream
  }

  info(): SourceInfo {
    const surface = this.stream ? surfaceOf(this.stream, this.opts.surface) : (this.opts.surface ?? 'browser')
    return { label: SURFACE_LABEL[surface], surface, hasAudio: !!this.stream?.getAudioTracks().some((t) => t.readyState === 'live') }
  }
}
