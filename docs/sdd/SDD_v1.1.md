

KAIST

CS350 Introduction to Software Engineering

Fall 2026

Karketplace

Software Design Description

Version 1.1

Team 5

Sanggeun Oh 20220416

Wonyeong Yu 20220436

Dohyun Lim 20250611

Chanhyok Park 20260349

15 November 2026

# Revision History

| Version | Date | Author | Description |
| :---- | :---- | :---- | :---- |
| 1.0 | 10 Nov. 2026 | Team 5 | Initial version. |
| 1.1 | 15 Nov. 2026 | Team 5 | Aligned with SRS v1.1 (requirements meeting of 10 Nov. 2026) and with the first implementation: NestJS API, shared contracts package, one-way WebSocket, settled open items Q01-Q09, Chapter 6 written. |

# 1 Introduction

## 1.1 Purpose

This Software Design Description (SDD) describes the design of Karketplace version 1.0 (document version 1.1). Karketplace is a web platform on which verified KAIST students sell, give away, request and exchange used physical items. The design realizes the requirements in the Karketplace Software Requirements Specification written by Team 14, as revised to v1.1 after the requirements meeting of 10 November 2026 [REF-01, REF-13].

Team 14 is the client and the author of the SRS. Team 5 is the development team and the author of this SDD. The document follows the viewpoint structure of IEEE Std 1016-2009 [REF-02]. It serves three uses: the implementation baseline for Team 5, the review material for meetings with Team 14, and the design part of the final project report.

## 1.2 Scope

The design covers one responsive SvelteKit web client, the NestJS API server with its REST API, WebSocket endpoint and scheduled jobs, the shared contracts package, the PostgreSQL database, the Valkey store, the RustFS object storage for listing photographs, background jobs, and the integration with the external email service.

The design covers every functional area in SRS Section 4: student authentication, listing management, discovery, item requests, communication, exchange coordination, transaction management, reviews, and reporting and moderation.

The following items are outside the design scope.

| Excluded item | Basis |
| :---- | :---- |
| Monetary payment processing, shipping and physical delivery | SRS 1.1 and 2.5; BR-08 |
| Verification of enrollment beyond ownership of a .kaist.ac.kr address | SRS 2.5 and 2.7; BR-02 |
| Native iOS and Android applications | SRS 2.4 requires browser access only |
| PWA installation and web push as mandatory functions | Not required by the SRS; Section 5.4.5 treats them as optional |

## 1.3 Context

Karketplace is a self-contained service (SRS 2.1). One deployment on a single server serves all users. Students and administrators use the system through a web browser on desktop, laptop, tablet and mobile devices (SRS 2.4). The only external system is the email delivery service, which sends verification codes, password reset codes and account notices (SRS 2.3.3 and 3.3.1). Every other notification is in-app. Payment and physical transfer take place between students outside the system. Section 5.1 gives the context view and the trust boundaries.

## 1.4 Summary

Chapters 2 and 3 list references and terms. Chapter 4 identifies stakeholders, design concerns and the selected viewpoints. Chapter 5 presents one design view per viewpoint. Chapter 6 records the design rationale. Appendix A traces every SRS requirement to design elements. Appendix B summarizes the OpenAPI contract. Appendix C lists the diagrams.

| Reader | Suggested reading route |
| :---- | :---- |
| Backend developers | 5.1.2, 5.2.1, 5.3, 5.4.1-5.4.2, 5.5.1, 5.7, 5.8, Appendix B |
| Frontend developers and designer | 5.1.2, 5.2.2, 5.4.1, 5.4.3-5.4.5, 5.5.2, 5.6 |
| Client team (Team 14) | 1, 4.2, 5.1.1, 5.4.3-5.4.4, 5.5, 6.3, Appendix A |
| Testers | 5.5, 5.6, 5.7, Appendix A |
| Course staff | 1, 4, 6, Appendix A |

## 1.5 Document Conventions

* Requirement identifiers are cited exactly as in the SRS: FR-AUTH, FR-LIST, FR-DISC, FR-REQ, FR-MSG, FR-EX, FR-TRANS, FR-REV, FR-MOD, NFR-PERF, NFR-SAFE, NFR-SEC, NFR-QUAL, BR and TBD. A range such as FR-AUTH-01-08 includes both ends.  
* "SRS n.n" refers to a section of the SRS. A bare section number refers to this SDD.  
* Backend modules use the names in Section 5.2.1 (for example AuthModule). Entities use the names in Section 5.3.2 (for example Listing).  
* Screens use the identifiers SCR-A (authentication), SCR-L (listing), SCR-R (request), SCR-C (conversation), SCR-M (my activity) and SCR-D (moderation) defined in Section 5.4.3.  
* Stored state values are written in upper case (AVAILABLE, RESERVED). The SRS spelling (Available, Reserved) names the same state as shown to users.  
* REST endpoints are written as METHOD /path relative to /api/v1.  
* Diagrams use UML 2.5 notation [REF-04]. Appendix C lists them.  
* An item that the SRS leaves open is marked with its SRS TBD number. A question for Team 14 was marked [Open Qnn] in v1.0; v1.1 marks each settled item "Settled in v1.1".

# 2 References

| ID | Reference |
| :---- | :---- |
| REF-01 | Team 14, Software Requirements Specification for Karketplace (KAIST Marketplace), Version 1.1 (revised by Team 5 with Team 14), November 2026. |
| REF-02 | IEEE Std 1016-2009, IEEE Standard for Information Technology - Systems Design - Software Design Descriptions. https://ieeexplore.ieee.org/document/5167255 |
| REF-03 | KAIST CS350 Introduction to Software Engineering (Fall 2026), course page. https://coinse.github.io/teaching/2026/cs350/ |
| REF-04 | Object Management Group, Unified Modeling Language (UML) 2.5.1. https://www.omg.org/spec/UML/2.5.1 |
| REF-05 | OpenAPI Specification 3.1.0. https://spec.openapis.org/oas/v3.1.0 |
| REF-06 | IETF, RFC 7516: JSON Web Encryption (JWE). https://www.rfc-editor.org/rfc/rfc7516 |
| REF-07 | IETF, RFC 6455: The WebSocket Protocol. https://www.rfc-editor.org/rfc/rfc6455 |
| REF-08 | SvelteKit documentation. https://svelte.dev/docs/kit |
| REF-09 | Prisma documentation. https://www.prisma.io/docs |
| REF-10 | PostgreSQL documentation. https://www.postgresql.org/docs/ |
| REF-11 | Valkey documentation. https://valkey.io/ |
| REF-12 | Resend documentation. https://resend.com/docs |
| REF-13 | Team 5 and Team 14, requirements meeting of 10 November 2026, record in docs/meetings/2026-11-10-client-meeting.md. |
| REF-14 | Team 5, Karketplace design system and screen designs (Figma), https://www.figma.com/design/GnObPfIWMIRv78iHCSzolA/Karketplace_designsystem |
| REF-15 | NestJS documentation. https://docs.nestjs.com |

# 3 Glossary

SRS Appendix A defines Listing, Item Request, Student, Exchange, Transaction, Reservation, Exchange Arrangement, Administrator, Report and Verification Code. This SDD uses those definitions unchanged. The table below defines only the terms introduced by the design.

| Term | Definition |
| :---- | :---- |
| Module | A backend unit with one area of responsibility and a public service interface (Section 5.2.1). |
| Conversation | A message thread between two students that belongs to exactly one listing or one item request. |
| Request response | A reply to an active item request. It is stored as a conversation and its first message, not as a separate entity. |
| External completion | The owner's action that marks an Available listing Completed when the exchange happened without a transaction in Karketplace. It creates no transaction record and no review right. |
| Completion confirmation | One participant's record that the physical exchange took place. A transaction becomes Completed when both participants have confirmed. |
| Restriction | An administrator's limit on an account with a scope of POST_CONTENT, COMMUNICATE, TRANSACT or ALL and an optional end time. |
| Access token | A JWE token valid for 30 days that the server sets in an HttpOnly, SameSite=Lax cookie after login (Secure when TLS is enabled). There is no refresh token. |
| Revoked token | An access token invalidated before its expiry, for example at logout, kept as a Valkey key until the token would have expired. |
| Version / ETag | A counter on Listing and Transaction that increases with every successful change. A change request carries the version it read in If-Match. |
| Client message id | A client-generated UUID sent with each message; a retried send with the same id returns the stored message instead of storing it again. |
| Audit log | A record of who performed a security-relevant or moderation action, on what target, and when. |
| Cursor | An opaque position marker used to fetch the next page of a list. |
| Account email | An email about the account itself: verification code, password reset code, restriction placed, restriction lifted. It is the only email the system sends. |
| System message | A message with no sender, posted by the system into a conversation when an exchange is proposed, accepted, declined, withdrawn, canceled or completed. |
| Conversation lock | The reason a conversation does not accept messages, computed on every read: SUBJECT_INACTIVE, RESERVED_FOR_OTHERS, SELF_RESTRICTED or COUNTERPART_SUSPENDED. |
| Overdue exchange | An agreed transaction whose meeting time passed 24 hours ago without both completion confirmations; the system cancels it. |
| Domain event | A typed, ids-only record of a change, delivered in process after the database transaction commits. |
| Provider / Receiver | The listing owner and the other participant of a transaction. |
| Trust boundary | A line across which the system does not rely on the other side without a check (Section 5.1.1). |

# 4 Identified Stakeholders and Design Concerns

## 4.1 Stakeholders

The SRS names three user classes (SRS 2.3): Student, Administrator and External Email Service. The design treats the first two as stakeholders and the email service as an external system. Project stakeholders are added.

| Stakeholder | Role and interest | Main views |
| :---- | :---- | :---- |
| Student | Primary user. Registers with a KAIST email, posts listings and requests, talks to other students, arranges and completes exchanges, writes reviews, reports problems. Needs simple screens and protection of contact details. | 5.4.3, 5.4.4, 5.5, 5.6 |
| Administrator | Reviews reports, removes content, restricts accounts. Needs functions that ordinary students cannot reach. | 5.4.3, 5.5.1, 5.7.2 |
| Client team (Team 14) | Owns the requirements. Checks that the design satisfies the SRS and decides the open items. | 4.2, 5.1.1, 6.3, Appendix A |
| Development team (Team 5) | Designs, implements and tests the system. Backend lead, frontend lead, designer and coordinator. | All of Chapter 5, Appendix B |
| Service operator (Team 5) | Deploys the system on the server, runs backups, grants the administrator role. | 5.1, 5.2.1, 5.3.3, 5.8.1 |
| Course staff | Evaluates the design, its traceability to the SRS and the use of course concepts. | 1, 4, 6, Appendix A |

Note: SRS 2.3.3 lists the External Email Service as a user class. This SDD treats it as an external system behind the EmailSender port (5.8.1). The question was raised at the meeting of 10 November 2026 and remains open (6.3).

## 4.2 Design Concerns

Each concern is a question that the design must answer. The last column names the sections that answer it.

