export type ActorType = 'PERSONAL' | 'PROFESSIONAL' | 'BUSINESS';

export const BUSINESS_PERMISSIONS = [
  'business:settings:edit',
  'business:members:invite',
  'business:members:manage',
  'business:roles:manage',
  'business:ownership:transfer',
  'posts:publish',
  'ideas:manage',
  'projects:manage',
  'projects:milestone:approve',
  'worlds:moderate',
  'marketplace:manage',
  'marketplace:orders:manage',
  'impact:verify',
  'inbox:reply',
  'analytics:view',
  'audit:view',
] as const;

export type BusinessPermission = (typeof BUSINESS_PERMISSIONS)[number];

export interface SystemRoleDefinition {
  slug: string;
  name: string;
  description: string;
  permissions: BusinessPermission[];
}

export const SYSTEM_BUSINESS_ROLES: SystemRoleDefinition[] = [
  {
    slug: 'owner',
    name: 'Owner',
    description: 'Sovereign entity owner. Separated from day-to-day administration; controls ownership transfer and entity dissolution.',
    permissions: [...BUSINESS_PERMISSIONS],
  },
  {
    slug: 'super-admin',
    name: 'Super Admin',
    description: 'Full operational administration across members, roles, and modules. Cannot transfer ownership or remove Owner.',
    permissions: BUSINESS_PERMISSIONS.filter((p) => p !== 'business:ownership:transfer'),
  },
  {
    slug: 'admin',
    name: 'Admin',
    description: 'Manages operational teams, content, marketplace, projects, and moderation.',
    permissions: [
      'business:settings:edit',
      'business:members:invite',
      'posts:publish',
      'ideas:manage',
      'projects:manage',
      'projects:milestone:approve',
      'worlds:moderate',
      'marketplace:manage',
      'marketplace:orders:manage',
      'impact:verify',
      'inbox:reply',
      'analytics:view',
      'audit:view',
    ],
  },
  {
    slug: 'manager',
    name: 'Manager',
    description: 'Leads projects, approves milestones, verifies volunteer impact, and manages orders.',
    permissions: [
      'posts:publish',
      'ideas:manage',
      'projects:manage',
      'projects:milestone:approve',
      'marketplace:orders:manage',
      'impact:verify',
      'analytics:view',
    ],
  },
  {
    slug: 'editor',
    name: 'Editor',
    description: 'Publishes business stories, ideas, and learning updates.',
    permissions: ['posts:publish', 'ideas:manage'],
  },
  {
    slug: 'moderator',
    name: 'Moderator',
    description: 'Moderates business Worlds, discussions, and community safety queues.',
    permissions: ['worlds:moderate'],
  },
  {
    slug: 'analyst',
    name: 'Analyst',
    description: 'Read-only access to business analytics, impact metrics, and audit insights.',
    permissions: ['analytics:view', 'audit:view'],
  },
  {
    slug: 'support-agent',
    name: 'Support Agent',
    description: 'Responds to customer inquiries in the Business Shared Inbox and handles order support.',
    permissions: ['inbox:reply', 'marketplace:orders:manage'],
  },
];

export function hasPermission(
  permissions: string[],
  required: BusinessPermission,
  isOwner: boolean,
): boolean {
  if (isOwner) return true;
  if (required === 'business:ownership:transfer') return false;
  return permissions.includes(required);
}
