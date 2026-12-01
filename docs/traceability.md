# Requirement traceability

This matrix completes the chain in CONTRIBUTING.md: SRS requirement id → SDD section → API module and
route → issue and pull request → test. The first four columns repeat SDD v1.1 Appendix A; the rest
record where each requirement is implemented and which test suites name it.

A suite counts for a requirement when a `describe`, `test` or `it` title starts with its id
(`FR-REQ-01/03: …` counts for FR-REQ-01 and FR-REQ-03). Test files live in:

- API unit: `apps/api/test/unit/`
- API integration on PostgreSQL: `apps/api/test/integration/` (shown as `integration/…`)
- Contract: `packages/contracts/tests/`
- Web: `apps/web/tests/` (Playwright, against the web app's gateway)

Status: **Tested** = at least one API suite; **Web/contract only** = covered in the web app or the
shared contract, no API suite names it; **Not yet** = no suite names the id.

Summary on main after #117, with #109: 64 tested, 11 web/contract only, 21 not yet, of 96.

## Functional requirements

| ID | Requirement (short) | Module | SDD | API pull request | API tests | Contract tests | Web tests | Status |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| FR-AUTH-01 | Register with a .kaist.ac.kr address | AuthModule | 5.4.2, 5.6.1 | #61 | `auth-controller.spec.ts`<br>`registration.spec.ts` | `schemas.test.ts` | `auth.spec.ts` | Tested |
| FR-AUTH-02 | One account per email address | AuthModule | 5.3.2, 5.4.1, 5.6.1 | #61 | — | — | — | Not yet |
| FR-AUTH-03 | Send a verification code | AuthModule | 5.6.1, 5.8.1 | #61 | `email-senders.spec.ts` | — | — | Tested |
| FR-AUTH-04 | Activate only after verification | AuthModule | 5.5.2, 5.6.1 | #61 | `registration.spec.ts` | — | `auth.spec.ts` | Tested |
| FR-AUTH-05 | Reject invalid or expired codes | AuthModule | 5.4.1, 5.7.3 | #61 | `auth-policy.spec.ts`<br>`registration.spec.ts`<br>`valkey-stores.spec.ts` | `schemas.test.ts` | — | Tested |
| FR-AUTH-06 | Request a new code | AuthModule | 5.4.2, 5.7.3 | #61 | `auth-policy.spec.ts`<br>`registration.spec.ts`<br>`valkey-stores.spec.ts` | `schemas.test.ts` | `auth.spec.ts` | Tested |
| FR-AUTH-07 | Block restricted actions for unauthenticated users | AuthModule | 5.5.2, 5.7.2 | #61 | `auth-guard.spec.ts`<br>`conversations-http.spec.ts`<br>`requests-http.spec.ts`<br>`sessions.spec.ts` | `requests.test.ts` | `auth.spec.ts` | Tested |
| FR-AUTH-08 | Log in and access the account | AuthModule | 5.4.2, 5.5.2 | #61 | `auth-controller.spec.ts`<br>`auth-guard.spec.ts`<br>`realtime-gateway.spec.ts`<br>`sessions.spec.ts`<br>`socket-events.spec.ts`<br>`valkey-stores.spec.ts` | `schemas.test.ts` | `auth.spec.ts` | Tested |
| FR-AUTH-09 | Name and password at registration | AuthModule | 5.3.2, 5.6.1 | #61 | — | `schemas.test.ts` | — | Web/contract only |
| FR-AUTH-10 | Password reset by emailed code | AuthModule | 5.4.2, 5.7.3 | #61 | `password-reset.spec.ts`<br>`realtime-gateway.spec.ts`<br>`socket-events.spec.ts` | — | `auth.spec.ts` | Tested |
| FR-AUTH-11 | Guests see only the landing and authentication pages | AuthModule | 5.1.1, 5.4.3 | #61 | `auth-guard.spec.ts` | `routes.test.ts` | `auth.spec.ts` | Tested |
| FR-LIST-01 | Create a listing | ListingModule | 5.4.2, 5.6.2 | #80 | `listings.spec.ts` | `listings.test.ts` | `listing-editor.spec.ts` | Tested |
| FR-LIST-02 | Required listing fields and at least one photograph | ListingModule | 5.3.2, 5.6.2, B | #80 | `images-policy.spec.ts`<br>`object-storage.spec.ts` | — | `listing-editor.spec.ts` | Tested |
| FR-LIST-03 | Sale and Giveaway exchange types | ListingModule | 5.3.2 | #80 | — | `listings.test.ts` | `listing-editor.spec.ts` | Web/contract only |
| FR-LIST-04 | Sale listing has a price | ListingModule | 5.6.2, B | #80 | — | `listings.test.ts` | `listing-editor.spec.ts` | Web/contract only |
| FR-LIST-05 | Owner edits or removes a listing | ListingModule | 5.4.2, 5.7.3 | #80 | `listing-policy.spec.ts`<br>`listings.spec.ts` | `listings.test.ts` | `listing-editor.spec.ts` | Tested |
| FR-LIST-06 | Owner marks an item unavailable or completed | ListingModule | 5.5.1 | #80 | `listing-policy.spec.ts`<br>`listings.spec.ts` | `listings.test.ts` | `listing-editor.spec.ts` | Tested |
| FR-LIST-07 | No change to another student's listing | ListingModule | 5.7.2 | #80 | `listing-policy.spec.ts`<br>`listings.spec.ts` | — | `listing-editor.spec.ts` | Tested |
| FR-LIST-08 | No publication with missing information | ListingModule | 5.4.1, 5.6.2 | #80 | `listings-http.spec.ts` | `listings.test.ts` | `listing-editor.spec.ts` | Tested |
| FR-LIST-09 | One to seven photographs | ImagesModule | 5.4.3, 5.6.2 | #80 | `image-transcoder.spec.ts`<br>`image-uploads.spec.ts`<br>`images-policy.spec.ts`<br>`listings-http.spec.ts`<br>`listings.spec.ts` | `listings.test.ts` | `listing-editor.spec.ts` | Tested |
| FR-LIST-10 | Fixed condition and category values | ListingsModule | 5.3.2 | #80 | — | `listings.test.ts` | — | Web/contract only |
| FR-DISC-01 | Browse available listings | ListingModule | 5.4.2, 5.4.3 | #80 | `listing-search.spec.ts` | `listings.test.ts` | `listings.spec.ts` | Tested |
| FR-DISC-02 | Keyword search | ListingModule | 5.4.1 | #80 | `like.spec.ts`<br>`listing-search.spec.ts` | `listings.test.ts` | `listings.spec.ts` | Tested |
| FR-DISC-03 | Filter by category, condition, exchange type, price range | ListingModule | 5.4.1 | #80 | `listing-policy.spec.ts`<br>`listing-search.spec.ts` | `listings.test.ts` | `listings.spec.ts` | Tested |
| FR-DISC-04 | Sort by newest and by price | ListingModule | 5.4.1 | #80 | `listing-search.spec.ts`<br>`listings-http.spec.ts`<br>`pagination.spec.ts` | `listings.test.ts` | `listings.spec.ts` | Tested |
| FR-DISC-05 | Show availability status | ListingModule | 5.4.3, 5.5.1 | #80 | — | — | `listings.spec.ts` | Web/contract only |
| FR-DISC-06 | Enough information to judge relevance | ListingModule | 5.4.3 | #80 | `listing-search.spec.ts` | — | `listings.spec.ts` | Tested |
| FR-REQ-01 | Create an item request | RequestModule | 5.4.2 | #82 | `requests.spec.ts` | — | `requests.spec.ts` | Tested |
| FR-REQ-02 | Request description and optional fields | RequestModule | 5.3.2, B | #82 | `requests-http.spec.ts` | `requests.test.ts` | `requests.spec.ts` | Tested |
| FR-REQ-03 | View active requests | RequestModule | 5.4.2, 5.4.3 | #82 | `request-board.spec.ts` | `requests.test.ts` | `requests.spec.ts` | Tested |
| FR-REQ-04 | Respond to an active request | RequestModule | 5.4.2 | #82 | `conversations-http.spec.ts`<br>`conversations.spec.ts`<br>`notifications.spec.ts`<br>`requests.spec.ts` | `routes.test.ts` | `requests.spec.ts` | Tested |
| FR-REQ-05 | Requester marks Fulfilled or Canceled | RequestModule | 5.5.1 | #82 | `integration/request-lock.spec.ts`<br>`requests.spec.ts` | `requests.test.ts` | `requests.spec.ts` | Tested |
| FR-REQ-06 | Closed requests are not active and take no response | RequestModule | 5.5.1, 5.7.1 | #82 | — | — | `requests.spec.ts` | Web/contract only |
| FR-REQ-07 | No change to another student's request | RequestModule | 5.7.2 | #82 | `request-policy.spec.ts`<br>`requests.spec.ts` | — | `requests.spec.ts` | Tested |
| FR-REQ-08 | Request canceled when its deadline passes | RequestsModule | 5.5.1, 5.7.3, 5.8.1 | #82 | `notifications.spec.ts`<br>`request-policy.spec.ts`<br>`requests.spec.ts` | — | `requests.spec.ts` | Tested |
| FR-REQ-09 | Search, filter and sort requests | RequestsModule | 5.4.2, 5.4.3 | #82 | `request-board.spec.ts`<br>`requests-http.spec.ts` | `requests.test.ts` | `requests.spec.ts` | Tested |
| FR-MSG-01 | Start communication about a listing or request | ChatModule | 5.4.2, 5.6.3 | #86 | `conversation-policy.spec.ts`<br>`conversations-http.spec.ts`<br>`conversations.spec.ts`<br>`integration/conversations.spec.ts` | `routes.test.ts` | `conversations.spec.ts` | Tested |
| FR-MSG-02 | Send text messages | ConversationsModule | 5.4.2, 5.7.3 | #86 | `conversations-http.spec.ts`<br>`conversations.spec.ts`<br>`integration/conversations.spec.ts`<br>`integration/message-retry.spec.ts` | `routes.test.ts` | — | Tested |
| FR-MSG-03 | Conversation tied to its listing or request | ChatModule | 5.3.2 | #86 | `conversations.spec.ts` | — | — | Tested |
| FR-MSG-04 | Notify a user of a new message | NotificationsModule | 5.4.5, 5.8.1 | #99 | `integration/conversations.spec.ts`<br>`notification-policy.spec.ts`<br>`notifications.spec.ts`<br>`realtime-gateway.spec.ts`<br>`socket-events.spec.ts` | — | `notifications.spec.ts` | Tested |
| FR-MSG-05 | No public email address or phone number | ChatModule | 5.4.1 | #86 | — | — | — | Not yet |
| FR-MSG-06 | Reject communication on inactive content or by a restricted account | ChatModule | 5.7.1, 5.7.2 | #86 | `conversation-policy.spec.ts`<br>`conversations.spec.ts` | — | — | Tested |
| FR-EX-01 | Propose time and location | ExchangeModule | 5.4.2, 5.6.3 | #88 | `conversation-policy.spec.ts` | — | `conversations.spec.ts` | Tested |
| FR-EX-02 | Accept, reject or modify a proposal | ExchangeModule | 5.5.1 | #88 | `exchange-policy.spec.ts` | — | `conversations.spec.ts` | Tested |
| FR-EX-03 | Record the arrangement status | ExchangeModule | 5.5.1 | #88 | — | — | `conversations.spec.ts` | Web/contract only |
| FR-EX-04 | Notify participants of a confirmed or changed arrangement | NotificationsModule | 5.4.5, 5.8.1 | #99 | `notifications.spec.ts`<br>`socket-events.spec.ts` | — | `notifications.spec.ts` | Tested |
| FR-EX-05 | Cancel an arrangement | ExchangeModule | 5.5.1 | #88 | — | — | — | Not yet |
| FR-EX-06 | Location not publicly displayed | ExchangeModule | 5.4.1, 5.7.2 | #88 | — | — | — | Not yet |
| FR-TRANS-01 | Listing states Available, Reserved, Completed, Removed | ExchangeModule | 5.5.1 | #88 | — | — | — | Not yet |
| FR-TRANS-02 | Available to Reserved on agreement | ExchangeModule | 5.5.1, 5.7.3 | #88 | — | — | — | Not yet |
| FR-TRANS-03 | Reserved to Completed | ExchangeModule | 5.5.1, 5.6.4 | #88 | `exchange-policy.spec.ts` | — | `activity.spec.ts` | Tested |
| FR-TRANS-04 | Canceled reservation returns to Available unless removed | ExchangeModule | 5.5.1 | #88 | — | — | `activity.spec.ts` | Web/contract only |
| FR-TRANS-05 | No new transaction on a Completed or Removed listing | ExchangeModule | 5.7.1 | #88 | — | — | — | Not yet |
| FR-TRANS-06 | Transaction record kept after completion | ExchangeModule | 5.3.2, 5.4.2 | #88 | — | — | `activity.spec.ts` | Web/contract only |
| FR-TRANS-07 | At most one active transaction reserves a listing | ExchangeModule | 5.7.3 | #88 | `conversation-policy.spec.ts`<br>`exchange-policy.spec.ts` | — | — | Tested |
| FR-TRANS-08 | Overdue reservation canceled | ExchangeModule | 5.7.3, 5.8.1 | #88 | — | — | — | Not yet |
| FR-REV-01 | Review only after a completed transaction of both users | ReviewModule | 5.6.4, 5.7.2 | #90 | `reviews-policy.spec.ts` | — | `activity.spec.ts`<br>`reviews.spec.ts` | Tested |
| FR-REV-02 | One to five stars and a comment of at most 30 characters | ReviewsModule | 5.3.2 | #90 | — | — | — | Not yet |
| FR-REV-03 | Review tied to its transaction | ReviewModule | 5.3.2, 5.4.2 | #90 | `notifications.spec.ts`<br>`reviews-policy.spec.ts` | — | — | Tested |
| FR-REV-04 | One review per participant per transaction | ReviewModule | 5.5.2, 5.7.2 | #90 | — | — | — | Not yet |
| FR-REV-05 | Profile with separate seller and buyer averages | ReviewsModule | 5.3.2, 5.4.2 | #90 | `notifications.spec.ts`<br>`reviews-policy.spec.ts` | — | — | Tested |
| FR-REV-06 | Delete but not edit a review; 7-day retention | ReviewsModule | 5.3.3, 5.8.1 | #90 | `reviews-policy.spec.ts` | — | — | Tested |
| FR-MOD-01 | Report a listing, request or user | ModerationModule | 5.4.2, 5.4.3 | #99 | `moderation-policy.spec.ts` | — | `moderation.spec.ts` | Tested |
| FR-MOD-02 | Report reason and optional details | ModerationModule | 5.3.2, B | #99 | — | — | `moderation.spec.ts` | Web/contract only |
| FR-MOD-03 | Administrators view reports | ModerationModule | 5.4.2, 5.4.3 | #99 | — | — | `moderation.spec.ts` | Web/contract only |
| FR-MOD-04 | Remove reported content | ModerationModule | 5.4.2, 5.5.1 | #99 | `notifications.spec.ts` | — | — | Tested |
| FR-MOD-05 | Restrict a user account temporarily or permanently | ModerationModule | 5.4.2, 5.7.2 | #99 | `notifications.spec.ts`<br>`socket-events.spec.ts` | — | — | Tested |
| FR-MOD-06 | Mark a report Resolved | ModerationModule | 5.5.1 | #99 | `notifications.spec.ts` | — | — | Tested |
| FR-MOD-07 | Students cannot use moderation functions | ModerationModule | 5.5.2, 5.7.2 | #99 | `moderation-policy.spec.ts`<br>`socket-events.spec.ts` | — | `moderation.spec.ts` | Tested |

## Nonfunctional requirements and business rules

| ID | Requirement (short) | Module | SDD | API pull request | API tests | Contract tests | Web tests | Status |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| NFR-PERF-01 | Search results within 2 s for 95% | — | 5.4.1, 5.4.3 | — | `pagination.spec.ts` | — | — | Tested |
| NFR-PERF-02 | Listing detail within 2 s for 95% | — | 5.4.3 | — | — | — | — | Not yet |
| NFR-SAFE-01 | No public private address | — | 5.1.1, 5.4.1 | — | `image-transcoder.spec.ts` | — | — | Tested |
| NFR-SAFE-02 | Guidance on sensitive information | — | 5.4.3 | — | — | — | — | Not yet |
| NFR-SAFE-03 | Mechanism to report dangerous content | — | 5.4.2 | — | — | — | — | Not yet |
| NFR-SEC-01 | Protect credentials and verification data | — | 5.1.1, 5.3.3, 5.5.2, 5.8.2 | — | `auth-controller.spec.ts`<br>`auth-policy.spec.ts`<br>`config.spec.ts`<br>`email-senders.spec.ts`<br>`password-hasher.spec.ts`<br>`password-reset.spec.ts`<br>`registration.spec.ts`<br>`request-context.spec.ts`<br>`session-token.spec.ts`<br>`sessions.spec.ts`<br>`valkey-stores.spec.ts` | — | — | Tested |
| NFR-SEC-02 | Secure network communication | — | 5.1.1 | — | `contract-interceptor.spec.ts` | — | — | Tested |
| NFR-SEC-03 | Authorization for protected operations | — | 5.7.2 | — | `auth-controller.spec.ts`<br>`auth-guard.spec.ts`<br>`conversation-policy.spec.ts`<br>`conversations-http.spec.ts`<br>`conversations.spec.ts`<br>`images-policy.spec.ts`<br>`listings-http.spec.ts`<br>`notifications.spec.ts`<br>`origin-guard.spec.ts`<br>`realtime-gateway.spec.ts`<br>`socket-events.spec.ts` | `listings.test.ts` | — | Tested |
| NFR-SEC-04 | No public contact information | — | 5.4.1 | — | `conversations.spec.ts`<br>`listing-search.spec.ts`<br>`socket-events.spec.ts` | `events.test.ts` | — | Tested |
| NFR-SEC-05 | Guidance against sharing passwords | — | 5.4.3 | — | — | — | — | Not yet |
| NFR-QUAL-01 | Listing creation without technical knowledge | — | 5.4.3, 5.4.4 | — | — | — | — | Not yet |
| NFR-QUAL-02 | States clearly distinguished | — | 5.4.3, 5.5.1 | — | — | — | — | Not yet |
| NFR-QUAL-03 | Error messages identify the problem | — | 5.4.1 | — | `app-error.spec.ts`<br>`exception-filter.spec.ts`<br>`pagination.spec.ts`<br>`request-context.spec.ts` | `listings.test.ts`<br>`requests.test.ts`<br>`routes.test.ts`<br>`schemas.test.ts` | — | Tested |
| NFR-QUAL-04 | Submitted listings and requests preserved | — | 5.3.3, 5.7.3 | — | — | — | — | Not yet |
| NFR-QUAL-05 | Confirmed arrangement not lost | — | 5.5.1, 5.7.3 | — | — | — | — | Not yet |
| NFR-QUAL-06 | External services separated | — | 5.8.1 | — | `email-senders.spec.ts`<br>`event-bus.spec.ts`<br>`object-storage.spec.ts` | — | — | Tested |
| NFR-QUAL-07 | Continuous availability | — | 5.7.1 | — | `config.spec.ts`<br>`health.spec.ts`<br>`object-storage.spec.ts`<br>`upload-slots.spec.ts`<br>`valkey-stores.spec.ts` | — | — | Tested |
| BR-01 | One account per verified address | — | 5.3.2 | — | `registration.spec.ts` | — | — | Tested |
| BR-02 | Only verified addresses participate | — | 5.5.2, 5.6.1 | — | `sessions.spec.ts` | — | — | Tested |
| BR-03 | Only owner or administrator modifies or removes | — | 5.7.2 | — | `requests.spec.ts` | `requests.test.ts` | — | Tested |
| BR-04 | At most one active reservation | — | 5.7.3 | — | `unique-violation.spec.ts` | — | — | Tested |
| BR-05 | Completed or Removed listings not available | — | 5.5.1, 5.7.1 | — | `listing-policy.spec.ts`<br>`listings.spec.ts` | `listings.test.ts` | — | Tested |
| BR-06 | Review only through a shared completed transaction | — | 5.7.2 | — | — | — | — | Not yet |
| BR-07 | Administrator functions for administrators only | — | 5.1.1, 5.7.2 | — | — | — | — | Not yet |
| BR-08 | Payment and transfer outside the platform | — | 1.2, 5.4.3 | — | — | — | — | Not yet |
| BR-09 | Closed requests not active | — | 5.5.1 | — | `request-policy.spec.ts`<br>`requests.spec.ts` | `requests.test.ts` | — | Tested |
| BR-10 | Restricted account cannot perform prohibited actions | — | 5.5.2, 5.7.2 | — | `auth-guard.spec.ts`<br>`conversation-policy.spec.ts`<br>`conversations.spec.ts`<br>`image-uploads.spec.ts`<br>`listings.spec.ts`<br>`requests.spec.ts`<br>`restriction-policy.spec.ts`<br>`valkey-stores.spec.ts` | — | — | Tested |

## Notes

- FR-AUTH-02 is checked by the BR-01 suite in `registration.spec.ts` (a second registration of the
  same address answers DUPLICATE_EMAIL); the two ids state the same rule.
- Not yet: FR-AUTH-02, FR-MSG-05, FR-EX-05, FR-EX-06, FR-TRANS-01, FR-TRANS-02, FR-TRANS-05,
  FR-TRANS-08, FR-REV-02, FR-REV-04, NFR-PERF-02, NFR-SAFE-02, NFR-SAFE-03, NFR-SEC-05, NFR-QUAL-01,
  NFR-QUAL-02, NFR-QUAL-04, NFR-QUAL-05, BR-06, BR-07, BR-08. Regenerate this file when a suite starts
  naming one of them.