| ID | Design concern | SRS basis | Addressed in |
| :---- | :---- | :---- | :---- |
| DC-01 | Eligibility. How does the system admit only holders of a verified .kaist.ac.kr address, with one account per address? | FR-AUTH-01-06; BR-01, BR-02; SRS 2.5 | 5.5.2, 5.6.1, 5.7.3 |
| DC-02 | Authorization. How are student and administrator privileges separated, and how are owner-only and participant-only actions enforced on the server? | FR-AUTH-07; FR-LIST-07; FR-REQ-07; FR-MOD-07; NFR-SEC-03; BR-03, BR-07, BR-10 | 5.5.2, 5.7.2 |
| DC-03 | State consistency. How do listing, request, transaction and arrangement states change together so that a listing has at most one active reservation? | FR-TRANS-01-07; FR-REQ-05-06; BR-04, BR-05, BR-09 | 5.5.1, 5.7.3 |
| DC-04 | Privacy. How does the system keep email addresses, phone numbers and meeting locations away from users who are not entitled to see them? | FR-MSG-05; FR-EX-06; NFR-SAFE-01; NFR-SEC-04; SRS 6.3 | 5.1.1, 5.4.1, 5.7.2 |
| DC-05 | Credential protection. How are passwords, verification codes and tokens stored and transmitted? | NFR-SEC-01, NFR-SEC-02 | 5.1.1, 5.3.3, 5.5.2, 5.8.2 |
| DC-06 | Messaging and notification. How are messages delivered and how do users learn about new messages and arrangement changes? | FR-MSG-01-04; FR-EX-04 | 5.4.2, 5.4.5, 5.6.3, 5.8.1 |
| DC-07 | Durability. How does the system avoid losing or duplicating a submitted listing, request or confirmed arrangement? | NFR-QUAL-04, NFR-QUAL-05 | 5.3.3, 5.7.3 |
| DC-08 | Moderation and safety. How are reports recorded and resolved, and how are restrictions applied? | FR-MOD-01-07; NFR-SAFE-02, NFR-SAFE-03 | 5.4.2, 5.5.1, 5.7.2 |
| DC-09 | Performance. How do search results and listing details reach the user within two seconds for 95% of requests? | NFR-PERF-01, NFR-PERF-02; TBD-01 | 5.4.1, 5.4.3 |
| DC-10 | Usability. How do the screens work on desktop, tablet and mobile browsers, show states clearly and explain errors? | SRS 2.4, 3.1; NFR-QUAL-01-03 | 5.4.1, 5.4.3, 5.4.4 |
| DC-11 | Replaceable external services. How is email delivery separated from the exchange model? | NFR-QUAL-06; SRS 3.3.1 | 5.8.1 |
| DC-12 | Availability and operation. How is the service kept running and recovered on a single server? | NFR-QUAL-07; TBD-05 | 5.2.1, 5.7.1, 5.8.1 |
| DC-13 | Open requirements. How does the design proceed where the SRS is undecided? | TBD-01-07 | 6.3, Appendix A.3 |

## 4.3 Selected Viewpoints

The SDD adopts eight viewpoints from IEEE Std 1016-2009. Each one has a view in Chapter 5.

| Viewpoint | Design concerns addressed | Design language | Section |
| :---- | :---- | :---- | :---- |
| Context | System boundary, users, external email service, trust boundaries, technology stack (DC-04, DC-05) | Context diagram, tables | 5.1 |
| Composition | Deployment units, backend and client modules, mapping to requirements (DC-11, DC-12) | Component diagram, tables | 5.2 |
| Information | Entities, audit, versioning, retention (DC-03, DC-07) | ERD, entity tables | 5.3 |
| Interface | REST conventions, error model, endpoints, screens, design system, push and polling (DC-06, DC-09, DC-10) | OpenAPI 3.1, route tables, screen designs | 5.4 |
| State dynamics | Listing, request, transaction, arrangement, report, account and session states (DC-02, DC-03) | State transition tables, UML state diagrams | 5.5 |
| Interaction | Registration, listing publication, reservation, completion and review (DC-01, DC-06) | UML sequence diagrams | 5.6 |
| Algorithm | Availability of actions, eligible operator, idempotency, concurrency, deadlines (DC-02, DC-03, DC-07) | Rules and invariants | 5.7 |
| Dependency | Module dependencies, background jobs, external libraries (DC-11, DC-12) | Dependency rules, tables | 5.8 |

# 5 Design Viewpoints and Views

## 5.1 Context

### 5.1.1 System Context and Trust Boundaries

Figure 5.1 shows Karketplace, its users and the external email service. Karketplace has no other external software interface (SRS 3.3). It does not connect to KAIST single sign-on, a payment provider or a delivery service.

[Figure 5.1 System context and trust boundaries - diagram to be added]

#### External entities

| Entity | Type | Interaction with Karketplace |
| :---- | :---- | :---- |
| Student | User | Uses every student function through a browser after email verification and login. |
| Administrator | User | Uses the same client. Moderation routes and APIs are available only to accounts with the ADMIN role. |
| Unauthenticated visitor | User | Can reach only the landing page and the registration, email verification, login and password reset pages (SRS FR-AUTH-11). |
| Email service (Resend) | External system | Receives delivery requests from the server for verification codes and supported notifications. |
| Student mailbox (.kaist.ac.kr) | External system | Receives the email. Karketplace has no connection to it. |
| Service operator | Team 5 | Deploys and backs up the system and grants the administrator role with a management command. |

#### Communication paths

| From | To | Protocol | Content |
| :---- | :---- | :---- | :---- |
| Browser | proxy (one origin) | HTTPS | All traffic goes to one origin. `/api/*` and `/ws` are routed to the API, everything else to the web app (Caddy in compose, Traefik Ingress in k3s). |
| Browser | web (SvelteKit) | HTTPS | The page shell. No private data is rendered on the server. |
| Browser | api (NestJS) | HTTPS | REST under /api/v1. Photograph upload uses multipart/form-data. Messages are sent with POST /conversations/{id}/messages. |
| api | Browser | WSS at /ws | Server-to-client events that carry ids only; the browser refetches through REST. |
| api | PostgreSQL | Private network | All business records through Prisma. |
| api | Valkey | Private network | Verification and reset codes, WebSocket fan-out (Pub/Sub), restriction cache, revoked tokens, rate limits, job locks. |
| api | RustFS | Private network, S3 API | Listing photographs. The browser receives images only through GET /images/{id}. |
| api | Email service | HTTPS | Recipient address and message content of account emails (SRS 3.4). |
| Email service | Student mailbox | Email | Outside the system. An accepted delivery request does not prove receipt. |

#### Trust boundaries

| ID | Boundary | Rule enforced at the boundary | SRS basis |
| :---- | :---- | :---- | :---- |
| TB-1 | Internet to server | All client traffic uses TLS. The server treats every request field as untrusted input and validates it. | NFR-SEC-02; SRS 3.4 |
| TB-2 | Unauthenticated to authenticated | Protected pages, REST calls and the WebSocket connection require a valid access token in the cookie. The server also checks that the token is not revoked. | FR-AUTH-07, FR-AUTH-08; NFR-SEC-01 |
| TB-3 | Student to administrator | The server reads the role from the account record. A role or owner value sent by the client is ignored. | FR-MOD-07; NFR-SEC-03; BR-07 |
| TB-4 | Other students to owner or participant | Editing a listing or request requires ownership. Messages, arrangements and the meeting location are returned only to the two participants. | FR-LIST-07; FR-REQ-07; FR-EX-06; NFR-SAFE-01; BR-03 |
| TB-5 | Application to data stores | PostgreSQL, Valkey and RustFS accept connections only from inside the cluster network. No browser reaches them directly. | NFR-SEC-01; SRS 3.3.2 |
| TB-6 | System to email service | The server sends only the recipient address and the message. Passwords, tokens and private conversation content are not included. Delivery failure does not roll back a transaction. | NFR-QUAL-06; NFR-SEC-01 |

User summaries in ordinary responses contain only the identifier and display name. An email address is returned only to its owner (FR-MSG-05, NFR-SEC-04). Payment and the physical transfer happen outside every boundary above, and the client shows a notice to that effect near the exchange controls (BR-08; SRS 2.6).

### 5.1.2 Technology Stack

#### Server, Database and Storage

| Concern | Choice | Version in use |
| :---- | :---- | :---- |
| Runtime | Node.js | 26 |
| Web app | SvelteKit with Svelte, adapter-node; user interface only | SvelteKit 3, Svelte 5 |
| API | NestJS: REST, WebSocket gateway and scheduled jobs in one process | 12 |
| Shared contract | `packages/contracts`: domain types, route table, Valibot request schemas, error codes, socket events | workspace package |
| Database | PostgreSQL with Prisma (driver adapter `pg`) | Postgres 18.7, Prisma 7.10 |
| Codes, Pub/Sub, caches | Valkey (append-only persistence) | 9.1 |
| Object storage | RustFS over the S3 API | 1.0 |
| Email | Resend behind the EmailSender port; a logging adapter is the default until a sending domain exists | - |
| Containers | Docker-format images; `compose.yaml` for one machine; Kustomize manifests for single-node k3s | - |

#### Client

#### Client responsibilities

| Area | Client design |
| :---- | :---- |
| Application | SvelteKit with Svelte and TypeScript, one responsive browser client. The API is the separate NestJS app (5.2.1). |
| Rendering | The server renders the page shell only. All reads run in the browser through TanStack Svelte Query, so no private data is rendered on the server. |
| Presentation | Tailwind CSS with reusable controls based on Bits UI and selected shadcn-svelte components. Section 5.4.4 owns visual tokens and screen designs. |
| Validation | Use Valibot for shared input schemas where suitable. The server repeats validation and enforces domain rules. |
| Data access | Typed REST requests over the route table in packages/contracts. WebSocket events only say what changed, and the browser refetches. |
| Browser support | Support desktop, tablet, and mobile layouts in the SRS browser set. Treat installation and push as optional enhancements. |

Server modules manage PostgreSQL, Valkey, RustFS, Resend, and JWE processing. The client accesses these services through the application API.

Traceability: SRS Sections 2.4, 3.1-3.4, 6.2; NFR-PERF-01/02; NFR-SEC-01/02; NFR-QUAL-01/06.

Settled in v1.1: all request schemas are shared in packages/contracts and run by the API; the web forms use the shared limits and show the API's field errors.

## 5.2 Composition

### 5.2.1 Deployment Units and Backend Modules

Deployment units

| Unit | Kind | Responsibility |
| :---- | :---- | :---- |
| web | Deployment | SvelteKit server for the user interface. Holds no private data. |
| api | Deployment | NestJS: REST under /api/v1, the /ws gateway, five scheduled jobs and notification dispatch. Database migrations run in an init container before it starts. |
| postgres | StatefulSet | PostgreSQL. |
| valkey | Deployment with a volume | Valkey with append-only persistence, so the token blacklist survives a restart. |
| rustfs | StatefulSet | Image object storage. |
| proxy | Ingress (k3s) / Caddy (compose) | One origin for the browser. |

postgres, valkey and rustfs have no published port and only ClusterIP Services. Periodic work runs inside the API under a Valkey lock instead of CronJobs, so several replicas never run the same job (5.8.1). Backups are a documented manual step in version 1 (6.3).

Backend modules

AuthModule, UsersModule, ListingsModule, ImagesModule, RequestsModule, ConversationsModule, RealtimeModule, ExchangeModule, ReviewsModule, ModerationModule, NotificationsModule, JobsModule and HealthModule. Every feature module has the same layers: controller, application service, domain policy (pure transition tables and rules), repository port and Prisma adapter.

### 5.2.2 Client Modules

Routes compose feature modules. Feature modules own user workflows and call the API adapter. Shared controls render data and emit user intentions. Authentication and transport code do not import screen components.

| Module | Responsibility | SRS requirements |
| :---- | :---- | :---- |
| Application shell | Navigation, responsive layout, route loading, access-aware menus, and shared page states. | 3.1; 2.4; NFR-QUAL-01/03 |
| Account and session | Registration, email verification, login, logout, and current session or restriction display. | FR-AUTH-01-08; BR-01/02/10 |
| Listing discovery | Listing cards, keyword search, filters, sorting, empty results, and detail pages. | FR-DISC-01-06 |
| Listing editor | Create, edit, remove, attach photographs, and show owner actions allowed by the server. | FR-LIST-01-08; BR-03 |
| Item requests | Create and view requests, respond to active requests, and let owners mark them Fulfilled or Canceled. | FR-REQ-01-07; BR-09 |
| Conversations | Open a listing or request conversation, send text, and reconcile pending messages with server acknowledgements. | FR-MSG-01-06 |
| Exchange and history | Proposals, participant decisions, reservation status, completion, and participant transaction records. | FR-EX-01-06; FR-TRANS-01-07 |
| Reviews | Eligible transaction review form, rating, optional feedback, and duplicate-review feedback. | FR-REV-01-04 |
| Reports and moderation | Report listing, request, or user; show administrator review and resolution actions. | FR-MOD-01-07 |
| Notifications | In-app notifications, agreed email preferences if supported, optional push, and safe destination links. | FR-MSG-04; FR-EX-04; 3.3.1 |
| API and errors | Typed requests, field errors, operation status, request cancellation, and safe error messages. | NFR-QUAL-03/04/05; NFR-SEC-01/04 |

