# Key Loop for DeepSeek Harness

[![CI](https://github.com/thisisalamin/dsh-llm-key-loop/actions/workflows/ci.yml/badge.svg)](https://github.com/thisisalamin/dsh-llm-key-loop/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/dsh-llm-key-loop.svg)](https://www.npmjs.com/package/dsh-llm-key-loop)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

Use several API keys for one model provider in DeepSeek Harness (DSH), switch between them automatically when a key hits its quota or rate limit, and see how much each key has used.

**Why Key Loop?** Running out of quota on one API key should not stop your work. Key Loop keeps a list of keys per provider (Main key → Key 1 → … → Key 9), moves to the next one when the current key fails, and shows each key's usage in one place. Other DSH plugins can rotate keys; Key Loop also gives you:

- a **Key Loop page** in the left menu with usage bars, status badges and a connection test for every key,
- **usage under the message box** and a **Key** row in the model menu to choose a key by hand,
- **request and token counting** for providers that do not report usage to an API key,
- a strict rule that it **never switches to a different provider**.

## Features

- **Automatic switching.** When the key in use hits its limit, is rejected, or is rate-limited, the next key takes over and the request is retried. Order: Main key → Key 1 → Key 2 → … → Key 9. If every key fails in one message, it stops and shows the error. It **never** switches to a different provider.
- **Key Loop page** in the left menu: every provider with its keys, usage bars, status badges and a connection test. Click a key for details. Add or remove keys in place.
- **Usage under the message box**, for example `Key 1 · 74%`. Click it to see every key's usage and reset time.
- **Switching options** (Key Loop page → a provider → Switching; all off by default): switch early at 80/90/95 percent, go back to the Main key after a reset, daily request and token limits per key, desktop notifications, and an "all keys used up, usable again in …" message. Keys can be given short names.
- **Manual choice.** Model menu → **Key** → pick a key. Automatic switching pauses until you choose **Default** again.
- **Safe by design.** Keys stay in DSH's own credential store. The browser UI only ever sees masked previews, and the plugin never logs key values.

## Install

Requires DeepSeek Harness `>=0.2.1-rc.5 <0.3.0`.

**Desktop app:** Plugins → **Add** → enter the path to the `.tgz` (download it from [Releases](https://github.com/thisisalamin/dsh-llm-key-loop/releases) or build it yourself below), then quit and reopen the app.

**Terminal (from npm, recommended):**

```sh
dsh plugin --profile desktop add dsh-llm-key-loop
```

Or from a downloaded file:

```sh
dsh plugin --profile desktop add /path/to/dsh-llm-key-loop-<version>.tgz
```

**From source:**

```sh
git clone https://github.com/thisisalamin/dsh-llm-key-loop.git
cd dsh-llm-key-loop
npm pack          # creates dsh-llm-key-loop-<version>.tgz
```

If you also use `@m1khal3v/dsh-llm-key-rotation`, disable it first so only one plugin switches keys.

## Set up

1. Add your provider in **Settings → Models** as usual, with its normal API key. That key becomes the **Main key**.
2. Open **Key Loop** from the left menu and pick the provider.
3. Paste each backup key and click **Add key**. Use the 🔌 button to test a key; it turns green when the key works.

## Providers

Key Loop rotates keys for providers you have set up in **Settings → Models**, and it never falls back to a different provider. A provider is picked up when its key is stored under `<PROVIDER_ID>_API_KEY` (the provider id in capitals, dashes turned into underscores, for example `token-harbor` → `TOKEN_HARBOR_API_KEY`), which is what Models uses for providers you add there. DeepSeek, whose id differs from its key name, is mapped explicitly.

**Tested with:** Token Harbor, ClinePass, Xiaomi MiMo, River AI, DeepSeek and Anthropic.

Other providers that follow the same naming (OpenAI, OpenRouter, Mistral, Groq, Together AI, Fireworks, Moonshot, MiniMax, any OpenAI-compatible endpoint, …) should work but have not been tested. If one is not picked up, please [open an issue](https://github.com/thisisalamin/dsh-llm-key-loop/issues/new/choose) with the provider id and the name of its key reference.

## What usage shows

What you see next to each key depends on whether the plugin has a usage reader for that provider:

| Provider has a built-in usage reader | No reader yet |
|---|---|
| Usage bars for each limit window (5-hour, weekly, monthly, plan credits) with the reset time, read from the provider's own read-only API about once a minute. | Requests and tokens counted by this app today, per key (resets at local midnight). Enter a daily request limit to see a percentage. |
| Today: Token Harbor, Xiaomi MiMo Token Plan, ClinePass. More can be added (see [CONTRIBUTING.md](CONTRIBUTING.md)). | Every other provider. Some APIs, such as Anthropic's pay-as-you-go keys, do not report usage to an API key at all. |

The local count only covers requests made from this app. It is stored as numbers only in `~/.dsh/llm-key-loop-counts.json`.

## How it works

Per provider, the plugin uses these credential references:

| Reference | Meaning |
|---|---|
| `<PROVIDER>_API_KEY` | The key in use. The plugin writes only here. |
| `<PROVIDER>_API_KEY_DEFAULT` | The Main key (saved from the key in use when the plugin first starts). |
| `<PROVIDER>_API_KEY_CHAIN_1..9` | Backup keys. |

The server half listens on the agent loop's `agent/request-error` hook, classifies the failure (rejected, out of quota, rate-limited), moves to the next key and retries. The browser half renders the page, the status line and the model-menu row, and talks to the server through credential references only.

To exclude a provider, set `providers: { some-provider: { enabled: false } }` in the plugin's `config` (see `cordis.patch.yml`).

## Logs and files

- Lines tagged `[llm-key-loop]` are printed when the app is started from a terminal.
- `~/.dsh/llm-key-loop-status.json` holds a status summary with no key values.
- `~/.dsh/llm-key-loop-counts.json` holds the local request and token counts.

## Development

```sh
npm test         # unit tests (node:test, no dependencies)
npm run check    # syntax check of both files
npm pack         # build the installable .tgz
```

Source layout: `index.js` (server), `client.js` (browser UI), `cordis.patch.yml` (plugin registration), `locale/` (strings), `docs/` (long description shown in the app).

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and please follow the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Alamin
