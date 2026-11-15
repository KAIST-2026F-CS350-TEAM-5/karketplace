## Related issue and requirements

- Closes #
- SRS requirements: (for example FR-EX-01, FR-TRANS-02, BR-04)
- SDD sections: (for example 5.5.1, 5.7.3)

## Summary of changes

-

## Design and document sync

- [ ] API contract changed → contracts package and SDD 5.4.2 updated
- [ ] States, entities or flows changed → `docs/uml/` and the SDD updated
- [ ] Requirement changed → change-request issue linked and SRS updated

## Reviewer checklist (the reviewer ticks these and comments on the code)

- [ ] **Requirements**: meets the issue's Given-When-Then criteria and the SRS business rules (BR)
- [ ] **Permissions and errors**: server-side identity, ownership and participant checks (SDD 5.7.2); invalid state transitions refused; safe errors
- [ ] **Duplication and module boundaries**: no duplicated logic; other modules used only through their public services
- [ ] **Readability and conventions**: clear names, no `any`, consistent style
- [ ] **Tests**: success path plus failure and edge cases (no permission, duplicate request); a regression test for a bug fix
