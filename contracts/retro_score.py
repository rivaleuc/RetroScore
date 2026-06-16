# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }

import json
import typing
import dataclasses
from genlayer import *


DEFAULT_RUBRIC = (
    "Assess the claim's positive ecosystem impact, open-source contribution quality, "
    "real user / usage metrics, and innovation. Favor verifiable public evidence over "
    "marketing language. Penalize vague or unverifiable claims. Approve only when the "
    "evidence substantiates meaningful, lasting public-goods contribution."
)


@allow_storage
@dataclasses.dataclass
class Claim:
    submitter: str
    description: str
    evidence_urls: str  # comma-separated to keep schema simple
    payout_wei: u256
    score: u256
    approved: bool
    assessed: bool
    paid: bool
    reasoning: str


def _addr_key(addr: Address) -> str:
    return str(addr)


# Supported GenLayer value-transfer primitive: sending GEN to an EOA/EVM address
# is an external message routed through the IC's ghost contract via the EVM
# contract interface's emit_transfer(value=...). (gl.transfer(...) is not a
# supported GenVM API.)
@gl.evm.contract_interface
class _Payee:
    class View:
        pass

    class Write:
        pass


class RetroScore(gl.Contract):
    owner: str
    rubric: str
    claims: DynArray[Claim]
    treasury_wei: u256

    def __init__(self):
        self.owner = _addr_key(gl.message.sender_address)
        self.rubric = DEFAULT_RUBRIC
        self.treasury_wei = u256(0)

    # ----- treasury -----

    @gl.public.write.payable
    def fund_treasury(self) -> None:
        self.treasury_wei += gl.message.value

    @gl.public.view
    def treasury_balance(self) -> int:
        return int(self.treasury_wei)

    # ----- rubric (owner only) -----

    @gl.public.write
    def set_rubric(self, new_rubric: str) -> None:
        if _addr_key(gl.message.sender_address) != self.owner:
            raise gl.vm.UserError("only owner can update rubric")
        if not new_rubric.strip():
            raise gl.vm.UserError("rubric cannot be empty")
        self.rubric = new_rubric.strip()

    # ----- claims -----

    @gl.public.write
    def submit_claim(
        self,
        description: str,
        evidence_urls: str,
        requested_payout_wei: int,
    ) -> int:
        desc = description.strip()
        ev = evidence_urls.strip()
        if not desc:
            raise gl.vm.UserError("description required")
        if not ev:
            raise gl.vm.UserError("at least one evidence URL required")
        if requested_payout_wei < 0:
            raise gl.vm.UserError("payout must be >= 0")

        self.claims.append(
            Claim(
                submitter=_addr_key(gl.message.sender_address),
                description=desc,
                evidence_urls=ev,
                payout_wei=u256(requested_payout_wei),
                score=u256(0),
                approved=False,
                assessed=False,
                paid=False,
                reasoning="",
            )
        )
        return len(self.claims) - 1

    @gl.public.write
    def assess_claim(self, claim_idx: int) -> None:
        if claim_idx < 0 or claim_idx >= len(self.claims):
            raise gl.vm.UserError("invalid claim index")

        claim = gl.storage.copy_to_memory(self.claims[claim_idx])
        if claim.assessed:
            raise gl.vm.UserError("claim already assessed")

        rubric = self.rubric
        urls = [u.strip() for u in claim.evidence_urls.split(",") if u.strip()][:4]

        precedents = self._retrieve_precedents(claim.description)

        result = self._run_assessment(rubric, claim.description, urls, precedents)

        self.claims[claim_idx].score = u256(result["score"])
        self.claims[claim_idx].approved = bool(result["approved"])
        self.claims[claim_idx].assessed = True
        self.claims[claim_idx].reasoning = result["reasoning"]

    @gl.public.write
    def pay_out(self, claim_idx: int) -> None:
        if claim_idx < 0 or claim_idx >= len(self.claims):
            raise gl.vm.UserError("invalid claim index")
        claim = gl.storage.copy_to_memory(self.claims[claim_idx])
        if not claim.assessed:
            raise gl.vm.UserError("claim not yet assessed")
        if not claim.approved:
            raise gl.vm.UserError("claim was not approved")
        if claim.paid:
            raise gl.vm.UserError("claim already paid")
        if self.treasury_wei < claim.payout_wei:
            raise gl.vm.UserError("treasury insufficient")

        self.claims[claim_idx].paid = True
        self.treasury_wei -= claim.payout_wei
        # Supported transfer API: external message to the submitter (EOA) carrying GEN.
        _Payee(Address(claim.submitter)).emit_transfer(value=u256(int(claim.payout_wei)))

    # ----- views -----

    @gl.public.view
    def get_claim(self, claim_idx: int) -> dict:
        if claim_idx < 0 or claim_idx >= len(self.claims):
            return {"exists": False}
        c = self.claims[claim_idx]
        return {
            "exists": True,
            "idx": claim_idx,
            "submitter": c.submitter,
            "description": c.description,
            "evidence_urls": c.evidence_urls,
            "payout_wei": int(c.payout_wei),
            "score": int(c.score),
            "approved": bool(c.approved),
            "assessed": bool(c.assessed),
            "paid": bool(c.paid),
            "reasoning": c.reasoning,
        }

    @gl.public.view
    def list_claims(self, offset: int, limit: int) -> list:
        if offset < 0:
            offset = 0
        if limit <= 0 or limit > 50:
            limit = 50
        n = len(self.claims)
        end = min(n, offset + limit)
        out = []
        for i in range(offset, end):
            c = self.claims[i]
            out.append(
                {
                    "idx": i,
                    "submitter": c.submitter,
                    "description": c.description,
                    "payout_wei": int(c.payout_wei),
                    "score": int(c.score),
                    "approved": bool(c.approved),
                    "assessed": bool(c.assessed),
                    "paid": bool(c.paid),
                }
            )
        return out

    @gl.public.view
    def stats(self) -> dict:
        n = len(self.claims)
        assessed = 0
        approved = 0
        paid = 0
        total_paid_wei = u256(0)
        for c in self.claims:
            if c.assessed:
                assessed += 1
                if c.approved:
                    approved += 1
                    if c.paid:
                        paid += 1
                        total_paid_wei += c.payout_wei
        return {
            "total_claims": n,
            "assessed": assessed,
            "approved": approved,
            "paid": paid,
            "treasury_wei": int(self.treasury_wei),
            "total_paid_wei": int(total_paid_wei),
        }

    # ----- internals -----

    def _retrieve_precedents(self, description: str) -> list:
        """Deterministic precedent retrieval over already-assessed claims using
        keyword overlap (no embeddings / external model dependency, so the
        contract runs on the stock GenVM runner and every validator computes the
        same precedent set)."""
        words = set(w.lower() for w in description.split() if len(w) > 4)
        scored = []
        for i in range(len(self.claims)):
            past = self.claims[i]
            if not past.assessed:
                continue
            past_words = set(w.lower() for w in past.description.split() if len(w) > 4)
            overlap = len(words & past_words)
            if overlap > 0:
                scored.append((overlap, i, past))
        scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
        precedents = []
        for _, idx, past in scored[:3]:
            precedents.append(
                {
                    "description": past.description[:200],
                    "score": int(past.score),
                    "approved": bool(past.approved),
                }
            )
        return precedents

    def _run_assessment(
        self,
        rubric: str,
        description: str,
        urls: list,
        precedents: list,
    ) -> dict:
        def leader_fn() -> str:
            evidence_blocks = []
            screenshots = []
            for url in urls:
                # Reachable APIs return JSON / HTML as a string directly
                try:
                    raw = gl.nondet.web.request(url, method="GET")
                    if raw:
                        evidence_blocks.append(
                            f"EVIDENCE ({url}):\n{raw[:2500]}"
                        )
                except Exception:
                    pass
                # If the URL is a GitHub profile / contributions page, also try a screenshot
                if "github.com" in url and "api." not in url:
                    try:
                        png = gl.nondet.web.render(url, mode="screenshot")
                        if png and len(screenshots) < 2:
                            screenshots.append(png)
                    except Exception:
                        pass

            precedent_block = (
                "\n".join(
                    f"- score {p['score']}, approved={p['approved']}, "
                    f"sim={p['similarity']:.2f}: {p['description']}"
                    for p in precedents
                )
                if precedents
                else "(no semantic precedents yet)"
            )

            evidence_joined = "\n\n---\n\n".join(evidence_blocks) if evidence_blocks else "(no evidence text fetched)"

            prompt = f"""You are part of a decentralized jury scoring a retroactive public-goods funding claim.

RUBRIC:
{rubric}

SEMANTIC PRECEDENTS (most similar past claims):
{precedent_block}

CLAIM:
{description}

EVIDENCE FETCHED:
{evidence_joined}

If screenshots are attached, reason about contribution graphs / activity heatmaps visible in them.

Reply ONLY with valid JSON of the form:
{{"score": <int 0-100>, "approved": <bool>, "reasoning": "<two short sentences citing the strongest evidence>"}}

No markdown, no code fences, no extra text.
"""
            raw = gl.nondet.exec_prompt(
                prompt,
                images=screenshots if screenshots else None,
            )
            text = raw if isinstance(raw, str) else json.dumps(raw)
            text = text.strip()
            if text.startswith("```"):
                text = text.strip("`")
                if text.startswith("json"):
                    text = text[4:]
                text = text.strip()
            return text

        def validator_fn(leader_result) -> bool:
            if not isinstance(leader_result, gl.vm.Return):
                return False
            try:
                parsed = json.loads(leader_result.calldata)
                s = parsed.get("score")
                if not isinstance(s, int) or s < 0 or s > 100:
                    return False
                if not isinstance(parsed.get("approved"), bool):
                    return False
                if not isinstance(parsed.get("reasoning"), str):
                    return False
                return True
            except Exception:
                return False

        result_str = gl.vm.run_nondet_unsafe(leader_fn, validator_fn)
        return json.loads(result_str)
