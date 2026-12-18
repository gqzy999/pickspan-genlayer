import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createAccount, createClient, generatePrivateKey } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { checkNetwork } from "../chain.js";
import { installTransport } from "../transport.js";
installTransport();

const reader = createClient({ chain: studionet });
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rpc = "https://studio.genlayer.com/api";
const signer = () => {
  const account = createAccount(generatePrivateKey());
  return {
    address: account.address.toLowerCase(),
    checksum: account.address,
    client: createClient({ chain: studionet, account }),
  };
};

export function lab(sourceFile) {
  const source = readFileSync(sourceFile, "utf8");
  const funded = new Set();
  const owner = signer();
  const delegate = signer();
  const path = process.env.LIVE_LOG || ".private/" + owner.address + ".json";
  console.log("Test log:", path);
  const sourceSha256 = createHash("sha256").update(source).digest("hex");
  const evidence = {
    chainId: 61999,
    rpc,
    sourceSha256,
    owner: owner.address,
    delegate: delegate.address,
    steps: {},
  };
  mkdirSync(dirname(path), { recursive: true });
  const save = () =>
    writeFileSync(path, JSON.stringify(evidence, null, 2) + "\n");
  async function read(method, ...args) {
    const value = await reader.readContract({
      address: evidence.address,
      functionName: method,
      args,
      transactionHashVariant: "latest-final",
    });
    return value ? JSON.parse(value) : null;
  }
  async function tx(
    label,
    method,
    args,
    verify,
    { actor = owner, expectedError } = {},
  ) {
    let step = evidence.steps[label];
    if (step?.verified) return step.readback;
    if (!step) {
      await checkNetwork(reader);
      const { distribution, feeValue } =
        await actor.client.estimateTransactionFees();
      assert(
        feeValue <= 200000000000000000n,
        "Test fee deposit exceeds the per-transaction cap",
      );
      if (!funded.has(actor.address)) {
        const faucetHash = await reader.request({
          method: "sim_fundAccount",
          params: [actor.checksum, "2000000000000000000"],
        });
        assert(
          BigInt(await reader.getBalance({ address: actor.checksum })) >=
            feeValue,
          "Faucet balance is insufficient",
        );
        funded.add(actor.address);
        evidence.faucet ??= {};
        evidence.faucet[actor.address] = faucetHash;
      }
      assert(
        BigInt(await reader.getBalance({ address: actor.checksum })) >=
          feeValue,
        "Test balance is insufficient",
      );
      const fees = { distribution, feeValue };
      evidence.steps[label] = step = {
        method,
        args,
        sender: actor.address,
        feeDeposit: feeValue.toString(),
        hash: null,
      };
      save();
      step.hash =
        method === "deploy"
          ? await actor.client.deployContract({
              code: source,
              args: [],
              leaderOnly: false,
              fees,
            })
          : await actor.client.writeContract({
              address: evidence.address,
              functionName: method,
              args,
              value: 0n,
              leaderOnly: false,
              fees,
            });
      save();
    }
    assert(
      step.hash,
      "Submission is uncertain. Check the chain before any retry.",
    );
    console.log(label, step.hash);
    let receipt;
    for (let count = 0; count < 120; count++) {
      try {
        receipt = await reader.getTransaction({ hash: step.hash });
      } catch {
        await delay(4000);
        continue;
      }
      if ([7, "FINALIZED"].includes(receipt?.status)) break;
      if (
        [
          "CANCELED",
          "UNDETERMINED",
          "LEADER_TIMEOUT",
          "VALIDATORS_TIMEOUT",
        ].includes(receipt?.statusName)
      ) {
        throw Error("Terminal consensus status " + receipt.statusName);
      }
      await delay(4000);
    }
    assert(
      [7, "FINALIZED"].includes(receipt?.status),
      "Finalization not confirmed",
    );
    assert.equal(receipt.from_address.toLowerCase(), step.sender);
    assert.equal(
      receipt.result_name,
      "MAJORITY_AGREE",
      "Consensus did not agree",
    );
    const entries = [receipt.consensus_data?.leader_receipt].flat();
    const leader =
      entries.find((item) => item?.mode === "leader") ?? entries[0];
    assert(leader, "Leader receipt unavailable");
    Object.assign(step, {
      status: "FINALIZED",
      consensus: "MAJORITY_AGREE",
      execution: leader.execution_result,
    });
    if (step.execution !== "SUCCESS")
      step.error =
        leader.result?.payload?.readable ??
        leader.result?.payload ??
        leader.result?.readable ??
        JSON.stringify(leader.result);
    save();
    if (expectedError) {
      assert.equal(step.execution, "ERROR");
      assert(String(step.error).includes(expectedError), String(step.error));
    } else
      assert.equal(step.execution, "SUCCESS", leader.result?.payload?.readable);
    step.readback = await verify(receipt, step.execution);
    step.verified = true;
    save();
    console.log(label, step.status, step.execution);
    return step.readback;
  }
  async function deploy() {
    return tx("deployment", "deploy", [], async (receipt) => {
      evidence.address = receipt.data.contract_address;
      assert.equal(await reader.getContractCode(evidence.address), source);
      return { address: evidence.address, sourceVerified: true };
    });
  }
  return { owner, delegate, read, tx, deploy };
}
