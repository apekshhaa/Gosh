import { Router } from 'express';
import { Product } from '../models/Product.js';
import { requireAuth, requireApprovedSeller, requireRole } from '../middleware/auth.js';
import { requireProductOwner } from '../middleware/ownership.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { SellerProfile } from '../models/SellerProfile.js';
import { User } from '../models/User.js';
import { env } from '../config/env.js';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { deleteProductImage, isProductImageOwnedBy, storeProductImage } from '../storage/productImages.js';
import { inTransaction } from '../orders/inventory.js';
import { notifyAdminOfSellerApplication } from '../services/accountEmail.js';

export const sellerRouter = Router();
const productFields = z.object({
  title: z.string().trim().min(2).max(160), description: z.string().trim().min(10).max(5000),
  category: z.string().trim().min(1).max(80), subcategory: z.string().trim().min(1).max(80), brand: z.string().trim().max(100).optional(),
  size: z.string().trim().min(1).max(30), condition: z.enum(['pristine', 'excellent', 'very_good', 'good']),
  pricePaise: z.number().int().safe().min(1),
  images: z.array(z.string().trim().min(1).max(2048)).max(5).optional(),
  imageUrls: z.array(z.string().trim().min(1).max(2048)).max(5).optional(),
  imageUrl: z.string().trim().min(1).max(2048).optional(),
  inventory: z.number().int().safe().min(1).default(1),
}).strict();
const productInput = productFields.superRefine(validateImageAliases);
const productPatch = productFields.partial().superRefine(validateImageAliases);
const productIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid product id');
const listingQuerySchema = z.object({ status: z.enum(['draft', 'pending_review', 'approved', 'rejected', 'sold', 'removed']).optional(), page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(100).default(25) });
const imageInput = z.object({ image: z.string().max(7_000_000) }).strict();
const imageCleanupInput = z.object({ imageUrls: z.array(z.string().trim().min(1).max(2048)).min(1).max(10) }).strict();
const listingLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => env.NODE_ENV === 'test', message: { error: 'Too many listing changes. Please try again later.' } });
const addressSchema = z.object({
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  postalCode: z.string().trim().min(3).max(20),
  country: z.string().trim().length(2).transform((value) => value.toUpperCase()).default('IN'),
}).strict();
const applicationSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  legalName: z.string().trim().min(2).max(120),
  address: addressSchema,
  agreementAccepted: z.literal(true),
}).strict();

function getSellerApplicationSlug(shopName: string, userId: string): string {
  const name = shopName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'seller';
  return `${name}-${userId.toLowerCase()}`;
}

sellerRouter.post('/apply', requireAuth, asyncHandler(async (req, res) => {
  if (req.authUser!.role !== 'buyer') {
    res.status(409).json({ error: 'Only buyer accounts can apply to become a seller' });
    return;
  }
  const input = applicationSchema.parse(req.body);
  const application = {
    displayName: input.displayName,
    legalName: input.legalName,
    address: input.address,
    agreementVersion: env.SELLER_AGREEMENT_VERSION,
    agreementAcceptedAt: new Date(),
    submittedAt: new Date(),
    status: 'pending' as const,
  };
  const created = await inTransaction(async (session) => {
    const user = await User.findOneAndUpdate(
      { _id: req.authUser!.id, role: 'buyer', status: 'active' },
      { $inc: { activityVersion: 1 } },
      { new: true, session },
    ).select('_id name email');
    if (!user) throw Object.assign(new Error('This account cannot submit a seller application'), { status: 409 });

    const previous = await SellerProfile.findOne({ user: user._id }).select('_id status').session(session);
    if (previous && previous.status !== 'rejected') {
      throw Object.assign(new Error('An active seller application already exists'), { status: 409 });
    }
    if (previous) {
      const reapplied = await SellerProfile.findOneAndUpdate(
        { _id: previous._id, user: user._id, status: 'rejected' },
        { $set: application, $unset: { reviewedAt: 1, reviewedBy: 1, rejectionReason: 1 } },
        { new: true, runValidators: true, session },
      );
      if (!reapplied) throw Object.assign(new Error('The seller application status changed; refresh and try again'), { status: 409 });
      return { application: reapplied, applicant: user };
    }
    const [newApplication] = await SellerProfile.create([{ user: user._id, ...application }], { session });
    return { application: newApplication!, applicant: user };
  });
  notifyAdminOfSellerApplication({
    applicantName: created.applicant.name,
    applicantEmail: created.applicant.email,
    shopName: created.application.displayName,
    shopSlug: getSellerApplicationSlug(created.application.displayName, String(created.applicant._id)),
    city: input.address.city,
    state: input.address.state,
    country: input.address.country,
  });
  res.status(201).json({ application: created.application });
}));

