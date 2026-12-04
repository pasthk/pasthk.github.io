<template>
  <div class="ad-top-wrap">
    <span class="ad-label">廣告</span>
    <div class="ad-top">
      <ins
        ref="adElement"
        class="adsbygoogle"
        style="display:block;"
        data-ad-client="ca-pub-8975507583219124"
        data-ad-slot="4112129657"
        data-ad-format="auto"
        data-full-width-responsive="true"
      ></ins>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from "vue";

/* 預留高度只在「等待填充」期間有意義。廣告被攔截或未填充時要收起，
   否則這些訪客會永遠看到一條空白帶；填充成功的廣告不受影響。 */
const FALLBACK_DELAY = 5000;

/* 廣告位在正文之後，不等首屏繪製完成就發出請求會拖慢 FCP／LCP。
   <head> 的 adsbygoogle.js 照常載入，這裡只延後 push 的時機。 */
const IDLE_TIMEOUT = 1500;
const NEAR_VIEWPORT = "400px 0px";

const adElement = ref();
let statusObserver;
let viewportObserver;
let idleId;
let fallbackId;
let requested = false;
let cleanupLoad = () => {};

onBeforeUnmount(() => {
  statusObserver?.disconnect();
  viewportObserver?.disconnect();
  cleanupLoad();
  if (idleId !== undefined && window.cancelIdleCallback) {
    window.cancelIdleCallback(idleId);
  }
  if (fallbackId !== undefined) window.clearTimeout(fallbackId);
  idleId = undefined;
  fallbackId = undefined;
  requested = false;
});

onMounted(() => {
  const element = adElement.value;
  if (!element || element.dataset.adsbygoogleStatus) return;

  const wrap = element.closest(".ad-top-wrap");
  const collapse = () => wrap?.classList.add("ad-top-collapsed");

  /* 廣告請求完成但沒有可投放的廣告（低流量、地區無庫存） */
  const onStatus = () => {
    if (element.dataset.adStatus === "unfilled") collapse();
  };

  statusObserver = new MutationObserver(onStatus);
  statusObserver.observe(element, {
    attributes: true,
    attributeFilter: ["data-ad-status"],
  });
  onStatus();

  /* 腳本被廣告攔截器擋下時會觸發 error */
  document
    .querySelector('script[src*="adsbygoogle.js"]')
    ?.addEventListener("error", collapse, { once: true });

  const requestAd = () => {
    if (requested) return;
    requested = true;

    window.adsbygoogle = window.adsbygoogle || [];
    try {
      window.adsbygoogle.push({});
    } catch {
      collapse();
      return;
    }

    /* 兜底：腳本既沒載入也沒報錯（少數攔截器直接移除標籤）。
       計時從真正發出請求後才開始，避免延後載入時提前收起廣告位。 */
    fallbackId = window.setTimeout(() => {
      if (!element.dataset.adsbygoogleStatus && !element.dataset.adStatus) {
        collapse();
      }
    }, FALLBACK_DELAY);
  };

  function scheduleRequest() {
    if (window.requestIdleCallback) {
      idleId = window.requestIdleCallback(requestAd, { timeout: IDLE_TIMEOUT });
    } else {
      fallbackId = window.setTimeout(requestAd, 0);
    }
  }

  if (window.IntersectionObserver) {
    viewportObserver = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        viewportObserver?.disconnect();
        viewportObserver = undefined;
        scheduleRequest();
      },
      { rootMargin: NEAR_VIEWPORT }
    );
    viewportObserver.observe(wrap || element);
  } else if (document.readyState === "complete") {
    scheduleRequest();
  } else {
    const onLoad = () => scheduleRequest();
    window.addEventListener("load", onLoad, { once: true });
    cleanupLoad = () => window.removeEventListener("load", onLoad);
  }
});
</script>
