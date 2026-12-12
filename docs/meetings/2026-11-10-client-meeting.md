# Requirements meeting with Team 14, 10 November 2026

- Time: 19:55 KST, online (Google Meet), about 50 minutes
- Team 14 (client): Kamran Mehdiyev, Patcharakan Issarayangkul, Cao Tien Dat
- Team 5 (developers): Wonyeong Yu (chair), Dohyun Lim, Sanggeun Oh, Chanhyok Park
- Inputs: Karketplace SRS v1.0 (Team 14), Karketplace SDD v1.0 (Team 5)

The first part of the meeting covered Team 14's Karketplace SRS (until about 00:31 in the
recording). The second part covered Team 5's own SRS (Rentory) and is not recorded here: club
inventory, organization switching, three-hour sessions and rental inspection comments are Rentory
requirements, not Karketplace requirements.

## Decisions on Karketplace

| # | Topic | Decision | SRS v1.1 |
| --- | --- | --- | --- |
| 1 | Section numbering | 4.7.1 appears twice; the 4.9 requirement table is numbered 4.8.2. Fix both. | 4.7.2, 4.9.2 |
| 2 | Language | Version 1 is English only. Korean for the final version is decided later. | 6.2, TBD-04 |
| 3 | Registration | Registration asks for a name and a password. A simple password reset is added. | FR-AUTH-09, FR-AUTH-10 |
| 4 | Guest access | Users who are not registered see only the introductory home (landing) page. | FR-AUTH-11 |
| 5 | Platform | Web application only; no native iOS or Android app. | 2.4 |
| 6 | Title and category | A simple title and category for grouping and search. On item requests both are optional. | FR-REQ-02 |
| 7 | Condition and category values | Condition: unused, almost new, used (splitting "used" further was mentioned, not decided). Categories: everyday campus items such as furniture, fridges, books, stationery, dormitory items. | FR-LIST-10 |
| 8 | Photographs | Around five to seven photographs per listing, never more than ten; compression is welcome. Agreed limit: at most seven. | FR-LIST-09 |
| 9 | Request deadline | An item request whose deadline has passed is changed to Canceled automatically. | FR-REQ-08 |
| 10 | Notifications | No KakaoTalk (paid). In-app (and web push) notifications for activity; important account and administrator notices by email. | 2.3.3, 3.3.1, FR-MSG-04 |
| 11 | Reviews | Five-star rating with a short optional comment (about 20 to 30 characters). Average ratings shown on the user's profile, separately as seller and as buyer. | FR-REV-02, FR-REV-05 |
| 12 | Review edit and delete | No editing in version 1; writing and deleting only. A deleted review is kept for about a week (soft delete). | FR-REV-06, TBD-07 |
| 13 | Moderation | A separate policy is needed. Administrators decide temporary or permanent bans case by case; nothing is automatic. | FR-MOD-05 |
| 14 | Item request flow | A request is a simple post; responding opens a chat. Trading through requests can come in a later version. | FR-REQ-04 |
| 15 | Request validation | Requests are intentionally more lenient than listings (no mandatory check beyond the description). | FR-REQ-02 |
| 16 | Overdue reservations | A reservation still open after the agreed exchange time is canceled automatically. | FR-TRANS-08 |
| 17 | Request board | Requests get search, filter and sort like listings. | FR-REQ-09 |
| 18 | Priorities | Team 14 wants authentication developed first. | - |

Items 16 and 17 are recorded only in Team 5's question list ("will implement it") and were not
discussed aloud. They are in SRS v1.1 and need Team 14's confirmation when the revised SRS is sent.

## Asked but not settled

- Who records completion: the owner alone (FR-LIST-06) or both participants (4.7.1, Appendix B.3),
  and what "mark unavailable" means when the listing states are Available, Reserved, Completed and
  Removed. Recorded as SRS TBD-08.
- Whether the External Email Service is meant as a user class (SRS 2.3.3).
- Which action follows a report against a user (FR-MOD-01 allows it; FR-MOD-04 only removes
  listings and requests).
- When the concurrent-user figure for the performance requirements (TBD-01) is set.

## Follow-up

- Team 5 revises Team 14's SRS to v1.1 with these decisions (tracked changes in Word) and Team 14
  revises Team 5's Rentory SRS.
- Team 5 updates its SDD to v1.1.
- Both teams keep in touch through a shared Slack group chat and check it daily.
