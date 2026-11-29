import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { headers } from "next/headers";

// The Upstash integration on Vercel injects KV_REST_API_*; a hand-made database uses UPSTASH_REDIS_REST_*.
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;

// Both windows live in Redis, so every serverless instance reads and increments the same counters. Deliberately no
// `ephemeralCache`: it keeps an in-memory block list per instance, which is the one thing that would not be shared.
const limiters = (() => {
    if (!REDIS_URL || !REDIS_TOKEN) {
        return undefined;
    }
    const redis = new Redis({ url: REDIS_URL, token: REDIS_TOKEN });
    return [
        new Ratelimit({ redis, prefix: "gnp:ask:minute", limiter: Ratelimit.slidingWindow(5, "1 m") }),
        new Ratelimit({ redis, prefix: "gnp:ask:day", limiter: Ratelimit.slidingWindow(30, "1 d") }),
    ];
})();

// One person can hold a whole /64 of IPv6 addresses, so keying on the full address would let them rotate past the
// limit. The first four groups are the prefix; "::" is expanded first because it can swallow any of them.
const ipv6Prefix = (ip: string) => {
    const [head = [], tail] = ip.split("::").map((part) => (part ? part.split(":") : []));
    const groups = tail ? [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail] : head;
    return groups
        .slice(0, 4)
        .map((group) => Number.parseInt(group || "0", 16).toString(16))
        .join(":");
};

const clientKey = async () => {
    // Vercel sets x-forwarded-for itself and overwrites any value the client sent, so the first entry can be trusted there.
    const forwarded = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim();
    if (!forwarded) {
        return "anonymous";
    }
    if (forwarded.startsWith("::ffff:") && forwarded.includes(".")) {
        return forwarded.slice("::ffff:".length); // an IPv4 address in its IPv6-mapped form
    }
    return forwarded.includes(":") ? `${ipv6Prefix(forwarded)}::/64` : forwarded;
};

// Seconds the caller must wait before asking again, or undefined if the request may go ahead. Limiting is switched off
// when Redis is not configured, and fails open if Redis errors: an outage of the limiter should not take the AI feature
// down with it, and the Gemini timeout and 429 handling in askQuestion remain as a backstop.
export async function checkRateLimit() {
    if (!limiters) {
        return undefined;
    }
    try {
        const key = await clientKey();
        // Minute window first, one after the other, so a burst that is already blocked never burns daily quota.
        for (const limiter of limiters) {
            const { success, reset } = await limiter.limit(key);
            if (!success) {
                return Math.max(1, Math.ceil((reset - Date.now()) / 1000));
            }
        }
        return undefined;
    } catch (error) {
        console.error("Rate limiter unavailable, allowing the request:", error);
        return undefined;
    }
}
