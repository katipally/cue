import { describe, expect, it } from "vitest"
import { DEBRIEFED_CALL } from "./__fixtures__/debriefed-call"
import { toCsv } from "./export"

describe("toCsv", () => {
  it("quotes carriage returns and guards formula cells", () => {
    const [cue] = DEBRIEFED_CALL.cues
    const csv = toCsv({ ...DEBRIEFED_CALL, cues: [{ ...cue!, title: "a\rb", say: "=SUM(1)", source: undefined }] })
    expect(csv).toContain('"a\rb"')
    expect(csv).toContain("'=SUM(1)")
  })
})
