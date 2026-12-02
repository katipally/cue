import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { GetReady } from "./get-ready"

const state = vi.hoisted(() => ({ models: { state: "todo", text: "Not installed" }, ai: { state: "todo", text: "Not connected" } }))
vi.mock("@/lib/requirements", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/requirements")>()),
  useRequirements: () => ({ status: state, ready: state.models.state === "done" && state.ai.state === "done" }),
}))
vi.mock("./models-card", () => ({ ModelsCard: () => <button type="button">Install voice models</button> }))

const MODELS = { done: { state: "done", text: "Installed (150 MB)" }, todo: { state: "todo", text: "Not installed" }, busy: { state: "busy", text: "Installing 40%" }, checking: { state: "checking", text: "Checking" } }
const AI = { done: { state: "done", text: "Connected (Anthropic, m)" }, todo: { state: "todo", text: "Not connected" }, checking: { state: "checking", text: "Checking" } }
const show = (models: keyof typeof MODELS, ai: keyof typeof AI) => {
  Object.assign(state, { models: MODELS[models], ai: AI[ai] })
  render(<GetReady />)
}

describe("GetReady", () => {
  beforeEach(() => Object.assign(state, { models: MODELS.todo, ai: AI.todo }))

  it("shows two separate cards when neither is done", () => {
    show("todo", "todo")
    expect(screen.getByRole("heading", { name: "Install voice models" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Connect your AI" })).toBeTruthy()
    expect(screen.getByText("Not installed")).toBeTruthy()
    expect(screen.getByText("Not connected")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Install voice models" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Connect in Settings" }).getAttribute("href")).toBe("/settings?tab=ai&from=%2F")
  })

  it("collapses the models to one done row and keeps the AI card when only the AI is missing", async () => {
    show("done", "todo")
    expect(screen.getByText("Installed (150 MB)")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Install voice models" })).toBeNull()
    expect(screen.getByRole("link", { name: "Connect in Settings" })).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: "Change" }))
    expect(screen.getByRole("button", { name: "Install voice models" })).toBeTruthy()
  })

  it("collapses the AI to a done row with a Change link when only the models are missing", () => {
    show("busy", "done")
    expect(screen.getByText("Installing 40%")).toBeTruthy()
    expect(screen.getByText("Connected (Anthropic, m)")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Connect in Settings" })).toBeNull()
    expect(screen.getByRole("link", { name: "Change" }).getAttribute("href")).toContain("/settings?tab=ai")
  })

  it("disappears when both are done", () => {
    show("done", "done")
    expect(screen.queryByRole("region", { name: "Get ready" })).toBeNull()
  })

  it("stays out of the way while either is still being checked", () => {
    show("checking", "todo")
    expect(screen.queryByRole("region", { name: "Get ready" })).toBeNull()
  })
})
