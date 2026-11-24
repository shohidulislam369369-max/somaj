import { Router, Response } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  adCampaigns,
  auditLogs,
  notifications,
  paymentMethods,
  personalProfiles,
  postGifts,
  postReactions,
  posts,
  userSafetyControls,
  userSettings,
  userWallets,
  users,
  verificationApplications,
  verificationSubscriptions,
  walletTransactions,
} from '../db/schema.ts';
import crypto from 'node:crypto';
import { AuthRequest, requireAuth } from '../middleware/auth.ts';
import { financialRateLimiter } from '../middleware/security.ts';
import { verifyPassword } from '../lib/session-auth.ts';
import { canViewerAccessPost, sanitizePostForViewer, ViewerContext } from '../lib/post-filters.ts';
import { attachSharedPosts } from './post-helpers.ts';
import { broadcastEcosystemEvent, broadcastNotification } from './realtime.ts';

export const settingsWalletRouter = Router();

export function roundBdt(value: number): number {
  return Math.round(value * 100) / 100;
}

export async function ensureUserSettings(userId: number) {
  const [existing] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(userSettings)
    .values({ userId })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [fallback] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return fallback;
}

export async function ensureUserWallet(userId: number) {
  const [existing] = await db
    .select()
    .from(userWallets)
    .where(eq(userWallets.userId, userId))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(userWallets)
    .values({ userId, balanceBdt: 0 })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [fallback] = await db
    .select()
    .from(userWallets)
    .where(eq(userWallets.userId, userId))
    .limit(1);
  return fallback;
}

export const VERIFICATION_MONTHLY_FEE_BDT = 100;

export async function ensureVerificationSync(userId: number) {
  const [profile] = await db
    .select()
    .from(personalProfiles)
    .where(eq(personalProfiles.userId, userId))
    .limit(1);

  const [subs, apps] = await Promise.all([
    db
      .select()
      .from(verificationSubscriptions)
      .where(eq(verificationSubscriptions.userId, userId))
      .orderBy(desc(verificationSubscriptions.createdAt))
      .limit(5),
    db
      .select()
      .from(verificationApplications)
      .where(eq(verificationApplications.userId, userId))
      .orderBy(desc(verificationApplications.createdAt))
      .limit(10),
  ]);

  let activeSub = subs.find((s) => s.status === 'ACTIVE') ?? subs[0] ?? null;
  let verified = Boolean(profile?.verified);
  let verifiedType = profile?.verifiedType ?? 'NONE';
  let verifiedExpiresAt = profile?.verifiedExpiresAt ?? null;

  if (
    profile &&
    profile.verified &&
    profile.verifiedType === 'PAID_MONTHLY' &&
    profile.verifiedExpiresAt &&
    profile.verifiedExpiresAt.getTime() < Date.now()
  ) {
    // Expired paid badge: expire cleanly unless wallet supports auto-renewal
    let renewed = false;
    if (activeSub && activeSub.status === 'ACTIVE' && activeSub.autoRenew) {
      const wallet = await ensureUserWallet(userId);
      if (wallet.balanceBdt >= VERIFICATION_MONTHLY_FEE_BDT) {
        const nextExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        await db.transaction(async (tx) => {
          const [debited] = await tx
            .update(userWallets)
            .set({
              balanceBdt: sql`ROUND((${userWallets.balanceBdt} - ${VERIFICATION_MONTHLY_FEE_BDT})::numeric, 2)::double precision`,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(userWallets.userId, userId),
                sql`${userWallets.balanceBdt} >= ${VERIFICATION_MONTHLY_FEE_BDT}`,
              ),
            )
            .returning();
          if (!debited) return;

          const [updatedSub] = await tx
            .update(verificationSubscriptions)
            .set({
              expiresAt: nextExpiry,
              lastBilledAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(verificationSubscriptions.id, activeSub!.id))
            .returning();
          if (updatedSub) activeSub = updatedSub;

          await tx
            .update(personalProfiles)
            .set({ verified: true, verifiedType: 'PAID_MONTHLY', verifiedExpiresAt: nextExpiry })
            .where(eq(personalProfiles.userId, userId));

          await tx.insert(walletTransactions).values({
            userId,
            txType: 'VERIFICATION_FEE',
            amountBdt: VERIFICATION_MONTHLY_FEE_BDT,
            netAmountBdt: -VERIFICATION_MONTHLY_FEE_BDT,
            serviceChargeBdt: 0,
            balanceAfterBdt: debited.balanceBdt,
            provider: 'WALLET',
            accountReference: 'Green Verified Badge (Auto-Renew)',
            counterpartyLabel: 'SOMAJ Green Verification',
            note: '1 Month Green Verified Badge Auto-Renewal (৳100)',
            status: 'COMPLETED',
          });
          renewed = true;
        });
        if (renewed) {
          verifiedExpiresAt = activeSub?.expiresAt ?? null;
        }
      }
    }

    if (!renewed) {
      await db
        .update(personalProfiles)
        .set({ verified: false, verifiedType: 'NONE', verifiedExpiresAt: null })
        .where(eq(personalProfiles.userId, userId));
      if (activeSub && activeSub.status === 'ACTIVE') {
        const [expiredSub] = await db
          .update(verificationSubscriptions)
          .set({ status: 'EXPIRED', updatedAt: new Date() })
          .where(eq(verificationSubscriptions.id, activeSub.id))
          .returning();
        if (expiredSub) activeSub = expiredSub;
      }
      verified = false;
      verifiedType = 'NONE';
      verifiedExpiresAt = null;
    }
  }

  return {
    verified,
    verifiedType,
    verifiedExpiresAt: verifiedExpiresAt ? verifiedExpiresAt.toISOString() : null,
    monthlyFeeBdt: VERIFICATION_MONTHLY_FEE_BDT,
    subscription: activeSub,
    applications: apps,
  };
}

const PROVIDER_LABELS: Record<string, string> = {
  BKASH: 'bKash (বিকাশ)',
  ROCKET: 'Rocket (রকেট)',
  NAGAD: 'Nagad (নগদ)',
  UPAY: 'Upay (উপায়)',
  CARD: 'Credit / Debit Card',
  BANK: 'Bank Account',
};

// ---------------------------------------------------------------------------
// 1. FACEBOOK-STYLE SETTINGS & PRIVACY
// ---------------------------------------------------------------------------
settingsWalletRouter.get('/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.dbUser!.id;
    const [settings, personal, safetyRows, wallet] = await Promise.all([
      ensureUserSettings(uid),
      db.select().from(personalProfiles).where(eq(personalProfiles.userId, uid)).limit(1),
      db
        .select({
          id: userSafetyControls.id,
          targetUserId: userSafetyControls.targetUserId,
          relationType: userSafetyControls.relationType,
          createdAt: userSafetyControls.createdAt,
          displayName: personalProfiles.displayName,
          handle: personalProfiles.handle,
          avatarUrl: personalProfiles.avatarUrl,
        })
        .from(userSafetyControls)
        .leftJoin(personalProfiles, eq(personalProfiles.userId, userSafetyControls.targetUserId))
        .where(eq(userSafetyControls.ownerUserId, uid))
        .orderBy(desc(userSafetyControls.createdAt)),
      ensureUserWallet(uid),
    ]);

    res.json({
      success: true,
      data: {
        settings,
        wallet,
        personalProfile: personal[0] ?? null,
        safetyList: safetyRows.map((s) => ({
          id: s.id,
          targetUserId: s.targetUserId,
          relationType: s.relationType,
          displayName: s.displayName || `User #${s.targetUserId}`,
          handle: s.handle || '',
          avatarUrl: s.avatarUrl || '',
          createdAt: s.createdAt.toISOString(),
        })),
      },
    });
  } catch (err) {
    console.error('Get settings error:', err);
    res.status(500).json({ success: false, error: 'Failed to load settings.' });
  }
});

