# workbench

Four tools that run on your own computer. Each has a command, a browser demo and an [MCP](https://modelcontextprotocol.io) tool for AI agents. No dependencies. Needs Node 20 or newer.

| Tool | What it answers |
|-|-|
| [tapelens](#tapelens) | Is this price level real, or luck? |
| [spreadlab](#spreadlab) | Which market-making strategy survives better-informed traders? |
| [signlens](#signlens) | What does this crypto wallet request do if I sign it? |
| [soundbench](#soundbench) | Can this recording be cleaned and brought to the right loudness? |

To try all four, clone the repository and open [`demo/index.html`](demo/index.html).

![tapelens showing a session with two busy price areas](docs/tapelens.png)

## tapelens

Reads a CSV of trades and builds a volume profile, a time profile and a footprint chart (buying and selling at each price).

```sh
node cli.mjs tapelens trades.csv
node cli.mjs tapelens --sample double
```

Most volume profiles draw the busiest price as one exact line. tapelens redraws the session 500 times from contiguous pieces of itself and reports where that line lands. In the sample above, the busiest price moves anywhere from 99.20 to 101.10, so it is not a level to lean on.

The CSV needs `time`, `price` and `size` columns. `side` is optional. Without it, each trade's side is worked out from the price move, and the report says how many were.

## spreadlab

Plays market-making strategies against a real order book with queues, slow quotes and traders who know the next price. Every strategy faces the same markets.

```sh
node cli.mjs spreadlab --informed 0.3 --latency 2
```

Profit is split into what each fill earned and what holding stock gained or lost, and the parts add up exactly. Each result has a 95% range, so a lucky run is not called a winner. You can pass your own function to `simulate()` in [`spreadlab/engine.mjs`](spreadlab/engine.mjs).

It is a simulation with invented traders. It places no orders and predicts no real profit.

## signlens

Explains typed data, transactions, call data, raw transaction bytes and wallet JSON-RPC requests in plain words, offline.

```sh
node cli.mjs signlens request.json --chainId 1
pbpaste | node cli.mjs signlens -
```

It looks inside bundled calls and shared-wallet transactions, and warns about unlimited approvals, listings that pay nothing, delegate calls, account delegation, the wrong network, altered addresses and fields that are shown but not signed. It exits with code 2 on danger.

It reads the request only. It cannot tell whether an address is honest, it does not simulate the result, and it does not know every contract. "No known danger found" is not a promise of safety. It never needs a private key.

## soundbench

Measures a WAV file, and can remove hum, lower steady noise and bring it to a loudness target.

```sh
node cli.mjs soundbench talk.wav
node cli.mjs soundbench talk.wav --out talk-mastered.wav --lufs -16 --noise 12 --hum
```

The limiter holds the peaks between samples, not only the samples. It never writes over an existing file. The command line reads WAV only; the browser demo also opens whatever your browser can play.

## Use it from an AI agent

As a Claude Code plugin, from a clone of this repository:

```sh
claude --plugin-dir ./workbench
```

For any other MCP client, use the command `node /path/to/workbench/cli.mjs mcp`.

## What was checked

`npm test` runs these:

- signlens: the published EIP-712, EIP-155 and EIP-55 examples, and its hash against Node's own SHA-3 for 420 input lengths.
- soundbench: steady-tone and gating cases from EBU Tech 3341 and one range case from Tech 3342.
- spreadlab: 5,000 random orders with no crossed book or lost size, and profit that adds up for every strategy.
- tapelens: hand-worked value areas and imbalances, and totals that agree across every view.

Not checked: a real exchange's trade file, a live wallet, other MCP clients, and browsers other than Chromium.

## Where the ideas came from

The subjects were chosen after looking at the public project list at [github.com/Arctek](https://github.com/Arctek): volume profiles, order books, market making, signing tests and an audio workbench. All the code here was written from scratch.

MIT licence.
