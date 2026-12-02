export interface PhononVoice { name: string; id: string; accent: 'US' | 'UK'; gender: 'female' | 'male'; note: string }

// The 31m model ships one default voice. These are the English studio voices of gradium/phonon-voices, pinned to a commit like the model.
const CATALOG = 'https://huggingface.co/gradium/phonon-voices/resolve/0ee17205f254b5abc43b266c8a0f215565c352f7/voices/'

export const PHONON_VOICES: readonly PhononVoice[] = [
  { name: 'Delia', id: 'nGzMHMPAWGaJFHOo', accent: 'US', gender: 'female', note: 'Low, grounded, to the point' },
  { name: 'Harper', id: '4SZHfMpw-p46Ywgs', accent: 'US', gender: 'female', note: 'Modern, confident, friendly' },
  { name: 'Hadley', id: 'bXwrkHhURL1VFJdG', accent: 'US', gender: 'female', note: 'Even-toned and kind' },
  { name: 'Everly', id: 'vjFyp2BcCyTlUmYb', accent: 'US', gender: 'female', note: 'Soft and relaxed' },
  { name: 'Juniper', id: 'NIWIOv5vTi5eRMj8', accent: 'US', gender: 'female', note: 'Cheerful with resonance' },
  { name: 'Zoey', id: 'NbpkqMVS3CJeq2j8', accent: 'US', gender: 'female', note: 'Playful and upbeat' },
  { name: 'Preston', id: 'qIxlZ7Ei8KvWlyQH', accent: 'US', gender: 'male', note: 'Trim, focused, steady' },
  { name: 'Easton', id: 'LMDIYE0Oa377Qh6Z', accent: 'US', gender: 'male', note: 'Punchy and crisp' },
  { name: 'Miles', id: 'd9XCyhjo4JhkHF1d', accent: 'US', gender: 'male', note: 'Resonant and decisive' },
  { name: 'Trevor', id: '0zLApsZfVLLNaEGl', accent: 'US', gender: 'male', note: 'Warm, mid-low' },
  { name: 'Micah', id: '40QrMVgAxFiUnP9f', accent: 'US', gender: 'male', note: 'Buoyant, high energy' },
  { name: 'Russell', id: '_6Aslh2DxfmnRLmP', accent: 'US', gender: 'male', note: 'Driven and encouraging' },
  { name: 'Bryony', id: 'gfP44RlHwr2kEwk7', accent: 'UK', gender: 'female', note: 'Rich and relaxed' },
  { name: 'Maeve', id: '6PWnV0Nq4wu7RVBT', accent: 'UK', gender: 'female', note: 'Sparky, gets to the point' },
  { name: 'Pippa', id: 'uem82D50GRv2Dwma', accent: 'UK', gender: 'female', note: 'Confident and upbeat' },
  { name: 'Imogen', id: 'gDT1nz7Ie36ZhL-C', accent: 'UK', gender: 'female', note: 'Bubbly and friendly' },
  { name: 'Lottie', id: 'm9MxpY6IUGXtWp76', accent: 'UK', gender: 'female', note: 'Quick and forward' },
  { name: 'Freya', id: 'GgfEkEJtxZR7gnpy', accent: 'UK', gender: 'female', note: 'Young, glossy, bubbly' },
  { name: 'Elodie-Rose', id: 'y9bQqIDnyxwqK01t', accent: 'UK', gender: 'female', note: 'Young, sharp, enthusiastic' },
  { name: 'Edwin', id: 'zUCxzrOrugTSis03', accent: 'UK', gender: 'male', note: 'Efficient and firm' },
  { name: 'Hugh', id: 'YyKcxPG7iIgS3jsK', accent: 'UK', gender: 'male', note: 'Soft and sincere' },
  { name: 'Spencer', id: 'JOW0vchyswkQUMDS', accent: 'UK', gender: 'male', note: 'Light, slow and patient' },
  { name: 'Toby', id: 'dME3IWyZBvmh1n1q', accent: 'UK', gender: 'male', note: 'Sparky and attentive' },
  { name: 'Alfie', id: 'X6NceqF285Gr04gb', accent: 'UK', gender: 'male', note: 'Punchy and forward' },
  { name: 'Teddy', id: 'Zn7g6NxLqXlJb7Qi', accent: 'UK', gender: 'male', note: 'Quick off the mark' },
]

const BY_NAME = new Map(PHONON_VOICES.map((v) => [v.name, v]))

/** Where a catalog voice's file lives, or undefined for a name that is not in the catalog. */
export const voiceUrl = (name: string) => {
  const v = BY_NAME.get(name)
  return v && `${CATALOG}${v.id}.safetensors`
}