#### State ownership

Keep search criteria in the URL, unsaved fields in the active editor, and private loaded records in the current session and route context. Create private SSR state per request. Replace private state after account changes and ignore late responses from an earlier session or route.

The server owns eligibility, ownership, participant membership, administrator authority, reservation exclusivity, and completion. A hidden or disabled control improves navigation; it does not authorize an operation.

Settled in v1.1: a request response is a conversation and its first message with no transaction (FR-REQ-04); the REST and WebSocket contracts are those of 5.4.2.

### 5.2.3 Module-to-Requirement Mapping

| Module | Requirements |
| :---- | :---- |
| AuthModule | FR-AUTH-01-11; NFR-SEC-01-03; BR-01, BR-02 |
| UsersModule | GET /me; restriction policy for every module (BR-10); admin:grant (TBD-06) |
| ListingsModule | FR-LIST-01-08, FR-LIST-10, FR-DISC-01-06; NFR-PERF-01-02, NFR-SEC-04, NFR-QUAL-01-02, NFR-QUAL-04; BR-03, BR-05 |
| ImagesModule | FR-LIST-02, FR-LIST-09; photograph upload, re-encoding and access |
| RequestsModule | FR-REQ-01-09; NFR-QUAL-02, NFR-QUAL-04; BR-03, BR-09 |
| ConversationsModule | FR-MSG-01-03, FR-MSG-05-06; NFR-SEC-04; BR-10 |
| RealtimeModule | FR-MSG-04 and FR-EX-04 (live delivery); NFR-SEC-02 |
| ExchangeModule | FR-EX-01-03, FR-EX-05-06, FR-TRANS-01-08; NFR-SAFE-01, NFR-QUAL-02, NFR-QUAL-05; BR-04, BR-05, BR-08 |
| ReviewsModule | FR-REV-01-06; BR-06 |
| ModerationModule | FR-MOD-01-07; NFR-SAFE-03, NFR-SEC-03; BR-03, BR-07, BR-10 |
| NotificationsModule | FR-MSG-04, FR-EX-04; NFR-QUAL-06 |
| JobsModule, HealthModule | FR-REQ-08, FR-TRANS-08 (schedules); NFR-QUAL-07 |

## 5.3 Information

### 5.3.1 Entity-Relationship Model

![][image1]

### 5.3.2 Entity Specifications

Every entity uses a UUID4 primary key. Times are stored as UTC timestamptz. Column names follow Prisma's default camelCase; every entity also has createdAt and most have updatedAt.

| Entity | Fields |
| :---- | :---- |
| User | email, passwordHash, displayName, role, status (PENDING, ACTIVE), verifiedAt, tokenVersion |
| Listing | ownerId, title, category, description, condition, exchangeType, price, sortPrice, status, version, completedExternally, completedAt, removedAt |
| ListingImage | listingId (null until used), uploaderId, objectKey, mimeType (image/webp), sizeBytes, width, height, alt, position, attachedAt, detachedAt |
| ItemRequest (v1.1) | ACTIVE to FULFILLED or CANCELED by the requester; ACTIVE to CANCELED by the system once the deadline day has passed (closeReason EXPIRED, FR-REQ-08); any state but REMOVED to REMOVED by the requester or an administrator. Requests have no transactions, and closing one makes its conversations read-only. |
| ItemRequest (v1.0, superseded) | requesterId, title (optional), description, category, maxPrice, desiredCondition, deadline (date, Korea time), status, closeReason, closedAt |
| Conversation | listingId or requestId, ownerId, counterpartId, lastSeq, lastMessageAt |
| ConversationParticipant | conversationId, userId, lastReadSeq, lastReadAt |
| Message | conversationId, senderId (null for system messages), optional actorId for participant-initiated system notices, body, seq, clientMessageId; unique (conversationId, seq) and (conversationId, clientMessageId) |
| Transaction (v1.1) | As below, and also canceled by the system when another conversation's proposal reserves the listing, when the owner completes the listing externally, when the proposer withdraws a first proposal, and when the exchange is overdue (FR-TRANS-08). A transaction belongs to a listing conversation only. |
| Transaction (v1.0) | conversationId, listingId, providerId, receiverId, status, version, providerConfirmedAt, receiverConfirmedAt, agreedAt, completedAt, canceledAt, canceledById, cancelReason |
| ExchangeArrangement | transactionId, proposedBy, scheduledAt, location, note, status, supersedesId, decidedAt |
| Review | transactionId, reviewerId, revieweeId, revieweeRole (SELLER, BUYER), rating, comment, deletedAt |
| Report | reporterId, targetType, targetListingId, targetRequestId, targetUserId, targetOwnerId, reason, details, status, resolvedBy, resolvedAt, resolutionNote |
| ModerationAction | reportId, type, adminId, note, restrictionId |
| UserRestriction | userId, scope, reason, startsAt, endsAt, createdBy, revokedAt, revokedById, reportId |
| Notification | recipientId, type, title, body, href, resourceId, readAt |
| NotificationPreference | userId, webPush |
| AuditLog | actorId (null for jobs), action, targetType, targetId, requestId, metadata, occurredAt |

Allowed values: category is one of ELECTRONICS, BOOKS, FURNITURE, STATIONERY, DORM_ESSENTIALS, OTHER; condition is one of NEW, LIKE_NEW, USED (shown as Unused, Almost new, Used; SRS FR-LIST-10). Price is whole won, 1 to 10,000,000, and null for a Giveaway. A review comment has at most 30 characters (SRS FR-REV-02).

Verification and password reset codes and revoked tokens are not database entities; they live in Valkey with an expiry. Keyword search uses the pg_trgm extension with trigram indexes on listing title and description.

### 5.3.3 Audit, Versioning and Retention

Audit: login, email verification, password reset, token revocation, role grant, reservation, completion, External Completion, transaction cancellation, content removal, restriction changes and report resolution are recorded in AuditLog. The access log is a log line per request (method, path without query, status, time, request id). Passwords, codes, tokens, cookies, message bodies and meeting places are never logged.

Versioning: Listing and Transaction keep a version that starts at 1 and grows on every change, and responses carry it as an ETag. A listing edit is conditional on the client's version (If-Match). Exchange, request, report and restriction writes lock the rows they change (SELECT ... FOR UPDATE) and re-check state; the partial unique index on AGREED transactions is the last guard.

Retention in version 1:

| Data | Kept |
| :---- | :---- |
| Verification and reset codes | 10 minutes (Valkey TTL) |
| Revoked tokens | Until the token would expire (Valkey TTL) |
| Deleted reviews | 7 days, then purged (SRS FR-REV-06) |
| Unused or detached uploads | 24 hours, then deleted |
| Audit log, content, messages, notifications | Not purged in version 1; SRS TBD-03 is still open (6.3) |

## 5.4 Interface

### 5.4.1 REST API Conventions and Error Model

#### REST API Conventions

The base path is /api/v1. JSON requests and responses use camelCase. Image upload uses multipart/form-data.

Resource names are plural. GET reads, POST creates or issues a business command, PATCH partially updates, and DELETE performs a logical delete.

A success response is {data: ...} for one item and {data: [...], page: {nextCursor: ...}} for a list. 201 means created, 200 means read or changed, and 204 means success without a body.

Lists use cursor and limit, with a default of 20 and a maximum of 100 items. The id is appended to the sort key so that the order is stable.

Search parameters are q, category, condition, exchangeType, minPrice, maxPrice and sort. sort is one of newest, priceAsc and priceDesc.

UUIDs are passed as strings, times as ISO 8601 UTC strings (yyyy-mm-ddThh:mm:ssZ), and enums in UPPER_SNAKE_CASE. Owner and actor IDs are taken from the authentication context.

A user summary in an ordinary response contains only id and displayName. An email address is returned only to its owner, and a meeting location only to the participants of that transaction.

Listing and Transaction responses include version and an ETag. Only PATCH /listings/{id} requires If-Match; exchange commands are serialized by row locks.

System message responses retain a null senderId. Meeting proposal and withdrawal notices may also carry actorId, obtained from the authenticated participant who performed the command. The client uses actorId to align these notices with that participant and renders system notice bodies in semibold. Historical notices are backfilled only when a matching arrangement, participant name and nearby event time can be identified; otherwise they remain unattributed.

A message send carries an optional clientMessageId; a repeat with the same id returns the stored message (5.7.3). Unsafe methods whose Origin is not the app origin are refused, which with the SameSite=Lax cookie is the CSRF protection. Authentication, authorization and input validation are performed by the server on every request.

Every failure answers { error: { code, message, fieldErrors?, retryAfter?, requestId? } } with one status per code: VALIDATION, INVALID_CODE, EXPIRED_CODE 400; UNAUTHENTICATED, INVALID_CREDENTIALS 401; FORBIDDEN, RESTRICTED, UNVERIFIED 403; NOT_FOUND 404; CONFLICT, DUPLICATE_EMAIL 409; RATE_LIMITED 429 with Retry-After; STORAGE_FULL 507; UNKNOWN 500. Every response carries X-Request-Id. A malformed id answers 404.

#### Error Model (Client Presentation)

#### Error presentation in the client

The API adapter converts an HTTP failure or transport failure into a client operation result. The client uses a stable server code, agreed field issues, HTTP status, and request identifier where supplied. The backend owns the final JSON envelope and HTTP status assignments. The client displays failures as follows.

| Failure class | User feedback and recovery |
| :---- | :---- |
| Validation | Show a form summary and a message beside each known field. Preserve input and focus the first invalid field. Do not publish incomplete records. |
| Invalid or expired code | Explain the verification failure. Keep the account unverified and offer a new code, subject to the server resend limit. |
| Duplicate email | Reject registration and explain that the address is already registered, as required by the SRS. Offer the existing login route. |
| Authentication required | End the local authenticated view when the server confirms expiry or revocation. Send the user to login with a validated same-origin return path. |
| Permission or restriction | Explain that the action is unavailable, refresh current capabilities, and remove blocked controls. A restriction does not always end the session. |
| Missing or removed resource | Show a safe unavailable page or inline state. Offer navigation back to the list. Do not expose another user's private resource metadata. |
| Conflict or changed state | Reload the authoritative record and version. Keep unsaved fields for review. Do not automatically overwrite another change or repeat a reservation. |
| Rate limit | Explain when another attempt is permitted using the server retry information. Suspend automatic retries for that period. |
| Network failure or timeout | Distinguish a failed read from an unconfirmed write. Retain input. Reconcile a write through its operation identifier or a read before resending. |
| Unexpected failure | Show a safe generic explanation and retry guidance. Include a non-sensitive request identifier when available; keep raw response bodies and stack traces out of the UI. |

#### Operation results

Use idle, submitting, confirmed, failed, and outcome-unknown as local operation states. Only an authoritative success response or reconciliation marks a mutation confirmed. A transport timeout does not prove that the server rejected the mutation.

Disable repeated submission while a write is pending. When the agreed API supports an idempotency key, reuse the same key and payload for the same attempt. Use a new key only for a new user intention. Backend Section 5.7.3 defines the persistence and expiry rules.

Traceability: FR-AUTH-02/05/06; FR-LIST-08; FR-MSG-06; FR-TRANS-07; NFR-QUAL-03/04/05; BR-03/04/10.

Settled in v1.1: the error envelope and codes are those of 5.4.1; message sends are deduplicated by clientMessageId. This section defines the display and recovery behavior of the screens.

### 5.4.2 Endpoint Summary

All paths are relative to /api/v1. The route table, request schemas and error codes of every route live in packages/contracts.

