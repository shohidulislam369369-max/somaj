export type ProfileFieldVisibility = 'PUBLIC' | 'CONNECTIONS' | 'ONLY_ME';
export type ProfileScopeVisibility = 'PUBLIC' | 'CONNECTIONS' | 'PRIVATE';

export interface ProfileAccessContext {
  viewerUserId: number | null;
  isOwnerOrAuthorizedMember: boolean;
  isConnected: boolean;
  isBlockedEitherWay: boolean;
  isRestrictedByOwner: boolean;
}

/**
 * Backend authorization check for overall profile access.
 * Blocks take precedence over all visibility modes.
 */
export function canViewProfile(
  privacyLevel: string,
  access: ProfileAccessContext,
): boolean {
  if (access.isBlockedEitherWay) return false;
  if (access.isOwnerOrAuthorizedMember) return true;
  if (privacyLevel === 'PUBLIC') return true;
  if (privacyLevel === 'CONNECTIONS') return access.isConnected;
  return false; // PRIVATE / ONLY_ME
}

/**
 * Determines whether a specific profile field is visible to the current viewer.
 */
export function canViewProfileField(
  fieldKey: string,
  fieldPrivacy: Record<string, ProfileFieldVisibility> | null | undefined,
  access: ProfileAccessContext,
  defaultVisibility: ProfileFieldVisibility = 'PUBLIC',
): boolean {
  if (access.isBlockedEitherWay) return false;
  if (access.isOwnerOrAuthorizedMember) return true;
  const level = fieldPrivacy?.[fieldKey] ?? defaultVisibility;
  if (level === 'PUBLIC') return true;
  if (level === 'CONNECTIONS') {
    return access.isConnected && !access.isRestrictedByOwner;
  }
  return false; // ONLY_ME
}

/**
 * Redacts string fields according to field-level privacy.
 */
export function filterStringField(
  value: string,
  fieldKey: string,
  fieldPrivacy: Record<string, ProfileFieldVisibility> | null | undefined,
  access: ProfileAccessContext,
  defaultVisibility: ProfileFieldVisibility = 'PUBLIC',
): string {
  return canViewProfileField(fieldKey, fieldPrivacy, access, defaultVisibility) ? value : '';
}

/**
 * Redacts array fields according to field-level privacy.
 */
export function filterArrayField<T>(
  value: T[],
  fieldKey: string,
  fieldPrivacy: Record<string, ProfileFieldVisibility> | null | undefined,
  access: ProfileAccessContext,
  defaultVisibility: ProfileFieldVisibility = 'PUBLIC',
): T[] {
  return canViewProfileField(fieldKey, fieldPrivacy, access, defaultVisibility) ? value : [];
}

/**
 * Ensures blocked or muted user content is filtered out from streams server-side.
 */
export function isPostHiddenBySafety(
  authorUserId: number,
  blockedUserIds: Set<number>,
  mutedUserIds: Set<number>,
): boolean {
  return blockedUserIds.has(authorUserId) || mutedUserIds.has(authorUserId);
}
