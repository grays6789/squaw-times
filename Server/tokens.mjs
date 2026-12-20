// Run this on the beta operator's machine only. Store the output in a vault.
import { randomBytes } from "node:crypto";
const count = Number(process.argv[2]);
if (!Number.isInteger(count) || count<1 || count>64) {
  console.error("Usage: node tokens.mjs <number of testers from 1 to 64>");
  process.exitCode=1;
} else {
  console.log(JSON.stringify(Array.from({length:count},()=>randomBytes(32).toString("hex"))));
}
