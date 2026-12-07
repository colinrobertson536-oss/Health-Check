import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const example = new URL("../.env.example", import.meta.url);
const output = new URL("../.env", import.meta.url);
const secrets = {
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  ENCRYPTION_KEY: randomBytes(16).toString("hex"),
  RENDER_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
  CRON_SECRET: randomBytes(32).toString("hex"),
  INTEGRATION_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
};
const template = await readFile(example, "utf8");
const env = template.replace(
  /^(BETTER_AUTH_SECRET|ENCRYPTION_KEY|RENDER_WEBHOOK_SECRET|CRON_SECRET|INTEGRATION_WEBHOOK_SECRET)=.*$/gm,
  (_, key) => key + "=" + secrets[key],
);

try {
  await writeFile(output, env, { flag: "wx", mode: 0o600 });
  console.log("Created .env with local settings.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Using your existing .env.");
}
