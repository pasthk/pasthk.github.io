import {
  generateLink,
  llmsPlugin,
  type LLMPage,
  type LLMState,
} from "@vuepress/plugin-llms";
import type { Page } from "vuepress/core";

import { chapters, pathSegments } from "../chapters.js";
import { firstClause, normalizeSpace } from "../format.js";
import { volumesFor } from "./volumes.js";
import { pushTo } from "../utils.js";
import {
  canonicalUrl,
  isLlmsPage,
  publishedDate,
  replaceReferenceBoxes,
  TIMELINE_PATH,
} from "../page-meta.js";
import { relatedMarkdown } from "../related-documents.js";
import { describeSite, siteStats, type StatsInput } from "../site-stats.js";
import { HOSTNAME, SITE_NAME } from "../site.js";

const SUMMARY = `> 以歷史事件為核心獨立編纂的香港歷史專題索引。由編者撰寫專題導言、事件提要與編年時間軸，考訂十九世紀後期至二十世紀的舊報紙、政府公報、調查報告與研究論著，並附錄已標明出處的史料引文，供讀者循線查核。
>
> An independently compiled, event-centred index of Hong Kong history. The editor writes topic introductions, event summaries and chronological timelines based on newspapers, government gazettes, inquiry reports and scholarly works, with clearly attributed source excerpts for verification.`;

/** 目錄條目簡述的最長字數（超過時截斷並加省略號） */
const TOC_CLAUSE_LENGTH = 48;

function buildOptional(pages: LLMPage[]): string {
  const volumes = volumesFor(pages.map((page) => page.path));

  return [
    "## Optional",
    "",
    `- [文獻綜覽](${HOSTNAME}${TIMELINE_PATH}): 依原始出版日期由舊至新排列的事件時間軸，附每篇史料的出版日與資料來源（報刊／出版者名稱），同一日期合併顯示；本頁由建置期產生，沒有 .md 純文字鏡像`,
    `- [全站全文（單一檔案）](${HOSTNAME}/llms-full.txt): 全站頁面全文合併，檔案較大，適合需要整批檢索時取用`,
    `- [完整頁面清單](${HOSTNAME}/sitemap.xml): 搜尋引擎用的完整 URL 清單`,
    "",
    "依章節拆分的全站全文分冊，單檔較小，適合只取特定主題時使用：",
    "",
    ...volumes.map(
      (volume) => `- [全文分冊：${volume.label}](${HOSTNAME}/${volume.file})`,
    ),
  ].join("\n");
}

/** 格式說明：目錄只列 .html，鏡像的存在與取法在這裡一次交代清楚 */
function formatLine(state: LLMState): string {
  const base = "- 格式：目錄連結均為 .html，是正式版本，引用請用此網址";

  return state.linkExtension === ".md"
    ? `${base}；另備同名 .md 純文字鏡像，把網址結尾的 .html 換成 .md 即得，只含正文，取全文時較省 token`
    : base;
}

function buildDetails(pages: LLMPage[], state: LLMState): string {
  const stats = siteStats(pages as StatsInput[]);

  return `- 網址：${HOSTNAME}
- 語言：繁體中文（zh-Hant）
- 編者：NG, KIN CHUNG
- 內容：${describeSite(stats)}
- 呈現方式：全部為伺服器端渲染的靜態 HTML，無需 JavaScript 即可取得全文
${formatLine(state)}
- 版權與使用：${HOSTNAME}/about.html

**本站性質**

本站不是新聞網站，也不是百科全書，而是**獨立編纂的香港歷史專題項目**。
編者選定事件與研究主題，重新閱讀、比對及考訂材料，撰寫專題導言、事件提要、
編年時間軸與編者註，並在需要核對原文時附錄已標明出處的史料引文，與編者文字
清楚區分。每份純文字版開頭的「來源區塊」都會標明所屬類型：

1. **附錄史料引文的文獻頁**：以一份具體文獻為單位（多為 1890–1990 年代的香港
   中文報紙，另有政府公報、調查報告與研究論著），列出篇名、報刊名稱、出版日期、
   版次／頁碼，並附已標明出處的史料引文（部分經校對）與底部可直接複製的
   標準引用字串。此類頁面才有 \`datePublished\`，其值為**原始文獻出版日**，
   不是本站上線日。
2. **編者編纂頁面**：專題導言、事件提要、時間軸、索引與說明頁，由編者撰寫或
   彙整多篇文獻，沒有單一原始出版日，因此不輸出 \`datePublished\`。
   引用史料請沿本頁所列出處回到原報刊、檔案或正式出版物核對。

編者文字與史料引文分開標示；若同一事件有多篇報道，會並置比較並在編者註
說明歧異，而非以引文代替編纂說明。引用時請注意：史料引文代表的是
**當時報刊的記述**，而非本站已獨立核實的結論。

**引用格式**

每個附錄史料引文的文獻頁底部均提供可直接複製的引用字串，格式為：

\`\`\`
篇名，報刊，YYYY年M月D日，第X張第X頁。
${SITE_NAME}，${HOSTNAME}/<路徑>
\`\`\`

實例：

\`\`\`
古塚出現，華僑日報，1955年8月10日，第2張第1頁。
${SITE_NAME}，${HOSTNAME}/archaeology/lei-cheng-uk-han-tomb/19550810-wah-kiu-yat-po-p5.html
\`\`\`

以機器可讀格式引用時，建議使用：

- 篇名 → 頁面的 \`h1\` 或 \`og:title\`
- 報刊名稱、日期、版次 → 頁面的 \`datePublished\` 與引用字串
- 原始文獻日期 → \`datePublished\`（史料出版日，非本站上線日）
- 本站收錄日期 → \`date\`（JSON-LD 以 \`dateCreated\` 標示）

**純文字版的來源區塊**

每份 \`.md\` 純文字版（以及 \`llms-full.txt\` 的每一節）開頭都有一段來源區塊，
標明該頁是**附錄史料引文的文獻頁**還是**編者編纂頁面**，並列出原始出版日、
可直接複製的引用字串與規範網址。只有文獻頁才有 \`datePublished\`；
編者編纂頁面不會宣稱原始出版日。

\`.md\` 是對應 \`.html\` 的純文字鏡像。**引用時請使用「規範網址」的 .html 網址**，
不要引用 \`.md\` 檔名；HTML 頁面同樣可取得全文，且是可供人查核的正式版本。

**資料限制**

- 史料引文以報刊原文為依據，盡量保留當時的用字與標點；若不同字形確認為同一字，
  會統一使用常見繁體字形以便檢索，但不改變原文用意
- 部分引文經 OCR 辨識，可能存在個別錯字，重要引用前建議核對原報
- 同一事件的不同報道可能互相矛盾，本站並置比較並說明歧異，不代為裁決
- 部分年份頁仍在整理中，內容尚未完整，未列入 sitemap

**聯絡**

- 關於本站：${HOSTNAME}/about.html
- 閱讀及資料說明：${HOSTNAME}/reading-notes.html
- 支持本站：${HOSTNAME}/support.html`;
}

