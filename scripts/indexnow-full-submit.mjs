#!/usr/bin/env node
/* 一次性从 sitemap.xml 全站补送 URL 到 IndexNow。
   用法：
     node scripts/indexnow-full-submit.mjs --dry-run
     INDEXNOW_KEY=<key> node scripts/indexnow-full-submit.mjs
   密钥也可从 src/.vuepress/public/<key>.txt 自动读取。 */

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const SITE_URL = process.env.SITE_URL || "https://www.pasthk.com";
const ENDPOINT = process.env.INDEXNOW_ENDPOINT || "https://api.indexnow.org/indexnow";
const SITEMAP = process.env.SITEMAP || path.resolve("src/.vuepress/dist/sitemap.xml");
const KEY_DIR = path.resolve("src/.vuepress/public");
const BATCH_SIZE = 10000;
const dryRun = process.argv.includes("--dry-run");

function decodeXml(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function detectKey() {
  if (process.env.INDEXNOW_KEY) return process.env.INDEXNOW_KEY;
  for (const name of readdirSync(KEY_DIR)) {
    if (!/^[0-9a-f]{32}\.txt$/i.test(name)) continue;
    const content = readFileSync(path.join(KEY_DIR, name), "utf8").trim();
    if (content.toLowerCase() === name.slice(0, -4).toLowerCase()) return content;
  }
  throw new Error("找不到有效密钥：请设置 INDEXNOW_KEY，或在 public/ 放置 <key>.txt");
}

const host = new URL(SITE_URL).host;
const xml = readFileSync(SITEMAP, "utf8");
const urls = [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/g)]
  .map((match) => decodeXml(match[1].trim()))
  .filter((url) => {
    try {
      return new URL(url).host === host;
    } catch {
      return false;
    }
  });
const unique = [...new Set(urls)];

if (unique.length === 0) throw new Error(`sitemap 中没有 ${host} 的 URL`);
if (unique.length > 100000) throw new Error("URL 数量异常，已中止");

console.log(`sitemap: ${SITEMAP}`);
console.log(`host: ${host}`);
console.log(`URL: ${unique.length} 条（去重前 ${urls.length} 条）`);

if (dryRun) {
  console.log("dry-run：不发送请求");
  for (const url of unique.slice(0, 5)) console.log(`  ${url}`);
  if (unique.length > 10) console.log(`  ... 其余 ${unique.length - 10} 条`);
  for (const url of unique.slice(-5)) console.log(`  ${url}`);
  process.exit(0);
}

const key = detectKey();
const keyLocation = `${SITE_URL.replace(/\/$/, "")}/${key}.txt`;
console.log(`keyLocation: ${keyLocation}`);
console.log(`endpoint: ${ENDPOINT}`);

let failed = false;
let limited = false;

for (let offset = 0; offset < unique.length; offset += BATCH_SIZE) {
  const batch = unique.slice(offset, offset + BATCH_SIZE);
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host, key, keyLocation, urlList: batch }),
  });
  const body = (await response.text()).trim();
  console.log(`批次 ${offset / BATCH_SIZE + 1}：${batch.length} 条 → HTTP ${response.status}${body ? ` ${body}` : ""}`);

  if (response.ok) continue;
  if (response.status === 429) {
    limited = true;
    console.warn("429 限流，本批次未提交");
    continue;
  }
  failed = true;
  console.error(`提交失败：HTTP ${response.status}${body ? ` ${body}` : ""}`);
}

if (failed) process.exitCode = 1;
else if (limited) process.exitCode = 2;
else console.log(`全站补送完成：${unique.length} 条 URL`);
