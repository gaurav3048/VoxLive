# VoxLive MVP

VoxLive is a local, voice-first message service: record a message, review the transcript, publish one stable public link, and later publish confirmed corrections to that same link.

## Run locally

For the one-command Docker setup, run `docker compose up --build` and open
`http://localhost:3000`. No `.env` or API key is required. SQLite data and
recordings are kept in Docker volumes. Press Ctrl+C to stop the app.

To enable genuine translations, set `GEMINI_API_KEY` in your shell or in the
ignored `.env` file, then recreate the container with `docker compose up --build -d`.
The key stays on the server. With no key, only the explicitly labelled seeded
demo translations are available. Translations are cached by message version and
language; a published revision is translated separately. Browser speech output
requires a voice for the selected language to be installed on the device.

Verify the backend with `docker compose exec -T voxlive npm run test:api` and
`docker compose exec -T voxlive npm run test:translation`. The latter uses an
isolated database and mock provider; it does not verify real AI translation.
Run `docker compose exec -T voxlive npm run build` for the TypeScript and
frontend production build. The API test creates a test message in the app data.

For development without Docker:

1. Copy `.env.example` to `.env` (the defaults work without an API key).
2. Install dependencies: `npm install`
3. Initialize Prisma and seed the Hindi multilingual demo: `npm run setup`
4. Start both applications: `npm run dev`
5. Open `http://localhost:5173`.

Useful scripts:

- `npm run db:generate` — generate Prisma Client
- `npm run db:push` — apply the local SQLite schema
- `npm run db:seed` — seed the public Hindi demo
- `npm run build` — type-check the client and generate a production client bundle
- `npm start` — run the API only on port `8787`

## Demonstration flow

1. Select **Start creating**, leave Hindi selected, record or type a message such as: `टीम मीटिंग शनिवार सुबह 9 बजे है।`
2. Click **Read back & confirm**, then **Publish & get link**. The application saves the unguessable sender editing token only in that browser's local storage.
3. Open the public link in a new/private browser session. Select English or Tamil and use **Read aloud**. The included `/m/namaste-weekend-demo` also provides verified, seeded English/Tamil/Bengali examples.
4. Return to the sender browser. Under **Sender controls**, say or type `Change the meeting to Sunday at 11 AM.` If `GEMINI_API_KEY` is set, VoxLive drafts a preservation-aware revision. Without it, enter the complete revised message; review and publish it.
5. Keep the recipient link open. It receives a server-sent update event, reloads the current version, and shows the version history.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | SQLite file URL, defaults to `file:./dev.db`. |
| `PORT` | No | API port, default `8787`. |
| `GEMINI_API_KEY` | No | Enables server-side translation, natural-language Q&A and proposed corrections. Never sent to the browser. |
| `GEMINI_MODEL` | No | Gemini model; defaults to `gemini-3.1-flash-lite`. |

## Notes and limitations

- Recording, recognition, and speech output rely on browser APIs. Speech Recognition availability and language quality vary by browser; manual transcript entry always remains available.
- In no-key demo mode, VoxLive never claims it made a new translation. It uses only the clearly identified seeded translations; other languages show an unavailable notice.
- This is an MVP without user accounts. Sender authorization uses a high-entropy edit token stored only in the creating browser and is never included in a public URL. A production deployment should add account authentication, encrypted object storage, rate limiting, malware scanning, and HTTPS.
- Audio uploads are limited to 12 MB and accepted audio MIME types only. They are stored locally under `uploads/`.
