# Bug Beacon browser SDK

Use Node.js 24 and npm. From the repository root, run

```sh
npm ci
npx playwright install chromium firefox webkit
npm run check
```

The check runs formatting, type-aware lint, TypeScript, protocol fixtures, the build, unit tests and Playwright.
Keep direct dependencies pinned and commit `package-lock.json` with manifest changes.

- Keep the public exports in `package.json` compatible. See [INSTALL.md](INSTALL.md) for integration examples.
- Keep the hosted form and `src/protocol.ts` in sync. Validate the sender window and origin before accepting messages. Update shared vectors and their checksum together when the contract changes.
- Run `npm run build` after source changes and commit the generated `dist/` files. CI checks for drift.
- Keep authored files within 20,000 bytes. Use only synthetic data in tests. Report security issues privately via [SECURITY.md](SECURITY.md).
