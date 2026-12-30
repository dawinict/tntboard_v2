<script lang="ts">
  // =============================================================
  // MobileMenu.svelte — 휴대폰용 메뉴 (오른쪽 위 ☰ 버튼 → 화면을 덮는 메뉴 목록)
  //   사용처: App.svelte / 메뉴 목록: src/menus.ts / 디자인: theme.css 의 "휴대폰 메뉴"
  //   휴대폰은 마우스를 올릴 수 없으므로, 하위 메뉴는 눌러서 펼칩니다.
  // =============================================================
  import { isGroupStart } from "../../menus";
  import type { Menu, MenuPage } from "../../menus";

  export let menus: Menu[];
  export let currentPage: MenuPage;
  export let onSelect: (page: MenuPage) => void;

  let isOpen = false;
  let expandedLabel = ""; // 하위 메뉴를 펼친 메뉴 이름 (한 번에 하나만)

  function toggleMenu() {
    isOpen = !isOpen;
    // 지금 보고 있는 화면을 바로 찾을 수 있게, 그 화면이 든 메뉴를 펼쳐 둠
    const currentMenu = menus.find((menu) => menu.pages.includes(currentPage));
    expandedLabel = currentMenu?.label ?? "";
  }

  function toggleExpanded(label: string) {
    expandedLabel = expandedLabel === label ? "" : label;
  }

  function selectPage(page: MenuPage) {
    isOpen = false;
    onSelect(page);
  }

  // 메뉴 밖(예: T&T Board 로고)을 누르면 메뉴를 닫아야 뒤의 화면이 보입니다.
  function closeOnOutsideClick(event: MouseEvent) {
    const clicked = event.target as Element;
    if (!clicked.closest(".m-menu")) isOpen = false;
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape") isOpen = false;
  }
</script>

<svelte:window on:keydown={closeOnEscape} on:click={closeOnOutsideClick} />

<div class="m-menu">
  <button type="button" class="m-menu-button" aria-label={isOpen ? "메뉴 닫기" : "메뉴 열기"} aria-expanded={isOpen} on:click={toggleMenu}>
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
      <path d={isOpen ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
    </svg>
  </button>

  {#if isOpen}
    <ul class="m-menu-panel">
      {#each menus as menu (menu.label)}
        {@const isExpanded = expandedLabel === menu.label}
        <li>
          {#if menu.pages.length === 1}
            <button type="button" class="m-menu-item" aria-current={menu.pages[0] === currentPage ? "page" : undefined} on:click={() => selectPage(menu.pages[0])}>{menu.label}</button>
          {:else}
            <button type="button" class="m-menu-item" aria-expanded={isExpanded} on:click={() => toggleExpanded(menu.label)}>
              {menu.label}<span class="m-menu-arrow" aria-hidden="true"></span>
            </button>
            {#if isExpanded}
              <ul class="m-menu-sub">
                {#each menu.pages as page, index (page.label)}
                  {#if isGroupStart(menu.pages, index)}<li class="menu-group">{page.group}</li>{/if}
                  <li><button type="button" class="m-menu-item" aria-current={page === currentPage ? "page" : undefined} on:click={() => selectPage(page)}>{page.label}</button></li>
                {/each}
              </ul>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
