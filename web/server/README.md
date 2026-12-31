# Amanda's session server

One small Node service. It serves the page, hands out short-lived tokens, and holds one conversation per
WebSocket. The phone draws the face and makes the voice; this only sends words and performance directions.
The Anthropic key stays here. No sound crosses this wire in either direction.

## Messages

Two steps: get a token over HTTP, then talk over a WebSocket.

### 1. Get a token

    POST /api/session            (no body, no custom headers, credentials: 'omit')
    200 { "token": "...", "expiresInS": 120, "ws": "/ws" }

Resolve `ws` against the server's address (`new URL(ws, serverBase)`, then `https:` -> `wss:`). A token starts one
conversation, once, within two minutes. Get it on the tap, or just before; not at page load.

Any failure is `{ "error": { "code", "message", "retryAfterS"? } }`:

| Status | `code` | Meaning |
|---|---|---|
| 403 | `origin` | This website is not on the server's list |
| 429 | `rate` | Too many conversations from this address; try after `retryAfterS` |
| 503 | `busy` | Every place is taken; try after `retryAfterS` |
| 503 | `resting` | Today's budget is spent. She is back at 00:00 UTC (`retryAfterS`) |
| 503 | `unavailable` | The server has no key, or is shutting down |

### 2. The socket

Text frames, one JSON object each. Two kinds arrive, told apart by one field:

- has **`event`**: a protocol v1 envelope, exactly as in `avatar-orchestrator/PROTOCOL.md`. Hand it to `emit` / presence.
- has **`type`**: one of the session messages below.

Ignore any `type`, `event` or field you do not know.

#### Client to server

| `type` | Fields | When |
|---|---|---|
| `hello` | `token`, or `resume` from an earlier `ready`; `greeted` (boolean) | First frame, within 5 s of opening. `greeted: true` if she says the standard greeting (`ready.greeting`), so Claude knows she has already said hello. |
| `user` | `turn` (integer, higher than any before), `text` | What the person said or typed. Starts a reply. |
| `interrupt` | `turn`, `heard` (string) | The person spoke over her. Send it at once, before you have the words they said. Stops the reply if it is still coming, and records only `heard`. |
| `end` | none | The person left. |

`heard` is the part of the reply that was really audible, in the reply's own words (`voice.stop()`'s `heardText`, but
as written: "Dr. Patel", not "Doctor Patel"). `""` means nothing was heard. The server keeps the matching beginning of what it
sent, cut at a whole word, so nothing she did not generate can be put in her mouth. Case, spaces and punctuation do not matter.

You may send `interrupt` after `done` too: text finishes long before her voice does. Valid until the next `user`. If you never send
one, the reply counts as heard in full. A `user` while a reply is still streaming gets `error` `turn`; interrupt first.

#### Server to client

| `type` | Fields | Meaning |
|---|---|---|
| `ready` | `resume` (string), `resumed` (boolean), `turn` (integer), `greeting` (string), `limits` `{ textChars, turnsLeft, idleS, secondsLeft }` | Go. Keep `resume`; number the next turn above `turn`. |
| `delta` | `turn`, `text` | The next piece of the reply. Feed it to `onText`. |
| `done` | `turn`, `stop`, `say`? | Exactly one per `user` that was accepted, always the last message of that turn. |
| `error` | `code`, `message`, `fatal`, `turn`? | Something you sent was refused. With `turn`, that `user` was not accepted and gets no `done`: settle its `think()` here. `fatal: true` is followed by a close. |

`done.stop`:

| `stop` | What to do |
|---|---|
| `end` | Normal. |
| `length` | Cut off at the length limit. Speak what came. |
| `interrupted` | Answer to your `interrupt`. |
| `refusal` | Claude declined. **Cancel anything of this turn not yet spoken**, then speak `say`. |
| `error` | Claude failed or was too slow. Speak what came, then `say`. |
| `limit` | This conversation, this address or today is used up. Speak `say`; a close follows. |

`say` is one short line for her to speak, present on `refusal`, `error` and `limit`. Claude is not told she said it.

