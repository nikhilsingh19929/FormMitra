# FormMitra

Private codebase for the **FormMitra** browser utility web app and Chrome Side-Panel Extension.

## Local Development

```bash
npm install
npm run dev
```

## Production Builds

```bash
# Build both website (dist/) and Chrome Side-Panel Extension (dist-extension/)
npm run build:all
```

## Loading the Unpacked Chrome Extension

1. Run `npm run build:ext` (or `npm run build:all`).
2. Open `chrome://extensions` in Google Chrome.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `dist-extension/` directory.
