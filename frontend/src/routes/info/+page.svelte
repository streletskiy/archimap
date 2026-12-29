<script>
  import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
  import FileTextIcon from '@lucide/svelte/icons/file-text';
  import InfoIcon from '@lucide/svelte/icons/info';
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { goto } from '$app/navigation';
  import { createPageStore } from '$lib/stores/page.svelte';
  import { buildInfoUrl, resolveInfoTabFromUrl } from '$lib/client/section-routes';
  import { UiTabsNav } from '$lib/components/base';
  import PortalFrame from '$lib/components/shell/PortalFrame.svelte';
  import { t } from '$lib/i18n/index';
  import { marked } from 'marked';
  import { APP_REPO_URL, APP_VERSION_DISPLAY } from '$lib/version';
  import agreementMarkdownSource from '../../../../legal/user-agreement.ru.md?raw';
  import privacyMarkdownSource from '../../../../legal/privacy-policy.ru.md?raw';

  const page = createPageStore();

  let activeTab = $state(resolveInfoTabFromUrl(get(page).url));
  let infoUrlSyncBusy = false;

  marked.setOptions({
    gfm: true,
    breaks: true
  });

  function markdownToHtml(markdown) {
    return marked.parse(String(markdown || ''));
  }
  const agreementHtml = markdownToHtml(agreementMarkdownSource);
  const privacyHtml = markdownToHtml(privacyMarkdownSource);

  async function replaceInfoUrl(tab) {
    if (typeof window === 'undefined') return;
    const next = buildInfoUrl(window.location.href, tab);
    const current = new URL(window.location.href);
    if (next.toString() === current.toString()) return;
    infoUrlSyncBusy = true;
    try {
      await goto(`${next.pathname}${next.search}${next.hash}`, {
        replace: true,
        reset: false
      });
    } finally {
      queueMicrotask(() => {
        infoUrlSyncBusy = false;
      });
    }
  }

  onMount(() => {
    const syncFromPage = async ($pageState) => {
      if (infoUrlSyncBusy) return;
      const nextTab = resolveInfoTabFromUrl($pageState.url);
      if (nextTab !== activeTab) activeTab = nextTab;
      await replaceInfoUrl(nextTab);
    };
    const unsubscribePage = page.subscribe(($pageState) => {
      void syncFromPage($pageState);
    });

    return () => {
      unsubscribePage();
    };
  });
  let infoTabs = $derived([
    { value: 'about', icon: InfoIcon, label: $t('info.tabAbout') },
    { value: 'agreement', icon: FileTextIcon, label: $t('info.tabAgreement') },
    { value: 'privacy', icon: ShieldCheckIcon, label: $t('info.tabPrivacy') }
  ]);
</script>

