import { createRemoteJWKSet, jwtVerify } from "jose";
import { config } from "./config.js";
const jwks = createRemoteJWKSet(new URL(".well-known/jwks.json", config.OIDC_ISSUER));
export class AuthError extends Error {
    statusCode = 401;
}
function extractBearerToken(header) {
    if (!header?.startsWith("Bearer ")) {
        throw new AuthError("Missing bearer token");
    }
    return header.slice("Bearer ".length).trim();
}
export async function verifyAccessToken(token) {
    const { payload } = await jwtVerify(token, jwks, {
        issuer: config.OIDC_ISSUER,
        audience: config.OIDC_AUDIENCE
    });
    if (!payload.sub) {
        throw new AuthError("Token is missing subject");
    }
    return { sub: payload.sub, claims: payload };
}
export async function requireAuth(request, reply) {
    try {
        const token = extractBearerToken(request.headers.authorization);
        request.user = await verifyAccessToken(token);
    }
    catch {
        reply.code(401).send({ error: "Unauthorized" });
    }
}
export function tokenFromHandshake(auth, authorization) {
    if (typeof auth === "object" && auth !== null && "token" in auth) {
        const token = auth.token;
        if (typeof token === "string" && token.length > 0) {
            return token;
        }
    }
    return extractBearerToken(authorization);
}
