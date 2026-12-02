import type { Bot } from "@cue/shared"
import { useCallback, useEffect, useState } from "react"
import { useServices } from "./services"

/** Every bot, built-in first, kept in step with the store. */
export function useBots() {
  const { store } = useServices()
  const [bots, setBots] = useState<Bot[] | null>(null)

  const refresh = useCallback(() => store.listBots().then(setBots), [store])
  useEffect(() => {
    refresh()
  }, [refresh])

  const save = useCallback((bot: Bot) => store.saveBot(bot).then(refresh), [store, refresh])
  const remove = useCallback((id: string) => store.deleteBot(id).then(refresh), [store, refresh])

  return { loaded: bots !== null, bots: bots ?? [], refresh, save, remove }
}

/** An editable copy: custom, newest, and independent of the original. */
export const duplicateBot = (bot: Bot): Bot => ({ ...structuredClone(bot), id: crypto.randomUUID(), name: `${bot.name} copy`.slice(0, 60), builtIn: false, createdAt: Date.now() })
