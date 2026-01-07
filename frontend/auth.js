// frontend/auth.js
// Cognito Hosted UI (OAuth2 Authorization Code + PKCE) helpers

(function () {
  const cfg = window.APP_CONFIG;

  function assertConfig() {
    if (!cfg?.COGNITO_DOMAIN || !cfg?.CLIENT_ID || !cfg?.REDIRECT_URI || !cfg?.LOGOUT_URI) {
      console.error("APP_CONFIG missing required values:", cfg);
      alert("Frontend config missing (APP_CONFIG). Check frontend/config.js");
      return false;
    }
    return true;
  }

  // ---- PKCE helpers ----
  function randomString(length = 64) {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += chars[bytes[i] % chars.length];
    return out;
  }

  function base64UrlEncode(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    const b64 = btoa(binary);
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  async function sha256(plain) {
    const enc = new TextEncoder().encode(plain);
    return crypto.subtle.digest("SHA-256", enc);
  }

  async function pkceChallengeFromVerifier(verifier) {
    const hashed = await sha256(verifier);
    return base64UrlEncode(hashed);
  }

  // ---- Token storage ----
  function storeTokens(tokenResponse) {
    if (tokenResponse.id_token) localStorage.setItem("cognito_id_token", tokenResponse.id_token);
    if (tokenResponse.access_token) localStorage.setItem("cognito_access_token", tokenResponse.access_token);
    if (tokenResponse.token_type) localStorage.setItem("cognito_token_type", tokenResponse.token_type);

    if (tokenResponse.expires_in) {
      const expiresAt = Date.now() + (parseInt(tokenResponse.expires_in, 10) * 1000);
      localStorage.setItem("cognito_expires_at", String(expiresAt));
    }
  }

  function clearTokens() {
    localStorage.removeItem("cognito_id_token");
    localStorage.removeItem("cognito_access_token");
    localStorage.removeItem("cognito_token_type");
    localStorage.removeItem("cognito_expires_at");

    sessionStorage.removeItem("pkce_verifier");
    sessionStorage.removeItem("pkce_state");
  }

  function isTokenValid() {
    const access = localStorage.getItem("cognito_access_token");
    const idt = localStorage.getItem("cognito_id_token");
    const expiresAt = parseInt(localStorage.getItem("cognito_expires_at") || "0", 10);

    if (!access && !idt) return false;
    if (!expiresAt) return true;
    return Date.now() < (expiresAt - 30_000);
  }

  function getAuthHeaderValue() {
    const tokenType = localStorage.getItem("cognito_token_type") || "Bearer";
    const access = localStorage.getItem("cognito_access_token");
    if (!access) return null;
    return `${tokenType} ${access}`;
  }

  function decodeJwtPayload(token) {
    try {
      const parts = token.split(".");
      if (parts.length < 2) return null;
      const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const padded = payload + "===".slice((payload.length + 3) % 4);
      const json = atob(padded);
      return JSON.parse(json);
    } catch {
      return null;
    }
  }

  // ---- Public functions ----
  async function startAdminLogin() {
    if (!assertConfig()) return;

    const verifier = randomString(64);
    const challenge = await pkceChallengeFromVerifier(verifier);
    const state = randomString(32);

    sessionStorage.setItem("pkce_verifier", verifier);
    sessionStorage.setItem("pkce_state", state);

    const params = new URLSearchParams({
      client_id: cfg.CLIENT_ID,
      response_type: "code",
      scope: cfg.SCOPES.join(" "),
      redirect_uri: cfg.REDIRECT_URI,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256"
    });

    window.location.href = `${cfg.COGNITO_DOMAIN}/oauth2/authorize?${params.toString()}`;
  }

  async function exchangeCodeForTokens(code) {
    if (!assertConfig()) throw new Error("Missing APP_CONFIG");

    const verifier = sessionStorage.getItem("pkce_verifier");
    if (!verifier) throw new Error("Missing PKCE verifier (sessionStorage). Try logging in again.");

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: cfg.CLIENT_ID,
      code,
      redirect_uri: cfg.REDIRECT_URI,
      code_verifier: verifier
    });

    const headers = { "Content-Type": "application/x-www-form-urlencoded" };

    // ✅ If your app client has a secret, Cognito requires it at /oauth2/token
    // Either Basic auth or client_secret in body. We'll do Basic.
    if (cfg.CLIENT_SECRET) {
      headers["Authorization"] = "Basic " + btoa(`${cfg.CLIENT_ID}:${cfg.CLIENT_SECRET}`);
    }

    const res = await fetch(`${cfg.COGNITO_DOMAIN}/oauth2/token`, {
      method: "POST",
      headers,
      body: body.toString()
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Token exchange failed: ${res.status}\n${text}`);
    }

    const data = await res.json();
    storeTokens(data);
    return data;
  }

  function cognitoLogout() {
    if (!assertConfig()) return;

    clearTokens();

    const params = new URLSearchParams({
      client_id: cfg.CLIENT_ID,
      logout_uri: cfg.LOGOUT_URI
    });

    window.location.href = `${cfg.COGNITO_DOMAIN}/logout?${params.toString()}`;
  }

  window.startAdminLogin = startAdminLogin;
  window.exchangeCodeForTokens = exchangeCodeForTokens;
  window.isTokenValid = isTokenValid;
  window.getAuthHeaderValue = getAuthHeaderValue;
  window.decodeJwtPayload = decodeJwtPayload;
  window.cognitoLogout = cognitoLogout;
})();