`error.code`: `hello` (bad, late or reused token; get a new one), `message` (not JSON, wrong shape, too long), `turn` (wrong
turn number, or a reply is still streaming), `rate` (talking too fast; the turn number may be used again), `ended` (`resume` is too old; start a
new one), and in answer to `hello` also `busy`, `resting` and `unavailable` as in the table above.

Close codes: `1000` ended, `1001` server restarting, `1009` frame too big, `4001` token, `4002` too many bad messages, or more than 100 in 10 seconds, `4008` idle,
`4009` the same conversation was opened elsewhere, `4010` limit reached, `4011` not reading fast enough.
Reconnect with `resume` after any other close (`1006`: the phone changed network) and after `1001` or `4011`; the conversation is kept
for 2 minutes. A reply that was streaming when the socket dropped is ended there: finish speaking what you have.
`resume` can be used repeatedly, but only while the server process lives. After `ended`, get a new token.

#### Protocol v1 envelopes this server sends

| Event | When |
|---|---|
| `avatar.reset`, `session.started` | Right after `ready`, in that order. On a resume, also the last `performance.update`. |
| `assistant.thinking_started` | A `user` was accepted. |
| `assistant.thinking_ended` | Before the first `delta`, or before `done` if there was none. |
| `performance.update` | The emotion classifier's answer, usually 0.5 to 1.5 s after the 120th character of the reply. At most one per turn, never after an `interrupt`. |
| `session.ended` | Before a deliberate close. `reason`: `user_left`, `idle`, `limit`, `replaced`, `shutdown`. |

**The client owns everything only it can know**: `user.*`, `speech.*`, `gaze.set_target`, and the per-state `performance.update`s
(listening, thinking, speaking, settling). `thinking_*` is safe to receive twice, or drop ours if the brain sends its own.
Hold a `performance.update` that arrives before her voice has started until `speech.started`, and drop one that arrives after her
voice has ended, as the desktop version does.

#### A whole exchange

    > {"type":"hello","token":"eyJ...","greeted":true}
    < {"type":"ready","resume":"eyJ...","resumed":false,"turn":0,"greeting":"Hi, I'm Amanda...","limits":{...}}
    < {"version":1,"event":"avatar.reset","timestamp":1788967200.1,"payload":{}}
    < {"version":1,"event":"session.started","timestamp":1788967200.1,"payload":{"session_id":"s_4k2..."}}
    > {"type":"user","turn":1,"text":"What was the weather like?"}
    < {"version":1,"event":"assistant.thinking_started","timestamp":...,"payload":{}}
    < {"version":1,"event":"assistant.thinking_ended","timestamp":...,"payload":{}}
    < {"type":"delta","turn":1,"text":"It rained most of"}
    < {"type":"delta","turn":1,"text":" the morning, then it cleared up."}
    < {"type":"done","turn":1,"stop":"end"}
    < {"version":1,"event":"performance.update","timestamp":...,"payload":{"preset":"warm","intensity":0.2,"transition_ms":450}}
    > {"type":"interrupt","turn":1,"heard":"It rained most of the"}
    > {"type":"user","turn":2,"text":"Sorry, where was this?"}

`interrupt` after `done` gets no answer. `think()`'s abort signal maps to `interrupt`; resolve `think()` on `done` or on a close.

## Settings

All from the environment. A value that makes no sense is ignored with a warning.

