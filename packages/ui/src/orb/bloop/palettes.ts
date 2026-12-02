function hexToRgb(hex: string): [number, number, number] {
  const cleanHex = hex.replace('#', '')
  const r = parseInt(cleanHex.substring(0, 2), 16) / 255
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255
  return [r, g, b]
}

export type BloopPalette = {
  main: [number, number, number]
  low: [number, number, number]
  mid: [number, number, number]
  high: [number, number, number]
}

export const BloopPaletteName = {
  stone: 'STONE',
  stoneDark: 'STONE_DARK',
} as const

export type BloopPaletteName = (typeof BloopPaletteName)[keyof typeof BloopPaletteName]

// sRGB of the --orb-main, --orb-low, --orb-mid and --orb-high tokens in tokens.css.
export const BLOOP_PALETTES: Record<BloopPaletteName, BloopPalette> = {
  [BloopPaletteName.stone]: {
    main: hexToRgb('#ede7df'),
    low: hexToRgb('#cd6f49'),
    mid: hexToRgb('#e9b999'),
    high: hexToRgb('#fefbf7'),
  },
  [BloopPaletteName.stoneDark]: {
    main: hexToRgb('#c3bdb4'),
    low: hexToRgb('#dc855d'),
    mid: hexToRgb('#d59c7d'),
    high: hexToRgb('#f3eee6'),
  },
}
