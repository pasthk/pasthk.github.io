import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "sass-embedded";
import type { HeadConfig, Plugin as VuePressPlugin } from "vuepress/core";
import { success } from "vuepress/utils";

import { walkFiles } from "../utils.js";

/**
 * 頁面級樣式。
 *
 * `@vuepress/bundler-vite` 固定 `cssCodeSplit: false`，寫在 Markdown 的 `<style>`
 * 或按需 import 的 .scss 最後仍會合併進全站單一 CSS。這裡在建置期把只用於少數
 * 頁面的 SCSS 單獨編譯，經由 `frontmatter.head` 的 `<style data-page-style>`
 * 掛到對應頁面：
 *   - 靜態 HTML 的 <head> 直接內含樣式，無 FOUC，也不必擔心 dev 模式下
 *     外鏈 CSS 不存在（Vite dev 不提供 dist/assets）；
 *   - SPA 換頁時 VuePress 會依頁面 head 自動增刪該 <style>；
 *   - 其餘 350+ 篇史料頁不必下載這些樣式，且修改頁面樣式不會變動全站 CSS 雜湊。
 */

const STYLE_DIR = dirname(fileURLToPath(import.meta.url));

type StyleKey = "portfolio" | "browse-timeline";

const STYLE_FILES: Record<StyleKey, string> = {
  portfolio: "portfolio.scss",
  "browse-timeline": "browse-timeline.scss",
};

/** 需要對應樣式的頁面；其餘頁面由 onGenerated 的守衛把關 */
const PAGE_KEYS: Record<string, StyleKey> = {
  "/team.html": "portfolio",
  "/team/ng-kin-chung.html": "portfolio",
  "/timeline.html": "browse-timeline",
  "/hong-kong-chronicles.html": "browse-timeline",
  "/project/ay1928/anyang-chronicles.html": "browse-timeline",
};

/** 輸出 HTML 中代表「用了這組樣式」的 class 前綴 */
const USAGE_MARKERS: Record<StyleKey, RegExp> = {
  portfolio: /\bclass="[^"]*\b(?:pf-|tm-)/u,
  "browse-timeline": /\bclass="[^"]*browse-timeline/u,
};

const compiled = ((): Record<StyleKey, string> => {
  const result = {} as Record<StyleKey, string>;

  for (const key of Object.keys(STYLE_FILES) as StyleKey[]) {
    result[key] = compile(join(STYLE_DIR, STYLE_FILES[key]), {
      style: "compressed",
      loadPaths: [STYLE_DIR],
      charset: false,
    }).css;
  }

  return result;
})();

export const pageStylesPlugin = (): VuePressPlugin => ({
  name: "pasthk:page-styles",

  extendsPage(page) {
    const key = PAGE_KEYS[page.path];

    if (!key) return;

    const head = (page.frontmatter.head ??= []) as HeadConfig[];

    head.push(["style", { "data-page-style": key }, compiled[key]]);
  },

  async onGenerated(app): Promise<void> {
    /* 守衛：新增頁面用到頁面級 class 卻未列入 PAGE_KEYS 時直接失敗，避免靜默漏樣式 */
    const missing: string[] = [];

    for (const file of await walkFiles(app.dir.dest(), ".html")) {
      const html = await readFile(file, "utf8");

      for (const key of Object.keys(USAGE_MARKERS) as StyleKey[]) {
        if (!USAGE_MARKERS[key].test(html)) continue;
        if (html.includes(`data-page-style="${key}"`)) continue;

        missing.push(`${file} 需要 ${key} 樣式`);
      }
    }

    if (missing.length) {
      throw new Error(
        `頁面級樣式未掛載，請更新 page-styles.ts 的 PAGE_KEYS：\n  ${missing.join("\n  ")}`,
      );
    }

    success(
      `頁面級樣式：${Object.keys(STYLE_FILES).length} 組，僅供 ${Object.keys(PAGE_KEYS).length} 頁載入`,
    );
  },
});