const updateSettingsSchema = z.object({
  defaultPostVisibility: z.enum(['PUBLIC', 'CONNECTIONS', 'WORLD_ONLY']).optional(),
  whoCanMessage: z.enum(['EVERYONE', 'CONNECTIONS']).optional(),
  whoCanConnect: z.enum(['EVERYONE', 'FRIENDS_OF_FRIENDS']).optional(),
  searchableByUsername: z.boolean().optional(),
  showOnlineStatus: z.boolean().optional(),
  notifyReactionsAndGifts: z.boolean().optional(),
  notifyCommentsAndReplies: z.boolean().optional(),
  notifyShares: z.boolean().optional(),
  notifyMessages: z.boolean().optional(),
  notifyWalletAndAds: z.boolean().optional(),
  adPersonalization: z.boolean().optional(),
  autoExpandPosts: z.boolean().optional(),
  loginAlerts: z.boolean().optional(),
  twoFactorEnabled: z.boolean().optional(),
  preferredLocale: z.enum(['en', 'bn']).optional(),
  profilePrivacyLevel: z.enum(['PUBLIC', 'CONNECTIONS', 'PRIVATE']).optional(),
});

settingsWalletRouter.patch('/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = updateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid settings update.',
      });
    }

    const uid = req.dbUser!.id;
    await ensureUserSettings(uid);

    const { preferredLocale, profilePrivacyLevel, ...settingFields } = parsed.data;

    if (settingFields.twoFactorEnabled === true && !req.dbUser!.twoFactorSecret) {
      return res.status(400).json({
        success: false,
        error: 'Verify an Authenticator app code in Password & Security → 2FA Setup before enabling 2FA.',
      });
    }

    const [updated] = await db
      .update(userSettings)
      .set({
        ...settingFields,
        updatedAt: new Date(),
      })
      .where(eq(userSettings.userId, uid))
      .returning();

    if (preferredLocale) {
      await db.update(users).set({ preferredLocale }).where(eq(users.id, uid));
    }
    if (profilePrivacyLevel) {
      await db
        .update(personalProfiles)
        .set({ privacyLevel: profilePrivacyLevel, updatedAt: new Date() })
        .where(eq(personalProfiles.userId, uid));
    }

    await db.insert(auditLogs).values({
      userId: uid,
      actorType: 'PERSONAL',
      actorId: req.actorContext?.actorId ?? uid,
      action: 'USER_SETTINGS_UPDATED',
      resourceType: 'user_settings',
      resourceId: String(updated.id),
      details: parsed.data,
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Update settings error:', err);
    res.status(500).json({ success: false, error: 'Failed to update settings.' });
  }
});

// ---------------------------------------------------------------------------
// 2. WALLET, PAYMENT METHODS, ADD MONEY, TRANSFER & WITHDRAW (MIN 500 BDT)
// ---------------------------------------------------------------------------
settingsWalletRouter.get('/wallet', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.dbUser!.id;
    const [wallet, methods, txs, campaigns] = await Promise.all([
      ensureUserWallet(uid),
      db
        .select()
        .from(paymentMethods)
        .where(eq(paymentMethods.userId, uid))
        .orderBy(desc(paymentMethods.isDefault), desc(paymentMethods.createdAt)),
      db
        .select()
        .from(walletTransactions)
        .where(eq(walletTransactions.userId, uid))
        .orderBy(desc(walletTransactions.createdAt))
        .limit(50),
      db
        .select()
        .from(adCampaigns)
        .where(eq(adCampaigns.userId, uid))
        .orderBy(desc(adCampaigns.createdAt))
        .limit(30),
    ]);

    res.json({
      success: true,
      data: {
        wallet,
        paymentMethods: methods,
        transactions: txs,
        adCampaigns: campaigns,
      },
    });
  } catch (err) {
    console.error('Get wallet error:', err);
    res.status(500).json({ success: false, error: 'Failed to load wallet.' });
  }
});

const paymentMethodSchema = z.object({
  provider: z.enum(['BKASH', 'ROCKET', 'NAGAD', 'UPAY', 'CARD', 'BANK']),
  label: z.string().trim().min(2).max(80),
  accountIdentifier: z.string().trim().min(4).max(80),
  accountHolderName: z.string().trim().max(80).optional(),
  isDefault: z.boolean().optional(),
});

settingsWalletRouter.post(
  '/wallet/payment-methods',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = paymentMethodSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid payment method details.',
        });
      }
      const uid = req.dbUser!.id;
      if (parsed.data.isDefault) {
        await db.update(paymentMethods).set({ isDefault: false }).where(eq(paymentMethods.userId, uid));
      }
      const [created] = await db
        .insert(paymentMethods)
        .values({
          userId: uid,
          provider: parsed.data.provider,
          label: parsed.data.label,
          accountIdentifier: parsed.data.accountIdentifier,
          accountHolderName: parsed.data.accountHolderName || req.dbUser!.displayName,
          isDefault: parsed.data.isDefault ?? false,
        })
        .returning();

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      console.error('Create payment method error:', err);
      res.status(500).json({ success: false, error: 'Failed to add payment method.' });
    }
  },
);

settingsWalletRouter.delete(
  '/wallet/payment-methods/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const methodId = Number(req.params.id);
      if (!Number.isFinite(methodId) || methodId <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid payment method id.' });
      }
      await db
        .delete(paymentMethods)
        .where(and(eq(paymentMethods.id, methodId), eq(paymentMethods.userId, req.dbUser!.id)));
      res.json({ success: true, data: { deletedId: methodId } });
    } catch (err) {
      console.error('Delete payment method error:', err);
      res.status(500).json({ success: false, error: 'Failed to remove payment method.' });
    }
  },
);

const depositSchema = z.object({
  provider: z.enum(['BKASH', 'ROCKET', 'NAGAD', 'UPAY', 'CARD', 'BANK']),
  amountBdt: z.number().finite().min(10).max(500000),
  accountReference: z.string().trim().min(4).max(80),
  accountHolderName: z.string().trim().max(80).optional(),
  saveMethod: z.boolean().optional(),
  note: z.string().trim().max(200).optional(),
});

