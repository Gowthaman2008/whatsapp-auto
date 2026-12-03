# PitchDesk

PitchDesk turns a business directory, Maps listing or Instagram profile screenshot into a short, editable WhatsApp pitch. The workspace opens with the 200 leads from `Business_Directory_Part1.pdf` and one labeled sample draft. Complete your own service and offer in Settings to generate messages.

## Start the standalone app

Install Node.js 24 or later, extract the ZIP, and run this command in the PitchDesk directory.

```sh
npm start
```

Open **http://127.0.0.1:3000**. The standalone app includes its PDF parser, OCR model, fonts, example directory and message generator. A local SQLite database is created at first startup. An internet connection is required for opening external Maps or WhatsApp links and for configured API integrations.

## Try the workflow

1. Open **Import PDF** and choose the bundled directory or upload the supplied file. The editable preview compares the detected rows against the cover's count. Reimporting this directory matches the existing rows, including ones with saved pitches. Sources retain their page, listing number, verified values and original link destinations.
2. Choose **Add lead** to enter a business, inspect a Google Maps link or review text extracted from a screenshot. To combine evidence, select the business and attach a source. Confirm unclear fields against the original source.
3. Fill in your service, actual offer and sender preferences in **Settings**. Generate a pitch and inspect the source details beside it. You can edit, regenerate, skip or approve it.
4. To test the queue, approve a draft, record a demo opt-in and use **Send queue**. Run, pause or resume with PitchDesk open. Simulated recipients and delivery history are labeled in the workspace.
5. For an individual real message, enable manual WhatsApp outreach in Settings, approve the draft, and use **Open in WhatsApp**. Review and send the prefilled text yourself. Return to PitchDesk to confirm the send.

## Integration choices

| Feature | Available with the standalone app | Additional configuration |
| --- | --- | --- |
| Directory import | PDF table coordinates, multiline values, link annotations, duplicate preview and branch matching | None |
| Single lead | Manual entry, local English screenshot OCR, saved Maps links, and editable visible facts | Google Places API for business lookup, optional OpenAI vision for screenshot extraction |
| Message generation | Evidence-based drafts in English, Tamil or Tanglish using your offer | Optional OpenAI model for generative drafting |
| WhatsApp | Manual one-at-a-time chat opening and confirmation, simulated queue | Official WhatsApp Business Platform for live template dispatch, signed webhooks for delivery and inbound opt-outs |
| Progress | Search, statuses, activity and saved edits | SQLite on the standalone server or D1 on a configured Worker |

A directory phone number or WhatsApp link supplies contact details only. Live queue entries need recorded opt-in for the number and approval of the exact template message. A stable send record prevents repeat first-contact sends. Keep the workspace open while running its sequential queue.

- [AI, OCR and Google Places setup](docs/intelligence.md)
- [Official WhatsApp templates, consent, queue and webhooks](docs/whatsapp.md)
- [Private hosting, database, backups and downloadable builds](docs/hosting.md)

## Verification

Install the development dependencies to run the suite.

```sh
npm ci
npm test
```

The fixture covers 200 numbered listings on pages 2–18. All 200 include a Map link. There are 146 WhatsApp link annotations and 54 listings without a contact number. Tests read the actual PDF, compare all rows to the bundled fixture, and verify duplicate imports preserve changed fields and activity.

Other tests pass a sample Instagram screenshot through the bundled OCR engine, exercise incomplete Maps links, change the actual service used for a T-shirt-shop pitch, and process consented queue entries with pause, resume, concurrent claims, backoff, opt-outs and duplicate protection. Provider responses are simulated for integration tests. Live provider delivery requires configured accounts and credentials.
