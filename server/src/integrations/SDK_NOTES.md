# Integration SDK notes

These packages are **not installed in Phase 0**. Before Phase 4 wires each integration,
fetch the live docs URL listed here and confirm the package name + current version.
Pin the version in `server/package.json` only after that verification.

| Integration   | Expected package                     | Verify against (live docs)                                              |
|---------------|--------------------------------------|--------------------------------------------------------------------------|
| Google Maps   | `@googlemaps/google-maps-services-js` | https://developers.google.com/maps/documentation/javascript/client-library |
| Slack         | `@slack/web-api`                      | https://api.slack.com/web                                                |
| Twilio        | `twilio`                              | https://www.twilio.com/docs/libraries/node                               |
| PayPal        | `@paypal/paypal-server-sdk`           | https://developer.paypal.com/docs/api/rest-sdks/                         |
| Anthropic     | `@anthropic-ai/sdk`                   | https://docs.anthropic.com/                                              |

For the client-side map render we will use `@vis.gl/react-google-maps` (per stack spec).
That browser library uses the **referrer-restricted browser key** (`VITE_GOOGLE_MAPS_BROWSER_KEY`),
not the server key.

## Phase 4 prep checklist

- [ ] WebFetch each docs URL above; confirm package name unchanged
- [ ] `pnpm --filter @logistics/server add <pkg>@latest` for each
- [ ] Confirm Twilio test-credential support; document mock numbers
- [ ] Confirm PayPal sandbox account is provisioned and capture flow works
