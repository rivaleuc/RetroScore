"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CONTRACT_ADDRESS,
  ClaimSummary,
  Claim,
  EXPLORER_URL,
  FAUCET_URL,
  Stats,
  assessClaim,
  connectWallet,
  fundTreasury,
  getClaim,
  getStats,
  listClaims,
  payOut,
  submitClaim,
  waitForReceipt,
} from "../lib/contract";

type Status =
  | { kind: "idle" }
  | { kind: "busy"; msg: string }
  | { kind: "error"; msg: string }
  | { kind: "ok"; msg: string };

export default function Retro() {
  const [account, setAccount] = useState<`0x${string}` | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [openClaim, setOpenClaim] = useState<Claim | null>(null);
  const [view, setView] = useState<"browse" | "submit">("browse");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  // submit form state
  const [description, setDescription] = useState("");
  const [evidence, setEvidence] = useState("");
  const [payoutGen, setPayoutGen] = useState("0.1");

  // treasury fund form
  const [fundAmount, setFundAmount] = useState("0.5");

  const refresh = useCallback(async () => {
    try {
      const [s, list] = await Promise.all([
        getStats().catch(() => null),
        listClaims(0, 50).catch(() => [] as ClaimSummary[]),
      ]);
      if (s) setStats(s);
      setClaims(list ?? []);
    } catch (e) {
      setStatus({ kind: "error", msg: msg(e) });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleConnect = async () => {
    try {
      setStatus({ kind: "busy", msg: "Connecting wallet…" });
      const addr = await connectWallet();
      setAccount(addr);
      setStatus({ kind: "ok", msg: `Connected ${short(addr)}` });
    } catch (e) {
      setStatus({ kind: "error", msg: msg(e) });
    }
  };

  const handleSubmit = async () => {
    if (!account) {
      setStatus({ kind: "error", msg: "Connect a wallet first." });
      return;
    }
    if (!description.trim() || !evidence.trim()) {
      setStatus({ kind: "error", msg: "Description and at least one evidence URL are required." });
      return;
    }
    try {
      const wei = parseGen(payoutGen);
      setStatus({ kind: "busy", msg: "Submitting claim on Bradbury…" });
      const tx = await submitClaim(account, description.trim(), evidence.trim(), wei);
      await waitForReceipt(account, tx);
      setDescription("");
      setEvidence("");
      setPayoutGen("0.1");
      await refresh();
      setView("browse");
      setStatus({ kind: "ok", msg: "Claim submitted. Anyone can now assess it." });
    } catch (e) {
      setStatus({ kind: "error", msg: msg(e) });
    }
  };

  const handleAssess = async (idx: number) => {
    if (!account) {
      setStatus({ kind: "error", msg: "Connect a wallet first." });
      return;
    }
    try {
      setStatus({
        kind: "busy",
        msg: "Running LLM jury: fetching evidence, embedding, RAG retrieval, consensus (~1–4 min)…",
      });
      const tx = await assessClaim(account, idx);
      await waitForReceipt(account, tx);
      await refresh();
      if (openClaim?.idx === idx) {
        const fresh = await getClaim(idx);
        setOpenClaim(fresh);
      }
      setStatus({ kind: "ok", msg: "Assessment complete." });
    } catch (e) {
      setStatus({ kind: "error", msg: msg(e) });
    }
  };

  const handlePayOut = async (idx: number) => {
    if (!account) return;
    try {
      setStatus({ kind: "busy", msg: "Releasing payout from treasury…" });
      const tx = await payOut(account, idx);
      await waitForReceipt(account, tx);
      await refresh();
      if (openClaim?.idx === idx) {
        const fresh = await getClaim(idx);
        setOpenClaim(fresh);
      }
      setStatus({ kind: "ok", msg: "Payout released." });
    } catch (e) {
      setStatus({ kind: "error", msg: msg(e) });
    }
  };

  const handleFund = async () => {
    if (!account) return;
    try {
      const wei = parseGen(fundAmount);
      setStatus({ kind: "busy", msg: "Funding treasury…" });
      const tx = await fundTreasury(account, wei);
      await waitForReceipt(account, tx);
      await refresh();
      setStatus({ kind: "ok", msg: "Treasury funded." });
    } catch (e) {
      setStatus({ kind: "error", msg: msg(e) });
    }
  };

  const handleOpen = async (idx: number) => {
    try {
      const full = await getClaim(idx);
      setOpenClaim(full);
    } catch (e) {
      setStatus({ kind: "error", msg: msg(e) });
    }
  };

  return (
    <div className="min-h-screen">
      <div className="mx-auto max-w-5xl px-6 py-12 space-y-16">
        {/* MASTHEAD */}
        <header className="space-y-6 border-b border-[var(--rule)] pb-10">
          <div className="flex items-center justify-between gap-4">
            <div className="font-serif text-2xl italic text-[var(--ink-2)]">RetroScore</div>
            <div className="flex items-center gap-3">
              {account ? (
                <span className="text-xs font-mono text-[var(--ink-3)]">{short(account)}</span>
              ) : (
                <button
                  onClick={handleConnect}
                  className="rounded-sm border border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-3 py-1.5 text-xs uppercase tracking-widest transition"
                >
                  Connect wallet
                </button>
              )}
              <a
                href={`${EXPLORER_URL}/address/${CONTRACT_ADDRESS}`}
                target="_blank"
                rel="noreferrer"
                className="text-[10px] font-mono uppercase tracking-widest text-[var(--ink-3)] hover:text-[var(--ink)] transition"
              >
                Bradbury · {short(CONTRACT_ADDRESS)}
              </a>
            </div>
          </div>

          <div className="grid md:grid-cols-[2fr_1fr] gap-10 pt-6">
            <div className="space-y-4">
              <h1 className="font-serif text-5xl leading-tight text-[var(--ink)]">
                Retroactive public-goods funding,{" "}
                <span className="italic text-[var(--accent)]">judged by an LLM jury</span>.
              </h1>
              <p className="text-[var(--ink-2)] text-lg leading-relaxed max-w-2xl">
                Builders post impact claims with public evidence. A panel of GenLayer
                validators running diverse LLMs fetches that evidence, retrieves semantic
                precedents from an on-chain vector store, and reaches consensus on a
                score and approval. Treasury releases the payout — no badgeholders, no
                trusted oracle.
              </p>
            </div>
            <div className="border-l border-[var(--rule)] pl-8 space-y-4 text-sm">
              <Stat label="Total claims" value={stats?.total_claims ?? 0} />
              <Stat label="Approved" value={stats?.approved ?? 0} />
              <Stat
                label="Treasury"
                value={formatGen(stats?.treasury_wei ?? 0)}
                suffix="GEN"
              />
              <Stat
                label="Paid out"
                value={formatGen(stats?.total_paid_wei ?? 0)}
                suffix="GEN"
              />
            </div>
          </div>
        </header>

        {/* TREASURY FUND BAR (only when connected) */}
        {account && (
          <section className="border-l-2 border-[var(--accent)] pl-5 py-3 bg-[var(--accent-soft)] rounded-r-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-[var(--ink-3)]">
                  Top up the treasury
                </div>
                <p className="text-[var(--ink-2)] mt-1">
                  Anyone can deposit GEN. Approved claims withdraw from this pool.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex rounded-sm border border-[var(--rule)] bg-[var(--paper)] overflow-hidden">
                  <input
                    type="text"
                    value={fundAmount}
                    onChange={(e) => setFundAmount(e.target.value)}
                    className="w-24 px-2 py-1.5 text-sm bg-transparent outline-none"
                  />
                  <span className="px-2 py-1.5 text-xs text-[var(--ink-3)] border-l border-[var(--rule)]">
                    GEN
                  </span>
                </div>
                <button
                  onClick={handleFund}
                  disabled={status.kind === "busy"}
                  className="rounded-sm bg-[var(--accent)] hover:bg-[var(--ink)] disabled:opacity-50 text-[var(--paper)] px-4 py-1.5 text-xs uppercase tracking-widest transition"
                >
                  Fund
                </button>
              </div>
            </div>
          </section>
        )}

        {/* TABS */}
        <nav className="flex items-center gap-6 text-sm border-b border-[var(--rule)]">
          {(["browse", "submit"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={[
                "pb-3 -mb-px border-b-2 uppercase tracking-widest text-xs transition",
                view === v
                  ? "border-[var(--accent)] text-[var(--ink)]"
                  : "border-transparent text-[var(--ink-3)] hover:text-[var(--ink)]",
              ].join(" ")}
            >
              {v === "browse" ? "Browse claims" : "Submit a claim"}
            </button>
          ))}
        </nav>

        {/* BROWSE */}
        {view === "browse" && (
          <section className="space-y-6">
            {claims.length === 0 ? (
              <div className="text-[var(--ink-3)] italic">
                No claims yet. Be the first to submit one.
              </div>
            ) : (
              <div className="divide-y divide-[var(--rule)] border-y border-[var(--rule)]">
                {claims.map((c) => (
                  <ClaimRow
                    key={c.idx}
                    claim={c}
                    onOpen={() => handleOpen(c.idx)}
                    onAssess={() => handleAssess(c.idx)}
                    onPay={() => handlePayOut(c.idx)}
                    canAct={!!account && status.kind !== "busy"}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {/* SUBMIT */}
        {view === "submit" && (
          <section className="max-w-2xl space-y-5">
            <h2 className="font-serif text-3xl leading-tight">
              Submit your impact claim.
            </h2>
            <p className="text-[var(--ink-2)] leading-relaxed text-sm">
              Be specific. Cite verifiable public evidence. Vague marketing language
              is penalized.
            </p>

            <Labeled label="Description">
              <textarea
                rows={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What did your project ship? Who uses it? Why does it matter?"
                className="w-full rounded-sm border border-[var(--rule)] bg-[var(--paper)] focus:border-[var(--accent)] px-3 py-2 text-sm outline-none transition resize-y leading-relaxed"
              />
            </Labeled>

            <Labeled label="Evidence URLs (comma-separated)">
              <input
                type="text"
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                placeholder="https://api.github.com/repos/owner/repo, https://github.com/username"
                className="w-full rounded-sm border border-[var(--rule)] bg-[var(--paper)] focus:border-[var(--accent)] px-3 py-2 text-sm outline-none transition font-mono"
              />
              <p className="text-xs text-[var(--ink-3)] italic">
                GitHub API JSON works best. Profile pages get a screenshot for
                vision-LLM analysis.
              </p>
            </Labeled>

            <Labeled label="Requested payout">
              <div className="flex rounded-sm border border-[var(--rule)] bg-[var(--paper)] overflow-hidden w-fit">
                <input
                  type="text"
                  value={payoutGen}
                  onChange={(e) => setPayoutGen(e.target.value)}
                  className="w-28 px-3 py-2 text-sm bg-transparent outline-none"
                />
                <span className="px-3 py-2 text-xs text-[var(--ink-3)] border-l border-[var(--rule)] flex items-center">
                  GEN
                </span>
              </div>
            </Labeled>

            <div className="pt-2">
              <button
                onClick={handleSubmit}
                disabled={!account || status.kind === "busy"}
                className="rounded-sm bg-[var(--ink)] hover:bg-[var(--accent)] disabled:bg-[var(--ink-3)] text-[var(--paper)] px-6 py-2.5 text-xs uppercase tracking-widest transition"
              >
                Submit claim
              </button>
              {!account && (
                <span className="ml-3 text-xs text-[var(--ink-3)] italic">
                  Connect a wallet first.
                </span>
              )}
            </div>
          </section>
        )}

        {/* FOOTER */}
        <footer className="pt-10 border-t border-[var(--rule)] text-xs text-[var(--ink-3)] flex flex-wrap justify-between gap-2">
          <div>
            Built on{" "}
            <a className="hover:text-[var(--ink)]" href="https://genlayer.com">GenLayer</a>
            {" · "}
            <a className="hover:text-[var(--ink)]" href="https://github.com/rivaleuc/RetroScore">Source</a>
            {" · "}
            <a className="hover:text-[var(--ink)]" target="_blank" rel="noreferrer" href={FAUCET_URL}>Faucet</a>
          </div>
          <div className="font-mono">
            <a
              className="hover:text-[var(--ink)]"
              target="_blank"
              rel="noreferrer"
              href={`${EXPLORER_URL}/address/${CONTRACT_ADDRESS}`}
            >
              {short(CONTRACT_ADDRESS)}
            </a>
          </div>
        </footer>
      </div>

      {openClaim?.exists && (
        <ClaimModal
          claim={openClaim}
          onClose={() => setOpenClaim(null)}
          onAssess={() => handleAssess(openClaim.idx)}
          onPay={() => handlePayOut(openClaim.idx)}
          canAct={!!account && status.kind !== "busy"}
        />
      )}

      {status.kind !== "idle" && (
        <div
          className={[
            "fixed bottom-4 right-4 max-w-sm rounded-sm border px-4 py-3 text-sm shadow-xl bg-[var(--paper)]",
            status.kind === "busy" && "border-[var(--ink)] text-[var(--ink)]",
            status.kind === "error" && "border-[var(--bad)] text-[var(--bad)] bg-[var(--bad-soft)]",
            status.kind === "ok" && "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <div className="flex items-start gap-2">
            {status.kind === "busy" && (
              <svg className="h-4 w-4 animate-spin mt-0.5 shrink-0" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.25" />
                <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
            )}
            <div>{status.msg}</div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, suffix }: { label: string; value: string | number; suffix?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <div className="text-[10px] uppercase tracking-widest text-[var(--ink-3)]">{label}</div>
      <div className="font-serif text-xl text-[var(--ink)]">
        {value}
        {suffix && <span className="text-xs ml-1 text-[var(--ink-3)]">{suffix}</span>}
      </div>
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[10px] uppercase tracking-widest text-[var(--ink-3)]">{label}</span>
      {children}
    </label>
  );
}

function ClaimRow({
  claim,
  onOpen,
  onAssess,
  onPay,
  canAct,
}: {
  claim: ClaimSummary;
  onOpen: () => void;
  onAssess: () => void;
  onPay: () => void;
  canAct: boolean;
}) {
  return (
    <div className="grid grid-cols-[60px_1fr_120px_140px] items-center gap-4 py-5">
      <div className="font-serif text-2xl text-[var(--ink-3)] italic">
        {String(claim.idx + 1).padStart(2, "0")}
      </div>
      <div className="space-y-1 min-w-0">
        <button onClick={onOpen} className="text-left text-[var(--ink)] hover:text-[var(--accent)] transition">
          <p className="line-clamp-2 leading-snug">{claim.description}</p>
        </button>
        <div className="text-xs font-mono text-[var(--ink-3)] truncate">{claim.submitter}</div>
      </div>
      <div className="text-center">
        <StatusBadge claim={claim} />
        {claim.assessed && (
          <div className="font-serif text-3xl leading-none mt-1 text-[var(--ink)]">{claim.score}</div>
        )}
      </div>
      <div className="text-right space-y-1">
        <div className="text-xs text-[var(--ink-3)]">
          ask <span className="font-mono text-[var(--ink)]">{formatGen(claim.payout_wei)}</span> GEN
        </div>
        {!claim.assessed && (
          <button
            disabled={!canAct}
            onClick={onAssess}
            className="rounded-sm border border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)] disabled:opacity-30 px-3 py-1 text-[10px] uppercase tracking-widest transition"
          >
            Assess
          </button>
        )}
        {claim.assessed && claim.approved && !claim.paid && (
          <button
            disabled={!canAct}
            onClick={onPay}
            className="rounded-sm bg-[var(--accent)] hover:bg-[var(--ink)] disabled:opacity-30 text-[var(--paper)] px-3 py-1 text-[10px] uppercase tracking-widest transition"
          >
            Release payout
          </button>
        )}
        {claim.paid && <span className="text-[10px] text-[var(--accent)] uppercase tracking-widest">Paid</span>}
      </div>
    </div>
  );
}

function StatusBadge({ claim }: { claim: ClaimSummary }) {
  if (!claim.assessed) {
    return (
      <span className="inline-block text-[10px] uppercase tracking-widest text-[var(--warn)] bg-[var(--warn-soft)] px-2 py-0.5 rounded-sm border border-[var(--warn)]/30">
        Pending
      </span>
    );
  }
  if (claim.approved) {
    return (
      <span className="inline-block text-[10px] uppercase tracking-widest text-[var(--accent)] bg-[var(--accent-soft)] px-2 py-0.5 rounded-sm border border-[var(--accent)]/30">
        Approved
      </span>
    );
  }
  return (
    <span className="inline-block text-[10px] uppercase tracking-widest text-[var(--bad)] bg-[var(--bad-soft)] px-2 py-0.5 rounded-sm border border-[var(--bad)]/30">
      Rejected
    </span>
  );
}

function ClaimModal({
  claim,
  onClose,
  onAssess,
  onPay,
  canAct,
}: {
  claim: Claim;
  onClose: () => void;
  onAssess: () => void;
  onPay: () => void;
  canAct: boolean;
}) {
  const urls = claim.evidence_urls.split(",").map((u) => u.trim()).filter(Boolean);
  return (
    <div className="fixed inset-0 z-50 bg-[rgba(22,24,27,0.55)] backdrop-blur-sm flex items-start justify-center overflow-y-auto p-6" onClick={onClose}>
      <article
        className="bg-[var(--paper)] border border-[var(--rule)] rounded-sm max-w-3xl w-full p-8 space-y-6 shadow-2xl my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="font-serif italic text-[var(--ink-3)] text-sm">
            Claim №{String(claim.idx + 1).padStart(2, "0")}
          </div>
          <button onClick={onClose} className="text-[var(--ink-3)] hover:text-[var(--ink)] text-sm">
            close
          </button>
        </div>

        <header className="space-y-3 border-b border-[var(--rule)] pb-5">
          <p className="font-serif text-2xl leading-snug">{claim.description}</p>
          <div className="text-xs font-mono text-[var(--ink-3)]">{claim.submitter}</div>
        </header>

        {claim.assessed ? (
          <div className="grid grid-cols-[auto_1fr] gap-6 items-start">
            <div>
              <div className="text-[10px] uppercase tracking-widest text-[var(--ink-3)]">Score</div>
              <div className="font-serif text-7xl leading-none text-[var(--ink)]">{claim.score}</div>
              <div className="text-xs text-[var(--ink-3)] mt-1">/ 100</div>
              <div className="mt-3">
                <StatusBadge claim={claim} />
              </div>
            </div>
            <div className="space-y-3">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-[var(--ink-3)] mb-1">
                  Jury reasoning
                </div>
                <p className="text-[var(--ink-2)] leading-relaxed italic border-l-2 border-[var(--rule)] pl-3">
                  {claim.reasoning || "(no reasoning recorded)"}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-[var(--ink-3)] italic">
            Not yet assessed by the jury.
          </div>
        )}

        <div>
          <div className="text-[10px] uppercase tracking-widest text-[var(--ink-3)] mb-2">
            Evidence
          </div>
          <ul className="space-y-1 text-sm font-mono">
            {urls.map((u) => (
              <li key={u}>
                <a
                  href={u}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[var(--accent)] hover:underline break-all"
                >
                  {u}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--rule)] pt-5">
          <div className="text-sm text-[var(--ink-2)]">
            Requested payout:{" "}
            <span className="font-mono text-[var(--ink)]">{formatGen(claim.payout_wei)}</span> GEN
            {claim.paid && <span className="ml-3 text-[var(--accent)] text-xs uppercase tracking-widest">Paid</span>}
          </div>
          <div className="flex gap-2">
            {!claim.assessed && (
              <button
                disabled={!canAct}
                onClick={onAssess}
                className="rounded-sm border border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)] disabled:opacity-30 px-4 py-2 text-xs uppercase tracking-widest transition"
              >
                Run jury
              </button>
            )}
            {claim.assessed && claim.approved && !claim.paid && (
              <button
                disabled={!canAct}
                onClick={onPay}
                className="rounded-sm bg-[var(--accent)] hover:bg-[var(--ink)] disabled:opacity-30 text-[var(--paper)] px-4 py-2 text-xs uppercase tracking-widest transition"
              >
                Release payout
              </button>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}

function short(addr: string) {
  return addr.slice(0, 6) + "…" + addr.slice(-4);
}

function parseGen(s: string): bigint {
  const n = Number(s);
  if (!isFinite(n) || n < 0) throw new Error("invalid GEN amount");
  return BigInt(Math.floor(n * 1e18));
}

function formatGen(wei: number | bigint): string {
  const n = typeof wei === "bigint" ? Number(wei) : wei;
  const v = n / 1e18;
  if (v === 0) return "0";
  if (v < 0.001) return v.toExponential(2);
  return v.toFixed(v < 1 ? 4 : 2);
}

function msg(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  if (e && typeof e === "object") {
    const obj = e as Record<string, unknown>;
    if (typeof obj.message === "string") return obj.message;
    if (typeof obj.shortMessage === "string") return obj.shortMessage;
    if (typeof obj.reason === "string") return obj.reason;
    try { return JSON.stringify(e, null, 2); } catch { return "Unknown error"; }
  }
  return String(e);
}
