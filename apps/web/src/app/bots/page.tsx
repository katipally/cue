import type { Metadata } from "next"
import { BotsList } from "./bots-list"

export const metadata: Metadata = { title: "Bots" }

export default function BotsPage() {
  return <BotsList />
}
