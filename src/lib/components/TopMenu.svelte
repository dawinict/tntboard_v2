<script lang="ts">
  // =============================================================
  // TopMenu.svelte — PC 용 상단 메뉴 (마우스를 올리면 하위 메뉴가 펼쳐짐)
  //   사용처: App.svelte / 메뉴 목록: src/menus.ts / 디자인: theme.css 의 "상단 메뉴"
  //   휴대폰에서는 숨겨지고 MobileMenu.svelte 가 대신 보입니다.
  // =============================================================
  import { isGroupStart } from "../../menus";
  import type { Menu, MenuPage } from "../../menus";

  export let menus: Menu[];
  export let currentPage: MenuPage;
  export let onSelect: (page: MenuPage) => void;
</script>

<ul class="app-menu">
  {#each menus as menu (menu.label)}
    {@const isActive = menu.pages.includes(currentPage)}
    <li>
      {#if menu.pages.length === 1}
        <a href="#" class="app-menu-link" class:is-active={isActive} on:click|preventDefault={() => onSelect(menu.pages[0])}>{menu.label}</a>
      {:else}
        <button type="button" class="app-menu-link" class:is-active={isActive}>{menu.label}</button>
        <div class="app-submenu">
          <ul>
            {#each menu.pages as page, index (page.label)}
              {#if isGroupStart(menu.pages, index)}<li class="menu-group">{page.group}</li>{/if}
              <li><a href="#" class="menu-item" on:click|preventDefault={() => onSelect(page)}>{page.label}</a></li>
            {/each}
          </ul>
        </div>
      {/if}
    </li>
  {/each}
</ul>