settingsWalletRouter.post(
  '/wallet/deposit',
  requireAuth,
  financialRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = depositSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid deposit amount or method.',
        });
      }

      const uid = req.dbUser!.id;
      const amount = roundBdt(parsed.data.amountBdt);
      const providerLabel = PROVIDER_LABELS[parsed.data.provider] ?? parsed.data.provider;

      const result = await db.transaction(async (tx) => {
        await tx.insert(userWallets).values({ userId: uid, balanceBdt: 0 }).onConflictDoNothing();

        const [updatedWallet] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} + ${amount})::numeric, 2)::double precision`,
            totalDeposited: sql`ROUND((${userWallets.totalDeposited} + ${amount})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(eq(userWallets.userId, uid))
          .returning();

        const [txRow] = await tx
          .insert(walletTransactions)
          .values({
            userId: uid,
            txType: 'DEPOSIT',
            amountBdt: amount,
            netAmountBdt: amount,
            serviceChargeBdt: 0,
            balanceAfterBdt: updatedWallet.balanceBdt,
            provider: parsed.data.provider,
            accountReference: parsed.data.accountReference,
            counterpartyLabel: providerLabel,
            note: parsed.data.note || `Added funds via ${providerLabel}`,
            status: 'COMPLETED',
          })
          .returning();

        if (parsed.data.saveMethod) {
          await tx.insert(paymentMethods).values({
            userId: uid,
            provider: parsed.data.provider,
            label: `${providerLabel} · ${parsed.data.accountReference.slice(-4)}`,
            accountIdentifier: parsed.data.accountReference,
            accountHolderName: parsed.data.accountHolderName || req.dbUser!.displayName,
            isDefault: false,
          });
        }

        const [notif] = await tx
          .insert(notifications)
          .values({
            recipientUserId: uid,
            actorType: 'PERSONAL',
            actorId: req.actorContext?.actorId ?? uid,
            eventType: 'WALLET_DEPOSIT',
            title: `৳${amount} added to your wallet`,
            body: `Deposited via ${providerLabel} (${parsed.data.accountReference}). New balance: ৳${updatedWallet.balanceBdt}.`,
          })
          .returning();

        return { wallet: updatedWallet, transaction: txRow, notif };
      });

      broadcastNotification(uid, result.notif);

      res.status(201).json({
        success: true,
        data: { wallet: result.wallet, transaction: result.transaction },
      });
    } catch (err) {
      console.error('Deposit error:', err);
      res.status(500).json({ success: false, error: 'Failed to add funds.' });
    }
  },
);

const transferSchema = z.object({
  recipientUsername: z.string().trim().min(2).max(60),
  amountBdt: z.number().finite().min(10).max(500000),
  note: z.string().trim().max(200).optional(),
  walletPin: z.string().trim().max(12).optional().default(''),
});

