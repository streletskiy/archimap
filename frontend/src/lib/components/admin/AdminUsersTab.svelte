<script>
  import { onMount } from 'svelte';

  import {
    UiBadge,
    UiButton,
    UiInput,
    UiSelect,
    UiScrollArea,
    UiTable,
    UiTableBody,
    UiTableCell,
    UiTableHead,
    UiTableHeader,
    UiTableRow
  } from '$lib/components/base';
  import { t, translateNow } from '$lib/i18n/index';
  import { apiJson } from '$lib/services/http';
  import { formatUiDate } from '$lib/utils/edit-ui';

  let { isMasterAdmin = false } = $props();

  const msg = (error, fallback) => String(error?.message || fallback);

  let users = $state([]);
  let usersLoading = $state(false);
  let loadError = $state('');
  let usersStatus = $state(translateNow('admin.loading'));
  let usersQuery = $state('');
  let usersRole = $state('all');
  let usersCanEdit = $state('all');
  let usersHasEdits = $state('all');
  let usersSortBy = $state('createdAt');
  let usersSortDir = $state('desc');
  let usersRoleItems = $derived([
    { value: 'all', label: $t('admin.users.roleAll') },
    { value: 'admin', label: $t('admin.users.roleAdmins') },
    { value: 'user', label: $t('admin.users.roleUsers') }
  ]);
  let usersCanEditItems = $derived([
    { value: 'all', label: $t('admin.users.permAll') },
    { value: 'yes', label: $t('admin.users.permYes') },
    { value: 'no', label: $t('admin.users.permNo') }
  ]);
  let usersHasEditsItems = $derived([
    { value: 'all', label: $t('admin.users.editsAll') },
    { value: 'yes', label: $t('admin.users.editsYes') },
    { value: 'no', label: $t('admin.users.editsNo') }
  ]);
  let usersSortByItems = $derived([
    { value: 'createdAt', label: $t('admin.users.sortRegistered') },
    { value: 'email', label: $t('admin.users.sortEmail') },
    { value: 'editsCount', label: $t('admin.users.sortEditsCount') },
    { value: 'lastEditAt', label: $t('admin.users.sortLastEdit') },
    { value: 'firstName', label: $t('admin.users.sortFirstName') },
    { value: 'lastName', label: $t('admin.users.sortLastName') }
  ]);
  let usersSortDirItems = $derived([
    { value: 'desc', label: $t('common.desc') },
    { value: 'asc', label: $t('common.asc') }
  ]);

  async function loadUsers() {
    usersLoading = true;
    usersStatus = '';
    loadError = '';

    try {
      const params = new URLSearchParams();
      if (String(usersQuery || '').trim()) params.set('q', String(usersQuery).trim());
      if (usersRole === 'admin' || usersRole === 'user') params.set('role', usersRole);
      if (usersCanEdit === 'yes') params.set('canEdit', 'true');
      if (usersCanEdit === 'no') params.set('canEdit', 'false');
      if (usersHasEdits === 'yes') params.set('hasEdits', 'true');
      if (usersHasEdits === 'no') params.set('hasEdits', 'false');
      params.set('sortBy', usersSortBy);
      params.set('sortDir', usersSortDir);

      const data = await apiJson(`/api/admin/users?${params.toString()}`);
      users = Array.isArray(data?.items) ? data.items : [];
      usersStatus = users.length
        ? translateNow('admin.users.found', { count: users.length })
        : '';
    } catch (error) {
      users = [];
      loadError = msg(error, translateNow('admin.users.loadFailed'));
    } finally {
      usersLoading = false;
    }
  }

  async function toggleCanEdit(user) {
    try {
      await apiJson('/api/admin/users/edit-permission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: String(user?.email || '')
            .trim()
            .toLowerCase(),
          canEdit: !Boolean(user?.canEdit)
        })
      });
      await loadUsers();
    } catch (error) {
      usersStatus = msg(error, translateNow('admin.users.permUpdateFailed'));
    }
  }

  async function toggleAdmin(user) {
    try {
      await apiJson('/api/admin/users/role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: String(user?.email || '')
            .trim()
            .toLowerCase(),
          isAdmin: !Boolean(user?.isAdmin)
        })
      });
      await loadUsers();
    } catch (error) {
      usersStatus = msg(error, translateNow('admin.users.roleUpdateFailed'));
    }
  }

  onMount(() => {
    void loadUsers();
  });
</script>

