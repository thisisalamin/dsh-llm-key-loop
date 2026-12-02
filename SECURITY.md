# Security policy

This plugin handles API keys, so security reports are taken seriously.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private reporting instead: **Security → Report a vulnerability** on this repository. Include the steps to reproduce and the impact. You can expect a first reply within a few days.

## What the plugin promises

- Keys live only in DeepSeek Harness's credential store.
- The browser UI receives masked previews only; full keys never reach it.
- Key values are never logged or written to the status and count files.
- Usage requests are read-only and go only to the provider the key belongs to.

If you find a way to break any of these, that is a vulnerability.
