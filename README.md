# Pickspan

A reusable release gate for repeating four-shaft weaving drafts. A designer specifies a mill, a maximum float length and one written lift instruction per pick. GenLayer agrees on the full lift plan. The contract then inspects both fabric directions across repeat boundaries. The named mill must countersign the exact passing plan before an integration can retrieve it from the release view.

**[Contract](contract.py) · [Recorded transactions](evidence/run.json) · [Read-only checks](evidence/verification.txt) · [Validation](evidence/lint.txt)**

Stable Studionet 61999 · `0xe5CA92560Ef1D21138e55400aBDD080E41065FdF` · [Deployment](https://explorer-studio.genlayer.com/tx/0x36517b863b1b9e827e50e7e8f93195155f63f3f3e6f53cd2011123ec0eea09d4)

## Integration

The namespace is the lowercase designer address followed by a slash and a decimal u32 number. Store the key alongside the source order. It identifies one immutable specification. Use a new number for a revision.

| Call | Meaning |
|---|---|
| inspect_draft(number, mill, limit, instructions) | Designer writes 2–8 newline-separated ASCII pick descriptions, each at most 96 characters with at least four after trimming. Set a limit from 1 to 4. The mill must be a distinct nonzero address. |
| inspect_record(key) | Read the JSON evidence, including raw instructions, plan, limit, mill, faults and state. Unknown keys return the empty string. |
| release(key, expected_plan) | The named mill compares the design and signs the exact space-separated words. Only READY can become RELEASED. |
| production_plan(key) | Read the signed words. Returns the empty string in all other cases. Treat this view as the machine-facing authorization. |

For instance, submit these two lines with limit 1.

```text
Raise shafts one and three.
Lift the second and fourth shafts.
```

After finality, check the stored lift plan against the original instructions before signing `release(key, "1010 0101")`. Read production_plan at latest-final after that transaction succeeds. A blocked draft cannot be overridden. A designer cannot self-approve. Plans are public even if authorization is withheld.

## What is being agreed

A straight draw repeats the four warp ends on shafts 1, 2, 3, 4 in that order. Each word has one bit per shaft. A one means lifted. The validator independently interprets the original text, without seeing a proposed interpretation in its prompt. It compares every bit of every row after normalizing separators. A different well-formed plan still disagrees. Invalid output cannot produce a record. The contract never asks a model to decide pass or fail.

A pick is a row. An end is a column. For both axes, scan all starts whose predecessor in the circular line differs. Each maximal run has exactly one such start. A uniform line has none and is unbound indefinitely. Faults report the one-based line and start, bit value, length and whether the run wraps. **Length zero denotes an unbounded run.** Both faces are checked. For h picks, inspection takes O(4h) time plus the reported faults.

| Recorded case | Interpretation and outcome |
|---|---|
| 1 | Alternating plain weave passes limit 1. The designer's release fails with MILL_ONLY. The mill releases it. |
| 2 | Twill at limit 1 is BLOCKED. In 1001 the last and first lifted ends touch. The mill's release fails with NOT_READY. |
| 3 | The same twill at limit 2 passes and is released. |
| 4 | A continuously lifted shaft blocks the repeat even at limit 4. |

## Boundaries

The designer selects the limit. Integrators must check the designer and mill identities, agreed limit and job number. Consensus may reproduce a mistaken interpretation, so the mill reviews the words before approval. This model assumes four repeating ends and identical pick repeats, without selvedges, special threading, yarn strength or loom-specific control codes. No physical equipment is actuated.

## Reproduce the checks

Use Node 24 and Python 3.12 in a virtual environment. The client dependencies are pinned by the lockfile. GenVM resolves the Python runner from the declaration on the first line of contract.py.

```sh
npm ci --ignore-scripts
npm test
python -m pip install genvm-linter==0.11.0
genvm-lint check contract.py
npm run verify
```

The Python suite uses a local VM harness with independent proposal and validation calls. Only the integration run uses live GenLayer consensus. Verification is read-only and requires access to https://studio.genlayer.com/api. It checks chain 61999, deployed source bytes, transaction hashes, senders, targets, decoded methods and arguments, FINALIZED, MAJORITY_AGREE, expected SUCCESS or named execution errors, and current latest-final records. Intermediate snapshots were recorded after the original transactions and are not historical state queries. The faucet entries fund temporary SDK signers and are outside the business transaction count.

For a **new deployment** and a separate set of signed test transactions, run `node scripts/live.mjs` from the repository root. Keys exist only in memory. The fixture requires a functioning Studionet faucet, rejects nonzero gas prices and caps each estimated test deposit at 0.2 GEN. It logs under the ignored .private directory by default. Do not rerun it to verify the published instance.

Licensed under Apache-2.0.
