# Key Loop for DeepSeek Harness

[![CI](https://github.com/thisisalamin/dsh-llm-key-loop/actions/workflows/ci.yml/badge.svg)](https://github.com/thisisalamin/dsh-llm-key-loop/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

Use several API keys for one model provider in DeepSeek Harness (DSH), and switch between them automatically when one runs out.

## Features

- **Automatic switching.** When the key in use hits its limit, is rejected, or is rate-limited, the next key takes over and the request is retried. Order: Main key → Key 1 → Key 2 → … → Key 9. If every key fails in one message, it stops and shows the error. It **never** switches to a different provider.
- **Key Loop page** in the left menu: every provider with its keys, usage bars, status badges and a connection test. Click a key for details. Add or remove keys in place.
- **Usage under the message box**, for example `Key 1 · 74%`. Click it to see every key's usage and reset time.
- **Manual choice.** Model menu → **Key** → pick a key. Automatic switching pauses until you choose **Default** again.
- **Safe by design.** Keys stay in DSH's own credential store. The browser UI only ever sees masked previews, and the plugin never logs key values.

## Install

Requires DeepSeek Harness `0.2.x`.

**Desktop app:** Plugins → **Add** → enter the path to the `.tgz` (see [Releases](../../releases) or build it yourself below), then quit and reopen the app.

**Terminal:**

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

Key Loop works with **any provider you have set up in Settings → Models**: the keys are rotated per provider, and a provider never falls back to a different one. That includes OpenAI, Anthropic, Google, DeepSeek, OpenRouter, Mistral, xAI, Groq, Together AI, Fireworks, Cerebras, Moonshot, Zhipu, MiniMax, Token Harbor, ClinePass, Xiaomi MiMo, River AI, and any OpenAI-compatible endpoint.

## What usage shows

What you see next to each key depends on what the provider lets an API key read:

| Provider offers a usage API for keys | Provider does not |
|---|---|
| Usage bars for each limit window (5-hour, weekly, monthly, plan credits) with the reset time, read from the provider's own read-only API about once a minute. | Requests and tokens counted by this app today, per key (resets at local midnight). Enter a daily request limit to see a percentage. |
| Built-in readers today: Token Harbor, Xiaomi MiMo Token Plan, ClinePass. More are easy to add (see [CONTRIBUTING.md](CONTRIBUTING.md)). | Every other provider, including most pay-as-you-go APIs such as OpenAI, Anthropic, DeepSeek and OpenRouter. |

The local count only covers requests made from this app. It is stored as numbers only in `~/.dsh/llm-key-loop-counts.json`.

## How it works

Per provider, the plugin uses these credential references:

| Reference | Meaning |
|---|---|
| `<PROVIDER>_API_KEY` | The key in use. The plugin writes only here. |
| `<PROVIDER>_API_KEY_DEFAULT` | The Main key (saved from the key in use on first switch). |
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
