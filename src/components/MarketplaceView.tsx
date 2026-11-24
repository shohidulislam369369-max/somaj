import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Baby,
  Bookmark,
  BookOpen,
  Briefcase,
  Building2,
  Camera,
  Car,
  Check,
  ChevronDown,
  Code2,
  Cpu,
  CreditCard,
  Dumbbell,
  Factory,
  Gamepad2,
  GraduationCap,
  HeartPulse,
  ImagePlus,
  Key,
  Laptop,
  Layers,
  LayoutGrid,
  type LucideIcon,
  MapPin,
  Megaphone,
  MessageCircle,
  Minus,
  Music,
  Package,
  Palette,
  PawPrint,
  Pencil,
  Plus,
  Printer,
  Search,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sofa,
  Sparkles,
  Sprout,
  Star,
  Store,
  Tag,
  Ticket,
  Trash2,
  Truck,
  Tv,
  UserCheck,
  UtensilsCrossed,
  Wallet,
  Watch,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  ActiveActor,
  ActorType,
  BootstrapPayload,
  Locale,
  MarketplaceCategory,
  MarketplaceCondition,
  MarketplaceCoupon,
  MarketplaceListing,
  MarketplaceOrder,
  MarketplaceReview,
  PaymentIntentItem,
  PaymentProvider,
  PaymentProviderMeta,
} from '../types/somaj.ts';
import { compressProfileImage } from './ProfileEditModal.tsx';
import { LiveCheckoutModal } from './LiveCheckoutModal.tsx';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface MarketplaceViewProps {
  data: BootstrapPayload;
  locale: Locale;
  activeActor: ActiveActor | null;
  currentUserId: number | null;
  isSignedIn: boolean;
  initialListingId?: number | null;
  onClearInitialListing?: () => void;
  onRefresh: () => Promise<void>;
  onRequireSignIn: () => void;
  onOpenProfile: (actorType: ActorType, actorId: number) => void;
  onMessageUser: (targetUserId: number) => void;
  onOpenWallet: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

interface CartItem {
  listingId: number;
  title: string;
  imageUrl: string;
  priceBdt: number;
  stockQuantity: number;
  sellerUserId?: number | null;
  sellerName: string;
  deliveryInside: number;
  deliveryOutside: number;
  quantity: number;
  selectedColor: string;
  selectedSize: string;
}

interface AppliedCouponState {
  code: string;
  discountType: string;
  discountValue: number;
  discountBdt: number;
  sellerUserId?: number | null;
}

const CART_STORAGE_KEY = 'somaj_marketplace_cart';
const COURIER_OPTIONS = ['Steadfast', 'Pathao', 'RedX', 'Sundarban', 'eCourier', 'Self Delivery'];

type MarketplaceTab = 'browse' | 'ads' | 'selling' | 'orders' | 'saved';

interface CategoryMeta {
  id: MarketplaceCategory;
  en: string;
  bn: string;
  icon: LucideIcon;
}

const CATEGORIES: CategoryMeta[] = [
  { id: 'ALL', en: 'All Items', bn: 'সবগুলো', icon: LayoutGrid },
  { id: 'ELECTRONICS', en: 'Electronics', bn: 'ইলেকট্রনিক্স', icon: Cpu },
  { id: 'MOBILE_GADGETS', en: 'Mobile & Gadgets', bn: 'মোবাইল ও গ্যাজেট', icon: Smartphone },
  { id: 'COMPUTERS', en: 'Computers & Laptops', bn: 'কম্পিউটার ও ল্যাপটপ', icon: Laptop },
  { id: 'APPLIANCES', en: 'Home Appliances', bn: 'হোম অ্যাপ্লায়েন্স', icon: Tv },
  { id: 'VEHICLES', en: 'Vehicles & Bikes', bn: 'গাড়ি ও বাইক', icon: Car },
  { id: 'PROPERTY', en: 'Property & Rent', bn: 'বাসা ও প্রপার্টি', icon: Building2 },
  { id: 'HOME', en: 'Home & Furniture', bn: 'ঘর ও ফার্নিচার', icon: Sofa },
  { id: 'FASHION', en: 'Fashion & Clothing', bn: 'ফ্যাশন ও পোশাক', icon: Shirt },
  { id: 'WATCHES_JEWELRY', en: 'Watches & Jewelry', bn: 'ঘড়ি ও গহনা', icon: Watch },
  { id: 'BEAUTY_CARE', en: 'Beauty & Personal Care', bn: 'বিউটি ও পার্সোনাল কেয়ার', icon: Sparkles },
  { id: 'HEALTH_MEDICAL', en: 'Health & Medical', bn: 'স্বাস্থ্য ও চিকিৎসা', icon: HeartPulse },
  { id: 'GROCERIES_FOOD', en: 'Groceries & Food', bn: 'গ্রোসারি ও খাবার', icon: UtensilsCrossed },
  { id: 'AGRICULTURE', en: 'Agriculture & Livestock', bn: 'কৃষি ও গবাদিপশু', icon: Sprout },
  { id: 'BOOKS_STATIONERY', en: 'Books & Stationery', bn: 'বই ও স্টেশনারি', icon: BookOpen },
  { id: 'KIDS_BABY', en: 'Kids & Baby', bn: 'শিশু ও বেবি প্রোডাক্ট', icon: Baby },
  { id: 'SPORTS_FITNESS', en: 'Sports & Fitness', bn: 'খেলাধুলা ও ফিটনেস', icon: Dumbbell },
  { id: 'ARTS_CRAFTS', en: 'Arts & Handicrafts', bn: 'হস্তশিল্প ও কারুশিল্প', icon: Palette },
  { id: 'MUSIC_AUDIO', en: 'Audio & Instruments', bn: 'অডিও ও বাদ্যযন্ত্র', icon: Music },
  { id: 'CAMERAS_PHOTO', en: 'Cameras & Photo', bn: 'ক্যামেরা ও ফটোগ্রাফি', icon: Camera },
  { id: 'TOOLS_HARDWARE', en: 'Tools & Hardware', bn: 'টুলস ও হার্ডওয়্যার', icon: Wrench },
  { id: 'PET_SUPPLIES', en: 'Pets & Supplies', bn: 'পোষা প্রাণী ও খাবার', icon: PawPrint },
  { id: 'GAMING_TOYS', en: 'Gaming & Toys', bn: 'গেমিং ও খেলনা', icon: Gamepad2 },
  { id: 'SERVICES', en: 'Services & Repairs', bn: 'সার্ভিস ও মেরামত', icon: Briefcase },
  { id: 'DIGITAL', en: 'Digital & Software', bn: 'ডিজিটাল ও সফটওয়্যার', icon: Code2 },
  { id: 'EDUCATION', en: 'Courses & Tuition', bn: 'কোর্স ও টিউশন', icon: GraduationCap },
  { id: 'JOBS_GIGS', en: 'Jobs & Freelance', bn: 'চাকরি ও ফ্রিল্যান্সিং', icon: UserCheck },
  { id: 'EVENTS_TICKETS', en: 'Events & Tickets', bn: 'ইভেন্ট ও টিকেট', icon: Ticket },
  { id: 'INDUSTRIAL_B2B', en: 'Industrial & Wholesale', bn: 'ইন্ডাস্ট্রিয়াল ও পাইকারি', icon: Factory },
  { id: 'GENERAL', en: 'Others & General', bn: 'অন্যান্য', icon: Layers },
];

const SERVICE_CATEGORIES = new Set<MarketplaceCategory>([
  'SERVICES',
  'EDUCATION',
  'JOBS_GIGS',
  'EVENTS_TICKETS',
]);

const CONDITIONS: Array<{ id: MarketplaceCondition; en: string; bn: string }> = [
  { id: 'NEW', en: 'Brand New', bn: 'একদম নতুন' },
  { id: 'LIKE_NEW', en: 'Used · Like New', bn: 'নতুনের মতো' },
  { id: 'GOOD', en: 'Used · Good', bn: 'ভালো অবস্থা' },
  { id: 'FAIR', en: 'Used · Fair', bn: 'মোটামুটি' },
  { id: 'SERVICE', en: 'Service / Digital', bn: 'সার্ভিস / ডিজিটাল' },
];

const BOOST_TIERS = [
  { budgetBdt: 100, days: 3, en: '৳100 · 3 Days', bn: '৳১০০ · ৩ দিন' },
  { budgetBdt: 250, days: 7, en: '৳250 · 7 Days', bn: '৳২৫০ · ৭ দিন' },
  { budgetBdt: 500, days: 15, en: '৳500 · 15 Days', bn: '৳৫০০ · ১৫ দিন' },
];

const PRESET_COLORS: Array<{ en: string; bn: string; hex: string }> = [
  { en: 'Black', bn: 'কালো', hex: '#111827' },
  { en: 'White', bn: 'সাদা', hex: '#F8FAFC' },
  { en: 'Blue', bn: 'নীল', hex: '#2563EB' },
  { en: 'Navy', bn: 'নেভি ব্লু', hex: '#102A43' },
  { en: 'Red', bn: 'লাল', hex: '#DC2626' },
  { en: 'Green', bn: 'সবুজ', hex: '#16A34A' },
  { en: 'Teal', bn: 'টিল', hex: '#0D9488' },
  { en: 'Yellow', bn: 'হলুদ', hex: '#EAB308' },
  { en: 'Orange', bn: 'কমলা', hex: '#EA580C' },
  { en: 'Pink', bn: 'গোলাপি', hex: '#EC4899' },
  { en: 'Purple', bn: 'বেগুনি', hex: '#9333EA' },
  { en: 'Gray', bn: 'ধূসর', hex: '#64748B' },
  { en: 'Brown', bn: 'বাদামি', hex: '#78350F' },
  { en: 'Gold', bn: 'সোনালি', hex: '#D97706' },
];

const PRESET_SIZES: string[] = [
  'XS',
  'S',
  'M',
  'L',
  'XL',
  'XXL',
  'Free Size',
  '38',
  '39',
  '40',
  '41',
  '42',
  '250g',
  '500g',
  '1kg',
];

function resolveColorHex(label: string): string | null {
  const clean = label.trim().toLowerCase();
  const found = PRESET_COLORS.find(
    (c) => c.en.toLowerCase() === clean || c.bn.toLowerCase() === clean,
  );
  if (found) return found.hex;
  if (/^#[0-9a-f]{3,6}$/i.test(clean)) return clean;
  return null;
}

function getListingPricing(item: MarketplaceListing) {
  const originalPriceBdt =
    item.priceBdt && item.priceBdt > 0
      ? Math.round(item.priceBdt)
      : Math.max(0, Math.round((item.priceUsd || 0) * 110));
  const discountPercent = Math.min(95, Math.max(0, Math.round(item.discountPercent ?? 0)));
  const finalPriceBdt =
    typeof item.finalPriceBdt === 'number' && item.finalPriceBdt >= 0
      ? item.finalPriceBdt
      : discountPercent > 0
      ? Math.max(1, Math.round(originalPriceBdt * (1 - discountPercent / 100)))
      : originalPriceBdt;
  return { originalPriceBdt, discountPercent, finalPriceBdt };
}

function categoryLabel(cat: string, locale: Locale): string {
  const found = CATEGORIES.find((c) => c.id === cat.toUpperCase());
  if (!found) return cat;
  return locale === 'bn' ? found.bn : found.en;
}

function categoryIcon(cat: string): LucideIcon {
  const found = CATEGORIES.find((c) => c.id === cat.toUpperCase());
  return found?.icon ?? ShoppingBag;
}

function conditionLabel(cond: string, locale: Locale): string {
  const found = CONDITIONS.find((c) => c.id === cond.toUpperCase());
  if (!found) return cond;
  return locale === 'bn' ? found.bn : found.en;
}

export function MarketplaceView({
  data,
  locale,
  activeActor,
  currentUserId,
  isSignedIn,
  initialListingId,
  onClearInitialListing,
  onRefresh,
  onRequireSignIn,
  onOpenProfile,
  onMessageUser,
  onOpenWallet,
  onToast,
}: MarketplaceViewProps) {
  const [tab, setTab] = useState<MarketplaceTab>('browse');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<MarketplaceCategory>('ALL');
  const [locationFilter, setLocationFilter] = useState('');
  const [minPriceBdt, setMinPriceBdt] = useState('');
  const [maxPriceBdt, setMaxPriceBdt] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sellerFilter, setSellerFilter] = useState<{
    userId?: number | null;
    name: string;
  } | null>(null);
  const [sortBy, setSortBy] = useState<'featured' | 'newest' | 'price_asc' | 'price_desc'>(
    'featured',
  );

  const [myListings, setMyListings] = useState<MarketplaceListing[]>([]);
  const [buyerOrders, setBuyerOrders] = useState<MarketplaceOrder[]>(data.account?.orders ?? []);
  const [sellerOrders, setSellerOrders] = useState<MarketplaceOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [myCoupons, setMyCoupons] = useState<MarketplaceCoupon[]>([]);
  const [couponsManagerOpen, setCouponsManagerOpen] = useState(false);
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newCouponType, setNewCouponType] = useState<'PERCENT' | 'FLAT_BDT'>('PERCENT');
  const [newCouponValue, setNewCouponValue] = useState('10');
  const [newCouponMinOrder, setNewCouponMinOrder] = useState('0');
  const [newCouponMaxUses, setNewCouponMaxUses] = useState('100');
  const [savingCoupon, setSavingCoupon] = useState(false);

  // Shopping Cart (persisted to localStorage)
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [cartDeliveryZone, setCartDeliveryZone] = useState<'INSIDE_DHAKA' | 'OUTSIDE_DHAKA'>('INSIDE_DHAKA');
  const [cartPaymentMethod, setCartPaymentMethod] = useState<'WALLET' | 'COD'>('WALLET');
  const [cartCouponInput, setCartCouponInput] = useState('');
  const [cartAppliedCoupon, setCartAppliedCoupon] = useState<AppliedCouponState | null>(null);
  const [cartValidatingCoupon, setCartValidatingCoupon] = useState(false);
  const [cartPhone, setCartPhone] = useState('');
  const [cartAddress, setCartAddress] = useState('');
  const [cartNote, setCartNote] = useState('');
  const [cartWalletPin, setCartWalletPin] = useState('');
  const [checkingOutCart, setCheckingOutCart] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      // ignore storage quota errors
    }
  }, [cartItems]);

  // Selected listing modal (PDP)
  const [selectedListing, setSelectedListing] = useState<MarketplaceListing | null>(null);
  const [activeDetailImage, setActiveDetailImage] = useState('');
  const [orderQuantity, setOrderQuantity] = useState(1);
  const [selectedColor, setSelectedColor] = useState('');
  const [selectedSize, setSelectedSize] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'WALLET' | 'ONLINE_GATEWAY' | 'COD'>('WALLET');
  const [deliveryZone, setDeliveryZone] = useState<'INSIDE_DHAKA' | 'OUTSIDE_DHAKA'>('INSIDE_DHAKA');
  const [codDeliveryMethod, setCodDeliveryMethod] = useState<'ONLINE_GATEWAY' | 'WALLET'>('ONLINE_GATEWAY');
  const [gatewayProvider, setGatewayProvider] = useState<PaymentProvider>('BKASH');
  const [walletPin, setWalletPin] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCouponState | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [activeCheckout, setActiveCheckout] = useState<{
    intent: PaymentIntentItem;
    providerInfo?: PaymentProviderMeta | null;
  } | null>(null);

  // Reviews inside PDP
  const [listingReviews, setListingReviews] = useState<MarketplaceReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewImages, setReviewImages] = useState<string[]>([]);
  const [submittingReview, setSubmittingReview] = useState(false);
  const reviewSectionRef = useRef<HTMLDivElement | null>(null);

  // Order Lifecycle Inline UI Controls (No window.prompt/alert)
  const [shippingTargetOrderId, setShippingTargetOrderId] = useState<number | null>(null);
  const [shippingCourier, setShippingCourier] = useState('Steadfast');
  const [shippingTrackingCode, setShippingTrackingCode] = useState('');
  const [cancelTargetOrderId, setCancelTargetOrderId] = useState<number | null>(null);
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [disputeTargetOrderId, setDisputeTargetOrderId] = useState<number | null>(null);
  const [disputeReasonInput, setDisputeReasonInput] = useState('');
  const [invoiceOrder, setInvoiceOrder] = useState<MarketplaceOrder | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<number | null>(null);

  // Create / Edit Listing Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [editingListingId, setEditingListingId] = useState<number | null>(null);
  const [cTitle, setCTitle] = useState('');
  const [cCategory, setCCategory] = useState<Exclude<MarketplaceCategory, 'ALL'>>('ELECTRONICS');
  const [cCondition, setCCondition] = useState<MarketplaceCondition>('NEW');
  const [cType, setCType] = useState<'GOODS' | 'SERVICE' | 'DIGITAL' | 'BOUNTY'>('GOODS');
  const [cPriceBdt, setCPriceBdt] = useState('1500');
  const [cDiscountPercent, setCDiscountPercent] = useState('0');
  const [cStockQuantity, setCStockQuantity] = useState('10');
  const [cDeliveryInsideDhaka, setCDeliveryInsideDhaka] = useState('60');
  const [cDeliveryOutsideDhaka, setCDeliveryOutsideDhaka] = useState('120');
  const [cColors, setCColors] = useState<string[]>([]);
  const [cColorInput, setCColorInput] = useState('');
  const [cColorImages, setCColorImages] = useState<Record<string, string>>({});
  const [cSizes, setCSizes] = useState<string[]>([]);
  const [cSizeInput, setCSizeInput] = useState('');
  const [cLocation, setCLocation] = useState('Dhaka, Bangladesh');
  const [cDescription, setCDescription] = useState('');
  const [cImageUrl, setCImageUrl] = useState('');
  const [cMediaUrls, setCMediaUrls] = useState<string[]>([]);
  const [cExtraUrlInput, setCExtraUrlInput] = useState('');
  const [cBoostEnabled, setCBoostEnabled] = useState(false);
  const [cBoostTierIdx, setCBoostTierIdx] = useState(1);
  const [submittingCreate, setSubmittingCreate] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Boost Modal
  const [boostTarget, setBoostTarget] = useState<MarketplaceListing | null>(null);
  const [boostTierIdx, setBoostTierIdx] = useState(1);
  const [boosting, setBoosting] = useState(false);

  // Optimistic saved state tracking + Card Color Preview Swatch tracking
  const [savedOverrides, setSavedOverrides] = useState<Record<number, boolean>>({});
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [cardPreviewColors, setCardPreviewColors] = useState<Record<number, string>>({});

  const walletBalance = data.account?.wallet?.balanceBdt ?? 0;

  const loadSellerAndOrders = useCallback(async () => {
    if (!isSignedIn) return;
    setLoadingOrders(true);
    try {
      const [mineRes, ordersRes, couponsRes] = await Promise.all([
        apiRequest<MarketplaceListing[]>('/marketplace/listings?mine=true', {
          actor: activeActor,
          locale,
        }),
        apiRequest<{ buyerOrders: MarketplaceOrder[]; sellerOrders: MarketplaceOrder[] }>(
          '/marketplace/orders',
          { actor: activeActor, locale },
        ),
        apiRequest<MarketplaceCoupon[]>('/marketplace/coupons/mine', {
          actor: activeActor,
          locale,
        }).catch(() => [] as MarketplaceCoupon[]),
      ]);
      setMyListings(mineRes);
      setBuyerOrders(ordersRes.buyerOrders);
      setSellerOrders(ordersRes.sellerOrders);
      setMyCoupons(couponsRes);
    } catch {
      // keep bootstrap fallback quietly
    } finally {
      setLoadingOrders(false);
    }
  }, [isSignedIn, activeActor, locale]);

  useEffect(() => {
    void loadSellerAndOrders();
  }, [loadSellerAndOrders]);

  const allActiveListings = useMemo(() => {
    return (data.marketplaceListings ?? []).map((item) => ({
      ...item,
      isSaved:
        item.id in savedOverrides
          ? savedOverrides[item.id]
          : Boolean(
              item.isSaved || data.account?.savedListingIds?.includes(item.id),
            ),
    }));
  }, [data.marketplaceListings, data.account?.savedListingIds, savedOverrides]);

  const tabBaseListings = useMemo(() => {
    return tab === 'ads'
      ? allActiveListings.filter((i) => i.isPromoted)
      : tab === 'saved'
      ? allActiveListings.filter((i) => i.isSaved)
      : tab === 'selling'
      ? myListings
      : allActiveListings;
  }, [allActiveListings, myListings, tab]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: tabBaseListings.length };
    for (const item of tabBaseListings) {
      const key = (item.category || 'GENERAL').toUpperCase();
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [tabBaseListings]);

  const filteredListings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const loc = locationFilter.trim().toLowerCase();
    const minP = minPriceBdt.trim() ? Math.max(0, Number(minPriceBdt) || 0) : null;
    const maxP = maxPriceBdt.trim() ? Math.max(0, Number(maxPriceBdt) || 0) : null;

    const base = tabBaseListings.filter((item) => {
      if (selectedCategory !== 'ALL' && item.category.toUpperCase() !== selectedCategory) {
        return false;
      }
      if (sellerFilter) {
        if (sellerFilter.userId && item.sellerUserId !== sellerFilter.userId) return false;
        if (!sellerFilter.userId && item.sellerName !== sellerFilter.name) return false;
      }
      if (inStockOnly && (Math.max(0, Number(item.stockQuantity ?? 10)) <= 0 || item.status === 'SOLD')) {
        return false;
      }
      const { finalPriceBdt } = getListingPricing(item);
      if (minP !== null && finalPriceBdt < minP) return false;
      if (maxP !== null && maxP > 0 && finalPriceBdt > maxP) return false;
      if (loc && !item.location.toLowerCase().includes(loc)) return false;
      if (
        q &&
        !`${item.title} ${item.description} ${item.sellerName} ${item.location} ${item.category} ${categoryLabel(item.category, locale)}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...base];
    if (sortBy === 'price_asc') {
      sorted.sort((a, b) => getListingPricing(a).finalPriceBdt - getListingPricing(b).finalPriceBdt);
    } else if (sortBy === 'price_desc') {
      sorted.sort((a, b) => getListingPricing(b).finalPriceBdt - getListingPricing(a).finalPriceBdt);
    } else if (sortBy === 'newest') {
      sorted.sort(
        (a, b) =>
          new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
      );
    } else {
      // featured: promoted ads first, then newest
      sorted.sort((a, b) => Number(Boolean(b.isPromoted)) - Number(Boolean(a.isPromoted)));
    }
    return sorted;
  }, [
    tabBaseListings,
    searchQuery,
    locationFilter,
    selectedCategory,
    minPriceBdt,
    maxPriceBdt,
    inStockOnly,
    sellerFilter,
    sortBy,
    locale,
  ]);

  const promotedCount = useMemo(
    () => allActiveListings.filter((i) => i.isPromoted).length,
    [allActiveListings],
  );

  const loadListingReviews = useCallback(
    async (listingId: number) => {
      setLoadingReviews(true);
      try {
        const res = await apiRequest<MarketplaceReview[]>(
          `/marketplace/listings/${listingId}/reviews`,
          { actor: activeActor, locale },
        );
        setListingReviews(res);
      } catch {
        setListingReviews([]);
      } finally {
        setLoadingReviews(false);
      }
    },
    [activeActor, locale],
  );

  const openListingDetail = useCallback(
    (item: MarketplaceListing, options?: { scrollToReviews?: boolean }) => {
      const defaultColor = item.colors?.[0] || '';
      const defaultImg =
        (defaultColor && item.colorImages?.[defaultColor]) ||
        item.imageUrl ||
        item.mediaUrls?.[0] ||
        '';
      setSelectedListing(item);
      setActiveDetailImage(defaultImg);
      setOrderQuantity(1);
      setSelectedColor(defaultColor);
      setSelectedSize(item.sizes?.[0] || '');
      setDeliveryZone('INSIDE_DHAKA');
      setCodDeliveryMethod('ONLINE_GATEWAY');
      setCouponInput('');
      setAppliedCoupon(null);
      setReviewRating(5);
      setReviewComment('');
      setReviewImages([]);
      void loadListingReviews(item.id);
      if (options?.scrollToReviews) {
        setTimeout(() => {
          reviewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 180);
      }
    },
    [loadListingReviews],
  );

  useEffect(() => {
    if (!initialListingId) return;
    const found =
      allActiveListings.find((i) => i.id === initialListingId) ||
      myListings.find((i) => i.id === initialListingId);
    if (found) {
      openListingDetail(found);
      onClearInitialListing?.();
    } else {
      void apiRequest<MarketplaceListing>(`/marketplace/listings/${initialListingId}`, {
        actor: activeActor,
        locale,
      })
        .then((res) => {
          openListingDetail(res);
        })
        .catch(() => {})
        .finally(() => {
          onClearInitialListing?.();
        });
    }
  }, [initialListingId, allActiveListings, myListings, openListingDetail, onClearInitialListing, activeActor, locale]);

  const applyCreateCategory = useCallback((nextCat: Exclude<MarketplaceCategory, 'ALL'>) => {
    setCCategory(nextCat);
    if (nextCat === 'DIGITAL') {
      setCType('DIGITAL');
      setCCondition('SERVICE');
    } else if (SERVICE_CATEGORIES.has(nextCat)) {
      setCType('SERVICE');
      setCCondition('SERVICE');
    } else {
      setCType('GOODS');
      setCCondition((prev) => (prev === 'SERVICE' ? 'NEW' : prev));
    }
  }, []);

  const resetCreateForm = useCallback(() => {
    setEditingListingId(null);
    setCTitle('');
    setCCategory('ELECTRONICS');
    setCCondition('NEW');
    setCType('GOODS');
    setCPriceBdt('1500');
    setCDiscountPercent('0');
    setCStockQuantity('10');
    setCDeliveryInsideDhaka('60');
    setCDeliveryOutsideDhaka('120');
    setCColors([]);
    setCColorInput('');
    setCColorImages({});
    setCSizes([]);
    setCSizeInput('');
    setCLocation('Dhaka, Bangladesh');
    setCDescription('');
    setCImageUrl('');
    setCMediaUrls([]);
    setCExtraUrlInput('');
    setCBoostEnabled(false);
    setCBoostTierIdx(1);
  }, []);

  const openCreateModalWithCategory = useCallback(
    (prefillCategory?: MarketplaceCategory) => {
      if (!isSignedIn) {
        onRequireSignIn();
        return;
      }
      resetCreateForm();
      if (prefillCategory && prefillCategory !== 'ALL') {
        applyCreateCategory(prefillCategory);
      }
      setCreateOpen(true);
    },
    [isSignedIn, onRequireSignIn, resetCreateForm, applyCreateCategory],
  );

  const openEditListingModal = useCallback(
    (item: MarketplaceListing) => {
      if (!isSignedIn) {
        onRequireSignIn();
        return;
      }
      const existingColors = Array.isArray(item.colors) ? item.colors : [];
      const existingGallery = Array.from(
        new Set(
          [
            ...(item.imageUrl ? [item.imageUrl] : []),
            ...(Array.isArray(item.mediaUrls) ? item.mediaUrls : []),
          ].filter(Boolean),
        ),
      ).slice(0, 8);
      setEditingListingId(item.id);
      setCTitle(item.title);
      setCCategory(
        ((item.category || 'GENERAL').toUpperCase() as Exclude<MarketplaceCategory, 'ALL'>) ||
          'GENERAL',
      );
      setCCondition((item.condition as MarketplaceCondition) || 'NEW');
      setCType(item.listingType || 'GOODS');
      setCPriceBdt(String(item.priceBdt || Math.max(0, Math.round((item.priceUsd || 0) * 110))));
      setCDiscountPercent(String(Math.min(95, Math.max(0, Number(item.discountPercent ?? 0)))));
      setCStockQuantity(String(Math.max(0, Number(item.stockQuantity ?? 10))));
      setCDeliveryInsideDhaka(String(Math.max(0, Number(item.deliveryChargeInsideDhaka ?? 60))));
      setCDeliveryOutsideDhaka(String(Math.max(0, Number(item.deliveryChargeOutsideDhaka ?? 120))));
      setCColors(existingColors);
      setCColorInput('');
      setCColorImages(
        item.colorImages && typeof item.colorImages === 'object' ? { ...item.colorImages } : {},
      );
      setCSizes(Array.isArray(item.sizes) ? item.sizes : []);
      setCSizeInput('');
      setCLocation(item.location || 'Dhaka, Bangladesh');
      setCDescription(item.description || '');
      setCImageUrl(item.imageUrl || existingGallery[0] || '');
      setCMediaUrls(existingGallery);
      setCExtraUrlInput('');
      setCBoostEnabled(false);
      setCreateOpen(true);
    },
    [isSignedIn, onRequireSignIn],
  );

  const toggleFormColor = useCallback((val: string) => {
    const clean = val.trim().slice(0, 32);
    if (!clean) return;
    setCColors((prev) =>
      prev.some((c) => c.toLowerCase() === clean.toLowerCase())
        ? prev.filter((c) => c.toLowerCase() !== clean.toLowerCase())
        : prev.length < 20
        ? [...prev, clean]
        : prev,
    );
  }, []);

  const addCustomColors = useCallback(() => {
    const parts = cColorInput
      .split(',')
      .map((s) => s.trim().slice(0, 32))
      .filter(Boolean);
    if (parts.length === 0) return;
    setCColors((prev) => {
      const next = [...prev];
      for (const part of parts) {
        if (next.length >= 20) break;
        if (!next.some((c) => c.toLowerCase() === part.toLowerCase())) {
          next.push(part);
        }
      }
      return next;
    });
    setCColorInput('');
  }, [cColorInput]);

  const toggleFormSize = useCallback((val: string) => {
    const clean = val.trim().slice(0, 32);
    if (!clean) return;
    setCSizes((prev) =>
      prev.some((s) => s.toLowerCase() === clean.toLowerCase())
        ? prev.filter((s) => s.toLowerCase() !== clean.toLowerCase())
        : prev.length < 20
        ? [...prev, clean]
        : prev,
    );
  }, []);

  const addCustomSizes = useCallback(() => {
    const parts = cSizeInput
      .split(',')
      .map((s) => s.trim().slice(0, 32))
      .filter(Boolean);
    if (parts.length === 0) return;
    setCSizes((prev) => {
      const next = [...prev];
      for (const part of parts) {
        if (next.length >= 20) break;
        if (!next.some((s) => s.toLowerCase() === part.toLowerCase())) {
          next.push(part);
        }
      }
      return next;
    });
    setCSizeInput('');
  }, [cSizeInput]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    try {
      const compressed = await Promise.all(
        files.slice(0, 8).map((file) => compressProfileImage(file, 1000)),
      );
      setCMediaUrls((prev) => {
        const merged = Array.from(new Set([...prev, ...compressed])).slice(0, 8);
        setCImageUrl((cur) => cur || merged[0] || '');
        return merged;
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to process image', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleAddGalleryUrl = () => {
    const clean = cExtraUrlInput.trim();
    if (!clean) return;
    setCMediaUrls((prev) => {
      const merged = Array.from(new Set([...prev, clean])).slice(0, 8);
      setCImageUrl((cur) => cur || merged[0] || '');
      return merged;
    });
    setCExtraUrlInput('');
  };

  const handleColorPhotoUpload = async (color: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressProfileImage(file, 1000);
      setCColorImages((prev) => ({ ...prev, [color]: dataUrl }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to process color image', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();

    // Verify seller provided a photo for every selected color
    const cleanColorImages: Record<string, string> = {};
    const missingColorPhotos: string[] = [];
    for (const color of cColors) {
      const img = (cColorImages[color] || '').trim();
      if (!img) {
        missingColorPhotos.push(color);
      } else {
        cleanColorImages[color] = img;
      }
    }
    if (missingColorPhotos.length > 0) {
      onToast(
        locale === 'bn'
          ? `সবগুলো কালারের ছবি দিন। বাকি আছে: ${missingColorPhotos.join(', ')}`
          : `Please upload or add a photo for every selected color: ${missingColorPhotos.join(', ')}`,
        'error',
      );
      return;
    }

    setSubmittingCreate(true);
    try {
      const safePriceBdt = Math.max(0, Math.round(Number(cPriceBdt) || 0));
      const safeDiscount = Math.min(95, Math.max(0, Math.round(Number(cDiscountPercent) || 0)));
      const safeStock = Math.min(1000000, Math.max(0, Math.round(Number(cStockQuantity) || 0)));
      const safeInsideDhaka = Math.min(50000, Math.max(0, Math.round(Number(cDeliveryInsideDhaka) || 0)));
      const safeOutsideDhaka = Math.min(50000, Math.max(0, Math.round(Number(cDeliveryOutsideDhaka) || 0)));
      const combinedMedia = Array.from(
        new Set(
          [
            ...(cImageUrl.trim() ? [cImageUrl.trim()] : []),
            ...cMediaUrls.map((u) => u.trim()),
          ].filter(Boolean),
        ),
      ).slice(0, 8);
      const firstColorImg = Object.values(cleanColorImages)[0] || '';
      const coverUrl = cImageUrl.trim() || combinedMedia[0] || firstColorImg;

      if (editingListingId !== null) {
        await apiRequest(`/marketplace/listings/${editingListingId}`, {
          method: 'PATCH',
          body: {
            listingType: cType,
            category: cCategory,
            condition: cCondition,
            title: cTitle.trim(),
            description: cDescription.trim(),
            priceBdt: safePriceBdt,
            discountPercent: safeDiscount,
            stockQuantity: safeStock,
            colors: cColors,
            sizes: cSizes,
            deliveryChargeInsideDhaka: safeInsideDhaka,
            deliveryChargeOutsideDhaka: safeOutsideDhaka,
            location: cLocation.trim() || 'Dhaka, Bangladesh',
            imageUrl: coverUrl,
            mediaUrls: combinedMedia,
            colorImages: cleanColorImages,
          },
          actor: activeActor,
          locale,
        });
        resetCreateForm();
        setCreateOpen(false);
        await Promise.all([onRefresh(), loadSellerAndOrders()]);
        onToast(
          locale === 'bn'
            ? 'পণ্যের তথ্য, কালার ছবি, স্টক ও ডেলিভারি চার্জ আপডেট হয়েছে!'
            : 'Listing details, color photos, stock & delivery charges updated!',
        );
        return;
      }

      const tier = BOOST_TIERS[cBoostTierIdx] ?? BOOST_TIERS[1];
      await apiRequest('/marketplace/listings', {
        method: 'POST',
        body: {
          listingType: cType,
          category: cCategory,
          condition: cCondition,
          title: cTitle.trim(),
          description: cDescription.trim(),
          priceBdt: safePriceBdt,
          discountPercent: safeDiscount,
          stockQuantity: safeStock,
          colors: cColors,
          sizes: cSizes,
          deliveryChargeInsideDhaka: safeInsideDhaka,
          deliveryChargeOutsideDhaka: safeOutsideDhaka,
          location: cLocation.trim() || 'Dhaka, Bangladesh',
          imageUrl: coverUrl,
          mediaUrls: combinedMedia,
          colorImages: cleanColorImages,
          impactTag: cBoostEnabled ? 'Ad Marketplace Promoted' : 'SOMAJ Marketplace',
          boostBudgetBdt: cBoostEnabled ? tier.budgetBdt : 0,
          boostDurationDays: tier.days,
        },
        actor: activeActor,
        locale,
      });
      const wasBoosted = cBoostEnabled;
      resetCreateForm();
      setCreateOpen(false);
      await Promise.all([onRefresh(), loadSellerAndOrders()]);
      onToast(
        wasBoosted
          ? locale === 'bn'
            ? 'পণ্য প্রকাশ ও এড মার্কেটপ্লেসে প্রমোট করা হয়েছে!'
            : 'Listing published and promoted in Ad Marketplace!'
          : locale === 'bn'
          ? 'মার্কেটপ্লেসে আপনার পণ্য যুক্ত হয়েছে!'
          : 'Listing published to SOMAJ Marketplace!',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Publish failed', 'error');
    } finally {
      setSubmittingCreate(false);
    }
  };

  const handleToggleSave = async (listing: MarketplaceListing, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ saved: boolean }>(`/marketplace/listings/${listing.id}/save`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      setSavedOverrides((prev) => ({ ...prev, [listing.id]: res.saved }));
      if (selectedListing?.id === listing.id) {
        setSelectedListing((prev) => (prev ? { ...prev, isSaved: res.saved } : null));
      }
      onToast(
        res.saved
          ? locale === 'bn'
            ? 'পণ্যটি সেভ তালিকায় রাখা হয়েছে।'
            : 'Saved to your Marketplace bookmarks.'
          : locale === 'bn'
          ? 'সেভ তালিকা থেকে সরানো হয়েছে।'
          : 'Removed from saved listings.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save item', 'error');
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedListing) return;
    if (!isSignedIn) return onRequireSignIn();

    const codDeliveryChargeBdt =
      deliveryZone === 'INSIDE_DHAKA'
        ? Math.max(0, Number(selectedListing.deliveryChargeInsideDhaka ?? 60))
        : Math.max(0, Number(selectedListing.deliveryChargeOutsideDhaka ?? 120));

    const needsWalletPin =
      (paymentMethod === 'WALLET' ||
        (paymentMethod === 'COD' && codDeliveryChargeBdt > 0 && codDeliveryMethod === 'WALLET')) &&
      data.account?.user.hasWalletPin;

    if (needsWalletPin && !walletPin.trim()) {
      onToast(
        locale === 'bn'
          ? 'ওয়ালেট পেমেন্ট অনুমোদনের জন্য আপনার পিন দিন।'
          : 'Enter your Wallet Security PIN to authorize payment.',
        'error',
      );
      return;
    }

    if (
      paymentMethod === 'COD' &&
      codDeliveryChargeBdt > 0 &&
      codDeliveryMethod === 'WALLET' &&
      walletBalance < codDeliveryChargeBdt
    ) {
      onToast(
        locale === 'bn'
          ? `ডেলিভারি চার্জ ৳${codDeliveryChargeBdt} পরিশোধের জন্য ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই। বিকাশ/নগদ/রকেট/উপায় বেছে নিন অথবা ওয়ালেটে টাকা যোগ করুন।`
          : `Insufficient wallet balance for the ৳${codDeliveryChargeBdt} COD delivery charge. Switch to Online Pay (bKash/Nagad/Rocket/Upay) or add money to your wallet.`,
        'error',
      );
      return;
    }

    setPlacingOrder(true);
    try {
      const shouldUseGateway =
        paymentMethod === 'ONLINE_GATEWAY' ||
        (paymentMethod === 'COD' && codDeliveryChargeBdt > 0 && codDeliveryMethod === 'ONLINE_GATEWAY');

      if (shouldUseGateway) {
        const res = await apiRequest<{
          intent: PaymentIntentItem;
          providerInfo: PaymentProviderMeta;
        }>('/payments/intents', {
          method: 'POST',
          body: {
            purpose: 'MARKETPLACE_ORDER',
            paymentMode: paymentMethod === 'COD' ? 'COD_DELIVERY_CHARGE' : 'FULL',
            deliveryZone,
            provider: gatewayProvider,
            listingId: selectedListing.id,
            quantity: orderQuantity,
            selectedColor,
            selectedSize,
            couponCode: appliedCoupon?.code || '',
            deliveryAddress: deliveryAddress.trim(),
            contactPhone: contactPhone.trim(),
            note: orderNote.trim(),
          },
          actor: activeActor,
          locale,
        });
        setDeliveryAddress('');
        setContactPhone('');
        setOrderNote('');
        setCouponInput('');
        setAppliedCoupon(null);
        setSelectedListing(null);
        setActiveCheckout({ intent: res.intent, providerInfo: res.providerInfo });
        return;
      }

      await apiRequest(`/marketplace/listings/${selectedListing.id}/order`, {
        method: 'POST',
        body: {
          paymentMethod,
          deliveryZone: paymentMethod === 'COD' ? deliveryZone : undefined,
          deliveryChargeMethod:
            paymentMethod === 'COD' && codDeliveryChargeBdt > 0 ? 'WALLET' : undefined,
          quantity: orderQuantity,
          selectedColor,
          selectedSize,
          couponCode: appliedCoupon?.code || '',
          deliveryAddress: deliveryAddress.trim(),
          contactPhone: contactPhone.trim(),
          note: orderNote.trim(),
          walletPin:
            paymentMethod === 'WALLET' ||
            (paymentMethod === 'COD' && codDeliveryChargeBdt > 0 && codDeliveryMethod === 'WALLET')
              ? walletPin.trim() || undefined
              : undefined,
        },
        actor: activeActor,
        locale,
      });
      setDeliveryAddress('');
      setContactPhone('');
      setOrderNote('');
      setWalletPin('');
      setCouponInput('');
      setAppliedCoupon(null);
      setSelectedListing(null);
      await Promise.all([onRefresh(), loadSellerAndOrders()]);
      setTab('orders');
      onToast(
        locale === 'bn'
          ? 'অর্ডার সফলভাবে সম্পন্ন হয়েছে! অর্ডারস ট্যাবে বিস্তারিত দেখুন।'
          : 'Order placed successfully! Check the Orders tab for updates.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Order failed', 'error');
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleApplyPdpCoupon = async () => {
    if (!selectedListing || !couponInput.trim()) return;
    setValidatingCoupon(true);
    try {
      const { finalPriceBdt } = getListingPricing(selectedListing);
      const subtotalBdt = finalPriceBdt * orderQuantity;
      const res = await apiRequest<AppliedCouponState>('/marketplace/coupons/validate', {
        method: 'POST',
        body: {
          code: couponInput.trim().toUpperCase(),
          sellerUserId: selectedListing.sellerUserId || undefined,
          subtotalBdt,
        },
        actor: activeActor,
        locale,
      });
      setAppliedCoupon(res);
      onToast(
        locale === 'bn'
          ? `কুপন ${res.code} প্রয়োগ হয়েছে (৳${res.discountBdt.toLocaleString()} ছাড়)!`
          : `Coupon ${res.code} applied (৳${res.discountBdt.toLocaleString()} off)!`,
      );
    } catch (err) {
      setAppliedCoupon(null);
      onToast(err instanceof Error ? err.message : 'Invalid coupon', 'error');
    } finally {
      setValidatingCoupon(false);
    }
  };

  const addToCart = useCallback(
    (item: MarketplaceListing, qty = 1, color = '', size = '') => {
      if (currentUserId && item.sellerUserId === currentUserId) {
        onToast(
          locale === 'bn' ? 'আপনার নিজের পণ্য কার্টে যোগ করা যাবে না।' : 'You cannot add your own product to cart.',
          'error',
        );
        return;
      }
      const stock = Math.max(0, Number(item.stockQuantity ?? 10));
      if (stock <= 0 || item.status === 'SOLD') {
        onToast(locale === 'bn' ? 'পণ্যটি স্টক আউট।' : 'This product is out of stock.', 'error');
        return;
      }
      const chosenColor = color || item.colors?.[0] || '';
      const chosenSize = size || item.sizes?.[0] || '';
      const { finalPriceBdt } = getListingPricing(item);
      const itemImg =
        (chosenColor && item.colorImages?.[chosenColor]) ||
        item.imageUrl ||
        item.mediaUrls?.[0] ||
        '';
      setCartItems((prev) => {
        const idx = prev.findIndex(
          (ci) =>
            ci.listingId === item.id &&
            ci.selectedColor === chosenColor &&
            ci.selectedSize === chosenSize,
        );
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            quantity: Math.min(stock, next[idx].quantity + qty),
          };
          return next;
        }
        return [
          ...prev,
          {
            listingId: item.id,
            title: item.title,
            imageUrl: itemImg,
            priceBdt: finalPriceBdt,
            stockQuantity: stock,
            sellerUserId: item.sellerUserId,
            sellerName: item.sellerName,
            deliveryInside: Math.max(0, Number(item.deliveryChargeInsideDhaka ?? 60)),
            deliveryOutside: Math.max(0, Number(item.deliveryChargeOutsideDhaka ?? 120)),
            quantity: Math.min(stock, qty),
            selectedColor: chosenColor,
            selectedSize: chosenSize,
          },
        ];
      });
      onToast(
        locale === 'bn'
          ? `"${item.title}" কার্টে যোগ হয়েছে!`
          : `Added "${item.title}" to cart!`,
      );
    },
    [currentUserId, locale, onToast],
  );

  const handleApplyCartCoupon = async () => {
    if (!cartCouponInput.trim() || cartItems.length === 0) return;
    setCartValidatingCoupon(true);
    try {
      const sellerIds = Array.from(
        new Set(cartItems.map((c) => c.sellerUserId).filter((id): id is number => Boolean(id))),
      );
      const subtotalBdt = cartItems.reduce((s, c) => s + c.priceBdt * c.quantity, 0);
      const res = await apiRequest<AppliedCouponState>('/marketplace/coupons/validate', {
        method: 'POST',
        body: {
          code: cartCouponInput.trim().toUpperCase(),
          sellerUserIds: sellerIds,
          subtotalBdt,
        },
        actor: activeActor,
        locale,
      });
      setCartAppliedCoupon(res);
      onToast(
        locale === 'bn'
          ? `কুপন ${res.code} প্রয়োগ হয়েছে (-৳${res.discountBdt.toLocaleString()})!`
          : `Coupon ${res.code} applied (-৳${res.discountBdt.toLocaleString()})!`,
      );
    } catch (err) {
      setCartAppliedCoupon(null);
      onToast(err instanceof Error ? err.message : 'Invalid coupon', 'error');
    } finally {
      setCartValidatingCoupon(false);
    }
  };

  const handleCheckoutCart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    if (cartItems.length === 0) return;
    setCheckingOutCart(true);
    try {
      await apiRequest('/marketplace/cart/checkout', {
        method: 'POST',
        body: {
          items: cartItems.map((c) => ({
            listingId: c.listingId,
            quantity: c.quantity,
            selectedColor: c.selectedColor,
            selectedSize: c.selectedSize,
          })),
          paymentMethod: cartPaymentMethod,
          deliveryZone: cartPaymentMethod === 'COD' ? cartDeliveryZone : undefined,
          deliveryChargeMethod: cartPaymentMethod === 'COD' ? 'WALLET' : undefined,
          couponCode: cartAppliedCoupon?.code || '',
          deliveryAddress: cartAddress.trim(),
          contactPhone: cartPhone.trim(),
          note: cartNote.trim(),
          walletPin: cartWalletPin.trim() || undefined,
        },
        actor: activeActor,
        locale,
      });
      setCartItems([]);
      setCartOpen(false);
      setCartAppliedCoupon(null);
      setCartCouponInput('');
      setCartWalletPin('');
      await Promise.all([onRefresh(), loadSellerAndOrders()]);
      setTab('orders');
      onToast(
        locale === 'bn'
          ? 'কার্টের সব অর্ডার সফলভাবে প্লেস হয়েছে!'
          : 'All cart orders placed successfully!',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cart checkout failed', 'error');
    } finally {
      setCheckingOutCart(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedListing) return;
    if (!isSignedIn) return onRequireSignIn();
    setSubmittingReview(true);
    try {
      await apiRequest(`/marketplace/listings/${selectedListing.id}/reviews`, {
        method: 'POST',
        body: {
          rating: reviewRating,
          comment: reviewComment.trim(),
          imageUrls: reviewImages,
        },
        actor: activeActor,
        locale,
      });
      setReviewComment('');
      setReviewImages([]);
      await Promise.all([loadListingReviews(selectedListing.id), onRefresh()]);
      onToast(
        locale === 'bn' ? 'আপনার রিভিউ সফলভাবে যুক্ত হয়েছে!' : 'Your review has been submitted!',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to submit review', 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleReviewPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    try {
      const compressed = await Promise.all(
        files.slice(0, 4).map((f) => compressProfileImage(f, 800)),
      );
      setReviewImages((prev) => Array.from(new Set([...prev, ...compressed])).slice(0, 4));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load photo', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    setSavingCoupon(true);
    try {
      const created = await apiRequest<MarketplaceCoupon>('/marketplace/coupons', {
        method: 'POST',
        body: {
          code: newCouponCode.trim().toUpperCase(),
          discountType: newCouponType,
          discountValue: Number(newCouponValue) || 10,
          minOrderBdt: Number(newCouponMinOrder) || 0,
          maxUses: Number(newCouponMaxUses) || 100,
        },
        actor: activeActor,
        locale,
      });
      setMyCoupons((prev) => [created, ...prev]);
      setNewCouponCode('');
      onToast(locale === 'bn' ? 'নতুন কুপন তৈরি হয়েছে!' : 'Promo coupon created!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create coupon', 'error');
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleToggleCoupon = async (coupon: MarketplaceCoupon) => {
    try {
      const updated = await apiRequest<MarketplaceCoupon>(`/marketplace/coupons/${coupon.id}`, {
        method: 'PATCH',
        body: { isActive: !coupon.isActive },
        actor: activeActor,
        locale,
      });
      setMyCoupons((prev) => prev.map((c) => (c.id === coupon.id ? updated : c)));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update coupon', 'error');
    }
  };

  const handleDeleteCoupon = async (couponId: number) => {
    try {
      await apiRequest(`/marketplace/coupons/${couponId}`, {
        method: 'DELETE',
        actor: activeActor,
        locale,
      });
      setMyCoupons((prev) => prev.filter((c) => c.id !== couponId));
      onToast(locale === 'bn' ? 'কুপন মুছে ফেলা হয়েছে।' : 'Coupon deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete coupon', 'error');
    }
  };

  const handleBoostListing = async () => {
    if (!boostTarget) return;
    setBoosting(true);
    try {
      const tier = BOOST_TIERS[boostTierIdx] ?? BOOST_TIERS[1];
      await apiRequest(`/marketplace/listings/${boostTarget.id}/boost`, {
        method: 'POST',
        body: { budgetBdt: tier.budgetBdt, durationDays: tier.days },
        actor: activeActor,
        locale,
      });
      setBoostTarget(null);
      await Promise.all([onRefresh(), loadSellerAndOrders()]);
      onToast(
        locale === 'bn'
          ? `এড মার্কেটপ্লেসে ${tier.days} দিনের জন্য প্রমোশন চালু হয়েছে!`
          : `Promoted in Ad Marketplace for ${tier.days} days!`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Boost failed', 'error');
    } finally {
      setBoosting(false);
    }
  };

  const handleUpdateListingStatus = async (listing: MarketplaceListing, nextStatus: 'ACTIVE' | 'SOLD') => {
    try {
      await apiRequest(`/marketplace/listings/${listing.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
        actor: activeActor,
        locale,
      });
      await Promise.all([onRefresh(), loadSellerAndOrders()]);
      onToast(
        nextStatus === 'SOLD'
          ? locale === 'bn'
            ? 'পণ্যটি Sold হিসেবে চিহ্নিত হয়েছে।'
            : 'Marked as Sold.'
          : locale === 'bn'
          ? 'পণ্যটি আবার Active করা হয়েছে।'
          : 'Listing re-activated.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleDeleteListing = async (listingId: number) => {
    try {
      await apiRequest(`/marketplace/listings/${listingId}`, {
        method: 'DELETE',
        actor: activeActor,
        locale,
      });
      await Promise.all([onRefresh(), loadSellerAndOrders()]);
      onToast(locale === 'bn' ? 'পণ্যটি মুছে ফেলা হয়েছে।' : 'Listing deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const handleUpdateOrderStatus = async (
    orderId: number,
    status: 'CONFIRMED' | 'DELIVERED' | 'COMPLETED' | 'CANCELLED',
    extra?: { courierName?: string; trackingCode?: string; reason?: string },
  ) => {
    setBusyOrderId(orderId);
    try {
      await apiRequest(`/marketplace/orders/${orderId}/status`, {
        method: 'PATCH',
        body: {
          status,
          courierName: extra?.courierName,
          trackingCode: extra?.trackingCode,
          reason: extra?.reason,
        },
        actor: activeActor,
        locale,
      });
      setShippingTargetOrderId(null);
      setShippingTrackingCode('');
      setCancelTargetOrderId(null);
      setCancelReasonInput('');
      await Promise.all([loadSellerAndOrders(), onRefresh()]);
      onToast(locale === 'bn' ? 'অর্ডারের অবস্থা আপডেট হয়েছে।' : `Order marked ${status}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update order', 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSubmitDispute = async (orderId: number) => {
    if (disputeReasonInput.trim().length < 5) {
      onToast(
        locale === 'bn'
          ? 'অভিযোগ বা রিটার্নের কারণ কমপক্ষে ৫ অক্ষরে লিখুন।'
          : 'Please enter at least 5 characters for your dispute reason.',
        'error',
      );
      return;
    }
    setBusyOrderId(orderId);
    try {
      await apiRequest(`/marketplace/orders/${orderId}/dispute`, {
        method: 'POST',
        body: { reason: disputeReasonInput.trim() },
        actor: activeActor,
        locale,
      });
      setDisputeTargetOrderId(null);
      setDisputeReasonInput('');
      await loadSellerAndOrders();
      onToast(
        locale === 'bn'
          ? 'রিটার্ন/অভিযোগ সেলারের কাছে পাঠানো হয়েছে।'
          : 'Return/dispute request sent to seller.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to submit dispute', 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleResolveDispute = async (orderId: number, action: 'APPROVE_REFUND' | 'RESOLVE') => {
    setBusyOrderId(orderId);
    try {
      await apiRequest(`/marketplace/orders/${orderId}/dispute`, {
        method: 'PATCH',
        body: { action },
        actor: activeActor,
        locale,
      });
      await Promise.all([loadSellerAndOrders(), onRefresh()]);
      onToast(
        action === 'APPROVE_REFUND'
          ? locale === 'bn'
            ? 'রিফান্ড অনুমোদন করা হয়েছে।'
            : 'Refund approved & processed.'
          : locale === 'bn'
          ? 'অভিযোগ সমাধান হয়েছে।'
          : 'Dispute resolved.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to resolve dispute', 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const renderListingImage = (item: MarketplaceListing, overrideSrc?: string) => {
    const src = overrideSrc || item.imageUrl || item.mediaUrls?.[0] || '';
    const failKey = `${item.id}:${src}`;
    if (src && !failedImages[failKey]) {
      return (
        <img
          src={src}
          alt={item.title}
          referrerPolicy="no-referrer"
          onError={() => setFailedImages((prev) => ({ ...prev, [failKey]: true }))}
          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
      );
    }
    const FallbackIcon = categoryIcon(item.category);
    return (
      <div className="w-full h-full bg-gradient-to-br from-slate-100 via-slate-50 to-slate-200 dark:from-[#0B192C] dark:via-[#102A43] dark:to-[#163452] flex items-center justify-center p-4">
        <div className="w-12 h-12 rounded-2xl bg-white/80 dark:bg-[#102A43]/80 border border-slate-200/70 dark:border-[#243B53] flex items-center justify-center">
          <FallbackIcon className="w-6 h-6 text-[#2563EB] dark:text-[#14B8A6]" />
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Storefront Header & Primary Workspace Toolbar */}
      <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-[#102A43] dark:text-white flex items-center gap-2.5">
              <Store className="w-6 h-6 text-[#2563EB]" />
              <span>
                {locale === 'bn' ? 'মার্কেটপ্লেস ও এড মার্কেট' : 'SOMAJ Marketplace'}
              </span>
            </h1>
            <p className="text-sm text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn'
                ? 'কেনাবেচা করুন, স্পন্সরড এড মার্কেট দেখুন এবং ওয়ালেট বা ক্যাশ অন ডেলিভারিতে অর্ডার করুন।'
                : 'Buy, sell, discover promoted marketplace ads, chat directly with sellers, and pay via Wallet or Cash on Delivery.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {isSignedIn && (
              <button
                type="button"
                onClick={onOpenWallet}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white whitespace-nowrap shrink-0"
              >
                <Wallet className="w-3.5 h-3.5 text-[#12B8A6]" />
                <span className="font-mono-tabular">৳{walletBalance.toLocaleString()}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white whitespace-nowrap shrink-0"
            >
              <ShoppingCart className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>{locale === 'bn' ? 'কার্ট' : 'Cart'}</span>
              {cartItems.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#2563EB] text-white text-[10px] font-bold font-mono-tabular leading-none">
                  {cartItems.reduce((s, c) => s + c.quantity, 0)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => openCreateModalWithCategory()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{locale === 'bn' ? 'পণ্য / এড পোস্ট করুন' : 'Sell / Post Ad'}</span>
            </button>
          </div>
        </div>

        {/* Workspace Mode Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-100 dark:border-[#243B53]">
          {[
            {
              id: 'browse' as MarketplaceTab,
              label: locale === 'bn' ? `সব পণ্য (${allActiveListings.length})` : `Browse All (${allActiveListings.length})`,
              icon: ShoppingBag,
            },
            {
              id: 'ads' as MarketplaceTab,
              label: locale === 'bn' ? `এড মার্কেটপ্লেস (${promotedCount})` : `Ad Marketplace (${promotedCount})`,
              icon: Megaphone,
            },
            {
              id: 'selling' as MarketplaceTab,
              label: locale === 'bn' ? `আমার লিস্টিং (${myListings.length})` : `Selling (${myListings.length})`,
              icon: Package,
            },
            {
              id: 'orders' as MarketplaceTab,
              label:
                locale === 'bn'
                  ? `অর্ডার (${buyerOrders.length + sellerOrders.length})`
                  : `Orders (${buyerOrders.length + sellerOrders.length})`,
              icon: Check,
            },
            {
              id: 'saved' as MarketplaceTab,
              label: locale === 'bn' ? 'সেভ করা' : 'Saved',
              icon: Bookmark,
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if ((item.id === 'selling' || item.id === 'orders' || item.id === 'saved') && !isSignedIn) {
                    onRequireSignIn();
                    return;
                  }
                  setTab(item.id);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#102A43] text-white dark:bg-[#2563EB]'
                    : 'text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#0B192C]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Search, Location, Category Dropdown, Price Range, Stock & Sort Controls */}
        {tab !== 'orders' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
              <div className="lg:col-span-4 relative">
                <Search className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    locale === 'bn'
                      ? 'ল্যাপটপ, বাইক, ফার্নিচার, সার্ভিস খুঁজুন...'
                      : 'Search electronics, vehicles, furniture, services...'
                  }
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                />
              </div>

              <div className="lg:col-span-3 relative">
                <MapPin className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  placeholder={locale === 'bn' ? 'লোকেশন (যেমন: ঢাকা, চট্টগ্রাম)' : 'Location (e.g. Dhaka, Chattogram)'}
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                />
              </div>

              <div className="lg:col-span-3 relative">
                <LayoutGrid className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  aria-label={locale === 'bn' ? 'প্রোডাক্ট ক্যাটাগরি' : 'Product category'}
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value as MarketplaceCategory)}
                  className="w-full appearance-none pl-9 pr-8 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                >
                  {CATEGORIES.map((cat) => {
                    const count = categoryCounts[cat.id] || 0;
                    const label = locale === 'bn' ? cat.bn : cat.en;
                    return (
                      <option key={cat.id} value={cat.id}>
                        {count > 0 ? `${label} (${count})` : label}
                      </option>
                    );
                  })}
                </select>
                <ChevronDown className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <div className="lg:col-span-2 relative">
                <select
                  aria-label="Sort marketplace items"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="w-full appearance-none pl-3 pr-8 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                >
                  <option value="featured">
                    {locale === 'bn' ? 'জনপ্রিয় ও স্পন্সরড' : 'Featured & Promoted'}
                  </option>
                  <option value="newest">{locale === 'bn' ? 'সর্বশেষ পোস্ট' : 'Newest First'}</option>
                  <option value="price_asc">
                    {locale === 'bn' ? 'দাম: কম থেকে বেশি' : 'Price: Low to High'}
                  </option>
                  <option value="price_desc">
                    {locale === 'bn' ? 'দাম: বেশি থেকে কম' : 'Price: High to Low'}
                  </option>
                </select>
                <ChevronDown className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min={0}
                value={minPriceBdt}
                onChange={(e) => setMinPriceBdt(e.target.value)}
                placeholder={locale === 'bn' ? 'সর্বনিম্ন ৳' : 'Min ৳'}
                className="w-28 px-3 py-1.5 text-xs font-mono-tabular rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
              />
              <input
                type="number"
                min={0}
                value={maxPriceBdt}
                onChange={(e) => setMaxPriceBdt(e.target.value)}
                placeholder={locale === 'bn' ? 'সর্বোচ্চ ৳' : 'Max ৳'}
                className="w-28 px-3 py-1.5 text-xs font-mono-tabular rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
              />
              <button
                type="button"
                onClick={() => setInStockOnly((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  inStockOnly
                    ? 'border-[#12B8A6] bg-[#12B8A6]/10 text-[#0F766E] dark:text-[#14B8A6]'
                    : 'border-slate-200 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8] hover:border-[#2563EB]'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>{locale === 'bn' ? 'শুধু স্টকে আছে' : 'In Stock Only'}</span>
              </button>
              {sellerFilter && (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-300 border border-[#2563EB]/30">
                  <span>
                    {locale === 'bn'
                      ? `সেলার স্টোর: ${sellerFilter.name}`
                      : `Seller: ${sellerFilter.name}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSellerFilter(null)}
                    aria-label="Clear seller filter"
                    className="hover:opacity-75"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {(searchQuery || locationFilter || selectedCategory !== 'ALL' || minPriceBdt || maxPriceBdt || inStockOnly || sellerFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setLocationFilter('');
                    setSelectedCategory('ALL');
                    setMinPriceBdt('');
                    setMaxPriceBdt('');
                    setInStockOnly(false);
                    setSellerFilter(null);
                  }}
                  className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8] hover:text-[#2563EB] px-2 py-1"
                >
                  {locale === 'bn' ? 'ফিল্টার মুছুন' : 'Reset filters'}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Seller Promo / Coupon Manager inside Selling Tab */}
      {tab === 'selling' && isSignedIn && (
        <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-[#2563EB]" />
              <h2 className="text-sm font-bold text-[#102A43] dark:text-white">
                {locale === 'bn'
                  ? `সেলার প্রোমো / কুপন কোড (${myCoupons.length})`
                  : `Seller Promo & Coupon Codes (${myCoupons.length})`}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setCouponsManagerOpen((v) => !v)}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white"
            >
              {couponsManagerOpen
                ? locale === 'bn'
                  ? 'বন্ধ করুন'
                  : 'Hide'
                : locale === 'bn'
                ? 'কুপন তৈরি / পরিচালনা করুন'
                : 'Manage Coupons'}
            </button>
          </div>

          {couponsManagerOpen && (
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-[#243B53]">
              <form onSubmit={(e) => void handleCreateCoupon(e)} className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <input
                  required
                  value={newCouponCode}
                  onChange={(e) => setNewCouponCode(e.target.value.toUpperCase())}
                  placeholder={locale === 'bn' ? 'কোড (EID15)' : 'Code (EID15)'}
                  className="col-span-2 sm:col-span-2 px-3 py-2 text-xs font-mono-tabular uppercase rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
                <select
                  value={newCouponType}
                  onChange={(e) => setNewCouponType(e.target.value as 'PERCENT' | 'FLAT_BDT')}
                  className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                >
                  <option value="PERCENT">{locale === 'bn' ? 'শতাংশ (%)' : 'Percent (%)'}</option>
                  <option value="FLAT_BDT">{locale === 'bn' ? 'টাকা (৳)' : 'Flat (৳)'}</option>
                </select>
                <input
                  type="number"
                  min={1}
                  required
                  value={newCouponValue}
                  onChange={(e) => setNewCouponValue(e.target.value)}
                  placeholder={newCouponType === 'PERCENT' ? '%' : '৳'}
                  title={locale === 'bn' ? 'ছাড়ের পরিমাণ' : 'Discount value'}
                  className="px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
                <input
                  type="number"
                  min={0}
                  value={newCouponMinOrder}
                  onChange={(e) => setNewCouponMinOrder(e.target.value)}
                  placeholder={locale === 'bn' ? 'মিনিমাম অর্ডার ৳' : 'Min order ৳'}
                  title={locale === 'bn' ? 'সর্বনিম্ন অর্ডার ৳' : 'Min order ৳'}
                  className="px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
                <button
                  type="submit"
                  disabled={savingCoupon}
                  className="px-3 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {savingCoupon ? '...' : locale === 'bn' ? 'যোগ করুন' : 'Create'}
                </button>
              </form>

              {myCoupons.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                  {myCoupons.map((cp) => (
                    <div key={cp.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold font-mono-tabular text-[#102A43] dark:text-white px-2 py-0.5 rounded bg-slate-100 dark:bg-[#0B192C]">
                          {cp.code}
                        </span>
                        <span className="text-[#526077] dark:text-[#9FB3C8] font-mono-tabular">
                          {cp.discountType === 'FLAT_BDT'
                            ? `৳${cp.discountValue} ছাড়`
                            : `${cp.discountValue}% ছাড়`}
                          {cp.minOrderBdt > 0 ? ` · Min ৳${cp.minOrderBdt}` : ''}
                          {` · ব্যবহৃত ${cp.usedCount}/${cp.maxUses}`}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleCoupon(cp)}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                            cp.isActive
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-[#0B192C] dark:text-slate-300'
                          }`}
                        >
                          {cp.isActive
                            ? locale === 'bn'
                              ? 'চালু'
                              : 'Active'
                            : locale === 'bn'
                            ? 'বন্ধ'
                            : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCoupon(cp.id)}
                          aria-label="Delete coupon"
                          className="p-1 text-[#526077] hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Orders Management View (Full Order Lifecycle, Courier Tracking, Disputes, Invoice) */}
      {tab === 'orders' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-[#102A43] dark:text-white">
              {locale === 'bn' ? 'আপনার কেনা অর্ডারসমূহ' : 'Your Purchases'}
            </h2>
            {loadingOrders ? (
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">Loading orders...</p>
            ) : buyerOrders.length === 0 ? (
              <p className="text-sm text-[#526077] dark:text-[#9FB3C8] py-4">
                {locale === 'bn'
                  ? 'আপনি এখনো কোনো পণ্য অর্ডার করেননি।'
                  : 'You have not placed any marketplace orders yet.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                {buyerOrders.map((ord) => {
                  const isBusy = busyOrderId === ord.id;
                  const canCancel = ['ESCROW_HELD', 'CONFIRMED'].includes(ord.status);
                  const canDispute = ['DELIVERED', 'COMPLETED'].includes(ord.status);
                  return (
                    <div key={ord.id} className="py-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-sm font-semibold text-[#102A43] dark:text-white leading-[1.55] break-words">
                            {ord.listingTitle || `Order #${ord.id}`}
                          </div>
                          <p className="text-xs leading-[1.55] text-[#526077] dark:text-[#9FB3C8] break-words">
                            {[
                              ord.sellerName,
                              ord.quantity && ord.quantity > 1 ? `×${ord.quantity}` : '',
                              ord.selectedColor,
                              ord.selectedSize,
                              ord.paymentMethod || 'WALLET',
                              ord.status,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          {(ord.couponCode || (ord.couponDiscountBdt ?? 0) > 0) && (
                            <p className="text-[11px] font-mono-tabular text-emerald-600 dark:text-emerald-400">
                              {locale === 'bn'
                                ? `কুপন ${ord.couponCode}: -৳${(ord.couponDiscountBdt ?? 0).toLocaleString()}`
                                : `Promo ${ord.couponCode}: -৳${(ord.couponDiscountBdt ?? 0).toLocaleString()}`}
                            </p>
                          )}
                          {ord.paymentMethod === 'COD' && (
                            <p className="text-[11px] leading-relaxed font-mono-tabular text-[#526077] dark:text-[#9FB3C8] break-words">
                              {ord.deliveryZone === 'OUTSIDE_DHAKA'
                                ? locale === 'bn'
                                  ? 'ঢাকা বিভাগের বাইরে'
                                  : 'Outside Dhaka'
                                : locale === 'bn'
                                ? 'ঢাকা বিভাগ'
                                : 'Inside Dhaka'}
                              {' · '}
                              {locale === 'bn'
                                ? `ডেলিভারি চার্জ ৳${(ord.deliveryChargeBdt ?? 0).toLocaleString()} পরিশোধিত`
                                : `Delivery ৳${(ord.deliveryChargeBdt ?? 0).toLocaleString()} paid`}
                              {ord.deliveryChargePaymentMethod ? ` (${ord.deliveryChargePaymentMethod})` : ''}
                              {' · '}
                              {locale === 'bn'
                                ? `ক্যাশে প্রদেয় ৳${(ord.codDueBdt ?? ord.amountBdt).toLocaleString()}`
                                : `COD due ৳${(ord.codDueBdt ?? ord.amountBdt).toLocaleString()}`}
                            </p>
                          )}
                          {(ord.courierName || ord.trackingCode) && (
                            <p className="text-[11px] leading-relaxed font-mono-tabular text-[#2563EB] dark:text-blue-300 flex items-center gap-1.5">
                              <Truck className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {[ord.courierName, ord.trackingCode ? `#${ord.trackingCode}` : '']
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </p>
                          )}
                          {ord.deliveryAddress && (
                            <p className="text-[11px] leading-relaxed text-[#526077] dark:text-[#9FB3C8] break-words">
                              {ord.deliveryAddress}
                            </p>
                          )}
                          {ord.disputeReason && (
                            <p className="text-[11px] leading-relaxed text-amber-700 dark:text-amber-300 break-words">
                              {locale === 'bn' ? 'অভিযোগ: ' : 'Dispute: '}
                              {ord.disputeReason}
                              {ord.disputeStatus ? ` (${ord.disputeStatus})` : ''}
                            </p>
                          )}
                          {ord.cancelledReason && (
                            <p className="text-[11px] leading-relaxed text-rose-600 dark:text-rose-400 break-words">
                              {locale === 'bn' ? 'বাতিলের কারণ: ' : 'Cancelled: '}
                              {ord.cancelledReason}
                            </p>
                          )}
                        </div>
                        <div className="text-right shrink-0 space-y-1.5">
                          <div className="text-sm font-bold font-mono-tabular text-[#102A43] dark:text-white">
                            ৳{(ord.amountBdt || ord.amountUsd * 110).toLocaleString()}
                          </div>
                          <button
                            type="button"
                            onClick={() => setInvoiceOrder(ord)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white"
                          >
                            <Printer className="w-3 h-3" />
                            <span>{locale === 'bn' ? 'ইনভয়েস' : 'Invoice'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {ord.status === 'DELIVERED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleUpdateOrderStatus(ord.id, 'COMPLETED')}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-[#16A34A] text-white whitespace-nowrap disabled:opacity-50"
                          >
                            {locale === 'bn' ? 'রিসিভড' : 'Confirm Received'}
                          </button>
                        )}
                        {(ord.status === 'DELIVERED' || ord.status === 'COMPLETED') && (
                          <button
                            type="button"
                            onClick={() => {
                              const target = allActiveListings.find((l) => l.id === ord.listingId);
                              if (target) {
                                openListingDetail(target, { scrollToReviews: true });
                              } else {
                                void apiRequest<MarketplaceListing>(`/marketplace/listings/${ord.listingId}`, {
                                  actor: activeActor,
                                  locale,
                                }).then((res) => openListingDetail(res, { scrollToReviews: true }));
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          >
                            <Star className="w-3 h-3" />
                            <span>{locale === 'bn' ? 'রিভিউ দিন' : 'Write Review'}</span>
                          </button>
                        )}
                        {canDispute && (
                          <button
                            type="button"
                            onClick={() => {
                              setDisputeTargetOrderId((cur) => (cur === ord.id ? null : ord.id));
                              setDisputeReasonInput('');
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300"
                          >
                            {locale === 'bn' ? 'রিটার্ন / অভিযোগ' : 'Return / Dispute'}
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTargetOrderId((cur) => (cur === ord.id ? null : ord.id));
                              setCancelReasonInput('');
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400"
                          >
                            {locale === 'bn' ? 'বাতিল করুন' : 'Cancel Order'}
                          </button>
                        )}
                      </div>

                      {cancelTargetOrderId === ord.id && (
                        <div className="p-2.5 rounded-lg bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-900 space-y-2">
                          <input
                            type="text"
                            value={cancelReasonInput}
                            onChange={(e) => setCancelReasonInput(e.target.value)}
                            placeholder={locale === 'bn' ? 'বাতিলের কারণ লিখুন (ঐচ্ছিক)' : 'Reason for cancellation (optional)'}
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#0B192C]"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setCancelTargetOrderId(null)}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 dark:border-[#243B53]"
                            >
                              {locale === 'bn' ? 'থাকুক' : 'Keep'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleUpdateOrderStatus(ord.id, 'CANCELLED', {
                                  reason: cancelReasonInput.trim(),
                                })
                              }
                              className="px-2.5 py-1 text-[11px] font-semibold rounded bg-rose-600 text-white"
                            >
                              {locale === 'bn' ? 'নিশ্চিত বাতিল' : 'Confirm Cancel'}
                            </button>
                          </div>
                        </div>
                      )}

                      {disputeTargetOrderId === ord.id && (
                        <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900 space-y-2">
                          <input
                            type="text"
                            value={disputeReasonInput}
                            onChange={(e) => setDisputeReasonInput(e.target.value)}
                            placeholder={locale === 'bn' ? 'সমস্যা বা রিটার্নের কারণ লিখুন (কমপক্ষে ৫ অক্ষর)' : 'Describe issue for return/dispute (min 5 chars)'}
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#0B192C]"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setDisputeTargetOrderId(null)}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 dark:border-[#243B53]"
                            >
                              {locale === 'bn' ? 'বাতিল' : 'Close'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSubmitDispute(ord.id)}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded bg-amber-600 text-white"
                            >
                              {locale === 'bn' ? 'অভিযোগ পাঠান' : 'Submit Dispute'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-[#102A43] dark:text-white">
              {locale === 'bn' ? 'বিক্রয় অর্ডার (ক্রেতাদের অর্ডার)' : 'Incoming Customer Orders'}
            </h2>
            {loadingOrders ? (
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">Loading sales...</p>
            ) : sellerOrders.length === 0 ? (
              <p className="text-sm text-[#526077] dark:text-[#9FB3C8] py-4">
                {locale === 'bn'
                  ? 'আপনার পণ্যের জন্য এখনো কোনো অর্ডার আসেনি।'
                  : 'No customer orders received on your listings yet.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                {sellerOrders.map((ord) => {
                  const isBusy = busyOrderId === ord.id;
                  const canCancel = ['ESCROW_HELD', 'CONFIRMED'].includes(ord.status);
                  return (
                    <div key={ord.id} className="py-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-sm font-semibold text-[#102A43] dark:text-white leading-[1.55] break-words">
                            {ord.listingTitle || `Order #${ord.id}`}
                          </div>
                          <p className="text-xs leading-[1.55] text-[#526077] dark:text-[#9FB3C8] break-words">
                            {[
                              ord.buyerName,
                              ord.quantity && ord.quantity > 1 ? `×${ord.quantity}` : '',
                              ord.selectedColor,
                              ord.selectedSize,
                              ord.paymentMethod || 'WALLET',
                              ord.status,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          {(ord.couponCode || (ord.couponDiscountBdt ?? 0) > 0) && (
                            <p className="text-[11px] font-mono-tabular text-emerald-600 dark:text-emerald-400">
                              {locale === 'bn'
                                ? `কুপন ${ord.couponCode}: -৳${(ord.couponDiscountBdt ?? 0).toLocaleString()}`
                                : `Promo ${ord.couponCode}: -৳${(ord.couponDiscountBdt ?? 0).toLocaleString()}`}
                            </p>
                          )}
                          {ord.paymentMethod === 'COD' && (
                            <p className="text-[11px] leading-relaxed font-mono-tabular text-[#526077] dark:text-[#9FB3C8] break-words">
                              {ord.deliveryZone === 'OUTSIDE_DHAKA'
                                ? locale === 'bn'
                                  ? 'ঢাকা বিভাগের বাইরে'
                                  : 'Outside Dhaka'
                                : locale === 'bn'
                                ? 'ঢাকা বিভাগ'
                                : 'Inside Dhaka'}
                              {' · '}
                              {locale === 'bn'
                                ? `অগ্রিম চার্জ ৳${(ord.deliveryChargeBdt ?? 0).toLocaleString()} পরিশোধিত`
                                : `Delivery ৳${(ord.deliveryChargeBdt ?? 0).toLocaleString()} prepaid`}
                              {' · '}
                              {locale === 'bn'
                                ? `ডেলিভারিতে সংগ্রহ ৳${(ord.codDueBdt ?? ord.amountBdt).toLocaleString()}`
                                : `Collect COD ৳${(ord.codDueBdt ?? ord.amountBdt).toLocaleString()}`}
                            </p>
                          )}
                          {(ord.courierName || ord.trackingCode) && (
                            <p className="text-[11px] leading-relaxed font-mono-tabular text-[#2563EB] dark:text-blue-300 flex items-center gap-1.5">
                              <Truck className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {[ord.courierName, ord.trackingCode ? `#${ord.trackingCode}` : '']
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </p>
                          )}
                          {(ord.deliveryAddress || ord.contactPhone) && (
                            <p className="text-[11px] leading-relaxed text-[#526077] dark:text-[#9FB3C8] break-words">
                              {ord.contactPhone ? `${ord.contactPhone} · ` : ''}
                              {ord.deliveryAddress}
                            </p>
                          )}
                          {ord.disputeReason && (
                            <p className="text-[11px] leading-relaxed text-amber-700 dark:text-amber-300 break-words">
                              {locale === 'bn' ? 'ক্রেতার অভিযোগ: ' : 'Buyer Dispute: '}
                              {ord.disputeReason}
                              {ord.disputeStatus ? ` (${ord.disputeStatus})` : ''}
                            </p>
                          )}
                          {ord.cancelledReason && (
                            <p className="text-[11px] leading-relaxed text-rose-600 dark:text-rose-400 break-words">
                              {locale === 'bn' ? 'বাতিলের কারণ: ' : 'Cancelled: '}
                              {ord.cancelledReason}
                            </p>
                          )}
                        </div>
                        <div className="text-right shrink-0 space-y-1.5">
                          <div className="text-sm font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                            +৳{(ord.amountBdt || ord.amountUsd * 110).toLocaleString()}
                          </div>
                          <button
                            type="button"
                            onClick={() => setInvoiceOrder(ord)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white"
                          >
                            <Printer className="w-3 h-3" />
                            <span>{locale === 'bn' ? 'ইনভয়েস' : 'Invoice'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {ord.status === 'ESCROW_HELD' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleUpdateOrderStatus(ord.id, 'CONFIRMED')}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-emerald-600 text-white whitespace-nowrap disabled:opacity-50"
                          >
                            {locale === 'bn' ? 'অর্ডার কনফার্ম' : 'Confirm Order'}
                          </button>
                        )}
                        {(ord.status === 'ESCROW_HELD' || ord.status === 'CONFIRMED') && (
                          <button
                            type="button"
                            onClick={() => {
                              setShippingTargetOrderId((cur) => (cur === ord.id ? null : ord.id));
                              setShippingCourier('Steadfast');
                              setShippingTrackingCode('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-[#2563EB] text-white whitespace-nowrap"
                          >
                            <Truck className="w-3 h-3" />
                            <span>{locale === 'bn' ? 'ডেলিভার্ড দিন' : 'Mark Delivered'}</span>
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTargetOrderId((cur) => (cur === ord.id ? null : ord.id));
                              setCancelReasonInput('');
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400"
                          >
                            {locale === 'bn' ? 'বাতিল করুন' : 'Cancel'}
                          </button>
                        )}
                        {ord.status === 'DISPUTED' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleResolveDispute(ord.id, 'APPROVE_REFUND')}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-rose-600 text-white disabled:opacity-50"
                            >
                              {locale === 'bn' ? 'রিফান্ড অনুমোদন' : 'Approve Refund'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleResolveDispute(ord.id, 'RESOLVE')}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-[#12B8A6] text-white disabled:opacity-50"
                            >
                              {locale === 'bn' ? 'সমাধান করুন' : 'Resolve'}
                            </button>
                          </>
                        )}
                      </div>

                      {shippingTargetOrderId === ord.id && (
                        <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <select
                              value={shippingCourier}
                              onChange={(e) => setShippingCourier(e.target.value)}
                              className="px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                            >
                              {COURIER_OPTIONS.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={shippingTrackingCode}
                              onChange={(e) => setShippingTrackingCode(e.target.value)}
                              placeholder={locale === 'bn' ? 'ট্র্যাকিং কোড (ঐচ্ছিক)' : 'Tracking code (optional)'}
                              className="px-2.5 py-1.5 text-xs font-mono-tabular rounded border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setShippingTargetOrderId(null)}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 dark:border-[#243B53]"
                            >
                              {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleUpdateOrderStatus(ord.id, 'DELIVERED', {
                                  courierName: shippingCourier,
                                  trackingCode: shippingTrackingCode.trim(),
                                })
                              }
                              className="px-3 py-1 text-[11px] font-semibold rounded bg-[#2563EB] text-white"
                            >
                              {locale === 'bn' ? 'ডেলিভারি নিশ্চিত করুন' : 'Confirm Shipped / Delivered'}
                            </button>
                          </div>
                        </div>
                      )}

                      {cancelTargetOrderId === ord.id && (
                        <div className="p-2.5 rounded-lg bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-900 space-y-2">
                          <input
                            type="text"
                            value={cancelReasonInput}
                            onChange={(e) => setCancelReasonInput(e.target.value)}
                            placeholder={locale === 'bn' ? 'বাতিলের কারণ লিখুন (ঐচ্ছিক)' : 'Reason for cancellation (optional)'}
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#0B192C]"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setCancelTargetOrderId(null)}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 dark:border-[#243B53]"
                            >
                              {locale === 'bn' ? 'থাকুক' : 'Keep'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleUpdateOrderStatus(ord.id, 'CANCELLED', {
                                  reason: cancelReasonInput.trim(),
                                })
                              }
                              className="px-2.5 py-1 text-[11px] font-semibold rounded bg-rose-600 text-white"
                            >
                              {locale === 'bn' ? 'নিশ্চিত বাতিল' : 'Confirm Cancel'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : filteredListings.length === 0 ? (
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-10 text-center space-y-3">
          <ShoppingBag className="w-9 h-9 mx-auto text-[#526077] dark:text-[#9FB3C8]" />
          <h2 className="text-base font-bold text-[#102A43] dark:text-white">
            {locale === 'bn' ? 'এই ক্যাটাগরিতে এখনো কোনো পণ্য নেই' : 'No matching marketplace items'}
          </h2>
          <p className="text-xs text-[#526077] dark:text-[#9FB3C8] max-w-md mx-auto">
            {locale === 'bn'
              ? 'ফিল্টার পরিবর্তন করে সব পণ্য দেখুন অথবা এই ক্যাটাগরিতে আপনার নিজের নতুন পণ্য যোগ করুন।'
              : 'Try clearing search filters or list a new product, service, or promoted ad in this category.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setLocationFilter('');
                setSelectedCategory('ALL');
                setMinPriceBdt('');
                setMaxPriceBdt('');
                setInStockOnly(false);
                setSellerFilter(null);
                if (tab !== 'browse') setTab('browse');
              }}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white"
            >
              {locale === 'bn' ? 'সব পণ্য দেখুন' : 'Show All Products'}
            </button>
            <button
              type="button"
              onClick={() => openCreateModalWithCategory(selectedCategory)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {selectedCategory !== 'ALL'
                  ? locale === 'bn'
                    ? `${categoryLabel(selectedCategory, locale)} এ পণ্য দিন`
                    : `Sell in ${categoryLabel(selectedCategory, locale)}`
                  : locale === 'bn'
                  ? 'নতুন পণ্য যোগ করুন'
                  : 'Sell Product'}
              </span>
            </button>
          </div>
        </div>
      ) : (
        /* Responsive 1/2/3-Column Storefront Product Grid (generous spacing, zero overlapping or clipped Bengali text) */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {filteredListings.map((item) => {
            const isOwner = Boolean(currentUserId && item.sellerUserId === currentUserId);
            const { originalPriceBdt, discountPercent, finalPriceBdt } = getListingPricing(item);
            const stock = Math.max(0, Number(item.stockQuantity ?? 10));
            const isOutOfStock = stock <= 0 || item.status === 'SOLD';
            const colorCount = item.colors?.length ?? 0;
            const sizeCount = item.sizes?.length ?? 0;
            const insideCharge = Math.max(0, Number(item.deliveryChargeInsideDhaka ?? 60));
            const outsideCharge = Math.max(0, Number(item.deliveryChargeOutsideDhaka ?? 120));
            const activeCardColor = cardPreviewColors[item.id] || item.colors?.[0] || '';
            const cardPreviewSrc =
              (activeCardColor && item.colorImages?.[activeCardColor]) ||
              item.imageUrl ||
              item.mediaUrls?.[0] ||
              '';
            const variantSummary = [
              !isOutOfStock
                ? locale === 'bn'
                  ? `স্টক: ${stock}টি`
                  : `${stock} in stock`
                : locale === 'bn'
                ? 'স্টক শেষ'
                : 'Out of stock',
              colorCount > 0
                ? locale === 'bn'
                  ? `${colorCount} কালার`
                  : `${colorCount} colors`
                : '',
              sizeCount > 0
                ? locale === 'bn'
                  ? `${sizeCount} সাইজ`
                  : `${sizeCount} sizes`
                : '',
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <article
                key={item.id}
                onClick={() => openListingDetail(item)}
                className="group cursor-pointer bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden flex flex-col h-full transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md min-w-0"
              >
                {/* 4:3 Uniform Product Photo Area (Bookmark button only — no floating text over photo) */}
                <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-slate-100 dark:bg-[#0B192C]">
                  {renderListingImage(item, cardPreviewSrc)}
                  <button
                    type="button"
                    onClick={(e) => void handleToggleSave(item, e)}
                    aria-label={item.isSaved ? 'Remove saved listing' : 'Save listing'}
                    className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-xs transition-colors ${
                      item.isSaved
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-white/90 dark:bg-[#0B192C]/85 text-[#102A43] dark:text-white hover:bg-white'
                    }`}
                  >
                    <Bookmark className="w-4 h-4" />
                  </button>
                </div>

                {/* Card Details: Clean Normal-Flow Typography with Spacious Line-Height */}
                <div className="p-4 flex-1 flex flex-col gap-2.5 min-w-0">
                  <div className="flex items-baseline flex-wrap gap-x-2 gap-y-1 leading-relaxed">
                    <span className="text-lg font-bold font-mono-tabular text-[#102A43] dark:text-white">
                      ৳{finalPriceBdt.toLocaleString()}
                    </span>
                    {discountPercent > 0 && (
                      <span className="text-xs font-mono-tabular text-[#526077] dark:text-[#9FB3C8] line-through">
                        ৳{originalPriceBdt.toLocaleString()}
                      </span>
                    )}
                    {discountPercent > 0 && (
                      <span className="text-xs font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                        -{discountPercent}%
                      </span>
                    )}
                    {(item.reviewCount ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-xs font-semibold font-mono-tabular text-amber-600 dark:text-amber-400">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        {(item.avgRating ?? 0).toFixed(1)} ({item.reviewCount})
                      </span>
                    )}
                    {item.isPromoted && (
                      <span className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400">
                        · {locale === 'bn' ? 'স্পন্সরড' : 'Sponsored'}
                      </span>
                    )}
                  </div>

                  <h2 className="text-[15px] font-semibold leading-[1.65] [text-wrap:pretty] text-[#102A43] dark:text-white break-words group-hover:text-[#2563EB] dark:group-hover:text-blue-400">
                    {item.title}
                  </h2>

                  <p className="text-xs leading-[1.65] text-[#526077] dark:text-[#9FB3C8] break-words">
                    {categoryLabel(item.category, locale)} · {conditionLabel(item.condition, locale)} · {item.location}
                  </p>

                  {/* Interactive Color Swatches on Card (switches card photo when color has image) */}
                  {item.colors && item.colors.length > 0 && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex flex-wrap items-center gap-1.5"
                    >
                      {item.colors.slice(0, 7).map((color) => {
                        const hex = resolveColorHex(color);
                        const isSelected = activeCardColor === color;
                        const hasColorImg = Boolean(item.colorImages?.[color]);
                        return (
                          <button
                            key={color}
                            type="button"
                            title={color}
                            onClick={() =>
                              setCardPreviewColors((prev) => ({ ...prev, [item.id]: color }))
                            }
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium transition-colors ${
                              isSelected
                                ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-300'
                                : 'border-slate-200 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8]'
                            }`}
                          >
                            {hex && (
                              <span
                                aria-hidden="true"
                                className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                style={{ backgroundColor: hex }}
                              />
                            )}
                            <span>{color}</span>
                            {hasColorImg && <Camera className="w-2.5 h-2.5 opacity-60" />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <p
                    className={`text-xs leading-[1.65] tabular-nums break-words ${
                      !isOutOfStock
                        ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                        : 'text-rose-600 dark:text-rose-400 font-medium'
                    }`}
                  >
                    {variantSummary}
                  </p>

                  <p className="text-xs leading-[1.65] tabular-nums text-[#526077] dark:text-[#9FB3C8] break-words">
                    {locale === 'bn'
                      ? `COD ডেলিভারি: ঢাকা ৳${insideCharge} · বাইরে ৳${outsideCharge}`
                      : `COD Delivery: Dhaka ৳${insideCharge} · Outside ৳${outsideCharge}`}
                  </p>

                  <div className="pt-0.5 mt-auto flex items-center gap-1.5 min-w-0 text-xs leading-[1.65] text-[#526077] dark:text-[#9FB3C8]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSellerFilter({ userId: item.sellerUserId, name: item.sellerName });
                        if (tab !== 'browse') setTab('browse');
                      }}
                      title={locale === 'bn' ? 'এই সেলারের সব পণ্য দেখুন' : 'Filter by this seller'}
                      className="font-medium text-[#172B4D] dark:text-slate-200 hover:text-[#2563EB] hover:underline break-words text-left"
                    >
                      {item.sellerName}
                    </button>
                    {item.sellerVerified && <VerifiedBadge size="xs" locale={locale} />}
                  </div>
                </div>

                {/* Owner Management Actions inside Selling Tab or Quick Buy/Cart/Message Footer */}
                {tab === 'selling' && isOwner ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="px-4 pb-4 pt-3 mt-auto border-t border-slate-100 dark:border-[#243B53] flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditListingModal(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{locale === 'bn' ? 'এডিট' : 'Edit'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBoostTarget(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-400 hover:bg-[#2563EB]/20 whitespace-nowrap"
                      >
                        <Megaphone className="w-3.5 h-3.5" />
                        <span>
                          {item.isPromoted
                            ? locale === 'bn'
                              ? 'বুস্ট+'
                              : 'Extend'
                            : locale === 'bn'
                            ? 'বুস্ট'
                            : 'Boost'}
                        </span>
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdateListingStatus(
                            item,
                            item.status === 'SOLD' ? 'ACTIVE' : 'SOLD',
                          )
                        }
                        className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] whitespace-nowrap"
                      >
                        {item.status === 'SOLD'
                          ? locale === 'bn'
                            ? 'চালু'
                            : 'Relist'
                          : 'Sold'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteListing(item.id)}
                        aria-label="Delete listing"
                        className="p-1.5 rounded-lg text-[#526077] hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="px-4 pb-4 pt-3 mt-auto border-t border-slate-100 dark:border-[#243B53] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => openListingDetail(item)}
                      className="flex-1 py-2 px-3 text-xs font-semibold leading-normal rounded-lg bg-[#102A43] dark:bg-[#2563EB] text-white hover:opacity-95 whitespace-nowrap"
                    >
                      {isOwner
                        ? locale === 'bn'
                          ? 'বিস্তারিত'
                          : 'View'
                        : locale === 'bn'
                        ? 'অর্ডার / বিস্তারিত'
                        : 'Buy / Details'}
                    </button>
                    {!isOwner && !isOutOfStock && (
                      <button
                        type="button"
                        onClick={() =>
                          addToCart(item, 1, activeCardColor, item.sizes?.[0] || '')
                        }
                        aria-label={locale === 'bn' ? 'কার্টে দিন' : 'Add to cart'}
                        title={locale === 'bn' ? 'কার্টে যোগ করুন' : 'Add to cart'}
                        className="p-2 rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#2563EB] dark:text-blue-400 shrink-0"
                      >
                        <ShoppingCart className="w-4 h-4" />
                      </button>
                    )}
                    {!isOwner && item.sellerUserId && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isSignedIn) return onRequireSignIn();
                          onMessageUser(item.sellerUserId!);
                        }}
                        aria-label={`Message ${item.sellerName}`}
                        className="p-2 rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white shrink-0"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* PRODUCT DETAIL & CHECKOUT MODAL (Gallery, Per-Color Photos, Coupons, Cart & Verified Reviews) */}
      {selectedListing && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedListing(null)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl shadow-2xl"
          >
            <div className="grid grid-cols-1 md:grid-cols-2">
              {/* Left Sticky Photo + Gallery Thumbnail Strip */}
              <div className="bg-slate-100 dark:bg-[#0B192C] flex flex-col">
                <div className="aspect-[4/3] md:flex-1 md:min-h-[340px] relative overflow-hidden">
                  {renderListingImage(selectedListing, activeDetailImage)}
                </div>
                {(() => {
                  const galleryUrls = Array.from(
                    new Set(
                      [
                        ...(selectedListing.imageUrl ? [selectedListing.imageUrl] : []),
                        ...(Array.isArray(selectedListing.mediaUrls) ? selectedListing.mediaUrls : []),
                        ...Object.values(selectedListing.colorImages ?? {}),
                      ].filter(Boolean),
                    ),
                  );
                  if (galleryUrls.length <= 1) return null;
                  return (
                    <div className="p-2.5 flex items-center gap-2 overflow-x-auto border-t border-slate-200/70 dark:border-[#243B53]">
                      {galleryUrls.map((url, idx) => {
                        const isActive = (activeDetailImage || galleryUrls[0]) === url;
                        const matchingColor = Object.entries(selectedListing.colorImages ?? {}).find(
                          ([, cUrl]) => cUrl === url,
                        )?.[0];
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setActiveDetailImage(url);
                              if (matchingColor) setSelectedColor(matchingColor);
                            }}
                            title={matchingColor || `Photo ${idx + 1}`}
                            className={`w-14 h-14 rounded-lg overflow-hidden border-2 shrink-0 transition-all ${
                              isActive
                                ? 'border-[#2563EB] ring-2 ring-[#2563EB]/30'
                                : 'border-transparent opacity-75 hover:opacity-100'
                            }`}
                          >
                            <img
                              src={url}
                              alt={matchingColor || `Product thumbnail ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Right Contiguous Purchase & Seller Module */}
              <div className="p-5 sm:p-6 flex flex-col justify-between space-y-5">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      {selectedListing.isPromoted && (
                        <div className="text-xs font-semibold text-[#2563EB] dark:text-blue-400">
                          {locale === 'bn' ? 'এড মার্কেটপ্লেস · স্পন্সরড' : 'Sponsored Ad'}
                        </div>
                      )}
                      <div className="text-xs leading-relaxed text-[#526077] dark:text-[#9FB3C8]">
                        {categoryLabel(selectedListing.category, locale)} ·{' '}
                        {conditionLabel(selectedListing.condition, locale)} ·{' '}
                        {selectedListing.location}
                      </div>
                      <h2 className="text-xl font-bold text-[#102A43] dark:text-white mt-1 leading-snug break-words">
                        {selectedListing.title}
                      </h2>
                      {(selectedListing.reviewCount ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            reviewSectionRef.current?.scrollIntoView({ behavior: 'smooth' })
                          }
                          className="inline-flex items-center gap-1 text-xs font-semibold font-mono-tabular text-amber-600 dark:text-amber-400 hover:underline pt-0.5"
                        >
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          <span>
                            {(selectedListing.avgRating ?? 0).toFixed(1)} ·{' '}
                            {selectedListing.reviewCount}{' '}
                            {locale === 'bn' ? 'রিভিউ' : 'reviews'}
                          </span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedListing(null)}
                      aria-label="Close modal"
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] shrink-0"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {(() => {
                    const { originalPriceBdt, discountPercent, finalPriceBdt } =
                      getListingPricing(selectedListing);
                    const stock = Math.max(0, Number(selectedListing.stockQuantity ?? 10));
                    return (
                      <div className="space-y-1.5">
                        <div className="flex items-baseline gap-2.5 flex-wrap">
                          <span className="text-2xl font-extrabold font-mono-tabular text-[#102A43] dark:text-[#14B8A6]">
                            ৳{finalPriceBdt.toLocaleString()}
                          </span>
                          {discountPercent > 0 && (
                            <>
                              <span className="text-sm font-mono-tabular text-[#526077] dark:text-[#9FB3C8] line-through">
                                ৳{originalPriceBdt.toLocaleString()}
                              </span>
                              <span className="text-xs font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                                {locale === 'bn'
                                  ? `${discountPercent}% ছাড়`
                                  : `${discountPercent}% OFF`}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="text-xs font-mono-tabular">
                          {stock > 0 && selectedListing.status !== 'SOLD' ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              {locale === 'bn'
                                ? `স্টকে আছে: ${stock}টি`
                                : `In Stock: ${stock} available`}
                            </span>
                          ) : (
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">
                              {locale === 'bn' ? 'স্টক শেষ (Out of Stock)' : 'Out of Stock'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-mono-tabular text-[#526077] dark:text-[#9FB3C8]">
                          {locale === 'bn'
                            ? `ক্যাশ অন ডেলিভারি চার্জ: ঢাকা বিভাগ ৳${Math.max(0, Number(selectedListing.deliveryChargeInsideDhaka ?? 60)).toLocaleString()} · ঢাকা বিভাগের বাইরে ৳${Math.max(0, Number(selectedListing.deliveryChargeOutsideDhaka ?? 120)).toLocaleString()}`
                            : `COD Delivery Charge: Inside Dhaka ৳${Math.max(0, Number(selectedListing.deliveryChargeInsideDhaka ?? 60)).toLocaleString()} · Outside Dhaka ৳${Math.max(0, Number(selectedListing.deliveryChargeOutsideDhaka ?? 120)).toLocaleString()}`}
                        </p>
                      </div>
                    );
                  })()}

                  <p className="text-sm text-[#172B4D] dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {selectedListing.description}
                  </p>

                  {/* Color & Size Variant Selectors (Color swaps photo!) */}
                  {((selectedListing.colors && selectedListing.colors.length > 0) ||
                    (selectedListing.sizes && selectedListing.sizes.length > 0)) && (
                    <div className="space-y-3 pt-1">
                      {selectedListing.colors && selectedListing.colors.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-xs font-semibold text-[#102A43] dark:text-white">
                            {locale === 'bn' ? 'কালার নির্বাচন করুন' : 'Select Color'}
                            {selectedColor ? `: ${selectedColor}` : ''}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {selectedListing.colors.map((color) => {
                              const active = selectedColor === color;
                              const hex = resolveColorHex(color);
                              const cImg = selectedListing.colorImages?.[color];
                              return (
                                <button
                                  key={color}
                                  type="button"
                                  onClick={() => {
                                    setSelectedColor(color);
                                    if (cImg) setActiveDetailImage(cImg);
                                  }}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                                    active
                                      ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#2563EB] dark:text-white font-semibold'
                                      : 'border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-slate-200 hover:border-[#2563EB]'
                                  }`}
                                >
                                  {cImg ? (
                                    <img
                                      src={cImg}
                                      alt={color}
                                      className="w-4 h-4 rounded object-cover border border-slate-300 shrink-0"
                                    />
                                  ) : hex ? (
                                    <span
                                      aria-hidden="true"
                                      className="w-3 h-3 rounded-full border border-slate-300 dark:border-slate-500 shrink-0"
                                      style={{ backgroundColor: hex }}
                                    />
                                  ) : null}
                                  <span>{color}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {selectedListing.sizes && selectedListing.sizes.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-xs font-semibold text-[#102A43] dark:text-white">
                            {locale === 'bn' ? 'সাইজ নির্বাচন করুন' : 'Select Size'}
                            {selectedSize ? `: ${selectedSize}` : ''}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {selectedListing.sizes.map((size) => {
                              const active = selectedSize === size;
                              return (
                                <button
                                  key={size}
                                  type="button"
                                  onClick={() => setSelectedSize(size)}
                                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold font-mono-tabular transition-colors ${
                                    active
                                      ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                      : 'border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-slate-200 hover:border-[#2563EB]'
                                  }`}
                                >
                                  {size}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Seller Strip */}
                  <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] flex items-center justify-between gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedListing.actorId) {
                          setSelectedListing(null);
                          onOpenProfile(selectedListing.actorType, selectedListing.actorId);
                        }
                      }}
                      className="flex items-center gap-2.5 min-w-0 text-left group"
                    >
                      <div className="w-9 h-9 rounded-full overflow-hidden bg-[#102A43] text-white text-xs font-bold flex items-center justify-center shrink-0">
                        {selectedListing.sellerAvatarUrl ? (
                          <img
                            src={selectedListing.sellerAvatarUrl}
                            alt={selectedListing.sellerName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          selectedListing.sellerName.charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 text-xs font-bold text-[#102A43] dark:text-white group-hover:underline">
                          <span className="truncate">{selectedListing.sellerName}</span>
                          {selectedListing.sellerVerified && (
                            <VerifiedBadge size="xs" locale={locale} />
                          )}
                        </div>
                        {selectedListing.sellerHandle && (
                          <div className="text-[11px] font-mono-tabular text-[#526077] dark:text-[#9FB3C8]">
                            @{selectedListing.sellerHandle}
                          </div>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSellerFilter({
                            userId: selectedListing.sellerUserId,
                            name: selectedListing.sellerName,
                          });
                          setSelectedListing(null);
                          setTab('browse');
                        }}
                        className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white whitespace-nowrap"
                      >
                        {locale === 'bn' ? 'সেলারের সব পণ্য' : 'Storefront'}
                      </button>
                      {selectedListing.sellerUserId &&
                        selectedListing.sellerUserId !== currentUserId && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!isSignedIn) return onRequireSignIn();
                              const targetUid = selectedListing.sellerUserId!;
                              setSelectedListing(null);
                              onMessageUser(targetUid);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-400 hover:bg-[#2563EB]/20 whitespace-nowrap shrink-0"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>{locale === 'bn' ? 'মেসেজ' : 'Message'}</span>
                          </button>
                        )}
                    </div>
                  </div>
                </div>

                {/* Checkout Form for Buyers vs Edit/Boost Actions for Seller */}
                {currentUserId && selectedListing.sellerUserId === currentUserId ? (
                  <div className="pt-3 border-t border-slate-100 dark:border-[#243B53] flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const target = selectedListing;
                        setSelectedListing(null);
                        openEditListingModal(target);
                      }}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white whitespace-nowrap"
                    >
                      <Pencil className="w-4 h-4" />
                      <span>{locale === 'bn' ? 'এডিট / স্টক ও ডিসকাউন্ট' : 'Edit Product & Stock'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const target = selectedListing;
                        setSelectedListing(null);
                        setBoostTarget(target);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 whitespace-nowrap"
                    >
                      <Megaphone className="w-4 h-4" />
                      <span>{locale === 'bn' ? 'এড হিসেবে বুস্ট করুন' : 'Boost in Ad Marketplace'}</span>
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => void handlePlaceOrder(e)}
                    className="pt-3 border-t border-slate-100 dark:border-[#243B53] space-y-3"
                  >
                    {/* Quantity Stepper */}
                    {(() => {
                      const maxStock = Math.max(0, Number(selectedListing.stockQuantity ?? 10));
                      return (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                            {locale === 'bn' ? 'পরিমাণ (Quantity)' : 'Quantity'}
                          </span>
                          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]">
                            <button
                              type="button"
                              onClick={() => {
                                setOrderQuantity((q) => Math.max(1, q - 1));
                                setAppliedCoupon(null);
                              }}
                              disabled={orderQuantity <= 1}
                              aria-label="Decrease quantity"
                              className="p-1.5 text-[#102A43] dark:text-white disabled:opacity-40"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-3 text-xs font-bold font-mono-tabular text-[#102A43] dark:text-white">
                              {orderQuantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setOrderQuantity((q) => Math.min(Math.max(1, maxStock), q + 1));
                                setAppliedCoupon(null);
                              }}
                              disabled={orderQuantity >= maxStock}
                              aria-label="Increase quantity"
                              className="p-1.5 text-[#102A43] dark:text-white disabled:opacity-40"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Promo Coupon Box */}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                        placeholder={locale === 'bn' ? 'কুপন কোড (যদি থাকে)' : 'Promo / Coupon Code'}
                        className="flex-1 px-3 py-1.5 text-xs font-mono-tabular uppercase rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                      {appliedCoupon ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedCoupon(null);
                            setCouponInput('');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-rose-200 text-rose-600"
                        >
                          {locale === 'bn' ? 'বাদ দিন' : 'Remove'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={validatingCoupon || !couponInput.trim()}
                          onClick={() => void handleApplyPdpCoupon()}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#102A43] dark:bg-[#2563EB] text-white disabled:opacity-50"
                        >
                          {validatingCoupon ? '...' : locale === 'bn' ? 'প্রয়োগ' : 'Apply'}
                        </button>
                      )}
                    </div>
                    {appliedCoupon && (
                      <div className="text-[11px] font-semibold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                        {locale === 'bn'
                          ? `কুপন ${appliedCoupon.code} যুক্ত হয়েছে (-৳${appliedCoupon.discountBdt.toLocaleString()})`
                          : `Promo ${appliedCoupon.code} applied (-৳${appliedCoupon.discountBdt.toLocaleString()})`}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('WALLET')}
                        className={`p-2 rounded-xl border text-[11px] font-semibold text-left ${
                          paymentMethod === 'WALLET'
                            ? 'border-[#2563EB] bg-[#2563EB]/5 text-[#2563EB] dark:text-blue-400'
                            : 'border-slate-200 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8]'
                        }`}
                      >
                        {locale === 'bn' ? 'ওয়ালেট পে' : 'Wallet Pay'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('ONLINE_GATEWAY')}
                        className={`p-2 rounded-xl border text-[11px] font-semibold text-left inline-flex items-center gap-1 ${
                          paymentMethod === 'ONLINE_GATEWAY'
                            ? 'border-[#2563EB] bg-[#2563EB]/5 text-[#2563EB] dark:text-blue-400'
                            : 'border-slate-200 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8]'
                        }`}
                      >
                        <CreditCard className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {locale === 'bn' ? 'অনলাইন পে' : 'Online Pay'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('COD')}
                        className={`p-2 rounded-xl border text-[11px] font-semibold text-left ${
                          paymentMethod === 'COD'
                            ? 'border-[#2563EB] bg-[#2563EB]/5 text-[#2563EB] dark:text-blue-400'
                            : 'border-slate-200 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8]'
                        }`}
                      >
                        {locale === 'bn' ? 'ক্যাশ ডেলিভারি' : 'Cash (COD)'}
                      </button>
                    </div>

                    {(() => {
                      const insideCharge = Math.max(0, Number(selectedListing.deliveryChargeInsideDhaka ?? 60));
                      const outsideCharge = Math.max(0, Number(selectedListing.deliveryChargeOutsideDhaka ?? 120));
                      const selectedZoneCharge =
                        deliveryZone === 'INSIDE_DHAKA' ? insideCharge : outsideCharge;
                      const { finalPriceBdt } = getListingPricing(selectedListing);
                      const rawSubtotal = finalPriceBdt * orderQuantity;
                      const productSubtotal = Math.max(
                        1,
                        rawSubtotal - (appliedCoupon?.discountBdt ?? 0),
                      );
                      const outOfStock =
                        selectedListing.status === 'SOLD' ||
                        Math.max(0, Number(selectedListing.stockQuantity ?? 10)) <= 0;
                      const needsWalletPin =
                        (paymentMethod === 'WALLET' ||
                          (paymentMethod === 'COD' &&
                            selectedZoneCharge > 0 &&
                            codDeliveryMethod === 'WALLET')) &&
                        data.account?.user.hasWalletPin;
                      const codWalletShort =
                        paymentMethod === 'COD' &&
                        selectedZoneCharge > 0 &&
                        codDeliveryMethod === 'WALLET' &&
                        walletBalance < selectedZoneCharge;

                      return (
                        <>
                          {paymentMethod === 'COD' && (
                            <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 space-y-2.5">
                              <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                                {locale === 'bn'
                                  ? 'ডেলিভারি এলাকা নির্বাচন করুন (COD চার্জ প্রযোজ্য)'
                                  : 'Select Delivery Zone (COD Delivery Charge Required)'}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => setDeliveryZone('INSIDE_DHAKA')}
                                  className={`p-2.5 rounded-lg border text-left text-xs transition-colors ${
                                    deliveryZone === 'INSIDE_DHAKA'
                                      ? 'border-[#2563EB] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white font-semibold'
                                      : 'border-amber-200/80 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8]'
                                  }`}
                                >
                                  <div className="font-semibold">
                                    {locale === 'bn' ? 'ঢাকা বিভাগ' : 'Inside Dhaka Division'}
                                  </div>
                                  <div className="font-mono-tabular text-[11px] text-[#2563EB] dark:text-blue-400">
                                    {locale === 'bn'
                                      ? `চার্জ: ৳${insideCharge.toLocaleString()}`
                                      : `Charge: ৳${insideCharge.toLocaleString()}`}
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeliveryZone('OUTSIDE_DHAKA')}
                                  className={`p-2.5 rounded-lg border text-left text-xs transition-colors ${
                                    deliveryZone === 'OUTSIDE_DHAKA'
                                      ? 'border-[#2563EB] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white font-semibold'
                                      : 'border-amber-200/80 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8]'
                                  }`}
                                >
                                  <div className="font-semibold">
                                    {locale === 'bn' ? 'ঢাকা বিভাগের বাইরে' : 'Outside Dhaka Division'}
                                  </div>
                                  <div className="font-mono-tabular text-[11px] text-[#2563EB] dark:text-blue-400">
                                    {locale === 'bn'
                                      ? `চার্জ: ৳${outsideCharge.toLocaleString()}`
                                      : `Charge: ৳${outsideCharge.toLocaleString()}`}
                                  </div>
                                </button>
                              </div>

                              {selectedZoneCharge > 0 && (
                                <div className="space-y-2 pt-0.5">
                                  <p className="text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
                                    {locale === 'bn'
                                      ? `ক্যাশ অন ডেলিভারিতে অর্ডার করতে ডেলিভারি চার্জ ৳${selectedZoneCharge.toLocaleString()} অগ্রিম পরিশোধ করতে হবে (না দিলে অর্ডার হবে না)। পণ্য হাতে পেয়ে বাকি ৳${productSubtotal.toLocaleString()} ক্যাশে দেবেন।`
                                      : `To place a Cash on Delivery order, you must pay the ৳${selectedZoneCharge.toLocaleString()} delivery charge upfront. Remaining ৳${productSubtotal.toLocaleString()} is payable in cash on delivery.`}
                                  </p>

                                  <div className="grid grid-cols-2 gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setCodDeliveryMethod('ONLINE_GATEWAY')}
                                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold text-left ${
                                        codDeliveryMethod === 'ONLINE_GATEWAY'
                                          ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                          : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#0B192C] text-[#102A43] dark:text-white'
                                      }`}
                                    >
                                      {locale === 'bn' ? 'বিকাশ / নগদ / রকেট' : 'bKash / Nagad / Card'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setCodDeliveryMethod('WALLET')}
                                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold text-left ${
                                        codDeliveryMethod === 'WALLET'
                                          ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                          : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#0B192C] text-[#102A43] dark:text-white'
                                      }`}
                                    >
                                      {locale === 'bn'
                                        ? `ওয়ালেট (৳${walletBalance.toLocaleString()})`
                                        : `Wallet (৳${walletBalance.toLocaleString()})`}
                                    </button>
                                  </div>

                                  {codWalletShort && (
                                    <div className="text-[11px] text-rose-600 dark:text-rose-400 flex items-center justify-between gap-2">
                                      <span>
                                        {locale === 'bn'
                                          ? 'ওয়ালেটে ডেলিভারি চার্জ দেওয়ার মতো ব্যালেন্স নেই।'
                                          : 'Wallet balance is lower than the delivery charge.'}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedListing(null);
                                          onOpenWallet();
                                        }}
                                        className="font-bold underline shrink-0"
                                      >
                                        {locale === 'bn' ? 'টাকা যোগ করুন' : 'Add Money'}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {(paymentMethod === 'ONLINE_GATEWAY' ||
                            (paymentMethod === 'COD' &&
                              selectedZoneCharge > 0 &&
                              codDeliveryMethod === 'ONLINE_GATEWAY')) && (
                            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                              {(['BKASH', 'NAGAD', 'ROCKET', 'UPAY', 'CARD', 'BANK'] as PaymentProvider[]).map(
                                (prov) => (
                                  <button
                                    key={prov}
                                    type="button"
                                    onClick={() => setGatewayProvider(prov)}
                                    className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold ${
                                      gatewayProvider === prov
                                        ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                        : 'border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-white'
                                    }`}
                                  >
                                    {prov}
                                  </button>
                                ),
                              )}
                            </div>
                          )}

                          {needsWalletPin && (
                            <div className="relative">
                              <Key className="w-3.5 h-3.5 text-[#2563EB] absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="password"
                                inputMode="numeric"
                                maxLength={6}
                                required
                                value={walletPin}
                                onChange={(e) => setWalletPin(e.target.value.replace(/\D/g, ''))}
                                placeholder={locale === 'bn' ? 'ওয়ালেট নিরাপত্তা পিন *' : 'Wallet Security PIN *'}
                                className="w-full pl-8 pr-3 py-2 text-xs font-mono-tabular tracking-widest rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                              />
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              required
                              value={contactPhone}
                              onChange={(e) => setContactPhone(e.target.value)}
                              placeholder={locale === 'bn' ? 'মোবাইল নম্বর' : 'Contact Phone'}
                              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                            />
                            <input
                              type="text"
                              required
                              value={deliveryAddress}
                              onChange={(e) => setDeliveryAddress(e.target.value)}
                              placeholder={locale === 'bn' ? 'ডেলিভারি ঠিকানা' : 'Delivery Address'}
                              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                            />
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="submit"
                              disabled={placingOrder || outOfStock || codWalletShort}
                              className="flex-1 min-w-[180px] py-2.5 px-4 text-xs sm:text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
                            >
                              {outOfStock
                                ? locale === 'bn'
                                  ? 'স্টক শেষ'
                                  : 'Out of Stock'
                                : placingOrder
                                ? locale === 'bn'
                                  ? 'প্রক্রিয়াধীন...'
                                  : 'Processing...'
                                : paymentMethod === 'ONLINE_GATEWAY'
                                ? locale === 'bn'
                                  ? `লাইভ পেমেন্ট করুন (৳${productSubtotal.toLocaleString()})`
                                  : `Pay Live (৳${productSubtotal.toLocaleString()})`
                                : paymentMethod === 'COD'
                                ? selectedZoneCharge > 0
                                  ? locale === 'bn'
                                    ? `চার্জ ৳${selectedZoneCharge.toLocaleString()} দিয়ে COD অর্ডার`
                                    : `Pay ৳${selectedZoneCharge.toLocaleString()} Delivery & Place COD`
                                  : locale === 'bn'
                                  ? `COD অর্ডার (৳${productSubtotal.toLocaleString()})`
                                  : `Place COD Order (৳${productSubtotal.toLocaleString()})`
                                : locale === 'bn'
                                ? `অর্ডার করুন (৳${productSubtotal.toLocaleString()})`
                                : `Order Now (৳${productSubtotal.toLocaleString()})`}
                            </button>
                            {!outOfStock && (
                              <button
                                type="button"
                                onClick={() =>
                                  addToCart(selectedListing, orderQuantity, selectedColor, selectedSize)
                                }
                                title={locale === 'bn' ? 'কার্টে যোগ করুন' : 'Add to Cart'}
                                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white shrink-0"
                              >
                                <ShoppingCart className="w-4 h-4 text-[#2563EB]" />
                                <span>{locale === 'bn' ? 'কার্টে দিন' : 'Add to Cart'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => void handleToggleSave(selectedListing, e)}
                              aria-label="Save item"
                              className={`p-2.5 rounded-xl border shrink-0 ${
                                selectedListing.isSaved
                                  ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB]'
                                  : 'border-slate-200 dark:border-[#243B53]'
                              }`}
                            >
                              <Bookmark className="w-4 h-4" />
                            </button>
                          </div>
                        </>
                      );
                    })()}
                  </form>
                )}
              </div>
            </div>

            {/* Verified Customer Reviews Section inside PDP */}
            <div
              ref={reviewSectionRef}
              className="p-5 sm:p-6 border-t border-slate-100 dark:border-[#243B53] space-y-4 bg-[#F8FAFC]/60 dark:bg-[#0B192C]/40"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#102A43] dark:text-white flex items-center gap-2">
                  <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                  <span>
                    {locale === 'bn'
                      ? `ক্রেতাদের রিভিউ ও রেটিং (${listingReviews.length})`
                      : `Customer Reviews & Ratings (${listingReviews.length})`}
                  </span>
                </h3>
                {listingReviews.length > 0 && (
                  <span className="text-xs font-bold font-mono-tabular text-amber-600 dark:text-amber-400">
                    {(
                      listingReviews.reduce((s, r) => s + r.rating, 0) / listingReviews.length
                    ).toFixed(1)}{' '}
                    / 5.0
                  </span>
                )}
              </div>

              {/* Verified Buyer Review Submission Form */}
              {isSignedIn &&
                selectedListing.sellerUserId !== currentUserId &&
                buyerOrders.some(
                  (o) =>
                    o.listingId === selectedListing.id &&
                    ['DELIVERED', 'COMPLETED'].includes(o.status),
                ) && (
                  <form
                    onSubmit={(e) => void handleSubmitReview(e)}
                    className="p-3.5 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'আপনার রিভিউ লিখুন' : 'Rate & Review This Product'}
                      </span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setReviewRating(star)}
                            aria-label={`${star} stars`}
                            className="p-0.5"
                          >
                            <Star
                              className={`w-4 h-4 ${
                                star <= reviewRating
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-slate-300 dark:text-slate-600'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder={
                        locale === 'bn'
                          ? 'পণ্যের মান ও ডেলিভারি অভিজ্ঞতা লিখুন...'
                          : 'Share product quality & delivery experience...'
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] cursor-pointer hover:border-[#2563EB]">
                        <Camera className="w-3.5 h-3.5 text-[#2563EB]" />
                        <span>
                          {locale === 'bn' ? 'রিভিউ ছবি (ঐচ্ছিক)' : 'Add Photos'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={(e) => void handleReviewPhotoUpload(e)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={submittingReview}
                        className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {submittingReview
                          ? locale === 'bn'
                            ? 'জমা হচ্ছে...'
                            : 'Submitting...'
                          : locale === 'bn'
                          ? 'রিভিউ পোস্ট করুন'
                          : 'Post Review'}
                      </button>
                    </div>
                    {reviewImages.length > 0 && (
                      <div className="flex items-center gap-2 pt-1">
                        {reviewImages.map((img, i) => (
                          <div key={i} className="relative w-12 h-12 rounded-lg overflow-hidden border border-slate-200">
                            <img src={img} alt="Review upload" className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() =>
                                setReviewImages((prev) => prev.filter((_, idx) => idx !== i))
                              }
                              className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-slate-900/75 text-white flex items-center justify-center"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </form>
                )}

              {loadingReviews ? (
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">Loading reviews...</p>
              ) : listingReviews.length === 0 ? (
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'এই পণ্যের জন্য এখনো কোনো রিভিউ নেই।'
                    : 'No customer reviews for this product yet.'}
                </p>
              ) : (
                <div className="space-y-3">
                  {listingReviews.map((rev) => (
                    <div
                      key={rev.id}
                      className="p-3 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#102A43] dark:text-white">
                          {rev.reviewerName}
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-amber-500">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star
                              key={i}
                              className={`w-3 h-3 ${
                                i < rev.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                              }`}
                            />
                          ))}
                        </span>
                      </div>
                      {rev.comment && (
                        <p className="text-xs leading-relaxed text-[#172B4D] dark:text-slate-200 break-words">
                          {rev.comment}
                        </p>
                      )}
                      {rev.imageUrls && rev.imageUrls.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {rev.imageUrls.map((u, idx) => (
                            <img
                              key={idx}
                              src={u}
                              alt="Review"
                              className="w-16 h-16 rounded-lg object-cover border border-slate-200 dark:border-[#243B53]"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT LISTING MODAL */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setCreateOpen(false);
            resetCreateForm();
          }}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleCreateListing(e)}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#102A43] dark:text-white">
                {editingListingId !== null
                  ? locale === 'bn'
                    ? 'পণ্যের তথ্য, স্টক ও ডিসকাউন্ট আপডেট করুন'
                    : 'Edit Product, Variants & Stock'
                  : locale === 'bn'
                  ? 'মার্কেটপ্লেসে পণ্য বা বিজ্ঞাপন দিন'
                  : 'Create Marketplace Listing'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setCreateOpen(false);
                  resetCreateForm();
                }}
                aria-label="Close"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Multi-Image Product Gallery Upload / Preview (up to 8 photos) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn'
                    ? `পণ্যের ছবি গ্যালারি (${cMediaUrls.length}/৮)`
                    : `Product Gallery Photos (${cMediaUrls.length}/8)`}
                </span>
                {cMediaUrls.length < 8 && (
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-300"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{locale === 'bn' ? 'ছবি যোগ করুন' : 'Upload Photos'}</span>
                  </button>
                )}
              </div>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => void handlePhotoUpload(e)}
                className="hidden"
              />
              {cMediaUrls.length > 0 ? (
                <div className="grid grid-cols-4 gap-2">
                  {cMediaUrls.map((url, idx) => {
                    const isCover = (cImageUrl || cMediaUrls[0]) === url;
                    return (
                      <div
                        key={idx}
                        className={`relative aspect-square rounded-xl overflow-hidden border-2 ${
                          isCover
                            ? 'border-[#2563EB]'
                            : 'border-slate-200 dark:border-[#243B53]'
                        }`}
                      >
                        <img
                          src={url}
                          alt={`Gallery ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setCMediaUrls((prev) => {
                              const next = prev.filter((_, i) => i !== idx);
                              if (cImageUrl === url) setCImageUrl(next[0] || '');
                              return next;
                            });
                          }}
                          className="absolute top-1 right-1 p-1 rounded-full bg-slate-900/75 text-white"
                          aria-label="Remove photo"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        {!isCover ? (
                          <button
                            type="button"
                            onClick={() => setCImageUrl(url)}
                            className="absolute inset-x-1 bottom-1 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-semibold"
                          >
                            {locale === 'bn' ? 'মূল ছবি' : 'Cover'}
                          </button>
                        ) : (
                          <span className="absolute inset-x-1 bottom-1 py-0.5 rounded bg-[#2563EB] text-white text-[10px] font-semibold text-center">
                            {locale === 'bn' ? 'প্রধান' : 'Main'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="w-full py-5 rounded-xl border border-dashed border-slate-300 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] flex flex-col items-center justify-center gap-1.5 text-xs font-semibold text-[#526077] dark:text-[#9FB3C8] hover:border-[#2563EB]"
                >
                  <ImagePlus className="w-6 h-6 text-[#2563EB]" />
                  <span>
                    {locale === 'bn'
                      ? 'পণ্যের এক বা একাধিক ছবি আপলোড করুন'
                      : 'Upload one or more product photos'}
                  </span>
                </button>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={cExtraUrlInput}
                  onChange={(e) => setCExtraUrlInput(e.target.value)}
                  placeholder={locale === 'bn' ? 'অথবা ছবির URL দিন' : 'Or paste image URL'}
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
                <button
                  type="button"
                  onClick={handleAddGalleryUrl}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                >
                  {locale === 'bn' ? 'যোগ' : 'Add'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'পণ্যের নাম / শিরোনাম' : 'Title'}
                </span>
                <input
                  required
                  value={cTitle}
                  onChange={(e) => setCTitle(e.target.value)}
                  placeholder={locale === 'bn' ? 'যেমন: স্মার্টফোন, বাইক, বা টি-শার্ট' : 'What are you selling?'}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'ক্যাটাগরি' : 'Category'}
                </span>
                <select
                  value={cCategory}
                  onChange={(e) =>
                    applyCreateCategory(e.target.value as Exclude<MarketplaceCategory, 'ALL'>)
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                >
                  {CATEGORIES.filter((c) => c.id !== 'ALL').map((c) => (
                    <option key={c.id} value={c.id}>
                      {locale === 'bn' ? c.bn : c.en}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'অবস্থা (Condition)' : 'Condition'}
                </span>
                <select
                  value={cCondition}
                  onChange={(e) => setCCondition(e.target.value as MarketplaceCondition)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                >
                  {CONDITIONS.map((cond) => (
                    <option key={cond.id} value={cond.id}>
                      {locale === 'bn' ? cond.bn : cond.en}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'মূল দাম (৳ টাকায়)' : 'Regular Price (৳ BDT)'}
                </span>
                <input
                  type="number"
                  min={0}
                  required
                  value={cPriceBdt}
                  onChange={(e) => setCPriceBdt(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'ডিসকাউন্ট (%)' : 'Discount (%)'}
                </span>
                <input
                  type="number"
                  min={0}
                  max={95}
                  value={cDiscountPercent}
                  onChange={(e) => setCDiscountPercent(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2 text-sm font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              {/* Live Discounted Price Preview */}
              {Number(cDiscountPercent) > 0 && Number(cPriceBdt) > 0 && (
                <div className="sm:col-span-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs font-mono-tabular text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
                  <span>
                    {locale === 'bn'
                      ? `ডিসকাউন্টের পর বিক্রয় মূল্য (${Math.min(95, Math.max(0, Math.round(Number(cDiscountPercent) || 0)))}% ছাড়):`
                      : `Final Selling Price (${Math.min(95, Math.max(0, Math.round(Number(cDiscountPercent) || 0)))}% off):`}
                  </span>
                  <span className="font-bold text-sm">
                    ৳
                    {Math.max(
                      1,
                      Math.round(
                        Math.round(Number(cPriceBdt) || 0) *
                          (1 - Math.min(95, Math.max(0, Math.round(Number(cDiscountPercent) || 0))) / 100),
                      ),
                    ).toLocaleString()}
                  </span>
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'স্টক পরিমাণ (কত পিস আছে)' : 'Stock Quantity'}
                </span>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  required
                  value={cStockQuantity}
                  onChange={(e) => setCStockQuantity(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'লোকেশন' : 'Location'}
                </span>
                <input
                  required
                  value={cLocation}
                  onChange={(e) => setCLocation(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn'
                    ? 'ডেলিভারি চার্জ: ঢাকা বিভাগ (৳)'
                    : 'Delivery Charge: Inside Dhaka Division (৳)'}
                </span>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  required
                  value={cDeliveryInsideDhaka}
                  onChange={(e) => setCDeliveryInsideDhaka(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn'
                    ? 'ডেলিভারি চার্জ: ঢাকা বিভাগের বাইরে (৳)'
                    : 'Delivery Charge: Outside Dhaka Division (৳)'}
                </span>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  required
                  value={cDeliveryOutsideDhaka}
                  onChange={(e) => setCDeliveryOutsideDhaka(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>
            </div>

            {/* Product Colors Builder */}
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'কালার অপশন (ঐচ্ছিক)' : 'Available Colors (Optional)'}
                </span>
                {cColors.length > 0 && (
                  <span className="text-[11px] font-mono-tabular text-[#526077] dark:text-[#9FB3C8]">
                    {cColors.length} {locale === 'bn' ? 'নির্বাচিত' : 'selected'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {PRESET_COLORS.map((col) => {
                  const label = locale === 'bn' ? col.bn : col.en;
                  const active = cColors.some(
                    (c) =>
                      c.toLowerCase() === col.en.toLowerCase() ||
                      c.toLowerCase() === col.bn.toLowerCase(),
                  );
                  return (
                    <button
                      key={col.en}
                      type="button"
                      onClick={() => toggleFormColor(label)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-[#2563EB] bg-[#2563EB] text-white'
                          : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-slate-200 hover:border-[#2563EB]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-2.5 rounded-full border border-slate-300 dark:border-slate-500 shrink-0"
                        style={{ backgroundColor: col.hex }}
                      />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={cColorInput}
                  onChange={(e) => setCColorInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomColors();
                    }
                  }}
                  placeholder={
                    locale === 'bn'
                      ? 'কাস্টম কালার লিখুন (যেমন: মেরুন, গোল্ডেন)'
                      : 'Add custom color (e.g. Maroon, Rose Gold)'
                  }
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                />
                <button
                  type="button"
                  onClick={addCustomColors}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#102A43] dark:bg-[#2563EB] text-white whitespace-nowrap"
                >
                  {locale === 'bn' ? 'যোগ করুন' : 'Add'}
                </button>
              </div>

              {cColors.length > 0 && (
                <div className="space-y-2.5 pt-1 border-t border-slate-200 dark:border-[#243B53]">
                  <div className="flex flex-wrap gap-1.5">
                    {cColors.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => toggleFormColor(color)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#2563EB]/25 dark:text-blue-300 text-[11px] font-semibold"
                      >
                        <span>{color}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>

                  {/* Per-Color Mandatory Image Upload Slots */}
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[#102A43] dark:text-white flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-[#2563EB]" />
                      <span>
                        {locale === 'bn'
                          ? 'প্রতিটি কালারের ছবি দিন (সবগুলো কালারের ছবি আবশ্যক)'
                          : 'Photo for Each Color (Required for every selected color)'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {cColors.map((color) => {
                        const hex = resolveColorHex(color);
                        const colorImg = cColorImages[color] || '';
                        return (
                          <div
                            key={color}
                            className={`p-2.5 rounded-xl border bg-white dark:bg-[#102A43] space-y-2 ${
                              colorImg
                                ? 'border-emerald-300 dark:border-emerald-800'
                                : 'border-amber-300 dark:border-amber-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {hex && (
                                  <span
                                    aria-hidden="true"
                                    className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                                    style={{ backgroundColor: hex }}
                                  />
                                )}
                                <span className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                                  {color}
                                </span>
                              </div>
                              {colorImg ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCColorImages((prev) => {
                                      const next = { ...prev };
                                      delete next[color];
                                      return next;
                                    })
                                  }
                                  className="text-[11px] font-semibold text-rose-600"
                                >
                                  {locale === 'bn' ? 'মুছুন' : 'Remove'}
                                </button>
                              ) : (
                                <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                  {locale === 'bn' ? 'ছবি আবশ্যক' : 'Required'}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              {colorImg ? (
                                <img
                                  src={colorImg}
                                  alt={color}
                                  className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-[#243B53] shrink-0"
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-lg border border-dashed border-slate-300 dark:border-[#243B53] flex items-center justify-center shrink-0 text-[#526077]">
                                  <ImagePlus className="w-4 h-4" />
                                </div>
                              )}
                              <div className="flex-1 min-w-0 space-y-1">
                                <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-300 cursor-pointer hover:bg-[#2563EB]/20">
                                  <ImagePlus className="w-3 h-3" />
                                  <span>
                                    {colorImg
                                      ? locale === 'bn'
                                        ? 'বদলান'
                                        : 'Change'
                                      : locale === 'bn'
                                      ? 'ছবি আপলোড'
                                      : 'Upload Photo'}
                                  </span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) => void handleColorPhotoUpload(color, e)}
                                    className="hidden"
                                  />
                                </label>
                                <input
                                  type="url"
                                  value={colorImg.startsWith('data:') ? '' : colorImg}
                                  onChange={(e) =>
                                    setCColorImages((prev) => ({
                                      ...prev,
                                      [color]: e.target.value,
                                    }))
                                  }
                                  placeholder={locale === 'bn' ? 'অথবা ছবির URL' : 'Or image URL'}
                                  className="w-full px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Product Sizes Builder */}
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'সাইজ অপশন (ঐচ্ছিক)' : 'Available Sizes (Optional)'}
                </span>
                {cSizes.length > 0 && (
                  <span className="text-[11px] font-mono-tabular text-[#526077] dark:text-[#9FB3C8]">
                    {cSizes.length} {locale === 'bn' ? 'নির্বাচিত' : 'selected'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {PRESET_SIZES.map((sz) => {
                  const active = cSizes.some((s) => s.toLowerCase() === sz.toLowerCase());
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => toggleFormSize(sz)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold font-mono-tabular transition-colors ${
                        active
                          ? 'border-[#2563EB] bg-[#2563EB] text-white'
                          : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-slate-200 hover:border-[#2563EB]'
                      }`}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={cSizeInput}
                  onChange={(e) => setCSizeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomSizes();
                    }
                  }}
                  placeholder={
                    locale === 'bn'
                      ? 'কাস্টম সাইজ লিখুন (যেমন: 128GB, 44, 5L)'
                      : 'Add custom size (e.g. 128GB, 44, 5L)'
                  }
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                />
                <button
                  type="button"
                  onClick={addCustomSizes}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#102A43] dark:bg-[#2563EB] text-white whitespace-nowrap"
                >
                  {locale === 'bn' ? 'যোগ করুন' : 'Add'}
                </button>
              </div>

              {cSizes.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {cSizes.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => toggleFormSize(sz)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#2563EB]/25 dark:text-blue-300 text-[11px] font-semibold font-mono-tabular"
                    >
                      <span>{sz}</span>
                      <X className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                {locale === 'bn' ? 'ধরন' : 'Listing Type'}
              </span>
              <select
                value={cType}
                onChange={(e) =>
                  setCType(e.target.value as 'GOODS' | 'SERVICE' | 'DIGITAL' | 'BOUNTY')
                }
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              >
                <option value="GOODS">{locale === 'bn' ? 'পণ্য (Physical Product)' : 'Goods / Physical Product'}</option>
                <option value="SERVICE">{locale === 'bn' ? 'সার্ভিস' : 'Service'}</option>
                <option value="DIGITAL">{locale === 'bn' ? 'ডিজিটাল পণ্য' : 'Digital Asset'}</option>
                <option value="BOUNTY">{locale === 'bn' ? 'প্রজেক্ট বাউন্টি' : 'Project Bounty'}</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                {locale === 'bn' ? 'বিস্তারিত বিবরণ' : 'Description'}
              </span>
              <textarea
                required
                minLength={8}
                rows={3}
                value={cDescription}
                onChange={(e) => setCDescription(e.target.value)}
                placeholder={
                  locale === 'bn'
                    ? 'পণ্যের মান, ডেলিভারি সুবিধা ও বিস্তারিত তথ্য লিখুন...'
                    : 'Describe item condition, specs, and delivery options...'
                }
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
            </label>

            {/* Optional Ad Marketplace Boost (only when creating new listing) */}
            {editingListingId === null && (
              <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-2.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-[#102A43] dark:text-white">
                    <Sparkles className="w-4 h-4 text-[#2563EB]" />
                    <span>
                      {locale === 'bn'
                        ? 'এড মার্কেটপ্লেসে স্পন্সরড এড হিসেবে বুস্ট করুন'
                        : 'Boost in Ad Marketplace (Sponsored Placement)'}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={cBoostEnabled}
                    onChange={(e) => setCBoostEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-[#2563EB]"
                  />
                </label>

                {cBoostEnabled && (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {BOOST_TIERS.map((tier, idx) => (
                      <button
                        key={tier.budgetBdt}
                        type="button"
                        onClick={() => setCBoostTierIdx(idx)}
                        className={`p-2 rounded-lg border text-xs font-semibold font-mono-tabular ${
                          cBoostTierIdx === idx
                            ? 'border-[#2563EB] bg-[#2563EB] text-white'
                            : 'border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-white'
                        }`}
                      >
                        {locale === 'bn' ? tier.bn : tier.en}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setCreateOpen(false);
                  resetCreateForm();
                }}
                className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#243B53]"
              >
                {locale === 'bn' ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submittingCreate}
                className="px-5 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {submittingCreate
                  ? locale === 'bn'
                    ? 'সংরক্ষণ হচ্ছে...'
                    : 'Saving...'
                  : editingListingId !== null
                  ? locale === 'bn'
                    ? 'আপডেট করুন'
                    : 'Save Changes'
                  : locale === 'bn'
                  ? 'পাবলিশ করুন'
                  : 'Publish Listing'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SHOPPING CART DRAWER / CHECKOUT MODAL */}
      {cartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setCartOpen(false)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full overflow-y-auto bg-white dark:bg-[#102A43] border-l border-slate-200 dark:border-[#243B53] shadow-2xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-[#243B53]">
                <h2 className="text-base font-bold text-[#102A43] dark:text-white flex items-center gap-2">
                  <ShoppingCart className="w-5 h-5 text-[#2563EB]" />
                  <span>
                    {locale === 'bn'
                      ? `শপিং কার্ট (${cartItems.reduce((s, c) => s + c.quantity, 0)})`
                      : `Shopping Cart (${cartItems.reduce((s, c) => s + c.quantity, 0)})`}
                  </span>
                </h2>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  aria-label="Close cart"
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {cartItems.length === 0 ? (
                <div className="py-12 text-center space-y-2 text-xs text-[#526077] dark:text-[#9FB3C8]">
                  <ShoppingBag className="w-8 h-8 mx-auto opacity-60" />
                  <p>
                    {locale === 'bn'
                      ? 'আপনার কার্টে এখনো কোনো পণ্য নেই।'
                      : 'Your shopping cart is empty.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                  {cartItems.map((ci, idx) => (
                    <div key={`${ci.listingId}-${ci.selectedColor}-${ci.selectedSize}-${idx}`} className="py-3 flex gap-3">
                      <div className="w-16 h-16 rounded-lg overflow-hidden bg-slate-100 dark:bg-[#0B192C] shrink-0 flex items-center justify-center">
                        {ci.imageUrl ? (
                          <img src={ci.imageUrl} alt={ci.title} className="w-full h-full object-cover" />
                        ) : (
                          <ShoppingBag className="w-5 h-5 text-[#2563EB]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-semibold text-[#102A43] dark:text-white leading-snug break-words">
                          {ci.title}
                        </div>
                        <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                          {[ci.sellerName, ci.selectedColor, ci.selectedSize].filter(Boolean).join(' · ')}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-xs font-bold font-mono-tabular text-[#102A43] dark:text-white">
                            ৳{(ci.priceBdt * ci.quantity).toLocaleString()}
                          </span>
                          <div className="flex items-center gap-2">
                            <div className="inline-flex items-center rounded border border-slate-200 dark:border-[#243B53]">
                              <button
                                type="button"
                                onClick={() =>
                                  setCartItems((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, quantity: Math.max(1, item.quantity - 1) } : item,
                                    ),
                                  )
                                }
                                className="px-1.5 py-0.5 text-xs"
                              >
                                -
                              </button>
                              <span className="px-2 text-xs font-mono-tabular">{ci.quantity}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setCartItems((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, quantity: Math.min(item.stockQuantity, item.quantity + 1) }
                                        : item,
                                    ),
                                  )
                                }
                                className="px-1.5 py-0.5 text-xs"
                              >
                                +
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setCartItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="Remove cart item"
                              className="p-1 text-[#526077] hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {cartItems.length > 0 &&
              (() => {
                const subtotalBdt = cartItems.reduce((s, c) => s + c.priceBdt * c.quantity, 0);
                const sellerMaxCharge = new Map<string, number>();
                for (const ci of cartItems) {
                  const key = String(ci.sellerUserId ?? `anon-${ci.listingId}`);
                  const charge =
                    cartDeliveryZone === 'OUTSIDE_DHAKA' ? ci.deliveryOutside : ci.deliveryInside;
                  if ((sellerMaxCharge.get(key) ?? -1) < charge) {
                    sellerMaxCharge.set(key, charge);
                  }
                }
                const codDeliveryTotal = Array.from(sellerMaxCharge.values()).reduce(
                  (s, v) => s + v,
                  0,
                );
                const finalSubtotal = Math.max(
                  1,
                  subtotalBdt - (cartAppliedCoupon?.discountBdt ?? 0),
                );
                const walletNeeded =
                  cartPaymentMethod === 'WALLET' ? finalSubtotal : codDeliveryTotal;
                const cartWalletShort = isSignedIn && walletBalance < walletNeeded;

                return (
                  <form
                    onSubmit={(e) => void handleCheckoutCart(e)}
                    className="pt-4 border-t border-slate-200 dark:border-[#243B53] space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={cartCouponInput}
                        onChange={(e) => setCartCouponInput(e.target.value.toUpperCase())}
                        placeholder={locale === 'bn' ? 'প্রোমো / কুপন কোড' : 'Promo Code'}
                        className="flex-1 px-3 py-1.5 text-xs font-mono-tabular uppercase rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                      {cartAppliedCoupon ? (
                        <button
                          type="button"
                          onClick={() => {
                            setCartAppliedCoupon(null);
                            setCartCouponInput('');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-rose-200 text-rose-600"
                        >
                          {locale === 'bn' ? 'বাদ' : 'Remove'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={cartValidatingCoupon || !cartCouponInput.trim()}
                          onClick={() => void handleApplyCartCoupon()}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#102A43] dark:bg-[#2563EB] text-white"
                        >
                          {cartValidatingCoupon ? '...' : locale === 'bn' ? 'প্রয়োগ' : 'Apply'}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setCartPaymentMethod('WALLET')}
                        className={`p-2 rounded-lg border text-xs font-semibold ${
                          cartPaymentMethod === 'WALLET'
                            ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB]'
                            : 'border-slate-200 dark:border-[#243B53]'
                        }`}
                      >
                        {locale === 'bn' ? 'ওয়ালেট পে' : 'Pay via Wallet'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCartPaymentMethod('COD')}
                        className={`p-2 rounded-lg border text-xs font-semibold ${
                          cartPaymentMethod === 'COD'
                            ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB]'
                            : 'border-slate-200 dark:border-[#243B53]'
                        }`}
                      >
                        {locale === 'bn' ? 'ক্যাশ অন ডেলিভারি' : 'Cash (COD)'}
                      </button>
                    </div>

                    {cartPaymentMethod === 'COD' && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setCartDeliveryZone('INSIDE_DHAKA')}
                          className={`p-2 rounded-lg border text-[11px] font-semibold ${
                            cartDeliveryZone === 'INSIDE_DHAKA'
                              ? 'border-[#2563EB] bg-[#2563EB] text-white'
                              : 'border-slate-200 dark:border-[#243B53]'
                          }`}
                        >
                          {locale === 'bn' ? 'ঢাকা বিভাগ' : 'Inside Dhaka'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCartDeliveryZone('OUTSIDE_DHAKA')}
                          className={`p-2 rounded-lg border text-[11px] font-semibold ${
                            cartDeliveryZone === 'OUTSIDE_DHAKA'
                              ? 'border-[#2563EB] bg-[#2563EB] text-white'
                              : 'border-slate-200 dark:border-[#243B53]'
                          }`}
                        >
                          {locale === 'bn' ? 'ঢাকা বিভাগের বাইরে' : 'Outside Dhaka'}
                        </button>
                      </div>
                    )}

                    <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-xs font-mono-tabular space-y-1">
                      <div className="flex justify-between">
                        <span>{locale === 'bn' ? 'পণ্যের মূল্য:' : 'Subtotal:'}</span>
                        <span>৳{subtotalBdt.toLocaleString()}</span>
                      </div>
                      {cartAppliedCoupon && (
                        <div className="flex justify-between text-emerald-600">
                          <span>{locale === 'bn' ? 'কুপন ছাড়:' : 'Promo Discount:'}</span>
                          <span>-৳{cartAppliedCoupon.discountBdt.toLocaleString()}</span>
                        </div>
                      )}
                      {cartPaymentMethod === 'COD' && (
                        <div className="flex justify-between text-amber-700 dark:text-amber-300">
                          <span>
                            {locale === 'bn'
                              ? 'অগ্রিম ডেলিভারি চার্জ (ওয়ালেট):'
                              : 'Upfront Delivery (Wallet):'}
                          </span>
                          <span>৳{codDeliveryTotal.toLocaleString()}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold pt-1 border-t border-slate-200 dark:border-[#243B53]">
                        <span>
                          {cartPaymentMethod === 'COD'
                            ? locale === 'bn'
                              ? 'হাতে পেয়ে ক্যাশে প্রদেয়:'
                              : 'Cash Due on Delivery:'
                            : locale === 'bn'
                            ? 'মোট পরিশোধ:'
                            : 'Total Pay:'}
                        </span>
                        <span>৳{finalSubtotal.toLocaleString()}</span>
                      </div>
                    </div>

                    {cartWalletShort && (
                      <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-[11px] text-rose-600 dark:text-rose-400 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          {locale === 'bn'
                            ? `ওয়ালেটে কমপক্ষে ৳${walletNeeded.toLocaleString()} প্রয়োজন।`
                            : `Wallet needs ৳${walletNeeded.toLocaleString()}.`}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCartOpen(false);
                            onOpenWallet();
                          }}
                          className="font-bold underline shrink-0"
                        >
                          {locale === 'bn' ? 'টাকা যোগ করুন' : 'Add Money'}
                        </button>
                      </div>
                    )}

                    {data.account?.user.hasWalletPin && walletNeeded > 0 && (
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={cartWalletPin}
                        onChange={(e) => setCartWalletPin(e.target.value.replace(/\D/g, ''))}
                        placeholder={locale === 'bn' ? 'ওয়ালেট পিন *' : 'Wallet PIN *'}
                        className="w-full px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        required
                        value={cartPhone}
                        onChange={(e) => setCartPhone(e.target.value)}
                        placeholder={locale === 'bn' ? 'মোবাইল নম্বর' : 'Phone'}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                      <input
                        required
                        value={cartAddress}
                        onChange={(e) => setCartAddress(e.target.value)}
                        placeholder={locale === 'bn' ? 'ডেলিভারি ঠিকানা' : 'Delivery Address'}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </div>
                    <input
                      value={cartNote}
                      onChange={(e) => setCartNote(e.target.value)}
                      placeholder={locale === 'bn' ? 'অতিরিক্ত নোট (ঐচ্ছিক)' : 'Delivery note (optional)'}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    />

                    <button
                      type="submit"
                      disabled={checkingOutCart || cartWalletShort}
                      className="w-full py-2.5 px-4 text-xs sm:text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {checkingOutCart
                        ? locale === 'bn'
                          ? 'প্রক্রিয়াধীন...'
                          : 'Placing Orders...'
                        : locale === 'bn'
                        ? 'কার্ট অর্ডার কনফার্ম করুন'
                        : 'Confirm Cart Checkout'}
                    </button>
                  </form>
                );
              })()}
          </div>
        </div>
      )}

      {/* ORDER RECEIPT / INVOICE MODAL */}
      {invoiceOrder && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setInvoiceOrder(null)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#243B53] pb-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                  SOMAJ Marketplace Invoice
                </div>
                <h3 className="text-base font-bold text-[#102A43] dark:text-white">
                  Order #{invoiceOrder.id}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInvoiceOrder(null)}
                aria-label="Close invoice"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-[#172B4D] dark:text-slate-200">
              <div className="flex justify-between gap-2">
                <span className="text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'তারিখ:' : 'Date:'}
                </span>
                <span className="font-mono-tabular">
                  {new Date(invoiceOrder.createdAt).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'পণ্য:' : 'Product:'}
                </span>
                <span className="font-semibold text-right break-words">
                  {invoiceOrder.listingTitle}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'পরিমাণ ও ভ্যারিয়েন্ট:' : 'Qty & Variant:'}
                </span>
                <span className="font-mono-tabular">
                  {[
                    `×${invoiceOrder.quantity || 1}`,
                    invoiceOrder.selectedColor,
                    invoiceOrder.selectedSize,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'ক্রেতা / বিক্রেতা:' : 'Buyer / Seller:'}
                </span>
                <span>
                  {invoiceOrder.buyerName} ← {invoiceOrder.sellerName || 'Seller'}
                </span>
              </div>
              {(invoiceOrder.courierName || invoiceOrder.trackingCode) && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn' ? 'কুরিয়ার ও ট্র্যাকিং:' : 'Courier:'}
                  </span>
                  <span className="font-mono-tabular">
                    {[invoiceOrder.courierName, invoiceOrder.trackingCode].filter(Boolean).join(' · ')}
                  </span>
                </div>
              )}
              {invoiceOrder.deliveryAddress && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#526077] dark:text-[#9FB3C8] shrink-0">
                    {locale === 'bn' ? 'ঠিকানা:' : 'Address:'}
                  </span>
                  <span className="text-right break-words">
                    {invoiceOrder.contactPhone ? `${invoiceOrder.contactPhone} · ` : ''}
                    {invoiceOrder.deliveryAddress}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-100 dark:border-[#243B53] space-y-1 font-mono-tabular">
                {(invoiceOrder.couponDiscountBdt ?? 0) > 0 && (
                  <div className="flex justify-between text-emerald-600">
                    <span>Promo ({invoiceOrder.couponCode}):</span>
                    <span>-৳{invoiceOrder.couponDiscountBdt?.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>{locale === 'bn' ? 'পেমেন্ট মাধ্যম:' : 'Payment:'}</span>
                  <span>
                    {invoiceOrder.paymentMethod || 'WALLET'} · {invoiceOrder.status}
                  </span>
                </div>
                {invoiceOrder.paymentMethod === 'COD' && (
                  <div className="flex justify-between">
                    <span>{locale === 'bn' ? 'ক্যাশে প্রদেয়:' : 'COD Cash Due:'}</span>
                    <span>৳{(invoiceOrder.codDueBdt ?? invoiceOrder.amountBdt).toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-[#102A43] dark:text-white pt-1">
                  <span>{locale === 'bn' ? 'মোট অর্ডার মূল্য:' : 'Total Amount:'}</span>
                  <span>৳{(invoiceOrder.amountBdt || invoiceOrder.amountUsd * 110).toLocaleString()}</span>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{locale === 'bn' ? 'প্রিন্ট / PDF' : 'Print Invoice'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BOOST AD MODAL */}
      {boostTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setBoostTarget(null)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#102A43] dark:text-white flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-[#2563EB]" />
                <span>{locale === 'bn' ? 'এড মার্কেটপ্লেস বুস্ট' : 'Promote in Ad Marketplace'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setBoostTarget(null)}
                aria-label="Close"
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-[#526077] dark:text-[#9FB3C8]">
              {boostTarget.title} ·{' '}
              <span className="font-mono-tabular font-semibold">
                {locale === 'bn' ? 'ওয়ালেট ব্যালেন্স:' : 'Wallet Balance:'} ৳
                {walletBalance.toLocaleString()}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {BOOST_TIERS.map((tier, idx) => (
                <button
                  key={tier.budgetBdt}
                  type="button"
                  onClick={() => setBoostTierIdx(idx)}
                  className={`p-2.5 rounded-xl border text-xs font-semibold font-mono-tabular ${
                    boostTierIdx === idx
                      ? 'border-[#2563EB] bg-[#2563EB] text-white'
                      : 'border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-white'
                  }`}
                >
                  {locale === 'bn' ? tier.bn : tier.en}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2">
              {walletBalance < BOOST_TIERS[boostTierIdx].budgetBdt && (
                <button
                  type="button"
                  onClick={() => {
                    setBoostTarget(null);
                    onOpenWallet();
                  }}
                  className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-[#2563EB] text-[#2563EB]"
                >
                  {locale === 'bn' ? 'টাকা যোগ করুন' : 'Add Money'}
                </button>
              )}
              <button
                type="button"
                disabled={boosting || walletBalance < BOOST_TIERS[boostTierIdx].budgetBdt}
                onClick={() => void handleBoostListing()}
                className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {boosting
                  ? locale === 'bn'
                    ? 'চালু হচ্ছে...'
                    : 'Activating...'
                  : locale === 'bn'
                  ? 'বুস্ট চালু করুন'
                  : 'Launch Marketplace Ad'}
              </button>
            </div>
          </div>
        </div>
      )}
      <LiveCheckoutModal
        open={Boolean(activeCheckout)}
        intent={activeCheckout?.intent ?? null}
        providerInfo={activeCheckout?.providerInfo ?? null}
        locale={locale}
        activeActor={activeActor}
        onClose={() => setActiveCheckout(null)}
        onVerified={async () => {
          await Promise.all([onRefresh(), loadSellerAndOrders()]);
          setTab('orders');
        }}
        onToast={onToast}
      />
    </div>
  );
}
