import { createHmac, timingSafeEqual } from "node:crypto";

const SESSION_COOKIE = "portfolio_admin";
const SESSION_TTL_SECONDS = 60 * 60 * 8;
const MAX_CONTENT_BYTES = 512 * 1024;
const loginAttempts = new Map();

function json(body, status = 200, headers = {}) {
    return Response.json(body, {
        status,
        headers: { "Cache-Control": "no-store", ...headers }
    });
}

function secretReady() {
    return Boolean(process.env.ADMIN_PASSWORD && (process.env.ADMIN_SESSION_SECRET || "").length >= 32);
}

function signature(value) {
    return createHmac("sha256", process.env.ADMIN_SESSION_SECRET).update(value).digest("base64url");
}

function safeEqual(left, right) {
    const a = Buffer.from(String(left));
    const b = Buffer.from(String(right));
    return a.length === b.length && timingSafeEqual(a, b);
}

function readCookie(request) {
    const cookies = request.headers.get("cookie") || "";
    const value = cookies.split(";").map(part => part.trim()).find(part => part.startsWith(`${SESSION_COOKIE}=`));
    return value ? decodeURIComponent(value.slice(SESSION_COOKIE.length + 1)) : "";
}

function isAuthenticated(request) {
    if (!secretReady()) return false;
    const [expires, suppliedSignature] = readCookie(request).split(".");
    if (!expires || !suppliedSignature || !/^\d+$/.test(expires) || Number(expires) < Math.floor(Date.now() / 1000)) return false;
    return safeEqual(signature(expires), suppliedSignature);
}

