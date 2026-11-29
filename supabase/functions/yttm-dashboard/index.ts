import { createHandler } from "./core.mjs";

const base = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
async function db(path: string) {
  const response = await fetch(base + "/rest/v1/" + path, {
    headers: { apikey: key, Authorization: "Bearer " + key },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Database read failed.");
  return response.json();
}
Deno.serve(createHandler({
  db,
  upstream: "https://script.google.com/macros/s/AKfycbxD9aeHp1wtRfqhBk-8Yo9eG9-x_vEpWoeu2ztgLSAIRUMnn05qrkAOnkfpjsSTFn2u/exec",
  publishableKey: "sb_publishable_hsO6L9Woq4LQfIhYjddxNA_c1XI764w",
}));
