#!/usr/bin/env node
/* 每日续送 sitemap 全部 URL 到百度普通收录 API，并记录已提交进度。
   用法：
     node scripts/baidu-daily-submit.mjs --dry-run
     BAIDU_API_URL=<api> node scripts/baidu-daily-submit.mjs
   百度普通收录 API 單次最多 2000 條；每日配額以回應的 remain 為準。 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const SITE_URL = process.env.SITE_URL || "https://www.pasthk.com";
const SITEMAP =
  process.argv.find((arg) => arg.startsWith("--sitemap="))?.slice(10) ||
  "https://www.pasthk.com/sitemap.xml";
const PROGRESS_FILE =
  process.env.PROGRESS_FILE || ".github/baidu-progress.json";
const BATCH_LIMIT = 2000;
const INITIAL_PROBE = 10;
const dryRun = process.argv.includes("--dry-run");

function decodeXml(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

async function loadSitemap(source) {
  if (/^https?:\/\//i.test(source)) {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`sitemap HTTP ${response.status}`);
    return response.text();
  }
  return readFileSync(source, "utf8");
}

function loadProgress() {
  try {
    const data = JSON.parse(readFileSync(PROGRESS_FILE, "utf8"));
    return {
      submitted: new Set(Array.isArray(data.submitted) ? data.submitted : []),
      invalid: new Set(Array.isArray(data.invalid) ? data.invalid : []),
      notSameSite: new Set(
        Array.isArray(data.notSameSite) ? data.notSameSite : [],
      ),
      lastAccepted:
        typeof data.lastAccepted === "number" ? data.lastAccepted : 0,
      lastRun: data.lastRun || null,
    };
  } catch {
    return {
      submitted: new Set(),
      invalid: new Set(),
      notSameSite: new Set(),
      lastAccepted: 0,
      lastRun: null,
    };
  }
}

const host = new URL(SITE_URL).host;
const xml = await loadSitemap(SITEMAP);
const allUrls = [
  ...new Set(
    [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/g)]
      .map((match) => decodeXml(match[1].trim()))
      .filter((url) => {
        try {
          return new URL(url).host === host;
        } catch {
          return false;
        }
      }),
  ),
];
if (allUrls.length === 0) throw new Error(`sitemap 中没有 ${host} 的 URL`);

const progress = loadProgress();
const handled = new Set([
  ...progress.submitted,
  ...progress.invalid,
  ...progress.notSameSite,
]);
const pending = allUrls.filter((url) => !handled.has(url));

console.log(
  `sitemap ${allUrls.length} 条；已处理 ${allUrls.length - pending.length} 条（成功 ${progress.submitted.size}、无效 ${progress.invalid.size}、非本站 ${progress.notSameSite.size}）；待送 ${pending.length} 条`,
);

if (pending.length === 0) {
  console.log("全站 URL 均已处理，无需提交。");
  process.exit(0);
}

if (dryRun) {
  console.log(
    `dry-run：首批将送 ${Math.min(BATCH_LIMIT, pending.length, Math.max(INITIAL_PROBE, progress.lastAccepted))} 条`,
  );
  for (const url of pending.slice(0, 5)) console.log(`  ${url}`);
  process.exit(0);
}

const endpoint = process.env.BAIDU_API_URL;
if (!endpoint) throw new Error("缺少 BAIDU_API_URL（百度普通收录 API 地址）");

const firstBatchSize = Math.min(
  BATCH_LIMIT,
  pending.length,
  Math.max(INITIAL_PROBE, progress.lastAccepted),
);

let offset = 0;
let remain = null;
let quotaExhausted = false;
let probedSmall = false;
let accepted = 0;

while (offset < pending.length) {
  const maxSize =
    remain === null ? firstBatchSize : Math.min(BATCH_LIMIT, remain);
  const size = Math.min(maxSize, pending.length - offset);
  if (size <= 0) {
    quotaExhausted = true;
    break;
  }

  const batch = pending.slice(offset, offset + size);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: batch.join("\n"),
  });
  const body = (await response.text()).trim();
  console.log(
    `批次 ${offset + 1}-${offset + batch.length}：${batch.length} 条 → HTTP ${response.status} ${body}`,
  );

  let data;
  try {
    data = JSON.parse(body);
  } catch {}

  if (!response.ok || data?.error) {
    const message = data?.message ?? `HTTP ${response.status}`;
    if (message === "over quota") {
      // 若首批因超过当日剩餘配額被拒，改用 1 條試探是否仍有額度
      if (size > 1 && !probedSmall) {
        probedSmall = true;
        remain = 1;
        console.log("配額可能不足一批，改以 1 條試探。");
        continue;
      }
      quotaExhausted = true;
      break;
    }
    throw new Error(`百度提交失败：${message}`);
  }

  const successCount =
    typeof data?.success === "number"
      ? Math.min(data.success, batch.length)
      : batch.length;
  for (const url of batch.slice(0, successCount)) progress.submitted.add(url);
  for (const url of data?.not_valid ?? []) progress.invalid.add(url);
  for (const url of data?.not_same_site ?? []) progress.notSameSite.add(url);
  accepted += successCount;
  offset += batch.length;
  if (typeof data?.remain === "number") remain = data.remain;
}

progress.lastRun = new Date().toISOString();
if (accepted > 0) progress.lastAccepted = accepted;

const handleSet = (set) => [...set].sort();
writeFileSync(
  PROGRESS_FILE,
  `${JSON.stringify(
    {
      submitted: handleSet(progress.submitted),
      invalid: handleSet(progress.invalid),
      notSameSite: handleSet(progress.notSameSite),
      lastAccepted: progress.lastAccepted,
      lastRun: progress.lastRun,
    },
    null,
    2,
  )}\n`,
  "utf8",
);

let summary = `本次成功 ${accepted} 条；累计已提交 ${progress.submitted.size}/${allUrls.length}`;
if (quotaExhausted) summary += `；当日配额用尽，余 ${allUrls.length - progress.submitted.size - progress.invalid.size - progress.notSameSite.size} 条待下次续送`;
console.log(summary);

if (accepted === 0 && !quotaExhausted) process.exitCode = 1;
