// Renting real machines on Akash. Server only.
//
// The flow, in steps the server moves forward one at a time:
//   place()  -> a deployment with a GPU profile, a price ceiling and a deposit in ACT
//   step()   -> takes the cheapest open bid, makes the lease, sends the manifest to
//               the provider, then waits until the service port answers
//   close()  -> closes the deployment; Akash returns the unused deposit
import https from "node:https";
import net from "node:net";
import {
  ACT_DENOM,
  JwtTokenManager,
  createChainNodeSDK,
  createStargateClient,
  generateManifest,
  generateManifestVersion,
  manifestToSortedJSON,
  type SDLInput,
} from "@akashnetwork/chain-sdk";
import { Secp256k1HdWallet } from "@cosmjs/amino";
import { needsHttpProbe, setupById, type SetupId } from "@/lib/setups";

const csv = (v: string | undefined, d: string[]) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : d);
const RPC = () => csv(process.env.AKASH_RPC, ["https://rpc.akashnet.net:443", "https://akash-rpc.publicnode.com:443", "https://akash-rpc.polkachu.com:443"]);
const GRPC = () => csv(process.env.AKASH_GRPC, ["https://akash-grpc.publicnode.com:443", "https://akash.lavenderfive.com:443"]);

/** About one block every 6.1 s on Akash. */
export const BLOCKS_PER_HOUR = 590;
/** Akash refuses a deposit under 5 ACT. One ACT is counted as one dollar. */
export const MIN_DEPOSIT_UACT = 5_000_000;

export interface Spec {
  setup: SetupId;
  model: string;
  ram?: string;
  maxUsdPerHour: number; // ceiling we pay providers
  secret: string; // token or password for the setup
  image?: string; // custom image
  port?: number; // custom image port
  sshKey?: string;
}

export interface ChainState {
  dseq: string;
  stage: "placed" | "leased";
  placedAt: number;
  provider?: string;
  hostUri?: string;
  gseq?: number;
  oseq?: number;
  providerUsdPerHour?: number;
}

// The SSH setup's start command. It is a fixed string: the renter's public key
// reaches the container only as the AUTHORIZED_KEY environment variable and is
// written with printf "%s" inside double quotes, so the shell never runs it as
// code. The key itself must also match SSH_KEY_RE in lib/setups.ts.
const SSH_BOOT =
  'export DEBIAN_FRONTEND=noninteractive; apt-get update -qq && apt-get install -y -qq openssh-server >/dev/null && mkdir -p /run/sshd /root/.ssh && chmod 700 /root/.ssh && printf "%s\\n" "$AUTHORIZED_KEY" > /root/.ssh/authorized_keys && chmod 600 /root/.ssh/authorized_keys && exec /usr/sbin/sshd -D -o PasswordAuthentication=no -o PermitRootLogin=prohibit-password';

/** The service the provider runs for a setup. Exported for tests. */
export function serviceFor(spec: Spec): { service: Record<string, unknown>; port: number } {
  const s = setupById(spec.setup);
  if (!s) throw new Error(`Unknown setup ${spec.setup}.`);
  const expose = (port: number, as = 80) => [{ port, as, to: [{ global: true }] }];
  switch (spec.setup) {
    case "jupyter":
      return { port: 8888, service: { image: s.image, env: [`JUPYTER_TOKEN=${spec.secret}`], expose: expose(8888) } };
    case "desktop":
      return { port: 3000, service: { image: s.image, env: ["CUSTOM_USER=warp", `PASSWORD=${spec.secret}`], expose: expose(3000) } };
    case "comfyui":
      return { port: 8188, service: { image: s.image, expose: expose(8188) } };
    case "openwebui":
      return { port: 8080, service: { image: s.image, expose: expose(8080) } };
    case "ssh":
      if (!spec.sshKey) throw new Error("The SSH setup needs a public key.");
      return { port: 22, service: { image: s.image, env: [`AUTHORIZED_KEY=${spec.sshKey}`], command: ["bash", "-c"], args: [SSH_BOOT], expose: expose(22, 22) } };
    case "custom":
      if (!spec.image || !spec.port) throw new Error("Your own image needs a name and a port.");
      return { port: spec.port, service: { image: spec.image, expose: expose(spec.port) } };
  }
}

export function sdlFor(spec: Spec): SDLInput {
  const { service } = serviceFor(spec);
  const uactPerBlock = Math.max(1, Math.floor((spec.maxUsdPerHour * 1_000_000) / BLOCKS_PER_HOUR));
  return {
    version: "2.0",
    services: { app: service },
    profiles: {
      compute: {
        app: {
          resources: {
            cpu: { units: 4 },
            memory: { size: "16Gi" },
            storage: [{ size: "60Gi" }],
            gpu: { units: 1, attributes: { vendor: { nvidia: [{ model: spec.model, ...(spec.ram ? { ram: spec.ram } : {}) }] } } },
          },
        },
      },
      placement: { warp: { pricing: { app: { denom: ACT_DENOM, amount: uactPerBlock } } } },
    },
    deployment: { app: { warp: { profile: "app", count: 1 } } },
  } as unknown as SDLInput;
}

