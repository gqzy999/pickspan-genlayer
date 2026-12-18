import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

export const chain = studionet;
export const rpc = "https://studio.genlayer.com/api";
export const reader = createClient({ chain });

export async function checkNetwork(client = reader) {
  if (Number(await client.getChainId()) !== 61999)
    throw Error("Expected Stable Studionet (61999).");
  if (
    BigInt(await client.request({ method: "eth_gasPrice", params: [] })) !== 0n
  ) {
    throw Error("Studionet reported a nonzero gas price. Submission stopped.");
  }
}