| Area | Method and path | Function |
| :---- | :---- | :---- |
| Authentication | POST /auth/{register, verify-email, resend-code, login, logout, request-password-reset, reset-password}; GET /me | Account creation with name and password, verification, session, password reset (FR-AUTH-09, FR-AUTH-10) |
| Evaluation signup | POST /auth/evaluation-registration; POST /auth/evaluation-password-reset | With `PUBLIC_EVALUATION_SIGNUP` enabled, accept the normal signup fields and return the code for a separate evaluation identity. Confirm the code through `POST /auth/verify-email` and sign in with the entered KAIST address and password. A forgotten password: the evaluation reset takes that KAIST address and returns a reset code for the evaluation identity, confirmed through `POST /auth/reset-password`; addresses with an ordinary account get no code there (FR-AUTH-10). |
| Images | POST /uploads/images; GET /images/{id} | Upload one photograph (re-encoded to WebP); authorized image read |
| Listings | GET, POST /listings; GET, PATCH, DELETE /listings/{id}; POST /listings/{id}/complete-external | Search, create, detail, edit, remove, External Completion |
| Item requests | GET, POST /requests; GET, PATCH, DELETE /requests/{id}; POST /requests/{id}/{responses, fulfill, cancel} | Board with q, category, desiredCondition and sort (FR-REQ-09); response opens a conversation |
| Conversations | GET, POST /conversations; GET /conversations/{id}; POST /conversations/{id}/messages; PUT /conversations/{id}/read | List, open, read with messages and lock, send (with clientMessageId), read marker |
| Exchange | POST /conversations/{id}/proposals; POST /arrangements/{id}/{accept, reject, withdraw}; GET /transactions/{id}; POST /transactions/{id}/cancel; PUT /transactions/{id}/completion-confirmations/me | Propose or change, decide, withdraw, detail, cancel, confirm completion |
| Activity | GET /me/activity | Own listings, requests and transaction summaries |
| Reviews and profiles | POST /transactions/{id}/reviews; DELETE /reviews/{id}; GET /users/{id}; GET /users/{id}/reviews | Write, delete (soft), public profile with seller and buyer averages (FR-REV-05, FR-REV-06) |
| Reports | POST /reports; GET /admin/reports; GET /admin/reports/{id} | Report; administrator queue and detail |
| Moderation | POST /admin/reports/{id}/{remove-content, restrictions, resolve}; POST /admin/reports/{reportId}/restrictions/{restrictionId}/lift | Separate actions on an open report; restriction for a number of days or permanent |
| Notifications | GET /notifications; PUT /notifications/{id}/read; POST /notifications/read-all; GET, PUT /me/notification-preferences; GET /me/unread-counts | Inbox, read state, Web Push preference, counters |
| Health | GET /health | Postgres, Valkey and RustFS reachability |

WebSocket: /ws is server-to-client only. Its ten event types carry ids only (message.created, notification.created, unread.changed, conversation.updated, transaction.updated, listing.updated, request.updated, report.updated, account.updated, session.revoked); the browser refetches through REST, which re-checks access. The cookie and the Origin are checked at the handshake; any frame from the browser closes the socket with 1008; the server pings every 30 seconds and closes the socket when its token expires. After a reconnect the browser refetches what is on screen.

### 5.4.3 Screen Structure and Routing

| Screen ID | Screen name | Main contents and functions | Access condition | Main navigation |
| :---- | :---- | :---- | :---- | :---- |
| SCR-A01 | Registration | KAIST email input, request a verification code, duplicate-email error message | Unregistered new user | On successful code delivery: SCR-A02 |
| SCR-A02 | Email verification | Code input, code resend, invalid or expired code message | User whose registration is being verified | On successful verification: SCR-A03 |
| SCR-A03 | Login | Credential input, authentication failure message | Unauthenticated user | Registered user: SCR-L01 / unregistered user: SCR-A01 |
| SCR-L01 | Listing list | Listing cards, search, filters by category, condition, exchange type and price, sort by newest and price, entry to listing creation | Verified student | Select a card: SCR-L02 / create a listing: SCR-L03 |
| SCR-L02 | Listing detail | Photographs, title, description, condition, Sale or Giveaway, price, availability, entry to edit and report | Verified student | [Owner] edit listing: SCR-L04 [Other student] contact: SCR-C02 [Report]: report dialog |
| SCR-L03 | Listing creation | Required field input, Sale or Giveaway selection, photograph upload, missing-field message | Verified student | On successful publication: SCR-L01 |
| SCR-L04 | Listing edit | View and edit the owner's existing listing; save; delete | Owner of the listing | On save: SCR-L02 of the listing; on delete: SCR-L01 |
| SCR-R01 | Request list | List of Active item requests, entry to request creation | Verified student | Select a card: SCR-R02 / create a request: SCR-R03 |
| SCR-R02 | Request detail | Title, photographs, condition, maximum price, desired condition, deadline, request status, entry to conversation | Verified student | [Owner] edit request: SCR-R04 [Other student] contact: SCR-C02 [Report]: report dialog |
| SCR-R03 | Request creation | Request field input | Verified student | On successful publication: SCR-R01 |
| SCR-R04 | Request edit | View, edit and save the owner's existing request | Owner of the request | On save: SCR-R02 of the request; on delete: SCR-R01 |
| SCR-C01 | Conversation list | List of conversations the user takes part in, with the related listing or request | Verified student | Select a conversation card: SCR-C02 of that conversation |
| SCR-C02 | Conversations | Text messages, related post, meeting time and location, accept, reject, change or cancel a proposal | Participant of the conversation | Select the post: SCR-L02 or SCR-R02; Select the transaction: SCR-M02 |
| SCR-M01 | My activity | The user's own Sale, Giveaway and request posts; transaction history | The verified student themselves | Select a post: its detail screen Select a transaction: SCR-M02 |
| SCR-M02 | Transaction detail | Photographs, title, description, condition, Sale or Giveaway, price, transaction status | Participant of the transaction | Completed transaction: SCR-M03 Go to the related conversation: SCR-C02 |
| SCR-M03 | Review form | Rating, written feedback, transaction information, reviewee information, save | Participant of the transaction | On review submission: SCR-M02 |
| SCR-D01 | Report list | List of submitted reports with target and processing status | Administrator | Select a report: SCR-D02 |
| SCR-D02 | Report detail | Report reason, target review, content removal, account restriction, mark Resolved | Administrator | On resolution: SCR-D01 |

| Screen ID | Screen name | Route | Related requirements |
| :---- | :---- | :---- | :---- |
| SCR-A01 | Registration | /signup | FR-AUTH-01~03 |
| SCR-A02 | Email verification | /verify-email | FR-AUTH-04~06 |
| SCR-A03 | Login | /login | FR-AUTH-07~08 |
| SCR-L01 | Listing list | /listings | FR-DISC-01~06 |
| SCR-L02 | Listing detail | /listings/:itemId | FR-DISC-05~06, FR-LIST-05, FR-MSG-01, FR-MOD-01 |
| SCR-L03 | Listing creation | /listings/new | FR-LIST-01~04, FR-LIST-08 |
| SCR-L04 | Listing edit | /listings/:itemId/edit | FR-LIST-05, FR-LIST-07 |
| SCR-R01 | Request list | /requests | FR-REQ-01, FR-REQ-03 |
| SCR-R02 | Request detail | /requests/:requestId | FR-REQ-02, FR-REQ-04~07, FR-MOD-01 |
| SCR-R03 | Request creation | /requests/new | FR-REQ-01~02 |
| SCR-R04 | Request edit | /requests/:requestId/edit | FR-REQ-07 |
| SCR-C01 | Conversation list | /conversations | FR-MSG-01~03 |
| SCR-C02 | Conversations | /conversations/:conversationId | FR-MSG-01~06, FR-EX-01~06 |
| SCR-M01 | My activity | /me/activity | FR-LIST-05, FR-REQ-05, FR-TRANS-06 |
| SCR-M02 | Transaction detail | /transactions/:transactionId | FR-TRANS-01~07, FR-REV-01~04 |
| SCR-M03 | Review form | /transactions/:transactionId/review | FR-REV-01~04 |
| SCR-D01 | Report list | /admin/reports | FR-MOD-03, FR-MOD-07 |
| SCR-D02 | Report detail | /admin/reports/:reportId | FR-MOD-04~07 |

The client uses the following routes. The server checks access during protected loads and mutations. Section 5.4.2 and Appendix B define the REST endpoints.

| Route | Screen and access | Requirements |
| :---- | :---- | :---- |
| /signup | SCR-A01 Sign up. Eligible KAIST email registration and duplicate-address feedback. | FR-AUTH-01~03 |
| /verify-email | SCR-A02 Email verification. Code entry, resend, and invalid or expired code feedback. | FR-AUTH-04~06 |
| /login | SCR-A03 Login. Email and password login; continue to listings or registration. | FR-AUTH-07~08 |
| /listings | SCR-L01 Listings. Search, filters, sorting, and new-listing entry for verified students. | FR-DISC-01~06 |
| /listings/:itemId | SCR-L02 Listing detail. Item information and availability, owner edit, contact, and report actions. | FR-DISC-05~06, FR-LIST-05, FR-MSG-01, FR-MOD-01 |
| /listings/new | SCR-L03 New listing. Verified students create Sale or Giveaway listings with photographs. | FR-LIST-01~04, FR-LIST-08 |
| /listings/:itemId/edit | SCR-L04 Edit listing. The owner edits or removes the listing; the server checks ownership. | FR-LIST-05, FR-LIST-07 |
| /requests | SCR-R01 Requests. Active item requests and a new-request entry for verified students. | FR-REQ-01, FR-REQ-03 |
| /requests/:requestId | SCR-R02 Request detail. Request information, response and report actions, and owner fulfillment or cancellation. | FR-REQ-02, FR-REQ-04~07, FR-MOD-01 |
| /requests/new | SCR-R03 New request. Description and optional category, maximum price, desired condition, and deadline. | FR-REQ-01~02 |
| /requests/:requestId/edit | SCR-R04 Edit request. The owner edits or removes the request; the server checks ownership. | FR-REQ-07 |
| /conversations | SCR-C01 Conversations. Conversation list for the current participant. | FR-MSG-01~03 |
| /conversations/:conversationId | SCR-C02 Conversation. Participant messages and private exchange proposals, decisions, changes, and cancellation. | FR-MSG-01~06, FR-EX-01~06 |
| /me/activity | SCR-M01 My activity. The current user's listings, requests, and transaction history. | FR-LIST-05, FR-REQ-05, FR-TRANS-06 |
| /transactions/:transactionId | SCR-M02 Transaction detail. Participants view the current arrangement and transaction state and confirm completion. | FR-TRANS-01~07, FR-REV-01~04 |
| /transactions/:transactionId/review | SCR-M03 Review form. Rating and optional feedback for the counterpart; completed-transaction participants who have not reviewed may submit. | FR-REV-01~04 |
| /admin/reports | SCR-D01 Reports. Authorized administrator report queue. | FR-MOD-03, FR-MOD-07 |
| /admin/reports/:reportId | SCR-D02 Report detail. Administrators review the target, remove content or restrict an account, and resolve with or without further action. | FR-MOD-04~07 |

A report form is a reusable dialog or section on a listing, request, conversation participant, or transaction counterpart. The form sends the target type, target identifier, reason, and optional details. The server validates target access and administrator permissions.

Each screen defines loading, ready, empty where applicable, unavailable or forbidden, and retryable failure states. A page load failure uses the route error screen; a recoverable form failure stays with the form.

#### Screen Behavior and Navigation

#### Discovery and editors

Listing cards show the title, image, condition, applicable price, and availability before the student starts communication. Search supports keyword, category, condition, Sale or Giveaway, and applicable price bounds. Sorting supports newest, price ascending, and price descending. A filter change resets pagination.

Store the query, filters, sort order, and page position in URL parameters so reload, back navigation, and shared links restore the same query. Do not put email addresses, verification codes, authentication material, messages, or private meeting locations in the URL. Ignore a late result after a newer query begins.

The editor requires the listing fields and at least one photograph specified by FR-LIST-02. Sale requires a price. The browser lets users select existing device photographs and use supported camera capture. The server supplies or validates allowed formats, sizes, and count; these limits remain Q03. An upload failure preserves text and identifies the failed attachment.

#### Requests and transactions

Request cards distinguish Active from Fulfilled, Canceled, and Removed. Terminal requests do not appear in the active list and do not expose a new-response action. A requester can close only their own request. Responding uses the agreed request-response workflow; a new request response does not automatically create a reserved listing or completed transaction.

