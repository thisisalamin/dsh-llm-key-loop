# Key Loop for DeepSeek Harness

Use several API keys for one model provider, and switch between them when one runs out.

- **Automatic switching:** when the key in use hits its limit, is rejected, or is rate-limited, the next key takes over and the request is retried. Order: Main key → Key 1 → Key 2 → … If every key fails in one message, it stops and shows the error. It never switches to a different provider.
- **Manual choice:** model menu → **Key** → pick a key. Automatic switching pauses until you pick **Default** again.
- **Usage in the status line** under the message box, for example `Key 1 · 74%`. Click it to see every key's usage and when it resets.
- **Key Loop page (key icon in the left menu):** providers are listed on the left with their key count and usage. Click one to see each key's usage bars, add or remove keys, see which key is in use (**Active**), which failed (**Limit**, **Rejected**, **Throttled**), and test a key with the 🔌 button. The icon turns green when the key works.

Keys stay in DeepSeek Harness's own credential store (`~/.dsh/.credentials.yaml`). The browser panel only sees masked previews, and the plugin never logs key values.

## Install

Requires DeepSeek Harness 0.2.x.

**Desktop app:** Plugins → **Add** → enter the path to the file, for example
`/Users/you/Downloads/dsh-llm-key-loop-2.4.0.tgz`, then quit and reopen the app.

**Terminal:**

```sh
dsh plugin --profile desktop add /path/to/dsh-llm-key-loop-2.4.0.tgz
```

If you already use `@m1khal3v/dsh-llm-key-rotation`, disable or uninstall it first, so only one plugin switches keys.

## Set up

1. Add your provider in **Settings → Models** as usual, with its normal API key.
2. Click the **key icon** in the left menu (Key Loop) → pick the provider.
3. Paste each extra key and click **Add key**. Click 🔌 on a key to test it.

That's all. The key you entered in Models becomes the **Main key**.

## Providers

Key Loop works with **any provider you have set up in Settings → Models**: the keys are rotated per provider, and a provider never falls back to a different one. That includes OpenAI, Anthropic, Google, DeepSeek, OpenRouter, Mistral, xAI, Groq, Together AI, Fireworks, Cerebras, Moonshot, Zhipu, MiniMax, Token Harbor, ClinePass, Xiaomi MiMo, River AI, and any OpenAI-compatible endpoint.

## What usage shows

What you see next to each key depends on what the provider lets an API key read:

| Provider offers a usage API for keys | Provider does not |
|---|---|
| Usage bars for each limit window (5-hour, weekly, monthly, plan credits) with the reset time, read from the provider's own read-only API about once a minute. | Requests and tokens counted by this app today, per key (resets at local midnight). Enter a daily request limit to see a percentage. |
| Built-in readers today: Token Harbor, Xiaomi MiMo Token Plan, ClinePass. More are easy to add (see [CONTRIBUTING.md](CONTRIBUTING.md)). | Every other provider, including most pay-as-you-go APIs such as OpenAI, Anthropic, DeepSeek and OpenRouter. |

The local count only covers requests made from this app. It is stored as numbers only in `~/.dsh/llm-key-loop-counts.json`.

## Logs

The plugin prints lines tagged `[llm-key-loop]` when the app is started from a terminal, and writes a status summary without key values to `~/.dsh/llm-key-loop-status.json`.
