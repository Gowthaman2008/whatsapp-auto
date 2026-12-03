# WhatsApp setup

## Start with the demo

1. Complete your sender settings and offer. Generate a pitch, review the evidence, edit the message and approve it.
2. Open the lead’s WhatsApp consent control. In demo mode, record a test source and check the demo confirmation. A directory contact by itself has no consent record.
3. Open **Send queue** and choose **Queue eligible leads**, then **Run demo queue**. Pause and resume to watch one record change at a time. The simulation and its history persist with the workspace. A simulated send never calls Meta.
4. For individual outreach, **Open in WhatsApp** opens the approved message. After sending in WhatsApp, return to PitchDesk and confirm the send yourself. Confirmation creates a durable first-contact record. The app cannot observe whether someone pressed Send in the WhatsApp client.

## Configure the WhatsApp Business Platform

Use an owner-only deployment and a durable database. The standalone server creates its SQLite tables on startup. On Cloudflare, bind D1 as `DB` and apply the tracked migrations. Keep credentials in server runtime secrets or the standalone server’s untracked `.env` file.

1. Register a sender phone number in a WhatsApp Business Account. Add the WhatsApp product to your Meta business app. Grant the system user access to the account and phone number. Issue a token with `whatsapp_business_messaging` and `whatsapp_business_management`.
2. Create a message template in WhatsApp Manager and obtain approval in the language you will send. This version supports a text BODY, an optional static FOOTER and an optional positional variable `{{1}}` for the business name. Put your actual offer and the closing question in the approved body. Templates with headers, buttons or additional variables need a different approved text template.
3. Configure the following server values, then restart or redeploy the server.
   
   | Variable | Value |
   | --- | --- |
   | `WA_ACCESS_TOKEN` | System-user access token |
   | `WA_PHONE_NUMBER_ID` | Meta sender phone-number ID |
   | `WA_BUSINESS_ACCOUNT_ID` | WhatsApp Business Account ID |
   | `WA_GRAPH_VERSION` | An active Graph API version supported by your Meta app, such as `v23.0` while supported |
   | `WA_TEMPLATE_NAME` | Exact approved template name |
   | `WA_TEMPLATE_LANGUAGE` | Exact approved template language code, such as `en_US` or `ta` |
   | `WA_DAILY_LIMIT` | Positive integer cap at or below the sender’s available rolling 24-hour allowance. Allow for other tools that share the account. |
   | `WA_APP_SECRET` | App secret for validating signed webhook requests |
   | `WA_VERIFY_TOKEN` | A secret you generate for Meta’s webhook verification challenge |

4. For status updates and inbound opt-outs, configure an HTTPS callback at `/api/whatsapp/webhook`, supply `WA_VERIFY_TOKEN`, subscribe to the `messages` field and subscribe the app to the WhatsApp Business Account. Meta must be able to reach this single endpoint without an interactive login. For private hosts with a platform-wide login gate, use the standalone HTTPS deployment for this integration. Keep other application paths restricted to the owner. The callback verifies the HMAC signature of the request and matches your configured phone-number ID.
5. Select **Live queue**, record each recipient’s actual WhatsApp opt-in with its source, and approve the personalized draft. **Queue eligible leads** looks up the approved template and shows the exact message for each number. Review and check each preview, then choose **Approve and queue**. **Start live queue** begins sending. An approved draft alone never starts a send.

## Queue operation

Keep PitchDesk open while a queue is running. Closing the app stops new dispatch requests. Opening the app again resumes the saved running queue. Pause prevents further claims after an in-flight request finishes. Each live claim is atomic and checks recorded consent, schedule and daily allowance. The server sends one message at a time. Unique recipient records prevent a repeated first outreach when two branches share a phone, the same directory is imported again, or two devices start the queue together.

All business-initiated sends in this version use verified approved templates. A successful Cloud API response marks a message as accepted. Delivery or read status appears when a signed webhook arrives. Recognized inbound stop requests include STOP, unsubscribe, cancel, opt out, நிறுத்து and நிறுத்தவும். Record other opt-outs manually in the lead’s consent dialog. An opt-out applies to every branch using the number and blocks pending delivery. A new explicit live opt-in is needed to lift it.

Meta rate-limit responses respect Retry-After and exponential backoff. Transport timeouts and uncertain provider responses are marked Failed with an unknown-outcome detail. Review the message in WhatsApp Manager. PitchDesk retains the original send record to prevent an accidental second dispatch. The daily cap controls this deployment’s own sends. Configure a lower cap if other tools use part of your business allowance.

## References

- [WhatsApp Cloud API](https://developers.facebook.com/docs/whatsapp/cloud-api/)
- [Message templates](https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates/)
- [Cloud API webhooks](https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/)
- [Business Messaging Policy](https://business.whatsapp.com/policy)
