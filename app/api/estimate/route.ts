import { handle, HttpError, json } from "@/lib/api";
import { cardJson, market } from "@/lib/market/gpus";
import { estimateFor, isJob, JOBS } from "@/lib/estimate";
import { UserError } from "@/lib/machines";

/**
 * Public: a rough estimate of time and cost for a job. ?job=images&amount=100
 * With &card=a100/80Gi, one card; without it, every card we have figures for.
 */
export const GET = handle(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const job = q.get("job");
  if (!isJob(job)) throw new HttpError(400, `Pick a job: ${Object.keys(JOBS).join(", ")}.`);
  const amount = Number(q.get("amount"));
  const card = q.get("card");
  const m = await market().catch(() => {
    throw new HttpError(503, "The Akash price feed isn't answering. Try again in a minute.");
  });
  const info = { job, amount, unit: JOBS[job].unit, label: "rough estimate" };
  if (card) {
    const c = m.cards.find((x) => x.key === card);
    if (!c) throw new HttpError(404, "That card isn't on the market right now.");
    return json({ ...info, card: cardJson(c), estimate: estimateFor(c, job, amount) });
  }
  const rows = [];
  for (const c of m.cards) {
    try {
      rows.push({ card: cardJson(c), estimate: estimateFor(c, job, amount) });
    } catch (e) {
      if (!(e instanceof UserError) || !e.message.startsWith("We have no speed figures")) throw e;
    }
  }
  rows.sort((a, b) => Number(b.estimate.fits) - Number(a.estimate.fits) || a.estimate.usd - b.estimate.usd);
  return json({ ...info, estimates: rows });
});
