import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { toAudioInputs, useAudioInputs } from "./use-audio-inputs"

const mic = (deviceId: string, label: string, kind: MediaDeviceKind = "audioinput") => ({ deviceId, label, kind, groupId: deviceId }) as MediaDeviceInfo

const CHROME = [
  mic("default", "Default - MacBook Microphone (Built-in)"),
  mic("communications", "Communications - MacBook Microphone (Built-in)"),
  mic("built-in", "MacBook Microphone (Built-in)"),
  mic("usb-1", "Yeti Nano"),
  mic("usb-1", "Yeti Nano"),
  mic("cam", "Webcam", "videoinput"),
]

afterEach(() => vi.unstubAllGlobals())

describe("toAudioInputs", () => {
  it("names the default after its device, drops communications, duplicates and non-audio, and keeps order", () => {
    expect(toAudioInputs(CHROME)).toEqual([
      { deviceId: "default", label: "System default (MacBook Microphone (Built-in))" },
      { deviceId: "built-in", label: "MacBook Microphone (Built-in)" },
      { deviceId: "usb-1", label: "Yeti Nano" },
    ])
  })

  it("makes up a default where the browser has none, and numbers unnamed devices before permission", () => {
    expect(toAudioInputs([mic("a", ""), mic("b", ""), mic("", "no id")])).toEqual([
      { deviceId: "default", label: "System default" },
      { deviceId: "a", label: "Microphone 1" },
      { deviceId: "b", label: "Microphone 2" },
    ])
  })
})

function stubDevices(initial: MediaDeviceInfo[], permission?: PermissionState) {
  let list = initial
  const listeners = new Set<() => void>()
  vi.stubGlobal("navigator", {
    mediaDevices: {
      enumerateDevices: async () => list,
      addEventListener: (_: string, cb: () => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
      getUserMedia: async () => ({ getTracks: () => [] }),
    },
    permissions: permission ? { query: async () => ({ state: permission, addEventListener() {}, removeEventListener() {} }) } : undefined,
  })
  return (next: MediaDeviceInfo[]) => {
    list = next
    for (const cb of listeners) cb()
  }
}

describe("useAudioInputs", () => {
  it("asks for access while names are hidden, and lists devices once granted", async () => {
    stubDevices([mic("a", "")], "prompt")
    const { result } = renderHook(() => useAudioInputs())
    await waitFor(() => expect(result.current.access).toBe("prompt"))
    stubDevices(CHROME)
    await act(() => result.current.requestAccess())
    expect(result.current.access).toBe("granted")
    expect(result.current.inputs).toHaveLength(3)
  })

  it("falls back to the system default and reports it when the saved device is unplugged, then recovers on replug", async () => {
    const change = stubDevices(CHROME, "granted")
    const { result } = renderHook(() => useAudioInputs("usb-1"))
    await waitFor(() => expect(result.current.access).toBe("granted"))
    expect(result.current).toMatchObject({ deviceId: "usb-1", unplugged: false })

    await act(async () => change(CHROME.filter((d) => d.deviceId !== "usb-1")))
    await waitFor(() => expect(result.current.unplugged).toBe(true))
    expect(result.current.deviceId).toBeUndefined()

    await act(async () => change(CHROME))
    await waitFor(() => expect(result.current).toMatchObject({ unplugged: false, deviceId: "usb-1" }))
  })

  it("treats 'default' and no choice as the system default, never as unplugged", async () => {
    stubDevices(CHROME, "granted")
    const { result } = renderHook(() => useAudioInputs("default"))
    await waitFor(() => expect(result.current.access).toBe("granted"))
    expect(result.current).toMatchObject({ deviceId: undefined, unplugged: false })
  })

  it("reports denied access", async () => {
    stubDevices([mic("a", "")], "denied")
    const { result } = renderHook(() => useAudioInputs())
    await waitFor(() => expect(result.current.access).toBe("denied"))
  })
})
