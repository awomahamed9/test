// frontend/admin-auth.js
// Runs on /admin to enforce Cognito auth and finish the code->token flow.

(async function () {
  const cfg = window.APP_CONFIG;

  // 1) If coming back from Cognito, we have ?code=...&state=...
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");
  const errorDesc = url.searchParams.get("error_description");

  if (error) {
    console.error("Cognito error:", error, errorDesc);
    alert(`Login failed: ${error}${errorDesc ? `\n${errorDesc}` : ""}`);
    // Clean URL then try again
    history.replaceState({}, document.title, url.pathname);
    if (typeof window.startAdminLogin === "function") await window.startAdminLogin();
    return;
  }

  if (code) {
    const expectedState = sessionStorage.getItem("pkce_state");
    if (!expectedState || state !== expectedState) {
      console.warn("State mismatch. expected:", expectedState, "got:", state);
      alert("Login state mismatch. Please try again.");
      history.replaceState({}, document.title, url.pathname);
      if (typeof window.startAdminLogin === "function") await window.startAdminLogin();
      return;
    }

    try {
      await window.exchangeCodeForTokens(code);
      // Remove query params (keep /admin)
      history.replaceState({}, document.title, url.pathname);
    } catch (e) {
      console.error(e);
      alert(e.message || "Token exchange failed");
      history.replaceState({}, document.title, url.pathname);
      if (typeof window.startAdminLogin === "function") await window.startAdminLogin();
      return;
    }
  }

  // 2) If we still don’t have a valid token, force login
  if (!window.isTokenValid || !window.isTokenValid()) {
    if (typeof window.startAdminLogin === "function") await window.startAdminLogin();
    return;
  }

  // 3) Update the header username (email if available)
  const idToken = localStorage.getItem("cognito_id_token");
  const payload = idToken ? window.decodeJwtPayload?.(idToken) : null;

  const label =
    payload?.email ||
    payload?.["cognito:username"] ||
    payload?.username ||
    "Admin";

  const el = document.getElementById("current-user");
  if (el) el.textContent = `👑 ${label}`;
})();
