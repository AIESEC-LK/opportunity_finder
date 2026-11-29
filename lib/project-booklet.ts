/**
 * Project Booklet – Google Shared Drive integration.
 *
 * File naming spec (from Project Booklet Uploading Structure):
 *   {OpportunityID}_{ProjectSlug}_{LECode}_Booklet.pdf
 *   e.g. 1288330_global-classroom_CC_Booklet.pdf
 *
 * Required env vars:
 *   BOOKLETS_DRIVE_ID             – ID of the "iGV Booklets" Shared Drive
 *   GOOGLE_SERVICE_ACCOUNT_JSON   – Full service account JSON (read-only scope)
 *
 * Optional env var:
 *   BOOKLET_CACHE_SECONDS         – Drive search result TTL in seconds (default 300)
 */

import type { Opportunity } from "@/types/domain";

// ---------------------------------------------------------------------------
// Filename helpers
// ---------------------------------------------------------------------------

/**
 * Returns the expected booklet filename for an opportunity, or null when the
 * required fields (EXPA id, host team) are absent.
 */
export function bookletFilename(
  opportunity: Pick<Opportunity, "expaId" | "projectSlug" | "hostTeam">,
): string | null {
  const { expaId, projectSlug, hostTeam } = opportunity;
  if (!expaId || !hostTeam) return null;
  return `${expaId}_${projectSlug}_${hostTeam.code}_Booklet.pdf`;
}

// ---------------------------------------------------------------------------
// Result type
// ---------------------------------------------------------------------------

export interface ProjectBooklet {
  /** Exact filename as found on Drive. */
  filename: string;
  /** Google Drive "Open with" web view link (opens the Drive viewer). */
  viewUrl: string;
  /** Drive file ID – used to build download/embed links if needed. */
  fileId: string;
}

// ---------------------------------------------------------------------------
// Service-account JWT + token helpers
// ---------------------------------------------------------------------------

/** Module-level token cache – best-effort; resets on cold starts. */
let _tokenCache: { value: string; expiresAt: number } | null = null;

function _b64url(input: string): string {
  return btoa(input).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

async function _getAccessToken(serviceAccountJson: string): Promise<string | null> {
  if (_tokenCache && _tokenCache.expiresAt > Date.now()) {
    return _tokenCache.value;
  }

  try {
    const sa = JSON.parse(serviceAccountJson) as {
      client_email: string;
      private_key: string;
    };

    const now = Math.floor(Date.now() / 1000);
    const header = _b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = _b64url(
      JSON.stringify({
        iss: sa.client_email,
        scope: "https://www.googleapis.com/auth/drive.readonly",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    );

    const sigInput = `${header}.${claims}`;

    // Parse PEM private key → Web Crypto CryptoKey (available in Node ≥ 15 / Edge)
    const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
    const keyBytes = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));

    const cryptoKey = await crypto.subtle.importKey(
      "pkcs8",
      keyBytes,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );

    const sigBytes = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      cryptoKey,
      new TextEncoder().encode(sigInput),
    );

    const sig = btoa(String.fromCharCode(...new Uint8Array(sigBytes)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=/g, "");

    const jwt = `${sigInput}.${sig}`;

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth2:grant_type:jwt-bearer",
        assertion: jwt,
      }),
      cache: "no-store",
    });

    if (!tokenRes.ok) return null;

    const data = (await tokenRes.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;

    // Cache with a 2-minute safety buffer before actual expiry
    _tokenCache = {
      value: data.access_token,
      expiresAt: Date.now() + ((data.expires_in ?? 3600) - 120) * 1000,
    };
    return _tokenCache.value;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Main fetch function
// ---------------------------------------------------------------------------

/**
 * Looks up the project booklet PDF on the iGV Booklets Shared Drive.
 *
 * Uses `fetch` with `next: { revalidate }` so Next.js caches the Drive search
 * result for BOOKLET_CACHE_SECONDS seconds (default 300 / 5 minutes).
 *
 * Returns `null` when:
 *   – the required env vars are not set (graceful no-op in dev)
 *   – the EXPA id or host team is missing on the opportunity
 *   – the LE has not yet uploaded their booklet
 *   – the Drive API returns an error
 */
export async function fetchProjectBooklet(
  opportunity: Pick<Opportunity, "expaId" | "projectSlug" | "hostTeam">,
): Promise<ProjectBooklet | null> {
  const filename = bookletFilename(opportunity);
  if (!filename) return null;

  const driveId = process.env.BOOKLETS_DRIVE_ID;
  const saJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!driveId || !saJson) return null;

  const token = await _getAccessToken(saJson);
  if (!token) return null;

  const revalidate = Math.max(
    0,
    Number.isFinite(Number(process.env.BOOKLET_CACHE_SECONDS))
      ? Number(process.env.BOOKLET_CACHE_SECONDS)
      : 300,
  );

  try {
    // Escape single quotes in the filename (Drive query syntax)
    const escapedName = filename.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

    const params = new URLSearchParams({
      q: `name = '${escapedName}' and trashed = false`,
      fields: "files(id,name,webViewLink)",
      driveId,
      includeItemsFromAllDrives: "true",
      supportsAllDrives: "true",
      corpora: "drive",
    });

    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        next: { revalidate },
      },
    );

    if (!res.ok) return null;

    const data = (await res.json()) as {
      files?: { id: string; name: string; webViewLink: string }[];
    };

    const file = data.files?.[0];
    if (!file) return null;

    return {
      filename: file.name,
      viewUrl: file.webViewLink,
      fileId: file.id,
    };
  } catch {
    return null;
  }
}
