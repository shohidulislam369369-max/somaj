export type PostType = 'normal' | 'problem' | 'idea';

export type NormalPostFormat =
  | 'status'
  | 'photo'
  | 'video'
  | 'poll'
  | 'question'
  | 'activity'
  | 'checkin'
  | 'link';

export type ProblemVerificationStatus =
  | 'UNVERIFIED'
  | 'COMMUNITY_VERIFIED'
  | 'OFFICIAL_VERIFIED';

export type ProblemResolutionStatus =
  | 'REPORTED'
  | 'UNDER_REVIEW'
  | 'VERIFIED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'REJECTED';

export type ProblemStatus =
  | 'PENDING_REVIEW'
  | 'UNDER_VERIFICATION'
  | 'VERIFIED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'REJECTED';

export type ProblemUrgency = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface ProblemCategoryDef {
  id: string;
  icon: string;
  labelEn: string;
  labelBn: string;
  descriptionEn: string;
  descriptionBn: string;
  subcategories: Array<{ id: string; labelEn: string; labelBn: string }>;
}

export const PROBLEM_CATEGORIES: ProblemCategoryDef[] = [
  {
    id: 'crime_security',
    icon: '🚨',
    labelEn: 'Crime & Security',
    labelBn: 'অপরাধ ও নিরাপত্তা',
    descriptionEn: 'Theft, fraud, extortion, cybercrime, and public safety risks.',
    descriptionBn: 'চুরি, ছিনতাই, প্রতারণা, সাইবার অপরাধ ও নিরাপত্তাজনিত ঝুঁকি।',
    subcategories: [
      { id: 'bribery_corruption', labelEn: 'Bribery and corruption', labelBn: 'ঘুষ ও দুর্নীতি' },
      { id: 'fraud_scams', labelEn: 'Fraud and scams', labelBn: 'প্রতারণা ও জালিয়াতি' },
      { id: 'sexual_crimes', labelEn: 'Sexual crimes', labelBn: 'যৌন অপরাধ' },
      { id: 'murder_attempted', labelEn: 'Murder and attempted murder', labelBn: 'হত্যা ও হত্যাচেষ্টা' },
      { id: 'theft_robbery_snatching', labelEn: 'Theft, robbery and snatching', labelBn: 'চুরি, ডাকাতি ও ছিনতাই' },
      { id: 'kidnapping_trafficking', labelEn: 'Kidnapping and human trafficking', labelBn: 'অপহরণ ও মানবপাচার' },
      { id: 'drug_crimes', labelEn: 'Drug-related crimes', labelBn: 'মাদক সংক্রান্ত অপরাধ' },
      { id: 'extortion_blackmail', labelEn: 'Extortion and blackmail', labelBn: 'চাঁদাবাজি ও ব্ল্যাকমেইল' },
      { id: 'cybercrime', labelEn: 'Cybercrime', labelBn: 'সাইবার অপরাধ' },
      { id: 'assault_violence', labelEn: 'Assault and violence', labelBn: 'হামলা ও সহিংসতা' },
    ],
  },
  {
    id: 'accidents_disasters',
    icon: '🚧',
    labelEn: 'Accidents & Disasters',
    labelBn: 'দুর্ঘটনা ও দুর্যোগ',
    descriptionEn: 'Road crashes, fires, floods, building hazards, and emergencies.',
    descriptionBn: 'সড়ক দুর্ঘটনা, অগ্নিকাণ্ড, বন্যা, ভবন ঝুঁকি ও প্রাকৃতিক দুর্যোগ।',
    subcategories: [
      { id: 'road_accidents', labelEn: 'Road accidents', labelBn: 'সড়ক দুর্ঘটনা' },
      { id: 'fire_incidents', labelEn: 'Fire incidents', labelBn: 'অগ্নিকাণ্ড' },
      { id: 'gas_explosions', labelEn: 'Gas explosions', labelBn: 'গ্যাস বিস্ফোরণ' },
      { id: 'building_collapse', labelEn: 'Building collapse', labelBn: 'ভবন ধস' },
      { id: 'electrical_accidents', labelEn: 'Electrical accidents', labelBn: 'বৈদ্যুতিক দুর্ঘটনা' },
      { id: 'rail_water_accidents', labelEn: 'Rail and water transport accidents', labelBn: 'রেল ও নৌ-দুর্ঘটনা' },
      { id: 'workplace_accidents', labelEn: 'Workplace accidents', labelBn: 'কর্মক্ষেত্রে দুর্ঘটনা' },
      { id: 'floods_cyclones', labelEn: 'Floods and cyclones', labelBn: 'বন্যা ও ঘূর্ণিঝড়' },
      { id: 'earthquakes_landslides', labelEn: 'Earthquakes and landslides', labelBn: 'ভূমিকম্প ও ভূমিধস' },
      { id: 'lightning_chemical', labelEn: 'Lightning and chemical accidents', labelBn: 'বজ্রপাত ও রাসায়নিক দুর্ঘটনা' },
    ],
  },
  {
    id: 'social_harassment',
    icon: '🧑‍🤝‍🧑',
    labelEn: 'Social Issues & Harassment',
    labelBn: 'সামাজিক সমস্যা ও হয়রানি',
    descriptionEn: 'Harassment, domestic violence, discrimination, and rights violations.',
    descriptionBn: 'হয়রানি, পারিবারিক সহিংসতা, বাল্যবিবাহ ও সামাজিক বৈষম্য।',
    subcategories: [
      { id: 'physical_mental_harassment', labelEn: 'Physical and mental harassment', labelBn: 'শারীরিক ও মানসিক হয়রানি' },
      { id: 'sexual_harassment', labelEn: 'Sexual harassment', labelBn: 'যৌন হয়রানি' },
      { id: 'domestic_violence', labelEn: 'Domestic violence', labelBn: 'পারিবারিক সহিংসতা' },
      { id: 'child_marriage', labelEn: 'Child marriage', labelBn: 'বাল্যবিবাহ' },
      { id: 'bullying_cyberbullying', labelEn: 'Bullying and cyberbullying', labelBn: 'বুলিং ও সাইবার বুলিং' },
      { id: 'workplace_harassment', labelEn: 'Workplace harassment', labelBn: 'কর্মক্ষেত্রে হয়রানি' },
      { id: 'labor_exploitation', labelEn: 'Labor exploitation', labelBn: 'শ্রম শোষণ' },
      { id: 'discrimination', labelEn: 'Discrimination', labelBn: 'বৈষম্য ও বঞ্চনা' },
      { id: 'human_rights_violations', labelEn: 'Human rights violations', labelBn: 'মানবাধিকার লঙ্ঘন' },
      { id: 'social_conflicts', labelEn: 'Social conflicts', labelBn: 'সামাজিক বিরোধ ও দ্বন্দ্ব' },
    ],
  },
  {
    id: 'misconduct_public_service',
    icon: '🏛️',
    labelEn: 'Misconduct & Public Service Issues',
    labelBn: 'অনিয়ম ও জনসেবা সমস্যা',
    descriptionEn: 'Service failures, adulteration, price rigging, and pollution.',
    descriptionBn: 'জনসেবা বিঘ্ন, খাদ্যে ভেজাল, দ্রব্যমূল্য কারসাজি ও পরিবেশ দূষণ।',
    subcategories: [
      { id: 'institutional_misconduct', labelEn: 'Institutional misconduct', labelBn: 'প্রাতিষ্ঠানিক অনিয়ম' },
      { id: 'public_service_bribery', labelEn: 'Bribery in public services', labelBn: 'জনসেবায় ঘুষ ও দুর্নীতি' },
      { id: 'food_adulteration', labelEn: 'Food adulteration', labelBn: 'খাদ্যে ভেজাল' },
      { id: 'fake_medicine', labelEn: 'Fake and adulterated medicine', labelBn: 'নকল ও ভেজাল ওষুধ' },
      { id: 'consumer_fraud', labelEn: 'Consumer fraud', labelBn: 'ভোক্তা প্রতারণা' },
      { id: 'price_manipulation', labelEn: 'Price manipulation', labelBn: 'দ্রব্যমূল্য কারসাজি' },
      { id: 'medical_negligence', labelEn: 'Medical negligence', labelBn: 'চিকিৎসায় অবহেলা' },
      { id: 'education_land_irregularities', labelEn: 'Educational and land-office irregularities', labelBn: 'শিক্ষা ও ভূমি অফিসের অনিয়ম' },
      { id: 'public_service_failures', labelEn: 'Public service failures', labelBn: 'জনসেবা বিঘ্ন ও অব্যবস্থাপনা' },
      { id: 'environmental_pollution', labelEn: 'Environmental pollution', labelBn: 'পরিবেশ দূষণ' },
    ],
  },
  {
    id: 'humanitarian_other',
    icon: '❤️',
    labelEn: 'Humanitarian & Other Issues',
    labelBn: 'মানবিক সহায়তা ও অন্যান্য',
    descriptionEn: 'Blood donor needs, medical help, missing persons, and relief.',
    descriptionBn: 'রক্তদাতা, চিকিৎসা ও আর্থিক সহায়তা, নিখোঁজ ও ত্রাণ কার্যক্রম।',
    subcategories: [
      { id: 'financial_assistance', labelEn: 'Financial assistance', labelBn: 'আর্থিক সহায়তা' },
      { id: 'medical_assistance', labelEn: 'Medical assistance', labelBn: 'চিকিৎসা সহায়তা' },
      { id: 'blood_donor_requests', labelEn: 'Blood donor requests', labelBn: 'রক্তদাতা প্রয়োজন' },
      { id: 'missing_persons', labelEn: 'Missing persons', labelBn: 'নিখোঁজ ব্যক্তি' },
      { id: 'homelessness', labelEn: 'Homelessness', labelBn: 'গৃহহীনতা ও আশ্রয় সংকট' },
      { id: 'food_water_shortages', labelEn: 'Food and water shortages', labelBn: 'খাদ্য ও বিশুদ্ধ পানির সংকট' },
      { id: 'disaster_relief', labelEn: 'Disaster relief', labelBn: 'দুর্যোগকালীন ত্রাণ সহায়তা' },
      { id: 'animal_rescue', labelEn: 'Animal rescue', labelBn: 'প্রাণী উদ্ধার ও কল্যাণ' },
      { id: 'lost_items', labelEn: 'Lost items', labelBn: 'হারানো জিনিসপত্র' },
      { id: 'other_problems', labelEn: 'Other problems', labelBn: 'অন্যান্য সমস্যা' },
    ],
  },
];

