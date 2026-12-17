# RELAY — Lead Operations

[Open the live demo](https://grisha8607.github.io/relay-lead-ops/)

![Lead queue and draft review panel](preview.jpg)

RELAY organizes incoming project requests, extracts key details, and gives a reviewer a place to prepare and approve a reply.

- Search and filter the lead queue.
- Review the original request alongside its category, budget and deadline.
- Edit, approve, reopen or copy a reply and inspect its activity history.
- Run a local SQLite workspace with optional inbound Telegram polling. A Telegram update and its lead are recorded in the same transaction so repeated deliveries cannot create duplicate leads.

## Run locally

Requires Node.js 24. From this directory run:

```sh
node server.mjs
```

Open http://127.0.0.1:8789. The local workspace starts empty. Set RELAY_SEED=1 for example leads, or use /?demo=1 for browser-only sample data. The local server binds to loopback and is designed for one trusted operator. It requires separate authentication and deployment controls before hosting on a shared network.

Set RELAY_TELEGRAM_TOKEN in the server process environment to receive private bot messages. Use a dedicated test bot without a webhook or another active poller. Do not commit credentials. RELAY_DB can override the default SQLite pathname and PORT can change the local port.

## Portfolio demo

The static demo uses sample leads and stores changes in the current browser. Extraction and drafts use deterministic rules. No model or account is required. Telegram delivery requires a bot token and the local server. Approving a draft enables copying it; replies are never sent automatically.

## Agent workspace

The browser demo includes a rules-based agent preview. It shows extraction, a summary, and a draft entering human review, without live model inference.

The local server supports real inference through Ollama on port 11434. Install and start Ollama, download a compatible local model, set RELAY_OLLAMA_MODEL to its installed name, then restart the Node server. Select a lead and click Analyze request. The server validates structured model output before saving it, and preserves the previous result if inference fails. The model cannot execute customer instructions or send replies through the application.
