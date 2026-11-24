import crypto from 'node:crypto';
import { Router, Request, Response } from 'express';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  auditLogs,
  marketplaceCoupons,
  marketplaceListings,
  marketplaceOrders,
  notifications,
  paymentIntents,
  paymentMethods,
  personalProfiles,
  userSessions,
  userSettings,
  userWallets,
  users,
  verificationSubscriptions,
  walletTransactions,
} from '../db/schema.ts';
import { AuthRequest, requireAuth } from '../middleware/auth.ts';
import {
  extractClientIp,
  financialRateLimiter,
  parseDeviceLabel,
} from '../middleware/security.ts';
import { hashPassword, verifyPassword } from '../lib/session-auth.ts';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  generateRecoveryCodes,
  generateTotpSecret,
  isValidWalletPinFormat,
  verifyTotpCode,
} from '../lib/totp.ts';
import {
  ensureUserSettings,
  ensureUserWallet,
  roundBdt,
  VERIFICATION_MONTHLY_FEE_BDT,
} from './settings-wallet-routes.ts';
import { broadcastNotification } from './realtime.ts';

export const securityPaymentRouter = Router();

const PAYMENT_PROVIDERS = ['BKASH', 'NAGAD', 'ROCKET', 'UPAY', 'CARD', 'BANK'] as const;

const PROVIDER_MERCHANT_META: Record<
  (typeof PAYMENT_PROVIDERS)[number],
  {
    labelEn: string;
    labelBn: string;
    merchantAccount: string;
    accountTypeEn: string;
    accountTypeBn: string;
    feeRatePercent: number;
    instructionsEn: string;
    instructionsBn: string;
  }
> = {
  BKASH: {
    labelEn: 'bKash (বিকাশ)',
    labelBn: 'বিকাশ (bKash)',
    merchantAccount: process.env.BKASH_MERCHANT_NUMBER || '01925688474',
    accountTypeEn: 'bKash Personal (Send Money)',
    accountTypeBn: 'বিকাশ পার্সোনাল (Send Money)',
    feeRatePercent: 0,
    instructionsEn: 'Open bKash App → Send Money → Enter 01925688474 & Amount → Enter TrxID below.',
    instructionsBn: 'বিকাশ অ্যাপ → Send Money → 01925688474 নাম্বার ও পরিমাণ দিয়ে সেন্ড মানি করুন → নিচে TrxID লিখে ভেরিফাই করুন।',
  },
  NAGAD: {
    labelEn: 'Nagad (নগদ)',
    labelBn: 'নগদ (Nagad)',
    merchantAccount: process.env.NAGAD_MERCHANT_NUMBER || '01925688474',
    accountTypeEn: 'Nagad Personal (Send Money)',
    accountTypeBn: 'নগদ পার্সোনাল (Send Money)',
    feeRatePercent: 0,
    instructionsEn: 'Open Nagad App → Send Money → Enter 01925688474 & Amount → Enter TrxID below.',
    instructionsBn: 'নগদ অ্যাপ → Send Money → 01925688474 নাম্বার ও পরিমাণ দিয়ে সেন্ড মানি করুন → নিচে TrxID লিখে ভেরিফাই করুন।',
  },
  ROCKET: {
    labelEn: 'Rocket (রকেট)',
    labelBn: 'রকেট (Rocket)',
    merchantAccount: process.env.ROCKET_MERCHANT_NUMBER || '01925688474',
    accountTypeEn: 'Rocket Personal (Send Money)',
    accountTypeBn: 'রকেট পার্সোনাল (Send Money)',
    feeRatePercent: 0,
    instructionsEn: 'Open Rocket App → Send Money → Enter 01925688474 & Amount → Enter TrxID below.',
    instructionsBn: 'রকেট অ্যাপ → Send Money → 01925688474 নাম্বার ও পরিমাণ দিয়ে সেন্ড মানি করুন → নিচে TrxID লিখে ভেরিফাই করুন।',
  },
  UPAY: {
    labelEn: 'Upay (উপায়)',
    labelBn: 'উপায় (Upay)',
    merchantAccount: process.env.UPAY_MERCHANT_NUMBER || '01925688474',
    accountTypeEn: 'Upay Personal (Send Money)',
    accountTypeBn: 'উপায় পার্সোনাল (Send Money)',
    feeRatePercent: 0,
    instructionsEn: 'Open Upay App → Send Money → Enter 01925688474 & Amount → Enter TrxID below.',
    instructionsBn: 'উপায় অ্যাপ → Send Money → 01925688474 নাম্বার ও পরিমাণ দিয়ে সেন্ড মানি করুন → নিচে TrxID লিখে ভেরিফাই করুন।',
  },
  CARD: {
    labelEn: 'Visa / Mastercard',
    labelBn: 'ভিসা / মাস্টারকার্ড',
    merchantAccount: 'SOMAJ-CARD-PGW',
    accountTypeEn: '3D-Secure Card Gateway',
    accountTypeBn: '৩ডি-সিকিউর কার্ড গেটওয়ে',
    feeRatePercent: 0,
    instructionsEn: 'Enter your card reference & authorization/TrxID from 3D-Secure confirmation.',
    instructionsBn: 'কার্ড নম্বর ও ৩ডি-সিকিউর কনফার্মেশন ট্রানজেকশন আইডি (TrxID) দিয়ে ভেরিফাই করুন।',
  },
  BANK: {
    labelEn: 'Bank Transfer (NPSB/BEFTN)',
    labelBn: 'ব্যাংক ট্রান্সফার (NPSB/BEFTN)',
    merchantAccount: process.env.BANK_MERCHANT_ACCOUNT || 'A/C 1102004588912 · Dutch-Bangla Bank',
    accountTypeEn: 'SOMAJ Escrow Settlement Bank',
    accountTypeBn: 'সমাজ এস্ক্রো ব্যাংক অ্যাকাউন্ট',
    feeRatePercent: 0,
    instructionsEn: 'Transfer via NPSB/BEFTN to SOMAJ Escrow Account and submit bank reference/TrxID.',
    instructionsBn: 'NPSB/BEFTN-এর মাধ্যমে উপরের ব্যাংক অ্যাকাউন্টে ট্রান্সফার করে রেফারেন্স নম্বর দিন।',
  },
};

function getGatewayCapabilities() {
  const sslcommerzLive = Boolean(
    process.env.SSLCOMMERZ_STORE_ID && process.env.SSLCOMMERZ_STORE_PASSWD,
  );
  const stripeLive = Boolean(process.env.STRIPE_SECRET_KEY);
  return {
    sslcommerzLive,
    stripeLive,
    mfsGatewayLive: true,
    currency: 'BDT',
    minDepositBdt: 10,
    maxDepositBdt: 500000,
    minWithdrawBdt: 500,
    maxWithdrawBdt: 500000,
  };
}

function getAppBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL.startsWith('http')) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = req.protocol || 'https';
  const host = req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