Listing badges use Available, Reserved, Completed, and Removed. Availability is represented by a text label and the permitted actions. Section 5.5.1 owns transaction and listing transition rules. The UI accepts only server-confirmed state. FR-LIST-06 also requires an owner action to mark a listing unavailable; Q01 must define its canonical transition. Do not invent an Unavailable enum or silently interpret that action as Reserved or Removed.

Private conversation and transaction screens display the current proposal, participant decision, meeting time and location, and the server-confirmed reservation or completion state. Display instants in the user's chosen or documented local time with a timezone indicator. The API defines the canonical timestamp format.

#### Safety and access

Show a short notice that payment and physical transfer occur outside Karketplace near exchange controls. Guide users to avoid sharing passwords, private addresses, or unnecessary contact information. Meeting locations are participant-only. Public listing and request views omit personal email and phone fields.

On a denied deep link, show an access explanation without rendering private data. Validate the return route before login redirection. Recheck access after a notification click. Preserve non-sensitive unsaved input during an in-session retry; discard private route data after logout or account replacement.

#### Performance objectives

Use server rendering for the first result or detail view, appropriately sized images, and lazy loading below the first viewport. Keep search criteria stable while a refresh runs. NFR-PERF-01 targets search results returned within two seconds for 95% of requests; NFR-PERF-02 targets listing details displayed within two seconds for 95% of requests, under normal conditions.

Traceability: FR-DISC-01-06; FR-LIST-02/04/08; FR-REQ-02-07; FR-EX-06; NFR-SAFE-01/02; NFR-SEC-04/05; NFR-QUAL-01/02; BR-05/08/09.

Settled in v1.1: guests see only the landing page (/) and the authentication pages, including /forgot-password and /reset-password (FR-AUTH-11). A listing takes 1 to 7 photographs, JPEG, PNG or WebP up to 10 MB each (FR-LIST-09). Category and condition values are those of 5.3.2. A request response opens a conversation and never a transaction (FR-REQ-04). Reviews use 1 to 5 stars and a comment of at most 30 characters, and show on the transaction and on the public profile /users/:userId (FR-REV-05). The request board has the same filter and sort bar as listings (FR-REQ-09). Added routes: /, /forgot-password, /reset-password, /notifications, /users/:userId.

### 5.4.4 Screen Design and Design System

The design system and screen designs are maintained in Figma [REF-14]. Mobile web screens come first; desktop layouts follow from the same components.

#### Design System

![][image2]

#### Screen Design

![][image3]![][image4]![][image5] 

![][image6]![][image7]![][image8]

![][image9]![][image10]![][image11]

### 5.4.5 PWA, Push and Polling

#### Required events and proposed channels

The recipient receives a new-message notification under FR-MSG-04. Both participants receive notification when a confirmed arrangement is created or changed under FR-EX-04. Section 3.3.1 assigns verification codes and supported account or message notifications to the external email service. The exact supported email event set remains Q04.

When a student responds to an active item request, notify the requester as shown in Appendix B.3 page 25. Q07 defines the response representation. If the response is a conversation message, one notification can satisfy both paths.

Proposed baseline. Persist notification records and expose an in-app inbox. Use the recorded Resend service for verification and agreed account or message email events. Online WebSocket events update the inbox and active conversation promptly. A disconnected user retrieves missed records on the next visit; a live event is not the only copy of a notification.

The browser reconciles events by stable record identifiers and then fetches authoritative records as needed. It opens one active connection per tab and closes subscriptions on navigation, logout, account replacement, or loss of access. The server checks the current account and conversation authorization during ongoing socket use.

#### Optional PWA and web push

PWA installation and browser push are optional proposed enhancements. The SRS does not require either. All mandatory workflows remain available in a normal browser without installation or notification permission.

If adopted, a service worker caches only versioned static application assets and a generic offline screen. Private API responses, messages, arrangement locations, verification data, and authenticated HTML are excluded from application-managed offline caches. Offline mode explains that writes require a connection; it does not queue reservations, completion, reviews, or messages for silent replay.

Ask for notification permission only after an explicit user action. Register a push subscription against the current account, handle unavailable or denied permission, and remove the server binding on logout or account replacement. Push payloads contain a minimal generic notice and an opaque record reference. Opening the destination requires a fresh authorization check.

#### Polling fallback

After connection failure, first try to reconnect with backoff. When live updates remain unavailable, poll only the visible active conversation or notification view. Fetch missed data from the last confirmed cursor or identifier. Do not create a second poll loop while a read or reconnect catch-up is pending.

Proposed initial values are a 10-second conversation interval, a 30-second inbox interval, a 10-second per-read timeout, and a five-minute automatic polling window. These values are tunable design choices. Pause when the tab is hidden or the network is offline. Stop after logout, access denial, route disposal, or the time budget. Respect server retry instructions and provide a manual refresh action.

After reconnection, reconcile persisted messages and arrangements before marking the view current. Unacknowledged messages remain visibly pending or failed until the server confirms persistence. Delivery of a socket event or push notice does not itself complete a domain operation.

Traceability: FR-MSG-02/04/06; FR-EX-03/04; NFR-QUAL-04/05/06; NFR-SEC-01/02/04. Backend Section 5.8.1 owns persistence, retry jobs, and email delivery handling.

Settled in v1.1 (SRS 3.3.1, FR-MSG-04): only account emails are sent; message and exchange events are in-app notifications with 13 types, and a Web Push preference is stored. KakaoTalk is not used. Real Web Push delivery is not built in version 1 (6.3). PWA and Web Push are additional proposals, not SRS requirements. The polling interval, timeout and automatic stop time in this section are adjustable proposed values.

## 5.5 State Dynamics

### 5.5.1 Transaction and Asset States

| Entity | State transitions and conditions |
| :---- | :---- |
| Listing | AVAILABLE → RESERVED: the other party accepts the exchange proposal. RESERVED → COMPLETED: both parties confirm completion. RESERVED → AVAILABLE: the transaction is canceled. AVAILABLE, RESERVED or COMPLETED → REMOVED: removal by the owner or an authorized administrator. |
| Listing external completion | AVAILABLE → COMPLETED: the owner marks an external exchange as completed when no active transaction exists. No internal completed transaction and no review right are created. |
| ItemRequest | ACTIVE → FULFILLED: the linked transaction completes, or the owner marks the request fulfilled when no active transaction exists. ACTIVE → CANCELED: the owner cancels. Any state → REMOVED: removal by the owner or an authorized administrator. |
| Transaction | PROPOSED → AGREED: the other party accepts the proposal. AGREED → COMPLETED: both parties confirm completion. PROPOSED or AGREED → CANCELED: a participant cancels, or the source post is removed or closed. Rejecting the first proposal yields CANCELED. |
| ExchangeArrangement | PROPOSED → ACCEPTED or REJECTED. When a new proposal is accepted, the previous ACCEPTED one becomes SUPERSEDED. When the transaction is canceled, pending proposals and arrangements become CANCELED. |
| Report | OPEN → RESOLVED: closed after the administrator records an action or a reason for taking no action. |

While a change is proposed, the existing agreement stays in force and is replaced only when the other party accepts. A rejection keeps the existing agreement. No arrangement change is allowed after completion is confirmed. Source removal, transaction cancellation and reservation release are handled in one database transaction. A listing that is already REMOVED is not returned to AVAILABLE when its transaction is canceled.

An item request stays ACTIVE after an exchange is agreed but allows only one active transaction. When a request-based transaction completes, the request becomes FULFILLED and the remaining PROPOSED transactions are canceled. Reserving a listing likewise cancels the competing PROPOSED transactions. A COMPLETED transaction is never reverted and is the basis for the review right.

### 5.5.2 Account, Session and Authorization States

The client represents account verification, session presence, administrator authority, and action restrictions as separate dimensions. Each dimension determines the available screens and controls.

#### Account verification and restrictions

| Dimension | State or condition | Client behavior |
| :---- | :---- | :---- |
| Verification | Unverified | Allow code entry and resend. Block restricted student actions. |
| Verification | Verified | Allow only student actions that the current server permissions permit. |
| Restrictions | No relevant restriction | Show the current server-approved actions. |
| Restrictions | One or more actions restricted | Explain the blocked actions. Preserve permitted account access. Re-evaluate a denial during an existing session. |
| Authority | Student | Allow authorized student workflows; omit administrator controls. |
| Authority | Administrator | Show authorized moderation routes. Server checks each moderation request. |

Verification follows the SRS flow: registration creates pending verification, a valid code permits activation, and an invalid or expired code does not activate the account. Resend does not imply successful verification. A duplicate email produces a registration error. Account deletion and retention are unresolved under SRS TBD-03; no deletion screen or retention duration is assumed here.

#### Browser session views

| Session view | Entry condition | Client behavior |
| :---- | :---- | :---- |
| Checking | Initial protected load or explicit revalidation. | Wait for the server before showing private data. |
| Anonymous | Server confirms no valid session. | Show login or public content allowed by Q02. |
| Authenticated | Server validates identity and returns current account data. | Bind private state and event subscriptions to this principal. |
| Expired or revoked | Server rejects the previous session. | Clear private state and subscriptions, then offer login. |
| Uncertain | Session revalidation fails due to connectivity or service failure. | Show connection failure; do not reinterpret the failure as confirmed logout. |

An authenticated session does not guarantee verification, unrestricted communication, or administrator authority. Current restrictions may change while a 30-day token remains cryptographically valid.

#### Session Transitions and Access Rules

#### Session transport proposal

The shared SDD records 30-day JWE access tokens without refresh tokens. This draft proposes a Secure, HttpOnly cookie on the application origin. The backend sets, clears, and revokes the token. Browser JavaScript does not decrypt it or store it in web storage.

Protected HTTP and ongoing WebSocket actions check current restrictions or administrator authority as well as token expiry. The gateway validates the origin and authenticated principal. Keep long-lived tokens out of WebSocket URLs.

Q05 defines SameSite, origin checks, CSRF protection for HTTP writes, and gateway authentication. The app and WebSocket deployments may share one application origin.

Signal login, logout, and account replacement across same-origin tabs without including tokens. Each tab pauses writes, clears previous private data and subscriptions, and revalidates its principal before resuming. A tab returning from suspension revalidates before accepting edits. Bind an editor to its originating principal; Q05 must define how the server rejects a mutation submitted under a different cookie principal.

#### Transitions visible to the user

| Trigger | Required transition or recovery |
| :---- | :---- |
| Login accepted | Load the current principal and capabilities. Replace any prior private state and start current-account subscriptions. |
| Login rejected | Keep the user on the login screen and show safe credential feedback. Do not show authenticated navigation. |
| Verification accepted | Reload current verification and allowed actions. A registration response does not establish a session unless the API explicitly does so. |
| Logout accepted | Close the current socket, clear private memory and notification bindings, and invalidate the server token or session as agreed in Q05. |
| Restriction or role changed | Reload current permissions and block newly forbidden actions. Keep permitted workflows available. |
| Account replaced or session generation changed | Cancel pending reads and reject late results owned by the earlier principal. Remove previous private records and subscriptions. |
| Session check unavailable | Enter Uncertain and offer retry. Keep private views unavailable until revalidation succeeds. |

#### Operation guards

Each protected mutation checks current identity, permissions, ownership or participation, and resource state. Database constraints enforce reservation and review uniqueness.

A client generation identifier or equivalent owner check prevents a response from a previous account, conversation, or search from replacing the current screen. Abort old requests when possible. Never share private server-rendered caches across users.

Traceability: FR-AUTH-04/07/08; FR-LIST-07; FR-REQ-07; FR-MSG-06; FR-MOD-07; NFR-SEC-01/02/03/04; BR-01/02/03/07/10.

Settled in v1.1 for Q05 and Q06: SameSite=Lax cookie, Origin check on unsafe methods, cookie and Origin check at the /ws handshake, logout blacklists the token, a password reset closes every session of the account; registration takes a name (2 to 50 characters), a KAIST address and a password (8 characters to 72 bytes). Still open: SRS TBD-03 and TBD-06. Former note: The contracts for JWE cookie delivery, logout invalidation, CSRF, WebSocket authentication and account switching across tabs, and the registration field, password and recovery policies need to be settled. Account deletion, retention and administrator creation remain SRS TBD items.

