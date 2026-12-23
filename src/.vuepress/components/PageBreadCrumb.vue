<script setup>
import { computed } from "vue";
import { useData } from "vuepress-theme-hope/client";
import { RouteLink, useRoute } from "vuepress/client";

defineOptions({ inheritAttrs: false });

const route = useRoute();
const { frontmatter, themeLocale } = useData();

const HOME = { text: "首頁", link: "/" };

/** routeMeta 只存 `[text]`／`[text, link]` 元組（見 breadcrumb.ts），這裡還原並補回首頁 */
const decodeTrail = (raw) =>
  Array.isArray(raw)
    ? raw.map((entry) =>
        Array.isArray(entry)
          ? entry[1]
            ? { text: entry[0], link: entry[1] }
            : { text: entry[0] }
          : entry,
      )
    : [];

const trail = computed(() => {
  const enabled =
    frontmatter.value.breadcrumb ?? themeLocale.value.breadcrumb ?? true;
  if (!enabled) return [];

  const items = decodeTrail(route.meta?.breadcrumbTrail);
  return items.length ? [HOME, ...items] : [];
});
</script>

<template>
  <nav
    class="vp-breadcrumb"
    :class="{ disable: !trail.length }"
    aria-label="路徑導航"
  >
    <ol v-if="trail.length">
      <li v-for="(item, index) in trail" :key="index">
        <RouteLink v-if="item.link" :to="item.link">{{ item.text }}</RouteLink>
        <span v-else>{{ item.text }}</span>
      </li>
    </ol>
  </nav>
</template>