| Variable | Default | |
|---|---|---|
| `ANTHROPIC_API_KEY` | none | Without it the page is served and conversations are refused. Read only from the environment; never logged or sent out. |
| `TOKEN_SECRET` | random | Signs tokens. Unset is fine for one process: a restart ends every conversation anyway. |
| `ADMIN_TOKEN` | none | 16 characters or more. Turns on `GET /api/stats` (`Authorization: Bearer ...`): today's spend, conversations, memory. |
| `PORT` | 8080 | |
| `HOST` | 0.0.0.0 | |
| `STATIC_DIR` | `../dist` | The built page. |
| `PUBLIC_ORIGIN` | none | This server's own address, `https://amanda.example`. **Set it in production.** Until then, "own page" is judged by the Host header. |
| `ALLOWED_ORIGINS` | none | Other sites that may use her, comma separated: `https://a.com, https://*.b.com`, or `*` for any. Also decides who may put the page in a frame. |
| `CLIENT_IP_HEADER` | none | The header in which the host puts the visitor's address, for example `fly-client-ip`. Set only if the host always overwrites it. |
| `TRUSTED_PROXIES` | 0 | Otherwise: how many proxies append to `X-Forwarded-For`. Cloud Run: 1. If neither is set behind a proxy, all visitors share one address and its limits. |
| `STATE_FILE` | none | Where today's spend is kept, on a disk that survives a restart. **Without it the daily cap starts again from zero at every restart**, which on a host that sleeps is many times a day. |
| `MODEL` | `claude-sonnet-5` | As the desktop version. |
| `EFFORT` | `low` | |
| `MAX_TOKENS` | 1024 | Per reply, thinking included. |
| `CLASSIFIER_MODEL` | `claude-haiku-5-5` | `none` switches the classifier off. |
| `GREETING` | "Hi, I'm Amanda. What's on your mind?" | Must be the words in the recorded greeting. |
| `DAILY_USD` | 5 | Hard cap on Claude spending per UTC day. The worst case of every call is set aside before it is sent. |
| `IP_DAILY_USD` | 1 | Per address per day. IPv6 is counted per /64. |
| `SESSION_USD` | 0.25 | Per conversation; checked before each turn. |
| `SESSION_TURNS` | 80 | |
| `SESSION_MINUTES` | 20 | |
| `TURNS_PER_MINUTE` | 20 | |
| `TEXT_CHARS` | 1000 | One thing said. Frames over 8 KB are cut off outright. |
| `IDLE_SECONDS` | 180 | Silence before she hangs up. What lets the host go to sleep. |
| `MAX_SESSIONS` | 200 | At once, in all. |
| `IP_SESSIONS` | 8 | At once, per address. Not lower: a phone network puts many people behind one address. |
| `IP_SESSIONS_PER_HOUR` | 30 | |
| `LOG_TRANSCRIPTS` | off | The only route by which anything said reaches the log. |

`GET /health` answers `{"ok":true,"accepting":true}`; when `accepting` is false, `why` is a code from the first table. It is `/health` because
Google keeps `/healthz` for itself.

## Run it here

    npm ci --prefix server          # once; two dependencies, `ws` and Anthropic's SDK
    node server/dev.js              # the whole server against a stand-in for Claude: no key, no cost, any origin
    node --test test/server.test.js

`dev.js` listens on http://localhost:8080 and serves `dist/`. Say `[refusal]`, `[refusal-late]`, `[slow]`, `[overload]`, `[overload-late]`,
`[disconnect]` or `[stall]` to see her cope with each. For the real thing, in a shell that has the key:

    ANTHROPIC_API_KEY=... ALLOWED_ORIGINS=http://localhost:3000 STATE_FILE=/tmp/amanda-spend.json node server/index.js

    node server/dev/load.js 200 30  # 200 conversations for 30 s
    node server/dev/cost.js         # tokens and dollars for a ten-minute chat

## What it costs in Claude

Measured by playing a ten-minute chat (30 turns: 14 words from the person, 28 back) through this server against the stand-in, which counts 3.3
characters to a token and applies the published prices and caching rules (read 2026-12-31). **No real call has been made.** How much the
model thinks at low effort is the unknown, so both ends are given. Reality needs one real chat: `/api/stats` and the `turn` lines in the log have the numbers.

| Replies by | No thinking | 150 tokens of thinking a turn |
|---|---|---|
| `claude-sonnet-5` (default) | $0.0050 a minute | $0.0095 a minute |
| `claude-sonnet-5-6` | $0.0032 | $0.0077 |
| `claude-opus-5-6` | $0.0063 | $0.0153 |

These include the classifier: $0.0001 a minute on Haiku 5.5. On Haiku 4.5, the desktop version's, it would be $0.0012.
So $5 a day is roughly 9 to 17 hours of talk.

**Caching.** Sonnet 5 will not cache a prompt under 1024 tokens and hers is about 480, so nothing can be cached at first. The server marks the
conversation itself, from the point where it is long enough (turn 11 or so); from then on each turn rereads everything before it at a tenth
of the price. Sonnet 5.6 caches from 512 tokens, so from the third turn, and rereads at a twentieth.

## Hosting