function cookieHeader(request, value, maxAge) {
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    return `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

function sameOrigin(request) {
    const origin = request.headers.get("origin");
    return !origin || origin === new URL(request.url).origin;
}

function loginBlocked(request) {
    const key = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    const now = Date.now();
    const entry = loginAttempts.get(key);
    if (entry && now - entry.startedAt < 15 * 60_000 && entry.count >= 10) return true;
    if (!entry || now - entry.startedAt >= 15 * 60_000) loginAttempts.set(key, { startedAt: now, count: 0 });
    return false;
}

function recordLoginFailure(request) {
    const key = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    const entry = loginAttempts.get(key) || { startedAt: Date.now(), count: 0 };
    entry.count += 1;
    loginAttempts.set(key, entry);
}

async function githubRequest(path, options = {}) {
    const { GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO } = process.env;
    if (!GITHUB_TOKEN || !GITHUB_OWNER || !GITHUB_REPO) {
        throw new Error("GitHub is not configured. Add the required admin settings in Vercel.");
    }
    const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}/contents/${path}`, {
        ...options,
        headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${GITHUB_TOKEN}`,
            "X-GitHub-Api-Version": "2022-11-28",
            "Content-Type": "application/json",
            ...options.headers
        }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(response.status === 404
            ? "content.json is missing from the connected GitHub branch. Deploy the portfolio files first."
            : (data.message || "GitHub could not save the portfolio."));
        error.status = response.status;
        throw error;
    }
    return data;
}

export default {
    async fetch(request) {
        if (!secretReady()) return json({ error: "Admin login is not configured." }, 503);
        if (!sameOrigin(request)) return json({ error: "Request origin is not allowed." }, 403);

        const url = new URL(request.url);
        const action = url.searchParams.get("action") || "session";

        if (request.method === "GET" && action === "session") {
            return json({ authenticated: isAuthenticated(request) });
        }

        if (request.method === "POST" && action === "login") {
            if (loginBlocked(request)) return json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
            let body;
            try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
            if (!safeEqual(body?.password || "", process.env.ADMIN_PASSWORD)) {
                recordLoginFailure(request);
                return json({ error: "Password is incorrect." }, 401);
            }
            loginAttempts.delete((request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim());
            const expires = String(Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS);
            return json({ authenticated: true }, 200, {
                "Set-Cookie": cookieHeader(request, `${expires}.${signature(expires)}`, SESSION_TTL_SECONDS)
            });
        }

        if (request.method === "POST" && action === "logout") {
            return json({ authenticated: false }, 200, { "Set-Cookie": cookieHeader(request, "", 0) });
        }

        if (!isAuthenticated(request)) return json({ error: "Please sign in again." }, 401);

        if (request.method === "POST" && action === "asset") {
            const length = Number(request.headers.get("content-length") || 0);
            if (length > 12 * 1024 * 1024) return json({ error: "Uploaded file is too large." }, 413);
            let body;
            try { body = await request.json(); } catch { return json({ error: "Invalid upload." }, 400); }
            if (typeof body?.data !== "string" || body.data.length > 11 * 1024 * 1024) return json({ error: "Uploaded file is too large." }, 413);
            let bytes;
            try { bytes = Buffer.from(body.data, "base64"); } catch { return json({ error: "Invalid file data." }, 400); }
            if (!bytes.length || bytes.length > 8 * 1024 * 1024) return json({ error: "Choose a file smaller than 8 MB." }, 413);

            let extension = "";
            let safeStem = String(body.fileName || "upload").replace(/\.[^.]*$/, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "upload";
            if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") extension = ".pdf";
            else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) extension = ".jpg";
            else if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) extension = ".png";
            else if (bytes.subarray(0, 4).toString("ascii") === "GIF8") extension = ".gif";
            else if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") extension = ".webp";
            if (!extension) return json({ error: "Upload a valid PDF or image file (JPG, PNG, GIF, or WebP)." }, 415);
            if (body.purpose === "photo" && extension === ".pdf") return json({ error: "Choose an image file for the profile photo." }, 415);
            if (body.purpose === "resume" && extension !== ".pdf") return json({ error: "Choose a PDF file for the resume." }, 415);

            try {
                const branch = process.env.GITHUB_BRANCH || "main";
                const path = `assets/admin-${Date.now()}-${safeStem}${extension}`;
                const result = await githubRequest(path, {
                    method: "PUT",
                    body: JSON.stringify({
                        message: "Upload portfolio asset from admin",
                        content: bytes.toString("base64"),
                        branch
                    })
                });
                return json({ path: result.content?.path || path, commit: result.commit?.html_url || "" });
            } catch (error) {
                return json({ error: error.message || "Could not upload the file." }, 502);
            }
        }

        if (request.method === "GET" && action === "content") {
            try {
                const query = new URLSearchParams({ ref: process.env.GITHUB_BRANCH || "main" });
                const file = await githubRequest(`content.json?${query}`);
                const content = Buffer.from(file.content.replace(/\s/g, ""), "base64").toString("utf8");
                return json({ content: JSON.parse(content), sha: file.sha });
            } catch (error) {
                return json({ error: error.message || "Could not load portfolio content." }, error.status === 404 ? 404 : 502);
            }
        }

        if (request.method === "PUT" && action === "content") {
            const length = Number(request.headers.get("content-length") || 0);
            if (length > MAX_CONTENT_BYTES) return json({ error: "Portfolio content is too large." }, 413);
            let body;
            try { body = await request.json(); } catch { return json({ error: "Invalid content." }, 400); }
            if (!body?.content || typeof body.content !== "object" || Array.isArray(body.content)) {
                return json({ error: "Portfolio content must be a JSON object." }, 400);
            }
            const serialized = JSON.stringify(body.content, null, 2);
            if (Buffer.byteLength(serialized, "utf8") > MAX_CONTENT_BYTES) return json({ error: "Portfolio content is too large." }, 413);

            try {
                const branch = process.env.GITHUB_BRANCH || "main";
                const current = await githubRequest(`content.json?${new URLSearchParams({ ref: branch })}`);
                const saved = await githubRequest("content.json", {
                    method: "PUT",
                    body: JSON.stringify({
                        message: "Update portfolio content from admin",
                        content: Buffer.from(serialized, "utf8").toString("base64"),
                        sha: current.sha,
                        branch
                    })
                });
                return json({ saved: true, commit: saved.commit?.html_url || "" });
            } catch (error) {
                return json({ error: error.message || "Could not save portfolio content." }, error.status === 404 ? 404 : 502);
            }
        }

        return json({ error: "Method not allowed." }, 405, { Allow: "GET, POST, PUT" });
    }
};