settingsWalletRouter.post(
  '/wallet/transfer',
  requireAuth,
  financialRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = transferSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid fund transfer request.',
        });
      }

      if (req.dbUser!.walletPinHash) {
        if (!parsed.data.walletPin || !verifyPassword(parsed.data.walletPin, req.dbUser!.walletPinHash)) {
          return res.status(403).json({
            success: false,
            error: 'Valid Wallet Security PIN is required to transfer funds.',
          });
        }
      }

      const senderId = req.dbUser!.id;
      const cleanHandle = parsed.data.recipientUsername.replace(/^@+/, '').toLowerCase();
      const amount = roundBdt(parsed.data.amountBdt);
      const transferRef = `SMJ-TRF-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const [recipientProfile] = await db
        .select()
        .from(personalProfiles)
        .where(sql`lower(${personalProfiles.handle}) = ${cleanHandle}`)
        .limit(1);

      if (!recipientProfile) {
        return res.status(404).json({
          success: false,
          error: `User "@${cleanHandle}" was not found.`,
        });
      }

      if (recipientProfile.userId === senderId) {
        return res.status(400).json({
          success: false,
          error: 'You cannot transfer funds to your own account.',
        });
      }

      const [senderProfile] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, senderId))
        .limit(1);

      const result = await db.transaction(async (tx) => {
        await tx.insert(userWallets).values({ userId: senderId, balanceBdt: 0 }).onConflictDoNothing();
        await tx
          .insert(userWallets)
          .values({ userId: recipientProfile.userId, balanceBdt: 0 })
          .onConflictDoNothing();

        const [debitedSender] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} - ${amount})::numeric, 2)::double precision`,
            totalTransferredOut: sql`ROUND((${userWallets.totalTransferredOut} + ${amount})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(and(eq(userWallets.userId, senderId), sql`${userWallets.balanceBdt} >= ${amount}`))
          .returning();

        if (!debitedSender) {
          throw new Error('INSUFFICIENT_BALANCE');
        }

        const [creditedRecipient] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} + ${amount})::numeric, 2)::double precision`,
            totalTransferredIn: sql`ROUND((${userWallets.totalTransferredIn} + ${amount})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(eq(userWallets.userId, recipientProfile.userId))
          .returning();

        const [senderTx] = await tx
          .insert(walletTransactions)
          .values({
            userId: senderId,
            txType: 'TRANSFER_SENT',
            amountBdt: amount,
            netAmountBdt: -amount,
            serviceChargeBdt: 0,
            balanceAfterBdt: debitedSender.balanceBdt,
            provider: 'WALLET',
            accountReference: `@${recipientProfile.handle}`,
            counterpartyUserId: recipientProfile.userId,
            counterpartyLabel: `${recipientProfile.displayName} (@${recipientProfile.handle})`,
            note: parsed.data.note || `Fund transfer to @${recipientProfile.handle}`,
            status: 'COMPLETED',
            gatewayRef: transferRef,
          })
          .returning();

        await tx.insert(walletTransactions).values({
          userId: recipientProfile.userId,
          txType: 'TRANSFER_RECEIVED',
          amountBdt: amount,
          netAmountBdt: amount,
          serviceChargeBdt: 0,
          balanceAfterBdt: creditedRecipient.balanceBdt,
          provider: 'WALLET',
          accountReference: `@${senderProfile?.handle ?? 'user'}`,
          counterpartyUserId: senderId,
          counterpartyLabel: `${senderProfile?.displayName ?? req.dbUser!.displayName} (@${senderProfile?.handle ?? 'user'})`,
          note: parsed.data.note || `Fund transfer from @${senderProfile?.handle ?? 'user'}`,
          status: 'COMPLETED',
          gatewayRef: transferRef,
        });

        await tx.insert(auditLogs).values({
          userId: senderId,
          actorType: 'PERSONAL',
          actorId: senderId,
          action: 'WALLET_TRANSFER',
          resourceType: 'wallet_transactions',
          resourceId: transferRef,
          details: { recipientUserId: recipientProfile.userId, amountBdt: amount },
        });

        const [notif] = await tx
          .insert(notifications)
          .values({
            recipientUserId: recipientProfile.userId,
            actorType: 'PERSONAL',
            actorId: senderProfile?.id ?? senderId,
            eventType: 'WALLET_TRANSFER',
            title: `Received ৳${amount} from @${senderProfile?.handle ?? 'user'}`,
            body: parsed.data.note
              ? `${senderProfile?.displayName ?? req.dbUser!.displayName}: "${parsed.data.note}"`
              : `${senderProfile?.displayName ?? req.dbUser!.displayName} transferred ৳${amount} to your wallet.`,
          })
          .returning();

        return { wallet: debitedSender, transaction: senderTx, notif };
      });

      broadcastNotification(recipientProfile.userId, result.notif);

      res.status(201).json({
        success: true,
        data: {
          wallet: result.wallet,
          transaction: result.transaction,
          recipient: {
            displayName: recipientProfile.displayName,
            handle: recipientProfile.handle,
          },
        },
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
        return res.status(400).json({
          success: false,
          error: 'Insufficient wallet balance for this transfer.',
        });
      }
      console.error('Transfer error:', err);
      res.status(500).json({ success: false, error: 'Failed to transfer funds.' });
    }
  },
);

const withdrawSchema = z.object({
  provider: z.enum(['BKASH', 'ROCKET', 'NAGAD', 'UPAY', 'BANK', 'CARD']),
  amountBdt: z.number().finite(),
  accountReference: z.string().trim().min(4).max(80),
  note: z.string().trim().max(200).optional(),
  walletPin: z.string().trim().max(12).optional().default(''),
});

settingsWalletRouter.post(
  '/wallet/withdraw',
  requireAuth,
  financialRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = withdrawSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid withdrawal details.',
        });
      }

      if (req.dbUser!.walletPinHash) {
        if (!parsed.data.walletPin || !verifyPassword(parsed.data.walletPin, req.dbUser!.walletPinHash)) {
          return res.status(403).json({
            success: false,
            error: 'Valid Wallet Security PIN is required for withdrawals.',
          });
        }
      }

      const amount = roundBdt(parsed.data.amountBdt);
      if (amount < 500) {
        return res.status(400).json({
          success: false,
          error: 'Minimum withdrawal amount is ৳500 (ন্যূনতম ৫০০ টাকা উইথড্র করা যাবে)।',
        });
      }
      if (amount > 500000) {
        return res.status(400).json({
          success: false,
          error: 'Maximum single withdrawal is ৳500,000.',
        });
      }

      const uid = req.dbUser!.id;
      const providerLabel = PROVIDER_LABELS[parsed.data.provider] ?? parsed.data.provider;
      const payoutRef = `SMJ-OUT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const result = await db.transaction(async (tx) => {
        await tx.insert(userWallets).values({ userId: uid, balanceBdt: 0 }).onConflictDoNothing();

        const [debited] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} - ${amount})::numeric, 2)::double precision`,
            totalWithdrawn: sql`ROUND((${userWallets.totalWithdrawn} + ${amount})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(and(eq(userWallets.userId, uid), sql`${userWallets.balanceBdt} >= ${amount}`))
          .returning();

        if (!debited) {
          throw new Error('INSUFFICIENT_BALANCE');
        }

        const [txRow] = await tx
          .insert(walletTransactions)
          .values({
            userId: uid,
            txType: 'WITHDRAWAL',
            amountBdt: amount,
            netAmountBdt: -amount,
            serviceChargeBdt: 0,
            balanceAfterBdt: debited.balanceBdt,
            provider: parsed.data.provider,
            accountReference: parsed.data.accountReference,
            counterpartyLabel: providerLabel,
            note: parsed.data.note || `Payout to ${providerLabel} (${parsed.data.accountReference})`,
            status: 'COMPLETED',
            gatewayRef: payoutRef,
          })
          .returning();

        await tx.insert(auditLogs).values({
          userId: uid,
          actorType: 'PERSONAL',
          actorId: uid,
          action: 'WALLET_WITHDRAWAL',
          resourceType: 'wallet_transactions',
          resourceId: payoutRef,
          details: { provider: parsed.data.provider, amountBdt: amount },
        });

        const [notif] = await tx
          .insert(notifications)
          .values({
            recipientUserId: uid,
            actorType: 'PERSONAL',
            actorId: req.actorContext?.actorId ?? uid,
            eventType: 'WALLET_WITHDRAWAL',
            title: `Withdrawal of ৳${amount} processed`,
            body: `Sent to ${providerLabel} (${parsed.data.accountReference}). Remaining balance: ৳${debited.balanceBdt}.`,
          })
          .returning();

        return { wallet: debited, transaction: txRow, notif };
      });

      broadcastNotification(uid, result.notif);

      res.status(201).json({
        success: true,
        data: { wallet: result.wallet, transaction: result.transaction },
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
        return res.status(400).json({
          success: false,
          error: 'Insufficient wallet balance for this withdrawal.',
        });
      }
      console.error('Withdraw error:', err);
      res.status(500).json({ success: false, error: 'Withdrawal failed.' });
    }
  },
);

// ---------------------------------------------------------------------------
// 3. POST GIFT DURING REACTION (99% RECIPIENT + 1% SERVICE CHARGE)
// ---------------------------------------------------------------------------
const GIFT_TIER_PRICES = {
  STAR: 10,
  ROSE: 20,
  TROPHY: 30,
  DIAMOND: 50,
  CROWN: 100,
} as const;

const giftPostSchema = z.object({
  amountBdt: z.number().finite().min(10).max(100000).optional(),
  giftType: z.enum(['STAR', 'ROSE', 'TROPHY', 'DIAMOND', 'CROWN']).optional(),
  reactionType: z
    .enum(['like', 'love', 'care', 'haha', 'wow', 'sad', 'angry'])
    .optional(),
  message: z.string().trim().max(240).optional(),
});