const LEGACY_SUBCATEGORY_LABELS: Record<string, { en: string; bn: string }> = {
  theft_robbery: { en: 'Theft, robbery and snatching', bn: 'চুরি, ডাকাতি ও ছিনতাই' },
  cybercrime_fraud: { en: 'Cybercrime & Fraud', bn: 'সাইবার অপরাধ ও প্রতারণা' },
  neighborhood_safety: { en: 'Neighborhood Safety', labelBn: 'এলাকার নিরাপত্তা ঝুঁকি', bn: 'এলাকার নিরাপত্তা ঝুঁকি' } as { en: string; bn: string },
  suspicious_activity: { en: 'Suspicious Activity', bn: 'সন্দেহজনক তৎপরতা' },
  illegal_activities: { en: 'Illegal Activities', bn: 'অবৈধ কার্যক্রম' },
  road_accident: { en: 'Road accidents', bn: 'সড়ক দুর্ঘটনা' },
  fire_industrial: { en: 'Fire incidents', bn: 'অগ্নিকাণ্ড ও শিল্প দুর্ঘটনা' },
  flood_waterlogging: { en: 'Floods & waterlogging', bn: 'বন্যা ও জলাবদ্ধতা' },
  utility_hazard: { en: 'Building / Utility Hazard', bn: 'ভবন বা বৈদ্যুতিক ঝুঁকি' },
  medical_emergency: { en: 'Medical Emergency', bn: 'জরুরি চিকিৎসা সংকট' },
  public_harassment: { en: 'Public Harassment', bn: 'জনসম্মুখে হয়রানি' },
  child_youth_welfare: { en: 'Child / Youth Welfare', bn: 'শিশু ও কিশোর সুরক্ষা' },
  neighborhood_dispute: { en: 'Social conflicts', bn: 'সামাজিক বিরোধ' },
  community_neglect: { en: 'Community Neglect', bn: 'সামাজিক অবহেলা' },
  bribery_extortion: { en: 'Bribery & Extortion', bn: 'ঘুষ ও চাঁদাবাজি' },
  utility_outage: { en: 'Public service & utility failure', bn: 'পানি, বিদ্যুৎ ও গ্যাস বিভ্রাট' },
  road_infrastructure: { en: 'Road & Infrastructure Damage', bn: 'রাস্তা ও অবকাঠামো ক্ষতি' },
  healthcare_school: { en: 'Healthcare / School Neglect', bn: 'স্বাস্থ্যসেবা ও শিক্ষা অনিয়ম' },
  civic_delay: { en: 'Civic Administration Delay', bn: 'নাগরিক সেবায় বিলম্ব' },
  food_shelter: { en: 'Food & water shortages', bn: 'খাদ্য ও আশ্রয় সংকট' },
  displacement_relief: { en: 'Disaster relief', bn: 'ত্রাণ ও পুনর্বাসন সহায়তা' },
  animal_welfare: { en: 'Animal rescue', bn: 'প্রাণী কল্যাণ' },
  other_urgent: { en: 'Other problems', bn: 'অন্যান্য জরুরি সমস্যা' },
};

