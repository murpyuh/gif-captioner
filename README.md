# GIF Captioner

Adds a white bar with black text above a GIF (the GIF keeps playing under it) and exports a new captioned GIF.
Static images (PNG, JPG, WebP) export as a PNG.

## Use it

**Simplest:** double-click `index.html`. Upload, drag-and-drop and paste all work. Loading a link works when the
site allows it (Giphy, Tenor and Imgur usually do).

**Any link:** double-click `start.bat` (or run `node server.js`, needs Node 18+). It opens http://localhost:8787.
The little server fetches the GIF for the page, so links work even when the site blocks browsers.
It only listens on your own computer and refuses private network addresses.

## Naming and sharing
Type a file name before creating the GIF; Download saves it as `name.gif`.
With the helper server running (`start.bat`), a "Get shareable link" button uploads the result to catbox.moe
(anonymous, public to anyone with the link) and gives you a direct link to paste into Discord.

## Files
- `index.html`, `style.css`, `app.js` – the app
- `lib/gifuct.js` – GIF decoder (gifuct-js, MIT)
- `lib/gifenc.js` – GIF encoder (gifenc, MIT)
- `server.js`, `start.bat` – optional link helper

Nothing is uploaded anywhere. Everything runs on your machine.