sellerRouter.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const application = await SellerProfile.findOne({ user: req.authUser!.id }).select('-__v');
  if (!application) { res.status(404).json({ error: 'Seller application not found' }); return; }
  res.json({ application });
}));

const approvedSeller = [requireAuth, requireRole('seller'), requireApprovedSeller];

sellerRouter.get('/products', ...approvedSeller, asyncHandler(async (req, res) => {
  const query = listingQuerySchema.parse(req.query);
  const filter = { seller: req.authUser!.id, ...(query.status ? { status: query.status } : {}) };
  const [products, total] = await Promise.all([Product.find(filter).sort({ updatedAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit), Product.countDocuments(filter)]);
  res.json({ products, page: query.page, limit: query.limit, total });
}));

sellerRouter.post('/products/images', ...approvedSeller, listingLimiter, asyncHandler(async (req, res) => {
  const { image } = imageInput.parse(req.body);
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
  if (!match) { res.status(400).json({ error: 'Image must be a JPEG, PNG, or WebP data URL' }); return; }
  const bytes = Buffer.from(match[2]!, 'base64');
  if (bytes.length < 16 || bytes.length > 5 * 1024 * 1024) { res.status(400).json({ error: 'Image must be between 16 bytes and 5 MB' }); return; }
  const type = detectImageType(bytes);
  if (!type || type !== match[1]) { res.status(400).json({ error: 'Image content does not match its declared type' }); return; }
  const imageUrl = await storeProductImage(req.authUser!.id, bytes, type);
  res.status(201).json({ imageUrl });
}));

sellerRouter.delete('/products/images', ...approvedSeller, listingLimiter, asyncHandler(async (req, res) => {
  const { imageUrls } = imageCleanupInput.parse(req.body);
  if (imageUrls.some((url) => !isProductImageOwnedBy(url, req.authUser!.id))) {
    res.status(400).json({ error: 'Product images must be owned by the current seller' });
    return;
  }
  const productsUsingImages = await Product.find({
    $or: [{ images: { $in: imageUrls } }, { imageUrls: { $in: imageUrls } }, { imageUrl: { $in: imageUrls } }],
  }).select('images imageUrls imageUrl').lean();
  const referencedUrls = new Set(productsUsingImages.flatMap((product) => [
    ...(product.images || []),
    ...(product.imageUrls || []),
    ...(product.imageUrl ? [product.imageUrl] : []),
  ]));
  const unusedUrls = imageUrls.filter((url) => !referencedUrls.has(url));
  for (const url of unusedUrls) await deleteProductImage(url, req.authUser!.id);
  res.json({ deleted: unusedUrls.length, stillInUse: imageUrls.length - unusedUrls.length });
}));

sellerRouter.post('/products', ...approvedSeller, listingLimiter, asyncHandler(async (req, res) => {
  const input = normalizeProductImages(productInput.parse(req.body));
  const imageError = validateOwnedImages(input.imageUrls, req.authUser!.id);
  if (imageError) { res.status(imageError.status).json({ error: imageError.message }); return; }
  const product = await inTransaction(async (session) => {
    const seller = await User.updateOne(
      { _id: req.authUser!.id, role: 'seller', status: 'active' },
      { $inc: { activityVersion: 1 } },
      { session },
    );
    if (seller.modifiedCount !== 1) throw Object.assign(new Error('Seller account is no longer active'), { status: 409 });
    const [created] = await Product.create([{ ...input, seller: req.authUser!.id, status: 'pending_review' }], { session });
    return created!;
  });
  res.status(201).json({ product });
}));

sellerRouter.patch('/products/:id', ...approvedSeller, listingLimiter, requireProductOwner, asyncHandler(async (req, res) => {
  const id = productIdSchema.parse(req.params.id);
  const input = normalizeProductPatch(productPatch.parse(req.body));
  if (input.imageUrls !== undefined) {
    const imageError = validateOwnedImages(input.imageUrls, req.authUser!.id);
    if (imageError) { res.status(imageError.status).json({ error: imageError.message }); return; }
  }
  if (!Object.keys(input).length) { res.status(400).json({ error: 'At least one product field is required' }); return; }
  const updated = await inTransaction(async (session) => {
    const seller = await User.updateOne(
      { _id: req.authUser!.id, role: 'seller', status: 'active' },
      { $inc: { activityVersion: 1 } },
      { session },
    );
    if (seller.modifiedCount !== 1) throw Object.assign(new Error('Seller account is no longer active'), { status: 409 });
    const current = await Product.findOne({ _id: id, seller: req.authUser!.id }).session(session);
    if (!current) throw Object.assign(new Error('Product not found'), { status: 404 });
    if (['sold', 'removed'].includes(current.status)) throw Object.assign(new Error('This listing can no longer be edited'), { status: 409 });
    Object.assign(current, input);
    current.status = 'pending_review';
    current.reviewedBy = undefined;
    current.reviewedAt = undefined;
    current.rejectionReason = undefined;
    current.moderationReason = undefined;
    await current.save({ session });
    return current;
  });
  res.json({ product: updated });
}));

sellerRouter.delete('/products/:id', ...approvedSeller, listingLimiter, requireProductOwner, asyncHandler(async (req, res) => {
  const id = productIdSchema.parse(req.params.id);
  const product = await Product.findOne({ _id: id, seller: req.authUser!.id });
  if (!product) { res.status(404).json({ error: 'Product not found' }); return; }
  if (product.status !== 'sold') { product.status = 'removed'; await product.save(); }
  res.status(204).end();
}));

sellerRouter.get('/products/:id', ...approvedSeller, requireProductOwner, asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) { res.status(404).json({ error: 'Product not found' }); return; }
  res.json({ product });
}));

