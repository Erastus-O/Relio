import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db";
import { h, HttpError, parse } from "../lib/http";
import { removeUpload, saveUpload, upload } from "../lib/storage";
import { issueLoginCode, normEmail, requireAuth, verifyLoginCode } from "../lib/auth";

export const auth = Router();

auth.post("/auth/code", h(async (req, res) => {
  const { email } = parse(z.object({ email: z.string().email() }), req.body);
  const devCode = await issueLoginCode(email);
  res.json({ ok: true, ...(devCode ? { devCode } : {}) });
}));

auth.post("/auth/verify", h(async (req, res) => {
  const { email, code } = parse(z.object({ email: z.string().email(), code: z.string().regex(/^\d{6}$/) }), req.body);
  res.json(await verifyLoginCode(email, code));
}));

/** Everything the signed-in person can open: businesses, pro records, customer account, admin. */
auth.get("/me", requireAuth, h(async (req, res) => {
  const email = normEmail(req.user!.email);
  const [user, pros] = await Promise.all([
    db.user.findUnique({ where: { id: req.user!.id }, include: { memberships: { include: { business: true } }, customer: true, admin: true } }),
    // Pro records are matched by email, so a pro sees every business that has added them.
    db.pro.findMany({ where: { email }, include: { business: { select: { id: true, name: true } } } }),
  ]);
  res.json({
    user: { id: user!.id, email: user!.email, name: user!.name, avatarUrl: user!.avatarKey ? `/files/${user!.avatarKey}` : null },
    businesses: user!.memberships.map((m) => ({ id: m.business.id, name: m.business.name, role: m.role, plan: m.business.plan, status: m.business.status })),
    proBusinesses: pros.map((p) => ({ proId: p.id, businessId: p.business.id, business: p.business.name, role: p.role, status: p.appStatus })),
    customer: user!.customer ? { id: user!.customer.id } : null,
    admin: user!.admin ? { role: user!.admin.role } : null,
  });
}));

const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Sets the signed-in person's profile photo (multipart field "photo"). The same photo is used
 * in every part of the platform: customer account, business staff account and the pro app.
 * Apps should send a square image; the web apps crop and shrink it to 320 px first.
 */
auth.post("/me/avatar", requireAuth, upload.single("photo"), h(async (req, res) => {
  const f = req.file;
  if (!f) throw new HttpError(400, "Choose a photo to upload.");
  if (!AVATAR_TYPES.includes(f.mimetype)) throw new HttpError(400, "Use a JPG, PNG or WebP image.");
  if (f.size > AVATAR_MAX_BYTES) throw new HttpError(400, "That photo is over 5 MB. Choose a smaller one.");
  const old = await db.user.findUnique({ where: { id: req.user!.id }, select: { avatarKey: true } });
  const s = await saveUpload(f, `avatars/${req.user!.id}`);
  await db.user.update({ where: { id: req.user!.id }, data: { avatarKey: s.key } });
  if (old?.avatarKey) await removeUpload(old.avatarKey);
  res.status(201).json({ avatarUrl: `/files/${s.key}` });
}));

/** Removes the profile photo; the apps show initials instead. */
auth.delete("/me/avatar", requireAuth, h(async (req, res) => {
  const old = await db.user.findUnique({ where: { id: req.user!.id }, select: { avatarKey: true } });
  await db.user.update({ where: { id: req.user!.id }, data: { avatarKey: null } });
  if (old?.avatarKey) await removeUpload(old.avatarKey);
  res.json({ avatarUrl: null });
}));