export async function recordUserSession(params: {
  userId: number;
  tokenJti: string;
  req: Request;
  expiresAt: Date;
  notifyIfNewDevice?: boolean;
}) {
  const ipAddress = extractClientIp(params.req);
  const userAgent = String(params.req.headers['user-agent'] || '').slice(0, 300);
  const deviceLabel = parseDeviceLabel(userAgent);

  const [existingDevice] = await db
    .select({ id: userSessions.id })
    .from(userSessions)
    .where(
      and(
        eq(userSessions.userId, params.userId),
        eq(userSessions.deviceLabel, deviceLabel),
        eq(userSessions.ipAddress, ipAddress),
      ),
    )
    .limit(1);

  await db
    .insert(userSessions)
    .values({
      userId: params.userId,
      tokenJti: params.tokenJti,
      deviceLabel,
      userAgent,
      ipAddress,
      isRevoked: false,
      lastActiveAt: new Date(),
      expiresAt: params.expiresAt,
    })
    .onConflictDoUpdate({
      target: userSessions.tokenJti,
      set: {
        deviceLabel,
        userAgent,
        ipAddress,
        isRevoked: false,
        lastActiveAt: new Date(),
        expiresAt: params.expiresAt,
      },
    });

  if (params.notifyIfNewDevice && !existingDevice) {
    const settings = await ensureUserSettings(params.userId);
    if (settings.loginAlerts) {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: params.userId,
          actorType: 'PERSONAL',
          actorId: params.userId,
          eventType: 'SECURITY_LOGIN_ALERT',
          title: `New sign-in from ${deviceLabel}`,
          body: `Your SOMAJ account was accessed from ${deviceLabel} (IP: ${ipAddress}). Review active devices in Settings → Security if this wasn't you.`,
        })
        .returning();
      if (notif) {
        broadcastNotification(params.userId, notif);
      }
    }
  }
}

// ===========================================================================
// 1. ACCOUNT SECURITY ENDPOINTS (Sessions, 2FA TOTP, Wallet PIN, Audit Log)
// ===========================================================================
securityPaymentRouter.get(
  '/security/overview',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.dbUser!.id;
      const [settings, sessions, securityAudits] = await Promise.all([
        ensureUserSettings(uid),
        db
          .select()
          .from(userSessions)
          .where(and(eq(userSessions.userId, uid), eq(userSessions.isRevoked, false)))
          .orderBy(desc(userSessions.lastActiveAt))
          .limit(20),
        db
          .select()
          .from(auditLogs)
          .where(eq(auditLogs.userId, uid))
          .orderBy(desc(auditLogs.createdAt))
          .limit(20),
      ]);

      const now = Date.now();
      const activeSessions = sessions
        .filter((s) => s.expiresAt.getTime() > now)
        .map((s) => ({
          id: s.id,
          deviceLabel: s.deviceLabel,
          ipAddress: s.ipAddress,
          isCurrent: Boolean(req.currentSessionJti && s.tokenJti === req.currentSessionJti),
          lastActiveAt: s.lastActiveAt.toISOString(),
          createdAt: s.createdAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
        }));

      const securityActions = new Set([
        'AUTH_LOGIN_SUCCESS',
        'AUTH_LOGIN_FAILED',
        'AUTH_USERNAME_REGISTERED',
        'AUTH_PASSWORD_UPDATED',
        'AUTH_2FA_ENABLED',
        'AUTH_2FA_DISABLED',
        'WALLET_PIN_UPDATED',
        'WALLET_PIN_REMOVED',
        'SESSION_REVOKED',
        'ALL_OTHER_SESSIONS_REVOKED',
        'PAYMENT_VERIFIED',
        'WALLET_WITHDRAWAL',
        'WALLET_TRANSFER',
      ]);

      const recentSecurityEvents = securityAudits
        .filter((a) => securityActions.has(a.action) || a.action.startsWith('AUTH_') || a.action.startsWith('PAYMENT_') || a.action.startsWith('WALLET_'))
        .slice(0, 12)
        .map((a) => ({
          id: a.id,
          action: a.action,
          resourceType: a.resourceType,
          details: a.details,
          createdAt: a.createdAt.toISOString(),
        }));

      res.json({
        success: true,
        data: {
          hasPassword: Boolean(req.dbUser!.passwordHash),
          hasWalletPin: Boolean(req.dbUser!.walletPinHash),
          twoFactorEnabled: settings.twoFactorEnabled,
          recoveryCodesRemaining: Array.isArray(req.dbUser!.twoFactorRecoveryHashes)
            ? req.dbUser!.twoFactorRecoveryHashes.length
            : 0,
          loginAlerts: settings.loginAlerts,
          activeSessions,
          recentSecurityEvents,
        },
      });
    } catch (err) {
      console.error('Security overview error:', err);
      res.status(500).json({ success: false, error: 'Failed to load security overview.' });
    }
  },
);

securityPaymentRouter.post(
  '/security/session/ping',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.dbUser!.id;
      const jti = req.currentSessionJti || `firebase:${req.dbUser!.uid}`;
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await recordUserSession({
        userId: uid,
        tokenJti: jti,
        req,
        expiresAt,
        notifyIfNewDevice: Boolean(req.firebaseUser),
      });
      res.json({ success: true, data: { tracked: true } });
    } catch (err) {
      console.error('Session ping error:', err);
      res.status(500).json({ success: false, error: 'Failed to register session.' });
    }
  },
);

securityPaymentRouter.delete(
  '/security/sessions/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const sessionId = Number(req.params.id);
      if (!Number.isFinite(sessionId) || sessionId <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid session ID.' });
      }
      const uid = req.dbUser!.id;
      const [revoked] = await db
        .update(userSessions)
        .set({ isRevoked: true })
        .where(and(eq(userSessions.id, sessionId), eq(userSessions.userId, uid)))
        .returning();

      if (!revoked) {
        return res.status(404).json({ success: false, error: 'Active session not found.' });
      }

      await db.insert(auditLogs).values({
        userId: uid,
        actorType: 'PERSONAL',
        actorId: req.actorContext?.actorId ?? uid,
        action: 'SESSION_REVOKED',
        resourceType: 'user_sessions',
        resourceId: String(sessionId),
        details: { deviceLabel: revoked.deviceLabel, ipAddress: revoked.ipAddress },
      });

      res.json({ success: true, data: { revokedId: sessionId } });
    } catch (err) {
      console.error('Revoke session error:', err);
      res.status(500).json({ success: false, error: 'Failed to revoke session.' });
    }
  },
);

securityPaymentRouter.post(
  '/security/sessions/revoke-all',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.dbUser!.id;
      const keepCurrent = req.body?.keepCurrent !== false;

      if (keepCurrent && req.currentSessionJti) {
        await db
          .update(userSessions)
          .set({ isRevoked: true })
          .where(
            and(
              eq(userSessions.userId, uid),
              ne(userSessions.tokenJti, req.currentSessionJti),
            ),
          );
      } else {
        await db
          .update(userSessions)
          .set({ isRevoked: true })
          .where(eq(userSessions.userId, uid));
      }

      await db.insert(auditLogs).values({
        userId: uid,
        actorType: 'PERSONAL',
        actorId: req.actorContext?.actorId ?? uid,
        action: 'ALL_OTHER_SESSIONS_REVOKED',
        resourceType: 'user_sessions',
        resourceId: String(uid),
        details: { keepCurrent },
      });

      res.json({ success: true, data: { revokedOthers: true } });
    } catch (err) {
      console.error('Revoke all sessions error:', err);
      res.status(500).json({ success: false, error: 'Failed to revoke other sessions.' });
    }
  },
);