function detectImageType(bytes: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return undefined;
}

function validateOwnedImages(imageUrls: string[], userId: string): { status: 400; message: string } | null {
  if (imageUrls.some((url) => !isProductImageOwnedBy(url, userId))) return { status: 400, message: 'Product images must be uploaded by the current seller' };
  return null;
}

function validateImageAliases(
  input: { images?: string[]; imageUrls?: string[]; imageUrl?: string },
  context: z.RefinementCtx,
) {
  if (input.images && input.imageUrls && input.images.join('\0') !== input.imageUrls.join('\0')) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['images'], message: 'images and imageUrls must contain the same URLs' });
  }
  const urls = input.images ?? input.imageUrls;
  if (input.imageUrl !== undefined && urls !== undefined && urls[0] !== input.imageUrl) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['imageUrl'], message: 'imageUrl must match the first image' });
  }
}

function normalizeProductImages<T extends { images?: string[]; imageUrls?: string[]; imageUrl?: string }>(input: T) {
  const imageUrls = input.images ?? input.imageUrls ?? (input.imageUrl ? [input.imageUrl] : []);
  return { ...input, images: imageUrls, imageUrls, imageUrl: imageUrls[0] };
}

function normalizeProductPatch<T extends { images?: string[]; imageUrls?: string[]; imageUrl?: string }>(input: T) {
  if (input.images === undefined && input.imageUrls === undefined && input.imageUrl === undefined) return input;
  const imageUrls = input.images ?? input.imageUrls ?? (input.imageUrl ? [input.imageUrl] : []);
  return { ...input, images: imageUrls, imageUrls, imageUrl: imageUrls[0] };
}