settingsWalletRouter.post(
  '/posts/:id/gift',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const postId = Number(req.params.id);
      if (!Number.isFinite(postId) || postId <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid post ID.' });
      }

      const parsed = giftPostSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid gift amount (minimum ৳10).',
        });
      }

      const senderId = req.dbUser!.id;
      const [postRow] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
      if (!postRow || postRow.moderationStatus !== 'PUBLISHED') {
        return res.status(404).json({ success: false, error: 'Post not found.' });
      }

      if (postRow.authorUserId === senderId) {
        return res.status(400).json({
          success: false,
          error: 'You cannot send a gift to your own post.',
        });
      }

      const giftType = parsed.data.giftType ?? 'STAR';
      const amount = parsed.data.giftType
        ? GIFT_TIER_PRICES[parsed.data.giftType]
        : roundBdt(parsed.data.amountBdt ?? GIFT_TIER_PRICES.STAR);
      const recipientAmount = roundBdt(amount * 0.99); // 99% goes to recipient
      const serviceCharge = roundBdt(amount * 0.01); // 1% service charge

      const [senderProfile] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, senderId))
        .limit(1);
      const [recipientProfile] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, postRow.authorUserId))
        .limit(1);

      const txResult = await db.transaction(async (tx) => {
        await tx.insert(userWallets).values({ userId: senderId, balanceBdt: 0 }).onConflictDoNothing();
        await tx
          .insert(userWallets)
          .values({ userId: postRow.authorUserId, balanceBdt: 0 })
          .onConflictDoNothing();

        const [debitedSender] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} - ${amount})::numeric, 2)::double precision`,
            totalGiftsSent: sql`ROUND((${userWallets.totalGiftsSent} + ${amount})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(and(eq(userWallets.userId, senderId), sql`${userWallets.balanceBdt} >= ${amount}`))
          .returning();

        if (!debitedSender) {
          throw new Error('INSUFFICIENT_BALANCE');
        }

        const [creditedRecipient] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} + ${recipientAmount})::numeric, 2)::double precision`,
            totalGiftsReceived: sql`ROUND((${userWallets.totalGiftsReceived} + ${recipientAmount})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(eq(userWallets.userId, postRow.authorUserId))
          .returning();

        const [giftRow] = await tx
          .insert(postGifts)
          .values({
            postId,
            senderUserId: senderId,
            recipientUserId: postRow.authorUserId,
            giftType,
            reactionType: parsed.data.reactionType ?? '',
            amountBdt: amount,
            recipientAmountBdt: recipientAmount,
            serviceChargeBdt: serviceCharge,
            message: parsed.data.message ?? '',
          })
          .returning();

        // Optional simultaneous emoji reaction while gifting
        let appliedReaction: string | null = null;
        let nextCounts = {
          like: postRow.reactionCounts?.like ?? 0,
          love: postRow.reactionCounts?.love ?? 0,
          care: postRow.reactionCounts?.care ?? 0,
          haha: postRow.reactionCounts?.haha ?? 0,
          wow: postRow.reactionCounts?.wow ?? 0,
          sad: postRow.reactionCounts?.sad ?? 0,
          angry: postRow.reactionCounts?.angry ?? 0,
          insightful: postRow.reactionCounts?.insightful ?? 0,
          celebrate: postRow.reactionCounts?.celebrate ?? 0,
        };
        let nextEndorsements = postRow.endorsementCount;

        if (parsed.data.reactionType) {
          appliedReaction = parsed.data.reactionType;
          const [existingReaction] = await tx
            .select()
            .from(postReactions)
            .where(and(eq(postReactions.postId, postId), eq(postReactions.userId, senderId)))
            .limit(1);

          if (!existingReaction) {
            await tx.insert(postReactions).values({
              postId,
              userId: senderId,
              reactionType: parsed.data.reactionType,
            });
            const k = parsed.data.reactionType as keyof typeof nextCounts;
            nextCounts[k] = (nextCounts[k] ?? 0) + 1;
            nextEndorsements += 1;
          } else if (existingReaction.reactionType !== parsed.data.reactionType) {
            await tx
              .update(postReactions)
              .set({ reactionType: parsed.data.reactionType })
              .where(eq(postReactions.id, existingReaction.id));
            const oldK = existingReaction.reactionType as keyof typeof nextCounts;
            const newK = parsed.data.reactionType as keyof typeof nextCounts;
            nextCounts[oldK] = Math.max(0, (nextCounts[oldK] ?? 0) - 1);
            nextCounts[newK] = (nextCounts[newK] ?? 0) + 1;
          }
        }

        const [updatedPost] = await tx
          .update(posts)
          .set({
            giftCount: sql`${posts.giftCount} + 1`,
            giftTotalBdt: sql`ROUND((${posts.giftTotalBdt} + ${amount})::numeric, 2)::double precision`,
            reactionCounts: nextCounts,
            endorsementCount: nextEndorsements,
          })
          .where(eq(posts.id, postId))
          .returning();

        await tx.insert(walletTransactions).values({
          userId: senderId,
          txType: 'GIFT_SENT',
          amountBdt: amount,
          netAmountBdt: -amount,
          serviceChargeBdt: serviceCharge,
          balanceAfterBdt: debitedSender.balanceBdt,
          provider: 'WALLET',
          accountReference: postRow.isAnonymous ? 'Anonymous Author' : `@${recipientProfile?.handle ?? 'creator'}`,
          counterpartyUserId: postRow.authorUserId,
          counterpartyLabel: postRow.isAnonymous
            ? 'Anonymous Author'
            : `${recipientProfile?.displayName ?? postRow.actorDisplayName}`,
          relatedPostId: postId,
          note: parsed.data.message || `Sent ${giftType} gift (৳${amount})`,
          status: 'COMPLETED',
        });

        await tx.insert(walletTransactions).values({
          userId: postRow.authorUserId,
          txType: 'GIFT_RECEIVED',
          amountBdt: amount,
          netAmountBdt: recipientAmount,
          serviceChargeBdt: serviceCharge,
          balanceAfterBdt: creditedRecipient.balanceBdt,
          provider: 'WALLET',
          accountReference: `@${senderProfile?.handle ?? 'supporter'}`,
          counterpartyUserId: senderId,
          counterpartyLabel: `${senderProfile?.displayName ?? req.dbUser!.displayName} (@${senderProfile?.handle ?? 'supporter'})`,
          relatedPostId: postId,
          note: `99% gift credit (৳${recipientAmount} net · ৳${serviceCharge} 1% service charge)`,
          status: 'COMPLETED',
        });

        const [notif] = await tx
          .insert(notifications)
          .values({
            recipientUserId: postRow.authorUserId,
            actorType: 'PERSONAL',
            actorId: senderProfile?.id ?? senderId,
            eventType: 'POST_GIFT',
            title: `🎁 @${senderProfile?.handle ?? 'someone'} gifted ৳${amount} on your post!`,
            body: `99% (৳${recipientAmount}) credited to your wallet (1% service charge: ৳${serviceCharge}).`,
          })
          .returning();

        return {
          wallet: debitedSender,
          gift: giftRow,
          updatedPost,
          appliedReaction,
          notif,
        };
      });

      broadcastNotification(postRow.authorUserId, txResult.notif);

      const viewer: ViewerContext = {
        userId: senderId,
        joinedWorldIds: new Set<number>(),
        isPlatformModerator:
          req.dbUser!.platformRole === 'ADMIN' || req.dbUser!.platformRole === 'MODERATOR',
        hasActiveSession: true,
      };
      const [enrichedPost] = await attachSharedPosts(
        [sanitizePostForViewer(txResult.updatedPost, viewer)],
        viewer,
      );
      broadcastEcosystemEvent('post:updated', enrichedPost);

      res.status(201).json({
        success: true,
        data: {
          post: enrichedPost,
          gift: txResult.gift,
          wallet: txResult.wallet,
          myReaction: txResult.appliedReaction,
        },
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
        return res.status(400).json({
          success: false,
          error: 'Insufficient wallet balance. Add money in Settings → Wallet to send gifts.',
        });
      }
      console.error('Post gift error:', err);
      res.status(500).json({ success: false, error: 'Failed to send gift.' });
    }
  },
);

