import jwt from 'jsonwebtoken';
import { db, getSetting } from './db.js';

const secret = () => getSetting('jwt_secret');

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, tv: user.token_version || 0 }, secret(), { expiresIn: '30d' });
}

export function verifyToken(token) {
  try {
    const payload = jwt.verify(token, secret());
    const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(payload.sub);
    if (!user || (payload.tv || 0) !== (user.token_version || 0)) return null;
    return user;
  } catch {
    return null;
  }
}

export function publicUser(u) {
  if (!u) return null;
  const { password_hash, token_version, ...rest } = u;
  return { ...rest, active: !!rest.active };
}

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  const user = token && verifyToken(token);
  if (!user) return res.status(401).json({ error: 'Not signed in' });
  req.user = user;
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to do that' });
    next();
  };
}
