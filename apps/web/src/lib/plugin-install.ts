import type { PluginCatalogGroup, PluginCatalogItem, PluginInstallPreview } from './api';

export const UNSIGNED_HOST_PROCESS_WARNING =
  "Native plugins run inside Erneste's host process. A valid signature or manual approval is not a sandbox or proof that the code is safe.";

export interface PluginInstallSelection {
  tab: 'browse' | 'configure';
  registryId: string;
  pluginId: string;
}

export function selectCatalogPlugin(
  item: Pick<PluginCatalogItem, 'registryId' | 'pluginId'>,
): PluginInstallSelection {
  return {
    tab: 'configure',
    registryId: item.registryId,
    pluginId: item.pluginId,
  };
}

export function resolveSelectedCatalogItem(
  groups: PluginCatalogGroup[],
  registryId: string,
  pluginId: string,
): PluginCatalogItem | null {
  const group = groups.find((g) => g.registryId === registryId);
  if (!group) return null;
  return group.plugins.find((p) => p.pluginId === pluginId) ?? null;
}

export function canInstallPreview(
  preview: PluginInstallPreview | null,
  approveUnsigned: boolean,
): boolean {
  if (!preview) return false;
  if (preview.trustState === 'verified') return true;
  if (preview.trustState === 'unsigned_requires_approval') {
    return Boolean(preview.alreadyApproved || approveUnsigned);
  }
  // blocked_hash_mismatch and blocked_invalid_signature are always blocked.
  return false;
}