// 2FA TOTP Setup / Enable / Disable
securityPaymentRouter.post(
  '/security/2fa/setup',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.dbUser!.id;
      const [profile] = await db
        .select({ handle: personalProfiles.handle })
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, uid))
        .limit(1);

      const secret = generateTotpSecret();
      const { plainCodes, hashedCodes } = generateRecoveryCodes(8);

      await db
        .update(users)
        .set({
          twoFactorSecret: secret,
          twoFactorRecoveryHashes: hashedCodes,
        })
        .where(eq(users.id, uid));

      const accountLabel = profile?.handle ? `@${profile.handle}` : req.dbUser!.email;
      const otpauthUri = buildOtpAuthUri({ secret, accountLabel, issuer: 'SOMAJ' });

      res.json({
        success: true,
        data: {
          secret,
          otpauthUri,
          recoveryCodes: plainCodes,
        },
      });
    } catch (err) {
      console.error('2FA setup error:', err);
      res.status(500).json({ success: false, error: 'Failed to initialize 2FA setup.' });
    }
  },
);

securityPaymentRouter.post(
  '/security/2fa/enable',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const code = String(req.body?.code || '').trim();
      const uid = req.dbUser!.id;
      const secret = req.dbUser!.twoFactorSecret;

      if (!secret) {
        return res.status(400).json({
          success: false,
          error: 'Initialize 2FA setup first before verifying a code.',
        });
      }

      if (!verifyTotpCode(secret, code)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid 6-digit authenticator code. Check your device clock and try again.',
        });
      }

      await ensureUserSettings(uid);
      await db
        .update(userSettings)
        .set({ twoFactorEnabled: true, updatedAt: new Date() })
        .where(eq(userSettings.userId, uid));

      await db.insert(auditLogs).values({
        userId: uid,
        actorType: 'PERSONAL',
        actorId: req.actorContext?.actorId ?? uid,
        action: 'AUTH_2FA_ENABLED',
        resourceType: 'user_settings',
        resourceId: String(uid),
      });

      res.json({ success: true, data: { twoFactorEnabled: true } });
    } catch (err) {
      console.error('Enable 2FA error:', err);
      res.status(500).json({ success: false, error: 'Failed to enable 2FA.' });
    }
  },
);

securityPaymentRouter.post(
  '/security/2fa/disable',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.dbUser!.id;
      const password = String(req.body?.password || '');
      const code = String(req.body?.code || '').trim();
      const user = req.dbUser!;

      let authorized = false;
      if (user.passwordHash && password && verifyPassword(password, user.passwordHash)) {
        authorized = true;
      } else if (user.twoFactorSecret && code && verifyTotpCode(user.twoFactorSecret, code)) {
        authorized = true;
      } else if (code && Array.isArray(user.twoFactorRecoveryHashes)) {
        const consumed = consumeRecoveryCode(code, user.twoFactorRecoveryHashes);
        if (consumed.matched) authorized = true;
      }

      if (!authorized) {
        return res.status(403).json({
          success: false,
          error: 'Enter your current password or a valid 2FA/recovery code to disable 2FA.',
        });
      }

      await db
        .update(users)
        .set({ twoFactorSecret: null, twoFactorRecoveryHashes: [] })
        .where(eq(users.id, uid));
      await db
        .update(userSettings)
        .set({ twoFactorEnabled: false, updatedAt: new Date() })
        .where(eq(userSettings.userId, uid));

      await db.insert(auditLogs).values({
        userId: uid,
        actorType: 'PERSONAL',
        actorId: req.actorContext?.actorId ?? uid,
        action: 'AUTH_2FA_DISABLED',
        resourceType: 'user_settings',
        resourceId: String(uid),
      });

      res.json({ success: true, data: { twoFactorEnabled: false } });
    } catch (err) {
      console.error('Disable 2FA error:', err);
      res.status(500).json({ success: false, error: 'Failed to disable 2FA.' });
    }
  },
);

// Wallet Transaction PIN (4-6 numeric digits protecting payouts & transfers)
securityPaymentRouter.post(
  '/security/wallet-pin',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.dbUser!.id;
      const currentPin = String(req.body?.currentPin || '').trim();
      const accountPassword = String(req.body?.accountPassword || '');
      const newPin = String(req.body?.newPin || '').trim();

      if (!isValidWalletPinFormat(newPin)) {
        return res.status(400).json({
          success: false,
          error: 'Wallet PIN must be 4 to 6 numeric digits (৪ থেকে ৬ সংখ্যার পিন দিন)।',
        });
      }

      const user = req.dbUser!;
      if (user.walletPinHash) {
        const pinOk = currentPin && verifyPassword(currentPin, user.walletPinHash);
        const pwOk = user.passwordHash && accountPassword && verifyPassword(accountPassword, user.passwordHash);
        if (!pinOk && !pwOk) {
          return res.status(403).json({
            success: false,
            error: 'Current Wallet PIN (or account password) is required to update PIN.',
          });
        }
      }

      await db
        .update(users)
        .set({ walletPinHash: hashPassword(newPin) })
        .where(eq(users.id, uid));

      await db.insert(auditLogs).values({
        userId: uid,
        actorType: 'PERSONAL',
        actorId: req.actorContext?.actorId ?? uid,
        action: 'WALLET_PIN_UPDATED',
        resourceType: 'users',
        resourceId: String(uid),
      });

      res.json({ success: true, data: { hasWalletPin: true } });
    } catch (err) {
      console.error('Set wallet PIN error:', err);
      res.status(500).json({ success: false, error: 'Failed to save Wallet PIN.' });
    }
  },
);

securityPaymentRouter.delete(
  '/security/wallet-pin',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.dbUser!.id;
      const currentPin = String(req.body?.currentPin || '').trim();
      const user = req.dbUser!;
      if (user.walletPinHash && !verifyPassword(currentPin, user.walletPinHash)) {
        return res.status(403).json({
          success: false,
          error: 'Invalid current Wallet PIN.',
        });
      }

      await db.update(users).set({ walletPinHash: null }).where(eq(users.id, uid));
      await db.insert(auditLogs).values({
        userId: uid,
        actorType: 'PERSONAL',
        actorId: req.actorContext?.actorId ?? uid,
        action: 'WALLET_PIN_REMOVED',
        resourceType: 'users',
        resourceId: String(uid),
      });
      res.json({ success: true, data: { hasWalletPin: false } });
    } catch (err) {
      console.error('Remove wallet PIN error:', err);
      res.status(500).json({ success: false, error: 'Failed to remove Wallet PIN.' });
    }
  },
);

// ===========================================================================
// 2. LIVE PAYMENT GATEWAY SYSTEM (Checkout Intents, Verification, SSLCommerz/Stripe/MFS)
// ===========================================================================
securityPaymentRouter.get('/payments/config', (_req, res: Response) => {
  const caps = getGatewayCapabilities();
  const providers = PAYMENT_PROVIDERS.map((id) => ({
    id,
    ...PROVIDER_MERCHANT_META[id],
  }));
  res.json({
    success: true,
    data: {
      ...caps,
      providers,
    },
  });
});

securityPaymentRouter.get(
  '/payments/intents',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.userId, req.dbUser!.id))
        .orderBy(desc(paymentIntents.createdAt))
        .limit(20);
      res.json({ success: true, data: rows });
    } catch (err) {
      console.error('List payment intents error:', err);
      res.status(500).json({ success: false, error: 'Failed to load payment intents.' });
    }
  },
);

