// SPDX-License-Identifier: AGPL-3.0-only

import { usePermissionCheckers } from '@/hooks/usePermissions';
import { useAuthStore } from '@/stores/authStore';
import { OPERATIONS_READ } from './api';

export function useOperationsAccess() {
  const { hasPermission } = usePermissionCheckers();
  const identity = useAuthStore((state) => state.primaryAccountId);
  return {
    permitted: OPERATIONS_READ.every(hasPermission),
    canConfigure: hasPermission('sysSecurityUpdate'),
    canBrand: hasPermission('sysBrandingUpdate'),
    identity,
  };
}
