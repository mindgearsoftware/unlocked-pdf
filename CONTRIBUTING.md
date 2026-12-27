# Contributing

Bug reports, ideas and pull requests are welcome.

## Reporting a bug

Open an issue with the bug template. Say what you did, what you expected and what happened, plus your browser or
Android version. If a specific PDF triggers the bug, attach it only if it contains nothing private; a small file
that reproduces the problem is best.

Security problems go by e-mail, not in public issues: see `SECURITY.md`.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Run `npm ci`, then make your change.
3. Run `npm test` and `npm run build` before you open the pull request. Both must pass.
4. Keep each pull request to one change, and describe what it does and why.

A few rules the code follows:

- Everything runs on the user's device. No code may send a document, or anything read from it, to a server.
- No trackers, analytics or third-party requests on the website.
- Every user-visible string goes into all the dictionaries in `src/i18n/`. If you can't translate one, copy the
  English text and say so in the pull request.
- New dependencies must have a licence compatible with the AGPL-3.0 (MIT, BSD, Apache-2.0, ISC, MPL-2.0, OFL for
  fonts). Add them to `THIRD_PARTY_LICENSES.md`.

## License of contributions

By contributing, you agree that your contribution is licensed under the GNU Affero General Public License, version 3
or later, with the additional permission described in `NOTICE`.
