import assert from "node:assert/strict";
import { lab } from "./studionet.mjs";
const { deploy, owner, delegate, tx, read } = lab("contract.py");
await deploy();
const key = (i) => owner.address + "/" + i;
const last = new Map();
async function run(
  id,
  label,
  method,
  args,
  status,
  actor = owner,
  expectedError,
) {
  return tx(
    label,
    method,
    args,
    async () => {
      const row = await read("inspect_record", key(id));
      if (expectedError) assert.deepEqual(row, last.get(id));
      assert.equal(row.state, status);
      last.set(id, row);
      return row;
    },
    { actor, expectedError },
  );
}
const check = (i, limit, text, state) =>
  run(
    i,
    "pattern" + i,
    "inspect_draft",
    [i, delegate.address, limit, text],
    state,
  );
const plain = "Raise shafts one and three.\nLift the second and fourth shafts.";
const twill =
  "Lift shafts one and four.\nLift shafts one and two.\nLift shafts two and three.\nLift shafts three and four.";
const plan = "1010 0101";
await check(1, 1, plain, "READY");
await run(
  1,
  "wrongMill",
  "release",
  [key(1), plan],
  "READY",
  owner,
  "MILL_ONLY",
);
await run(1, "approve", "release", [key(1), plan], "RELEASED", delegate);
await check(2, 1, twill, "BLOCKED");
await run(
  2,
  "blocked",
  "release",
  [key(2), "1001 1100 0110 0011"],
  "BLOCKED",
  delegate,
  "NOT_READY",
);
await check(3, 2, twill, "READY");
await run(
  3,
  "approveTwill",
  "release",
  [key(3), "1001 1100 0110 0011"],
  "RELEASED",
  delegate,
);
await check(4, 4, "Lift only shaft one.\nLift shafts one and two.", "BLOCKED");
