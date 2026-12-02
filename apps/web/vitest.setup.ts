import { cleanup } from "@testing-library/react"
import { afterEach, vi } from "vitest"

// jsdom has no layout engine, so ResizeObserver never fires.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })

afterEach(cleanup)