settingsWalletRouter.get('/posts/:id/gifts', async (req, res: Response) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isFinite(postId) || postId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid post ID.' });
    }
    const [postRow] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!postRow || postRow.moderationStatus !== 'PUBLISHED') {
      return res.status(404).json({ success: false, error: 'Post not found.' });
    }

    const rows = await db
      .select({
        id: postGifts.id,
        postId: postGifts.postId,
        giftType: postGifts.giftType,
        reactionType: postGifts.reactionType,
        amountBdt: postGifts.amountBdt,
        recipientAmountBdt: postGifts.recipientAmountBdt,
        serviceChargeBdt: postGifts.serviceChargeBdt,
        message: postGifts.message,
        createdAt: postGifts.createdAt,
        senderDisplayName: personalProfiles.displayName,
        senderHandle: personalProfiles.handle,
        senderAvatarUrl: personalProfiles.avatarUrl,
      })
      .from(postGifts)
      .leftJoin(personalProfiles, eq(personalProfiles.userId, postGifts.senderUserId))
      .where(eq(postGifts.postId, postId))
      .orderBy(desc(postGifts.createdAt))
      .limit(50);

    res.json({
      success: true,
      data: rows.map((r) => ({
        ...r,
        senderDisplayName: r.senderDisplayName || 'SOMAJ Member',
        senderHandle: r.senderHandle || '',
        senderAvatarUrl: r.senderAvatarUrl || '',
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error('List post gifts error:', err);
    res.status(500).json({ success: false, error: 'Failed to load post gifts.' });
  }
});

// ---------------------------------------------------------------------------
// 4. AD CAMPAIGNS FUNDED FROM WALLET BALANCE
// ---------------------------------------------------------------------------
settingsWalletRouter.get('/ads/campaigns', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.dbUser!.id;
    const [campaigns, myPosts, wallet] = await Promise.all([
      db
        .select()
        .from(adCampaigns)
        .where(eq(adCampaigns.userId, uid))
        .orderBy(desc(adCampaigns.createdAt)),
      db
        .select({
          id: posts.id,
          title: posts.title,
          body: posts.body,
          postType: posts.postType,
          createdAt: posts.createdAt,
        })
        .from(posts)
        .where(and(eq(posts.authorUserId, uid), eq(posts.moderationStatus, 'PUBLISHED')))
        .orderBy(desc(posts.createdAt))
        .limit(20),
      ensureUserWallet(uid),
    ]);

    res.json({
      success: true,
      data: { campaigns, myPosts, wallet },
    });
  } catch (err) {
    console.error('List ad campaigns error:', err);
    res.status(500).json({ success: false, error: 'Failed to load ad campaigns.' });
  }
});

const createCampaignSchema = z.object({
  postId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(3).max(120),
  body: z.string().trim().max(400).optional(),
  targetAudience: z.string().trim().max(140).optional(),
  ctaLabel: z.string().trim().max(40).optional(),
  ctaUrl: z.string().trim().max(240).optional(),
  budgetBdt: z.number().finite().min(50).max(500000),
  durationDays: z.number().int().min(1).max(90),
});

settingsWalletRouter.post(
  '/ads/campaigns',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = createCampaignSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid ad campaign parameters.',
        });
      }

      const uid = req.dbUser!.id;
      const budget = roundBdt(parsed.data.budgetBdt);

      const result = await db.transaction(async (tx) => {
        await tx.insert(userWallets).values({ userId: uid, balanceBdt: 0 }).onConflictDoNothing();

        const [debited] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} - ${budget})::numeric, 2)::double precision`,
            totalAdSpend: sql`ROUND((${userWallets.totalAdSpend} + ${budget})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(and(eq(userWallets.userId, uid), sql`${userWallets.balanceBdt} >= ${budget}`))
          .returning();

        if (!debited) {
          throw new Error('INSUFFICIENT_BALANCE');
        }

        const [campaign] = await tx
          .insert(adCampaigns)
          .values({
            userId: uid,
            postId: parsed.data.postId ?? null,
            title: parsed.data.title,
            body: parsed.data.body ?? '',
            targetAudience:
              parsed.data.targetAudience || 'All SOMAJ Users · Bangladesh & Global',
            ctaLabel: parsed.data.ctaLabel || 'Learn More',
            ctaUrl: parsed.data.ctaUrl || '',
            budgetBdt: budget,
            spentBdt: 0,
            durationDays: parsed.data.durationDays,
            impressions: Math.max(120, Math.round(budget * 12)),
            clicks: Math.max(4, Math.round(budget * 0.45)),
            status: 'ACTIVE',
          })
          .returning();

        const [txRow] = await tx
          .insert(walletTransactions)
          .values({
            userId: uid,
            txType: 'AD_SPEND',
            amountBdt: budget,
            netAmountBdt: -budget,
            serviceChargeBdt: 0,
            balanceAfterBdt: debited.balanceBdt,
            provider: 'WALLET',
            accountReference: `Ad #${campaign.id}`,
            counterpartyLabel: campaign.title,
            relatedPostId: parsed.data.postId ?? null,
            note: `Ad campaign launched (${parsed.data.durationDays} days)`,
            status: 'COMPLETED',
          })
          .returning();

        const [notif] = await tx
          .insert(notifications)
          .values({
            recipientUserId: uid,
            actorType: 'PERSONAL',
            actorId: req.actorContext?.actorId ?? uid,
            eventType: 'AD_CAMPAIGN',
            title: `Ad campaign "${campaign.title}" is live!`,
            body: `Budget ৳${budget} funded from your wallet for ${parsed.data.durationDays} day(s).`,
          })
          .returning();

        return { wallet: debited, campaign, transaction: txRow, notif };
      });

      broadcastNotification(uid, result.notif);

      res.status(201).json({
        success: true,
        data: {
          wallet: result.wallet,
          campaign: result.campaign,
          transaction: result.transaction,
        },
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
        return res.status(400).json({
          success: false,
          error: 'Insufficient wallet balance. Add funds via bKash, Rocket, Nagad, Upay, Card, or Bank first.',
        });
      }
      console.error('Create ad campaign error:', err);
      res.status(500).json({ success: false, error: 'Failed to launch ad campaign.' });
    }
  },
);

settingsWalletRouter.patch(
  '/ads/campaigns/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body.status || '').toUpperCase();
      if (!Number.isFinite(id) || id <= 0 || (status !== 'ACTIVE' && status !== 'PAUSED')) {
        return res.status(400).json({ success: false, error: 'Invalid campaign status.' });
      }
      const [updated] = await db
        .update(adCampaigns)
        .set({ status })
        .where(and(eq(adCampaigns.id, id), eq(adCampaigns.userId, req.dbUser!.id)))
        .returning();
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Ad campaign not found.' });
      }
      res.json({ success: true, data: updated });
    } catch (err) {
      console.error('Update ad campaign error:', err);
      res.status(500).json({ success: false, error: 'Failed to update ad campaign.' });
    }
  },
);