async function manifestOf(spec: Spec) {
  const m = generateManifest(sdlFor(spec));
  if (!m.ok) throw new Error(`Akash refused the machine description: ${JSON.stringify(m.value).slice(0, 300)}`);
  return { groups: m.value.groups, groupSpecs: m.value.groupSpecs, hash: await generateManifestVersion(m.value.groups) };
}

type Conn = { sdk: ReturnType<typeof createChainNodeSDK>; owner: string; wallet: Secp256k1HdWallet };
let conn: Promise<Conn> | null = null;

export function akash(): Promise<Conn> {
  conn ??= open().catch((e) => {
    conn = null;
    throw e;
  });
  return conn;
}

async function open(): Promise<Conn> {
  const mnemonic = process.env.AKASH_MNEMONIC;
  if (!mnemonic) throw new Error("AKASH_MNEMONIC is not set.");
  const wallet = await Secp256k1HdWallet.fromMnemonic(mnemonic, { prefix: "akash" });
  const [{ address: owner }] = await wallet.getAccounts();
  let rpc = "";
  for (const u of RPC()) {
    try {
      const r = await fetch(`${u.replace(/\/$/, "")}/status`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
      if ((await r.json())?.result?.node_info?.network) {
        rpc = u;
        break;
      }
    } catch {}
  }
  if (!rpc) throw new Error("No Akash RPC endpoint answered.");
  for (const g of GRPC()) {
    try {
      const sdk = createChainNodeSDK({ query: { baseUrl: g }, tx: { signer: createStargateClient({ baseUrl: rpc, signerMnemonic: mnemonic }) } });
      await sdk.cosmos.bank.v1beta1.getBalance({ address: owner, denom: ACT_DENOM });
      return { sdk, owner, wallet };
    } catch {}
  }
  throw new Error("No Akash gRPC endpoint answered.");
}

/** ACT held by the Warp Akash wallet, in dollars. */
export async function actBalance(): Promise<number> {
  const { sdk, owner } = await akash();
  const r = await sdk.cosmos.bank.v1beta1.getBalance({ address: owner, denom: ACT_DENOM });
  return Number(r.balance?.amount ?? 0) / 1e6;
}

/**
 * Places the order. `beforeBroadcast` receives the deployment state first, so the
 * caller can save the dseq before anything is sent: a timeout after the
 * broadcast can then never leave a deposit nobody knows to close.
 */
export async function place(spec: Spec, depositUsd: number, beforeBroadcast?: (s: ChainState) => Promise<void>): Promise<ChainState> {
  const { sdk, owner } = await akash();
  const { groupSpecs, hash } = await manifestOf(spec);
  const deposit = Math.max(MIN_DEPOSIT_UACT, Math.round(depositUsd * 1e6));
  const block = await sdk.cosmos.base.tendermint.v1beta1.getLatestBlock({});
  const dseq = block.block!.header!.height;
  const state: ChainState = { dseq: dseq.toString(), stage: "placed", placedAt: Date.now() };
  if (beforeBroadcast) await beforeBroadcast(state);
  await sdk.akash.deployment.v1beta4.createDeployment({
    id: { owner, dseq },
    groups: groupSpecs,
    hash,
    deposit: { amount: { denom: ACT_DENOM, amount: String(deposit) }, sources: [1] },
    reclamation: undefined,
  } as never);
  return state;
}

// Providers serve self-signed certificates. The request carries a short-lived
// JWT that only grants access to our own leases.
function toProvider(method: "GET" | "PUT", url: string, jwt: string, body?: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method,
      rejectUnauthorized: false,
      timeout: 20_000,
      headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json", ...(body ? { "Content-Length": Buffer.byteLength(body) } : {}) },
    }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on("timeout", () => req.destroy(new Error("The provider did not answer in time.")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function jwt(c: Conn) {
  const now = Math.floor(Date.now() / 1000);
  return new JwtTokenManager(c.wallet).generateToken({ iss: c.owner, iat: now, nbf: now, exp: now + 600, version: "v1", leases: { access: "full" } } as never);
}

function portAnswers(host: string, port: number): Promise<boolean> {
  return new Promise((done) => {
    const s = net.connect({ host, port, timeout: 6000 });
    const end = (ok: boolean) => {
      s.destroy();
      done(ok);
    };
    s.once("connect", () => end(true)).once("timeout", () => end(false)).once("error", () => end(false));
  });
}

export type StepResult =
  | { ready: false; state: ChainState; waiting: string }
  | { ready: true; state: ChainState; url: string; access: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function step(spec: Spec, state: ChainState): Promise<StepResult> {
  const c = await akash();
  const dseq = BigInt(state.dseq);
  if (state.stage === "placed") {
    const { bids } = await c.sdk.akash.market.v1beta5.getBids({ filters: { owner: c.owner, dseq, gseq: 0, oseq: 0, provider: "", state: "open", bseq: 0 } } as never);
    if (!bids.length) return { ready: false, state, waiting: "Waiting for a provider to offer this GPU." };
    const best = bids.map((b) => b.bid!).sort((a, b) => Number(a.price?.amount ?? 0) - Number(b.price?.amount ?? 0))[0];
    const id = best.id!;
    await c.sdk.akash.market.v1beta5.createLease({ bidId: id } as never);
    const { provider } = await c.sdk.akash.provider.v1beta4.getProvider({ owner: id.provider } as never);
    const hostUri = provider!.hostUri.replace(/\/$/, "");
    const next: ChainState = {
      ...state, stage: "leased", provider: id.provider, hostUri, gseq: id.gseq, oseq: id.oseq,
      providerUsdPerHour: (Number(best.price?.amount ?? 0) * BLOCKS_PER_HOUR) / 1e6,
    };
    const { groups } = await manifestOf(spec);
    let put = { status: 0, text: "" };
    for (let i = 0; i < 3 && !(put.status >= 200 && put.status < 300); i++) {
      if (i) await sleep(3000);
      put = await toProvider("PUT", `${hostUri}/deployment/${state.dseq}/manifest`, await jwt(c), manifestToSortedJSON(groups)).catch((e) => ({ status: 0, text: String(e) }));
    }
    if (!(put.status >= 200 && put.status < 300)) throw new ProviderRefused(`The provider refused the setup (${put.status} ${put.text.slice(0, 160)}).`);
    return { ready: false, state: next, waiting: "Provider found. Loading your setup." };
  }

  const st = await toProvider("GET", `${state.hostUri}/lease/${state.dseq}/${state.gseq}/${state.oseq}/status`, await jwt(c));
  if (st.status === 200) {
    const body = JSON.parse(st.text);
    const app = body?.services?.app;
    if (spec.setup === "ssh") {
      const fp = (body?.forwarded_ports?.app ?? []).find((p: { port: number }) => p.port === 22);
      if (app?.available >= 1 && fp?.host && fp?.externalPort && (await portAnswers(fp.host, fp.externalPort)))
        return { ready: true, state, url: `ssh://root@${fp.host}:${fp.externalPort}`, access: `ssh root@${fp.host} -p ${fp.externalPort}` };
      return { ready: false, state, waiting: "Installing SSH on the machine. This takes a minute or two." };
    }
    const uri: string | undefined = app?.uris?.[0];
    if (app?.available >= 1 && uri) {
      const live = !needsHttpProbe(spec.setup) || await fetch(`http://${uri}/`, { redirect: "manual", signal: AbortSignal.timeout(8000), cache: "no-store" }).then((r) => r.status < 500, () => false);
      if (live) {
        const url = spec.setup === "jupyter" ? `http://${uri}/lab?token=${spec.secret}` : `http://${uri}/`;
        const access =
          spec.setup === "jupyter" ? "The link signs you in. Don't share it."
          : spec.setup === "desktop" ? `Sign in as warp with the password ${spec.secret}`
          : spec.setup === "openwebui" ? "The first account you make on it owns the machine."
          : spec.setup === "comfyui" ? "Anyone with the link can use it, so keep it to yourself."
          : "Your own image: its sign-in is whatever you built into it.";
        return { ready: true, state, url, access };
      }
    }
  }
  return { ready: false, state, waiting: "Loading your setup. Big images take a few minutes." };
}

export class ProviderRefused extends Error {}

/** Closes a deployment. Safe to call twice. */
export async function close(dseq: string): Promise<void> {
  const { sdk, owner } = await akash();
  try {
    await sdk.akash.deployment.v1beta4.closeDeployment({ id: { owner, dseq: BigInt(dseq) } } as never);
  } catch (e) {
    if (!(await isOpen(dseq).catch(() => true))) return;
    throw e;
  }
}

export async function isOpen(dseq: string): Promise<boolean> {
  const { sdk, owner } = await akash();
  try {
    const r = await sdk.akash.deployment.v1beta4.getDeployment({ id: { owner, dseq: BigInt(dseq) } } as never);
    return r.deployment?.state === 1;
  } catch (e) {
    // A dseq saved before a broadcast that never landed: nothing to close.
    if (/not found/i.test(e instanceof Error ? e.message : String(e))) return false;
    throw e;
  }
}
