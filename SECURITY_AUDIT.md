# RENTA security audit

Reviewed 8 Dec 2026 against the current `c:\Users\airho\Codes\RENTA` tree. Severity is the practical risk for this school demo, not a generic scanner score.

## Critical

| File | Issue | Impact | Fix | Status |
|---|---|---|---|---|
| `server/package-lock.json` (`proxy-addr`) | Advisory GHSA-jqcg-44mw-7w3h, IP spoofing through an IPv4-mapped IPv6 trust check. | A client could be treated as a trusted proxy address. | `npm audit fix` updated the transitive package. | Fixed |
| `server/src/controllers/paymentController.ts` | The PayMongo webhook called whichever provider was selected. In sandbox mode that path did not check the PayMongo signature. | A forged webhook could be accepted while sandbox mode was on. Production already refuses sandbox, so this was a development and misconfiguration risk. | The webhook now always calls `paymongoProvider.verifyWebhook`. | Fixed |

## High

| File | Issue | Impact | Fix | Status |
|---|---|---|---|---|
| `server/package.json` (`mongoose` before 9.12.2, `zod` before 4.6.6, `body-parser`) | Published advisories for query sanitizing, prototype pollution, memory use, and compressed-body denial of service. | Query and validation bugs, or a crash under a crafted body. | Installed `mongoose@9.12.2` and `zod@4.6.6`, then `npm audit fix`. Server audit reports 0 vulnerabilities. | Fixed |
| `server/src/controllers/adminController.ts` | Deactivate and archive did not invalidate existing JWTs. The last-admin check only covered the last superadmin. | A suspended or archived person could keep calling the API until the 7-day token expired. The last staff account could be removed if it was a normal admin and no superadmin remained. | `tokenVersion` increments on deactivate and archive. Deactivate, archive, or demotion is blocked when it would leave zero active admin or superadmin accounts. | Fixed |
| `client/src/services/api.ts` | The JWT is stored in `localStorage` (`renta_token`). | Any script that runs in the page can read the token. An httpOnly cookie plus CSRF protection was not added: every API call and the phone HTTPS flow send `Authorization: Bearer`, and changing that in this pass would break sign-in. | Documented. Tokens already include `tokenVersion`, and password reset, deactivate, and archive bump it so the old token fails in `authMiddleware.ts`. | Open |
| `server/src/controllers/authControllers.ts` | Register returns 409 "Email is already registered". | A caller can learn whether an email has an account. Login and forgot-password already return the same message either way. | Left as-is so a person who already registered gets a clear message. Login does not reveal which check failed, and the dev log no longer prints the email. | Open |

## Medium

| File | Issue | Impact | Fix | Status |
|---|---|---|---|---|
| `server/src/controllers/paymentController.ts` `markReservationPaid` | Two checkouts can race. | The listing update is `findOneAndUpdate` on `available: true`, so only one payment takes the listing. The other becomes `needs_refund`. Webhook replay returns early when the payment is already `paid`. | Already in place. Not changed. | Fixed |
| `server/src/services/otpService.ts` | The OTP is printed when `OTP_LOG_CODE=true`. | Anyone who can read the API terminal can sign in or reset a password. | Production startup refuses `OTP_LOG_CODE=true`. | Fixed for production |
| `server/src/controllers/listingController.ts` | A verified listing stays public when the owner edits the title, description, photo, or a price inside 50%. | An approved listing can change its public text without a new review. Pin, barangay, and a price move over 50% still unpublish it. This matches the earlier re-approval rule. | Not changed. | Accepted |
| Photo and document URLs | `isSafeHttpUrl` allows http and https and blocks `javascript:` and `data:`. The server does not fetch those URLs, so a private-IP fetch is not in the request path. | A listing can point at an image on another host. | Not changed. | Accepted |

## Low

| File | Issue | Impact | Fix | Status |
|---|---|---|---|---|
| `server/src/server.ts` health route | Reports connection state and `readyState` only. | No secrets. | None. | Fixed |
| `server/src/server.ts` error handler | Production responses say "Server error" and do not send a stack. | A development response can include the error message. | Handler is registered after the routes. | Fixed |
| React pages | No `dangerouslySetInnerHTML`. Listing text, reviews, and notes render as React text. | Stored HTML is not executed. | None. | Fixed |
| IDOR on reservations | `decideReservation` loads the listing with the caller's `ownerId`. Cancel loads the reservation with the caller's `tenantId`. | Another owner receives 403. Covered by a test. | None. | Fixed |
| Mass assignment | Listing update copies an allow-list. Register uses a strict schema and only `tenant` or `owner`. `verified`, `available`, `ownerId`, and `archivedAt` are ignored on update (existing test). | A client cannot set those flags. | Register schema is now `z.strictObject`. | Fixed |

Client `npm audit fix` updated axios and the other non-breaking packages. Four moderate findings remain in `glob` and `minimatch`, pulled in by `vite-plugin-pwa`. Clearing them would downgrade that plugin, so they were left.
