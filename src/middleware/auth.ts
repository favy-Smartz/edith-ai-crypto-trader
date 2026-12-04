import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/repository.ts';
import type { AuthUserProfile } from '../shared/types.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  userProfile?: AuthUserProfile;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing Bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    const email = decoded.email ?? `${decoded.uid}@unknown.local`;
    const displayName =
      typeof decoded.name === 'string' ? decoded.name : email.split('@')[0];
    req.userProfile = await getOrCreateUser(decoded.uid, email, displayName);
    next();
  } catch (error) {
    console.error('Token verification failed:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired Firebase ID token' });
  }
}

export function requireRole(allowedRoles: Array<AuthUserProfile['role']>) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.userProfile) {
      res.status(401).json({ error: 'Unauthorized: Missing operator profile' });
      return;
    }
    if (!allowedRoles.includes(req.userProfile.role)) {
      res.status(403).json({
        error: `Forbidden: Requires one of [${allowedRoles.join(', ')}], current role is ${req.userProfile.role}`,
      });
      return;
    }
    next();
  };
}
