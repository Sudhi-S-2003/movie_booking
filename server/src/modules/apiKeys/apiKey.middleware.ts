import type { NextFunction, Request, Response } from "express";
import { verifyKey } from "./apiKeys.service.js";
import { User } from "../../models/user.model.js";
import { Conversation } from "../chat/models/chat.model.js";
import { verifyConversationSignature, verifyApiServiceSignature } from "../../utils/signature.util.js";
import type { AuthUser } from "../../interfaces/auth.interface.js";
import type { ApiKeyCategory } from "./apiKey.model.js";
import mongoose from "mongoose";
import { UserStatus } from "../../constants/enums.js";
import { isStaff } from "../access/access.service.js";
import { canSignInAt } from "../tenancy/tenancy.service.js";
import { TENANT_HEADER } from "../tenancy/tenancy.middleware.js";
import { ensureGuestId, GUEST_FALLBACK_NAME } from "../chat/services/guestIdentity.service.js";


/**
 * API-key authentication (X-API-Key + X-API-Secret headers).
 *
 * Tenant handling: an API key belongs to an account, and the account belongs
 * to a reseller portal. When the caller names a portal (X-Reseller header),
 * the key owner must belong to it (staff exempt) — same rule as JWT callers.
 * Without the header the portal is not enforced (server-to-server callers
 * usually don't know or send it). Every 401/403 carries a `code`.
 */
export const isAuthenticatedApiKey = async (
    req: Request,
    res: Response,
    next: NextFunction,
) => {

    // Credentials are accepted from headers only (never the body or URL), so
    // they don't end up in logs, caches or browser history.
    const apiKey = req.headers['x-api-key'];
    const apiSecret = req.headers['x-api-secret'];
    if (typeof apiKey !== 'string' || typeof apiSecret !== 'string' || !apiKey || !apiSecret) {
        return res.status(401).json({ success: false, code: 'API_KEY_MISSING', message: 'Missing API key or secret' });
    }


    const isKeyValid = await verifyKey(apiKey, apiSecret);
    if (!isKeyValid.ok) {
        return res.status(401).json({ success: false, code: 'INVALID_API_KEY', message: 'Invalid API key or secret' });
    }

    const user = await User.findById(isKeyValid.userId);
    if (!user) {
        return res.status(401).json({ success: false, code: 'INVALID_API_KEY', message: 'API key owner not found' });
    }
    if (user.status !== UserStatus.ACTIVE) {
        return res.status(401).json({ success: false, code: 'ACCOUNT_INACTIVE', message: 'API key owner account is not active' });
    }

    const portalHeader = req.headers[TENANT_HEADER];
    const portalRequested = typeof portalHeader === 'string' && portalHeader.trim() !== '';
    if (portalRequested && req.tenant && !isStaff(user) && !canSignInAt(user, req.tenant)) {
        return res.status(403).json({
            success: false, code: 'WRONG_PORTAL', message: 'This API key belongs to another provider’s portal',
        });
    }

    req.user = user as AuthUser;
    req.apiKeyCategory = isKeyValid.category;
    req.apiKeyId = isKeyValid.keyId;
    next();

}

/**
 * Middleware for external users accessing a chat via a signed URL.
 * Verifies the HMAC signature (bound to the conversation's `linkVersion`)
 * and expiry, then attaches the guest identity (stable `guestId`).
 */
export const isChatSignatureValid = async (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    try {
        const id = req.params.id as string | undefined;
        const { signature, expiresAt } = req.query;

        if (!id || !signature || !expiresAt) {
            return res.status(401).json({ success: false, code: 'SIGNATURE_MISSING', message: 'Signature parameters missing' });
        }
        // Validate before casting: malformed ids can never carry a valid signature.
        if (!mongoose.isValidObjectId(id)) {
            return res.status(401).json({ success: false, code: 'INVALID_SIGNATURE', message: 'Invalid or expired signature' });
        }

        const conversation = await Conversation.findById(id, { externalUser: 1, linkVersion: 1, type: 1 }).lean();
        const linkVersion = conversation?.linkVersion ?? 0;
        const isValid = verifyConversationSignature(id, String(signature), Number(expiresAt), linkVersion);
        if (!isValid) {
            return res.status(401).json({ success: false, code: 'INVALID_SIGNATURE', message: 'Invalid or expired signature' });
        }
        if (!conversation) {
            return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Conversation not found' });
        }

        // Attach the guest identity so guest-facing controllers can identify
        // the sender without re-loading the conversation. A conversation
        // without a stored name still gets a stable identity.
        const guestId = await ensureGuestId(conversation);
        req.externalUser = {
            name:  conversation.externalUser?.name || GUEST_FALLBACK_NAME,
            ...(conversation.externalUser?.email && { email: conversation.externalUser.email }),
            guestId,
            conversationId: id,
        };

        next();
    } catch (e) {
        console.error('[ApiService Auth Error]:', e);
        return res.status(500).json({ success: false, code: 'INTERNAL_ERROR', message: 'Internal auth error' });
    }
}

/**
 * Middleware for external users accessing an API service via a signed URL.
 */
export const isApiServiceSignatureValid = async (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    try {
        const id = req.params.id as string | undefined;
        const category = (req.params.category || req.query.category) as string | undefined;
        const { signature, expiresAt } = req.query;

        if (!id || !signature || !expiresAt || !category) {
            return res.status(401).json({ success: false, code: 'SIGNATURE_MISSING', message: 'Signature parameters missing' });
        }

        const scope = req.query.scope === 'read' ? 'read' : 'write';
        const isValid = verifyApiServiceSignature(id, String(category), String(signature), Number(expiresAt), scope);
        if (!isValid) {
            return res.status(401).json({ success: false, code: 'INVALID_SIGNATURE', message: 'Invalid or expired signature' });
        }

        req.apiServiceId = id;
        req.apiServiceCategory = category as ApiKeyCategory;
        req.signedScope = scope;
        
        next();
    } catch (e) {
        console.error('[ApiService Auth Error]:', e);
        return res.status(500).json({ success: false, code: 'INTERNAL_ERROR', message: 'Internal auth error' });
    }
}