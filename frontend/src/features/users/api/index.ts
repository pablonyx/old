// features/tests/api/index.ts
import { makeClient } from '@/shared/api/client';
import {
  ProfileApi
} from '@/generated';

const sdk = makeClient(ProfileApi);

export function switchOrganization(orgId: string) {
  return sdk.switchOrganizationApiV1MeSwitchOrganizationPostRaw({
    orgId: parseInt(orgId),
  });
}