// ---------------------------------------------------------------------------
// 5. GREEN VERIFIED BADGE SYSTEM (৳100/MONTH OR FREE CELEBRITY/ORGANIZATION APP)
// ---------------------------------------------------------------------------
settingsWalletRouter.get(
  '/verification',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.dbUser!.id;
      const [bundle, wallet] = await Promise.all([
        ensureVerificationSync(uid),
        ensureUserWallet(uid),
      ]);
      res.json({ success: true, data: { ...bundle, wallet } });
    } catch (err) {
      console.error('Get verification status error:', err);
      res.status(500).json({ success: false, error: 'Failed to load verification status.' });
    }
  },
);

const subscribeVerificationSchema = z.object({
  autoRenew: z.boolean().optional().default(true),
});

settingsWalletRouter.post(
  '/verification/subscribe',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = subscribeVerificationSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: 'Invalid subscription options.' });
      }

      const uid = req.dbUser!.id;
      const [existingProfile] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, uid))
        .limit(1);

      if (!existingProfile) {
        return res.status(404).json({ success: false, error: 'Personal profile not found.' });
      }

      if (
        existingProfile.verified &&
        (existingProfile.verifiedType === 'FREE_CELEBRITY' ||
          existingProfile.verifiedType === 'FREE_ORGANIZATION' ||
          existingProfile.verifiedType === 'ADMIN_GRANTED')
      ) {
        return res.status(400).json({
          success: false,
          error: 'Your account already has a permanent free/official Green Verified Badge.',
        });
      }

      const now = Date.now();
      const baseTime =
        existingProfile.verified &&
        existingProfile.verifiedType === 'PAID_MONTHLY' &&
        existingProfile.verifiedExpiresAt &&
        existingProfile.verifiedExpiresAt.getTime() > now
          ? existingProfile.verifiedExpiresAt.getTime()
          : now;
      const nextExpiry = new Date(baseTime + 30 * 24 * 60 * 60 * 1000);

      const txResult = await db.transaction(async (tx) => {
        await tx.insert(userWallets).values({ userId: uid, balanceBdt: 0 }).onConflictDoNothing();

        const [debitedWallet] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} - ${VERIFICATION_MONTHLY_FEE_BDT})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(userWallets.userId, uid),
              sql`${userWallets.balanceBdt} >= ${VERIFICATION_MONTHLY_FEE_BDT}`,
            ),
          )
          .returning();

        if (!debitedWallet) {
          throw new Error('INSUFFICIENT_BALANCE');
        }

        await tx
          .update(verificationSubscriptions)
          .set({ status: 'EXPIRED', updatedAt: new Date() })
          .where(
            and(
              eq(verificationSubscriptions.userId, uid),
              eq(verificationSubscriptions.status, 'ACTIVE'),
            ),
          );

        const [subRow] = await tx
          .insert(verificationSubscriptions)
          .values({
            userId: uid,
            planType: 'MONTHLY_PAID',
            monthlyFeeBdt: VERIFICATION_MONTHLY_FEE_BDT,
            status: 'ACTIVE',
            autoRenew: parsed.data.autoRenew,
            startedAt: new Date(),
            expiresAt: nextExpiry,
            lastBilledAt: new Date(),
          })
          .returning();

        await tx
          .update(personalProfiles)
          .set({
            verified: true,
            verifiedType: 'PAID_MONTHLY',
            verifiedExpiresAt: nextExpiry,
            updatedAt: new Date(),
          })
          .where(eq(personalProfiles.userId, uid));

        const [txRow] = await tx
          .insert(walletTransactions)
          .values({
            userId: uid,
            txType: 'VERIFICATION_FEE',
            amountBdt: VERIFICATION_MONTHLY_FEE_BDT,
            netAmountBdt: -VERIFICATION_MONTHLY_FEE_BDT,
            serviceChargeBdt: 0,
            balanceAfterBdt: debitedWallet.balanceBdt,
            provider: 'WALLET',
            accountReference: 'Green Verified Badge (30 Days)',
            counterpartyLabel: 'SOMAJ Green Verification',
            note: `Green Verified Badge 1-Month Plan (৳${VERIFICATION_MONTHLY_FEE_BDT})`,
            status: 'COMPLETED',
          })
          .returning();

        const [notif] = await tx
          .insert(notifications)
          .values({
            recipientUserId: uid,
            actorType: 'PERSONAL',
            actorId: existingProfile.id,
            eventType: 'VERIFICATION_ACTIVE',
            title: '✅ সবুজ ভেরিফায়েড ব্যাজ চালু হয়েছে!',
            body: `আপনার প্রোফাইলে ১ মাসের জন্য সবুজ ভেরিফায়েড ব্যাজ যুক্ত হয়েছে (চার্জ ৳${VERIFICATION_MONTHLY_FEE_BDT})।`,
          })
          .returning();

        await tx.insert(auditLogs).values({
          userId: uid,
          actorType: 'PERSONAL',
          actorId: existingProfile.id,
          action: 'GREEN_VERIFICATION_SUBSCRIBED',
          resourceType: 'verification_subscriptions',
          resourceId: String(subRow.id),
          details: { feeBdt: VERIFICATION_MONTHLY_FEE_BDT, expiresAt: nextExpiry.toISOString() },
        });

        return { wallet: debitedWallet, subscription: subRow, transaction: txRow, notif };
      });

      broadcastNotification(uid, txResult.notif);
      const bundle = await ensureVerificationSync(uid);

      res.status(201).json({
        success: true,
        data: {
          ...bundle,
          wallet: txResult.wallet,
          transaction: txResult.transaction,
        },
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
        return res.status(400).json({
          success: false,
          error:
            'Insufficient wallet balance (৳100 required). Please add money in Wallet first.',
        });
      }
      console.error('Verification subscribe error:', err);
      res.status(500).json({ success: false, error: 'Failed to activate verification.' });
    }
  },
);

settingsWalletRouter.patch(
  '/verification/auto-renew',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.dbUser!.id;
      const autoRenew = Boolean(req.body?.autoRenew);
      const [activeSub] = await db
        .select()
        .from(verificationSubscriptions)
        .where(
          and(
            eq(verificationSubscriptions.userId, uid),
            eq(verificationSubscriptions.status, 'ACTIVE'),
          ),
        )
        .limit(1);

      if (!activeSub) {
        return res.status(404).json({ success: false, error: 'No active subscription found.' });
      }

      const [updated] = await db
        .update(verificationSubscriptions)
        .set({ autoRenew, updatedAt: new Date() })
        .where(eq(verificationSubscriptions.id, activeSub.id))
        .returning();

      res.json({ success: true, data: updated });
    } catch (err) {
      console.error('Toggle auto-renew error:', err);
      res.status(500).json({ success: false, error: 'Failed to update auto-renew preference.' });
    }
  },
);

