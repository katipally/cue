export interface Capabilities {
  webgpu: boolean
  simd: boolean
  /** Wasm threads: needs a cross-origin isolated page. */
  threads: boolean
  crossOriginIsolated: boolean
  /** Whether the browser can ask for a screen share. It does not promise tab audio: the call itself reports that. */
  displayAudio: boolean
  documentPip: boolean
}

// Minimal module using a v128 instruction; validates only where wasm SIMD exists.
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])

interface NavigatorExtras {
  gpu?: { requestAdapter(): Promise<unknown> }
}

export const detectSimd = () => typeof WebAssembly !== 'undefined' && WebAssembly.validate(SIMD_PROBE)

async function hasWebGpu(nav: NavigatorExtras): Promise<boolean> {
  try {
    return !!(await nav.gpu?.requestAdapter())
  } catch {
    return false
  }
}

export async function detectCapabilities(): Promise<Capabilities> {
  const nav: (Navigator & NavigatorExtras) | undefined = typeof navigator === 'undefined' ? undefined : navigator
  const isolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated
  return {
    webgpu: nav ? await hasWebGpu(nav) : false,
    simd: detectSimd(),
    threads: isolated && typeof SharedArrayBuffer !== 'undefined',
    crossOriginIsolated: isolated,
    displayAudio: typeof nav?.mediaDevices?.getDisplayMedia === 'function',
    documentPip: typeof window !== 'undefined' && 'documentPictureInPicture' in window,
  }
}

export type Platform = 'windows' | 'chromeos' | 'mac' | 'linux' | 'other'

/** Reads `userAgentData.platform` where Chromium offers it, and the UA string elsewhere. ChromeOS must be tested before Linux. */
export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'other'
  const hint = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? ''
  const text = `${hint} ${navigator.userAgent}`
  if (/CrOS|Chrome OS/i.test(text)) return 'chromeos'
  if (/Win/i.test(text)) return 'windows'
  if (/Mac/i.test(text)) return 'mac'
  if (/Linux|X11/i.test(text)) return 'linux'
  return 'other'
}

/** Chrome captures system audio with an entire-screen share on Windows and ChromeOS only. */
export const canShareScreenAudio = (platform: Platform = detectPlatform()) => platform === 'windows' || platform === 'chromeos'