const createPaymentIntentSchema = z.object({
  purpose: z.enum(['WALLET_TOPUP', 'MARKETPLACE_ORDER', 'VERIFICATION_BADGE']),
  provider: z.enum(PAYMENT_PROVIDERS),
  amountBdt: z.number().finite().min(10).max(500000).optional(),
  senderAccount: z.string().trim().max(80).optional().default(''),
  accountHolderName: z.string().trim().max(80).optional().default(''),
  saveMethod: z.boolean().optional().default(false),
  listingId: z.number().int().positive().optional(),
  quantity: z.number().int().min(1).max(100).optional().default(1),
  selectedColor: z.string().trim().max(40).optional().default(''),
  selectedSize: z.string().trim().max(40).optional().default(''),
  couponCode: z.string().trim().max(40).optional().default(''),
  paymentMode: z.enum(['FULL', 'COD_DELIVERY_CHARGE']).optional().default('FULL'),
  deliveryZone: z.enum(['INSIDE_DHAKA', 'OUTSIDE_DHAKA']).optional().default('INSIDE_DHAKA'),
  deliveryAddress: z.string().trim().max(240).optional().default(''),
  contactPhone: z.string().trim().max(40).optional().default(''),
  note: z.string().trim().max(240).optional().default(''),
});

async function tryInitExternalGateway(params: {
  req: Request;
  intentRef: string;
  provider: (typeof PAYMENT_PROVIDERS)[number];
  amountBdt: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  productName: string;
}): Promise<{
  gatewayMode: 'SSLCOMMERZ_LIVE' | 'STRIPE_LIVE' | 'SOMAJ_MFS_GATEWAY';
  gatewaySessionId: string;
  gatewayCheckoutUrl: string;
}> {
  const baseUrl = getAppBaseUrl(params.req);

  // 1. Live Stripe Checkout if STRIPE_SECRET_KEY is configured and provider is CARD
  if (params.provider === 'CARD' && process.env.STRIPE_SECRET_KEY) {
    try {
      const form = new URLSearchParams();
      form.set('mode', 'payment');
      form.set('success_url', `${baseUrl}/api/v1/payments/callback?ref=${encodeURIComponent(params.intentRef)}&gateway=stripe&session_id={CHECKOUT_SESSION_ID}`);
      form.set('cancel_url', `${baseUrl}/api/v1/payments/callback?ref=${encodeURIComponent(params.intentRef)}&status=cancelled`);
      form.set('line_items[0][price_data][currency]', 'bdt');
      form.set('line_items[0][price_data][product_data][name]', params.productName);
      form.set('line_items[0][price_data][unit_amount]', String(Math.round(params.amountBdt * 100)));
      form.set('line_items[0][quantity]', '1');
      form.set('client_reference_id', params.intentRef);
      if (params.customerEmail) form.set('customer_email', params.customerEmail);

      const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      const stripeJson = (await stripeRes.json()) as { id?: string; url?: string };
      if (stripeRes.ok && stripeJson.id && stripeJson.url) {
        return {
          gatewayMode: 'STRIPE_LIVE',
          gatewaySessionId: stripeJson.id,
          gatewayCheckoutUrl: stripeJson.url,
        };
      }
    } catch (err) {
      console.warn('Stripe checkout init fallback to MFS/Card gateway:', err);
    }
  }

  // 2. Live SSLCommerz Payment Gateway if store credentials are configured
  if (process.env.SSLCOMMERZ_STORE_ID && process.env.SSLCOMMERZ_STORE_PASSWD) {
    try {
      const isSandbox = process.env.SSLCOMMERZ_SANDBOX === 'true';
      const endpoint = isSandbox
        ? 'https://sandbox.sslcommerz.com/gwprocess/v4/api.php'
        : 'https://securepay.sslcommerz.com/gwprocess/v4/api.php';

      const form = new URLSearchParams();
      form.set('store_id', process.env.SSLCOMMERZ_STORE_ID);
      form.set('store_passwd', process.env.SSLCOMMERZ_STORE_PASSWD);
      form.set('total_amount', String(params.amountBdt));
      form.set('currency', 'BDT');
      form.set('tran_id', params.intentRef);
      form.set('success_url', `${baseUrl}/api/v1/payments/callback?ref=${encodeURIComponent(params.intentRef)}&status=success`);
      form.set('fail_url', `${baseUrl}/api/v1/payments/callback?ref=${encodeURIComponent(params.intentRef)}&status=failed`);
      form.set('cancel_url', `${baseUrl}/api/v1/payments/callback?ref=${encodeURIComponent(params.intentRef)}&status=cancelled`);
      form.set('ipn_url', `${baseUrl}/api/v1/payments/sslcommerz/ipn`);
      form.set('shipping_method', 'NO');
      form.set('product_name', params.productName);
      form.set('product_category', 'DigitalEcosystem');
      form.set('product_profile', 'general');
      form.set('cus_name', params.customerName || 'SOMAJ Member');
      form.set('cus_email', params.customerEmail || 'member@somaj.org');
      form.set('cus_add1', 'Dhaka');
      form.set('cus_city', 'Dhaka');
      form.set('cus_country', 'Bangladesh');
      form.set('cus_phone', params.customerPhone || '01700000000');

      const sslRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      const sslJson = (await sslRes.json()) as {
        status?: string;
        GatewayPageURL?: string;
        sessionkey?: string;
      };
      if (sslRes.ok && sslJson.status === 'SUCCESS' && sslJson.GatewayPageURL) {
        return {
          gatewayMode: 'SSLCOMMERZ_LIVE',
          gatewaySessionId: sslJson.sessionkey || params.intentRef,
          gatewayCheckoutUrl: sslJson.GatewayPageURL,
        };
      }
    } catch (err) {
      console.warn('SSLCommerz init fallback to MFS gateway:', err);
    }
  }

  return {
    gatewayMode: 'SOMAJ_MFS_GATEWAY',
    gatewaySessionId: `MFS-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
    gatewayCheckoutUrl: '',
  };
}

securityPaymentRouter.post(
  '/payments/intents',
  requireAuth,
  financialRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = createPaymentIntentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid payment checkout details.',
        });
      }

      const uid = req.dbUser!.id;
      const data = parsed.data;
      let amountBdt = roundBdt(data.amountBdt ?? 0);
      let productName = 'SOMAJ Wallet Top-Up';
      let relatedListingId: number | null = null;

      let orderQuantity = 1;
      let orderSelectedColor = '';
      let orderSelectedSize = '';
      let orderUnitPriceBdt = 0;
      let orderDiscountPercent = 0;
      let orderPaymentMode: 'FULL' | 'COD_DELIVERY_CHARGE' = 'FULL';
      let orderDeliveryZone: 'INSIDE_DHAKA' | 'OUTSIDE_DHAKA' = 'INSIDE_DHAKA';
      let orderDeliveryChargeBdt = 0;
      let orderProductSubtotalBdt = 0;

      let orderCouponCode = '';
      let orderCouponDiscountBdt = 0;

      if (data.purpose === 'MARKETPLACE_ORDER') {
        if (!data.listingId) {
          return res.status(400).json({ success: false, error: 'Listing ID is required.' });
        }
        const [listing] = await db
          .select()
          .from(marketplaceListings)
          .where(eq(marketplaceListings.id, data.listingId))
          .limit(1);
        if (!listing || listing.status !== 'ACTIVE') {
          return res.status(404).json({ success: false, error: 'Marketplace listing is unavailable.' });
        }
        if (listing.sellerUserId === uid) {
          return res.status(400).json({ success: false, error: 'You cannot purchase your own listing.' });
        }
        orderQuantity = Math.max(1, data.quantity ?? 1);
        const availableStock = Math.max(0, Number(listing.stockQuantity ?? 0));
        if (availableStock < orderQuantity) {
          return res.status(400).json({
            success: false,
            error:
              availableStock === 0
                ? 'This product is currently out of stock.'
                : `Only ${availableStock} item(s) available in stock.`,
          });
        }
        const baseUnitBdt =
          listing.priceBdt && listing.priceBdt > 0
            ? roundBdt(listing.priceBdt)
            : roundBdt(Math.max(10, (listing.priceUsd || 1) * 110));
        orderDiscountPercent = Math.min(95, Math.max(0, Number(listing.discountPercent ?? 0)));
        orderUnitPriceBdt =
          orderDiscountPercent > 0
            ? Math.max(1, Math.round(baseUnitBdt * (1 - orderDiscountPercent / 100)))
            : baseUnitBdt;
        const rawSubtotalBdt = roundBdt(orderUnitPriceBdt * orderQuantity);

        const cleanCoupon = String(data.couponCode || '').trim().toUpperCase();
        if (cleanCoupon) {
          const [cp] = await db
            .select()
            .from(marketplaceCoupons)
            .where(eq(marketplaceCoupons.code, cleanCoupon))
            .limit(1);
          if (!cp || !cp.isActive || (cp.expiresAt && cp.expiresAt.getTime() < Date.now()) || cp.usedCount >= cp.maxUses) {
            return res.status(400).json({ success: false, error: 'Invalid, expired, or exhausted promo code.' });
          }
          if (listing.sellerUserId && cp.sellerUserId !== listing.sellerUserId) {
            return res.status(400).json({ success: false, error: 'Promo code does not apply to this seller.' });
          }
          if (rawSubtotalBdt < cp.minOrderBdt) {
            return res.status(400).json({
              success: false,
              error: `Minimum order of ৳${cp.minOrderBdt.toLocaleString()} required for this coupon.`,
            });
          }
          const rawDisc =
            cp.discountType === 'FLAT_BDT'
              ? cp.discountValue
              : Math.round((rawSubtotalBdt * cp.discountValue) / 100);
          orderCouponDiscountBdt = Math.max(0, Math.min(Math.max(0, rawSubtotalBdt - 1), rawDisc));
          orderCouponCode = cp.code;
        }

        orderProductSubtotalBdt = Math.max(1, rawSubtotalBdt - orderCouponDiscountBdt);
        orderPaymentMode = data.paymentMode ?? 'FULL';
        orderDeliveryZone = data.deliveryZone ?? 'INSIDE_DHAKA';
        const zoneCharge =
          orderDeliveryZone === 'INSIDE_DHAKA'
            ? Math.max(0, Number(listing.deliveryChargeInsideDhaka ?? 60))
            : Math.max(0, Number(listing.deliveryChargeOutsideDhaka ?? 120));

        if (orderPaymentMode === 'COD_DELIVERY_CHARGE') {
          if (zoneCharge <= 0) {
            return res.status(400).json({
              success: false,
              error: 'Delivery charge is ৳0 for this zone; place the Cash on Delivery order directly.',
            });
          }
          orderDeliveryChargeBdt = roundBdt(zoneCharge);
          amountBdt = orderDeliveryChargeBdt;
          productName = `${listing.title} (COD Delivery Charge)`;
        } else {
          amountBdt = orderProductSubtotalBdt;
          productName = listing.title;
        }

        const listingColors = Array.isArray(listing.colors) ? listing.colors : [];
        const listingSizes = Array.isArray(listing.sizes) ? listing.sizes : [];
        orderSelectedColor = data.selectedColor || listingColors[0] || '';
        orderSelectedSize = data.selectedSize || listingSizes[0] || '';
        relatedListingId = listing.id;
      } else if (data.purpose === 'VERIFICATION_BADGE') {
        amountBdt = VERIFICATION_MONTHLY_FEE_BDT;
        productName = 'SOMAJ Green Verified Badge (1 Month)';
      } else {
        if (amountBdt < 10 || amountBdt > 500000) {
          return res.status(400).json({
            success: false,
            error: 'Deposit amount must be between ৳10 and ৳500,000.',
          });
        }
      }

      const meta = PROVIDER_MERCHANT_META[data.provider];
      const feeBdt = roundBdt((amountBdt * meta.feeRatePercent) / 100);
      const totalPayableBdt = roundBdt(amountBdt + feeBdt);
      const intentRef = `SMJ-PAY-${Date.now().toString(36).toUpperCase()}-${crypto
        .randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;

      const gw = await tryInitExternalGateway({
        req,
        intentRef,
        provider: data.provider,
        amountBdt: totalPayableBdt,
        customerName: req.dbUser!.displayName,
        customerEmail: req.dbUser!.email,
        customerPhone: data.contactPhone || data.senderAccount,
        productName,
      });

      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      const [intent] = await db
        .insert(paymentIntents)
        .values({
          intentRef,
          userId: uid,
          purpose: data.purpose,
          provider: data.provider,
          gatewayMode: gw.gatewayMode,
          amountBdt,
          feeBdt,
          totalPayableBdt,
          currency: 'BDT',
          senderAccount: data.senderAccount,
          merchantAccount: meta.merchantAccount,
          gatewaySessionId: gw.gatewaySessionId,
          gatewayCheckoutUrl: gw.gatewayCheckoutUrl,
          relatedListingId,
          metadata: {
            accountHolderName: data.accountHolderName || req.dbUser!.displayName,
            saveMethod: data.saveMethod,
            quantity: orderQuantity,
            selectedColor: orderSelectedColor,
            selectedSize: orderSelectedSize,
            unitPriceBdt: orderUnitPriceBdt,
            discountPercent: orderDiscountPercent,
            couponCode: orderCouponCode,
            couponDiscountBdt: orderCouponDiscountBdt,
            paymentMode: orderPaymentMode,
            deliveryZone: orderDeliveryZone,
            deliveryChargeBdt: orderDeliveryChargeBdt,
            productSubtotalBdt: orderProductSubtotalBdt,
            deliveryAddress: data.deliveryAddress,
            contactPhone: data.contactPhone,
            note: data.note,
            actorType: req.actorContext?.actorType ?? 'PERSONAL',
            actorId: req.actorContext?.actorId ?? uid,
            actorDisplayName: req.actorContext?.displayName ?? req.dbUser!.displayName,
          },
          status: 'PENDING',
          expiresAt,
        })
        .returning();

      await db.insert(auditLogs).values({
        userId: uid,
        actorType: 'PERSONAL',
        actorId: req.actorContext?.actorId ?? uid,
        action: 'PAYMENT_SESSION_CREATED',
        resourceType: 'payment_intents',
        resourceId: intentRef,
        details: {
          purpose: data.purpose,
          provider: data.provider,
          gatewayMode: gw.gatewayMode,
          amountBdt,
        },
      });

      res.status(201).json({
        success: true,
        data: {
          intent,
          providerInfo: meta,
        },
      });
    } catch (err) {
      console.error('Create payment intent error:', err);
      res.status(500).json({ success: false, error: 'Failed to initiate payment checkout.' });
    }
  },
);

