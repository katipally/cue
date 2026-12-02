import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it } from "vitest"
import { createDevServices } from "./dev-services"
import { ServicesProvider } from "./services"
import { useSettings } from "./use-settings"

const setup = (seed = {}) => {
  const services = createDevServices({ speed: 0, settings: seed })
  const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider services={services}>{children}</ServicesProvider>
  return { services, wrapper }
}

describe("useSettings", () => {
  it("merges an update made before the first read into the stored value", async () => {
    const { services, wrapper } = setup({ turnPace: "quick" })
    const { result } = renderHook(() => useSettings(), { wrapper })
    await act(() => result.current.update({ cueDensity: "high" }))
    expect(await services.store.getSettings()).toMatchObject({ turnPace: "quick", cueDensity: "high" })
  })

  it("shows one value to every component", async () => {
    const { wrapper } = setup()
    const a = renderHook(() => useSettings(), { wrapper })
    const b = renderHook(() => useSettings(), { wrapper })
    await waitFor(() => expect(a.result.current.settings).not.toBeNull())
    await act(() => a.result.current.update({ turnPace: "quick" }))
    expect(b.result.current.settings?.turnPace).toBe("quick")
  })
})
