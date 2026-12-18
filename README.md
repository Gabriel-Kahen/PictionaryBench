# PictionaryBench

One model draws. Seven others guess simultaneously. Watch the drawing evolve, compare guesses every two simulated seconds and see who gets it first. PictionaryBench uses [OpenRouter](https://openrouter.ai/) and records one portable replay per match.

## Try it offline

Use Node.js 22.2 or newer. There are no npm dependencies.

```sh
node --test
node cli.js demo
node cli.js estimate --words 10
```

Open `runs/demo/index.html` locally. The first scripted eight-player match plays automatically. Select any row to inspect that player’s guesses or use the history button to see everyone. Click a guess to jump to it. The answer stays hidden until the end unless you reveal it. The viewer also imports older two-player replay JSON files. The root `viewer.html` is a build template.

## Try the anonymous APIs

The optional party roster in `anonymous.js` uses six OVHcloud vision models and two Kilo free models. It sends no credentials and never falls back to OpenRouter. Prompts, images and guesses are sent to external providers. Use public test data only.

```sh
node anonymous.js
node pilot.js
node cli.js estimate --anonymous --words 100
node cli.js run --anonymous --words 1 --out runs/first-word
```

A generation cut off at its token limit is marked `truncated` in the replay call log. It consumes a guess as a pass or triggers the normal invalid-plan handling for a drawer. Provider failures still stop the run.

The first command checks each endpoint with a synthetic image. The second plays one match in a fresh `runs/pilot-match` folder and writes a replay. The fourth plays a full eight-drawer rotation. Only the estimate is offline. Two manual GitHub Actions run the image and single-match checks independently. The single-match workflow stores a public replay artifact for seven days.

For 100 words at two-second guessing intervals, if every guesser plays 20 seconds, the 800 matches need 57,600 requests. Both Kilo models share [200 requests per hour per IP](https://kilo.ai/docs/gateway/authentication). The six OVHcloud models each have [two requests per minute per IP](https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-capabilities). The quota estimate is 72 hours for Kilo and 60 for each OVHcloud model, running concurrently. Expect longer with latency, staggered solves, repairs and provider outages. Quotas apply across processes on the same IP. Use one runner, which shares a limiter across its workers. A restart loses the in-memory request history. Respect any outstanding cooldowns.

## Run an OpenRouter benchmark

Set `OPENROUTER_API_KEY` in your environment. Keep it out of source control. Check the [model catalog](https://openrouter.ai/models) first, since model IDs and availability change.

```sh
node cli.js estimate --live --words 1
node cli.js run --words 1 --budget 2 --out runs/pilot
node cli.js estimate --models frontier.json --live --words 10
node cli.js run --models frontier.json --words 1 --budget 2 --out runs/frontier
node cli.js report --out runs/pilot
```

Only `run` sends paid completion requests. The pilot runs eight games of basketball. Each model draws once and guesses seven times. The second example uses the optional frontier roster. Check availability, provider terms and reasoning support before running it. Use a new output directory for each experiment. Rerunning the same command skips completed games and starts unfinished games over. Increase the cumulative budget to continue after a stop. Avoid two processes writing to the same directory.

**Budget is a soft stop in USD.** Before each request the runner checks total reported spend in that folder. Already dispatched requests can exceed it. Use an OpenRouter key with its own credit limit for a hard ceiling. The default is one match at a time, with up to seven requests in flight in that match. Higher `--jobs` permits concurrent matches and increases overshoot risk. Missing cost data stops the run. Check provider activity after network failures, since a billed response might never arrive. A 429 is retried twice. Other transport errors stop scheduling and leave finished matches intact.

### Settings

- `--models models.json` points to a JSON object mapping vision model IDs to [input, output] USD per million tokens. The bundled values are examples for offline estimation. Live estimation and runs check image input, text output and prices against OpenRouter.
- `--bank words.json` takes rows of [target, category, ...accepted aliases]. `--words N` takes the first N rows, default 1. The included 100 prompts cycle through five categories. Use a private held-out bank for serious comparisons.
- `--interval 2` gives each guesser a slot every two simulated seconds. Use a positive integer divisor of 60. Model latency never advances the clock.
- `--mode party` (default) rotates the drawer once per word. Every active guesser gets the same new frame simultaneously, plus only their own earlier guesses. Replies are applied together. A solver stops receiving calls. Equal solve times earn equal scores. The round ends when everyone solves or 60 simulated seconds elapse. At 10-second intervals the drawer can revise the queue based on the current canvas and anonymous wrong guesses since its last turn. No pass or correct answer is forwarded. If a request fails, the incomplete round is excluded from rankings.
- `--size 224` (party default) downsamples a single frame using area averaging and shares its PNG across the group. Choose `--size 512` to send the full canvas. Drawer updates and replay geometry always retain the full 512 × 512 resolution.
- `--mode interactive` starts a fresh drawing per pair. At 0, 10, 20, 30, 40 and 50 seconds the drawer can queue commands or cancel the unfinished portion and start a new queue. At a shared timestamp, guessing happens first. The drawer sees the current canvas and previous guesses. Invalid plans get one repair attempt, then the previous queue continues. Invalid turns are recorded.
- `--mode shared` requests one drawing per model and word, then plays it independently for every other model without feedback. This makes guessers comparable on identical pixels. Keep these scores separate from interactive scores.

### Rules and scoring

All models use a continuous 512 × 512 canvas. A pen follows a path at 120 pixels per simulated second. Lines, cubic curves, ellipses, rectangles, polygons and eraser strokes use the same rate. Each path takes at least 0.1 seconds, switching tools takes 0.15 seconds and a bucket fill takes 0.5 seconds. The CLI and viewer share a rasterizer. No target, category, command data or other players' answers go to a guesser.

The guesser gets one answer per slot. Passes and wrong guesses consume the slot with no additional penalty. Whole answers are matched against the target and aliases after normalization of case, punctuation and whitespace. No fuzzy or LLM judge. Lettering, numbers and hidden signals are banned by prompt. Review suspicious replays manually because freehand strokes can still spell words.

Each guesser gets `100 × (1 − solveTime / 60)`. A solve at the final second counts as solved with zero points. An unsolved guesser scores zero. The drawer earns the mean of all guesser scores, including zeros. Individual successes still count if other players time out. Each role gets its mean score, and overall is the harmonic mean of the two. Errors are excluded. Check role counts before comparing partial runs.

### Files in each run

- `*.replay.json` contains the timed geometry, tool changes implicit in events, guesses, queue decisions, result, model IDs and costs. Version 2 stores each player’s guesses, solve time and score in `players`. The target is readable in the file. During play, checkpoints use error status until the match finishes.
- `index.html` bundles replays, renderer and viewer for offline use. Rebuild with `report` after interruption. `leaderboard.json` stores role averages and counts.
- `usage.jsonl` records API generation IDs, token counts and reported costs, including retries and interrupted attempts. Shared drawing costs are divided among guessers in replays. The log is authoritative for total observed spend.
- `run.json` and `prices.json` capture the configuration and starting prices. Shared games cache each drawing in a `*.drawing.json` file.

### Estimation model

Eight models and ten words give 80 party games. If all seven guessers remain active for 20 seconds in each, that is 160 drawer calls and 5,600 guesses. With the example frontier prices and 224px images the projected cost is $7.59. It would be $22.17 at 60 seconds. Both figures assume minimal reasoning and can be exceeded.

The estimator uses 500 input / 650 output tokens per initial plan and 1,300 / 300 per party revision. Guess estimates use 200 / 12 tokens at 224px or 600 / 12 at 512px. Real image billing depends on the provider. Estimates exclude retries, separate image charges, credit purchase fees, caching and extra reasoning. Run a pilot to calibrate. The adapter requests reasoning off where supported.

## Reusing a match in a new UI or video

Keep the original `*.replay.json` for each match. The JSON is the recording. The HTML and any video are replaceable views. Back up the run directory separately since Git ignores generated replays. Save the code revision alongside a dataset if you need to reproduce exact pixels later.

`replay.js` is a playback library for Node and browsers. It reads version 1 pair games and version 2 multiplayer games. The only dependency is `engine.js`. Browser users can load both scripts in that order and use `PictionaryReplay`. No API key, network access, DOM, browser clock or model responses are needed.

```js
const Replay = require('./replay')
const record = require('./runs/demo/demo-1.replay.json')
const timeline = Replay.create(record)

timeline.seek(8)
timeline.advance(0.5)
console.log(timeline.current.players.map(p => p.lastGuess))

// Random access leaves the playhead at 8.5 seconds.
const state = timeline.at(16.25)
const pixels = Replay.rgba(state) // 512 × 512 RGBA, drawing only
console.log(state.drawer, state.score, state.solvedCount, state.canvas.pen)
```

- All times are simulated seconds. `at` and `seek` clamp to the recorded duration. Negative advances rewind. Returned states are immutable.
- `state.canvas.strokes` contains visible geometry clipped to that instant, including partial strokes. Each event has a tool, points, color, width, start and end. Bucket fills apply on completion. Use `state.canvas.pen` for the current tool and tip position, or null when idle. A new renderer can use the geometry directly or composite the reference pixels.
- `state.players` contains each model, its guess history through that instant, last guess, status, solve time and score. Same-time guesses arrive together. `state.score` is the drawer's running score. The target and correct guess text are hidden until the end by default. Pass `{reveal:true}` or `{reveal:false}` to override this per call. Anyone holding the original recording can read the answer.
- `timeline.frames({fps:30,hold:1})` yields `{index,pts,state}` in order, without moving the playhead. Video time `pts` advances by one frame while game time freezes during the final hold. At least one end frame is always emitted, including with `hold:0`.

For a custom compositor, stream JSON Lines at your chosen frame rate. Each line is a complete frame state, so these exports can be much larger than the source recording. To check the drawing alone, pipe the RGBA frames into FFmpeg. Both examples add a one-second hold.

```sh
node render.js runs/demo/demo-1.replay.json 30 jsonl > runs/demo/frames.jsonl

node render.js runs/demo/demo-1.replay.json 30 rgba | \
  ffmpeg -f rawvideo -pix_fmt rgba -video_size 512x512 -framerate 30 -i - \
  -c:v libx264 -pix_fmt yuv420p runs/demo/drawing.mp4
```
