## Goal

Make the existing web app installable on Android home screens ("Add to Home Screen") so it launches like a native app — no real APK build, no offline support, no service worker.

This is the safest approach inside Lovable's preview (per platform guidance, service workers cause stale-content and routing issues in the editor iframe).

## What gets added

1. **`public/manifest.webmanifest`** — web app manifest with:
   - `name`: "Smart Home Loans"
   - `short_name`: "HomeLoans"
   - `start_url`: "/"
   - `scope`: "/"
   - `display`: "standalone"
   - `background_color` and `theme_color` pulled from the app's brand tokens in `src/styles.css`
   - `icons`: 192×192 and 512×512 PNGs (one with `purpose: "maskable"` for Android adaptive icons)

2. **App icons** — generated via the image tool and placed in `public/`:
   - `icon-192.png`
   - `icon-512.png`
   - `icon-maskable-512.png` (with safe-zone padding)
   - `apple-touch-icon.png` (180×180, for iOS bonus)

3. **`src/routes/__root.tsx`** — add to the `head()` meta:
   - `<link rel="manifest" href="/manifest.webmanifest">`
   - `<meta name="theme-color" content="...">`
   - `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`
   - `<meta name="mobile-web-app-capable" content="yes">`

## What is NOT included

- No `vite-plugin-pwa`, no `sw.js`, no offline cache.
- No real `.apk`. To ship a true APK to Play Store you'd need to wrap with Capacitor and build in Android Studio locally — outside Lovable's sandbox.

## How users install on Android

After publishing, on Chrome for Android: menu → **Install app** / **Add to Home screen**. The app then launches fullscreen with its own icon, like a native app.

## Caveats

- Install prompt only works on the **published** URL (`smart-home-loans.lovable.app` or a custom domain), not inside the Lovable editor preview.
- Manifest fields (`start_url`, `name`, `display`) are frozen at install time on each device — future changes only affect fresh installs.
