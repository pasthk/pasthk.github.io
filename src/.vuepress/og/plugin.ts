import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import type { App, Page, Plugin } from "vuepress/core";
import { success, warn } from "vuepress/utils";

import { chapterOfPath, pathSegments } from "../chapters.js";
import { firstClause, normalizeSpace } from "../format.js";
import { mapInBatches } from "../utils.js";
import { citationSummary } from "../page-meta.js";
import { HOST, ogFileName, SITE_NAME, SITE_NAME_EN, SITE_TAGLINE } from "../site.js";
import {
  buildCardSvg,
  CARD_FONT_FAMILY,
  type CardContent,
} from "./card.js";

const HOME_CARD_META = "香港歷史文獻索引";

/** 卡片第二行：第一分句的最長字數（超過時截斷並加省略號） */
const META_CLAUSE_LENGTH = 46;

const FONT_DIR = join(dirname(fileURLToPath(import.meta.url)), "fonts");

const FONT_FILES = [
  join(FONT_DIR, "noto-serif-tc-400.ttf"),
  join(FONT_DIR, "noto-serif-tc-700.ttf"),
];

function buildContent(page: Page, childCount: number): CardContent {
  if (page.path === "/") {
    return {
      title: SITE_NAME,
      meta: HOME_CARD_META,
      header: SITE_NAME_EN,
    };
  }

  if (page.path === "/404.html") {
    return { title: "找不到頁面", meta: "404 Not Found" };
  }

  const description =
    typeof page.frontmatter.description === "string"
      ? page.frontmatter.description
      : "";

  /* page.content 已去除 frontmatter 並保留 <ReferenceBox> 等元件標記，
     不必再逐頁 readFile 原始 Markdown。 */
  const meta =
    citationSummary(page.content) ||
    (childCount > 0 ? `收錄 ${childCount} 篇文獻` : undefined) ||
    (typeof page.frontmatter.datePublished === "string"
      ? page.frontmatter.datePublished
      : undefined) ||
    firstClause(description, META_CLAUSE_LENGTH);

  const section = chapterOfPath(page.path);
  const title = normalizeSpace(page.title) || SITE_NAME;

  return {
    title,
    meta: meta ? normalizeSpace(meta) : undefined,
    section: section === title ? undefined : section,
  };
}

async function fontOptions(): Promise<{
  fontFiles?: string[];
  loadSystemFonts?: boolean;
  defaultFontFamily?: string;
}> {
  const present = await Promise.all(
    FONT_FILES.map(async (file) => {
      try {
        await stat(file);

        return file;
      } catch {
        return null;
      }
    }),
  );

  if (present.every(Boolean)) {
    return {
      fontFiles: present as string[],
      loadSystemFonts: false,
      defaultFontFamily: CARD_FONT_FAMILY,
    };
  }

  warn(
    `OG 卡片：缺少子集字型（${FONT_DIR}），改用建置機器的系統字型，字重與字形可能與設計不符`,
  );

  return { loadSystemFonts: true };
}

/** 字型內容以其雜湊加入快取鍵：重建子集字型後會自動重繪全部卡片 */
async function fontSignature(font: {
  fontFiles?: string[];
}): Promise<string> {
  if (!font.fontFiles) return "system";

  const hash = createHash("sha256");

  for (const file of font.fontFiles) hash.update(await readFile(file));

  return hash.digest("hex");
}

async function loadCoverage(): Promise<Set<number> | undefined> {
  try {
    const raw = await readFile(join(FONT_DIR, "coverage.json"), "utf8");

    return new Set(JSON.parse(raw) as number[]);
  } catch {
    return undefined;
  }
}

export const ogImagePlugin = (): Plugin => ({
  name: "og-image-generator",

  async onGenerated(app: App): Promise<void> {
    const outDir = app.dir.dest("og");
    const cacheDir = app.dir.cache("og");

    await Promise.all([
      mkdir(outDir, { recursive: true }),
      mkdir(cacheDir, { recursive: true }),
    ]);

    const coverage = await loadCoverage();
    const uncovered: string[] = [];

    const knownPaths = new Set(app.pages.map((page) => page.path));
    const childCounts = new Map<string, number>();

    for (const page of app.pages) {
      const segments = pathSegments(page.path);

      for (let depth = 1; depth < segments.length; depth += 1) {
        const base = segments.slice(0, depth).join("/");

        for (const candidate of [`/${base}/`, `/${base}.html`]) {
          if (!knownPaths.has(candidate)) continue;

          childCounts.set(candidate, (childCounts.get(candidate) ?? 0) + 1);
        }
      }
    }

    const font = await fontOptions();
    const signature = await fontSignature(font);
    const pages = app.pages.filter((page) => page.frontmatter.sitemap !== false);
    const keep = new Set<string>();

    let total = 0;
    let reused = 0;

    // 字型渲染是同步 CPU，寫檔才是可重疊的部分；分批併發避免逐張等待磁碟。
    // 卡片文字（SVG）＋字型內容不變時直接複用快取，典型提交只重繪少數幾張。
    await mapInBatches(
      pages,
      async (page) => {
        const content = buildContent(page, childCounts.get(page.path) ?? 0);
        const svg = buildCardSvg({
          header: SITE_NAME,
          footer: HOST,
          ...content,
        });

        if (coverage) {
          const text = [
            content.header ?? SITE_NAME,
            content.section,
            content.title,
            content.meta,
            HOST,
            SITE_TAGLINE,
          ]
            .filter(Boolean)
            .join("");
          const gaps = [...new Set(text)].filter(
            (char) => !coverage.has(char.codePointAt(0) as number),
          );

          if (gaps.length) uncovered.push(`${page.path} → ${gaps.join("")}`);
        }

        const fileName = ogFileName(page.path);
        const key = createHash("sha256")
          .update(svg)
          .update("\0")
          .update(signature)
          .digest("hex")
          .slice(0, 16);
        const cacheName = `${fileName.slice(0, -4)}-${key}.png`;
        const cacheFile = join(cacheDir, cacheName);

        keep.add(cacheName);

        let cached = false;

        try {
          await stat(cacheFile);
          cached = true;
        } catch {
          const png = new Resvg(svg, { background: "#ffffff", font })
            .render()
            .asPng();

          await writeFile(cacheFile, png);
        }

        if (cached) reused += 1;

        const dest = join(outDir, fileName);

        await copyFile(cacheFile, dest);
        total += (await stat(dest)).size;
      },
      8,
    );

    // 清掉內容或字型變更前的舊快取，避免 .cache 無限膨脹
    for (const name of await readdir(cacheDir)) {
      if (name.endsWith(".png") && !keep.has(name)) {
        await unlink(join(cacheDir, name));
      }
    }

    const mode = "fontFiles" in font ? "子集字型" : "系統字型";
    const skipped = app.pages.length - pages.length;
    const skipNote = skipped > 0 ? `，跳過 ${skipped} 個空殼頁` : "";
    const cacheNote = reused > 0 ? `，${reused} 張複用快取` : "";

    success(
      `生成 ${pages.length} 張 PNG（${mode}，共 ${Math.round(total / 1024)} KB${cacheNote}${skipNote}）→ ${outDir}`,
    );

    if (uncovered.length) {
      throw new Error(
        `OG 卡片有 ${uncovered.length} 頁用到子集字型以外的字元，會顯示為方框。請先安裝字型來源包並重建子集後再建置：\n` +
          `  npm i -D @fontsource/noto-serif-tc @fontsource/noto-serif-sc\n` +
          `  npm run docs:og-fonts\n` +
          `  ${uncovered.join("\n  ")}`,
      );
    }
  },
});
