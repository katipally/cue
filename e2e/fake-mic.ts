import { fileURLToPath } from "node:url"

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))

/** Chromium plays the WAV once as the microphone, with no permission prompt. */
export const fakeMicPlaying = (wav: string) => ({
  permissions: ["microphone"],
  launchOptions: {
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${fixture(wav)}%noloop`],
  },
})

/** The scripted dev model answers as a buyer (Marcus), so calls open with that bot instead of the default coach. */
export const BUYER_ID = "buyer-curious-cfo"

export const fakeMic = fakeMicPlaying("objection.wav")

/** What the fake microphone says. Real speech-to-text mishears single words ("prize feels high"), so match the stable ones. */
export const SPOKEN = /feels high|Flexport/i
