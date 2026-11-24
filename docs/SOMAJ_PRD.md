# SOMAJ (সমাজ) — Product Requirements Document, Architecture & Sitemap

**Brand Tagline:** *"Ideas Into Impact."*
**Category:** Global Social Technology Platform (Social Operating Ecosystem)
**Primary Languages:** English (`en`) & Bengali (`bn` / বাংলা) via Global Language Bridge

---

## 1. Executive Mission & Product Architecture

SOMAJ is an integrated Social Operating Ecosystem that connects people, living identities, communities, structured civic/social Problem reporting, Idea generation, collaborative milestone execution, marketplace exchange, volunteering, and verifiable Proof of Contribution.

### Final Content Separation Decision (Three Strictly Separated Destinations)

SOMAJ enforces **strict server-side separation** across three dedicated content destinations backed by a unified post identity table (`posts.post_type IN ('normal', 'problem', 'idea')`):

1. **FEED (`সাধারণ পোস্ট` — `post_type = 'normal'`)**
   - Displays ONLY normal social posts: text/status updates, single & multi-photo posts, video posts, interactive polls, community questions, feelings & activities, location check-ins, and shared links.
   - Never renders Problem reports or Idea pitches inside the default normal Feed.

2. **PROBLEMS (`সমস্যা` — `post_type = 'problem'`)**
   - Displays ONLY Problem-type posts across five canonical categories and 25 subcategories:
     1. **Crime & Security** (Theft/Robbery, Cybercrime, Local Threat, Suspicious Activity, Drug/Illegal Trade)
     2. **Accidents & Disasters** (Road Accident, Fire, Flood/Waterlogging, Building/Utility Hazard, Medical Emergency)
     3. **Social Issues & Harassment** (Bullying/Harassment, Domestic/Workplace Abuse, Fraud/Scam, Child/Women Safety, Discrimination)
     4. **Misconduct & Public Service Issues** (Bribery/Corruption, Neglect of Duty, Utility/Water/Power Outage, Road/Civic Neglect, Health/Education Malpractice)
     5. **Humanitarian & Other Issues** (Missing Person, Blood/Food Emergency, Shelter Crisis, Animal Welfare, Uncategorized Local Issue)
   - Supports server-side filtering by category, subcategory, location, verification status (`UNVERIFIED`, `COMMUNITY_VERIFIED`, `OFFICIAL_VERIFIED`), and resolution status (`REPORTED`, `UNDER_REVIEW`, `IN_PROGRESS`, `RESOLVED`).
   - Enforces **protected reporter identity**: when `is_anonymous = true`, `authorUserId`, `actorId`, and `actorDisplayName` (`"Protected Reporter"`) are stripped server-side for non-authors before serialization or WebSocket broadcast.
   - Enforces **sensitive report guard**: when `is_sensitive = true`, details/media are concealed behind an explicit viewer consent gate.

3. **IDEAS (`আইডিয়া` — `post_type = 'idea'`)**
   - Displays ONLY Idea-type posts integrated with the 6-stage **Idea-to-Impact Engine** (`SEED` → `VALIDATION` → `BLUEPRINT` → `MOBILIZATION` → `EXECUTION` → `IMPACT`) across five canonical categories:
     1. **Innovation & Technology**
     2. **Business & Economic Development**
     3. **Social Development & Human Welfare**
     4. **Governance & System Improvement**
     5. **Environment, Lifestyle & Future**
   - Supports category filtering, Idea-to-Problem connection (`linked_problem_post_id`), team **Collaboration Requests** (submit & accept/decline), community validation votes, stage advancement, and 1-click conversion into Collaborative Projects with starter milestones.

---

## 2. Account & Living Identity Architecture

Each SOMAJ Account (`users`) owns:
- **One Personal Profile** (`personal_profiles`)
- **One Professional Profile** (`professional_profiles`)
- **Zero or more independent Business Profiles** (`businesses`)

Business entities are governed by granular Role-Based Access Control (`business_roles` + `business_members`), separating **Sovereign Ownership** (`is_owner = true`, `business:ownership:transfer`) from administrative and operational roles:
- `Owner`, `Super Admin`, `Admin`, `Manager`, `Editor`, `Moderator`, `Analyst`, `Support Agent`, and Custom Roles.
- Display headers never append `[Personal]` or `[Business]` type badges after user/entity names.

---

## 3. UI/UX Sitemap & Navigation Design

### Global Navigation & Create (+) Entry
- **Desktop Top Bar (3-Zone):**
  - Left: Wordmark `SOMAJ`
  - Center: Icon + Label destination tabs (`Feed`, `Problems`, `Ideas`, `Projects`, `Worlds`) with active selected states (`aria-current="page"`)
  - Right: Global **Create (+)** button opening the **3-Choice Publishing Modal**:
    1. **Normal Post (`সাধারণ পোস্ট`)** → Feed Composer
    2. **Report a Problem (`সমস্যা জানান`)** → Problem Reporter Composer
    3. **Share an Idea (`আইডিয়া শেয়ার করুন`)** → Idea Canvas Composer
