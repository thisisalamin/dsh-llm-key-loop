# Key Loop for DeepSeek Harness

Use several API keys for one model provider, and switch between them when one runs out.

- **Automatic switching:** when the key in use hits its limit, is rejected, or is rate-limited, the next key takes over and the request is retried. Order: Main key → Key 1 → Key 2 → … If every key fails in one message, it stops and shows the error. It never switches to a different provider.
- **Manual choice:** model menu → **Key** → pick a key. Automatic switching pauses until you pick **Default** again.
- **Usage in the status line** under the message box, for example `Key 1 · 74%`. Click it to see every key's usage and when it resets.
- **Key Loop page (key icon in the left menu):** providers are listed on the left with their key count and usage. Click one to see each key's usage bars, add or remove keys, see which key is in use (**Active**), which failed (**Limit**, **Rejected**, **Throttled**), and test a key with the 🔌 button. The icon turns green when the key works.

Keys stay in DeepSeek Harness's own credential store (`~/.dsh/.credentials.yaml`). The browser panel only sees masked previews, and the plugin never logs key values.

## Install

Requires DeepSeek Harness `>=0.2.1-rc.5 <0.3.0`.

**Desktop app:** Plugins → **Add** → enter the path to the file, for example
`/Users/you/Downloads/dsh-llm-key-loop-2.4.0.tgz`, then quit and reopen the app.

**Terminal (from npm, recommended):**

```sh
dsh plugin --profile desktop add dsh-llm-key-loop
```

If you already use `@m1khal3v/dsh-llm-key-rotation`, disable or uninstall it first, so only one plugin switches keys.

## Set up

1. Add your provider in **Settings → Models** as usual, with its normal API key.
2. Click the **key icon** in the left menu (Key Loop) → pick the provider.
3. Paste each extra key and click **Add key**. Click 🔌 on a key to test it.

That's all. The key you entered in Models becomes the **Main key**.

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

## Logs

The plugin prints lines tagged `[llm-key-loop]` when the app is started from a terminal, and writes a status summary without key values to `~/.dsh/llm-key-loop-status.json`.
