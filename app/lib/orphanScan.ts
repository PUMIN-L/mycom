import "server-only";
import { ApiError } from "./apiHelpers";
import { extractPublicId, listAllCloudinaryAssets, type CloudinaryAsset } from "./cloudinaryHelper";
import { getAllUsedImageUrls, UnreadableImageDataError } from "./imageUsageHelper";
import { isRecentUpload, tooManyUnused, tooManyUnusedMessage, unreadableImageDataMessage } from "./orphanDelete";

// The unused-picture scan, ONCE — for the scan screen (GET
// /api/cloudinary/orphans) and for the delete's fresh re-check before anything
// is destroyed (DELETE, same route). It lists Cloudinary, reads the database,
// matches the two, and applies the guards that keep a bad reading of the
// database from turning into deleted pictures:
//   - a file uploaded less than ORPHAN_MIN_AGE_DAYS ago is never "unused"
//     (a picture on a form that is not saved yet is in no database);
//   - a row of the database that cannot be read stops the scan (409);
//   - more than half of Cloudinary looking unused stops the scan (409): the
//     database, not the pictures, is what is wrong.
// Deletes nothing itself.

export interface OrphanScan {
  /** Every file in the site's Cloudinary folder. */
  total: number;
  /** total − unused. A recent file is not "in use" either. */
  inUse: number;
  /** Unused-looking files uploaded less than 7 days ago — left out of `orphans`. */
  recentCount: number;
  /** Unused and old enough: what may be offered for deletion. */
  orphans: CloudinaryAsset[];
  /** The recent unused-looking files themselves (never offered, never deleted). */
  recent: CloudinaryAsset[];
  /** Every file Cloudinary lists — the delete takes each file's resource type from here. */
  assets: CloudinaryAsset[];
}

/**
 * Scan Cloudinary against the database. Cloudinary is listed FIRST and the
 * database read after, so a picture saved while the (slow) listing ran is seen
 * as used. Throws `ApiError(409, …)` for the two refusals above; any other
 * failure goes up unchanged.
 *
 * @param now epoch milliseconds, for the 7-day rule (tests pass a fixed one)
 */
export async function scanOrphans(now: number = Date.now()): Promise<OrphanScan> {
  const assets = await listAllCloudinaryAssets();

  let usedUrls: Set<string>;
  try {
    usedUrls = await getAllUsedImageUrls();
  } catch (error) {
    if (error instanceof UnreadableImageDataError) {
      throw new ApiError(409, unreadableImageDataMessage(error.place));
    }
    throw error;
  }

  // Match by the exact address, and by public id (without or with its
  // extension — a PDF's raw file keeps it) so a stored address that differs
  // from Cloudinary's secure_url in version or transformation still counts.
  const usedPublicIds = new Set<string>();
  for (const url of usedUrls) {
    const withoutExtension = extractPublicId(url);
    if (withoutExtension) usedPublicIds.add(withoutExtension);
    const withExtension = extractPublicId(url, true);
    if (withExtension) usedPublicIds.add(withExtension);
  }
  const isUsed = (asset: CloudinaryAsset): boolean =>
    usedUrls.has(asset.secureUrl) ||
    usedPublicIds.has(asset.publicId) ||
    usedPublicIds.has(asset.publicId.replace(/\.[^.]+$/, ""));

  const orphans: CloudinaryAsset[] = [];
  const recent: CloudinaryAsset[] = [];
  for (const asset of assets) {
    if (isUsed(asset)) continue;
    (isRecentUpload(asset.createdAt, now) ? recent : orphans).push(asset);
  }

  const unused = orphans.length + recent.length;
  if (tooManyUnused(assets.length, unused)) {
    throw new ApiError(409, tooManyUnusedMessage(unused, assets.length));
  }

  return {
    total: assets.length,
    inUse: assets.length - unused,
    recentCount: recent.length,
    orphans,
    recent,
    assets,
  };
}
