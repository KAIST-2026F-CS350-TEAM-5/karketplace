# Second client meeting with Team 14: written demo review, 7 December 2026

- Form: written review exchange, counted as the second client meeting. Both teams agreed on 30
  November to count the prototype exchange and the written reviews as Meeting 2.
- Team 14 (client) reviewed the Karketplace demo website. Team 5 (developers) received the review.
- Inputs: Karketplace SRS v1.0 (Team 14), the demo website

Team 14 tried the main functions of the website and checked them against SRS v1.0. They found a few
minor issues and possible UI and UX improvements. The review included a screenshot, which is not
kept in this record.

## What worked

| Area | Team 14's finding | Requirements |
| --- | --- | --- |
| Student authentication | Registration and verification work as expected. As previously agreed, the verification code is shown on the screen for testing. | SRS v1.0 §4.1 |
| Core marketplace | Item listings, discovery, item requests, communication and exchange coordination match the intended functionality. | SRS v1.0 §§4.2–4.8 |
| Safety and security guidance | The chat discourages sharing passwords, verification codes and private contact details. | NFR-SAFE-02, NFR-SEC-05 |
| Overall experience | The website is generally intuitive to navigate, and the main features are easy to access. | - |

## Feedback and follow-up

| # | Feedback | Kind | Follow-up |
| --- | --- | --- | --- |
| 1 | **Password reset code.** The website offers a password reset, but the reset code is not displayed, so testers cannot set a new password. Since email delivery is set aside for now, show the reset code on the screen for testing, like the registration verification code. | Functional | #129, PR #130 |
| 2 | **Exchange details.** The exchange details section takes up a lot of space in the chat and partly hides the conversation. Let users collapse or hide it when they do not need it. | UI/UX suggestion, not required by the SRS | #127, PR #128 |
| 3 | **Notification count.** The number next to the notification icon is partly cut off. Adjust its position or spacing so the whole number is visible. | UI/UX suggestion, not required by the SRS | #125, PR #126 |

Notes on the follow-up:

- Item 1: Team 14 notes that SRS v1.0 does not require password recovery. Password reset is
  FR-AUTH-10 in SRS v1.1, added after decision 3 of the
  [10 November meeting](2026-11-10-client-meeting.md). The on-screen code applies only to the
  evaluation accounts that show their signup code (`PUBLIC_EVALUATION_SIGNUP`). Ordinary accounts
  keep receiving their codes by email.
- Item 3: in Team 5's checks the clipped number was the unread count beside the Messages icon in the
  collapsed desktop navigation. The count on the notification bell showed in full.

## Follow-up

- Team 5 tracks each item in the issue above and lets Team 14 know when the fixes are deployed.
- Email delivery stays set aside. Codes for evaluation accounts are shown on screen.
