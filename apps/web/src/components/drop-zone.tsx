import { cn } from "@cue/ui"
import { Upload } from "lucide-react"
import { useRef, useState } from "react"
import { formatBytes } from "@/lib/format"

interface DropZoneProps<T> {
  /** Comma-separated extensions, for example ".md,.txt,.pdf". */
  accept: string
  parse: (file: File) => Promise<T>
  onParsed: (parsed: T) => void | Promise<void>
  /** Files larger than this are skipped with a message. */
  maxBytes?: number
  title: string
  hint?: string
}

/** Click to browse or drop files. Each file is parsed on its own, so one bad file never blocks the rest. */
export function DropZone<T>({ accept, parse, onParsed, maxBytes = Number.POSITIVE_INFINITY, title, hint = "Drop files here or browse" }: DropZoneProps<T>) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string[]>([])

  async function take(list: FileList | null) {
    const exts = accept.split(",").map((e) => e.trim().toLowerCase())
    const files = [...(list ?? [])]
    if (!files.length) return
    setBusy(true)
    const bad: string[] = []
    for (const file of files) {
      if (!exts.some((e) => file.name.toLowerCase().endsWith(e))) {
        bad.push(`${file.name}: use ${accept.replaceAll(",", ", ")}.`)
      } else if (file.size > maxBytes) {
        bad.push(`${file.name}: over ${formatBytes(maxBytes)}.`)
      } else {
        try {
          await onParsed(await parse(file))
        } catch (e) {
          bad.push(`${file.name}: ${e instanceof Error ? e.message : "could not be read."}`)
        }
      }
    }
    setFailed(bad)
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-fluid-2">
      <fieldset
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          take(e.dataTransfer.files)
        }}
        className={cn("m-0 min-w-0 rounded-xl border-[1.5px] border-dashed border-input p-0 transition-colors duration-fast", over && "border-foreground bg-surface")}
      >
        <legend className="sr-only">Add documents</legend>
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="flex w-full min-w-0 cursor-pointer flex-col items-center gap-1 rounded-xl px-fluid-5 py-fluid-8 text-center outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-progress disabled:opacity-70"
        >
          <Upload aria-hidden className="mb-fluid-2 size-5 text-muted-foreground" />
          <span className="font-medium text-balance">{busy ? "Reading files" : title}</span>
          <span className="text-sm text-muted-foreground">{hint}</span>
        </button>
        <input
          ref={input}
          type="file"
          multiple
          accept={accept}
          tabIndex={-1}
          aria-hidden
          className="hidden"
          onChange={(e) => {
            take(e.target.files)
            e.target.value = ""
          }}
        />
      </fieldset>
      <ul role="status" className="m-0 list-none p-0 text-sm text-danger-foreground [overflow-wrap:anywhere]">
        {failed.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    </div>
  )
}