- **Mobile Bottom Navigation Bar (`< 768px`):**
  - Five 44px+ accessible touch targets: `Feed`, `Problems`, centered `+` (`Create`), `Ideas`, `More` (opens full 16-module drawer).
- **Left Workspace Rail (16 Ecosystem Modules):**
  - **Destinations:** Feed, Problems, Ideas, Projects, Worlds
  - **Opportunity & Impact:** Skills & Learning, Marketplace, Impact & Volunteer, Contribution Ledger
  - **Connect & AI:** Messenger (WebSocket), Social AI, Notifications
  - **Identity & Governance:** Personal & Pro, Businesses & RBAC, Trust & Admin

---

## 4. Database Architecture (Cloud SQL PostgreSQL + Drizzle ORM)

- **Core Identity & RBAC:** `users`, `personal_profiles`, `professional_profiles`, `businesses`, `business_roles`, `business_members`, `audit_logs`
- **Communities:** `worlds`, `world_members`
- **Unified Post & 3-Destination Separation:**
  - `posts` (`post_type` `'normal' | 'problem' | 'idea'`, `normal_format`, `video_url`, `activity_text`, `checkin_location`, `shared_link_url`, `shared_link_title`, `poll_options`, `problem_category`, `problem_subcategory`, `problem_location`, `verification_status`, `resolution_status`, `is_sensitive`, `is_anonymous`, `idea_category`, `linked_problem_post_id`, `linked_idea_engine_id`, `visibility`)
  - `post_poll_votes` (unique `(post_id, user_id)`)
  - `post_reactions`, `post_comments`
- **Idea-to-Impact & Collaboration:** `ideas` (`category`, `linked_problem_post_id`, `stage`, `converted_project_id`), `idea_votes`, `idea_collaboration_requests`
- **Execution & Proof:** `projects`, `project_milestones`, `contribution_ledger`
- **Opportunity & Communication:** `courses`, `course_enrollments`, `marketplace_listings`, `marketplace_orders`, `volunteer_opportunities`, `volunteer_signups`, `conversations`, `messages`, `notifications`, `moderation_reports`

---

## 5. API Architecture (`/api/v1`)

| Route | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /bootstrap` | Optional | Initial shell payload with strictly separated `feedPosts`, `problemPosts`, `ideaPosts` |
| `GET /feed` | Optional | Server-side `post_type = 'normal'` stream (`?format=`, `?worldId=`) |
| `GET /problems` | Optional | Server-side `post_type = 'problem'` stream (`?category=`, `?subcategory=`, `?location=`, `?verificationStatus=`, `?resolutionStatus=`) |
| `GET /ideas` | Optional | Server-side `post_type = 'idea'` stream + engine state + collaboration requests (`?category=`, `?linkedProblemId=`) |
| `POST /posts` | Required | Create `normal` or `problem` post with actor RBAC validation & sanitized WS broadcast |
| `POST /posts/:id/poll-vote` | Required | Cast/switch poll vote on normal poll posts |
| `PATCH /problems/:id/status` | Required | Update problem verification or resolution status |
| `POST /ideas` | Required | Publish Idea post + linked `ideas` engine record (optionally linked to a Problem) |
| `PATCH /ideas/:id/link-problem` | Required | Connect or disconnect an Idea from a reported Problem |
| `POST /ideas/:id/collaborate` | Required | Submit collaboration offer for an Idea |
| `PATCH /ideas/collaborations/:requestId` | Required | Accept or decline collaboration request (creator-only) |
| `POST /ideas/:id/vote` | Required | Validate/endorse Idea |
| `POST /ideas/:id/advance` | Required | Advance Idea across the 6 Idea-to-Impact stages |
| `POST /ideas/:id/convert-to-project` | Required | Convert Idea into Collaborative Project + starter milestones |
| `POST /translate` | Public | Server-side Global Language Bridge (`en` ↔ `bn`) via Gemini |
| `POST /ai/assist` | Required | Server-side Personal Social AI assistant |
| `POST /moderation/reports` | Required | Flag content to Trust, Safety & Moderation |

---

## 6. Security, Privacy & Verification Rules

1. **Strict Server-Side Content Isolation:** Every destination endpoint invokes `filterPostsForDestination(rows, destination, viewer)` enforcing `post.postType === requiredType` plus `PUBLIC` / `CONNECTIONS` / `WORLD_ONLY` membership checks.
2. **Anonymous Reporter Protection:** `sanitizePostForViewer` guarantees non-authors never receive `authorUserId`, `actorId`, or `actorDisplayName` on anonymous Problem reports.
3. **RBAC & Secret Isolation:** Firebase ID tokens are verified via Firebase Admin; all Business actions require `hasPermission(role, permission, isOwner)`; `GEMINI_API_KEY` and Cloud SQL credentials never leave the server process.
4. **Automated Verification:** `src/lib/rbac.test.ts` and `src/lib/post-filters.test.ts` verify permission boundaries, cross-destination isolation, audience access rules, and reporter identity masking.
