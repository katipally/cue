import type { SourceInfo } from '../types'
import { StreamSource } from './source'

const GONE = new Set(['OverconstrainedError', 'NotFoundError'])
const PSEUDO = new Set(['default', 'communications'])

export interface MicChoice { deviceId?: string; label?: string }

/**
 * Finds the saved microphone among `devices`: by id first, then by label, since Chrome re-issues ids when site data is cleared.
 * Chrome's "default" and "communications" entries repeat a real device under another id, so they never match by label.
 */
export function matchMic<T extends { deviceId: string; label: string }>(devices: readonly T[], { deviceId, label }: MicChoice): T | undefined {
  const real = devices.filter((d) => !PSEUDO.has(d.deviceId))
  return (deviceId && devices.find((d) => d.deviceId === deviceId)) || (label ? real.find((d) => d.label === label) : undefined)
}

export class MicSource extends StreamSource {
  /** True when the saved microphone was not available and another one is in use. */
  fellBack = false

  constructor(private choice: MicChoice = {}) {
    super('rep', undefined, true)
  }

  protected async acquire(): Promise<MediaStream> {
    const open = (deviceId?: string) =>
      navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(deviceId && { deviceId: { exact: deviceId } }),
        },
      })
    const { deviceId } = this.choice
    // "default" means no preference; opening it by id would report a different id than the device that actually answers.
    if (!deviceId || deviceId === 'default') return open()
    try {
      return await open(deviceId)
    } catch (e) {
      if (!GONE.has((e as Error)?.name)) throw e
    }
    // The saved id is stale. Labels only show once the page holds permission, so open the default first to earn it, then look the device up by name.
    const fallback = await open()
    try {
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput')
      const match = matchMic(devices, { label: this.choice.label })
      if (match) {
        const stream = await open(match.deviceId)
        for (const t of fallback.getTracks()) t.stop()
        return stream
      }
    } catch {}
    this.fellBack = true
    return fallback
  }

  info(): SourceInfo {
    const info = super.info()
    return { ...info, label: info.label || 'Microphone', ...(this.fellBack && { fellBack: true }) }
  }
}