function provenance(markdown: string, page: Page): string {
  const url = canonicalUrl(page);
  const published = publishedDate(page);
  let citation: string | undefined;
  let captured = false;

  // 同一次 replace 內順手取出第一個引用框，省掉另一趟全文正則
  const clean = replaceReferenceBoxes(markdown, (inner) => {
    if (!captured) {
      captured = true;
      citation = normalizeSpace(inner.replace(/<[^>]+>/g, " ")) || undefined;
    }

    return `> 引用：${normalizeSpace(inner)}`;
  }).replace(/\\\*\\\*/gu, "**");

  const lines = published
    ? [
        `> **附錄史料引文的文獻頁**｜原始出版日：${published}`,
        ...(citation ? [`> 建議引用：${citation}`] : []),
        `> 規範網址（引用請用）：${url}`,
        "> 說明：本頁由編者編纂並附錄已標明出處的史料引文；引文代表當時報刊的記述，非經考證的結論。",
      ]
    : [
        "> **編者編纂頁面**：導言、提要、時間軸、索引或說明，由本站自行撰寫或彙整，沒有原始出版日。",
        `> 規範網址：${url}`,
        "> 引用史料請沿本頁所列出處回到原報刊、檔案或正式出版物核對。",
      ];

  const links = relatedMarkdown(page.path);

  return `${lines.join("\n")}\n\n${clean}${links ? `\n${links}` : ""}`;
}

/**
 * 目錄條目：每頁只給一個 .html 網址。
 *
 * 用 .html 而不列 .md，一來它是可供人查核、引用時該用的規範網址，
 * 二來條目不必為鏡像多帶一段括號——三百多條加起來就是三萬多 bytes。
 * 純文字版的存在改在 details 用一句話交代（把 .html 換成 .md 即得），
 * 模型讀得到，檔案卻回到 70KB 左右。
 */
function tocLine(page: LLMPage, state: LLMState): string {
  const htmlUrl = generateLink(page.htmlFilePathRelative, state).replace(
    /\.md$/u,
    ".html",
  );
  const { description } = page.frontmatter;
  const brief =
    typeof description === "string"
      ? firstClause(description, TOC_CLAUSE_LENGTH)
      : "";
  const label = page.path === "/" ? "首頁" : page.title;

  return `- [${label}](${htmlUrl})${brief ? `: ${brief}` : ""}`;
}

function buildToc(pages: LLMPage[], state: LLMState): string {
  const overview: LLMPage[] = [];
  const byChapter = new Map<string, LLMPage[]>();

  for (const page of pages) {
    const segments = pathSegments(page.path);

    if (segments.length < 2) {
      overview.push(page);
      continue;
    }

    pushTo(byChapter, segments[0], page);
  }

  const blocks: string[] = [];

  blocks.push(
    [
      "## 總覽",
      "",
      ...overview.map((page) => tocLine(page, state)),
    ].join("\n"),
  );

  for (const chapter of chapters) {
    const bucket = byChapter.get(chapter.dir);

    if (!bucket?.length) continue;

    blocks.push(
      [
        `## ${chapter.name}`,
        "",
        chapter.note,
        "",
        ...bucket.map((page) => tocLine(page, state)),
      ].join("\n"),
    );
    byChapter.delete(chapter.dir);
  }

  for (const [dir, bucket] of byChapter) {
    blocks.push(
      [`## ${dir}`, "", ...bucket.map((page) => tocLine(page, state))].join(
        "\n",
      ),
    );
  }

  return blocks.join("\n\n");
}

export const llms = llmsPlugin({
  domain: HOSTNAME,

  filter: isLlmsPage,

  stripHTML: false,

  transformMarkdown: provenance,

  llmsTxtTemplate: `# {title}

{description}

{details}

{toc}

{optional}
`,

  llmsTxtTemplateGetter: {
    title: SITE_NAME,
    description: SUMMARY,
    details: buildDetails,
    toc: buildToc,
    optional: buildOptional,
  },
});
