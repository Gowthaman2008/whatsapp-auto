# AI, screenshot and Maps setup

## Before adding credentials

Fill in **Service** and **Offer** in Settings. PitchDesk can draft in English, Tamil or Tanglish with its built-in templates. The templates preserve user-entered names, services and offers in their original wording. Regeneration changes the phrasing. With only a category, it uses that category as evidence. The editor shows the business details used for each draft.

Instagram screenshots use the bundled English Tesseract OCR engine on the device. Choose a legible PNG, JPEG or WebP, check the extracted name, category, products, bio, location and listed business contact, and correct the fields before saving. The original visible text is available for comparison. Blurred screenshots and other scripts may need manual transcription. The OCR engine and language data load from the site on first use.

Google Maps links are saved as source evidence. Supported shared links use the Google Maps short-link domains. A place label inside a URL is only a hint. The reviewer can open the listing and fill missing details.

## Optional OpenAI integration

1. Create a project API key with access to Chat Completions and a vision model supporting strict structured output. Set an appropriate project budget.
2. On the standalone server, add `OPENAI_API_KEY` to the untracked `.env` file and restart PitchDesk. For a Worker deployment use an encrypted runtime secret. For a private ChatGPT Site configure the Site’s server-side secret and redeploy. Keep credentials off the client.
3. The default model is `gpt-4o-mini`. To use a different compatible model set `OPENAI_MODEL` on the server.
4. Generate a new draft or upload a screenshot. When AI is enabled, the server sends the reduced screenshot to the vision model. A draft request sends the sender settings plus a small set of confirmed business facts. Raw source documents and contact phone numbers are excluded from draft requests. Failures fall back to on-device OCR or built-in drafting.

See the [OpenAI API key guide](https://platform.openai.com/docs/quickstart) and [image input guide](https://platform.openai.com/docs/guides/images-vision).

## Optional Google Places integration

1. Enable billing and **Places API (New)** for the Google Cloud project.
2. Create an API key restricted to Places API (New). Add an application restriction suitable for the deployment if supported.
3. Set `GOOGLE_PLACES_API_KEY` as a server runtime secret or in the standalone server’s untracked `.env`. Restart or redeploy.
4. Add a Google Maps link. Links containing a Place ID use Place Details. Links with a readable business label use Text Search. Coordinates in supported links help disambiguate branches. Missing, ambiguous or inaccessible results keep the source link available for manual verification.

Place Details and Text Search request the business name, category, address, listed phone, coordinates and Maps link. Billing depends on the fields requested. See the [Places setup guide](https://developers.google.com/maps/documentation/places/web-service/cloud-setup), [Place Details](https://developers.google.com/maps/documentation/places/web-service/place-details) and [Text Search](https://developers.google.com/maps/documentation/places/web-service/text-search).

## Verification

Run `node --test tests/intelligence.test.mjs` from the project directory. The tests include a real image through the bundled OCR engine, incomplete and shortened Maps links, official Places API request construction with a stub response, category-only T-shirt catalog pitches, English/Tamil/Tanglish service changes, offer validation matching source-page attribution, vision transcription validation, and rejection of AI output with unsupported pricing, missing evidence or a mismatched language. Live provider calls need the owner’s credentials.
