<script setup>
import { computed } from "vue";
import { useFrontmatter } from "vuepress/client";
import { formatChineseDate, parseDateValue } from "../format.js";

defineOptions({ inheritAttrs: false });

const props = defineProps({
  date: {
    type: Date,
    default: null,
  },
});

const frontmatter = useFrontmatter();

const sourceDate = (property, label) => {
  const date = parseDateValue(frontmatter.value[property]);
  if (!date) return null;

  return {
    property,
    label,
    text: formatChineseDate(date.text),
  };
};

const datePublished = computed(() => sourceDate("datePublished", "刊登："));

/* 收錄日期是「日曆日」而非時間點：frontmatter 的 date 直接取年月日，
   避免把 UTC 午夜換算成本地時區（美洲時區會倒退一天，SSR／CSR 也不一致）。 */
const dateIso = computed(() => {
  const record = parseDateValue(frontmatter.value.date);

  if (record?.month && record?.day) {
    return `${record.year}-${record.month}-${record.day}`;
  }

  if (!props.date) return "";

  const value = props.date instanceof Date ? props.date : new Date(props.date);
  if (Number.isNaN(value.getTime())) return "";

  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");

  return `${value.getUTCFullYear()}-${month}-${day}`;
});

/* 收錄日期即頁面 date：只在史料頁（有刊登日期）時與刊登並列 */
const dateCreated = computed(() => {
  if (!datePublished.value || !dateIso.value) return null;

  return {
    property: "dateCreated",
    label: "收錄：",
    text: formatChineseDate(dateIso.value),
  };
});

const sourceDates = computed(() =>
  [datePublished.value, dateCreated.value].filter(Boolean),
);

const formattedDate = computed(() =>
  dateIso.value ? formatChineseDate(dateIso.value) : null,
);
</script>

<template>
  <span
    v-if="sourceDates.length || date"
    class="page-date-info"
    :aria-label="sourceDates.length ? '刊登日期及收錄日期' : '收錄日期'"
  >
    <span v-if="sourceDates.length" class="page-source-dates">
      <span
        v-for="item in sourceDates"
        :key="item.property"
        class="page-source-date"
      >
        <span class="page-source-date-label">{{ item.label }}</span>{{ item.text }}
      </span>
    </span>
    <span v-else data-allow-mismatch="text">{{ formattedDate }}</span>
  </span>
</template>