## 5.6 Interaction

### 5.6.1 Registration and Email Verification

Precondition: the student has access to a KAIST email address within the .kaist.ac.kr domain specified by FR-AUTH-01. The server checks eligibility and one-account-per-email uniqueness. The shared SDD chooses email and password login; required registration fields and password policy remain Q06. This interaction refines SRS Section 4.1 and Appendix B.3 page 23.

![][image12]

*Figure C1 Registration and email verification*

The email arrives in the student's mailbox, outside the browser application. An accepted delivery request does not prove receipt. The UI shows a verification-pending screen after the API accepts registration and offers the agreed resend action. An email-service failure never marks the account verified.

The server consumes or invalidates a successful code according to its verification policy. The client clears the code input after success and reloads current account status. It uses the API's actual session result; it does not assume that account activation automatically logs in the user.

Alternatives: reject ineligible or duplicate email; show invalid or expired code; respect resend throttling; preserve non-secret input after connectivity failure. Do not place credentials or codes in URLs, analytics, or persistent drafts.

Traceability: FR-AUTH-01-08; NFR-SEC-01/02; BR-01/02. Backend contribution: verification storage, delivery failure, atomic uniqueness, password handling, and code lifetime or attempt limits.

Settled in v1.1 (FR-AUTH-09, FR-AUTH-10): see 5.5.2; codes are 6 digits, valid 10 minutes, 5 attempts, resend after 60 seconds, and verification does not sign the user in. Former note: the name and password fields at registration, the password policy and recovery function, the code lifetime and resend limit, and whether a session is created right after verification will be settled after confirmation with the backend and Team 14.

### 5.6.2 Listing Publication with Photographs

Precondition: the server recognizes a verified student permitted to publish. The student selects Sale or Giveaway, enters the required listing fields, and selects or captures at least one photograph. This interaction refines SRS Section 4.2 and Appendix B.3 page 24.

![][image13]

*Figure C2 API mediated upload example for listing publication*

The API validates required fields, exchange type, applicable price, images, and current permission. The diagram shows logical storage steps. Backend Section 5.4.2 defines whether bytes pass through the application or use a staged direct-upload protocol. The client cannot publish a listing with incomplete image references.

Object storage and PostgreSQL do not form one database transaction. The backend chooses upload finalization and orphan cleanup. The UI shows success only after the listing and accepted image references are committed. It then opens the canonical detail route and invalidates affected discovery or owner views.

For edits, submit the loaded record version when the agreed API requires one. A conflict refreshes the server version and keeps the user's draft for review. Removing a listing also waits for server confirmation before changing displayed availability.

Alternatives: missing photograph, missing required field, invalid Sale price, unsupported upload, changed ownership or permission, version conflict, and unknown network outcome. Final upload limits remain Q03.

Traceability: FR-LIST-01-08; FR-DISC-05/06; NFR-QUAL-01/03/04; BR-03/05. Backend contribution: storage protocol, idempotency, cleanup, and atomic record creation.

Settled in v1.1: each photograph is uploaded on its own through the API, re-encoded to WebP with the long side at most 2048 px, and an unused upload is deleted after 24 hours. Former note: the allowed photograph formats, sizes and count, the upload transfer method, and the object cleanup and idempotency contract are undecided. Figure C2 is an example of an upload through the API, not a final decision on that method.

### 5.6.3 Conversation and Exchange Reservation

Precondition: both students may communicate about an active listing, and both are participants in the conversation. A conversation may also concern an active item request, but this reservation sequence applies to a listing. It refines SRS Sections 4.5-4.7 and Appendix B.3 page 25.

![][image14]

*Figure C3 Conversation through reservation*

The message sender receives a persistence acknowledgement before the UI marks the message sent. A stable client message identifier supports deduplication if the agreed API implements it. On reconnect, load missing persisted messages before treating the thread as current.

The other participant may accept, reject, or modify the proposal. The diagram shows the buyer-proposes and seller-accepts example in the SRS; participant roles may reverse. Acceptance references the current proposal or version so an outdated proposal cannot silently replace a newer one.

The server records an accepted arrangement and the exclusive listing reservation atomically. If another transaction already holds the listing, the client shows the latest state. After commit, the accepting seller receives the command acknowledgement and the buyer receives an event or reads the updated record. Both participants receive notification and see Reserved. Changed arrangements preserve confirmed data; cancellation restores Available unless the listing was removed.

Only participants can view the meeting location. Item-request response semantics remain Q07; a request is never treated as a reservable listing. Traceability: FR-MSG-01-06; FR-EX-01-06; FR-TRANS-02/04/07; NFR-QUAL-05; BR-04/09. Backend contribution: event acknowledgements, version checks, exclusivity, and notification delivery.

Settled in v1.1: requests have no transactions; several conversations may hold PROPOSED transactions for one listing and the first acceptance cancels the others with a system message. Former note: whether an item-request response is represented as a chat or linked to a transaction and reservation, and the real-time event, version and retransmission contracts need confirmation. This reservation flow applies only to listings.

### 5.6.4 Completion and Transaction Review

Precondition: an agreed listing transaction is reserved and the physical exchange occurs outside Karketplace. The working happy path below follows Appendix B.3 page 22: buyer requests completion, seller confirms, then the platform records completion. Q01 tracks its inconsistency with the broader owner action in FR-LIST-06.

![][image15]

*Figure C4 Completion and eligible review*

The UI shows Completion requested while confirmation is pending. After the server records Completed, the UI removes new-exchange actions and shows the transaction in participant history.

A review is enabled only for a completed transaction in which both users participated. Each participant may review the other at most once for that transaction. The rating scale and review display location remain Q08. Review editing and deletion remain TBD-07.

The completion flow follows Appendix B.3. Team 14 must resolve the owner completion action in FR-LIST-06 and the behavior when confirmation is missing (Q01).

Traceability: FR-LIST-06; FR-TRANS-03/05/06; FR-REV-01-04; BR-05/06/08. Backend contribution: completion transition, atomic listing update, participant checks, and review uniqueness.

Partly settled in v1.1: either participant may confirm first and the transaction completes when both have confirmed; an exchange not confirmed 24 hours after the agreed time is canceled (FR-TRANS-08); reviews follow FR-REV-02, FR-REV-05 and FR-REV-06. Completion authority itself is SRS TBD-08 (6.3). Former note: Transaction completion is drawn provisionally as the buyer-requests, seller-confirms flow of Appendix B.3. The conflict with the completion authority in FR-LIST-06, the handling when the other party does not confirm, and the transition that marks a listing unavailable without an arrangement need confirmation from Team 14. The review scale and display remain Q08; review editing and deletion remain TBD-07.

## 5.7 Algorithm

### 5.7.1 Availability

Whether a function is available is decided by checking the account restriction, the state of the source post, and ownership or participation together. A new listing transaction is allowed only in AVAILABLE, and a request response only in ACTIVE. Sending a message on a RESERVED listing is allowed only to the two participants of the reserving transaction. A completed, canceled or removed source accepts no new conversation, transaction or message; only its existing history can be read.

Operational availability of 99% per month is proposed as the initial target. Readiness and liveness probes, restarts, daily database and image backups and restore checks are applied. High availability against a node failure of the single personal server is not guaranteed. A Resend outage does not roll back a core transaction; the email is retried. During a Valkey outage, new code verification and real-time chat may be suspended, while ordinary authorization is checked against the restriction and revocation records in PostgreSQL.

### 5.7.2 Eligible Operator

| Operation | Allowed actor and condition |
| :---- | :---- |
| Create a listing or request; respond to a request | A student who has completed email verification and has no restriction on that action |
| Edit or remove a listing or request | The author. An administrator may only remove, within the scope of report handling |
| Read a conversation; send a message | The two participants of the conversation. Sending also requires the active-state and communication-restriction checks |
| Propose, cancel or confirm completion of a transaction | The two participants of the transaction. Each records only their own completion confirmation |
| Accept or reject an arrangement | The participant who is not the current proposer |
| Write a review | A participant of a COMPLETED transaction, once per transaction about the other party |
| Handle reports; restrict accounts | An approved administrator with the ADMIN role |
| Read notifications; mark as read | The recipient of the notification |

The server does not trust owner or role values sent by the client. The administrator role is granted to a verified account by the operator with a management command and cannot be changed through the public registration or profile API. Account restrictions apply with the scope POST_CONTENT, COMMUNICATE, TRANSACT or ALL. A restricted account can still read its own history and log out.

### 5.7.3 Idempotency, Concurrency and Deadlines

Messages: each send may carry a clientMessageId. The service takes the conversation row lock, returns an earlier message of the same sender with that id as a duplicate without allocating a seq or publishing events, and otherwise allocates the next seq from Conversation.lastSeq. The unique index on (conversationId, clientMessageId) is the last guard. Integration tests show 20 concurrent sends get seq 1 to 20 and five concurrent retries store one message.

Other commands: there are no Idempotency-Key records. The completion confirmation PUT is idempotent by itself; other commands rely on state checks (accepting an already answered proposal is a CONFLICT) and on the client disabling repeated submission.

Concurrency: reservation and the transaction change happen in one database transaction under listing and transaction row locks; the partial unique index allows one AGREED transaction per listing (FR-TRANS-07, BR-04).

Authentication deadlines: a code is valid for 10 minutes, allows 5 attempts and can be resent after 60 seconds, for both verification and password reset. A JWE is valid for a fixed 30 days and a socket is closed when it expires.

Business deadlines (changed in v1.1, SRS FR-REQ-08 and FR-TRANS-08): a request is canceled once its deadline day has ended in Korea time. An AGREED transaction is canceled 24 hours after its accepted meeting time unless both participants confirmed, and its listing returns to Available. A first proposal whose time passes unanswered cancels its transaction; a pending change whose time passes is canceled alone. Only future times can be proposed, judged by server time.

## 5.8 Dependency

### 5.8.1 Module Dependencies and Background Jobs

Dependencies run route or gateway handler, application service, domain policy, then repository port and external port. Calls between modules use exported services. A database transaction is carried implicitly across services (@Transactional()). Where a lower module must react to the exchange module, it calls hooks the exchange module registers, so imports stay one-way.

Modules publish typed, ids-only domain events inside their database transaction; they are delivered in process after commit and dropped on rollback. Notifications (inbox rows, account emails, Web Push) and realtime (socket events) consume them. A failing handler is logged and does not fail the request. This replaces the transactional outbox of v1.0 (6.2).

External services sit behind ports with adapters (NFR-QUAL-06): EmailSender (logging, Resend), RealtimePublisher (Valkey Pub/Sub), ObjectStorage (RustFS over S3), PushSender (logging), and Valkey-backed code store, token blacklist, restriction cache, job lock and rate limiter. Unit tests replace each port with an in-memory fake.

| Job | Schedule (Asia/Seoul) | Work |
| :---- | :---- | :---- |
| exchange-overdue | every 5 minutes | Cancel overdue exchanges and expired proposals (FR-TRANS-08) |
| request-expiry | hourly and at 00:01 | Cancel requests past their deadline (FR-REQ-08) |
| review-purge | daily 03:30 | Purge reviews deleted more than 7 days ago (FR-REV-06) |
| image-cleanup | daily 04:00 | Delete uploads unused or detached for 24 hours |
| restriction-expiry | every minute | Announce ended restrictions to open tabs |

Each run takes a Valkey lock, so with several replicas only one runs it.

### 5.8.2 External Libraries

#### Server

| Library | Purpose |
| :---- | :---- |
| @nestjs/core, platform-express, platform-ws, websockets, schedule | API, WebSocket gateway, scheduled jobs |
| prisma, @prisma/client, @prisma/adapter-pg, @nestjs-cls/transactional | Schema, migrations, database access, implicit transactions |
| jose | JWE (dir + A256GCM) |
| bcryptjs | Password hashing, cost 12; passwords over 72 bytes are refused |
| valibot | Environment and request validation (in packages/contracts) |
| @aws-sdk/client-s3 | RustFS objects; images are streamed through the API |
| iovalkey | Valkey commands and Pub/Sub |
| sharp | Decoding and WebP re-encoding of photographs |
| Vitest | Unit tests (policies, adapters with fakes, /ws handshake) and integration tests against a throwaway Postgres (compose.test.yaml) |

