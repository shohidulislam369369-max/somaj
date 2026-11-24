import { eq, isNull } from 'drizzle-orm';
import { db } from './index.ts';
import {
  businessMembers,
  businessReviews,
  businessRoles,
  businesses,
  contributionLedger,
  conversationMembers,
  conversations,
  courses,
  ideaCollaborationRequests,
  ideas,
  marketplaceListings,
  messageReactions,
  messageReceipts,
  messages,
  pageFollows,
  pages,
  personalProfiles,
  posts,
  professionalProfiles,
  projectMilestones,
  projects,
  reelComments,
  reels,
  stories,
  storyMedia,
  storyReactions,
  storyViews,
  userConnections,
  userPresence,
  users,
  volunteerOpportunities,
  worldMembers,
  worlds,
} from './schema.ts';
import { SYSTEM_BUSINESS_ROLES } from '../lib/rbac.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeed(): Promise<void> {
  // 1. Ensure system business roles exist
  const existingSystemRoles = await db
    .select()
    .from(businessRoles)
    .where(isNull(businessRoles.businessId));

  if (existingSystemRoles.length === 0) {
    for (const role of SYSTEM_BUSINESS_ROLES) {
      await db.insert(businessRoles).values({
        businessId: null,
        name: role.name,
        slug: role.slug,
        isSystem: true,
        permissions: [...role.permissions],
      });
    }
  }

  // 2. Ensure canonical ecosystem steward exists
  const [steward] = await db
    .insert(users)
    .values({
      uid: 'somaj-ecosystem-steward',
      email: 'steward@somaj.org',
      displayName: 'Arifur Rahman',
      preferredLocale: 'en',
      platformRole: 'ADMIN',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { displayName: 'Arifur Rahman' },
    })
    .returning();

  await db
    .insert(personalProfiles)
    .values({
      userId: steward.id,
      handle: 'arifur-dhaka',
      displayName: 'Arifur Rahman',
      avatarUrl: '/src/assets/images/profile_avatar_steward_1794694177366.jpg',
      coverUrl: '/src/assets/images/profile_cover_delta_1794694177945.jpg',
      coverPositionY: 45,
      bio: 'Civic architect connecting rural solar resilience with open-source tooling.',
      location: 'Dhaka, Bangladesh',
      hometown: 'Sirajganj, Bangladesh',
      placesLived: ['Dhaka, Bangladesh', 'Sirajganj, Bangladesh', 'Sylhet, Bangladesh'],
      workplace: 'GreenDelta Social Lab',
      education: 'BUET · Electrical & Electronic Engineering',
      website: 'https://somaj.org/arifur-dhaka',
      contactEmail: 'steward@somaj.org',
      languages: ['English', 'বাংলা'],
      socialLinks: [{ label: 'SOMAJ Commons', url: 'https://somaj.org' }],
      interests: ['Clean Energy', 'Civic Tech', 'Open Education'],
      verified: true,
    })
    .onConflictDoUpdate({
      target: personalProfiles.userId,
      set: {
        avatarUrl: '/src/assets/images/profile_avatar_steward_1794694177366.jpg',
        coverUrl: '/src/assets/images/profile_cover_delta_1794694177945.jpg',
        workplace: 'GreenDelta Social Lab',
        education: 'BUET · Electrical & Electronic Engineering',
        hometown: 'Sirajganj, Bangladesh',
        verified: true,
      },
    });

  let [stewardPro] = await db
    .select()
    .from(professionalProfiles)
    .where(eq(professionalProfiles.userId, steward.id))
    .limit(1);

  if (!stewardPro) {
    [stewardPro] = await db
      .insert(professionalProfiles)
      .values({
        userId: steward.id,
        handle: 'arifur-systems',
        displayName: 'Arifur Rahman',
        avatarUrl: '/src/assets/images/profile_avatar_steward_1794694177366.jpg',
        coverUrl: '/src/assets/images/world_civic_tech_1794686312657.jpg',
        coverPositionY: 50,
        headline: 'Distributed Energy & Social Infrastructure Lead',
        summary: '10+ years designing resilient micro-grids and civic technology platforms across riverine South Asia.',
        location: 'Dhaka, Bangladesh',
        website: 'https://somaj.org/arifur-systems',
        skills: ['Solar Micro-Grids', 'TypeScript', 'Community Governance', 'IoT Telemetry'],
        experience: [
          {
            role: 'Principal Systems Architect',
            org: 'GreenDelta Social Lab',
            period: '2022 – Present',
            summary: 'Leading solar cold-chain hubs and bilingual civic telemetry systems.',
          },
          {
            role: 'Energy Systems Lead',
            org: 'Delta Commons Fellowship',
            period: '2018 – 2022',
            summary: 'Deployed 14 community micro-grids serving off-grid agrarian cooperatives.',
          },
        ],
        education: [
          { school: 'Bangladesh University of Engineering and Technology (BUET)', degree: 'B.Sc. in EEE', year: '2016' },
        ],
        certifications: [
          { title: 'Distributed Micro-Grid Safety & Commissioning', issuer: 'IEEE PES', year: '2023' },
        ],
        services: ['Micro-Grid Feasibility Audits', 'Civic Platform Architecture', 'Technical Mentorship'],
        professionalLinks: [{ label: 'Portfolio', url: 'https://somaj.org/worlds/civic-tech-open-commons' }],
        verifiedTier: 'VERIFIED',
      })
      .onConflictDoNothing()
      .returning();
  } else if (!stewardPro.avatarUrl) {
    await db
      .update(professionalProfiles)
      .set({
        avatarUrl: '/src/assets/images/profile_avatar_steward_1794694177366.jpg',
        coverUrl: '/src/assets/images/world_civic_tech_1794686312657.jpg',
        location: 'Dhaka, Bangladesh',
        experience: [
          {
            role: 'Principal Systems Architect',
            org: 'GreenDelta Social Lab',
            period: '2022 – Present',
            summary: 'Leading solar cold-chain hubs and bilingual civic telemetry systems.',
          },
        ],
        services: ['Micro-Grid Feasibility Audits', 'Civic Platform Architecture'],
      })
      .where(eq(professionalProfiles.id, stewardPro.id));
  }

  let [greenDeltaBiz] = await db
    .select()
    .from(businesses)
    .where(eq(businesses.slug, 'greendelta-social-lab'))
    .limit(1);

  if (!greenDeltaBiz) {
    [greenDeltaBiz] = await db
      .insert(businesses)
      .values({
        ownerUserId: steward.id,
        slug: 'greendelta-social-lab',
        legalName: 'GreenDelta Social Lab Ltd.',
        displayName: 'GreenDelta Social Lab',
        avatarUrl: '/src/assets/images/world_climate_delta_1794686312527.jpg',
        coverUrl: '/src/assets/images/profile_cover_delta_1794694177945.jpg',
        coverPositionY: 50,
        businessType: 'Climate Social Enterprise',
        description:
          'Independent social enterprise deploying solar cold-chain storage and agritech cooperatives across riverine communities.',
        website: 'https://somaj.org/greendelta',
        contactEmail: 'hello@greendelta.somaj.org',
        address: 'House 18, Road 4, Banani, Dhaka 1213',
        location: 'Dhaka & Sirajganj, Bangladesh',
        businessHours: 'Sun–Thu · 09:00–18:00 BST',
        verificationStatus: 'VERIFIED',
      })
      .returning();

    const ownerRole = await db
      .select()
      .from(businessRoles)
      .where(eq(businessRoles.slug, 'owner'))
      .limit(1);

    if (ownerRole.length > 0) {
      await db
        .insert(businessMembers)
        .values({
          businessId: greenDeltaBiz.id,
          userId: steward.id,
          roleId: ownerRole[0].id,
          status: 'ACTIVE',
        })
        .onConflictDoNothing();
    }
  } else if (!greenDeltaBiz.coverUrl) {
    await db
      .update(businesses)
      .set({
        avatarUrl: '/src/assets/images/world_climate_delta_1794686312527.jpg',
        coverUrl: '/src/assets/images/profile_cover_delta_1794694177945.jpg',
        website: 'https://somaj.org/greendelta',
        contactEmail: 'hello@greendelta.somaj.org',
        address: 'House 18, Road 4, Banani, Dhaka 1213',
        location: 'Dhaka & Sirajganj, Bangladesh',
      })
      .where(eq(businesses.id, greenDeltaBiz.id));
  }

  // Ensure initial Business Review exists
  if (greenDeltaBiz) {
    const existingReviews = await db
      .select()
      .from(businessReviews)
      .where(eq(businessReviews.businessId, greenDeltaBiz.id));
    if (existingReviews.length === 0) {
      await db.insert(businessReviews).values({
        businessId: greenDeltaBiz.id,
        authorUserId: steward.id,
        authorName: 'Sirajganj Agritech Cooperative',
        rating: 5,
        comment:
          'Transparent cooperative cold-chain deployment and prompt bilingual engineering support for local farmers.',
      });
    }
  }

  // 3. Check if Worlds already exist
  const existingWorlds = await db.select().from(worlds);
  let worldClimate = existingWorlds.find((w) => w.slug === 'delta-climate-resilience');
  let worldCivic = existingWorlds.find((w) => w.slug === 'civic-tech-open-commons');
  let worldCraft = existingWorlds.find((w) => w.slug === 'artisan-circular-economy');

  if (existingWorlds.length === 0) {
    const insertedWorlds = await db
      .insert(worlds)
      .values([
        {
          slug: 'delta-climate-resilience',
          name: 'Delta Climate Resilience',
          nameBn: 'বদ্বীপ জলবায়ু সহনশীলতা',
          description:
            'Coordinating solar micro-grids, flood-resilient agriculture, and clean water blueprints across delta communities.',
          category: 'Climate & Energy',
          visibility: 'PUBLIC',
          primaryLocale: 'bn',
          coverImage: '/src/assets/images/world_climate_delta_1794686312527.jpg',
          memberCount: 1420,
          createdByUserId: steward.id,
        },
        {
          slug: 'civic-tech-open-commons',
          name: 'Civic Tech & Open Commons',
          nameBn: 'নাগরিক প্রযুক্তি ও ওপেন কমনস',
          description:
            'Open-source municipal tools, multilingual public data bridges, and verifiable impact infrastructure.',
          category: 'Civic Technology',
          visibility: 'PUBLIC',
          primaryLocale: 'en',
          coverImage: '/src/assets/images/world_civic_tech_1794686312657.jpg',
          memberCount: 980,
          createdByUserId: steward.id,
        },
        {
          slug: 'artisan-circular-economy',
          name: 'Artisan & Circular Economy',
          nameBn: 'কারুশিল্প ও বৃত্তাকার অর্থনীতি',
          description:
            'Connecting rural craft cooperatives, bamboo engineering, and fair global marketplace channels.',
          category: 'Circular Economy',
          visibility: 'PUBLIC',
          primaryLocale: 'bn',
          coverImage: '/src/assets/images/world_craft_commons_1794686312395.jpg',
          memberCount: 745,
          createdByUserId: steward.id,
        },
      ])
      .returning();
    worldClimate = insertedWorlds[0];
    worldCivic = insertedWorlds[1];
    worldCraft = insertedWorlds[2];
  }

  // 4. Clean up any legacy mixed IDEA_PITCH post in normal feed if present from prior version
  const allPosts = await db.select().from(posts);
  for (const p of allPosts) {
    if (p.postType === 'normal' && p.kind === 'IDEA_PITCH') {
      await db
        .update(posts)
        .set({
          kind: 'NORMAL',
          normalFormat: 'question',
          title: '',
          body: 'Curious how rural artisan cooperatives can partner directly with architects on sustainable interiors. What specs matter most when commissioning local bamboo craft?',
        })
        .where(eq(posts.id, p.id));
    }
  }

  // 5. Ensure starter NORMAL Feed posts exist (text, photo, poll, check-in/question)
  const normalPosts = allPosts.filter((p) => p.postType === 'normal');
  if (normalPosts.length === 0) {
    await db.insert(posts).values([
      {
        authorUserId: steward.id,
        actorType: 'BUSINESS',
        actorId: greenDeltaBiz.id,
        actorDisplayName: greenDeltaBiz.displayName,
        worldId: worldClimate?.id ?? null,
        postType: 'normal',
        normalFormat: 'photo',
        kind: 'NORMAL',
        sourceLocale: 'bn',
        body: 'সিরাজগঞ্জে মাঠে কমিউনিটি প্রকৌশলী ও কৃষক সমবায়ের সাথে সকালের পরিদর্শন শেষ হলো। সবাই মিলে কাজ করলে বড় পরিবর্তন সহজ হয়!',
        mediaUrls: ['/src/assets/images/world_climate_delta_1794686312527.jpg'],
        checkinLocation: 'Sirajganj River Hub, Bangladesh',
        feeling: 'Inspired',
        visibility: 'PUBLIC',
        reactionCounts: { like: 22, love: 9, insightful: 5, celebrate: 3 },
        endorsementCount: 39,
        commentCount: 0,
      },
      {
        authorUserId: steward.id,
        actorType: 'PERSONAL',
        actorId: 1,
        actorDisplayName: 'Arifur Rahman',
        worldId: worldCivic?.id ?? null,
        postType: 'normal',
        normalFormat: 'poll',
        kind: 'NORMAL',
        sourceLocale: 'en',
        body: 'Quick weekend community poll: Which bilingual format helps local volunteers coordinate faster in your neighborhood?',
        pollOptions: [
          { id: 'opt_1', label: 'Short Bengali voice + photo cards', votes: 18 },
          { id: 'opt_2', label: 'Interactive neighborhood check-in threads', votes: 11 },
          { id: 'opt_3', label: 'Weekly community meetup digests', votes: 7 },
        ],
        visibility: 'PUBLIC',
        reactionCounts: { like: 14, love: 2, insightful: 6, celebrate: 1 },
        endorsementCount: 23,
        commentCount: 0,
      },
      {
        authorUserId: steward.id,
        actorType: 'PERSONAL',
        actorId: 1,
        actorDisplayName: 'Arifur Rahman',
        worldId: worldCraft?.id ?? null,
        postType: 'normal',
        normalFormat: 'checkin',
        kind: 'NORMAL',
        sourceLocale: 'en',
        body: 'Spending the afternoon visiting artisan bamboo workshops and sharing tea with master weavers.',
        checkinLocation: 'Sreemangal Craft Cooperative, Sylhet',
        activityText: 'Exploring local crafts',
        sharedLinkUrl: 'https://somaj.org/worlds/artisan-circular-economy',
        sharedLinkTitle: 'Artisan & Circular Economy Commons',
        visibility: 'PUBLIC',
        reactionCounts: { like: 12, love: 5, insightful: 2, celebrate: 0 },
        endorsementCount: 19,
        commentCount: 0,
      },
    ]);
  }

  // 6. Ensure starter PROBLEM posts exist across categories (with sensitive/anonymous protection example)
  const problemPosts = allPosts.filter((p) => p.postType === 'problem');
  let seededProblemInfraId: number | null = problemPosts[0]?.id ?? null;

  if (problemPosts.length === 0) {
    const insertedProblems = await db
      .insert(posts)
      .values([
        {
          authorUserId: steward.id,
          actorType: 'PERSONAL',
          actorId: 1,
          actorDisplayName: 'Arifur Rahman',
          worldId: worldClimate?.id ?? null,
          postType: 'problem',
          normalFormat: 'status',
          kind: 'PROBLEM',
          sourceLocale: 'en',
          title: 'Severe post-harvest cooling shortage & grid outage along Sirajganj river chars',
          body: 'Farmers in off-grid river chars are losing up to 28% of perishable vegetables within 24 hours of harvest due to frequent utility outages and zero cold-storage access within 5 km.',
          problemCategory: 'misconduct_public_service',
          problemSubcategory: 'utility_outage',
          problemLocation: 'Sirajganj Sadar, Rajshahi Division',
          verificationStatus: 'COMMUNITY_VERIFIED',
          resolutionStatus: 'IN_PROGRESS',
          isSensitive: false,
          isAnonymous: false,
          visibility: 'PUBLIC',
          reactionCounts: { like: 19, love: 0, insightful: 14, celebrate: 0 },
          endorsementCount: 33,
        },
        {
          authorUserId: steward.id,
          actorType: 'PERSONAL',
          actorId: 1,
          actorDisplayName: 'Arifur Rahman',
          worldId: worldCivic?.id ?? null,
          postType: 'problem',
          normalFormat: 'status',
          kind: 'PROBLEM',
          sourceLocale: 'bn',
          title: 'মিরপুর ১০ নম্বর আন্ডারপাস ও ফুটওভার ব্রিজ সংলগ্ন রাস্তায় সন্ধ্যার পর নিরাপত্তা ঝুঁকি',
          body: 'সন্ধ্যার পর পর্যাপ্ত স্ট্রিট লাইট না থাকায় পথচারী ও শিক্ষার্থীরা নিয়মিত ছিনতাই ও হয়রানির ঝুঁকিতে পড়ছেন। সিসিটিভি সচল করা এবং আলোর ব্যবস্থা জরুরি।',
          problemCategory: 'crime_security',
          problemSubcategory: 'neighborhood_safety',
          problemLocation: 'Mirpur 10, Dhaka',
          verificationStatus: 'OFFICIAL_VERIFIED',
          resolutionStatus: 'UNDER_REVIEW',
          isSensitive: true,
          isAnonymous: true,
          visibility: 'PUBLIC',
          reactionCounts: { like: 31, love: 0, insightful: 18, celebrate: 0 },
          endorsementCount: 49,
        },
        {
          authorUserId: steward.id,
          actorType: 'PERSONAL',
          actorId: 1,
          actorDisplayName: 'Arifur Rahman',
          worldId: worldCivic?.id ?? null,
          postType: 'problem',
          normalFormat: 'status',
          kind: 'PROBLEM',
          sourceLocale: 'en',
          title: 'Flood drainage blockage causing recurrent waterlogging near school corridor',
          body: 'Blocked storm drains along the eastern ward road leave ankle-deep water after 30 minutes of rain, disrupting school commutes and damaging ground-floor clinics.',
          problemCategory: 'accidents_disasters',
          problemSubcategory: 'flood_waterlogging',
          problemLocation: 'Sylhet Ward 14, Sylhet',
          verificationStatus: 'COMMUNITY_VERIFIED',
          resolutionStatus: 'REPORTED',
          isSensitive: false,
          isAnonymous: false,
          visibility: 'PUBLIC',
          reactionCounts: { like: 11, love: 0, insightful: 9, celebrate: 0 },
          endorsementCount: 20,
        },
      ])
      .returning();
    seededProblemInfraId = insertedProblems[0]?.id ?? null;
  }

  // 7. Ensure Ideas (Idea-to-Impact Engine) & Idea Posts exist and are linked
  const existingIdeas = await db.select().from(ideas);
  let ideaColdStorage = existingIdeas[0];
  let ideaFloodMesh = existingIdeas[1];

  if (existingIdeas.length === 0) {
    const insertedIdeas = await db
      .insert(ideas)
      .values([
        {
          creatorUserId: steward.id,
          actorType: 'BUSINESS',
          actorId: greenDeltaBiz.id,
          actorDisplayName: greenDeltaBiz.displayName,
          worldId: worldClimate?.id ?? null,
          category: 'environment_lifestyle_future',
          linkedProblemPostId: seededProblemInfraId,
          title: 'সৌরশক্তি চালিত গ্রামীণ হিমাগার হাব (Solar Micro-Cold-Storage Hubs)',
          problemStatement:
            'Post-harvest vegetable spoilage exceeds 28% in off-grid river chars due to lack of affordable cooling within 5km of farms.',
          proposedSolution:
            'Deploy modular 3kW solar phase-change cold rooms managed by local women cooperatives with pay-per-crate usage.',
          targetImpact: 'Reduce post-harvest spoilage by 60% for 450 smallholder households in 12 months.',
          stage: 'EXECUTION',
          validationVotes: 84,
          sourceLocale: 'bn',
        },
        {
          creatorUserId: steward.id,
          actorType: 'PROFESSIONAL',
          actorId: stewardPro?.id ?? 1,
          actorDisplayName: 'Arifur Rahman · Systems Architect',
          worldId: worldCivic?.id ?? null,
          category: 'innovation_technology',
          linkedProblemPostId: null,
          title: 'Bilingual Open Flood-Alert & Shelter Routing Mesh',
          problemStatement:
            'Early river-gauge warnings rarely reach coastal families in plain Bengali dialects paired with accessible shelter routing.',
          proposedSolution:
            'Community-maintained telemetry feed translating hydrology alerts into verified Bengali/English voice & SMS action cards.',
          targetImpact: 'Deliver actionable alerts under 4 minutes to 15,000 delta residents before peak surge.',
          stage: 'VALIDATION',
          validationVotes: 46,
          sourceLocale: 'en',
        },
      ])
      .returning();
    ideaColdStorage = insertedIdeas[0];
    ideaFloodMesh = insertedIdeas[1];
  } else if (seededProblemInfraId && !ideaColdStorage.linkedProblemPostId) {
    await db
      .update(ideas)
      .set({
        category: 'environment_lifestyle_future',
        linkedProblemPostId: seededProblemInfraId,
      })
      .where(eq(ideas.id, ideaColdStorage.id));
  }

  // Ensure Idea Posts exist in posts table (post_type = 'idea')
  const ideaPosts = allPosts.filter((p) => p.postType === 'idea');
  if (ideaPosts.length === 0 && ideaColdStorage && ideaFloodMesh) {
    const insertedIdeaPosts = await db
      .insert(posts)
      .values([
        {
          authorUserId: steward.id,
          actorType: ideaColdStorage.actorType,
          actorId: ideaColdStorage.actorId,
          actorDisplayName: ideaColdStorage.actorDisplayName,
          worldId: ideaColdStorage.worldId,
          postType: 'idea',
          normalFormat: 'status',
          kind: 'IDEA',
          sourceLocale: ideaColdStorage.sourceLocale,
          title: ideaColdStorage.title,
          body: ideaColdStorage.proposedSolution,
          ideaCategory: ideaColdStorage.category || 'environment_lifestyle_future',
          linkedProblemPostId: seededProblemInfraId,
          linkedIdeaEngineId: ideaColdStorage.id,
          visibility: 'PUBLIC',
          reactionCounts: { like: 26, love: 8, insightful: 31, celebrate: 19 },
          endorsementCount: 84,
        },
        {
          authorUserId: steward.id,
          actorType: ideaFloodMesh.actorType,
          actorId: ideaFloodMesh.actorId,
          actorDisplayName: ideaFloodMesh.actorDisplayName,
          worldId: ideaFloodMesh.worldId,
          postType: 'idea',
          normalFormat: 'status',
          kind: 'IDEA',
          sourceLocale: ideaFloodMesh.sourceLocale,
          title: ideaFloodMesh.title,
          body: ideaFloodMesh.proposedSolution,
          ideaCategory: ideaFloodMesh.category || 'innovation_technology',
          linkedProblemPostId: null,
          linkedIdeaEngineId: ideaFloodMesh.id,
          visibility: 'PUBLIC',
          reactionCounts: { like: 15, love: 4, insightful: 21, celebrate: 6 },
          endorsementCount: 46,
        },
      ])
      .returning();

    await db.insert(ideaCollaborationRequests).values({
      ideaId: ideaFloodMesh.id,
      ideaPostId: insertedIdeaPosts[1]?.id ?? null,
      requesterUserId: steward.id,
      actorType: 'BUSINESS',
      actorId: greenDeltaBiz.id,
      actorDisplayName: greenDeltaBiz.displayName,
      roleOffered: 'Field Hydrology & SMS Gateway Partner',
      message: 'We can pilot solar-backed LoRa/SMS relay nodes at 4 river stations.',
      status: 'ACCEPTED',
    });
  }

  // 8. Ensure Collaborative Project + Milestones exist
  const existingProjects = await db.select().from(projects);
  if (existingProjects.length === 0 && ideaColdStorage) {
    const [projectSolar] = await db
      .insert(projects)
      .values({
        ideaId: ideaColdStorage.id,
        leadUserId: steward.id,
        actorType: 'BUSINESS',
        actorId: greenDeltaBiz.id,
        actorDisplayName: greenDeltaBiz.displayName,
        worldId: worldClimate?.id ?? null,
        title: 'Sirajganj Solar Cold-Chain Pilot (Phase 1)',
        scope:
          'Fabricate, install, and commission two modular solar cold-storage units with IoT temperature telemetry and cooperative training.',
        status: 'ACTIVE',
        neededSkills: ['Solar Engineering', 'IoT Telemetry', 'Cooperative Finance'],
      })
      .returning();

    await db
      .update(ideas)
      .set({ convertedProjectId: projectSolar.id })
      .where(eq(ideas.id, ideaColdStorage.id));

    await db.insert(projectMilestones).values([
      {
        projectId: projectSolar.id,
        title: 'Thermal Load & Battery Sizing Blueprint',
        deliverableSpec: 'Verified CAD layout + 72-hour autonomy battery bill of materials.',
        status: 'APPROVED',
        assigneeUserId: steward.id,
        assigneeName: 'Arifur Rahman',
        dueDate: '2026-11-30',
        approvedByUserId: steward.id,
        approvedAt: new Date(),
      },
      {
        projectId: projectSolar.id,
        title: 'Cooperative Pricing & Crate Ledger Setup',
        deliverableSpec: 'Transparent Bengali/English tariff sheet and farmer onboarding guide.',
        status: 'IN_REVIEW',
        assigneeUserId: steward.id,
        assigneeName: 'GreenDelta Ops',
        dueDate: '2026-12-12',
      },
      {
        projectId: projectSolar.id,
        title: 'Field Commissioning & Operator Training',
        deliverableSpec: 'On-site installation sign-off + 12 trained local technicians.',
        status: 'OPEN',
        assigneeName: 'Open Role · Field Engineer',
        dueDate: '2026-12-28',
      },
    ]);

    await db.insert(contributionLedger).values([
      {
        recipientUserId: steward.id,
        recipientName: 'Arifur Rahman',
        sourceType: 'PROJECT_MILESTONE',
        sourceId: projectSolar.id,
        issuerName: greenDeltaBiz.displayName,
        hoursOrUnits: 24,
        summary: 'Completed Thermal Load & Battery Sizing Blueprint for Sirajganj Solar Cold-Chain Pilot.',
        verificationCode: 'SOMAJ-POC-2026-8841',
      },
    ]);

    await db.insert(courses).values([
      {
        instructorUserId: steward.id,
        actorType: 'BUSINESS',
        actorId: greenDeltaBiz.id,
        actorName: greenDeltaBiz.displayName,
        title: 'Designing Off-Grid Solar Cold-Chain Systems for Rural Hubs',
        skillTag: 'Solar Engineering',
        level: 'Intermediate',
        durationHours: 6,
        enrolledCount: 128,
        locale: 'en',
      },
      {
        instructorUserId: steward.id,
        actorType: 'PROFESSIONAL',
        actorId: stewardPro?.id ?? 1,
        actorName: 'Arifur Rahman · Systems Architect',
        title: 'বাংলা ও ইংরেজিতে দ্বিভাষিক নাগরিক প্ল্যাটফর্ম ডিজাইন (WCAG 2.2 AA)',
        skillTag: 'Accessible Design',
        level: 'Foundation',
        durationHours: 4,
        enrolledCount: 214,
        locale: 'bn',
      },
    ]);

    await db.insert(marketplaceListings).values([
      {
        sellerUserId: steward.id,
        actorType: 'BUSINESS',
        actorId: greenDeltaBiz.id,
        sellerName: greenDeltaBiz.displayName,
        listingType: 'SERVICE',
        category: 'SERVICES',
        condition: 'SERVICE',
        title: 'Community Solar Micro-Grid Feasibility Audit',
        description:
          'Complete site load analysis, shade mapping, and cooperative financial sustainability model delivered in 10 days.',
        priceUsd: 450,
        priceBdt: 49500,
        location: 'Sirajganj · Remote BD',
        imageUrl: '/src/assets/images/marketplace_solar_kit_1794927346180.jpg',
        mediaUrls: ['/src/assets/images/marketplace_solar_kit_1794927346180.jpg'],
        impactTag: '100% Reinvested in Rural Hubs',
      },
      {
        sellerUserId: steward.id,
        actorType: 'PROFESSIONAL',
        actorId: stewardPro?.id ?? 1,
        sellerName: 'Arifur Rahman · Systems Architect',
        listingType: 'BOUNTY',
        category: 'DIGITAL',
        condition: 'SERVICE',
        title: 'Bengali-English Agricultural Glossary Dataset Verification',
        description:
          'Open ecosystem bounty for verifying 400 regional crop and storage terms for SOMAJ Language Bridge.',
        priceUsd: 180,
        priceBdt: 19800,
        location: 'Dhaka · Remote',
        imageUrl: '/src/assets/images/marketplace_laptop_desk_1794927345005.jpg',
        mediaUrls: ['/src/assets/images/marketplace_laptop_desk_1794927345005.jpg'],
        impactTag: 'Open Commons Bounty',
      },
      {
        sellerUserId: steward.id,
        actorType: 'BUSINESS',
        actorId: greenDeltaBiz.id,
        sellerName: greenDeltaBiz.displayName,
        listingType: 'GOODS',
        category: 'HOME',
        condition: 'NEW',
        title: 'Handcrafted Bengal Terracotta & Bamboo Tableware Set',
        description:
          'Kiln-fired organic terracotta bowls, stoneware vases, and handwoven Sylhet cane storage basket crafted by rural artisan cooperatives.',
        priceUsd: 35,
        priceBdt: 3850,
        location: 'Banani, Dhaka',
        imageUrl: '/src/assets/images/marketplace_ceramic_craft_1794927345481.jpg',
        mediaUrls: ['/src/assets/images/marketplace_ceramic_craft_1794927345481.jpg'],
        impactTag: 'Artisan Fair Trade',
        isPromoted: true,
        promotedUntil: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
      },
      {
        sellerUserId: steward.id,
        actorType: 'PERSONAL',
        actorId: 1,
        sellerName: 'Arifur Rahman',
        listingType: 'GOODS',
        category: 'VEHICLES',
        condition: 'NEW',
        title: 'Urban Matte Teal Commuter Electric Bike (65km Range)',
        description:
          'Belt-drive commuter e-bike with removable 48V lithium battery, hydraulic disc brakes, integrated LED lights, and rear cargo rack.',
        priceUsd: 620,
        priceBdt: 68000,
        location: 'Uttara, Dhaka',
        imageUrl: '/src/assets/images/marketplace_ebike_commute_1794927345602.jpg',
        mediaUrls: ['/src/assets/images/marketplace_ebike_commute_1794927345602.jpg'],
        impactTag: 'Clean Mobility',
      },
    ]);

    await db.insert(volunteerOpportunities).values([
      {
        hostBusinessId: greenDeltaBiz.id,
        hostName: greenDeltaBiz.displayName,
        title: 'Translate Farmer Cooling Guides into Regional Bengali',
        location: 'Remote / Global',
        isRemote: true,
        hoursCredit: 5,
        requiredSkill: 'Bilingual Writing',
        spotsTotal: 15,
        spotsFilled: 6,
        startsAt: '2026-11-22',
      },
      {
        hostBusinessId: greenDeltaBiz.id,
        hostName: greenDeltaBiz.displayName,
        title: 'Field Solar Array Wiring & Safety Inspection Workshop',
        location: 'Sirajganj River Hub, BD',
        isRemote: false,
        hoursCredit: 8,
        requiredSkill: 'Solar Engineering',
        spotsTotal: 12,
        spotsFilled: 9,
        startsAt: '2026-12-05',
      },
    ]);

    const [conv] = await db
      .insert(conversations)
      .values({
        kind: 'PROJECT',
        title: 'Sirajganj Solar Cold-Chain — Core Builders',
        isGroup: true,
        createdByUserId: steward.id,
        businessId: greenDeltaBiz.id,
        projectId: projectSolar.id,
        lastMessagePreview: 'কৃষকদের জন্য সহজ বাংলা নির্দেশিকা তৈরি করা হচ্ছে। যে কেউ অনুবাদ ও পর্যালোচনায় সাহায্য করতে পারেন।',
      })
      .returning();

    await db.insert(messages).values([
      {
        conversationId: conv.id,
        senderUserId: steward.id,
        senderActorType: 'PERSONAL',
        senderName: 'Arifur Rahman',
        sourceLocale: 'en',
        messageType: 'TEXT',
        body: 'Welcome to the Sirajganj Cold-Chain build channel! Thermal blueprints are approved — drop questions on Milestone 2 or 3 here.',
      },
      {
        conversationId: conv.id,
        senderUserId: steward.id,
        senderActorType: 'PERSONAL',
        senderName: 'Arifur Rahman',
        sourceLocale: 'bn',
        messageType: 'TEXT',
        body: 'কৃষকদের জন্য সহজ বাংলা নির্দেশিকা তৈরি করা হচ্ছে। যে কেউ অনুবাদ ও পর্যালোচনায় সাহায্য করতে পারেন।',
      },
    ]);
  }

  // 9. Ensure additional Messenger community profiles, presence, and sample 1:1 / group conversations
  const [nadia] = await db
    .insert(users)
    .values({
      uid: 'somaj-member-nadia',
      email: 'nadia@somaj.org',
      displayName: 'Nadia Sultana',
      preferredLocale: 'bn',
      platformRole: 'MEMBER',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { displayName: 'Nadia Sultana' },
    })
    .returning();

  await db
    .insert(personalProfiles)
    .values({
      userId: nadia.id,
      handle: 'nadia-civic',
      displayName: 'Nadia Sultana',
      avatarUrl: '/src/assets/images/world_civic_tech_1794686312657.jpg',
      bio: 'Municipal accessibility researcher and bilingual community organizer.',
      location: 'Sylhet, Bangladesh',
      workplace: 'Civic Tech & Open Commons',
      verified: true,
    })
    .onConflictDoNothing();

  const [tariq] = await db
    .insert(users)
    .values({
      uid: 'somaj-member-tariq',
      email: 'tariq@somaj.org',
      displayName: 'Tariq Hasan',
      preferredLocale: 'en',
      platformRole: 'MEMBER',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { displayName: 'Tariq Hasan' },
    })
    .returning();

  await db
    .insert(personalProfiles)
    .values({
      userId: tariq.id,
      handle: 'tariq-solar',
      displayName: 'Tariq Hasan',
      avatarUrl: '/src/assets/images/world_craft_commons_1794686312395.jpg',
      bio: 'Field micro-grid engineer collaborating across riverine delta cooperatives.',
      location: 'Rajshahi, Bangladesh',
      workplace: 'Delta Field Engineers',
      verified: false,
    })
    .onConflictDoNothing();

  // Seed presence rows for steward, Nadia, Tariq
  for (const [uId, online] of [
    [steward.id, true],
    [nadia.id, true],
    [tariq.id, false],
  ] as const) {
    await db
      .insert(userPresence)
      .values({
        userId: uId,
        isOnline: online,
        lastActiveAt: new Date(Date.now() - (online ? 0 : 18 * 60 * 1000)),
        messagingPrivacy: 'EVERYONE',
      })
      .onConflictDoNothing();
  }

  // Ensure connection between steward & Nadia (accepted)
  await db
    .insert(userConnections)
    .values({
      requesterUserId: steward.id,
      addresseeUserId: nadia.id,
      status: 'ACCEPTED',
    })
    .onConflictDoNothing();

  // Ensure all existing conversations have conversation_members for steward & Nadia/Tariq where missing
  const allConvs = await db.select().from(conversations);
  for (const conv of allConvs) {
    const existingMem = await db
      .select()
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, conv.id));
    if (existingMem.length === 0) {
      await db
        .insert(conversationMembers)
        .values([
          { conversationId: conv.id, userId: steward.id, role: 'ADMIN' },
          { conversationId: conv.id, userId: nadia.id, role: 'MEMBER' },
          { conversationId: conv.id, userId: tariq.id, role: 'MEMBER' },
        ])
        .onConflictDoNothing();

      await db
        .update(conversations)
        .set({
          isGroup: true,
          createdByUserId: steward.id,
          lastMessagePreview: 'কৃষকদের জন্য সহজ বাংলা নির্দেশিকা তৈরি করা হচ্ছে।',
        })
        .where(eq(conversations.id, conv.id));
    }
  }

  // Ensure at least one seeded direct conversation between steward and Nadia
  if (allConvs.length <= 1) {
    const [dmConv] = await db
      .insert(conversations)
      .values({
        kind: 'DIRECT',
        title: '',
        isGroup: false,
        createdByUserId: nadia.id,
        lastMessageAt: new Date(),
        lastMessagePreview: 'সৌর হিমাগারের বাংলা ম্যানুয়াল ড্রাফট শেয়ার করেছি — সময় পেলে দেখবেন!',
      })
      .returning();

    await db.insert(conversationMembers).values([
      { conversationId: dmConv.id, userId: steward.id, role: 'MEMBER' },
      { conversationId: dmConv.id, userId: nadia.id, role: 'MEMBER' },
    ]);

    const [dmMsg] = await db
      .insert(messages)
      .values({
        conversationId: dmConv.id,
        senderUserId: nadia.id,
        senderActorType: 'PERSONAL',
        senderName: 'Nadia Sultana',
        sourceLocale: 'bn',
        messageType: 'TEXT',
        body: 'সৌর হিমাগারের বাংলা ম্যানুয়াল ড্রাফট শেয়ার করেছি — সময় পেলে দেখবেন!',
      })
      .returning();

    await db
      .insert(messageReceipts)
      .values({
        messageId: dmMsg.id,
        userId: steward.id,
        status: 'DELIVERED',
      })
      .onConflictDoNothing();

    await db
      .insert(messageReactions)
      .values({
        messageId: dmMsg.id,
        userId: steward.id,
        emoji: '👍',
      })
      .onConflictDoNothing();
  }

  // 10. Ensure seeded Community admin memberships and starter Pages exist
  for (const w of [worldClimate, worldCivic, worldCraft]) {
    if (w) {
      await db
        .insert(worldMembers)
        .values({ worldId: w.id, userId: steward.id, role: 'ADMIN' })
        .onConflictDoNothing();
    }
  }

  const existingPages = await db.select().from(pages);
  if (existingPages.length === 0) {
    const insertedPages = await db
      .insert(pages)
      .values([
        {
          ownerUserId: steward.id,
          slug: 'greendelta-solar',
          name: 'GreenDelta Solar Initiative',
          category: 'Climate & Clean Energy',
          description:
            'Deploying cooperative solar cold-chain hubs and rural micro-grid engineering blueprints across riverine Bangladesh.',
          avatarUrl: '/src/assets/images/world_climate_delta_1794686312527.jpg',
          coverUrl: '/src/assets/images/profile_cover_delta_1794694177945.jpg',
          website: 'https://somaj.org/page/greendelta-solar',
          location: 'Dhaka & Sirajganj, Bangladesh',
          contactEmail: 'hello@greendelta.somaj.org',
          verified: true,
          followerCount: 842,
        },
        {
          ownerUserId: nadia.id,
          slug: 'dhaka-civic-lab',
          name: 'Dhaka Open Civic Lab',
          category: 'Civic Technology & Media',
          description:
            'Open municipal accessibility maps, bilingual public guides, and neighborhood civic transparency tools.',
          avatarUrl: '/src/assets/images/world_civic_tech_1794686312657.jpg',
          coverUrl: '/src/assets/images/world_civic_tech_1794686312657.jpg',
          website: 'https://somaj.org/page/dhaka-civic-lab',
          location: 'Dhaka & Sylhet, Bangladesh',
          contactEmail: 'civic@somaj.org',
          verified: true,
          followerCount: 519,
        },
      ])
      .returning();

    if (insertedPages[0]) {
      await db
        .insert(pageFollows)
        .values({ pageId: insertedPages[0].id, userId: nadia.id })
        .onConflictDoNothing();
    }
    if (insertedPages[1]) {
      await db
        .insert(pageFollows)
        .values({ pageId: insertedPages[1].id, userId: steward.id })
        .onConflictDoNothing();
    }
  }

  // 11. Seed starter Facebook-style Reels showcase
  const existingReels = await db.select().from(reels).limit(1);
  if (existingReels.length === 0) {
    const insertedReels = await db
      .insert(reels)
      .values([
        {
          authorUserId: steward.id,
          actorType: 'PERSONAL',
          actorId: 1,
          actorDisplayName: 'Arifur Rahman',
          caption: 'পুরান ঢাকার সন্ধ্যার স্ট্রিট ফুড ও গরম ফুচকার স্বাদ! 🌶️🔥 সন্ধ্যা নামলেই এই গলিগুলো প্রাণ ফিরে পায়। #DhakaFood #ReelsBD #StreetFood',
          hashtags: ['#DhakaFood', '#ReelsBD', '#StreetFood'],
          category: 'Food',
          audioTrack: 'Dhaka Evening Vibes · Original Audio',
          mediaType: 'VIDEO',
          videoUrl: '/reels/dhaka_street_food.mp4',
          thumbnailUrl: '/src/assets/images/dhaka_street_food_1794933618972.jpg',
          durationSec: 10,
          visibility: 'PUBLIC',
          reactionCounts: { like: 1240, love: 480, care: 62, haha: 18, wow: 135, sad: 0, angry: 0 },
          commentCount: 2,
          shareCount: 94,
          viewCount: 18420,
          isPromoted: false,
          createdAt: new Date(Date.now() - 4 * 60 * 60 * 1000),
        },
        {
          authorUserId: nadia.id,
          actorType: 'PERSONAL',
          actorId: 1,
          actorDisplayName: 'Nadia Sultana',
          caption: 'পদ্মার বুকে সূর্যাস্ত ও মাঝির শান্ত নৌকা ভ্রমণ 🌅⛵ ব্যস্ত শহরের কোলাহল ভুলে কিছুক্ষণ প্রকৃতির সাথে। #PadmaRiver #Bangladesh #GoldenHour',
          hashtags: ['#PadmaRiver', '#Bangladesh', '#GoldenHour'],
          category: 'Travel',
          audioTrack: 'Padma Golden Hour · Ambient Flute',
          mediaType: 'VIDEO',
          videoUrl: '/reels/river_sunset_boat.mp4',
          thumbnailUrl: '/src/assets/images/river_sunset_boat_1794933618642.jpg',
          durationSec: 10,
          visibility: 'PUBLIC',
          reactionCounts: { like: 1890, love: 820, care: 110, haha: 5, wow: 310, sad: 0, angry: 0 },
          commentCount: 2,
          shareCount: 142,
          viewCount: 24950,
          isPromoted: true,
          createdAt: new Date(Date.now() - 9 * 60 * 60 * 1000),
        },
        {
          authorUserId: steward.id,
          actorType: 'PERSONAL',
          actorId: 1,
          actorDisplayName: 'Arifur Rahman',
          caption: 'রাত ২টায় ঢাকার আকাশ দেখে কোডিং ও এক কাপ গরম চা ☕💻 নতুন ফিচার বিল্ডিং টাইম! #DevLife #DhakaTech #BuilderBD',
          hashtags: ['#DevLife', '#DhakaTech', '#BuilderBD'],
          category: 'Tech',
          audioTrack: 'Lo-Fi Dhaka Rain · Late Night Beats',
          mediaType: 'VIDEO',
          videoUrl: '/reels/desk_coding_night.mp4',
          thumbnailUrl: '/src/assets/images/desk_coding_night_1794933619199.jpg',
          durationSec: 10,
          visibility: 'PUBLIC',
          reactionCounts: { like: 760, love: 215, care: 38, haha: 29, wow: 44, sad: 0, angry: 0 },
          commentCount: 1,
          shareCount: 51,
          viewCount: 11340,
          isPromoted: false,
          createdAt: new Date(Date.now() - 14 * 60 * 60 * 1000),
        },
        {
          authorUserId: tariq.id,
          actorType: 'PERSONAL',
          actorId: 1,
          actorDisplayName: 'Tariq Hasan',
          caption: 'বাংলার ঐতিহ্যবাহী মৃৎশিল্প: চাকতি ঘুরিয়ে হাতে তৈরি মাটির হাঁড়ি 🏺✨ গ্রামীণ কারিগরদের অসাধারণ দক্ষতা। #BanglaCraft #Heritage #Pottery',
          hashtags: ['#BanglaCraft', '#Heritage', '#Pottery'],
          category: 'Craft',
          audioTrack: 'Bangla Folk Acoustic · Instrumental',
          mediaType: 'VIDEO',
          videoUrl: '/reels/artisan_pottery_wheel.mp4',
          thumbnailUrl: '/src/assets/images/artisan_pottery_wheel_1794933619379.jpg',
          durationSec: 10,
          visibility: 'PUBLIC',
          reactionCounts: { like: 640, love: 290, care: 54, haha: 4, wow: 112, sad: 0, angry: 0 },
          commentCount: 1,
          shareCount: 68,
          viewCount: 9850,
          isPromoted: false,
          createdAt: new Date(Date.now() - 22 * 60 * 60 * 1000),
        },
      ])
      .returning();

    if (insertedReels[0] && insertedReels[1] && insertedReels[2] && insertedReels[3]) {
      await db.insert(reelComments).values([
        {
          reelId: insertedReels[0].id,
          authorUserId: nadia.id,
          actorType: 'PERSONAL',
          actorId: 1,
          authorDisplayName: 'Nadia Sultana',
          body: 'পুরান ঢাকার ফুচকার তুলনা হয় না! লোকেশনটা কোন গলিতে ছিল?',
        },
        {
          reelId: insertedReels[0].id,
          authorUserId: tariq.id,
          actorType: 'PERSONAL',
          actorId: 1,
          authorDisplayName: 'Tariq Hasan',
          body: 'দেখেই খেতে ইচ্ছে করছে 🔥',
        },
        {
          reelId: insertedReels[1].id,
          authorUserId: steward.id,
          actorType: 'PERSONAL',
          actorId: 1,
          authorDisplayName: 'Arifur Rahman',
          body: 'কী অসাধারণ গোল্ডেন আওয়ার শট! পদ্মার এই দৃশ্য সবসময় মন ভালো করে দেয়।',
        },
        {
          reelId: insertedReels[1].id,
          authorUserId: tariq.id,
          actorType: 'PERSONAL',
          actorId: 1,
          authorDisplayName: 'Tariq Hasan',
          body: 'নদীর বাতাস আর সূর্যাস্ত — দারুণ রিল হয়েছে ❤️',
        },
        {
          reelId: insertedReels[2].id,
          authorUserId: nadia.id,
          actorType: 'PERSONAL',
          actorId: 1,
          authorDisplayName: 'Nadia Sultana',
          body: 'রাত জেগে কোডিং + চা — সেরা কম্বিনেশন!',
        },
        {
          reelId: insertedReels[3].id,
          authorUserId: steward.id,
          actorType: 'PERSONAL',
          actorId: 1,
          authorDisplayName: 'Arifur Rahman',
          body: 'আমাদের গ্রামীণ কারুশিল্পীদের কাজ বিশ্বমানের 👏',
        },
      ]);
    }
  }

  // 12. Seed starter Facebook-style Stories showcase (Photo, Video & Text Stories)
  const existingStories = await db.select().from(stories).limit(1);
  if (existingStories.length === 0) {
    const nowMs = Date.now();
    const insertedStories = await db
      .insert(stories)
      .values([
        {
          authorUserId: nadia.id,
          storyType: 'PHOTO',
          caption: 'Sylhet tea hills morning light before civic workshop',
          textOverlay: 'সিলেটের সকালের রোদ আর নাগরিক কর্মশালা ☕🌿',
          textColor: '#FFFFFF',
          backgroundStyle: 'linear-gradient(135deg, #102A43 0%, #12B8A6 100%)',
          stickers: [{ id: 'stk-1', emoji: '🌿', x: 78, y: 22 }],
          audioTrack: 'Sylhet Morning Breeze · Acoustic',
          durationSec: 6,
          audienceType: 'PUBLIC',
          archiveEnabled: true,
          status: 'ACTIVE',
          createdAt: new Date(nowMs - 2 * 60 * 60 * 1000),
          expiresAt: new Date(nowMs + 22 * 60 * 60 * 1000),
        },
        {
          authorUserId: nadia.id,
          storyType: 'TEXT',
          caption: 'Weekly open design meetup today at 5 PM',
          textOverlay: 'আজ বিকেল ৫টায় ঢাকা ওপেন সিভিক ল্যাবে উন্মুক্ত ডিজাইন আড্ডা। সবাই আমন্ত্রিত!',
          textColor: '#FFFFFF',
          backgroundStyle: 'linear-gradient(135deg, #102A43 0%, #2563EB 55%, #12B8A6 100%)',
          stickers: [{ id: 'stk-2', emoji: '✨', x: 50, y: 18 }],
          audioTrack: '',
          durationSec: 5,
          audienceType: 'PUBLIC',
          archiveEnabled: true,
          status: 'ACTIVE',
          createdAt: new Date(nowMs - 1 * 60 * 60 * 1000),
          expiresAt: new Date(nowMs + 23 * 60 * 60 * 1000),
        },
        {
          authorUserId: steward.id,
          storyType: 'VIDEO',
          caption: 'Padma river golden hour ferry crossing',
          textOverlay: 'পদ্মায় সূর্যাস্ত 🌅⛵',
          textColor: '#FFFFFF',
          backgroundStyle: 'linear-gradient(135deg, #0F172A 0%, #2563EB 100%)',
          stickers: [],
          audioTrack: 'Padma Golden Hour · Ambient Flute',
          durationSec: 10,
          audienceType: 'PUBLIC',
          archiveEnabled: true,
          status: 'ACTIVE',
          createdAt: new Date(nowMs - 3 * 60 * 60 * 1000),
          expiresAt: new Date(nowMs + 21 * 60 * 60 * 1000),
        },
        {
          authorUserId: tariq.id,
          storyType: 'PHOTO',
          caption: 'Traditional Bengal pottery wheel craft session',
          textOverlay: 'বাংলার মাটির শিল্প 🏺',
          textColor: '#FFFFFF',
          backgroundStyle: 'linear-gradient(135deg, #7C2D12 0%, #D97706 100%)',
          stickers: [{ id: 'stk-3', emoji: '🏺', x: 24, y: 24 }],
          audioTrack: 'Bangla Folk Acoustic',
          durationSec: 5,
          audienceType: 'PUBLIC',
          archiveEnabled: true,
          status: 'ACTIVE',
          createdAt: new Date(nowMs - 5 * 60 * 60 * 1000),
          expiresAt: new Date(nowMs + 19 * 60 * 60 * 1000),
        },
      ])
      .returning();

    const [nadiaPhoto, , stewardVideo, tariqPhoto] = insertedStories;
    const mediaSeeds: Array<typeof storyMedia.$inferInsert> = [];
    if (nadiaPhoto) {
      mediaSeeds.push({
        storyId: nadiaPhoto.id,
        mediaType: 'IMAGE',
        storageKey: 'seed-nadia-photo.jpg',
        url: '/src/assets/images/world_civic_tech_1794686312657.jpg',
        thumbnailUrl: '/src/assets/images/world_civic_tech_1794686312657.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 120000,
        durationSec: 0,
      });
    }
    if (stewardVideo) {
      mediaSeeds.push({
        storyId: stewardVideo.id,
        mediaType: 'VIDEO',
        storageKey: 'seed-steward-video.mp4',
        url: '/reels/river_sunset_boat.mp4',
        thumbnailUrl: '/src/assets/images/river_sunset_boat_1794933618642.jpg',
        mimeType: 'video/mp4',
        sizeBytes: 980000,
        durationSec: 10,
      });
    }
    if (tariqPhoto) {
      mediaSeeds.push({
        storyId: tariqPhoto.id,
        mediaType: 'IMAGE',
        storageKey: 'seed-tariq-photo.jpg',
        url: '/src/assets/images/artisan_pottery_wheel_1794933619379.jpg',
        thumbnailUrl: '/src/assets/images/artisan_pottery_wheel_1794933619379.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 145000,
        durationSec: 0,
      });
    }
    if (mediaSeeds.length > 0) {
      await db.insert(storyMedia).values(mediaSeeds);
    }

    if (nadiaPhoto && stewardVideo) {
      await db
        .insert(storyViews)
        .values([
          { storyId: nadiaPhoto.id, viewerUserId: tariq.id },
          { storyId: stewardVideo.id, viewerUserId: nadia.id },
        ])
        .onConflictDoNothing();
      await db
        .insert(storyReactions)
        .values([
          { storyId: nadiaPhoto.id, userId: tariq.id, reactionType: 'love' },
          { storyId: stewardVideo.id, userId: nadia.id, reactionType: 'like' },
        ])
        .onConflictDoNothing();
    }
  }
}


