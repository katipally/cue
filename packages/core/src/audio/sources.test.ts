import { afterEach, describe, expect, it, vi } from 'vitest'
import { canShareScreenAudio, detectPlatform } from '../capabilities'
import { DisplaySource, NoTabAudioError } from './display-source'
import { matchMic, MicSource } from './mic-source'

const track = (settings: Record<string, unknown> = {}, readyState = 'live') => ({ stop: vi.fn(), getSettings: () => settings, readyState })
const streamOf = (video: ReturnType<typeof track>[], audio: ReturnType<typeof track>[]) =>
  ({ getVideoTracks: () => video, getAudioTracks: () => audio, getTracks: () => [...video, ...audio] }) as unknown as MediaStream

const acquire = (source: object) => (source as { acquire(): Promise<MediaStream> }).acquire()

afterEach(() => vi.unstubAllGlobals())

describe('DisplaySource', () => {
  it('asks for the hinted surface with switching on, and keeps the video track alive', async () => {
    const stream = streamOf([track({ displaySurface: 'browser' })], [track()])
    const getDisplayMedia = vi.fn().mockResolvedValue(stream)
    vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } })
    expect(await acquire(new DisplaySource({ surface: 'browser' }))).toBe(stream)
    expect(getDisplayMedia.mock.calls[0]![0]).toMatchObject({
      video: { displaySurface: 'browser' },
      audio: true,
      surfaceSwitching: 'include',
      selfBrowserSurface: 'exclude',
      systemAudio: 'include',
    })
    expect(stream.getVideoTracks()[0]!.stop).not.toHaveBeenCalled()
  })

  it.each([
    ['window', /Window shares have no audio/],
    ['monitor', /Windows and ChromeOS only/],
    ['browser', /Share tab audio/],
  ] as const)('throws NoTabAudioError naming the surface the user really picked (%s)', async (picked, message) => {
    const video = track({ displaySurface: picked })
    vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia: vi.fn().mockResolvedValue(streamOf([video], [])) } })
    const error = await acquire(new DisplaySource({ surface: 'browser' })).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(NoTabAudioError)
    expect(error).toMatchObject({ surface: picked, message: expect.stringMatching(message) })
    expect(video.stop).toHaveBeenCalled()
  })

  it('reports the surface from the live video track and whether audio is still live', () => {
    const source = new DisplaySource({ surface: 'browser' }) as unknown as { stream: MediaStream; info(): unknown }
    source.stream = streamOf([track({ displaySurface: 'window' })], [track({}, 'ended')])
    expect(source.info()).toEqual({ label: 'Window', surface: 'window', hasAudio: false })
  })
})

const device = (deviceId: string, label: string) => ({ kind: 'audioinput', deviceId, label }) as MediaDeviceInfo
const micStream = (deviceId: string) => ({ getTracks: () => [track({ deviceId })], getAudioTracks: () => [track({ deviceId })] }) as unknown as MediaStream

/** A fake mediaDevices: opening an id that is not listed rejects like Chrome does; no id opens the first device. */
function fakeMedia(devices: MediaDeviceInfo[]) {
  const getUserMedia = vi.fn(async ({ audio }: { audio: { deviceId?: { exact: string } } }) => {
    const wanted = audio.deviceId?.exact
    const hit = wanted ? devices.find((d) => d.deviceId === wanted) : devices[0]
    if (!hit) throw new DOMException('gone', 'OverconstrainedError')
    return micStream(hit.deviceId)
  })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices: async () => devices } })
  return getUserMedia
}

const openedId = async (source: MicSource) => (await acquire(source) as MediaStream).getTracks()[0]!.getSettings().deviceId

describe('matchMic', () => {
  const list = [device('default', 'Default - Built-in'), device('a', 'Built-in'), device('b', 'USB Mic')]
  it('prefers the saved id', () => expect(matchMic(list, { deviceId: 'b', label: 'Built-in' })?.deviceId).toBe('b'))
  it('falls back to the label when ids were reissued', () => expect(matchMic(list, { deviceId: 'old', label: 'USB Mic' })?.deviceId).toBe('b'))
  it('never matches a pseudo device by label', () => expect(matchMic(list, { deviceId: 'old', label: 'Default - Built-in' })).toBeUndefined())
  it('finds nothing without a label', () => expect(matchMic(list, { deviceId: 'old' })).toBeUndefined())
})

describe('MicSource', () => {
  it('asks for the exact device and opens exactly that one', async () => {
    const getUserMedia = fakeMedia([device('a', 'Built-in'), device('usb-1', 'USB Mic')])
    const mic = new MicSource({ deviceId: 'usb-1', label: 'USB Mic' })
    expect(await openedId(mic)).toBe('usb-1')
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(getUserMedia.mock.calls[0]![0].audio.deviceId).toEqual({ exact: 'usb-1' })
    expect(mic.fellBack).toBe(false)
  })

  it.each([undefined, 'default'])('treats %s as the system default without an exact constraint', async (deviceId) => {
    const getUserMedia = fakeMedia([device('a', 'Built-in')])
    await acquire(new MicSource({ deviceId }))
    expect(getUserMedia.mock.calls[0]![0].audio.deviceId).toBeUndefined()
  })

  it('finds a mic by label when its id was reissued, without a fallback notice', async () => {
    const getUserMedia = fakeMedia([device('a', 'Built-in'), device('new-id', 'USB Mic')])
    const mic = new MicSource({ deviceId: 'old-id', label: 'USB Mic' })
    expect(await openedId(mic)).toBe('new-id')
    expect(getUserMedia.mock.calls.at(-1)![0].audio.deviceId).toEqual({ exact: 'new-id' })
    expect(mic.fellBack).toBe(false)
  })

  it.each(['OverconstrainedError', 'NotFoundError'])('falls back to the default mic on %s and says so', async (name) => {
    const getUserMedia = vi.fn().mockRejectedValueOnce(new DOMException('gone', name)).mockResolvedValue(micStream('a'))
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices: async () => [device('a', 'Built-in')] } })
    const mic = new MicSource({ deviceId: 'unplugged', label: 'Gone Mic' })
    await acquire(mic)
    expect(getUserMedia.mock.calls[1]![0].audio.deviceId).toBeUndefined()
    expect(mic.fellBack).toBe(true)
    expect(mic.info()).toMatchObject({ label: 'Microphone', fellBack: true })
  })

  it('does not hide a denied permission behind the fallback', async () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError')) } })
    await expect(acquire(new MicSource({ deviceId: 'usb-1' }))).rejects.toMatchObject({ name: 'NotAllowedError' })
  })
})

describe('platform', () => {
  it.each([
    ['Win32', 'Mozilla/5.0 (Windows NT 10.0)', 'windows', true],
    ['', 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)', 'chromeos', true],
    ['macOS', 'Mozilla/5.0 (Macintosh)', 'mac', false],
    ['', 'Mozilla/5.0 (X11; Linux x86_64)', 'linux', false],
  ] as const)('%s %s', (platform, userAgent, expected, screenAudio) => {
    vi.stubGlobal('navigator', { userAgent, userAgentData: { platform } })
    expect(detectPlatform()).toBe(expected)
    expect(canShareScreenAudio()).toBe(screenAudio)
  })
})
