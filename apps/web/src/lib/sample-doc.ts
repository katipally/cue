import { parseDoc } from "@cue/core"

const SAMPLE_PDF = "raspberry-pi-5-product-brief.pdf"

/** The product brief every built-in bot knows, read from this site's own files. */
export async function loadSampleDoc() {
  const res = await fetch(`/samples/${SAMPLE_PDF}`)
  if (!res.ok) throw new Error(`Could not load ${SAMPLE_PDF}`)
  return parseDoc(new File([await res.blob()], SAMPLE_PDF, { type: "application/pdf" }))
}