export interface IdeaCategoryDef {
  id: string;
  labelEn: string;
  labelBn: string;
  descriptionEn: string;
}

export const IDEA_CATEGORIES: IdeaCategoryDef[] = [
  {
    id: 'innovation_technology',
    labelEn: 'Innovation & Technology',
    labelBn: 'উদ্ভাবন ও প্রযুক্তি',
    descriptionEn: 'Software, hardware, clean tech, civic AI, and digital infrastructure.',
  },
  {
    id: 'business_economic',
    labelEn: 'Business & Economic Development',
    labelBn: 'ব্যবসা ও অর্থনৈতিক উন্নয়ন',
    descriptionEn: 'Cooperatives, SME models, fair trade, and local livelihood creation.',
  },
  {
    id: 'social_human_welfare',
    labelEn: 'Social Development & Human Welfare',
    labelBn: 'সামাজিক উন্নয়ন ও মানবকল্যাণ',
    descriptionEn: 'Education, community healthcare, inclusion, and safety programs.',
  },
  {
    id: 'governance_system',
    labelEn: 'Governance & System Improvement',
    labelBn: 'সুশাসন ও ব্যবস্থাপনা উন্নয়ন',
    descriptionEn: 'Transparency, public service delivery, policy tools, and civic accountability.',
  },
  {
    id: 'environment_lifestyle_future',
    labelEn: 'Environment, Lifestyle & Future',
    labelBn: 'পরিবেশ, জীবনধারা ও ভবিষ্যৎ',
    descriptionEn: 'Climate adaptation, circular living, sustainable cities, and future culture.',
  },
];

