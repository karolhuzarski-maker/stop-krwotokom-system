import jpeg from "npm:jpeg-js@0.4.4";
import {makeHandler} from "./handler.js";

const env = (name: string) => Deno.env.get(name);
const url = env("SUPABASE_URL")?.replace(/\/$/, "");
const key = env("SUPABASE_SERVICE_ROLE_KEY");
// The production domain is pinned to one project. Other installations must opt in.
// The SQL switch remains authoritative, including for previously deployed instances.
const production = url === "https://ovujnymvsjptpexnwyao.supabase.co";
const enabled = (env("SKS_DIRECTORY_ENABLED") ?? String(production)) === "true";
const origin = production ? "https://stopkrwotokom-system.pl" : env("SKS_DIRECTORY_ORIGIN");
const router = env("SKS_DIRECTORY_ROUTER") ?? (production ? "https://router.project-osrm.org" : "");

// Only derive a domain-separated, server-only quota salt if no override was supplied.
// No network identifiers, credentials or derived values are written to logs.
async function quotaSalt() {
  const configured = env("SKS_DIRECTORY_SALT");
  if (configured !== undefined || !production || !key || key.length < 32) return configured ?? "";
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", enc.encode(key), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "HKDF", hash: "SHA-256", salt: enc.encode(url),
    info: enc.encode("sks-katalog/limits/network/v1")
  }, material, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

Deno.serve(makeHandler({
  url, key, origin: enabled ? origin : "", salt: await quotaSalt(), router,
  capacity: env("SKS_DIRECTORY_CAPACITY") === "dedicated" ? "dedicated" : "limited",
  routeSecret: env("SKS_DIRECTORY_ROUTER_TOKEN") || "",
  codec: jpeg,
}));

