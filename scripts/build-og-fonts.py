"""重建 OG 卡片子集字型（400／700 兩級字重）與覆蓋表 coverage.json。

字型來源包只用於這裡，不列入 package.json（兩個套件在 node_modules 約 167 MB）；
重建前先安裝：
    npm i -D @fontsource/noto-serif-tc @fontsource/noto-serif-sc
    npm run docs:og-fonts
"""

import glob
import json
import os
import sys

from fontTools.merge import Merger
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT_ROOT = os.path.join(ROOT, "node_modules", "@fontsource")
FONT_OUT = os.path.join(ROOT, "src", ".vuepress", "og", "fonts")
CACHE = os.path.join(ROOT, ".workbuddy-ai", "tmp", "og-font-cache")

WEIGHTS = ("700", "400")

FIXED_TEXT = (
    "香港文獻類編認識，從文獻開始www.pasthk.com"
    "Hong Kong Documents"
    "Thematic Compilation of Hong Kong Archives"
    "1890–1990 年代香港舊報紙與歷史文獻索引"
    "香港歷史文獻索引"
    "找不到頁面404 Not Found收錄篇"
    "香港考古傳統節慶與打醮教育史歷史建築法例專題研究公共衛生碑刻熱帶氣旋與風球醫院"
)

PUNCTUATION = (
    "—–·…「」『』、。，．：；！？（）【】《》〈〉〔〕"
    "－％＃＆＊＋／＝＂＇"
)


def collect_chars() -> set:
    chars = set(FIXED_TEXT) | set(PUNCTUATION)
    chars |= {chr(code) for code in range(0x20, 0x7F)}

    scanned = 0
    for path in glob.glob(os.path.join(ROOT, "src", "**", "*.md"), recursive=True):
        if os.sep + ".vuepress" + os.sep in path:
            continue

        with open(path, encoding="utf-8") as handle:
            chars |= set(handle.read())

        scanned += 1

    print(f"  掃描 {scanned} 個 Markdown 檔")

    return chars


def woff2_files(weight: str) -> list[str]:
    return sorted(
        glob.glob(
            os.path.join(
                FONT_ROOT, "noto-serif-tc", "files", f"*-{weight}-normal.woff2"
            )
        )
        + glob.glob(
            os.path.join(
                FONT_ROOT, "noto-serif-sc", "files", f"*-{weight}-normal.woff2"
            )
        )
    )


def cmap_of(path: str) -> set[int]:
    with TTFont(path, lazy=True) as font:
        return set(font.getBestCmap())


def cached_ttf(path: str) -> str:
    """woff2 → ttf 以原始檔 mtime＋大小為鍵快取，重跑時不必重解壓，也不必批次刪檔。"""
    stat = os.stat(path)
    name = (
        os.path.basename(path)[: -len(".woff2")]
        + f"-{stat.st_mtime_ns}-{stat.st_size}.ttf"
    )
    dst = os.path.join(CACHE, name)

    if not os.path.exists(dst):
        os.makedirs(CACHE, exist_ok=True)
        with TTFont(path) as font:
            font.flavor = None
            font.save(dst)

    return dst


def build_weight(weight: str, chars: set) -> TTFont:
    primary = [
        os.path.join(
            FONT_ROOT,
            "noto-serif-tc",
            "files",
            f"noto-serif-tc-chinese-traditional-{weight}-normal.woff2",
        ),
        os.path.join(
            FONT_ROOT,
            "noto-serif-sc",
            "files",
            f"noto-serif-sc-chinese-simplified-{weight}-normal.woff2",
        ),
    ]

    for path in primary:
        if not os.path.exists(path):
            sys.exit(
                f"找不到主檔：{path}\n"
                "請先執行 npm i -D @fontsource/noto-serif-tc @fontsource/noto-serif-sc"
            )

    paths = [cached_ttf(path) for path in primary]
    cmap = set().union(*(cmap_of(path) for path in primary))
    missing = sorted(c for c in chars if c.strip() and ord(c) not in cmap)

    print(f"  {weight}: 主檔缺 {len(missing)} 字，從其餘子集補齊")

    # @fontsource 的 unicode.json 與實際子集檔編號會失同步，直接以各檔真實 cmap 為準
    extra: list[str] = []
    found: set[int] = set()

    for path in woff2_files(weight):
        if path in primary:
            continue

        hits = [
            c
            for c in missing
            if ord(c) not in found and ord(c) in cmap_of(path)
        ]

        if hits:
            found.update(ord(c) for c in hits)
            extra.append(path)

    paths.extend(cached_ttf(path) for path in extra)
    merged = Merger().merge(paths)

    options = Options()
    options.layout_features = []
    options.name_IDs = ["*"]
    options.notdef_outline = True

    subsetter = Subsetter(options=options)
    subsetter.populate(text="".join(sorted(chars)))
    subsetter.subset(merged)

    still = sorted(
        c for c in chars if c.strip() and ord(c) not in merged.getBestCmap()
    )

    print(
        f"    補入 {len(extra)} 個子集；仍缺 {len(still)} 字：{''.join(still)}"
    )

    # 固定時間戳，讓重跑腳本產出逐位元組相同的 TTF，避免無謂失效 OG 圖片快取
    merged.recalcTimestamp = False
    merged["head"].created = 0
    merged["head"].modified = 0

    return merged


def main() -> None:
    chars = collect_chars()
    cjk = [char for char in chars if ord(char) > 0x2E80]
    print(f"字元集合：{len(chars)} 個（其中 CJK {len(cjk)} 個）")

    os.makedirs(FONT_OUT, exist_ok=True)

    cmaps: dict[str, set[int]] = {}

    for weight in WEIGHTS:
        font = build_weight(weight, chars)
        font.flavor = None
        dst = os.path.join(FONT_OUT, f"noto-serif-tc-{weight}.ttf")
        font.save(dst)
        cmaps[weight] = set(font.getBestCmap())
        print(f"    {os.path.getsize(dst) // 1024} KB → {dst}")

    # 覆蓋表取兩級字重的交集，確保與兩份 TTF 完全一致、不會再失同步
    coverage = sorted(cmaps["700"] & cmaps["400"])

    with open(os.path.join(FONT_OUT, "coverage.json"), "w", encoding="utf-8") as handle:
        json.dump(coverage, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")

    print(f"    覆蓋 {len(coverage)} 個碼位（400／700 交集）→ coverage.json")
    print("完成")


if __name__ == "__main__":
    main()
