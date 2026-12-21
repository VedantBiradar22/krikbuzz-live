# Architecture

## Data flow

```mermaid
flowchart LR
    B[Browser and offline scorecard] --> W[Cloudflare Worker]
    W --> A[Static assets]
    W --> D[Durable Object: demo]
    T[Recurring alarm] --> D
    D --> S[(SQLite)]
    D -->|Committed ball, chat, ranking| C[WebSocket clients]
    D -->|Bounded asynchronous requests| G[Gemini API]
```

The frontend uses browser JavaScript and CSS. A SQLite-backed Durable Object is the sole owner of the match, the sequence, predictions and WebSocket connections. A 2.5-second alarm produces deliveries and schedules itself again. A scheduled Worker bootstraps the room. Five-over matches loop rapidly, letting judges see both innings, prediction settlement and a new cycle. The feed is labelled simulated.

## Data model

| Table | Keys and purpose |
| --- | --- |
| balls | Integer sequence, immutable delivery event and resulting engine state |
| users | UUID and unique email, salted password digest, role |
| sessions | SHA-256 token hash, user ID and expiry |
| predictions | Composite cycle, innings, over and user ID, bucket, points, state |
| rankings | User ID with cumulative points, exact predictions and prediction count |
| chat | Integer ID, user ID, name, text and timestamp |
| throttles | Hashed subject and route, time window and count |

The simulator commits the delivery and awards due predictions within one transaction. The next sequence and current match state are restored from the last row after restart. Predictions have a database uniqueness constraint and chat lookups use a user/time index. SQL uses bound values.

## Reconnecting fans

The browser stores the last applied sequence. On connection the socket is marked replaying. The server queries events strictly after its cursor, sends them in order and repeatedly checks a fresh high-water mark. When caught up, the server switches the socket into live mode without an await between the check and switch, avoiding gaps. The client deduplicates and reconnects if a gap appears. HTTP history has the same exclusive cursor and streams bounded batches for long histories. The first visit loads recent balls; returning fans retain their cursor.

## Scoring and predictions

Wides and no-balls are extras and do not consume legal balls. A no-ball creates a free hit. Six legal deliveries complete an over. Ten wickets, the scheduled number of overs or a successful chase finish an innings. The following delivery begins the next innings or cycle. An unfinished terminal over is scored from its actual deliveries; forecast overs that never occur are cancelled.

The prediction target identifies the next unstarted over, including the next innings when appropriate. The server enforces the lock even on an illegal first delivery. One correct band earns ten points, an adjacent band three points and the far band zero. Awards are persisted exactly once.

## AI grounding

The model is excluded from scoring. Gemini creates a bank of commentary lines from the finite delivery outcomes; each line is validated and reused only with its corresponding outcome. The project includes a validated bank generated from synthetic delivery facts on 21 December 2026, so the demo does not depend on one model request per ball. The runtime can fill missing validated lines asynchronously. Each delivery receives immediate commentary and source provenance. If no valid model line is available, a deterministic grounded line remains.

Gemini can classify a supported question into a known intent. All numeric answers and player names come from the stored snapshot, last delivery or rankings, and each answer includes the sequence used. Unknown questions are refused. Chat uses a local abuse filter followed by Gemini classification when available. A persistent daily request cap and retry delay protect free API usage. Three innings highlight facts are calculated and presented using model-selected ordering when available.

## Trade-offs and scaling

The app uses platform Web Crypto password hashing and random opaque sessions to satisfy the contest's exact endpoint contract without a separate authentication service. A commercial app should evaluate a managed identity provider, account recovery and stronger bot protection. Public chat text may be sent to Gemini for moderation; avoid sharing personal or confidential information.

The 2.5-second interval means approximately 34,560 balls per day. A delivery row and alarm scheduling imply about 69,120 writes/day before user activity. Cloudflare Free currently includes 100,000 Durable Object requests and 100,000 rows written daily and 5 GB SQLite storage. Actual quotas and retention require monitoring. A sustained public workload may exceed free limits.

At 100,000 fans, outgoing WebSocket fan-out and slow clients would stress the match owner first. A scaled version would keep the single authoritative producer, distribute events through regional relays, store indexed history for replay, isolate chat and ranking workloads, and scale based on measured latency and utilization. The 50-client local test is evidence for its measured load only.

References: [Cloudflare pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [WebSocket hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), [Gemini API setup](https://aistudio.google.com/docs/get-started).