Direct and transitive dependencies are pinned by pnpm-lock.yaml; container images use exact version tags.

#### Client

#### Client and frontend build dependencies

The client uses SvelteKit and Svelte for the application, Tailwind CSS and Bits UI for shared controls, and Valibot for input validation. The following table lists the tools and their roles.

| Library or platform API | Purpose | Plan |
| :---- | :---- | :---- |
| SvelteKit and Svelte | Routing, server rendering, client hydration, page loading, and reactive component state. | Use |
| TypeScript and Vite | Static checks and the framework build pipeline. Keep server-only modules outside browser imports. | Use |
| Tailwind CSS | Responsive layout and shared styles. Consume the tokens defined by Section 5.4.4. | Use |
| Bits UI and selected shadcn-svelte components | Shared dialog, menu, field, and other controls. Keep keyboard behavior, labels, focus, and status feedback consistent. | Use |
| Valibot | Input schemas and structured field validation. Reuse agreed schemas without exposing server secrets or authorization rules. | Use |
| @karketplace/contracts | Shared domain types, route table and error codes (replaces openapi-typescript in v1.1). | Use |
| TanStack Svelte Query | Server state, caching and refetching after socket events. | Use |
| Native Fetch and WebSocket APIs | REST transport and online events. Use one API adapter to normalize failures and cancellation. | Use |
| Service Worker Push and Notifications APIs | Optional static caching, installation support, and permission-based push. | Optional |
| Vitest and Playwright | Validate state logic and representative browser interactions, including permission changes and reconnect recovery. | Use |
| Paraglide or equivalent message catalog | Use if the team confirms multiple UI languages. Keep English copy central even if Korean is deferred. | Pending TBD-04 |

Version 1 is English only (SRS 6.2, TBD-04).

# 6 Design Rationale

## 6.1 Key Design Decisions

| ID | Decision | Reason | SRS / concern |
| :---- | :---- | :---- | :---- |
| D-01 | Separate the API (NestJS) from the web app (SvelteKit) and put both behind one origin | Clear module and dependency injection structure for eight-plus backend modules; one origin keeps cookies and CSRF simple | DC-02, DC-11 |
| D-02 | Shared TypeScript contracts package instead of a hand-written OpenAPI document | One source for types, routes, schemas and error codes used by both sides; no second schema to keep in sync | DC-10, NFR-QUAL-03 |
| D-03 | WebSocket carries ids only; data is read through REST | Every read goes through the same access checks, so a socket event can never leak private data | DC-04, FR-MSG-05, NFR-SEC-04 |
| D-04 | JWE access token for 30 days in an HttpOnly cookie, blacklist in Valkey | Encrypted claims, no token in JavaScript, logout takes effect at once | DC-05, NFR-SEC-01 |
| D-05 | Explicit state transition tables in pure policy files | States are checked in one place and unit-tested without a database | DC-03, NFR-QUAL-02 |
| D-06 | Row locks plus a partial unique index for reservations | Exactly one AGREED transaction per listing even under concurrent acceptance | FR-TRANS-07, BR-04 |
| D-07 | clientMessageId with a conversation row lock for message sends | A retried send after a lost connection is stored once | FR-MSG-02, NFR-QUAL-04 |
| D-08 | Ports and adapters for email, storage, realtime and push | External services can be replaced or faked in tests without touching the exchange model | NFR-QUAL-06 |
| D-09 | Account emails only; everything else in-app | Avoids email rate limits and noise; agreed with Team 14 | SRS 3.3.1, FR-MSG-04 |

## 6.2 Trade-offs and Rejected Alternatives

| Alternative | Why it was not chosen in version 1 |
| :---- | :---- |
| SvelteKit full stack (v1.0 plan) | Harder to keep a layered module structure and to share one WebSocket and job process |
| OpenAPI 3.1 generated types | Requires keeping a YAML document in step with code; the contracts package gives the same type safety |
| Transactional outbox | Stronger delivery guarantees, but more tables and a worker; in-process after-commit events were enough for one replica. Lost events on a crash are accepted (6.3) |
| Idempotency-Key records for every POST | Only message sends needed deduplication in practice; other commands are protected by state checks |
| Two-way WebSocket for sending messages | REST already gives validation, errors and acknowledgement; a one-way socket is simpler to secure |
| Separate CronJobs | Jobs inside the API with a Valkey lock need no extra images or manifests |
| KakaoTalk notifications | Paid service; rejected at the requirements meeting |
| Native iOS and Android apps | Out of scope for version 1 (SRS 2.4) |

## 6.3 Open Design Issues

| Item | Status |
| :---- | :---- |
| SRS TBD-08: completion authority and the meaning of "unavailable" (FR-LIST-06) | Built as two-sided confirmation plus External Completion; to be confirmed by Team 14 |
| External Email Service as a user class (SRS 2.3.3) | Treated as an external system; to be confirmed by Team 14 |
| SRS TBD-01 maximum concurrent users; NFR-PERF targets | No performance test yet |
| SRS TBD-02 prohibited item categories | Students can report with reason PROHIBITED_ITEM; nothing is blocked automatically |
| SRS TBD-03 retention and account deletion | Only deleted reviews and unused uploads are purged; no account deletion |
| SRS TBD-05 availability target | Health checks and probes exist; no backups or restore checks yet |
| TLS and real email delivery | Shipped configurations serve plain HTTP and log emails; to enable before real users |
| Web Push delivery | Only the preference is stored |
| Web client clientMessageId | The API accepts it; the web gateway must send one per send attempt |

# A Requirements Traceability Matrix

The matrix maps every identified requirement in SRS v1.1 to the responsible module, the design elements and the SDD sections that describe them. Endpoints are relative to /api/v1.

## A.1 Functional Requirements

| ID | Requirement (short) | Module | Design elements | Section |
| :---- | :---- | :---- | :---- | :---- |
| FR-AUTH-01 | Register with a .kaist.ac.kr address | AuthModule | User; POST /auth/register; SCR-A01 | 5.4.2, 5.6.1 |
| FR-AUTH-02 | One account per email address | AuthModule | Unique User.email; duplicate-email error | 5.3.2, 5.4.1, 5.6.1 |
| FR-AUTH-03 | Send a verification code | AuthModule | Code stored in Valkey; EmailSender adapter for Resend | 5.6.1, 5.8.1 |
| FR-AUTH-04 | Activate only after verification | AuthModule | User.verified_at; POST /auth/verify-email; SCR-A02 | 5.5.2, 5.6.1 |
| FR-AUTH-05 | Reject invalid or expired codes | AuthModule | 10-minute lifetime, at most 5 attempts | 5.4.1, 5.7.3 |
| FR-AUTH-06 | Request a new code | AuthModule | POST /auth/resend-code; 60-second interval | 5.4.2, 5.7.3 |
| FR-AUTH-07 | Block restricted actions for unauthenticated users | AuthModule | Access-token check on every protected request; session views | 5.5.2, 5.7.2 |
| FR-AUTH-08 | Log in and access the account | AuthModule | POST /auth/login; POST /auth/logout; GET /me; SCR-A03 | 5.4.2, 5.5.2 |
| FR-AUTH-09 | Name and password at registration | AuthModule | User.displayName, User.passwordHash (bcryptjs); SCR-A01 | 5.3.2, 5.6.1 |
| FR-AUTH-10 | Password reset by emailed code | AuthModule | POST /auth/request-password-reset, /auth/reset-password; tokenVersion | 5.4.2, 5.7.3 |
| FR-AUTH-11 | Guests see only the landing and authentication pages | AuthModule | Every route private unless public; routes /, /forgot-password, /reset-password | 5.1.1, 5.4.3 |
| FR-LIST-01 | Create a listing | ListingModule | Listing; POST /listings; SCR-L03 | 5.4.2, 5.6.2 |
| FR-LIST-02 | Required listing fields and at least one photograph | ListingModule | Listing, ListingImage; ListingCreate; POST /uploads/images | 5.3.2, 5.6.2, B |
| FR-LIST-03 | Sale and Giveaway exchange types | ListingModule | Listing.exchange_type | 5.3.2 |
| FR-LIST-04 | Sale listing has a price | ListingModule | Listing.price; validation in ListingCreate | 5.6.2, B |
| FR-LIST-05 | Owner edits or removes a listing | ListingModule | PATCH and DELETE /listings/{id}; If-Match; SCR-L04 | 5.4.2, 5.7.3 |
| FR-LIST-06 | Owner marks an item unavailable or completed | ListingModule | POST /listings/{id}/complete-external; AVAILABLE to COMPLETED | 5.5.1 |
| FR-LIST-07 | No change to another student's listing | ListingModule | Owner taken from authentication, not from the request | 5.7.2 |
| FR-LIST-08 | No publication with missing information | ListingModule | Server validation; field errors in the editor | 5.4.1, 5.6.2 |
| FR-LIST-09 | One to seven photographs | ImagesModule | ListingInput images (1-7); POST /uploads/images | 5.4.3, 5.6.2 |
| FR-LIST-10 | Fixed condition and category values | ListingsModule | Category and Condition enums | 5.3.2 |
| FR-DISC-01 | Browse available listings | ListingModule | GET /listings; SCR-L01 | 5.4.2, 5.4.3 |
| FR-DISC-02 | Keyword search | ListingModule | Query parameter q | 5.4.1 |
| FR-DISC-03 | Filter by category, condition, exchange type, price range | ListingModule | category, condition, exchangeType, minPrice, maxPrice | 5.4.1 |
| FR-DISC-04 | Sort by newest and by price | ListingModule | sort = newest, priceAsc, priceDesc; cursor pagination | 5.4.1 |
| FR-DISC-05 | Show availability status | ListingModule | Listing.status; status label on cards and detail | 5.4.3, 5.5.1 |
| FR-DISC-06 | Enough information to judge relevance | ListingModule | Listing card and SCR-L02 detail | 5.4.3 |
| FR-REQ-01 | Create an item request | RequestModule | ItemRequest; POST /requests; SCR-R03 | 5.4.2 |
| FR-REQ-02 | Request description and optional fields | RequestModule | ItemRequest fields; RequestCreate | 5.3.2, B |
| FR-REQ-03 | View active requests | RequestModule | GET /requests; SCR-R01 | 5.4.2, 5.4.3 |
| FR-REQ-04 | Respond to an active request | RequestModule | POST /requests/{id}/responses creates a conversation and first message; SCR-R02 | 5.4.2 |
| FR-REQ-05 | Requester marks Fulfilled or Canceled | RequestModule | POST /requests/{id}/fulfill and /cancel | 5.5.1 |
| FR-REQ-06 | Closed requests are not active and take no response | RequestModule | Response allowed only in ACTIVE | 5.5.1, 5.7.1 |
| FR-REQ-07 | No change to another student's request | RequestModule | Owner check on the server | 5.7.2 |
| FR-REQ-08 | Request canceled when its deadline passes | RequestsModule | request-expiry job; closeReason EXPIRED | 5.5.1, 5.7.3, 5.8.1 |
| FR-REQ-09 | Search, filter and sort requests | RequestsModule | GET /requests with q, category, desiredCondition, sort | 5.4.2, 5.4.3 |
| FR-MSG-01 | Start communication about a listing or request | ChatModule | Conversation; POST /conversations; SCR-C02 | 5.4.2, 5.6.3 |
| FR-MSG-02 | Send text messages | ConversationsModule | Message; POST /conversations/{id}/messages with clientMessageId; seq from Conversation.lastSeq; message.created event | 5.4.2, 5.7.3 |
| FR-MSG-03 | Conversation tied to its listing or request | ChatModule | Conversation.listing_id, Conversation.request_id | 5.3.2 |
| FR-MSG-04 | Notify a user of a new message | NotificationsModule | Domain event after commit; Notification (MESSAGE); notification.created; GET /notifications | 5.4.5, 5.8.1 |
| FR-MSG-05 | No public email address or phone number | ChatModule | User summary limited to id and displayName | 5.4.1 |
| FR-MSG-06 | Reject communication on inactive content or by a restricted account | ChatModule | Source state check; UserRestriction scope COMMUNICATE | 5.7.1, 5.7.2 |
| FR-EX-01 | Propose time and location | ExchangeModule | Transaction, ExchangeArrangement; POST /conversations/{id}/proposals | 5.4.2, 5.6.3 |
| FR-EX-02 | Accept, reject or modify a proposal | ExchangeModule | POST /arrangements/{id}/accept, /reject, /withdraw; a change is a new proposal | 5.5.1 |
| FR-EX-03 | Record the arrangement status | ExchangeModule | ExchangeArrangement.status | 5.5.1 |
| FR-EX-04 | Notify participants of a confirmed or changed arrangement | NotificationsModule | Notification (ARRANGEMENT_CONFIRMED, ARRANGEMENT_CHANGED); transaction.updated; no email | 5.4.5, 5.8.1 |
| FR-EX-05 | Cancel an arrangement | ExchangeModule | POST /transactions/{id}/cancel | 5.5.1 |
| FR-EX-06 | Location not publicly displayed | ExchangeModule | Location returned only to the two participants | 5.4.1, 5.7.2 |
| FR-TRANS-01 | Listing states Available, Reserved, Completed, Removed | ExchangeModule | Listing.status | 5.5.1 |
| FR-TRANS-02 | Available to Reserved on agreement | ExchangeModule | Acceptance and reservation in one database transaction | 5.5.1, 5.7.3 |
| FR-TRANS-03 | Reserved to Completed | ExchangeModule | PUT /transactions/{id}/completion-confirmations/me; both confirmations | 5.5.1, 5.6.4 |
| FR-TRANS-04 | Canceled reservation returns to Available unless removed | ExchangeModule | Cancel transition; REMOVED is not reverted | 5.5.1 |
| FR-TRANS-05 | No new transaction on a Completed or Removed listing | ExchangeModule | New transaction allowed only in AVAILABLE | 5.7.1 |
| FR-TRANS-06 | Transaction record kept after completion | ExchangeModule | Transaction; GET /me/activity, GET /transactions/{id}; SCR-M01, SCR-M02 | 5.3.2, 5.4.2 |
| FR-TRANS-07 | At most one active transaction reserves a listing | ExchangeModule | Partial unique index; version condition | 5.7.3 |
| FR-TRANS-08 | Overdue reservation canceled | ExchangeModule | exchange-overdue job; 24 hours after the agreed time | 5.7.3, 5.8.1 |
| FR-REV-01 | Review only after a completed transaction of both users | ReviewModule | Participant and COMPLETED check; SCR-M03 | 5.6.4, 5.7.2 |
| FR-REV-02 | One to five stars and a comment of at most 30 characters | ReviewsModule | Review.rating, Review.comment | 5.3.2 |
| FR-REV-03 | Review tied to its transaction | ReviewModule | Review.transaction_id; POST /transactions/{id}/reviews | 5.3.2, 5.4.2 |
| FR-REV-04 | One review per participant per transaction | ReviewModule | Uniqueness constraint in the database | 5.5.2, 5.7.2 |
| FR-REV-05 | Profile with separate seller and buyer averages | ReviewsModule | GET /users/{id}; Review.revieweeRole | 5.3.2, 5.4.2 |
| FR-REV-06 | Delete but not edit a review; 7-day retention | ReviewsModule | DELETE /reviews/{id}; Review.deletedAt; review-purge job | 5.3.3, 5.8.1 |
| FR-MOD-01 | Report a listing, request or user | ModerationModule | Report; POST /reports; report dialog | 5.4.2, 5.4.3 |
| FR-MOD-02 | Report reason and optional details | ModerationModule | Report.reason, Report.details; ReportCreate | 5.3.2, B |
| FR-MOD-03 | Administrators view reports | ModerationModule | GET /admin/reports; SCR-D01, SCR-D02 | 5.4.2, 5.4.3 |
| FR-MOD-04 | Remove reported content | ModerationModule | POST /admin/reports/{id}/remove-content; ModerationAction | 5.4.2, 5.5.1 |
| FR-MOD-05 | Restrict a user account temporarily or permanently | ModerationModule | POST /admin/reports/{id}/restrictions (days or permanent), lift; UserRestriction | 5.4.2, 5.7.2 |
| FR-MOD-06 | Mark a report Resolved | ModerationModule | POST /admin/reports/{id}/resolve; OPEN to RESOLVED | 5.5.1 |
| FR-MOD-07 | Students cannot use moderation functions | ModerationModule | User.role checked on the server | 5.5.2, 5.7.2 |

