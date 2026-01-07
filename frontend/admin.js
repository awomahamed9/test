// frontend/admin.js
// Admin upload → calls Document Chunking Service via ingress path: POST /chunk/file?save_to_s3=true

const tabBtns = document.querySelectorAll(".tab");
const panes = {
  upload: document.getElementById("upload-tab"),
  chat: document.getElementById("chat-tab")
};

const fileInput = document.getElementById("file-input");
const fileName = document.getElementById("file-name");
const uploadForm = document.getElementById("upload-form");
const uploadBtn = document.getElementById("upload-btn");
const uploadText = document.getElementById("upload-text");
const uploadLoader = document.getElementById("upload-loader");
const uploadStatus = document.getElementById("upload-status");
const documentsList = document.getElementById("documents-list");

let uploadedDocuments = [];

function setUploadLoading(isLoading) {
  if (!uploadBtn) return;
  uploadBtn.disabled = isLoading;
  fileInput.disabled = isLoading;
  uploadText?.classList.toggle("hidden", isLoading);
  uploadLoader?.classList.toggle("hidden", !isLoading);
}

function setStatus(msg, type = "") {
  if (!uploadStatus) return;
  uploadStatus.textContent = msg;
  uploadStatus.className = `upload-status ${type}`.trim();
}

function renderDocuments() {
  if (!documentsList) return;

  if (uploadedDocuments.length === 0) {
    documentsList.innerHTML = `<div class="doc-empty">No uploads yet.</div>`;
    return;
  }

  documentsList.innerHTML = uploadedDocuments.map(d => {
    const meta = [
      d.document_id ? `id: ${d.document_id}` : null,
      typeof d.total_chunks === "number" ? `chunks: ${d.total_chunks}` : null
    ].filter(Boolean).join(" • ");

    return `
      <div class="doc-item">
        <div class="doc-name">📄 ${escapeHtml(d.filename)}</div>
        <div class="doc-meta">${escapeHtml(meta || "")}</div>
      </div>
    `;
  }).join("");
}

function escapeHtml(s) {
  const div = document.createElement("div");
  div.textContent = s;
  return div.innerHTML;
}

// Tabs
tabBtns.forEach(btn => {
  btn.addEventListener("click", () => {
    tabBtns.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");

    const target = btn.dataset.tab;
    Object.keys(panes).forEach(k => panes[k]?.classList.remove("active"));
    panes[target]?.classList.add("active");
  });
});

// File label
fileInput?.addEventListener("change", () => {
  const f = fileInput.files?.[0];
  if (fileName) fileName.textContent = f ? f.name : "No file selected";
});

async function uploadFile(file) {
  const formData = new FormData();
  formData.append("file", file);

  const headers = {};
  const authHeader = window.getAuthHeaderValue?.();
  if (authHeader) headers["Authorization"] = authHeader;

  const res = await fetch("/chunk/file?save_to_s3=true", {
    method: "POST",
    headers,
    body: formData
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Upload failed: ${res.status} ${res.statusText}\n${text}`);
  }

  return await res.json();
}

uploadForm?.addEventListener("submit", async (e) => {
  e.preventDefault();

  const file = fileInput?.files?.[0];
  if (!file) return;

  setUploadLoading(true);
  setStatus("Uploading…");

  try {
    const result = await uploadFile(file);

    uploadedDocuments.unshift({
      filename: file.name,
      document_id: result.document_id,
      total_chunks: result.total_chunks
    });

    renderDocuments();
    setStatus("✅ Upload complete (chunking + embeddings triggered).", "success");
    uploadForm.reset();
    if (fileName) fileName.textContent = "No file selected";
  } catch (err) {
    console.error(err);
    setStatus(`❌ ${err.message}`, "error");
  } finally {
    setUploadLoading(false);
  }
});

renderDocuments();
