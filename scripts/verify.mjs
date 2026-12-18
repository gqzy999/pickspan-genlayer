import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { abi } from "genlayer-js";
import { reader, rpc } from "../chain.js";
import { installTransport, leader } from "../transport.js";
installTransport();
const get = (p) => JSON.parse(readFileSync(p));
const run = get("evidence/run.json");
const { address } = run;
assert.equal(run.chainId, 61999);
assert.equal(run.rpc, rpc);
assert.equal(Number(await reader.getChainId()), 61999);
const source = readFileSync("contract.py");
assert.equal(
  createHash("sha256").update(source).digest("hex"),
  run.sourceSha256,
);
assert.deepEqual(Buffer.from(await reader.getContractCode(address)), source);
console.log("61999 · exact deployed bytes", address, run.sourceSha256);
const used = new Set();
async function receipt(entry, expected) {
  const { hash, sender, method, args } = entry;
  assert(!used.has(hash));
  used.add(hash);
  const tx = await reader.getTransaction({ hash });
  assert.equal(tx.hash.toLowerCase(), hash);
  assert.equal(tx.from_address.toLowerCase(), sender);
  const result = leader(tx);
  const fields = {
    status: tx.statusName,
    consensus: tx.result_name,
    execution: result.execution_result,
  };
  assert.deepEqual(fields, {
    status: "FINALIZED",
    consensus: "MAJORITY_AGREE",
    execution: expected ? "ERROR" : "SUCCESS",
  });
  if (expected)
    assert.equal(
      result.result.payload?.readable ?? result.result.payload,
      expected,
    );
  if (method === "deploy")
    assert.equal(tx.data.contract_address.toLowerCase(), address.toLowerCase());
  else {
    assert.equal(tx.to_address.toLowerCase(), address.toLowerCase());
    const call = abi.calldata.decode(
      Buffer.from(tx.data.calldata.base64, "base64"),
    );
    assert.equal(call.get(""), method);
    const norm = (x) =>
      typeof x === "number"
        ? BigInt(x)
        : typeof x === "string" && /^0x[a-f0-9]{40}$/i.test(x)
          ? x.toLowerCase()
          : x;
    assert.deepEqual(call.get("args").map(norm), args.map(norm));
  }
  console.log(
    method,
    hash,
    ...Object.values(fields),
    ...(expected ? [expected] : []),
  );
  return fields;
}
const state = async (key) =>
  JSON.parse(
    await reader.readContract({
      address,
      functionName: "inspect_record",
      args: [key],
      transactionHashVariant: "latest-final",
    }),
  );
const key = (i) => run.owner + "/" + i;
async function check(spec) {
  assert.deepEqual(
    Object.keys(run.steps),
    spec.map((s) => s[0]),
  );
  const snapshots = new Map();
  for (const [label, id, method, who, status, error] of spec) {
    const step = run.steps[label];
    assert.equal(step.verified, true);
    assert.equal(step.method, method);
    assert.equal(step.sender, run[who]);
    const fields = await receipt(step, error);
    for (const [field, value] of Object.entries(fields))
      assert.equal(step[field], value);
    if (!id) continue;
    assert.equal(step.readback.key, key(id));
    assert.equal(step.readback.state, status);
    if (typeof step.args[0] === "number") assert.equal(step.args[0], id);
    else assert.equal(step.args[0], key(id));
    if (error) {
      assert.equal(step.error, error);
      assert.deepEqual(step.readback, snapshots.get(id));
    }
    snapshots.set(id, step.readback);
  }
  const rows = [];
  for (const [id, last] of snapshots) {
    const current = await state(key(id));
    assert.deepEqual(current, last);
    console.log("latest-final", current.key, current.state);
    rows.push(current);
  }
  return rows;
}
const rows = await check([
  ["deployment", 0, "deploy", "owner"],
  ["pattern1", 1, "inspect_draft", "owner", "READY"],
  ["wrongMill", 1, "release", "owner", "READY", "MILL_ONLY"],
  ["approve", 1, "release", "delegate", "RELEASED"],
  ["pattern2", 2, "inspect_draft", "owner", "BLOCKED"],
  ["blocked", 2, "release", "delegate", "BLOCKED", "NOT_READY"],
  ["pattern3", 3, "inspect_draft", "owner", "READY"],
  ["approveTwill", 3, "release", "delegate", "RELEASED"],
  ["pattern4", 4, "inspect_draft", "owner", "BLOCKED"],
]);
const twill = "1001 1100 0110 0011";
const plans = ["1010 0101", twill, twill, "1000 1100"];
for (const [i, row] of rows.entries()) {
  const args = run.steps["pattern" + (i + 1)].args;
  assert.equal(row.owner, run.owner);
  assert.equal(row.mill, run.delegate);
  assert.deepEqual(args, [
    i + 1,
    row.mill,
    [1, 1, 2, 4][i],
    row.instructions.join("\n"),
  ]);
  assert.equal(row.limit, args[2]);
  assert.equal(row.plan.join(" "), plans[i]);
  const plan = await reader.readContract({
    address,
    functionName: "production_plan",
    args: [row.key],
    transactionHashVariant: "latest-final",
  });
  assert.equal(plan, i % 2 === 0 ? plans[i] : "");
  if (i % 2 === 0) assert.deepEqual(row.faults, []);
}
assert(
  rows[1].faults.some((f) => f.wraps && f.length === 2 && f.axis === "pick"),
);
assert(rows[3].faults.some((f) => f.axis === "end" && f.length === 0));
console.log("Release views and cyclic witnesses verified");
