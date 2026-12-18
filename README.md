# PictionaryBench

How quickly can another model recognize a drawing? PictionaryBench runs a directed round robin between vision models through [OpenRouter](https://openrouter.ai/). It scores drawing and guessing separately and saves a portable replay for every match.

## Try it offline

Use Node.js 22.2 or newer. There are no npm dependencies.

```sh
node --test
node cli.js demo
node cli.js estimate --words 10
```

Open `runs/demo/index.html` locally. The two scripted matches demonstrate playback, speed control, scrubbing, hiding answers and importing replay JSON. They are fixtures, not model results. The root `viewer.html` is a build template.

## Run a benchmark

Set `OPENROUTER_API_KEY` in your environment. Keep it out of source control. Check the [model catalog](https://openrouter.ai/models) first, since model IDs and availability change.

```sh
node cli.js estimate --live --words 1
node cli.js run --words 1 --budget 2 --out runs/pilot
node cli.js run --mode shared --words 10 --jobs 3 --budget 10 --out runs/shared
node cli.js report --out runs/pilot
```

Only `run` sends paid completion requests. The pilot runs 56 games of basketball, one for every ordered pair of eight models. Use a new output directory for each experiment. Rerunning the same command skips completed games and starts unfinished games over. Increase the cumulative budget to continue after a stop. Avoid two processes writing to the same directory.

**Budget is a soft stop in USD.** Before each request the runner checks total reported spend in that folder. Already dispatched requests can exceed it. Use an OpenRouter key with its own credit limit for a hard ceiling. The default is one worker. Higher `--jobs` permits concurrent matches and increases overshoot risk. Missing cost data stops the run. Check provider activity after network failures, since a billed response might never arrive. A 429 is retried twice. Other transport errors stop scheduling and leave finished matches intact.

### Settings

- `--models models.json` points to a JSON object mapping vision model IDs to [input, output] USD per million tokens. The bundled values are examples for offline estimation. Live estimation and runs check image input, text output and prices against OpenRouter.
- `--bank words.json` takes rows of [target, category, ...accepted aliases]. `--words N` takes the first N rows, default 1. The included 50 prompts cycle through five categories. Use a private held-out bank for serious comparisons.
- `--interval 2` gives each guesser a slot every two simulated seconds. Use a positive integer divisor of 60. Model latency never advances the clock.
- `--mode interactive` starts a fresh drawing per pair. At 0, 10, 20, 30, 40 and 50 seconds the drawer can queue commands or cancel the unfinished portion and start a new queue. At a shared timestamp, guessing happens first. The drawer sees the current canvas and previous guesses. Invalid plans get one repair attempt, then the previous queue continues. Invalid turns are recorded.
- `--mode shared` requests one drawing per model and word, then plays it independently for every other model without feedback. This makes guessers comparable on identical pixels. Keep these scores separate from interactive scores.

### Rules and scoring

All models use a continuous 512 × 512 canvas. A pen follows a path at 120 pixels per simulated second. Lines, cubic curves, ellipses, rectangles, polygons and eraser strokes use the same rate. Each path takes at least 0.1 seconds, switching tools takes 0.15 seconds and a bucket fill takes 0.5 seconds. The CLI encodes the same raster that the viewer displays as a PNG for vision calls. No target, category, command data or other players' answers go to a guesser.

The guesser gets one answer per slot. Passes and wrong guesses consume the slot with no additional penalty. Whole answers are matched against the target and aliases after normalization of case, punctuation and whitespace. No fuzzy or LLM judge. Lettering, numbers and hidden signals are banned by prompt. Review suspicious replays manually because freehand strokes can still spell words.

Both players get `100 × (1 − solveTime / 60)`. A solve at the final second counts as solved with zero points. A timeout scores zero. Each role gets its mean score, and overall is the harmonic mean of the two. Errors are excluded. Check role counts before comparing partial runs.

### Files in each run

- `*.replay.json` contains the timed geometry, tool changes implicit in events, guesses, queue decisions, result, model IDs and costs. Replays reveal the answer. During play, checkpoints use error status until the match finishes.
- `index.html` bundles replays, renderer and viewer for offline use. Rebuild with `report` after interruption. `leaderboard.json` stores role averages and counts.
- `usage.jsonl` records API generation IDs, token counts and reported costs, including retries and interrupted attempts. Shared drawing costs are divided among guessers in replays. The log is authoritative for total observed spend.
- `run.json` and `prices.json` capture the configuration and starting prices. Shared games cache each drawing in a `*.drawing.json` file.

### Estimation model

For 8 models and 10 words there are 560 games. At 20 seconds per match, interactive mode requests 1,120 drawer completions and 5,600 guesses. The bundled prices imply about $7.27 interactive or $4.03 shared. At 60 seconds, about $20.55 or $11.50. These are scenarios, not caps.

The estimator assumes 500 input / 650 output tokens for an initial plan, 1,100 / 300 for a revision and 600 / 12 for a guess, including approximate image tokens. It assumes uniform match duration across models and excludes repairs, separate image charges, credit purchase fees, caching and extra reasoning. Calibrate with a pilot before scaling. The API adapter requests reasoning off where supported.