export const NORMAL_FORMATS: Array<{ id: NormalPostFormat; labelEn: string; labelBn: string }> = [
  { id: 'status', labelEn: 'Text Post', labelBn: 'সাধারণ লেখা' },
  { id: 'photo', labelEn: 'Photos', labelBn: 'ছবি' },
  { id: 'video', labelEn: 'Video', labelBn: 'ভিডিও' },
  { id: 'poll', labelEn: 'Poll', labelBn: 'পোল / জরিপ' },
  { id: 'question', labelEn: 'Question', labelBn: 'প্রশ্ন' },
  { id: 'activity', labelEn: 'Feeling / Activity', labelBn: 'অনুভূতি ও কার্যক্রম' },
  { id: 'checkin', labelEn: 'Check-in', labelBn: 'চেক-ইন' },
  { id: 'link', labelEn: 'Shared Link', labelBn: 'লিংক শেয়ার' },
];

export const VERIFICATION_LABELS: Record<ProblemVerificationStatus, { en: string; bn: string }> = {
  UNVERIFIED: { en: 'Unverified Report', bn: 'অযাচাইকৃত প্রতিবেদন' },
  COMMUNITY_VERIFIED: { en: 'Community Verified', bn: 'কমিউনিটি যাচাইকৃত' },
  OFFICIAL_VERIFIED: { en: 'Officially Verified', bn: 'দাপ্তরিকভাবে যাচাইকৃত' },
};

