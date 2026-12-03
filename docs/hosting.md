# Running PitchDesk

## On your computer

Use Node.js 24 or later. Extract the download, open a terminal in the PitchDesk folder and run `npm start`. Open `http://127.0.0.1:3000` in your browser. The application runs with the Node.js standard library. Its PDF reader, OCR engine, English OCR data, directory fixture and browser assets are bundled.

The default listener is loopback. It stores the local owner's leads, settings and pitch history in `data-local/pitchdesk.sqlite` and tracks official opt-ins and send records there too. Browser edits are cached on the device. Attached screenshot images stay in the browser's IndexedDB. Back up the database directory with the server stopped. Back up original screenshots separately. Multiple tabs or devices can encounter an edit conflict if they save the same earlier revision.

Copy `.env.example` to `.env` to configure optional integrations. Restart the server after editing it. Secrets belong in the server environment. See [AI, Places and screenshot extraction](intelligence.md) and [WhatsApp Business Platform](whatsapp.md).

## Private remote access

For a remotely accessible installation, choose a strong random `PITCHDESK_ADMIN_PASSWORD` of at least 16 characters. Use the username `owner`. Set `PITCHDESK_PUBLIC_ORIGIN` to the exact HTTPS origin of the reverse proxy, including a non-default port when applicable. Set `HOST=0.0.0.0` behind that proxy, protect the upstream port from direct internet access, and terminate TLS at the proxy. The default port is 3000. `PORT` overrides it. `PITCHDESK_DATABASE` overrides the local SQLite path.

The callback path `/api/whatsapp/webhook` accepts Meta's verification handshake and signature-checked notifications outside owner sign-in. A public HTTPS route to this path is needed for webhooks. The owner-private hosted Site may prompt external webhook clients for sign-in, so configure a standalone deployment with a public callback when enabling webhook delivery tracking.

## Self-hosted Worker and D1

Run `npm ci`, then `npm run build`. Create a D1 database, copy `wrangler.example.jsonc` to `wrangler.jsonc` and insert your actual database ID. Set `PITCHDESK_HOST=standalone` as shown. Store the admin password and optional API keys as Worker secrets. Apply migrations using `npx wrangler d1 migrations apply DB --remote --config wrangler.jsonc` and deploy with `npx wrangler deploy --config wrangler.jsonc`. Database migrations must be applied before serving API traffic. The build embeds the downloadable standalone ZIP and its frontend assets in the Worker module.

On an owner-private ChatGPT Site the platform supplies the authenticated user identifier. Keep the Site owner-private. To pin a specific Site user, set the server variable `PITCHDESK_OWNER_ID` to their Site-scoped authenticated user ID. For a separate standalone Worker, the example configuration uses HTTP Basic owner authentication with the password stored as a Worker secret.

## Tests and packaging

`npm ci` installs the test and build dependencies. Run `npm test` for import, screenshot, draft, queue and storage checks. Tests use local fixtures and simulated provider responses. Run `node scripts/standalone.mjs` to write `outputs/PitchDesk.zip`. Run `npm run build` to generate the Worker and the ZIP. `npm run package:site` creates the Sites deployment archive from the current build. The standalone ZIP also downloads from `/download/PitchDesk.zip` on a running installation. It includes the supplied directory and application source. Keep it within your intended audience.
