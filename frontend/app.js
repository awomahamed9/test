// frontend/app.js
// Chat → calls your RAG Query Service via ingress path: POST /query

const chatForm = document.getElementById("chat-form");
const userInput = document.getElementById("user-input");
const messagesDiv = document.getElementById("messages");
const sendBtn = document.getElementById("send-btn");
const btnText = document.getElementById("btn-text");
const btnLoader = document.getElementById("btn-loader");
const clearBtn = document.getElementById("clear-btn");
const statusText = document.getElementById("status-text");

function setSending(isSending) {
  if (!sendBtn) return;
  sendBtn.disabled = isSending;
  if (btnText) btnText.classList.toggle("hidden", isSending);
  if (btnLoader) btnLoader.classList.toggle("hidden", !isSending);
}

function addMessage(role, text) {
  if (!messagesDiv) return;

  const wrap = document.createElement("div");
  wrap.className = `msg ${role}`;

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;

  wrap.appendChild(bubble);
  messagesDiv.appendChild(wrap);
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

function formatAnswer(data) {
  const answer = data?.answer ?? "(no answer field returned)";
  const citations = data?.citations;

  if (Array.isArray(citations) && citations.length > 0) {
    const ids = citations.map(c => (typeof c === "string" ? c : (c.chunk_id ?? JSON.stringify(c))));
    return `${answer}\n\nSources: ${ids.join(", ")}`;
  }
  return answer;
}

async function queryRAG(question) {
  const headers = { "Content-Type": "application/json" };
  const authHeader = window.getAuthHeaderValue?.();
  if (authHeader) headers["Authorization"] = authHeader;

  const res = await fetch("/query", {
    method: "POST",
    headers,
    body: JSON.stringify({ question, top_k: 5 })
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`RAG request failed: ${res.status} ${res.statusText}\n${text}`);
  }

  return await res.json();
}

if (chatForm) {
  chatForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = (userInput?.value || "").trim();
    if (!q) return;

    addMessage("user", q);
    userInput.value = "";
    setSending(true);
    if (statusText) statusText.textContent = "Thinking…";

    try {
      const data = await queryRAG(q);
      addMessage("bot", formatAnswer(data));
      if (statusText) statusText.textContent = "Ready";
    } catch (err) {
      console.error(err);
      addMessage("bot", `Error: ${err.message}`);
      if (statusText) statusText.textContent = "Error";
    } finally {
      setSending(false);
      userInput?.focus();
    }
  });
}

if (clearBtn) {
  clearBtn.addEventListener("click", () => {
    if (messagesDiv) messagesDiv.innerHTML = "";
  });
}
