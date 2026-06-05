# RetroScore

Verifiable LLM impact scoring for **retroactive public goods funding**, on GenLayer.

Builders submit impact reports with public evidence (GitHub repos, screenshots, websites). A panel of GenLayer validators running diverse LLMs fetches the evidence, embeds the claim, retrieves semantic precedents from an on-chain vector store, and reaches consensus on a 0–100 score plus an approval boolean. Approved claims can withdraw their share from the on-chain treasury.

## Why GenLayer is required

Retro funding decisions are subjective. There is no single source of truth for "did this project create real impact." Existing systems (Optimism RetroPGF, Gitcoin Retro) rely on human badgeholders, which is slow, expensive, and biased. A naive AI service is a centralized point of failure. GenLayer makes the LLM jury the consensus mechanism: diverse models score the same evidence and only finalize when they substantially agree, with every step recorded on-chain.

## How the contract works

1. `submit_claim(description, evidence_urls)` — anyone proposes their impact claim
2. `assess_claim(idx)` — triggers the non-deterministic block
   - Fetch each evidence URL (GitHub API JSON, rendered HTML, profile screenshots)
   - Embed the description with `genlayermodelwrappers.SentenceTransformer("all-MiniLM-L6-v2")`
   - Retrieve the 3 most semantically similar past claims from the on-chain `VecDB`
   - Send rubric + RAG examples + evidence + screenshots to `gl.nondet.exec_prompt` (with `images=`)
   - Validators independently re-score and reach consensus
   - Score, approval, and reasoning are stored on-chain; the claim's embedding is added to the vector store
3. `pay_out(idx)` — if approved, withdraws the allocated payout from the treasury to the submitter
4. `fund_treasury()` — anyone can top up the pool with GEN

## Network

- **Network:** GenLayer Bradbury Testnet (chain `4221`)
- **Contract:** [`0x260e8E8A832bA6dea2CB03539ED6eFe729B88e51`](https://explorer-bradbury.genlayer.com/address/0x260e8E8A832bA6dea2CB03539ED6eFe729B88e51)

## Run the web app locally

```bash
cd web
npm install
npm run dev
```