## A.2 Nonfunctional Requirements and Business Rules

| ID | Requirement (short) | Design elements | Section |
| :---- | :---- | :---- | :---- |
| NFR-PERF-01 | Search results within 2 s for 95% | Server rendering of the first result page; cursor pagination with a limit of 20 | 5.4.1, 5.4.3 |
| NFR-PERF-02 | Listing detail within 2 s for 95% | Server rendering; sized and lazily loaded images | 5.4.3 |
| NFR-SAFE-01 | No public private address | Meeting location visible only to participants | 5.1.1, 5.4.1 |
| NFR-SAFE-02 | Guidance on sensitive information | Notice near exchange controls | 5.4.3 |
| NFR-SAFE-03 | Mechanism to report dangerous content | ModerationModule; POST /reports | 5.4.2 |
| NFR-SEC-01 | Protect credentials and verification data | bcrypt hash; JWE in a Secure, HttpOnly cookie; codes with expiry; secrets kept out of logs | 5.1.1, 5.3.3, 5.5.2, 5.8.2 |
| NFR-SEC-02 | Secure network communication | HTTPS and WSS | 5.1.1 |
| NFR-SEC-03 | Authorization for protected operations | Server-side check of identity, role, ownership and participation | 5.7.2 |
| NFR-SEC-04 | No public contact information | User summary limited to id and displayName | 5.4.1 |
| NFR-SEC-05 | Guidance against sharing passwords | Notice in conversation and exchange screens | 5.4.3 |
| NFR-QUAL-01 | Listing creation without technical knowledge | Listing editor with field help and errors | 5.4.3, 5.4.4 |
| NFR-QUAL-02 | States clearly distinguished | State enumerations; text labels on screens | 5.4.3, 5.5.1 |
| NFR-QUAL-03 | Error messages identify the problem | Client error presentation | 5.4.1 |
| NFR-QUAL-04 | Submitted listings and requests preserved | Database transaction; idempotency record; daily backup | 5.3.3, 5.7.3 |
| NFR-QUAL-05 | Confirmed arrangement not lost | Existing arrangement kept until a new one is accepted; atomic commit | 5.5.1, 5.7.3 |
| NFR-QUAL-06 | External services separated | EmailSender and RealtimePublisher interfaces with adapters; outbox | 5.8.1 |
| NFR-QUAL-07 | Continuous availability | Readiness and liveness probes; restart; backup and restore check | 5.7.1 |
| BR-01 | One account per verified address | Unique User.email | 5.3.2 |
| BR-02 | Only verified addresses participate | Verification state; action guard | 5.5.2, 5.6.1 |
| BR-03 | Only owner or administrator modifies or removes | Eligible operator table | 5.7.2 |
| BR-04 | At most one active reservation | Partial unique index | 5.7.3 |
| BR-05 | Completed or Removed listings not available | State transition rules | 5.5.1, 5.7.1 |
| BR-06 | Review only through a shared completed transaction | Review eligibility check | 5.7.2 |
| BR-07 | Administrator functions for administrators only | Role check; TB-3 | 5.1.1, 5.7.2 |
| BR-08 | Payment and transfer outside the platform | Excluded from scope; notice in the client | 1.2, 5.4.3 |
| BR-09 | Closed requests not active | ItemRequest states | 5.5.1 |
| BR-10 | Restricted account cannot perform prohibited actions | UserRestriction scopes checked per action | 5.5.2, 5.7.2 |

## A.3 Unnumbered SRS Sections and TBD Items

| SRS item | Content | Design response | Section |
| :---- | :---- | :---- | :---- |
| SRS 2.4 | Desktop, laptop, phone and tablet browsers | One responsive web client | 5.1.2, 5.4.3 |
| SRS 2.6 | Guidance on core functions and on payment outside the platform | Screen help and notices | 5.4.3 |
| SRS 3.3.1 | Email service for codes and notifications | Resend through the EmailSender adapter | 5.1.1, 5.8.1 |
| SRS 3.3.2, 6.1 | Persistent data | PostgreSQL entities; RustFS for photographs | 5.3 |
| SRS 6.2 | English primary, Korean optional | English first | 5.8.2 |
| SRS 6.3 | Collect only necessary data; contact data not public | Entity fields limited to function; user summary | 5.3.2, 5.4.1 |
| TBD-01 | Maximum concurrent users | Open. Input to the performance test. | 6.3 |
| TBD-02 | Prohibited item categories | Open. Handled as operating configuration. | 6.3 |
| TBD-03 | Data retention and account deletion | Proposed retention periods | 5.3.3 |
| TBD-04 | Korean and English support | English first; Korean pending | 5.8.2 |
| TBD-05 | Availability target | Proposed 99% per month | 5.7.1 |
| TBD-06 | Administrator creation and authorization | Operator grants the role with a management command | 5.7.2 |
| TBD-07 | Review modification or deletion | Not offered in the first version | 6.3 |

# B OpenAPI Specification Summary

Changed in v1.1: the contract is the TypeScript package packages/contracts (route table, Valibot request schemas, error codes, socket events) instead of an OpenAPI document (6.2, D-02). The summary below is the v1.0 plan, kept for reference.

The REST contract is managed in OpenAPI 3.1. The following is a summary of the common declarations, not the full specification. The full paths match the endpoints in Section 5.4.2. The error model and WebSocket frames are defined separately from the REST specification.

openapi: 3.1.0

info:

title: Karketplace API

version: 1.0.0

servers:

- url: /api/v1

security:

- cookieAuth: []

components:

securitySchemes:

cookieAuth:

type: apiKey

in: cookie

name: access_token

parameters:

IdempotencyKey:

name: Idempotency-Key

in: header

required: true

schema: { type: string, format: uuid }

IfMatch:

name: If-Match

in: header

required: true

schema: { type: string }

paths: {}

| Contract item | Summary |
| :---- | :---- |
| Authentication exceptions | register, verify-email, resend-code and login override security to []. |
| ListingCreate | title, category, description, condition, exchangeType and imageIds are required. Sale requires price. The owner, status and version are set by the server. |
| RequestCreate | description is required. category, maxPrice, desiredCondition and deadline are optional. |
| TransactionCreate | conversationId, scheduledAt and location are required. The participants and source are taken from the conversation, and the first Arrangement is created with the transaction. |
| ArrangementCreate | scheduledAt and location are required. The parent transaction's If-Match and an Idempotency-Key are required. |
| ReviewCreate | rating is an integer from 1 to 5; comment is optional. The reviewer and reviewee are taken from the authentication context and the transaction. |
| ReportCreate | targetType, targetId and reason are required; details is optional. targetType is LISTING, REQUEST or USER. |
| ReportResolve | action is REMOVE_CONTENT, RESTRICT_USER or NO_ACTION. reason is required. An account restriction includes scope and an optional endsAt. |
| Common responses | UUID identifiers, ISO 8601 times, enum states and a page cursor. Listing and Transaction provide version and an ETag. |
| Traceability | operationId, tags and x-requirement-ids link each operation to its module and SRS requirements. Acceptance tests are updated together with any contract change. |

# C Diagram Index


[image1]: images/image1.png
[image2]: images/image2.png
[image3]: images/image3.png
[image4]: images/image4.png
[image5]: images/image5.png
[image6]: images/image6.png
[image7]: images/image7.png
[image8]: images/image8.png
[image9]: images/image9.png
[image10]: images/image10.png
[image11]: images/image11.png
[image12]: images/image12.png
[image13]: images/image13.png
[image14]: images/image14.png
[image15]: images/image15.png
