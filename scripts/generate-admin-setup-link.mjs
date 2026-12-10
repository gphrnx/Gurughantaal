#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const envPath = path.resolve(process.cwd(), ".env.local");
if (!fs.existsSync(envPath)) {
  console.error("Missing .env.local in current directory.");
  process.exit(1);
}

const env = Object.fromEntries(
  fs
    .readFileSync(envPath, "utf8")
    .split("\n")
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
    }),
);

const email = process.argv[2] || "phrnxs@gmail.com";
const baseUrl = (process.argv[3] || "http://localhost:3001").replace(/\/$/, "");

const supabase = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

const { data, error } = await supabase.auth.admin.generateLink({
  type: "recovery",
  email,
});

if (error || !data?.properties?.hashed_token) {
  console.error("Failed to generate setup link:", error?.message || "Unknown error");
  process.exit(1);
}

const setupUrl = `${baseUrl}/auth/confirm?token_hash=${encodeURIComponent(
  data.properties.hashed_token,
)}&type=recovery&next=/reset-password`;

console.log(`One-time password setup URL for ${email}:`);
console.log(setupUrl);