async function fulfillPaidPaymentIntent(params: {
  intent: typeof paymentIntents.$inferSelect;
  gatewayTrxId: string;
  senderAccount?: string;
}) {
  const { intent, gatewayTrxId } = params;
  const meta = (intent.metadata || {}) as Record<string, unknown>;
  const providerLabel = PROVIDER_MERCHANT_META[intent.provider as keyof typeof PROVIDER_MERCHANT_META]?.labelEn || intent.provider;
  const senderAcc = (params.senderAccount || intent.senderAccount || '').trim();

  return db.transaction(async (tx) => {
    const [lockedIntent] = await tx
      .select()
      .from(paymentIntents)
      .where(eq(paymentIntents.id, intent.id))
      .limit(1);

    if (!lockedIntent) throw new Error('INTENT_NOT_FOUND');
    if (lockedIntent.status === 'PAID') {
      const wallet = await ensureUserWallet(lockedIntent.userId);
      return { intent: lockedIntent, wallet, transaction: null, order: null, alreadyPaid: true };
    }
    if (lockedIntent.status !== 'PENDING') {
      throw new Error('INTENT_NOT_PENDING');
    }

    // Ensure TrxID uniqueness across all paid intents
    const [duplicateTrx] = await tx
      .select({ id: paymentIntents.id })
      .from(paymentIntents)
      .where(and(eq(paymentIntents.gatewayTrxId, gatewayTrxId), eq(paymentIntents.status, 'PAID')))
      .limit(1);
    if (duplicateTrx) {
      throw new Error('DUPLICATE_TRX_ID');
    }

    const [paidIntent] = await tx
      .update(paymentIntents)
      .set({
        status: 'PAID',
        gatewayTrxId,
        senderAccount: senderAcc || lockedIntent.senderAccount,
        paidAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(paymentIntents.id, lockedIntent.id), eq(paymentIntents.status, 'PENDING')))
      .returning();

    if (!paidIntent) {
      throw new Error('INTENT_CONCURRENT_UPDATE');
    }

    await tx
      .insert(userWallets)
      .values({ userId: paidIntent.userId, balanceBdt: 0 })
      .onConflictDoNothing();

    let updatedWallet: typeof userWallets.$inferSelect | null = null;
    let transaction: typeof walletTransactions.$inferSelect | null = null;
    let createdOrder: typeof marketplaceOrders.$inferSelect | null = null;
    const pendingNotifications: Array<{ userId: number; notif: typeof notifications.$inferSelect }> = [];

    if (paidIntent.purpose === 'WALLET_TOPUP') {
      const [w] = await tx
        .update(userWallets)
        .set({
          balanceBdt: sql`ROUND((${userWallets.balanceBdt} + ${paidIntent.amountBdt})::numeric, 2)::double precision`,
          totalDeposited: sql`ROUND((${userWallets.totalDeposited} + ${paidIntent.amountBdt})::numeric, 2)::double precision`,
          updatedAt: new Date(),
        })
        .where(eq(userWallets.userId, paidIntent.userId))
        .returning();
      updatedWallet = w;

      const [txRow] = await tx
        .insert(walletTransactions)
        .values({
          userId: paidIntent.userId,
          txType: 'DEPOSIT',
          amountBdt: paidIntent.amountBdt,
          netAmountBdt: paidIntent.amountBdt,
          serviceChargeBdt: paidIntent.feeBdt,
          balanceAfterBdt: w.balanceBdt,
          provider: paidIntent.provider,
          accountReference: senderAcc || paidIntent.merchantAccount,
          counterpartyLabel: `${providerLabel} · Live Checkout`,
          note: String(meta.note || `Live deposit via ${providerLabel} (TrxID: ${gatewayTrxId})`),
          status: 'COMPLETED',
          gatewayRef: paidIntent.intentRef,
          gatewayTrxId,
        })
        .returning();
      transaction = txRow;

      if (meta.saveMethod === true && senderAcc) {
        await tx.insert(paymentMethods).values({
          userId: paidIntent.userId,
          provider: paidIntent.provider,
          label: `${providerLabel} · ${senderAcc.slice(-4)}`,
          accountIdentifier: senderAcc,
          accountHolderName: String(meta.accountHolderName || 'SOMAJ Member'),
          isDefault: false,
        });
      }

      const [n] = await tx
        .insert(notifications)
        .values({
          recipientUserId: paidIntent.userId,
          actorType: 'PERSONAL',
          actorId: paidIntent.userId,
          eventType: 'WALLET_DEPOSIT',
          title: `৳${paidIntent.amountBdt} verified & added to wallet`,
          body: `Live payment via ${providerLabel} (TrxID: ${gatewayTrxId}). New balance: ৳${w.balanceBdt}.`,
        })
        .returning();
      if (n) pendingNotifications.push({ userId: paidIntent.userId, notif: n });
    } else if (paidIntent.purpose === 'MARKETPLACE_ORDER' && paidIntent.relatedListingId) {
      const [listing] = await tx
        .select()
        .from(marketplaceListings)
        .where(eq(marketplaceListings.id, paidIntent.relatedListingId))
        .limit(1);
      if (!listing) throw new Error('LISTING_NOT_FOUND');

      const qty = Math.max(1, Number(meta.quantity || 1));
      const [decremented] = await tx
        .update(marketplaceListings)
        .set({
          stockQuantity: sql`GREATEST(0, ${marketplaceListings.stockQuantity} - ${qty})`,
          status: sql`CASE WHEN ${marketplaceListings.stockQuantity} - ${qty} <= 0 THEN 'SOLD' ELSE ${marketplaceListings.status} END`,
        })
        .where(
          and(
            eq(marketplaceListings.id, listing.id),
            eq(marketplaceListings.status, 'ACTIVE'),
            sql`${marketplaceListings.stockQuantity} >= ${qty}`,
          ),
        )
        .returning({ id: marketplaceListings.id });
      if (!decremented) throw new Error('OUT_OF_STOCK');

      const [buyerWallet] = await tx
        .select()
        .from(userWallets)
        .where(eq(userWallets.userId, paidIntent.userId))
        .limit(1);
      updatedWallet = buyerWallet;

      const isCodAdvance = meta.paymentMode === 'COD_DELIVERY_CHARGE';
      const deliveryZone = String(meta.deliveryZone || 'INSIDE_DHAKA');
      const zoneLabel = deliveryZone === 'OUTSIDE_DHAKA' ? 'Outside Dhaka' : 'Inside Dhaka';

      const [txRow] = await tx
        .insert(walletTransactions)
        .values({
          userId: paidIntent.userId,
          txType: 'MARKETPLACE_PURCHASE',
          amountBdt: paidIntent.amountBdt,
          netAmountBdt: -paidIntent.amountBdt,
          serviceChargeBdt: paidIntent.feeBdt,
          balanceAfterBdt: buyerWallet.balanceBdt,
          provider: paidIntent.provider,
          accountReference: senderAcc || `Listing #${listing.id}`,
          counterpartyUserId: listing.sellerUserId ?? null,
          counterpartyLabel: listing.sellerName,
          note: isCodAdvance
            ? `COD delivery charge (${zoneLabel}) via ${providerLabel} for "${listing.title}" ×${qty} (TrxID: ${gatewayTrxId})`
            : `Live ${providerLabel} payment for "${listing.title}" ×${qty} (TrxID: ${gatewayTrxId})`,
          status: 'COMPLETED',
          gatewayRef: paidIntent.intentRef,
          gatewayTrxId,
        })
        .returning();
      transaction = txRow;

      if (listing.sellerUserId) {
        await tx
          .insert(userWallets)
          .values({ userId: listing.sellerUserId, balanceBdt: 0 })
          .onConflictDoNothing();
        const [creditedSeller] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} + ${paidIntent.amountBdt})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(eq(userWallets.userId, listing.sellerUserId))
          .returning();

        await tx.insert(walletTransactions).values({
          userId: listing.sellerUserId,
          txType: 'MARKETPLACE_SALE',
          amountBdt: paidIntent.amountBdt,
          netAmountBdt: paidIntent.amountBdt,
          serviceChargeBdt: 0,
          balanceAfterBdt: creditedSeller.balanceBdt,
          provider: paidIntent.provider,
          accountReference: `Order for #${listing.id}`,
          counterpartyUserId: paidIntent.userId,
          counterpartyLabel: String(meta.actorDisplayName || 'Buyer'),
          note: isCodAdvance
            ? `COD delivery charge received for "${listing.title}" ×${qty} via ${providerLabel} (TrxID: ${gatewayTrxId})`
            : `Sold "${listing.title}" ×${qty} via ${providerLabel} (TrxID: ${gatewayTrxId})`,
          status: 'COMPLETED',
          gatewayRef: paidIntent.intentRef,
          gatewayTrxId,
        });
      }

      const selectedColor = String(meta.selectedColor || '');
      const selectedSize = String(meta.selectedSize || '');
      const unitPriceBdt = Number(meta.unitPriceBdt || Math.round(paidIntent.amountBdt / qty));
      const discountPercent = Number(meta.discountPercent || 0);
      const deliveryChargeBdt = isCodAdvance
        ? Math.round(Number(meta.deliveryChargeBdt || paidIntent.amountBdt))
        : 0;
      const productSubtotalBdt = isCodAdvance
        ? Math.round(Number(meta.productSubtotalBdt || unitPriceBdt * qty))
        : Math.round(paidIntent.amountBdt);
      const totalOrderBdt = isCodAdvance ? productSubtotalBdt + deliveryChargeBdt : productSubtotalBdt;

      const couponCode = String(meta.couponCode || '');
      const couponDiscountBdt = Number(meta.couponDiscountBdt || 0);
      if (couponCode) {
        await tx
          .update(marketplaceCoupons)
          .set({ usedCount: sql`${marketplaceCoupons.usedCount} + 1` })
          .where(eq(marketplaceCoupons.code, couponCode));
      }

      const [order] = await tx
        .insert(marketplaceOrders)
        .values({
          listingId: listing.id,
          buyerUserId: paidIntent.userId,
          buyerActorType: String(meta.actorType || 'PERSONAL'),
          buyerActorId: Number(meta.actorId || paidIntent.userId),
          buyerName: String(meta.actorDisplayName || 'SOMAJ Member'),
          quantity: qty,
          selectedColor,
          selectedSize,
          unitPriceBdt,
          discountPercent,
          couponCode,
          couponDiscountBdt,
          amountUsd: Math.max(1, Math.round(totalOrderBdt / 110)),
          amountBdt: totalOrderBdt,
          paymentMethod: isCodAdvance ? 'COD' : paidIntent.provider,
          deliveryZone,
          deliveryChargeBdt,
          deliveryChargePaid: true,
          deliveryChargePaymentMethod: paidIntent.provider,
          codDueBdt: isCodAdvance ? productSubtotalBdt : 0,
          deliveryAddress: String(meta.deliveryAddress || ''),
          contactPhone: String(meta.contactPhone || senderAcc || ''),
          note: String(meta.note || `TrxID: ${gatewayTrxId}`),
          status: isCodAdvance ? 'CONFIRMED' : 'ESCROW_HELD',
        })
        .returning();
      createdOrder = order;

      if (listing.sellerUserId) {
        const variantSummary = [selectedColor, selectedSize].filter(Boolean).join(', ');
        const [n] = await tx
          .insert(notifications)
          .values({
            recipientUserId: listing.sellerUserId,
            actorType: 'PERSONAL',
            actorId: paidIntent.userId,
            eventType: 'MARKETPLACE_ORDER',
            title: isCodAdvance
              ? `COD order confirmed for "${listing.title}" (×${qty})`
              : `Paid order received for "${listing.title}" (×${qty})`,
            body: isCodAdvance
              ? `Delivery charge ৳${deliveryChargeBdt} (${zoneLabel}) paid via ${providerLabel} · Due on delivery: ৳${productSubtotalBdt.toLocaleString()}${variantSummary ? ` · ${variantSummary}` : ''} (TrxID: ${gatewayTrxId}).`
              : `৳${paidIntent.amountBdt.toLocaleString()} paid via ${providerLabel}${variantSummary ? ` · ${variantSummary}` : ''} (TrxID: ${gatewayTrxId}).`,
          })
          .returning();
        if (n) pendingNotifications.push({ userId: listing.sellerUserId, notif: n });
      }
    } else if (paidIntent.purpose === 'VERIFICATION_BADGE') {
      const [w] = await tx
        .select()
        .from(userWallets)
        .where(eq(userWallets.userId, paidIntent.userId))
        .limit(1);
      updatedWallet = w;

      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await tx
        .update(personalProfiles)
        .set({ verified: true, verifiedType: 'PAID_MONTHLY', verifiedExpiresAt: expiresAt })
        .where(eq(personalProfiles.userId, paidIntent.userId));

      await tx.insert(verificationSubscriptions).values({
        userId: paidIntent.userId,
        planType: 'MONTHLY_PAID',
        monthlyFeeBdt: paidIntent.amountBdt,
        status: 'ACTIVE',
        autoRenew: true,
        startedAt: new Date(),
        expiresAt,
        lastBilledAt: new Date(),
      });

      const [txRow] = await tx
        .insert(walletTransactions)
        .values({
          userId: paidIntent.userId,
          txType: 'VERIFICATION_FEE',
          amountBdt: paidIntent.amountBdt,
          netAmountBdt: -paidIntent.amountBdt,
          serviceChargeBdt: paidIntent.feeBdt,
          balanceAfterBdt: w.balanceBdt,
          provider: paidIntent.provider,
          accountReference: senderAcc || 'Green Verified Badge',
          counterpartyLabel: `SOMAJ Green Verification (${providerLabel})`,
          note: `1 Month Green Verified Badge via ${providerLabel} (TrxID: ${gatewayTrxId})`,
          status: 'COMPLETED',
          gatewayRef: paidIntent.intentRef,
          gatewayTrxId,
        })
        .returning();
      transaction = txRow;
    }

    await tx.insert(auditLogs).values({
      userId: paidIntent.userId,
      actorType: 'PERSONAL',
      actorId: paidIntent.userId,
      action: 'PAYMENT_VERIFIED',
      resourceType: 'payment_intents',
      resourceId: paidIntent.intentRef,
      details: {
        purpose: paidIntent.purpose,
        provider: paidIntent.provider,
        amountBdt: paidIntent.amountBdt,
        gatewayTrxId,
      },
    });

    return {
      intent: paidIntent,
      wallet: updatedWallet,
      transaction,
      order: createdOrder,
      alreadyPaid: false,
      pendingNotifications,
    };
  });
}