<div class="mt-3 flex flex-col space-y-3 min-h-0 overflow-hidden">
  <form class="ui-filter-toolbar ui-filter-toolbar--admin-users" onsubmit={(event) => { event.preventDefault(); void loadUsers(); }}>
    <UiInput type="search" aria-label={$t('admin.users.search')} placeholder={$t('admin.users.search')} bind:value={usersQuery} />
    <UiSelect items={usersRoleItems} bind:value={usersRole} />
    <UiSelect items={usersCanEditItems} bind:value={usersCanEdit} />
    <UiSelect items={usersHasEditsItems} bind:value={usersHasEdits} />
    <div class="ui-filter-toolbar__group">
      <UiSelect items={usersSortByItems} bind:value={usersSortBy} />
      <UiSelect items={usersSortDirItems} bind:value={usersSortDir} />
      <UiButton
        type="submit"
        variant="secondary"
        className="w-full min-h-11 sm:w-auto"
      >
        {$t('common.refresh')}
      </UiButton>
    </div>
  </form>

  {#if usersStatus && !usersLoading}
    <p role="status" class="text-sm ui-text-muted">{usersStatus}</p>
  {/if}

  <UiScrollArea className="ui-scroll-surface flex-1 min-h-0 rounded-2xl">
    <UiTable framed={false} className="ui-table--users">
    <UiTableHeader>
      <UiTableRow className="hover:[&>th]:bg-transparent">
        <UiTableHead>{$t('admin.users.table.email')}</UiTableHead>
        <UiTableHead>{$t('admin.users.table.role')}</UiTableHead>
        <UiTableHead>{$t('admin.users.table.edits')}</UiTableHead>
        <UiTableHead>{$t('admin.users.table.registration')}</UiTableHead>
        <UiTableHead>{$t('admin.users.table.lastEdit')}</UiTableHead>
        <UiTableHead>{$t('admin.users.table.actions')}</UiTableHead>
      </UiTableRow>
    </UiTableHeader>
    <UiTableBody>
      {#if usersLoading}
        <UiTableRow>
          <UiTableCell colspan="6" className="p-6 text-center ui-text-subtle"><span role="status">{$t('admin.loading')}</span></UiTableCell>
        </UiTableRow>
      {:else if loadError}
        <UiTableRow>
          <UiTableCell colspan="6">
            <div role="alert" class="flex flex-wrap items-center justify-between gap-3 p-3 ui-text-danger">
              {loadError}
              <UiButton variant="secondary" onclick={loadUsers}>{$t('admin.users.retry')}</UiButton>
            </div>
          </UiTableCell>
        </UiTableRow>
      {:else if users.length === 0}
        <UiTableRow>
          <UiTableCell colspan="6" className="p-6 text-center ui-text-subtle"><span role="status">{$t('admin.users.noResults')}</span></UiTableCell>
        </UiTableRow>
      {:else}
        {#each users as user (`${user.email}`)}
          <UiTableRow>
            <UiTableCell className="min-w-0">
              <p class="font-semibold ui-text-strong [overflow-wrap:anywhere]">{user.email}</p>
              {#if user.firstName || user.lastName}
                <p class="text-xs ui-text-subtle">
                  {String(user.firstName || '').trim()}
                  {String(user.lastName || '').trim()}
                </p>
              {/if}
            </UiTableCell>
            <UiTableCell>
              <div class="flex flex-wrap gap-1">
                {#if user.isMasterAdmin}
                  <UiBadge variant="warning">{$t('admin.users.masterAdmin')}</UiBadge>
                {/if}
                <UiBadge variant={user.isAdmin ? 'accent' : 'default'}>
                  {user.isAdmin ? $t('admin.users.admin') : $t('admin.users.user')}
                </UiBadge>
                <UiBadge variant={user.canEdit ? 'success' : 'default'}>
                  {user.canEdit ? $t('admin.users.canEdit') : $t('admin.users.readOnly')}
                </UiBadge>
              </div>
            </UiTableCell>
            <UiTableCell className="user-stat"><span class="mr-2 text-xs ui-text-subtle md:hidden">{$t('admin.users.table.edits')}</span>{user.editsCount || 0}</UiTableCell>
            <UiTableCell className="user-stat"><span class="mr-2 text-xs ui-text-subtle md:hidden">{$t('admin.users.table.registration')}</span>{formatUiDate(user.createdAt)}</UiTableCell>
            <UiTableCell className="user-stat"><span class="mr-2 text-xs ui-text-subtle md:hidden">{$t('admin.users.table.lastEdit')}</span>{formatUiDate(user.lastEditAt)}</UiTableCell>
            <UiTableCell>
              <div class="flex flex-wrap gap-2">
                <UiButton type="button" variant="secondary" size="xs" onclick={() => toggleCanEdit(user)}>
                  {user.canEdit ? $t('admin.users.disableEdit') : $t('admin.users.enableEdit')}
                </UiButton>
                <UiButton
                  type="button"
                  variant="secondary"
                  size="xs"
                  onclick={() => toggleAdmin(user)}
                  disabled={!isMasterAdmin || Boolean(user.isMasterAdmin)}
                >
                  {user.isAdmin ? $t('admin.users.demoteAdmin') : $t('admin.users.promoteAdmin')}
                </UiButton>
              </div>
            </UiTableCell>
          </UiTableRow>
        {/each}
      {/if}
    </UiTableBody>
    </UiTable>
  </UiScrollArea>
</div>
