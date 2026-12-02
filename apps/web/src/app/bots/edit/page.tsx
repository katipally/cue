import type { Metadata } from "next"
import { Suspense } from "react"
import { BotForm } from "./bot-form"

export const metadata: Metadata = { title: "Bot" }

export default function EditBotPage() {
  return (
    <Suspense>
      <BotForm />
    </Suspense>
  )
}