const verifyPaymentSchema = z.object({
  gatewayTrxId: z.string().trim().min(6).max(40),
  senderAccount: z.string().trim().min(4).max(80).optional(),
  valId: z.string().trim().max(120).optional(),
  stripeSessionId: z.string().trim().max(120).optional(),
});

securityPaymentRouter.post(
  '/payments/intents/:ref/verify',
  requireAuth,
  financialRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const intentRef = String(req.params.ref || '').trim();
      const [intent] = await db
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.intentRef, intentRef))
        .limit(1);

      if (!intent || intent.userId !== req.dbUser!.id) {
        return res.status(404).json({ success: false, error: 'Payment session not found.' });
      }

      if (intent.status === 'PAID') {
        const wallet = await ensureUserWallet(req.dbUser!.id);
        return res.json({
          success: true,
          data: { intent, wallet, transaction: null, order: null, alreadyPaid: true },
        });
      }

      if (intent.status !== 'PENDING') {
        return res.status(400).json({
          success: false,
          error: `Payment session is already ${intent.status.toLowerCase()}.`,
        });
      }

      if (intent.expiresAt.getTime() < Date.now()) {
        await db
          .update(paymentIntents)
          .set({ status: 'EXPIRED', updatedAt: new Date() })
          .where(eq(paymentIntents.id, intent.id));
        return res.status(400).json({
          success: false,
          error: 'Payment checkout session expired. Please initiate a new checkout.',
        });
      }

      const parsed = verifyPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: 'Enter a valid Transaction ID (TrxID, 6–40 characters).',
        });
      }

      const cleanTrxId = parsed.data.gatewayTrxId.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (cleanTrxId.length < 6) {
        return res.status(400).json({
          success: false,
          error: 'Transaction ID (TrxID) must be at least 6 alphanumeric characters.',
        });
      }

      // Live SSLCommerz Validation if intent used SSLCOMMERZ_LIVE
      if (intent.gatewayMode === 'SSLCOMMERZ_LIVE' && parsed.data.valId) {
        const isSandbox = process.env.SSLCOMMERZ_SANDBOX === 'true';
        const valUrl = isSandbox
          ? 'https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php'
          : 'https://securepay.sslcommerz.com/validator/api/validationserverAPI.php';
        const q = new URLSearchParams({
          val_id: parsed.data.valId,
          store_id: process.env.SSLCOMMERZ_STORE_ID || '',
          store_passwd: process.env.SSLCOMMERZ_STORE_PASSWD || '',
          format: 'json',
        });
        const vRes = await fetch(`${valUrl}?${q.toString()}`);
        const vJson = (await vRes.json()) as { status?: string; amount?: string };
        if (!vRes.ok || (vJson.status !== 'VALID' && vJson.status !== 'VALIDATED')) {
          return res.status(400).json({
            success: false,
            error: 'SSLCommerz payment validation failed.',
          });
        }
      }

      // Live Stripe Validation if intent used STRIPE_LIVE
      if (intent.gatewayMode === 'STRIPE_LIVE' && process.env.STRIPE_SECRET_KEY && intent.gatewaySessionId) {
        const sRes = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(intent.gatewaySessionId)}`,
          {
            headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
          },
        );
        const sJson = (await sRes.json()) as { payment_status?: string };
        if (!sRes.ok || sJson.payment_status !== 'paid') {
          return res.status(400).json({
            success: false,
            error: 'Stripe payment has not been completed yet.',
          });
        }
      }

      const result = await fulfillPaidPaymentIntent({
        intent,
        gatewayTrxId: cleanTrxId,
        senderAccount: parsed.data.senderAccount,
      });

      if ('pendingNotifications' in result && Array.isArray(result.pendingNotifications)) {
        for (const item of result.pendingNotifications) {
          broadcastNotification(item.userId, item.notif);
        }
      }

      res.json({
        success: true,
        data: {
          intent: result.intent,
          wallet: result.wallet,
          transaction: result.transaction,
          order: result.order,
          alreadyPaid: result.alreadyPaid,
        },
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'DUPLICATE_TRX_ID') {
        return res.status(409).json({
          success: false,
          error: 'This Transaction ID (TrxID) has already been used and verified.',
        });
      }
      if (err instanceof Error && err.message === 'OUT_OF_STOCK') {
        return res.status(400).json({
          success: false,
          error: 'This product ran out of stock before checkout completed.',
        });
      }
      console.error('Verify payment intent error:', err);
      res.status(500).json({ success: false, error: 'Failed to verify payment.' });
    }
  },
);

securityPaymentRouter.post(
  '/payments/intents/:ref/cancel',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const intentRef = String(req.params.ref || '').trim();
      const [cancelled] = await db
        .update(paymentIntents)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(
          and(
            eq(paymentIntents.intentRef, intentRef),
            eq(paymentIntents.userId, req.dbUser!.id),
            eq(paymentIntents.status, 'PENDING'),
          ),
        )
        .returning();
      if (!cancelled) {
        return res.status(404).json({ success: false, error: 'Pending payment session not found.' });
      }
      res.json({ success: true, data: cancelled });
    } catch (err) {
      console.error('Cancel payment intent error:', err);
      res.status(500).json({ success: false, error: 'Failed to cancel payment session.' });
    }
  },
);

// External Gateway IPN / Redirect Callbacks (SSLCommerz & Stripe)
securityPaymentRouter.post('/payments/sslcommerz/ipn', async (req: Request, res: Response) => {
  try {
    const tranId = String(req.body?.tran_id || '').trim();
    const valId = String(req.body?.val_id || '').trim();
    const status = String(req.body?.status || '').toUpperCase();
    if (!tranId || !valId || (status !== 'VALID' && status !== 'VALIDATED')) {
      return res.status(400).json({ success: false, error: 'Invalid IPN payload.' });
    }
    if (!process.env.SSLCOMMERZ_STORE_ID || !process.env.SSLCOMMERZ_STORE_PASSWD) {
      return res.status(503).json({ success: false, error: 'SSLCommerz credentials not configured.' });
    }

    const [intent] = await db
      .select()
      .from(paymentIntents)
      .where(eq(paymentIntents.intentRef, tranId))
      .limit(1);
    if (!intent) return res.status(404).json({ success: false, error: 'Intent not found.' });

    const isSandbox = process.env.SSLCOMMERZ_SANDBOX === 'true';
    const valUrl = isSandbox
      ? 'https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php'
      : 'https://securepay.sslcommerz.com/validator/api/validationserverAPI.php';
    const q = new URLSearchParams({
      val_id: valId,
      store_id: process.env.SSLCOMMERZ_STORE_ID,
      store_passwd: process.env.SSLCOMMERZ_STORE_PASSWD,
      format: 'json',
    });
    const vRes = await fetch(`${valUrl}?${q.toString()}`);
    const vJson = (await vRes.json()) as { status?: string; bank_tran_id?: string };
    if (!vRes.ok || (vJson.status !== 'VALID' && vJson.status !== 'VALIDATED')) {
      return res.status(400).json({ success: false, error: 'Gateway validation failed.' });
    }

    const trx = (vJson.bank_tran_id || valId).toUpperCase().slice(0, 40);
    await fulfillPaidPaymentIntent({ intent, gatewayTrxId: trx });
    res.json({ success: true });
  } catch (err) {
    console.error('SSLCommerz IPN error:', err);
    res.status(500).json({ success: false });
  }
});

securityPaymentRouter.all('/payments/callback', async (req: Request, res: Response) => {
  const ref = String(req.query.ref || req.body?.tran_id || '').trim();
  const status = String(req.query.status || req.body?.status || '').toLowerCase();
  if (status === 'cancelled' || status === 'failed') {
    if (ref) {
      await db
        .update(paymentIntents)
        .set({ status: status === 'cancelled' ? 'CANCELLED' : 'FAILED', updatedAt: new Date() })
        .where(and(eq(paymentIntents.intentRef, ref), eq(paymentIntents.status, 'PENDING')));
    }
    return res.redirect(`/?payment=${encodeURIComponent(status)}&ref=${encodeURIComponent(ref)}`);
  }
  return res.redirect(`/?payment=verify&ref=${encodeURIComponent(ref)}`);
});
