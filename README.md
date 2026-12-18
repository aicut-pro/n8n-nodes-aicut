# n8n-nodes-aicut

n8n community node for [aicut](https://aicut.pro): generate AI video, images and audio from a workflow or an AI Agent, price a job first, check your token balance.

[Installation](https://docs.n8n.io/integrations/community-nodes/installation/) in n8n: Settings, Community Nodes, install `n8n-nodes-aicut`.

## Credentials

Create the **aicut API** credential with:

- **API Key**: an aicut API key (`ak_live_...`). Use a key **without publish rights**: this node never posts to social accounts, so it does not need that scope.
- **Max Tokens per Call**: the most tokens one Generate call may spend (default 100). The node refuses any larger **Max Tokens** before sending a request. An AI Agent using the node as a tool cannot change this number.

Which key you get decides what the node can do:

- A key made on the account settings screen can **read and create** only. It cannot publish posts.
- A runbook key (issued by support) is **full access**, publish included. Do not use one here.

**Restrict where the key can go.** The credential is marked so that only this node (and its AI Agent tool variant) may use it; the HTTP Request node cannot. Older n8n versions ignore that flag, so also set the credential's **Allowed HTTP Request Domains** to `api.aicut.pro`.

Until the key screen in account settings is public, get a key from support@aicut.pro.

The credential test calls `GET /v1/me`. The host is fixed to `https://api.aicut.pro`.

## Operations

| Resource            | Operations                                        |
| ------------------- | ------------------------------------------------- |
| Video, Image, Audio | Generate, Estimate Cost, Get, Wait for Completion |
| Account             | Get Balance                                       |
| Model               | List Models                                       |

- **Generate**: pick a model (loaded from `GET /v1/models`), a prompt and a required **Max Tokens**. Other model fields (`aspect_ratio`, `resolution`, `duration`, ...) go in **Additional Fields (JSON)**; List Models shows what each model takes. **Wait for Completion** (on by default) polls every 15 seconds, up to 30 minutes (rate limits and server errors while polling are retried), and returns the finished job with its `url`. A failed job is an error.
- **Audio**: the Prompt field is sent as `text` for speech and sound-effect models (they refuse `prompt`), and as `prompt` for models that publish it. Speech models also need `voice` in Additional Fields (list voices with `GET /v1/voices`). `count` and `prompts` are not supported: one input item makes one job.
- **Estimate Cost**: the same body with `estimate_only`: the price and your balance, nothing created, nothing spent.
- **Get / Wait for Completion**: read or wait on a job by ID.

## Spending limits

**Max Tokens per Call** is per call, not per workflow: a loop or an input list of N items can spend up to N times it. Size your workflows with that multiplication in mind, and use Estimate Cost first when in doubt.

## Safe retries

Every Generate sends an `Idempotency-Key` of `n8n:` plus a SHA-256 of instance, workflow, execution, node, run and item. A retried item replays the same job; a different item or run is a new job. The hash also covers the request body (model, prompt or text, Max Tokens, additional fields), so a changed prompt is a new job.

**Retrying a failed execution from the n8n UI is a new execution, so it buys again.** To make a retry replay the same job, set Options > Idempotency Key to a stable expression (for example a record ID from your trigger). The node appends the item number, so each item still gets its own key.

## Use as an AI Agent tool

The node is `usableAsTool`. The agent can choose model, prompt and Max Tokens, but never above the credential's ceiling.

## Not included

No trigger node yet: aicut has no completion webhooks. Use Wait for Completion.

## License

MIT
