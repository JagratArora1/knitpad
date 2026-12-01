import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// PWA icons from public/icon.svg (D21): `npm run icons -w @knitpad/web` writes the PNGs and
// favicon.ico into public/, which are committed so builds need no image library. Maskable and
// Apple icons get the logo's own dark background instead of the preset's white padding.
const background = '#1c1917';

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, padding: 0.2, resizeOptions: { background } },
    apple: { ...minimal2023Preset.apple, padding: 0.2, resizeOptions: { background } },
  },
  images: ['public/icon.svg'],
});
