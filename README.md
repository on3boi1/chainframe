# CHAINFRAME

[Open CHAINFRAME](https://chainframe.pages.dev/) · [Start an investigation](https://chainframe.pages.dev/investigate) · [Nosana replay](https://chainframe.pages.dev/frame/nosana-market) · [Inspect the evidence](https://chainframe.pages.dev/frame/nosana-market#proof)

**Replay the move. Check the evidence.** CHAINFRAME turns a token, a public Solana address or a dated question into a shareable investigation for researchers and market storytellers.

Start with Nosana. Between 1 and 8 December 2026, NOS lost 8.80% from the first observation to the last. That number hides a 28.43% fall from an earlier peak. Compare the same period with SOL, which lost 18.37%, and inspect the hourly samples behind each calculation. An independent Solana receipt checks the mint. It does not establish why the price changed.

## Try it

- Paste `nosXBVoaCTtYdLvKY6Csb4AC8JCdQKKAaWYtx2ZMoo7` to open the recorded Nosana case. Play 169 observations, compare SOL and Render, and inspect the original CoinGecko captures.
- Open **Investigate**, enter a public Solana wallet, choose Wallet if asked, set a time window and confirm. Current inventory and dated activity are separate. Try a transaction signature to inspect a single finalized receipt.
- Choose Mad Lads for a saved series of 118 listing floors. Open Fox #7637 to see how a 72 SOL sale differs from the buyer’s total debit.
- Use Radar to find unusual moves, the Archive to reopen cases, and Download to save a replay or card. Custom time windows display local and UTC boundaries.

## How CoinGecko API is used

[CoinGecko](https://www.coingecko.com/en/api) supplies token identification, historical prices, market caps, volume, benchmarks, NFT data, DEX pool data and wallet token pricing. CHAINFRAME resolves names and contracts, requests range charts, aligns comparison series, measures peak-to-trough drawdown and ranks moves against earlier observations. Radar uses the same source for watchlist scans. Evidence includes request URLs, retrieval times and digests where available. The older FTX case uses separately identified Coinbase candles.

The hosted service uses a server-side CoinGecko credential with a global limit of 48 requests per UTC day, at most 16 per visitor. Anonymous market access is disabled. Provider coverage, rate limits and plan requirements apply. Fresh historical NFT floors, some pool data and priced liquidity events require eligible access. Missing data is marked as unavailable. A recorded replay never silently substitutes for a new provider request.

## How Solana is used

[Helius](https://www.helius.dev/) supplies Mainnet RPC, asset ownership via DAS, dated address history and finalized transaction evidence. Reports distinguish native SOL, SPL and Token-2022 holdings, NFT standards, transfers and identified swaps. The dollar subtotal excludes assets without prices, NFTs and flagged balances. Holdings reflect the retrieval time. Activity is limited to the reported history page. Explorer links open the corresponding public accounts and signatures.

The site is read-only. It needs no wallet connection, private key or transaction signature from the visitor. Only paste public identifiers. Hosted reports generated on demand are unlisted and accessible to anyone holding the link for seven days. The public archive contains curated examples only.

## Setup

Use Node.js 24 or newer. The Node server uses built-in SQLite and has no npm runtime dependencies.

```sh
npm run preview
```

Open [the local studio](http://127.0.0.1:4322/). This command disables provider traffic and runs the four recorded cases, their evidence and bundled downloads without keys.

For optional live reads, copy [.env.example](.env.example) to `.env` and run `npm start`. Set `CHAINFRAME_LIVE_DATA=true` and a positive `PUBLIC_CALLS_PER_DAY` for public market requests. Set `HELIUS_API_KEY` and `HELIUS_CREDITS_PER_DAY` for Solana. A positive `CONTEXT_CALLS_PER_DAY` enables supported name resolution. Keep keys server-side. Paid CoinGecko requests stay off without both a Pro key and an explicit budget.

```sh
npm test
python scripts/verify-captures.py
node scripts/build-cloudflare.mjs
```

The verifier checks saved payloads and hashes. To regenerate the optional local media editions use Python with [Pillow](media/requirements.txt), FFmpeg with libx264, and `node scripts/build-editions.mjs`. Browser QA uses Playwright and Chrome.

## Cloudflare

The short public address is served by Cloudflare Pages. The [Pages entry point](cloudflare/pages/public/_worker.js) forwards requests to the same Worker through a private service binding, with one set of secrets and usage counters. After deploying the Worker, run `wrangler pages deploy public --project-name chainframe --branch main` from `cloudflare/pages` to update this entry point.

Build with `node scripts/build-cloudflare.mjs` before running Wrangler 4. The build copies only the web assets, selected public examples and verified captures into `.runtime/public`. The Worker serves these assets and runs the same investigation engine as the local studio. A SQLite Durable Object coordinates global and per-visitor usage limits, caches and report expiry. Configure a dedicated CoinGecko key with `wrangler secret put COINGECKO_PRO_API_KEY` and a dedicated Helius key with `wrangler secret put HELIUS_API_KEY` on your own Worker. Review [the deployment settings](wrangler.jsonc) and [hard ceilings](cloudflare/storage.mjs) before using `wrangler deploy`.

## Long Tail hackathon build

The December build combines an interactive replay, comparisons, dated public wallet activity, contract corroboration, evidence inspection, Radar, media export and unlisted reports. The [48-second narrated demo](output/submission/chainframe-x-first.mp4) opens with a proposed X mention and reply, then shows the public site and the recorded Nosana replay. [Subtitles](output/submission/chainframe-x-first.srt) and [a walkthrough](output/submission/X-first.md) are included. Automated X replies and Grok are disabled. The local draft review queue has no publishing permissions.

## Screenshots

![Chainframe home](output/studio/refinement/studio-desktop.png)

![Nosana replay on mobile](output/studio/refinement/nosana-mobile.png)

![Evidence for the Nosana replay](output/studio/refinement/evidence-desktop.png)
