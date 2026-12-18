# Changelog

## 0.1.0

- Credential restricted to this node and its tool variant; redirects are not followed.
- Audio sends `text` unless the model takes `prompt`; `count` and `prompts` refused.
- Wait for Completion retries transient poll failures and names the job id on failure.

- First release: Video, Image and Audio (Generate, Estimate Cost, Get, Wait for Completion), Account (Get Balance), Model (List Models).
- Credential with a "Max Tokens per Call" ceiling the node enforces before any request.
- Automatic Idempotency-Key per execution, node, run and item.