export const RESOLUTION_LABELS: Record<ProblemResolutionStatus, { en: string; bn: string }> = {
  REPORTED: { en: 'Pending Review', bn: 'পর্যালোচনাধীন' },
  UNDER_REVIEW: { en: 'Under Verification', bn: 'যাচাই চলছে' },
  VERIFIED: { en: 'Verified', bn: 'যাচাইকৃত' },
  IN_PROGRESS: { en: 'In Progress', bn: 'চলমান' },
  RESOLVED: { en: 'Resolved', bn: 'সমাধান হয়েছে' },
  REJECTED: { en: 'Rejected', bn: 'বাতিল' },
};

export const PROBLEM_STATUS_LABELS: Record<ProblemStatus, { en: string; bn: string }> = {
  PENDING_REVIEW: { en: 'Pending Review', bn: 'পর্যালোচনাধীন' },
  UNDER_VERIFICATION: { en: 'Under Verification', bn: 'যাচাই চলছে' },
  VERIFIED: { en: 'Verified', bn: 'যাচাইকৃত' },
  IN_PROGRESS: { en: 'In Progress', bn: 'চলমান' },
  RESOLVED: { en: 'Resolved', bn: 'সমাধান হয়েছে' },
  REJECTED: { en: 'Rejected', bn: 'বাতিল' },
};

export const URGENCY_LABELS: Record<ProblemUrgency, { en: string; bn: string }> = {
  LOW: { en: 'Low', bn: 'সাধারণ' },
  MEDIUM: { en: 'Medium', bn: 'মাঝারি' },
  HIGH: { en: 'High', bn: 'জরুরি' },
  CRITICAL: { en: 'Critical / Immediate', bn: 'অত্যন্ত জরুরি' },
};

export function normalizeProblemStatus(
  problemStatus?: string | null,
  resolutionStatus?: string | null,
  verificationStatus?: string | null,
): ProblemStatus {
  const raw = (problemStatus || '').toUpperCase();
  if (
    raw === 'PENDING_REVIEW' ||
    raw === 'UNDER_VERIFICATION' ||
    raw === 'VERIFIED' ||
    raw === 'IN_PROGRESS' ||
    raw === 'RESOLVED' ||
    raw === 'REJECTED'
  ) {
    return raw;
  }

  const res = (resolutionStatus || '').toUpperCase();
  if (res === 'RESOLVED') return 'RESOLVED';
  if (res === 'IN_PROGRESS') return 'IN_PROGRESS';
  if (res === 'REJECTED') return 'REJECTED';
  if (res === 'VERIFIED') return 'VERIFIED';
  if (res === 'UNDER_REVIEW' || res === 'UNDER_VERIFICATION') return 'UNDER_VERIFICATION';
  if (verificationStatus === 'OFFICIAL_VERIFIED') return 'VERIFIED';
  return 'PENDING_REVIEW';
}

export function getProblemCategoryDef(id: string): ProblemCategoryDef | undefined {
  return PROBLEM_CATEGORIES.find((c) => c.id === id);
}

export function getProblemCategoryLabel(id: string, locale: 'en' | 'bn' = 'en'): string {
  const cat = PROBLEM_CATEGORIES.find((c) => c.id === id);
  if (!cat) return id;
  return locale === 'bn' ? cat.labelBn : cat.labelEn;
}

export function getProblemSubcategoryLabel(
  categoryId: string,
  subId: string,
  locale: 'en' | 'bn' = 'en',
): string {
  const cat = PROBLEM_CATEGORIES.find((c) => c.id === categoryId);
  const sub = cat?.subcategories.find((s) => s.id === subId);
  if (sub) return locale === 'bn' ? sub.labelBn : sub.labelEn;
  const legacy = LEGACY_SUBCATEGORY_LABELS[subId];
  if (legacy) return locale === 'bn' ? legacy.bn : legacy.en;
  return subId;
}

export function getIdeaCategoryLabel(id: string, locale: 'en' | 'bn' = 'en'): string {
  const cat = IDEA_CATEGORIES.find((c) => c.id === id);
  if (!cat) return id;
  return locale === 'bn' ? cat.labelBn : cat.labelEn;
}