It must be **one process**: conversations and limits live in its memory. One is plenty. 200 people talking at once took 210 MB and under a third of
one core. It has to accept WebSockets, sleep when nobody is connected, and **have a disk**, or the daily cap forgets itself.

    npm run build && docker build -f server/Dockerfile -t amanda .        # from web/

| | Monthly, besides Claude | For | Against |
|---|---|---|---|
| **1. Fly.io**, one shared CPU, 512 MB, 1 GB volume, auto-stop | Under $1 when mostly asleep; about $4 always on | Really sleeps, wakes in a second or two, has a disk | A command-line tool to set up |
| **2. Google Cloud Run**, 1 CPU, 512 MB, at most 1 instance | $0 to about 50 hours of use; then about $0.09 an hour | Free at small scale | Billed for as long as any socket is open. No disk: `STATE_FILE` needs a mounted storage bucket, which has not been tried. A connection is cut at 60 minutes |
| **3. Render**, Starter, 1 GB disk | About $7.25 | Simplest: connect the repository and press a button | Never sleeps. The free plan sleeps but has no disk |

Cloud Run's prices were read from its page on 2026-12-31. Fly's and Render's come from search results, not their own pages, which were out of reach:
check before signing up. Traffic is extra but small: 1000 visits at 4 MB is 4 GB.

Set at every host: `ANTHROPIC_API_KEY` as a secret, `PUBLIC_ORIGIN`, `ALLOWED_ORIGINS`, and the visitor's address:
Fly `CLIENT_IP_HEADER=fly-client-ip`; Cloud Run `TRUSTED_PROXIES=1`; Render `CLIENT_IP_HEADER=cf-connecting-ip` (check it is there first).
For Fly, the parts of `fly.toml` that matter:

    [mounts]
      source = "amanda"
      destination = "/data"
    [http_service]
      internal_port = 8080
      force_https = true
      auto_stop_machines = "stop"
      auto_start_machines = true
      min_machines_running = 0
      [http_service.concurrency]
        type = "connections"
        hard_limit = 300

and `fly scale count 1`. A deploy or a restart ends the conversations in progress; clients are told, and start again.

## Security notes

- **An Origin check stops websites, not scripts.** Anyone can write a program that claims to be your page. What such a program can cost is bounded by
  `IP_DAILY_USD` per address and `DAILY_USD` in all; what it can do is use up the day so that she rests. If that happens, put a
  proof-of-human check (Cloudflare Turnstile is free) in front of `/api/session`.
- **The second lock is not here.** Give this server its own workspace and key in the Claude Console, with a monthly spend limit on that workspace.
  It holds even if this code is wrong.
- **Nothing from the page becomes an instruction.** `hello` takes a token and a true/false. An embed attribute must never carry free text meant for Claude:
  whoever can edit the page, or its URL, would be writing her instructions. If sites should have their own context, keep it in this
  server's settings, by site.
- **The person can still try to talk her round**, as with any chatbot. She has no tools, no data and no secrets in her prompt, so the prize is a silly
  sentence in her voice. `heard` cannot add words to her side of the history.
- **Kept**: conversations in memory only, until they end or 2 minutes after a drop. Visitor addresses as keyed hashes in memory. The log has
  times, token counts and dollars. The words go to Anthropic, which the page's privacy note should say.
- **The page's own headers** set only who may frame it. A stricter content policy belongs with whoever writes the page, as it would break it silently.

## What the owner must decide

1. **Which websites?** `ALLOWED_ORIGINS`: a list of your sites, or `*` for anyone. Start with a list. (The link itself works from anywhere either way.)
2. **How much a day?** `DAILY_USD`, 5 to begin with, and the same idea as a monthly limit in the Claude Console.
3. **Where?** Fly.io is the recommendation. You need the account, a card and an address such as amanda.example.
4. **An Anthropic key** in its own workspace, put straight into the host's secrets, never in a file or a chat.
5. **Which model?** Sonnet 5 matches the desktop. Sonnet 5.6 costs a third less at best and is documented to accept the interruption note, which Sonnet 5 is not;
   compare its time to first word once there is a key.
6. **Transcripts stay off?** They are off. Turning them on needs a notice to visitors.