<PortalFrame title={$t('info.title')} shellClass="portal-shell-compact">
  {#snippet meta()}

      <span>{$t('info.version')} {APP_VERSION_DISPLAY}</span>
    <a href={APP_REPO_URL} target="_blank" rel="noopener noreferrer">GitHub</a>
  {/snippet}

  <UiTabsNav bind:value={activeTab} items={infoTabs} onchange={() => replaceInfoUrl(activeTab)} />

  {#if activeTab === 'about'}
    <section class="mt-4">
      <div class="portal-notice about-copy">
        <h2>{$t('info.aboutTitle')}</h2>
        <p>{$t('info.aboutText')}</p>
        <p>{$t('info.aboutTextExtended')}</p>

        <div class="about-features">
          <p class="ui-kicker">{$t('info.aboutFeaturesTitle')}</p>
          <ul class="about-list">
            <li>{$t('info.aboutFeatureMap')}</li>
            <li>{$t('info.aboutFeatureEdits')}</li>
            <li>{$t('info.aboutFeatureAdmin')}</li>
          </ul>
        </div>
      </div>
    </section>
  {:else if activeTab === 'agreement'}
    <section class="legal-shell mt-4">
      <div class="legal-markdown ui-text-body">{@html agreementHtml}</div>
    </section>
  {:else}
    <section class="legal-shell mt-4">
      <div class="legal-markdown ui-text-body">{@html privacyHtml}</div>
    </section>
  {/if}
</PortalFrame>

<style>
  .about-copy {
    padding: clamp(1rem, 4vw, 2.5rem);
    display: grid;
    gap: 0.9rem;
  }

  .about-copy h2 {
    margin: 0;
    color: var(--fg-strong);
    font-size: 1.125rem;
    font-weight: 800;
  }

  .about-copy p:not(.ui-kicker) {
    margin: 0;
    color: var(--muted-strong);
    font-size: 0.98rem;
    line-height: 1.75;
    max-width: 78rem;
  }

  .about-features {
    display: grid;
    gap: 0.55rem;
    padding-top: 1.25rem;
    border-top: 1px solid var(--panel-border);
  }

  .about-list {
    margin: 0;
    list-style: disc;
    padding-left: 1.2rem;
    color: var(--muted-strong);
    display: grid;
    gap: 0.45rem;
    line-height: 1.65;
  }

  .legal-shell {
    padding: clamp(1.25rem, 4vw, 3rem);
    border: 1px solid var(--panel-border);
    border-radius: var(--radius-md);
    background: var(--panel-solid);
    box-shadow: var(--shadow-soft);
  }

  .legal-markdown {
    max-width: 77ch;
    margin-inline: auto;
    font-size: 1rem;
    line-height: 1.72;
    min-width: 0;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .legal-markdown :global(h1),
  .legal-markdown :global(h2),
  .legal-markdown :global(h3),
  .legal-markdown :global(h4) {
    margin: 1rem 0 0.55rem;
    color: var(--fg-strong);
    line-height: 1.3;
  }

  .legal-markdown :global(h1) {
    margin-top: 0;
    font-size: 1.5rem;
    font-weight: 800;
  }

  .legal-markdown :global(h2) {
    font-size: 1.1rem;
    font-weight: 750;
  }

  .legal-markdown :global(h3),
  .legal-markdown :global(h4) {
    font-size: 1rem;
    font-weight: 700;
  }

  .legal-markdown :global(p) {
    margin: 0.6rem 0;
  }

  .legal-markdown :global(ul),
  .legal-markdown :global(ol) {
    margin: 0.65rem 0;
    list-style: disc;
    padding-left: 1.2rem;
  }

  .legal-markdown :global(li) {
    margin: 0.25rem 0;
  }

  .legal-markdown :global(a) {
    color: var(--accent-ink);
    text-decoration: underline;
    text-underline-offset: 2px;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .legal-markdown :global(blockquote) {
    margin: 0.7rem 0;
    padding: 0.55rem 0.7rem;
    border-left: 3px solid var(--panel-border-strong);
    background: var(--panel-solid);
    border-radius: 0.45rem;
  }

  .legal-markdown :global(code) {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
    background: var(--panel-solid);
    padding: 0.08rem 0.3rem;
    border-radius: 0.35rem;
  }

  .legal-markdown :global(pre) {
    background: var(--panel-solid);
    border: 1px solid var(--panel-border);
    border-radius: 0.7rem;
    padding: 0.7rem;
    overflow: auto;
  }

  .legal-markdown :global(pre code) {
    background: transparent;
    padding: 0;
  }

  .legal-markdown :global(table) {
    width: 100%;
    border-collapse: collapse;
    margin: 0.7rem 0;
  }

  .legal-markdown :global(th),
  .legal-markdown :global(td) {
    border: 1px solid var(--panel-border);
    padding: 0.45rem 0.55rem;
    text-align: left;
    vertical-align: top;
  }

  .legal-markdown :global(hr) {
    border: 0;
    border-top: 1px solid var(--panel-border);
    margin: 0.85rem 0;
  }

  @media (max-width: 768px) {
    .legal-shell {
      padding: 1rem 0.95rem;
    }
  }

  :global(html[data-theme='dark']) .legal-markdown :global(h1),
  :global(html[data-theme='dark']) .legal-markdown :global(h2),
  :global(html[data-theme='dark']) .legal-markdown :global(h3),
  :global(html[data-theme='dark']) .legal-markdown :global(h4) {
    color: var(--fg-strong);
  }

  :global(html[data-theme='dark']) .legal-markdown :global(a) {
    color: var(--accent-ink);
  }

  :global(html[data-theme='dark']) .legal-markdown :global(blockquote) {
    border-left-color: var(--panel-border-strong);
    background: var(--panel-solid);
    color: var(--fg);
  }

  :global(html[data-theme='dark']) .legal-markdown :global(code) {
    background: var(--panel-solid);
    color: var(--fg-strong);
  }

  :global(html[data-theme='dark']) .legal-markdown :global(pre) {
    background: var(--panel-solid);
    border-color: var(--panel-border);
    color: var(--fg-strong);
  }

  :global(html[data-theme='dark']) .legal-markdown :global(th),
  :global(html[data-theme='dark']) .legal-markdown :global(td) {
    border-color: var(--panel-border);
    color: var(--fg);
  }

  :global(html[data-theme='dark']) .legal-markdown :global(hr) {
    border-top-color: var(--panel-border);
  }
</style>