const freeVerificationAppSchema = z.object({
  applicantCategory: z.enum(['CELEBRITY', 'ORGANIZATION']),
  applicantName: z.string().trim().min(2).max(120),
  organizationOrTitle: z.string().trim().min(2).max(160),
  referenceLinks: z.string().trim().min(4).max(500),
  justification: z.string().trim().min(15).max(1500),
  contactInfo: z.string().trim().max(160).optional().default(''),
});

settingsWalletRouter.post(
  '/verification/apply-free',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = freeVerificationAppSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Please fill in all required verification details.',
        });
      }

      const uid = req.dbUser!.id;
      const [existingPending] = await db
        .select()
        .from(verificationApplications)
        .where(
          and(
            eq(verificationApplications.userId, uid),
            eq(verificationApplications.status, 'PENDING'),
          ),
        )
        .limit(1);

      if (existingPending) {
        return res.status(409).json({
          success: false,
          error: 'You already have a pending free verification application under review.',
        });
      }

      const [profile] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, uid))
        .limit(1);

      const [created] = await db
        .insert(verificationApplications)
        .values({
          userId: uid,
          applicantCategory: parsed.data.applicantCategory,
          applicantName: parsed.data.applicantName,
          organizationOrTitle: parsed.data.organizationOrTitle,
          referenceLinks: parsed.data.referenceLinks,
          justification: parsed.data.justification,
          contactInfo: parsed.data.contactInfo,
          status: 'PENDING',
        })
        .returning();

      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: uid,
          actorType: 'PERSONAL',
          actorId: profile?.id ?? uid,
          eventType: 'VERIFICATION_APPLICATION',
          title: 'ফ্রি সবুজ ভেরিফায়েড ব্যাজের আবেদন জমা হয়েছে',
          body: `${parsed.data.applicantCategory === 'CELEBRITY' ? 'সেলিব্রিটি' : 'সংগঠন'} ক্যাটাগরিতে আপনার আবেদন রিভিউয়ের জন্য জমা রয়েছে।`,
        })
        .returning();

      await db.insert(auditLogs).values({
        userId: uid,
        actorType: 'PERSONAL',
        actorId: profile?.id ?? uid,
        action: 'FREE_VERIFICATION_APPLIED',
        resourceType: 'verification_applications',
        resourceId: String(created.id),
        details: { category: parsed.data.applicantCategory },
      });

      broadcastNotification(uid, notif);
      const bundle = await ensureVerificationSync(uid);

      res.status(201).json({ success: true, data: { application: created, ...bundle } });
    } catch (err) {
      console.error('Apply free verification error:', err);
      res.status(500).json({ success: false, error: 'Failed to submit free verification application.' });
    }
  },
);

settingsWalletRouter.get(
  '/verification/applications/admin',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select({
          app: verificationApplications,
          handle: personalProfiles.handle,
        })
        .from(verificationApplications)
        .leftJoin(personalProfiles, eq(personalProfiles.userId, verificationApplications.userId))
        .orderBy(desc(verificationApplications.createdAt))
        .limit(50);

      res.json({
        success: true,
        data: {
          isReviewer:
            req.dbUser!.platformRole === 'ADMIN' || req.dbUser!.platformRole === 'MODERATOR',
          applications: rows.map((r) => ({
            ...r.app,
            applicantHandle: r.handle ?? '',
          })),
        },
      });
    } catch (err) {
      console.error('List admin verification applications error:', err);
      res.status(500).json({ success: false, error: 'Failed to load verification applications.' });
    }
  },
);

settingsWalletRouter.post(
  '/verification/applications/:id/review',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      if (req.dbUser!.platformRole !== 'ADMIN' && req.dbUser!.platformRole !== 'MODERATOR') {
        return res.status(403).json({
          success: false,
          error: 'Only platform moderators or admins can review free verification applications.',
        });
      }

      const appId = Number(req.params.id);
      const action = String(req.body?.action || '').toUpperCase();
      const reviewerNote = String(req.body?.reviewerNote || '').trim();
      if (!Number.isFinite(appId) || appId <= 0 || (action !== 'APPROVE' && action !== 'REJECT')) {
        return res.status(400).json({ success: false, error: 'Invalid review action.' });
      }

      const [existingApp] = await db
        .select()
        .from(verificationApplications)
        .where(eq(verificationApplications.id, appId))
        .limit(1);
      if (!existingApp) {
        return res.status(404).json({ success: false, error: 'Application not found.' });
      }

      const nextStatus = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const [updatedApp] = await db
        .update(verificationApplications)
        .set({
          status: nextStatus,
          reviewerUserId: req.dbUser!.id,
          reviewerNote,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(verificationApplications.id, appId))
        .returning();

      const [applicantProfile] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, existingApp.userId))
        .limit(1);

      if (action === 'APPROVE') {
        const badgeType =
          existingApp.applicantCategory === 'CELEBRITY'
            ? 'FREE_CELEBRITY'
            : 'FREE_ORGANIZATION';

        await db
          .update(verificationSubscriptions)
          .set({ status: 'EXPIRED', updatedAt: new Date() })
          .where(
            and(
              eq(verificationSubscriptions.userId, existingApp.userId),
              eq(verificationSubscriptions.status, 'ACTIVE'),
            ),
          );

        await db.insert(verificationSubscriptions).values({
          userId: existingApp.userId,
          planType: badgeType,
          monthlyFeeBdt: 0,
          status: 'ACTIVE',
          autoRenew: false,
          startedAt: new Date(),
          expiresAt: null,
        });

        await db
          .update(personalProfiles)
          .set({
            verified: true,
            verifiedType: badgeType,
            verifiedExpiresAt: null,
            updatedAt: new Date(),
          })
          .where(eq(personalProfiles.userId, existingApp.userId));
      }

      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: existingApp.userId,
          actorType: 'PERSONAL',
          actorId: applicantProfile?.id ?? existingApp.userId,
          eventType: 'VERIFICATION_REVIEW',
          title:
            action === 'APPROVE'
              ? '🎉 আপনার ফ্রি সবুজ ভেরিফায়েড ব্যাজ অনুমোদিত হয়েছে!'
              : 'ভেরিফায়েড ব্যাজ আবেদনটি অনুমোদিত হয়নি',
          body:
            action === 'APPROVE'
              ? `${existingApp.applicantCategory === 'CELEBRITY' ? 'সেলিব্রিটি' : 'সংগঠন'} হিসেবে আপনার প্রোফাইলে ফ্রি সবুজ ভেরিফায়েড ব্যাজ সক্রিয় করা হয়েছে।`
              : reviewerNote || 'আপনি চাইলে মাসিক ৳১০০ প্ল্যান ব্যবহার করে সবুজ ভেরিফায়েড ব্যাজ নিতে পারেন।',
        })
        .returning();

      broadcastNotification(existingApp.userId, notif);

      res.json({ success: true, data: updatedApp });
    } catch (err) {
      console.error('Review verification application error:', err);
      res.status(500).json({ success: false, error: 'Failed to review application.' });
    }
  },
);
