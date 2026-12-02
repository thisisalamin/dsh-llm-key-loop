# Changelog

## 2.4.2
- Releases are now published to npm and GitHub automatically from version tags.

## 2.4.1
- Package metadata and README opening for discoverability; package can now be published to npm.

## 2.4.0
- Package renamed to `dsh-llm-key-loop` (was `@local/llm-key-loop`).
- New **Key Loop page** in the left menu: providers on the left, one merged row per key with usage, badges, test and remove; click a key for details.
- Red/amber/green provider dot reflects the key in use, not every backup key.
- Fix: DeepSeek keys are now found under `DEEPSEEK_API_KEY`; the DeepSeek Account entry is hidden.
- Fix: key test no longer reports a false error when a provider answers a 1-token chat with a server error.
- Settings → Models shows a short pointer to the new page.

## 2.3.x
- Per-provider key rotation, status-line usage, model-menu **Key** row, local usage counting for providers without a usage API.
