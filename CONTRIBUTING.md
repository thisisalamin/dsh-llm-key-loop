# Contributing

Thanks for helping! Bug reports, fixes, new provider support and documentation improvements are all welcome.

## Report a bug or request a feature

Open an [issue](../../issues/new/choose). For bugs include your DeepSeek Harness version, the provider, what you expected and what happened. **Never paste API keys** — masked previews like `sk-…bO_8` are fine.

## Set up

```sh
git clone https://github.com/thisisalamin/dsh-llm-key-loop.git
cd dsh-llm-key-loop
npm test
```

There are no runtime dependencies. To try changes in the desktop app, link the folder in your DSH profile (`"dsh-llm-key-loop": "link:/path/to/dsh-llm-key-loop"` in `~/.dsh/profiles/desktop/package.json`), then quit and reopen DSH.

## Add usage for a provider

Providers that expose usage for an API key are listed in `USAGE_SOURCES` in `index.js`. Each entry has:

- `match` — a regex tested against the provider's base URL host,
- `url(ep)` — the read-only usage endpoint,
- `parse(data)` — returns windows `{ kind, pct, spent, resetAt }` where `kind` is `h` (5-hour), `w` (weekly), `m` (monthly), `p` (plan) or `d` (daily).

Add a test for `parse` if you can, and mention the provider's docs in the pull request.

## Pull requests

- Keep changes focused; one topic per pull request.
- Run `npm test` and `npm run check` before pushing.
- Never log or display a full key. The UI must only receive masked previews.
- Update the README and `CHANGELOG.md` when behaviour changes.

By contributing you agree your work is released under the [MIT License](LICENSE).

## Releasing (maintainers)

1. Bump `version` in `package.json` and add a `CHANGELOG.md` entry.
2. Commit and push to `main`.
3. Tag and push: `git tag vX.Y.Z && git push origin vX.Y.Z`.

The `Publish` workflow checks the tag matches `package.json`, runs the tests, publishes to npm with trusted publishing and creates the GitHub release with the installable `.tgz`.
