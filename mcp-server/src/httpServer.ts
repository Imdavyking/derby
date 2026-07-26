import express from "express";
import { config } from "./config.js";
import { buildRequirements, verifyPayment } from "./x402.js";
import { lookupEventById } from "./scoreApi.js";

const app = express();

/**
 * The one paywalled resource in Derby. Anyone — an agent, a curl script, a
 * competing app — can call this directly without going through MCP at all;
 * they just need to actually pay `config.payToAddress` first. The MCP
 * `check_score` tool is a convenience wrapper around this same endpoint (see
 * src/tools/checkScore.ts), not a separate code path.
 */
app.get("/score/:fixtureId", async (req, res) => {
  const resource = `/score/${req.params.fixtureId}`;
  const payment = req.header("X-PAYMENT");

  if (!payment) {
    res.status(402).json(buildRequirements(resource, "Live World Cup fixture score"));
    return;
  }

  try {
    await verifyPayment(payment);
  } catch (err) {
    res.status(402).json({
      ...buildRequirements(resource, "Live World Cup fixture score"),
      error: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  try {
    const score = await lookupEventById(req.params.fixtureId);
    res.json(score);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, network: config.network, contract: config.contractAddress });
});

app.listen(config.port, () => {
  console.log(`Derby x402 score API listening on :${config.port}`);
});
